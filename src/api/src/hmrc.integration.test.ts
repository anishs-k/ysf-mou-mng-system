/**
 * Purpose: Integration tests for SPEC-37's HMRC staff register against a real
 * database: an upload adds then updates staff by Staff ID, the list carries no
 * sensitive number, the detail masks them for HR and shows them to Admin, and a
 * role without "hmrc.view" is refused.
 */

import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";

import ExcelJS from "exceljs";
import type { Pool } from "pg";

import { createApp } from "./index.ts";
import { STAFF_SHEET_HEADERS } from "./db/hmrc.ts";
import { createTestPool, insertUserWithPassword, resetDatabase } from "./db/test-harness.ts";

let pool: Pool;
let server: Server | undefined;
let baseUrl: string;

before(async () => {
  pool = await createTestPool();
  const listening = createApp(pool).listen(0);
  await once(listening, "listening");
  const address = listening.address();
  if (address === null || typeof address === "string") throw new Error("Expected a TCP port");
  server = listening;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

beforeEach(async () => {
  await resetDatabase(pool);
});

after(async () => {
  if (server === undefined) return;
  const closing = server;
  await new Promise<void>((resolve, reject) => closing.close((error) => (error ? reject(error) : resolve())));
  await pool.end();
});

async function cookieAs(username: string, role: "ADMIN" | "HR" | "VIEWER"): Promise<string> {
  await insertUserWithPassword(pool, { username, password: "pass", role });
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password: "pass" }),
  });
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie") ?? "";
}

async function staffFile(designation: string): Promise<Blob> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Staff Profiles");
  sheet.addRow(["S.N.", ...STAFF_SHEET_HEADERS.map((column) => column.header)]);
  const values: Record<string, string> = {
    staffName: "Aamir Khan",
    phone: "6397800860",
    staffId: "E000579",
    dateOfJoining: "2026-08-05",
    designation,
    aadharNumber: "674997176172",
    panNumber: "GHGPK4791D",
    bankAccountNumber: "10298923911",
    branch: "Haryana",
    department: "Operation Field",
  };
  sheet.addRow([1, ...STAFF_SHEET_HEADERS.map((column) => values[column.key] ?? "")]);
  return new Blob([new Uint8Array(await workbook.xlsx.writeBuffer())]);
}

async function upload(cookie: string, designation: string): Promise<Response> {
  const form = new FormData();
  form.append("file", await staffFile(designation), "staff.xlsx");
  return fetch(`${baseUrl}/api/hmrc/upload`, { method: "POST", headers: { Cookie: cookie }, body: form });
}

test("SPEC-37 an upload adds staff, a second one updates them by Staff ID", async () => {
  const admin = await cookieAs("hq.admin", "ADMIN");
  assert.deepEqual(await (await upload(admin, "Supervisor")).json(), { inserted: 1, updated: 0, skipped: 0, errors: [] });
  assert.deepEqual(await (await upload(admin, "Senior Supervisor")).json(), { inserted: 0, updated: 1, skipped: 0, errors: [] });
  const { rows } = await pool.query<{ designation: string }>(`SELECT designation FROM hmrc`);
  assert.deepEqual(rows, [{ designation: "Senior Supervisor" }]);
});

test("SPEC-37 the list has no sensitive numbers; HR sees them masked, Admin in full", async () => {
  const admin = await cookieAs("hq.admin", "ADMIN");
  await upload(admin, "Supervisor");
  const hr = await cookieAs("hr.user", "HR");

  const list = (await (await fetch(`${baseUrl}/api/hmrc/staff`, { headers: { Cookie: hr } })).json()) as { rows: Record<string, unknown>[]; total: number };
  assert.equal(list.total, 1);
  assert.equal(list.rows[0]?.["aadharNumber"], undefined);

  const id = String(list.rows[0]?.["id"]);
  const forHr = (await (await fetch(`${baseUrl}/api/hmrc/staff/${id}`, { headers: { Cookie: hr } })).json()) as Record<string, unknown>;
  assert.equal(forHr["aadharNumber"], "XXXXXXXX6172");
  const forAdmin = (await (await fetch(`${baseUrl}/api/hmrc/staff/${id}`, { headers: { Cookie: admin } })).json()) as Record<string, unknown>;
  assert.equal(forAdmin["aadharNumber"], "674997176172");
});

test("SPEC-37 a Viewer may neither list nor upload staff", async () => {
  const viewer = await cookieAs("viewer", "VIEWER");
  assert.equal((await fetch(`${baseUrl}/api/hmrc/staff`, { headers: { Cookie: viewer } })).status, 403);
  assert.equal((await upload(viewer, "Supervisor")).status, 403);
});
