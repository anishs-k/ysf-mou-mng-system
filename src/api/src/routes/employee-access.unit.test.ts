/**
 * Purpose: Unit tests for SPEC-39's request parsing on the employee access
 * routes: the PUT body must be { permissions: string[] }, and the list's page
 * query falls back to page 1 of 5 for missing or bad values.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { readEmployeePage, readEmployeePermissions } from "./admin-permissions.ts";

test("SPEC-39 the save body must carry a list of permission names", () => {
  assert.deepEqual(readEmployeePermissions({ permissions: ["company.view"] }), ["company.view"]);
  assert.deepEqual(readEmployeePermissions({ permissions: [] }), []);
  assert.equal(readEmployeePermissions({ permissions: "company.view" }), null);
  assert.equal(readEmployeePermissions({ permissions: [1] }), null);
  assert.equal(readEmployeePermissions(null), null);
});

test("SPEC-39 the list shows 5 employees a page unless told otherwise", () => {
  assert.deepEqual(readEmployeePage({}), { q: "", page: 1, pageSize: 5 });
  assert.deepEqual(readEmployeePage({ q: "E0005", page: "3" }), { q: "E0005", page: 3, pageSize: 5 });
  assert.deepEqual(readEmployeePage({ page: "0", pageSize: "-2" }), { q: "", page: 1, pageSize: 5 });
  assert.deepEqual(readEmployeePage({ page: "x", pageSize: "500" }), { q: "", page: 1, pageSize: 50 });
});
