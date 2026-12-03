/**
 * Purpose: Integration tests for SPEC-39's per-employee access against a real
 * database: the list finds employees by Staff ID or name 5 a page with the role
 * from their department (or their login), a save stores only the difference
 * from the role and audits it, the linked login's session gets the result at
 * once, Admin stays locked, and only a super admin may use the routes.
 */

import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";

import type { Pool } from "pg";

import { createApp } from "./index.ts";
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

async function login(username: string): Promise<string> {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password: "pass" }),
  });
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie") ?? "";
}

async function seedStaff(adminId: string): Promise<void> {
  const staff: ReadonlyArray<readonly [string, string, string]> = [
    ["E001", "Aamir Khan", "Operation Field"],
    ["E002", "Bina Rao", "Accounts"],
    ["E003", "Chetan Das", "Admin"],
    ["E004", "Deepa Iyer", "Training"],
    ["E005", "Esha Gill", "Training"],
    ["E006", "Farhan Ali", "Store"],
    ["E007", "Gita Sen", ""],
  ];
  for (const [staffId, name, department] of staff) {
    await pool.query(`INSERT INTO hmrc (staff_id, staff_name, department, updated_by) VALUES ($1, $2, NULLIF($3, ''), $4)`, [
      staffId,
      name,
      department,
      adminId,
    ]);
  }
  await pool.query(`INSERT INTO role_permission (role, permission) VALUES ('OPERATION_FIELD', 'company.view') ON CONFLICT DO NOTHING`);
}

async function setup(): Promise<{ admin: string }> {
  const admin = await insertUserWithPassword(pool, { username: "boss", password: "pass", role: "ADMIN" });
  await seedStaff(admin.id);
  return { admin: await login("boss") };
}

test("SPEC-39 the list pages 5 at a time and finds by Staff ID or name", async () => {
  const { admin } = await setup();
  const first = await (await fetch(`${baseUrl}/api/admin/employee-access`, { headers: { Cookie: admin } })).json();
  assert.equal(first.total, 7);
  assert.equal(first.rows.length, 5);
  assert.equal(first.pageSize, 5);
  const second = await (await fetch(`${baseUrl}/api/admin/employee-access?page=2`, { headers: { Cookie: admin } })).json();
  assert.equal(second.rows.length, 2);

  const byId = await (await fetch(`${baseUrl}/api/admin/employee-access?q=e002`, { headers: { Cookie: admin } })).json();
  assert.deepEqual(byId.rows.map((row: { staffId: string }) => row.staffId), ["E002"]);
  const byName = await (await fetch(`${baseUrl}/api/admin/employee-access?q=aamir`, { headers: { Cookie: admin } })).json();
  const aamir = byName.rows[0];
  assert.equal(aamir.role, "OPERATION_FIELD");
  assert.equal(aamir.roleSource, "department");
  assert.deepEqual(aamir.permissions, ["company.view"]);
});

test("SPEC-39 a save stores only the difference from the role, audits it, and Admin stays locked", async () => {
  const { admin } = await setup();
  const put = (staffId: string, permissions: string[]) =>
    fetch(`${baseUrl}/api/admin/employee-access/${staffId}`, {
      method: "PUT",
      headers: { Cookie: admin, "Content-Type": "application/json" },
      body: JSON.stringify({ permissions }),
    });

  const saved = await put("E001", ["payroll.edit"]);
  assert.equal(saved.status, 200);
  const body = await saved.json();
  assert.deepEqual(body.permissions, ["payroll.view", "payroll.edit"]);
  assert.deepEqual(body.grants, ["payroll.view", "payroll.edit"]);
  assert.deepEqual(body.revokes, ["company.view"]);
  const audit = await pool.query(`SELECT grants, revokes FROM employee_permission_audit WHERE staff_id = 'E001'`);
  assert.equal(audit.rows.length, 1);

  assert.equal((await put("E003", [])).status, 400);
  assert.equal((await put("NOPE", [])).status, 404);
  assert.equal((await put("E001", "x" as unknown as string[])).status, 400);
});

test("SPEC-39 the linked login gets the employee's access on its next request, with its own role", async () => {
  const { admin } = await setup();
  const viewer = await insertUserWithPassword(pool, { username: "aamir", password: "pass", role: "VIEWER" });
  await pool.query(`UPDATE "user" SET staff_id = 'E001' WHERE id = $1`, [viewer.id]);
  const cookie = await login("aamir");

  const listed = await (await fetch(`${baseUrl}/api/admin/employee-access?q=E001`, { headers: { Cookie: admin } })).json();
  assert.equal(listed.rows[0].role, "VIEWER");
  assert.equal(listed.rows[0].roleSource, "login");
  assert.equal(listed.rows[0].username, "aamir");

  await fetch(`${baseUrl}/api/admin/employee-access/E001`, {
    method: "PUT",
    headers: { Cookie: admin, "Content-Type": "application/json" },
    body: JSON.stringify({ permissions: ["company.view", "export.data"] }),
  });
  const me = await (await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: cookie } })).json();
  const permissions: string[] = me.permissions ?? me.user?.permissions;
  assert.ok(permissions.includes("export.data"));
  assert.ok(!permissions.includes("payroll.view"));
});

test("SPEC-39 only a super admin may list or change employee access", async () => {
  await setup();
  await insertUserWithPassword(pool, { username: "hr", password: "pass", role: "HR" });
  const hr = await login("hr");
  assert.equal((await fetch(`${baseUrl}/api/admin/employee-access`, { headers: { Cookie: hr } })).status, 403);
  assert.equal((await fetch(`${baseUrl}/api/admin/employee-access`)).status, 401);
});

test("SPEC-39 a login can be linked to an employee once, and only to a real Staff ID", async () => {
  const { admin } = await setup();
  const create = (username: string, staffId: string) =>
    fetch(`${baseUrl}/api/admin/users`, {
      method: "POST",
      headers: { Cookie: admin, "Content-Type": "application/json" },
      body: JSON.stringify({ username, email: `${username}@ysf.in`, password: "Secret@123", role: "TRAINING", allZones: true, staffId }),
    });
  const first = await create("deepa", "E004");
  assert.equal(first.status, 201);
  assert.equal((await first.json()).staffId, "E004");
  assert.equal((await create("deepa2", "E004")).status, 409);
  assert.equal((await create("ghost", "E999")).status, 400);
});
