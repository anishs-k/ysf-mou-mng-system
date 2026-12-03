# SPEC-39 — Employee Access

**Amends:** SPEC-33 (Roles & Permissions screen, session permissions), SPEC-21 (user accounts).
**Depends on:** SPEC-37 (HMRC staff register), SPEC-38 (department roles).
**Source:** client instruction, 2026-12-03 (choices 1a and 2a).

---

## 1. Scope

A super admin can see what access each employee has and change it for one
employee, without changing their whole role.

- **Who is listed (1a):** every HMRC employee.
- **Which role applies (2a):** the role of the employee's login, if a login is
  linked to their Staff ID; otherwise the role named after their department
  (SPEC-38); otherwise none.
- **An employee's access** = the role's permissions + extra grants − revokes.
  An extra change permission brings its view; revoking a view also drops its change.
  Only the difference from the role is stored, so a later role edit still reaches
  the employee.
- **Admin is locked:** always every permission, not editable here.
- The access applies to the login linked by Staff ID, on its next request.

## 2. Data

Migration `0027_spec39_employee_access`:

| Table / column | Notes |
|---|---|
| `employee_permission` (`staff_id` → hmrc, `permission`, `effect`) | PK (staff_id, permission). effect ∈ GRANT, REVOKE. permission ∈ PERMISSIONS without `users.manage`. Cascades when the HMRC row goes. |
| `employee_permission_audit` | `staff_id`, `grants`, `revokes` (after the save), `changed_by`, `changed_at`. Append-only. |
| `user.staff_id` | Optional, unique, → hmrc.staff_id (set null on delete). Cleared when a user is deleted. |

## 3. API (super admin only, like SPEC-33)

- `GET /api/admin/employee-access?q=&page=&pageSize=` — employees by name, 5 a page
  by default (max 50), `q` matches Staff ID or name. Each row: staffId, staffName,
  department, username, role, roleSource (login / department / none), locked,
  rolePermissions, grants, revokes, permissions. Plus total, page, pageSize.
- `PUT /api/admin/employee-access/:staffId` with `{ permissions: string[] }` (the
  wanted access). Stores the difference from the role and audits a change.
  400 for a bad body or an Admin, 404 for an unknown Staff ID.
- `POST/PATCH /api/admin/users` accept `staffId` (blank or null unlinks). 400 when
  no employee has it, 409 when another login holds it.
- The session adds the linked employee's grants and revokes to the role's permissions.

## 4. Web

- **Employee Access** card under the Permission Matrix: search box (Staff ID or
  name), table of Staff ID, Name, Department, Role (with login / department note),
  Access summary (sections with ✏️ or 👁, a "Custom" badge when changed), Edit.
  Pager, 5 a page.
- **Edit:** View / Change ticks per section, starting from the current access.
  Ticks extra to the role are green, ones taken from the role red. Save asks for
  confirmation; **Reset to role** removes the employee's changes.
- **User form:** an optional Staff ID field.

## 5. Acceptance criteria

1. The list shows 5 employees a page and finds them by Staff ID or name.
2. An employee without a login shows the department's role; with a login, the login's role.
3. Saving stores only the difference from the role and writes one audit row.
4. The linked login's `/api/auth/me` reflects the change on the next request.
5. Admin cannot be changed (400); unknown Staff ID gives 404; non-super-admins get 403.
6. A Staff ID can be linked to one login only, and must exist in HMRC.
