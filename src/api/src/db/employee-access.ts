/**
 * Purpose: SPEC-39's per-employee access. Lists HMRC employees with the role
 * that applies to them (their login's role, else the role named after their
 * department), the role's permissions, their own extra grants and revokes, and
 * the access that results. Saving takes the wanted access, stores only the
 * difference from the role (so later role edits still reach the employee) and
 * writes an audit row. Admin is locked: it always has everything.
 */

import { applyOverride, normalizeGrant, overrideBetween, PERMISSIONS, roleForDepartment, USER_ROLES } from "@mou/domain";
import type { Permission, UserRole } from "@mou/domain";
import type { Pool, PoolClient } from "pg";

export type RoleSource = "login" | "department" | "none";

export interface EmployeeAccess {
  readonly staffId: string;
  readonly staffName: string;
  readonly department: string | null;
  /** The login linked to this employee (user.staff_id), if any. */
  readonly username: string | null;
  readonly role: UserRole | null;
  readonly roleSource: RoleSource;
  /** True for Admin: always every permission, not editable here. */
  readonly locked: boolean;
  readonly rolePermissions: readonly Permission[];
  readonly grants: readonly Permission[];
  readonly revokes: readonly Permission[];
  readonly permissions: readonly Permission[];
}

export interface EmployeeAccessPage {
  readonly rows: readonly EmployeeAccess[];
  readonly total: number;
}

interface RawRow {
  staff_id: string;
  staff_name: string;
  department: string | null;
  username: string | null;
  login_role: string | null;
  grants: string[];
  revokes: string[];
  total?: string;
}

const SELECT_ROWS = `
  SELECT h.staff_id, h.staff_name, h.department, u.username, u.role AS login_role,
         ARRAY(SELECT ep.permission::text FROM employee_permission ep
                WHERE ep.staff_id = h.staff_id AND ep.effect = 'GRANT') AS grants,
         ARRAY(SELECT ep.permission::text FROM employee_permission ep
                WHERE ep.staff_id = h.staff_id AND ep.effect = 'REVOKE') AS revokes`;

const FROM_ROWS = `
    FROM hmrc h
    LEFT JOIN "user" u ON u.staff_id = h.staff_id AND u.is_active`;

type Queryable = Pool | PoolClient;

async function roleGrants(db: Queryable): Promise<Map<string, string[]>> {
  const { rows } = await db.query<{ role: string; permission: string }>(`SELECT role, permission FROM role_permission`);
  const byRole = new Map<string, string[]>();
  for (const row of rows) byRole.set(row.role, [...(byRole.get(row.role) ?? []), row.permission]);
  return byRole;
}

function isUserRole(value: string | null): value is UserRole {
  return value !== null && (USER_ROLES as readonly string[]).includes(value);
}

/** The role that applies (SPEC-39 2a: the login's role first) and what it gives. */
function describe(row: RawRow, matrix: Map<string, string[]>): EmployeeAccess {
  const loginRole = isUserRole(row.login_role) ? row.login_role : null;
  const role = row.username !== null ? loginRole : roleForDepartment(row.department);
  const roleSource: RoleSource = role === null ? "none" : row.username !== null ? "login" : "department";
  const locked = role === "ADMIN";
  const rolePermissions = locked ? [...PERMISSIONS] : role === null ? [] : normalizeGrant(matrix.get(role) ?? []);
  const grants = normalizeGrant(row.grants);
  const revokes = PERMISSIONS.filter((permission) => row.revokes.includes(permission));
  return {
    staffId: row.staff_id,
    staffName: row.staff_name,
    department: row.department,
    username: row.username,
    role,
    roleSource,
    locked,
    rolePermissions,
    grants: locked ? [] : grants,
    revokes: locked ? [] : revokes,
    permissions: locked ? [...PERMISSIONS] : applyOverride(rolePermissions, { grants, revokes }),
  };
}

function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;
}

/** One page, by name, optionally filtered by Staff ID or name (case-insensitive, partial). */
export async function listEmployeeAccess(
  pool: Pool,
  query: { readonly q: string; readonly limit: number; readonly offset: number },
): Promise<EmployeeAccessPage> {
  const q = query.q.trim();
  const { rows } = await pool.query<RawRow>(
    `${SELECT_ROWS}, count(*) OVER () AS total
     ${FROM_ROWS}
     WHERE $1 = '' OR h.staff_id ILIKE $2 OR h.staff_name ILIKE $2
     ORDER BY h.staff_name, h.staff_id
     LIMIT $3 OFFSET $4`,
    [q, likePattern(q), query.limit, query.offset],
  );
  const matrix = await roleGrants(pool);
  if (rows.length === 0 && query.offset > 0) {
    const counted = await pool.query<{ total: string }>(
      `SELECT count(*) AS total FROM hmrc h WHERE $1 = '' OR h.staff_id ILIKE $2 OR h.staff_name ILIKE $2`,
      [q, likePattern(q)],
    );
    return { rows: [], total: Number(counted.rows[0]?.total ?? 0) };
  }
  return { rows: rows.map((row) => describe(row, matrix)), total: Number(rows[0]?.total ?? 0) };
}

export async function findEmployeeAccess(db: Queryable, staffId: string): Promise<EmployeeAccess | null> {
  const { rows } = await db.query<RawRow>(`${SELECT_ROWS} ${FROM_ROWS} WHERE h.staff_id = $1`, [staffId]);
  const row = rows[0];
  return row === undefined ? null : describe(row, await roleGrants(db));
}

export type SaveEmployeeResult =
  | { readonly ok: true; readonly employee: EmployeeAccess }
  | { readonly ok: false; readonly reason: "not-found" | "locked" };

/** Stores the difference between the wanted access and the role's, and audits a change. */
export async function saveEmployeeAccess(
  pool: Pool,
  staffId: string,
  wanted: readonly string[],
  changedBy: string,
): Promise<SaveEmployeeResult> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`SELECT 1 FROM hmrc WHERE staff_id = $1 FOR UPDATE`, [staffId]);
    const current = await findEmployeeAccess(client, staffId);
    if (current === null || current.locked) {
      await client.query("ROLLBACK");
      return { ok: false, reason: current === null ? "not-found" : "locked" };
    }
    const next = overrideBetween(current.rolePermissions, wanted);
    const same =
      next.grants.join() === current.grants.join() && next.revokes.join() === current.revokes.join();
    if (!same) {
      await client.query(`DELETE FROM employee_permission WHERE staff_id = $1`, [staffId]);
      const permissions = [...next.grants, ...next.revokes];
      const effects = [...next.grants.map(() => "GRANT"), ...next.revokes.map(() => "REVOKE")];
      if (permissions.length > 0) {
        await client.query(
          `INSERT INTO employee_permission (staff_id, permission, effect)
           SELECT $1, permission, effect FROM unnest($2::text[], $3::text[]) AS t(permission, effect)`,
          [staffId, permissions, effects],
        );
      }
      await client.query(
        `INSERT INTO employee_permission_audit (staff_id, grants, revokes, changed_by) VALUES ($1, $2::jsonb, $3::jsonb, $4)`,
        [staffId, JSON.stringify(next.grants), JSON.stringify(next.revokes), changedBy],
      );
    }
    const saved = await findEmployeeAccess(client, staffId);
    await client.query("COMMIT");
    if (saved === null) throw new Error("The employee disappeared while saving");
    return { ok: true, employee: saved };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
