# SPEC-37 — HMRC staff register

**Depends on:** SPEC-32 / SPEC-33 (permissions).
**Source:** client instruction, 2026-12-02. The data is the PagarBook "Staff Details" export (sheet "Staff Profiles", one row per staff member).

---

## 1. Scope

A new **HMRC** tab in the sidebar shows the staff register. Data comes from the
PagarBook export and is stored in a new `hmrc` table. Each upload adds new Staff IDs
and updates existing ones.

The file holds personal data (Aadhar, PAN, bank account, UAN, ESI, PF), so access is
narrow and those numbers are masked.

## 2. Data (migration 0025)

Table `hmrc`, one row per staff member, keyed by `staff_id` (unique):

| Group | Columns |
|---|---|
| Identity | staff_id, staff_name, phone, email, gender, blood_group, date_of_birth, marital_status |
| Work | date_of_joining, designation, department, branch |
| Statutory | uan_number, aadhar_number, pan_number, esi_number, pf_number |
| Bank | bank_name, bank_account_number, bank_account_name, bank_ifsc |
| Audit | updated_by → user, created_at, updated_at |

Migration 0025 also widens `role_permission_permission_chk` for the new permissions
and gives HR `hmrc.view` and `hmrc.upload`.

## 3. Upload

`POST /api/hmrc/upload` takes the `.xlsx` file (10 MB max) and needs `hmrc.upload`.

- **Headers:** columns are matched by header text, in any order, and extra columns are
  ignored. A missing header refuses the whole file.
- **Rows:** a row without a Staff ID or name is skipped and reported. So is a Staff ID
  repeated within the file. Blank rows are ignored.
- **Values:** dates must be `YYYY-MM-DD`, or they are stored blank. A quoted cell
  (`'x@y.com'`) loses its quotes.
- **Response:** `{ inserted, updated, skipped, errors[] }`.

## 4. Reading

All reading routes need `hmrc.view`.

- **List:** `GET /api/hmrc/staff?q=&department=&branch=&page=&pageSize=`. `q` searches
  name, Staff ID, phone and email. The list carries **no sensitive numbers**.
- **Detail:** `GET /api/hmrc/staff/:id` returns everything. Aadhar, PAN, UAN, ESI, PF
  and bank account number are masked to their last four characters (`XXXXXXXX6172`)
  unless the caller holds `hmrc.sensitive`. Even then, the screen keeps them hidden
  until **Show** is pressed.
- **Filters:** `GET /api/hmrc/filters` returns the departments and branches present.

## 5. Permissions

| Permission | Admin | HR | Others |
|---|---|---|---|
| `hmrc.view` (HMRC tab, list, masked detail) | ✅ | ✅ | ❌ |
| `hmrc.upload` | ✅ | ✅ | ❌ |
| `hmrc.sensitive` (full numbers) | ✅ | ❌ | ❌ |

All three can be changed on the Roles & Permissions screen. A change implies its view.

## 6. Screen (`/hmrc`)

- **Upload Staff Excel** card, shown with `hmrc.upload`. It reports how many staff were added, updated and skipped.
- **Search and filters:** a search box, plus Department and Branch filters.
- **Table:** Staff ID, Name, Designation, Department, Branch, Phone and Joined, 25 rows per page.
- **Detail dialog:** opens on a row click, in two parts, Basic and Statutory & Bank.
