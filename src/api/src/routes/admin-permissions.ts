/**
 * Purpose: SPEC-33's Roles & Permissions API for the super admin. GET returns the
 * editable matrix (the four non-admin roles) plus ADMIN's locked full set; PUT
 * saves one or more roles at once through db/role-permissions.ts, which normalises
 * the grants and writes the audit rows. A change applies to every signed-in user
 * on their next request, since sessions read role_permission each time.
 * SPEC-39 adds per-employee access: GET /api/admin/employee-access (search by
 * Staff ID or name, 5 a page by default) and PUT /api/admin/employee-access/:staffId
 * with the wanted permissions; only the difference from the role is stored.
 */

import { isEditableRole, PERMISSIONS } from "@mou/domain";
import { Router } from "express";
import type { Request, Response } from "express";
import type { Pool } from "pg";

import { requireAuth, requirePermission, requireSession, requireSuperAdmin } from "../auth/middleware.ts";
import type { Database } from "../db/client.ts";
import { listEmployeeAccess, saveEmployeeAccess } from "../db/employee-access.ts";
import { loadRolePermissions, saveRolePermissions } from "../db/role-permissions.ts";
import type { RoleGrant, RolePermissionMatrix } from "../db/role-permissions.ts";
import { asArray, asRecord } from "./request-parse.ts";

function describe(matrix: RolePermissionMatrix) {
  return {
    locked: { role: "ADMIN", permissions: PERMISSIONS },
    roles: Object.entries(matrix).map(([role, permissions]) => ({ role, permissions })),
  };
}

/** `{ roles: [{ role, permissions: string[] }] }`; null when the shape is wrong or a role is not editable. */
export function readGrants(body: unknown): RoleGrant[] | null {
  const rows = asRecord(body)["roles"];
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const grants: RoleGrant[] = [];
  for (const row of rows) {
    const record = asRecord(row);
    const role = record["role"];
    const permissions = record["permissions"];
    if (typeof role !== "string" || !isEditableRole(role) || !Array.isArray(permissions)) return null;
    if (!permissions.every((value) => typeof value === "string")) return null;
    if (grants.some((grant) => grant.role === role)) return null;
    grants.push({ role, permissions: asArray(permissions).map(String) });
  }
  return grants;
}

/** SPEC-39: `{ permissions: string[] }`; null when the shape is wrong. */
export function readEmployeePermissions(body: unknown): string[] | null {
  const permissions = asRecord(body)["permissions"];
  if (!Array.isArray(permissions) || !permissions.every((value) => typeof value === "string")) return null;
  return permissions.map(String);
}

export const EMPLOYEE_PAGE_SIZE = 5;
const MAX_EMPLOYEE_PAGE_SIZE = 50;

/** page is 1-based; pageSize defaults to 5 and is capped. Bad values fall back to the defaults. */
export function readEmployeePage(query: Record<string, unknown>): { q: string; page: number; pageSize: number } {
  const whole = (value: unknown, fallback: number, max: number): number => {
    const number = Number(typeof value === "string" ? value : NaN);
    return Number.isInteger(number) && number >= 1 ? Math.min(number, max) : fallback;
  };
  return {
    q: typeof query["q"] === "string" ? query["q"].slice(0, 100) : "",
    page: whole(query["page"], 1, 100_000),
    pageSize: whole(query["pageSize"], EMPLOYEE_PAGE_SIZE, MAX_EMPLOYEE_PAGE_SIZE),
  };
}

export function createAdminPermissionsRouter(db: Database, pool: Pool): Router {
  const router = Router();
  const guards = [requireSession(pool), requirePermission("users.manage"), requireSuperAdmin];

  router.get("/admin/permissions", ...guards, async (_request: Request, response: Response) => {
    response.json(describe(await loadRolePermissions(db)));
  });

  router.put("/admin/permissions", ...guards, async (request: Request, response: Response) => {
    const grants = readGrants(request.body);
    if (grants === null) {
      response.status(400).json({ error: "Send roles as [{ role, permissions }] for Data Entry, HR, Finance or Viewer" });
      return;
    }
    const saved = await saveRolePermissions(db, grants, requireAuth(request).userId);
    response.json(describe(saved));
  });

  router.get("/admin/employee-access", ...guards, async (request: Request, response: Response) => {
    const { q, page, pageSize } = readEmployeePage(request.query as Record<string, unknown>);
    const result = await listEmployeeAccess(pool, { q, limit: pageSize, offset: (page - 1) * pageSize });
    response.json({ ...result, page, pageSize });
  });

  router.put("/admin/employee-access/:staffId", ...guards, async (request: Request, response: Response) => {
    const permissions = readEmployeePermissions(request.body);
    if (permissions === null) {
      response.status(400).json({ error: "Send { permissions: string[] }" });
      return;
    }
    const result = await saveEmployeeAccess(pool, String(request.params["staffId"] ?? ""), permissions, requireAuth(request).userId);
    if (!result.ok) {
      if (result.reason === "not-found") response.status(404).json({ error: "Employee not found" });
      else response.status(400).json({ error: "Admin always has every permission and cannot be changed" });
      return;
    }
    response.json(result.employee);
  });

  return router;
}
