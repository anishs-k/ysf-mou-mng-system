/**
 * Purpose: SPEC-39's Employee Access table, under the Permission Matrix on the
 * Roles & Permissions screen. Lists HMRC employees 5 a page, searchable by Staff
 * ID or name, with the role that applies (their login's role, else their
 * department's) and the access they end up with. Edit opens one employee's View /
 * Change ticks, starting from what they have now; ticks that differ from the role
 * are marked, Save asks for confirmation and stores only that difference, and
 * "Reset to role" drops it. Admin is locked. The card opens when its heading is clicked.
 */

import { PERMISSION_SECTIONS } from "@mou/domain";
import type { Permission, PermissionSection } from "@mou/domain";
import { useEffect, useState } from "react";

import { fetchEmployeeAccess, saveEmployeeAccess } from "../api/client.ts";
import type { EmployeeAccess, EmployeeAccessPage } from "../api/client.ts";
import { TextInput } from "../ui/form.tsx";
import { Icon } from "../ui/Icon.tsx";
import { Pager } from "../ui/Pager.tsx";
import { Button, Card } from "../ui/primitives.tsx";
import { permissionLabel, roleLabel, toggle } from "./permission-labels.ts";
import { Tick } from "./PermissionTick.tsx";
import { SectionToggle } from "./SectionToggle.tsx";

const PAGE_SIZE = 5;
const SEARCH_DEBOUNCE_MS = 300;
const MAX_CHIPS = 3;
const ALERT_CLASS = "rounded-lg px-4 py-3 text-sm font-medium bg-[#FEE2E2] text-[#B91C1C] border border-[#FECACA]";
const SUCCESS_CLASS = "rounded-lg px-4 py-3 text-sm font-medium bg-green-50 text-green-800 border border-green-200";

/** "Company ✏️" for a section the employee may change, "Company 👁" for one they may only see. */
function accessChips(permissions: readonly Permission[]): string[] {
  return PERMISSION_SECTIONS.flatMap((section) => {
    if (section.change !== undefined && permissions.includes(section.change)) return [`${section.label} ✏️`];
    if (section.view !== undefined && permissions.includes(section.view)) return [`${section.label} 👁`];
    return [];
  });
}

function roleNote(employee: EmployeeAccess): string {
  if (employee.roleSource === "login") return `login: ${employee.username ?? ""}`;
  if (employee.roleSource === "department") return "from department · no login";
  return "no login";
}

function AccessSummary({ employee }: { employee: EmployeeAccess }) {
  const chips = accessChips(employee.permissions);
  const custom = employee.grants.length > 0 || employee.revokes.length > 0;
  if (employee.locked) return <span className="text-xs text-muted-foreground">Everything (Admin)</span>;
  return (
    <div className="flex flex-wrap items-center gap-1" title={chips.join(", ")}>
      {chips.length === 0 && <span className="text-xs text-muted-foreground">No access</span>}
      {chips.slice(0, MAX_CHIPS).map((chip) => (
        <span key={chip} className="rounded border border-border bg-muted px-1.5 py-0.5 text-[11px] text-foreground whitespace-nowrap">
          {chip}
        </span>
      ))}
      {chips.length > MAX_CHIPS && <span className="text-[11px] text-muted-foreground">+{chips.length - MAX_CHIPS} more</span>}
      {custom && (
        <span className="rounded border border-[#F5C26B] bg-[#FFF8EB] px-1.5 py-0.5 text-[11px] font-semibold text-[#8A5A00]">Custom</span>
      )}
    </div>
  );
}

interface EditorProps {
  readonly employee: EmployeeAccess;
  readonly onSaved: (employee: EmployeeAccess) => void;
  readonly onClose: () => void;
}

