/**
 * Purpose: Shared helpers of the Roles & Permissions screen (SPEC-33) and its
 * Employee Access table (SPEC-39): role and permission labels, and the toggle
 * rule - ticking Change ticks View, unticking View unticks Change - the same
 * rule the API applies.
 */

import { PERMISSION_SECTIONS, USER_ROLE_LABELS } from "@mou/domain";
import type { Permission, PermissionSection, UserRole } from "@mou/domain";

export function roleLabel(role: string): string {
  return USER_ROLE_LABELS[role as UserRole] ?? role;
}

export function permissionLabel(permission: Permission): string {
  const section = PERMISSION_SECTIONS.find((candidate) => candidate.view === permission || candidate.change === permission);
  if (section === undefined) return permission;
  return section.view === permission ? `${section.label} (view)` : section.view === undefined ? section.label : `${section.label} (change)`;
}

/** Ticking Change brings View; unticking View drops Change. */
export function toggle(grants: readonly Permission[], section: PermissionSection, kind: "view" | "change"): Permission[] {
  const next = new Set(grants);
  const target = section[kind];
  if (target === undefined) return [...grants];
  if (next.has(target)) {
    next.delete(target);
    if (kind === "view" && section.change !== undefined) next.delete(section.change);
  } else {
    next.add(target);
    if (kind === "change" && section.view !== undefined) next.add(section.view);
  }
  return [...next];
}
