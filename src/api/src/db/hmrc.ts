/**
 * Purpose: SPEC-37's HMRC staff register. parseStaffSheet reads a PagarBook
 * "Staff Details" export (matched by header text, so column order does not
 * matter) into staff rows; upsertStaff saves them keyed by Staff ID (new staff
 * added, existing staff updated); listStaff / getStaff read them back. Aadhar,
 * PAN, UAN, ESI, PF and bank account numbers are masked to their last four
 * characters for anyone without "hmrc.sensitive", and never appear in the list.
 */

import type { Permission } from "@mou/domain";
import { and, asc, eq, ilike, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { Database } from "./client.ts";
import { hmrc } from "./schema.ts";

/** One staff member as the sheet holds them; blank cells are null. */
export interface StaffRow {
  readonly staffId: string;
  readonly staffName: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly dateOfJoining: string | null;
  readonly designation: string | null;
  readonly gender: string | null;
  readonly bloodGroup: string | null;
  readonly dateOfBirth: string | null;
  readonly maritalStatus: string | null;
  readonly uanNumber: string | null;
  readonly aadharNumber: string | null;
  readonly panNumber: string | null;
  readonly esiNumber: string | null;
  readonly pfNumber: string | null;
  readonly bankName: string | null;
  readonly bankAccountNumber: string | null;
  readonly bankAccountName: string | null;
  readonly bankIfsc: string | null;
  readonly branch: string | null;
  readonly department: string | null;
}

type StaffKey = keyof StaffRow;

/** The PagarBook export's headers, in its order ("S.N." is ignored). */
export const STAFF_SHEET_HEADERS: readonly { readonly header: string; readonly key: StaffKey }[] = [
  { header: "Staff Name", key: "staffName" },
  { header: "Staff Phone", key: "phone" },
  { header: "Staff Email", key: "email" },
  { header: "Staff ID", key: "staffId" },
  { header: "Date of Joining", key: "dateOfJoining" },
  { header: "Designation", key: "designation" },
  { header: "Gender", key: "gender" },
  { header: "Blood Group", key: "bloodGroup" },
  { header: "Date of Birth", key: "dateOfBirth" },
  { header: "Marital Status", key: "maritalStatus" },
  { header: "UAN Number", key: "uanNumber" },
  { header: "Aadhar Number", key: "aadharNumber" },
  { header: "Pan Number", key: "panNumber" },
  { header: "ESI Number", key: "esiNumber" },
  { header: "PF Number", key: "pfNumber" },
  { header: "Bank Name", key: "bankName" },
  { header: "Bank Account Number", key: "bankAccountNumber" },
  { header: "Bank Account Name", key: "bankAccountName" },
  { header: "Bank IFSC Code", key: "bankIfsc" },
  { header: "Branches", key: "branch" },
  { header: "Department", key: "department" },
];

/** Shown masked to anyone without "hmrc.sensitive". */
export const SENSITIVE_STAFF_FIELDS = ["uanNumber", "aadharNumber", "panNumber", "esiNumber", "pfNumber", "bankAccountNumber"] as const;

const DATE_KEYS: ReadonlySet<StaffKey> = new Set(["dateOfJoining", "dateOfBirth"]);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface StaffSheetError {
  /** The sheet row number (1 = the header row). */
  readonly row: number;
  readonly message: string;
}

const normalise = (value: string): string => value.trim().replace(/\s+/g, " ").toLowerCase();

function cleanCell(key: StaffKey, raw: string): string | null {
  // PagarBook sometimes quotes a cell, e.g. 'name@example.com'.
  const value = raw.trim().replace(/^'(.*)'$/, "$1").trim();
  if (value === "") return null;
  if (DATE_KEYS.has(key)) return ISO_DATE.test(value) && !Number.isNaN(Date.parse(value)) ? value : null;
  return value;
}

/**
 * The sheet as rows of text cells, header row first. Every header must be
 * present; a row with no Staff ID or name, or a Staff ID repeated in the file,
 * is reported and left out. Fully blank rows are skipped.
 */
export function parseStaffSheet(cells: readonly (readonly string[])[]): { rows: StaffRow[]; errors: StaffSheetError[] } {
  const [header = [], ...body] = cells;
  const positions = new Map(header.map((text, index) => [normalise(text), index]));
  const missing = STAFF_SHEET_HEADERS.filter((column) => !positions.has(normalise(column.header))).map((column) => column.header);
  if (missing.length > 0) {
    return { rows: [], errors: [{ row: 1, message: `Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}. Use the PagarBook Staff Details export.` }] };
  }

  const rows: StaffRow[] = [];
  const errors: StaffSheetError[] = [];
  const seen = new Set<string>();
  body.forEach((line, index) => {
    const rowNumber = index + 2;
    if (line.every((cell) => cell.trim() === "")) return;
    const record: Partial<Record<StaffKey, string | null>> = {};
    for (const column of STAFF_SHEET_HEADERS) {
      record[column.key] = cleanCell(column.key, line[positions.get(normalise(column.header)) ?? -1] ?? "");
    }
    const staffId = record.staffId ?? null;
    if (staffId === null) {
      errors.push({ row: rowNumber, message: "Staff ID is required" });
      return;
    }
    if (record.staffName === null || record.staffName === undefined) {
      errors.push({ row: rowNumber, message: "Staff Name is required" });
      return;
    }
    if (seen.has(staffId.toUpperCase())) {
      errors.push({ row: rowNumber, message: `Staff ID ${staffId} appears more than once` });
      return;
    }
    seen.add(staffId.toUpperCase());
    rows.push(record as unknown as StaffRow);
  });
  return { rows, errors };
}

/** "674997176172" -> "XXXXXXXX6172"; four characters or fewer are fully hidden. */
export function maskSensitive(value: string | null): string | null {
  if (value === null) return null;
  return value.length <= 4 ? "X".repeat(value.length) : `${"X".repeat(value.length - 4)}${value.slice(-4)}`;
}

export type StaffDetail = StaffRow & { readonly id: string; readonly sensitiveMasked: boolean };

/** A staff member as the caller may see them: sensitive numbers masked without "hmrc.sensitive". */
export function staffDetailFor(holder: { readonly permissions: readonly Permission[] }, row: StaffRow & { readonly id: string }): StaffDetail {
  if (holder.permissions.includes("hmrc.sensitive")) return { ...row, sensitiveMasked: false };
  const masked: Record<string, unknown> = { ...row, sensitiveMasked: true };
  for (const field of SENSITIVE_STAFF_FIELDS) masked[field] = maskSensitive(row[field]);
  return masked as unknown as StaffDetail;
}

// --- Database ---------------------------------------------------------------------

/** Adds new Staff IDs and updates existing ones, in one statement per batch. */
export async function upsertStaff(db: Database, rows: readonly StaffRow[], userId: string): Promise<{ inserted: number; updated: number }> {
  if (rows.length === 0) return { inserted: 0, updated: 0 };
  let inserted = 0;
  const BATCH = 200;
  for (let start = 0; start < rows.length; start += BATCH) {
    const values = rows.slice(start, start + BATCH).map((row) => ({ ...row, updatedBy: userId }));
    const result = await db
      .insert(hmrc)
      .values(values)
      .onConflictDoUpdate({
        target: hmrc.staffId,
        set: Object.fromEntries(
          [...STAFF_SHEET_HEADERS.map((column) => column.key).filter((key) => key !== "staffId"), "updatedBy"].map((key) => [
            key,
            sql.raw(`excluded.${hmrcColumnName(key)}`),
          ]),
        ),
      })
      // xmax = 0 marks a row this statement inserted rather than updated.
      .returning({ inserted: sql<boolean>`(xmax = 0)` });
    inserted += result.filter((row) => row.inserted).length;
  }
  return { inserted, updated: rows.length - inserted };
}

function hmrcColumnName(key: string): string {
  const column = (hmrc as unknown as Record<string, { name: string }>)[key];
  if (column === undefined) throw new Error(`hmrc has no column for ${key}`);
  return `"${column.name}"`;
}

export interface StaffListFilters {
  readonly q?: string;
  readonly department?: string;
  readonly branch?: string;
}

/** The list shows no sensitive number at all. */
export interface StaffListRow {
  readonly id: string;
  readonly staffId: string;
  readonly staffName: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly designation: string | null;
  readonly department: string | null;
  readonly branch: string | null;
  readonly dateOfJoining: string | null;
}

export async function listStaff(
  db: Database,
  filters: StaffListFilters,
  page: { readonly limit: number; readonly offset: number },
): Promise<{ rows: StaffListRow[]; total: number }> {
  const conditions: SQL[] = [];
  const q = filters.q?.trim() ?? "";
  if (q !== "") {
    const like = `%${q}%`;
    const match = or(ilike(hmrc.staffName, like), ilike(hmrc.staffId, like), ilike(hmrc.phone, like), ilike(hmrc.email, like));
    if (match !== undefined) conditions.push(match);
  }
  if ((filters.department ?? "") !== "") conditions.push(eq(hmrc.department, filters.department ?? ""));
  if ((filters.branch ?? "") !== "") conditions.push(eq(hmrc.branch, filters.branch ?? ""));
  const where = conditions.length === 0 ? undefined : and(...conditions);

  const rows = await db
    .select({
      id: hmrc.id,
      staffId: hmrc.staffId,
      staffName: hmrc.staffName,
      phone: hmrc.phone,
      email: hmrc.email,
      designation: hmrc.designation,
      department: hmrc.department,
      branch: hmrc.branch,
      dateOfJoining: hmrc.dateOfJoining,
      total: sql<number>`count(*) over ()`.mapWith(Number),
    })
    .from(hmrc)
    .where(where)
    .orderBy(asc(hmrc.staffName))
    .limit(page.limit)
    .offset(page.offset);
  return { rows: rows.map(({ total: _total, ...row }) => row), total: rows[0]?.total ?? 0 };
}

export async function getStaff(db: Database, id: string): Promise<(StaffRow & { id: string }) | undefined> {
  const rows = await db.select().from(hmrc).where(eq(hmrc.id, id));
  const row = rows[0];
  if (row === undefined) return undefined;
  const { updatedBy: _updatedBy, createdAt: _createdAt, updatedAt: _updatedAt, ...staff } = row;
  return staff;
}

/** The departments and branches present, for the screen's filters. */
export async function staffFilterOptions(db: Database): Promise<{ departments: string[]; branches: string[] }> {
  const [departments, branches] = await Promise.all([
    db.selectDistinct({ value: hmrc.department }).from(hmrc).orderBy(asc(hmrc.department)),
    db.selectDistinct({ value: hmrc.branch }).from(hmrc).orderBy(asc(hmrc.branch)),
  ]);
  const values = (list: { value: string | null }[]): string[] => list.flatMap((entry) => (entry.value === null ? [] : [entry.value]));
  return { departments: values(departments), branches: values(branches) };
}
