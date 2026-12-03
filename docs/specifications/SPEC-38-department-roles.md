# SPEC-38 — Department Roles

**Amends:** SPEC-26 (user roles), SPEC-33 (editable roles).
**Depends on:** SPEC-33 (Roles & Permissions screen), SPEC-37 (HMRC departments).
**Source:** client instruction, 2026-12-03.

---

## 1. Scope

Each HMRC staff department that has no role of its own becomes a user role, so a
super admin can decide on the Roles & Permissions screen what each department
may see and change.

- Admin, HR and Finance already exist as roles and are **not** added again.
- Twelve roles are added: Operation Field, Operation Staff, Training, Sourcing,
  Accounts, Data Management, Business Development, NAPS, Zonal, Insurance, NATS,
  Store.
- Data Management stays separate from Data Entry, and Accounts stays separate
  from Finance.
- The new roles **start with no permissions**. A user with one of them sees
  nothing until a super admin grants access.

## 2. Data

Migration `0026_spec38_department_roles` widens the role CHECK on `user` and on
`role_permission` to include the twelve codes:
OPERATION_FIELD, OPERATION_STAFF, TRAINING, SOURCING, ACCOUNTS, DATA_MANAGEMENT,
BUSINESS_DEVELOPMENT, NAPS, ZONAL, INSURANCE, NATS, STORE. Nothing is seeded.

## 3. Behaviour

- `USER_ROLES` and `EDITABLE_ROLES` include the twelve roles. ADMIN stays locked.
- `GET /api/admin/permissions` lists every editable role, so each department role
  gets a row on the Roles & Permissions screen.
- The User Management form offers the new roles.

## 4. Acceptance criteria

1. The twelve roles exist with the labels above, and none repeats Admin, HR or Finance.
2. Each new role is editable and has no default permissions.
3. After migration 0026, a user can be given a department role, and a super admin
   can grant it permissions that apply on the user's next request.
