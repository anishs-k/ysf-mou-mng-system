/**
 * Purpose: The server-side session store for SPEC-02 section 2.1. A row IS the
 * session, so logging out deletes it and the 30-minute inactivity rule is a sliding
 * expiry - both are real server-side invalidations rather than a cookie the client
 * could simply forget. resolveSession validates and slides in one statement, and
 * refuses a session whose user has since been deactivated or deleted. The user's
 * role and zone scope (SPEC-19, widened to several zones by SPEC-21) are read on
 * every request, so changing either takes effect at once. Raw SQL is used because
 * the interval arithmetic and the conditional UPDATE are clearer as SQL than as a
 * query-builder chain, matching the precedent set by company-code-repository.ts.
 */

import { applyOverride, effectivePermissions, USER_ROLES } from "@mou/domain";
import type { Permission } from "@mou/domain";
import type { UserRole } from "@mou/domain";
import type { Pool } from "pg";

/** SPEC-02 section 2.1: a session expires after 30 minutes of inactivity. */
export const SESSION_IDLE_MINUTES = 30;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AuthenticatedUser {
  readonly userId: string;
  readonly username: string;
  readonly role: UserRole;
  /** SPEC-21 D129: true = every zone, and zoneIds is empty. */
  readonly allZones: boolean;
  /** SPEC-21 D128: the zones a zonal user may see, from user_zone. */
  readonly zoneIds: readonly string[];
  /** SPEC-33: read from role_permission on every request, so a super admin's change applies at once. SPEC-39: plus the employee's own changes. */
  readonly permissions: readonly Permission[];
}

export interface CreatedSession {
  readonly id: string;
  readonly expiresAt: Date;
}

function isUserRole(value: string): value is UserRole {
  return (USER_ROLES as readonly string[]).includes(value);
}

export async function createSession(pool: Pool, userId: string): Promise<CreatedSession> {
  const { rows } = await pool.query<{ id: string; expires_at: Date }>(
    `INSERT INTO session (user_id, expires_at)
     VALUES ($1, now() + make_interval(mins => $2::int))
     RETURNING id, expires_at`,
    [userId, SESSION_IDLE_MINUTES],
  );
  const row = rows[0];
  if (row === undefined) {
    throw new Error("Creating a session returned no row");
  }
  return { id: row.id, expiresAt: row.expires_at };
}

/**
 * Returns the session's user and slides the expiry forward. Returns null when the
 * session is unknown, expired, or belongs to a user who is no longer active - in
 * every case the caller must treat the request as unauthenticated.
 */
export async function resolveSession(pool: Pool, sessionId: string): Promise<AuthenticatedUser | null> {
  if (!UUID_PATTERN.test(sessionId)) {
    return null;
  }
  const { rows } = await pool.query<{
    user_id: string;
    username: string;
    role: string;
    all_zones: boolean;
    zone_ids: string[];
    permissions: string[];
    grants: string[];
    revokes: string[];
  }>(
    `WITH touched AS (
       UPDATE session
          SET last_seen_at = now(),
              expires_at = now() + make_interval(mins => $2::int)
        WHERE id = $1
          AND expires_at > now()
          AND EXISTS (
            SELECT 1 FROM "user" u
             WHERE u.id = session.user_id AND u.is_active
          )
        RETURNING user_id
     )
     SELECT u.id AS user_id, u.username, u.role, u.all_zones,
            CASE WHEN u.all_zones THEN '{}'::text[]
                 ELSE ARRAY(SELECT uz.zone_id::text FROM user_zone uz WHERE uz.user_id = u.id ORDER BY uz.zone_id)
            END AS zone_ids,
            ARRAY(SELECT rp.permission::text FROM role_permission rp WHERE rp.role = u.role) AS permissions,
            ARRAY(SELECT ep.permission::text FROM employee_permission ep
                   WHERE ep.staff_id = u.staff_id AND ep.effect = 'GRANT') AS grants,
            ARRAY(SELECT ep.permission::text FROM employee_permission ep
                   WHERE ep.staff_id = u.staff_id AND ep.effect = 'REVOKE') AS revokes
       FROM touched
       JOIN "user" u ON u.id = touched.user_id`,
    [sessionId, SESSION_IDLE_MINUTES],
  );

  const row = rows[0];
  if (row === undefined || !isUserRole(row.role)) {
    return null;
  }
  return {
    userId: row.user_id,
    username: row.username,
    role: row.role,
    allZones: row.all_zones,
    zoneIds: row.zone_ids,
    // SPEC-39: the linked employee's own grants and revokes apply on top of the role (Admin keeps everything).
    permissions: effectivePermissions(row.role, applyOverride(row.permissions, { grants: row.grants, revokes: row.revokes })),
  };
}

export async function deleteSession(pool: Pool, sessionId: string): Promise<void> {
  if (!UUID_PATTERN.test(sessionId)) {
    return;
  }
  await pool.query(`DELETE FROM session WHERE id = $1`, [sessionId]);
}

/** SPEC-21 D135: a password change or a delete ends every session of that user. */
export async function deleteSessionsOfUser(pool: Pool, userId: string): Promise<void> {
  await pool.query(`DELETE FROM session WHERE user_id = $1`, [userId]);
}

/** Keeps the table bounded; called on the login path, which is rare and indexed. */
export async function deleteExpiredSessions(pool: Pool): Promise<number> {
  const result = await pool.query(`DELETE FROM session WHERE expires_at <= now()`);
  return result.rowCount ?? 0;
}
