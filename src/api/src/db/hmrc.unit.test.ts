/**
 * Purpose: Unit tests for SPEC-37's HMRC staff register without a database: the
 * PagarBook "Staff Profiles" sheet is read by header text into staff rows (dates
 * kept only when valid, blank as null, a row without Staff ID or name refused),
 * and sensitive numbers are masked to their last four characters unless the
 * caller holds "hmrc.sensitive".
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { maskSensitive, parseStaffSheet, STAFF_SHEET_HEADERS, staffDetailFor } from "./hmrc.ts";
import type { StaffRow } from "./hmrc.ts";

const HEADERS = [...STAFF_SHEET_HEADERS.map((column) => column.header)];

function sheet(...rows: (readonly string[])[]): string[][] {
  return [["S.N.", ...HEADERS], ...rows.map((row, index) => [String(index + 1), ...row])];
}

const AAMIR = [
  "Aamir Khan", "6397800860", "13maharaja1519@gmail.com", "E000579", "2026-08-05", "Supervisor", "MALE", "A+", "1998-06-19",
  "UNMARRIED", "", "674997176172", "GHGPK4791D", "", "", "IDFC", "10298923911", "Aamir Khan", "IDFB0021015", "Haryana", "Operation Field",
];

test("SPEC-37 the sheet's 21 columns map to staff fields, matched by header text", () => {
  assert.equal(HEADERS.length, 21);
  const { rows, errors } = parseStaffSheet(sheet(AAMIR));
  assert.deepEqual(errors, []);
  assert.deepEqual(rows[0], {
    staffId: "E000579",
    staffName: "Aamir Khan",
    phone: "6397800860",
    email: "13maharaja1519@gmail.com",
    dateOfJoining: "2026-08-05",
    designation: "Supervisor",
    gender: "MALE",
    bloodGroup: "A+",
    dateOfBirth: "1998-06-19",
    maritalStatus: "UNMARRIED",
    uanNumber: null,
    aadharNumber: "674997176172",
    panNumber: "GHGPK4791D",
    esiNumber: null,
    pfNumber: null,
    bankName: "IDFC",
    bankAccountNumber: "10298923911",
    bankAccountName: "Aamir Khan",
    bankIfsc: "IDFB0021015",
    branch: "Haryana",
    department: "Operation Field",
  });
});

test("SPEC-37 columns in any order, extra columns ignored; a quoted email loses its quotes", () => {
  const reordered = [["Department", "Staff ID", "Notes", ...HEADERS.filter((h) => h !== "Department" && h !== "Staff ID")]];
  const values = new Map(HEADERS.map((header, index) => [header, AAMIR[index] ?? ""]));
  values.set("Staff Email", "'ysf.aurangabad@ysfskills.com'");
  reordered.push(reordered[0]!.map((header) => (header === "Notes" ? "ignore me" : (values.get(header) ?? ""))));
  const { rows } = parseStaffSheet(reordered);
  assert.equal(rows[0]?.department, "Operation Field");
  assert.equal(rows[0]?.staffId, "E000579");
  assert.equal(rows[0]?.email, "ysf.aurangabad@ysfskills.com");
});

test("SPEC-37 a missing column is reported and nothing is read", () => {
  const { rows, errors } = parseStaffSheet([HEADERS.filter((h) => h !== "Staff ID"), AAMIR]);
  assert.deepEqual(rows, []);
  assert.deepEqual(errors, [{ row: 1, message: "Missing column: Staff ID. Use the PagarBook Staff Details export." }]);
});

test("SPEC-37 a row without Staff ID or name is refused; an invalid date is kept blank", () => {
  const noId = [...AAMIR];
  noId[3] = "";
  const badDate = [...AAMIR];
  badDate[3] = "E000580";
  badDate[4] = "05/08/2026";
  const { rows, errors } = parseStaffSheet(sheet(noId, badDate));
  assert.deepEqual(errors, [{ row: 2, message: "Staff ID is required" }]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.dateOfJoining, null);
});

test("SPEC-37 the same Staff ID twice in a file: the later row is refused", () => {
  const { rows, errors } = parseStaffSheet(sheet(AAMIR, AAMIR));
  assert.equal(rows.length, 1);
  assert.deepEqual(errors, [{ row: 3, message: "Staff ID E000579 appears more than once" }]);
});

test("SPEC-37 masking keeps the last four characters", () => {
  assert.equal(maskSensitive("674997176172"), "XXXXXXXX6172");
  assert.equal(maskSensitive("GHGPK4791D"), "XXXXXX791D");
  assert.equal(maskSensitive("123"), "XXX");
  assert.equal(maskSensitive(null), null);
});

test("SPEC-37 the detail is masked unless the caller may see sensitive numbers", () => {
  const row = { id: "x", ...parseStaffSheet(sheet(AAMIR)).rows[0]! } as StaffRow & { id: string };
  const masked = staffDetailFor({ permissions: ["hmrc.view"] }, row);
  assert.equal(masked.aadharNumber, "XXXXXXXX6172");
  assert.equal(masked.panNumber, "XXXXXX791D");
  assert.equal(masked.bankAccountNumber, "XXXXXXX3911");
  assert.equal(masked.bankIfsc, "IDFB0021015");
  assert.equal(masked.sensitiveMasked, true);
  const full = staffDetailFor({ permissions: ["hmrc.view", "hmrc.sensitive"] }, row);
  assert.equal(full.aadharNumber, "674997176172");
  assert.equal(full.sensitiveMasked, false);
});
