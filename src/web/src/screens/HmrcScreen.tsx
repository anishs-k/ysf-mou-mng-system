/**
 * Purpose: SPEC-37's HMRC screen at /hmrc - the staff register from the PagarBook
 * "Staff Details" export. Upload Staff Excel (roles with "hmrc.upload") adds new
 * staff and updates existing ones by Staff ID; the table lists staff with search,
 * department and branch filters and paging; a row opens the full details, where
 * Aadhar, PAN, UAN, ESI, PF and bank account arrive masked unless the role holds
 * "hmrc.sensitive" - and even then stay hidden until "Show" is pressed.
 */

import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, ReactNode } from "react";

import { fetchStaff, fetchStaffDetail, fetchStaffFilterOptions, uploadStaffFile } from "../api/client.ts";
import type { StaffDetail, StaffFilters, StaffListResponse, StaffUploadResult } from "../api/client.ts";
import { can } from "../ui/access.ts";
import { Field, SelectInput } from "../ui/form.tsx";
import { PENDING_FIGURE, formatCalendarDate } from "../ui/format.ts";
import { Icon } from "../ui/Icon.tsx";
import { ScreenFrame } from "../ui/layout/AppShell.tsx";
import { Pager } from "../ui/Pager.tsx";
import { Button, Card, SectionTitle } from "../ui/primitives.tsx";
import { useSession } from "../ui/session.ts";

const PAGE_SIZE = 25;
const SEARCH_DEBOUNCE_MS = 300;
const NO_FILTERS: StaffFilters = { q: "", department: "", branch: "" };
const ALERT_CLASS = "rounded-lg px-4 py-3 text-sm font-medium bg-[#FEE2E2] text-[#B91C1C] border border-[#FECACA]";
const SUCCESS_CLASS = "rounded-lg px-4 py-3 text-sm font-medium bg-green-50 text-green-800 border border-green-200";
const HEADINGS = ["Staff ID", "Name", "Designation", "Department", "Branch", "Phone", "Joined"] as const;

const show = (value: string | null): string => (value === null || value.trim() === "" ? PENDING_FIGURE : value);