function EmployeeEditor({ employee, onSaved, onClose }: EditorProps) {
  const [draft, setDraft] = useState<readonly Permission[]>(employee.permissions);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const added = draft.filter((permission) => !employee.permissions.includes(permission));
  const removed = employee.permissions.filter((permission) => !draft.includes(permission));
  const changed = added.length + removed.length > 0;

  const flip = (section: PermissionSection, kind: "view" | "change") => {
    setConfirming(false);
    setDraft((current) => toggle(current, section, kind));
  };

  const save = (permissions: readonly Permission[]) => {
    setBusy(true);
    setError("");
    saveEmployeeAccess(employee.staffId, permissions)
      .then(onSaved)
      .catch((saveError: unknown) => setError(saveError instanceof Error ? saveError.message : "Could not save the access."))
      .finally(() => {
        setBusy(false);
        setConfirming(false);
      });
  };

  const toneOf = (permission: Permission): "added" | "removed" | undefined => {
    const inRole = employee.rolePermissions.includes(permission);
    const has = draft.includes(permission);
    if (has && !inRole) return "added";
    if (!has && inRole) return "removed";
    return undefined;
  };

  return (
    <div className="mt-4 rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
        <div>
          <p className="text-sm font-semibold text-foreground">
            {employee.staffName} <span className="mono text-muted-foreground">({employee.staffId})</span>
          </p>
          <p className="text-xs text-muted-foreground">
            Role: {employee.role === null ? "none" : roleLabel(employee.role)} · {roleNote(employee)}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={busy || (employee.grants.length === 0 && employee.revokes.length === 0)}
            onClick={() => save(employee.rolePermissions)}
          >
            Reset to role
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={onClose}>
            Close
          </Button>
          <Button size="sm" disabled={!changed || busy} onClick={() => setConfirming(true)}>
            <Icon name="check" className="w-3.5 h-3.5" strokeWidth={2.5} />
            Save{changed && ` (${added.length + removed.length})`}
          </Button>
        </div>
      </div>

      {error !== "" && (
        <div role="alert" className={`${ALERT_CLASS} mb-3`}>
          {error}
        </div>
      )}

      {confirming && (
        <div className="mb-3 rounded-lg border border-[#F5C26B] bg-[#FFF8EB] p-4 text-sm">
          <p className="font-semibold mb-2">This changes {employee.staffName}'s access only:</p>
          {added.length > 0 && <p className="text-green-700">+ {added.map(permissionLabel).join(", ")}</p>}
          {removed.length > 0 && <p className="text-[#B91C1C]">− {removed.map(permissionLabel).join(", ")}</p>}
          <div className="flex gap-2 mt-3">
            <Button size="sm" onClick={() => save(draft)} disabled={busy}>
              {busy ? "Saving…" : "Confirm save"}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setConfirming(false)} disabled={busy}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left">
              <th className="py-2 pr-4 font-semibold text-muted-foreground">Section</th>
              <th className="py-2 px-3 font-semibold text-muted-foreground">Access</th>
            </tr>
          </thead>
          <tbody>
            {PERMISSION_SECTIONS.map((section) => (
              <tr key={section.label} className="border-b border-border last:border-0">
                <td className="py-2 pr-4 text-foreground">{section.label}</td>
                <td className="py-2 px-3">
                  <div className="flex gap-3">
                    {(["view", "change"] as const).map((kind) => {
                      const permission = section[kind];
                      if (permission === undefined) return null;
                      return (
                        <Tick
                          key={kind}
                          checked={draft.includes(permission)}
                          locked={busy}
                          tone={toneOf(permission)}
                          label={`${employee.staffName} ${section.label} ${kind === "view" ? "View" : "Change"}`}
                          onChange={() => flip(section, kind)}
                        />
                      );
                    })}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground mt-3">
        <span className="rounded bg-green-50 px-1 text-green-800">Green</span> = extra for this employee,{" "}
        <span className="rounded bg-red-50 px-1 text-[#B91C1C] line-through">red</span> = taken away from the role. It applies on the
        employee's login (linked by Staff ID in User Management).
      </p>
    </div>
  );
}

/** `version` changes after a role save, so the roles' access is read again. */
export function EmployeeAccessCard({ version }: { readonly version: number }) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<EmployeeAccessPage | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<EmployeeAccess | null>(null);
  const [reload, setReload] = useState(0);
  /** Opens only when the heading is clicked; nothing is loaded until then. */
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(query.trim());
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetchEmployeeAccess(search, page)
      .then((loaded) => {
        if (cancelled) return;
        setResult(loaded);
        setError("");
      })
      .catch(() => {
        if (!cancelled) setError("Could not load the employees. Please try again.");
      });
    return () => {
      cancelled = true;
    };
  }, [open, search, page, version, reload]);

  const first = result === null || result.total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const last = result === null ? 0 : Math.min(page * PAGE_SIZE, result.total);

  return (
    <Card className="p-5">
      <div className={`flex flex-wrap items-center justify-between gap-4 ${open ? "mb-4" : ""}`}>
        <SectionToggle title="Employee Access" open={open} onToggle={() => setOpen((current) => !current)} />
        {open && (
          <div className="w-full sm:w-80">
            <TextInput ariaLabel="Search employees" placeholder="Search by Staff ID or name" value={query} onChange={setQuery} />
          </div>
        )}
      </div>

      {open && (
        <>
          {error !== "" && (
            <div role="alert" className={`${ALERT_CLASS} mb-3`}>
              {error}
            </div>
          )}
          {notice !== "" && (
            <div role="status" className={`${SUCCESS_CLASS} mb-3`}>
              {notice}
            </div>
          )}

          {result === null ? (
            <p className="text-sm text-muted-foreground py-6 text-center">{error === "" ? "Loading…" : ""}</p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left">
                      <th className="py-2 pr-4 font-semibold text-muted-foreground whitespace-nowrap">Staff ID</th>
                      <th className="py-2 px-3 font-semibold text-muted-foreground">Name</th>
                      <th className="py-2 px-3 font-semibold text-muted-foreground">Department</th>
                      <th className="py-2 px-3 font-semibold text-muted-foreground">Role</th>
                      <th className="py-2 px-3 font-semibold text-muted-foreground">Access</th>
                      <th className="py-2 pl-3" />
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-muted-foreground">
                          No employee matches this search.
                        </td>
                      </tr>
                    )}
                    {result.rows.map((employee) => (
                      <tr
                        key={employee.staffId}
                        className={`border-b border-border last:border-0 ${editing?.staffId === employee.staffId ? "bg-[#E8F0FB]" : ""}`}
                      >
                        <td className="py-2.5 pr-4 mono whitespace-nowrap">{employee.staffId}</td>
                        <td className="py-2.5 px-3 font-medium text-foreground">{employee.staffName}</td>
                        <td className="py-2.5 px-3 text-muted-foreground">{employee.department ?? "—"}</td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className="font-medium text-foreground">{employee.role === null ? "—" : roleLabel(employee.role)}</span>
                          <span className="block text-[11px] text-muted-foreground">{roleNote(employee)}</span>
                        </td>
                        <td className="py-2.5 px-3">
                          <AccessSummary employee={employee} />
                        </td>
                        <td className="py-2.5 pl-3 text-right">
                          {employee.locked ? (
                            <span className="inline-flex text-muted-foreground" title="Admin always has every permission">
                              <Icon name="lock" className="w-3.5 h-3.5" />
                            </span>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setNotice("");
                                setEditing(employee);
                              }}
                            >
                              Edit
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pager
                page={page}
                total={result.total}
                pageSize={PAGE_SIZE}
                onPage={setPage}
                caption={`${first}–${last} of ${result.total} employees`}
              />
            </>
          )}

          {editing !== null && (
            <EmployeeEditor
              key={`${editing.staffId}-${reload}`}
              employee={editing}
              onClose={() => setEditing(null)}
              onSaved={(saved) => {
                setEditing(saved);
                setNotice(`${saved.staffName}'s access saved.`);
                setReload((count) => count + 1);
              }}
            />
          )}
        </>
      )}
    </Card>
  );
}