function UploadCard({ onUploaded }: { readonly onUploaded: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<StaffUploadResult | null>(null);
  const [error, setError] = useState("");

  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file === undefined) return;
    setBusy(true);
    setError("");
    setResult(null);
    uploadStaffFile(file)
      .then((uploaded) => {
        setResult(uploaded);
        onUploaded();
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Upload failed."))
      .finally(() => setBusy(false));
  };

  return (
    <Card className="p-5">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex-1">
          <SectionTitle>Upload Staff Excel</SectionTitle>
          <p className="text-xs text-muted-foreground">
            The PagarBook "Staff Details" export (.xlsx). New Staff IDs are added, existing ones updated.
          </p>
        </div>
        <input ref={input} type="file" accept=".xlsx" className="hidden" onChange={pick} />
        <Button size="sm" onClick={() => input.current?.click()} disabled={busy}>
          <Icon name="upload" />
          {busy ? "Uploading…" : "Upload Staff Excel"}
        </Button>
      </div>
      {error !== "" && (
        <div role="alert" className={`${ALERT_CLASS} mt-4`}>
          {error}
        </div>
      )}
      {result !== null && (
        <div role="status" className={`${SUCCESS_CLASS} mt-4`}>
          {result.inserted} added, {result.updated} updated
          {result.skipped > 0 && `, ${result.skipped} skipped`}.
          {result.errors.length > 0 && (
            <ul className="mt-2 text-xs list-disc pl-5">
              {result.errors.slice(0, 10).map((issue) => (
                <li key={`${issue.row}-${issue.message}`}>
                  Row {issue.row}: {issue.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}

function DetailItem({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div>
      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-0.5">{label}</p>
      <div className="text-sm font-semibold text-foreground break-words">{children}</div>
    </div>
  );
}

function StaffDialog({ id, onClose }: { readonly id: string; readonly onClose: () => void }) {
  const [staff, setStaff] = useState<StaffDetail | null>(null);
  const [error, setError] = useState("");
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchStaffDetail(id)
      .then((detail) => {
        if (!cancelled) setStaff(detail);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "Could not load the staff member.");
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  /** Full numbers reach only roles with "hmrc.sensitive"; even then they stay hidden until Show. */
  const secret = (value: string | null): string => {
    if (value === null) return PENDING_FIGURE;
    if (staff?.sensitiveMasked === false && !revealed) return value.length <= 4 ? "X".repeat(value.length) : `${"X".repeat(value.length - 4)}${value.slice(-4)}`;
    return value;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" className="bg-white rounded-xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <h3 className="font-bold text-lg text-foreground">{staff?.staffName ?? "Staff member"}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="text-muted-foreground hover:text-foreground">
            <Icon name="close" />
          </button>
        </div>
        <div className="p-6 space-y-6">
          {error !== "" && (
            <div role="alert" className={ALERT_CLASS}>
              {error}
            </div>
          )}
          {staff === null && error === "" && <p className="text-sm text-muted-foreground">Loading…</p>}
          {staff !== null && (
            <>
              <section>
                <SectionTitle>Basic</SectionTitle>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                  <DetailItem label="Staff ID">{staff.staffId}</DetailItem>
                  <DetailItem label="Designation">{show(staff.designation)}</DetailItem>
                  <DetailItem label="Department">{show(staff.department)}</DetailItem>
                  <DetailItem label="Branch">{show(staff.branch)}</DetailItem>
                  <DetailItem label="Date of Joining">{staff.dateOfJoining === null ? PENDING_FIGURE : formatCalendarDate(staff.dateOfJoining)}</DetailItem>
                  <DetailItem label="Phone">{show(staff.phone)}</DetailItem>
                  <DetailItem label="Email">{show(staff.email)}</DetailItem>
                  <DetailItem label="Gender">{show(staff.gender)}</DetailItem>
                  <DetailItem label="Blood Group">{show(staff.bloodGroup)}</DetailItem>
                  <DetailItem label="Date of Birth">{staff.dateOfBirth === null ? PENDING_FIGURE : formatCalendarDate(staff.dateOfBirth)}</DetailItem>
                  <DetailItem label="Marital Status">{show(staff.maritalStatus)}</DetailItem>
                </div>
              </section>
              <section>
                <div className="flex items-center justify-between mb-2">
                  <SectionTitle>Statutory & Bank</SectionTitle>
                  {staff.sensitiveMasked ? (
                    <span className="text-xs text-muted-foreground">Numbers are masked for your role</span>
                  ) : (
                    <button type="button" onClick={() => setRevealed((shown) => !shown)} className="text-xs font-semibold text-[#1B5FAE] hover:underline inline-flex items-center gap-1">
                      <Icon name={revealed ? "eyeOff" : "eye"} className="w-4 h-4" />
                      {revealed ? "Hide" : "Show"}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                  <DetailItem label="Aadhar Number">{secret(staff.aadharNumber)}</DetailItem>
                  <DetailItem label="PAN Number">{secret(staff.panNumber)}</DetailItem>
                  <DetailItem label="UAN Number">{secret(staff.uanNumber)}</DetailItem>
                  <DetailItem label="ESI Number">{secret(staff.esiNumber)}</DetailItem>
                  <DetailItem label="PF Number">{secret(staff.pfNumber)}</DetailItem>
                  <DetailItem label="Bank Name">{show(staff.bankName)}</DetailItem>
                  <DetailItem label="Account Number">{secret(staff.bankAccountNumber)}</DetailItem>
                  <DetailItem label="Account Name">{show(staff.bankAccountName)}</DetailItem>
                  <DetailItem label="IFSC">{show(staff.bankIfsc)}</DetailItem>
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function HmrcScreen() {
  const { user } = useSession();
  const [filters, setFilters] = useState<StaffFilters>(NO_FILTERS);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<StaffListResponse | null>(null);
  const [options, setOptions] = useState<{ departments: readonly string[]; branches: readonly string[] }>({ departments: [], branches: [] });
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilters((current) => (current.q === query ? current : { ...current, q: query }));
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    fetchStaffFilterOptions()
      .then((loaded) => {
        if (!cancelled) setOptions(loaded);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [reload]);

  useEffect(() => {
    let cancelled = false;
    fetchStaff(filters, page, PAGE_SIZE)
      .then((loaded) => {
        if (!cancelled) {
          setResult(loaded);
          setError("");
        }
      })
      .catch((reason: unknown) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "Could not load staff.");
      });
    return () => {
      cancelled = true;
    };
  }, [filters, page, reload]);

  const update = (patch: Partial<StaffFilters>) => {
    setFilters((current) => ({ ...current, ...patch }));
    setPage(1);
  };
  const toOptions = (values: readonly string[]) => values.map((value) => ({ value, label: value }));

  return (
    <ScreenFrame title="HMRC" subtitle="Staff details from PagarBook" contentClassName="p-4 md:p-6 max-w-7xl mx-auto w-full space-y-4">
      {can(user, "hmrc.upload") && <UploadCard onUploaded={() => setReload((count) => count + 1)} />}
      {error !== "" && (
        <div role="alert" className={ALERT_CLASS}>
          {error}
        </div>
      )}
      <Card className="p-0">
        <div className="flex flex-col lg:flex-row gap-3 p-5 border-b border-border">
          <input
            placeholder="Search by name, Staff ID, phone or email…"
            aria-label="Search staff"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="flex-1 h-10 px-3 border border-border rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-ring"
          />
          <div className="flex gap-3">
            <Field className="flex-1 sm:w-48">
              <SelectInput ariaLabel="Department" options={toOptions(options.departments)} value={filters.department} onChange={(department) => update({ department })} />
            </Field>
            <Field className="flex-1 sm:w-48">
              <SelectInput ariaLabel="Branch" options={toOptions(options.branches)} value={filters.branch} onChange={(branch) => update({ branch })} />
            </Field>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left">
                {HEADINGS.map((heading) => (
                  <th key={heading} className="px-5 py-3 text-xs font-bold text-muted-foreground uppercase tracking-wide whitespace-nowrap">
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result === null ? (
                <tr>
                  <td colSpan={HEADINGS.length} className="px-5 py-8 text-center text-muted-foreground">
                    Loading…
                  </td>
                </tr>
              ) : result.rows.length === 0 ? (
                <tr>
                  <td colSpan={HEADINGS.length} className="px-5 py-8 text-center text-muted-foreground">
                    No staff found{can(user, "hmrc.upload") ? " - upload the PagarBook Staff Details file above." : "."}
                  </td>
                </tr>
              ) : (
                result.rows.map((row) => (
                  <tr key={row.id} onClick={() => setSelected(row.id)} className="border-b border-border last:border-0 hover:bg-[#E8F0FB] cursor-pointer">
                    <td className="px-5 py-3 mono text-xs">{row.staffId}</td>
                    <td className="px-5 py-3 font-semibold text-foreground">{row.staffName}</td>
                    <td className="px-5 py-3">{show(row.designation)}</td>
                    <td className="px-5 py-3">{show(row.department)}</td>
                    <td className="px-5 py-3">{show(row.branch)}</td>
                    <td className="px-5 py-3 whitespace-nowrap">{show(row.phone)}</td>
                    <td className="px-5 py-3 whitespace-nowrap">{row.dateOfJoining === null ? PENDING_FIGURE : formatCalendarDate(row.dateOfJoining)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {result !== null && result.total > 0 && (
          <Pager page={page} total={result.total} pageSize={PAGE_SIZE} onPage={setPage} caption={`${result.total} staff`} />
        )}
      </Card>
      {selected !== null && <StaffDialog id={selected} onClose={() => setSelected(null)} />}
    </ScreenFrame>
  );
}
