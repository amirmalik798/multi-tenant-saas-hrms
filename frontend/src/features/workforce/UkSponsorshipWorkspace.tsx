"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Drawer";
import { Field, TextInput } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { Panel, PanelHeading } from "@/components/ui/Panel";
import { apiRequest } from "@/lib/api-client";
import { useWorkspace } from "@/components/layout/WorkspaceGate";
import { ProfilePhoto } from "@/components/ui/ProfilePhoto";

type SponsorshipIconName =
  | "calendar-clock"
  | "check-circle"
  | "download"
  | "file-check"
  | "file-text"
  | "search"
  | "trash";

function SponsorshipIcon({ name, size = 16 }: { name: SponsorshipIconName; size?: number }) {
  const common = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      {...common}
    >
      {name === "search" ? (
        <>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-4-4" />
        </>
      ) : null}
      {name === "file-check" ? (
        <>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6M8 14l2.5 2.5L16 11" />
        </>
      ) : null}
      {name === "file-text" ? (
        <>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <path d="M14 2v6h6M8 13h8M8 17h8" />
        </>
      ) : null}
      {name === "download" ? (
        <>
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <path d="m7 10 5 5 5-5M12 15V3" />
        </>
      ) : null}
      {name === "trash" ? (
        <>
          <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5" />
        </>
      ) : null}
      {name === "calendar-clock" ? (
        <>
          <rect x="3" y="4" width="18" height="17" rx="2" />
          <path d="M8 2v4M16 2v4M3 10h18" />
          <circle cx="15" cy="15" r="3.2" />
          <path d="M15 13.5V15l1.2.8" />
        </>
      ) : null}
      {name === "check-circle" ? (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="m8 12 2.5 2.5L16.5 9" />
        </>
      ) : null}
    </svg>
  );
}

type DocumentType =
  | "UK_NATIONALITY_EVIDENCE"
  | "UK_PASSPORT"
  | "UK_VISA"
  | "UK_CERTIFICATE_OF_SPONSORSHIP"
  | "UK_RIGHT_TO_WORK"
  | "UK_JOB_CONTRACT";

type DocumentField =
  | "nationality_evidence"
  | "passport"
  | "visa"
  | "certificate_of_sponsorship"
  | "right_to_work"
  | "job_contract";

type SponsorshipDocument = {
  type: DocumentType;
  file_name: string;
  content_type: string;
  file_size_bytes: number;
  version_number: number;
  uploaded_at: string;
  effective_from?: string | null;
  effective_to?: string | null;
  download_url: string;
};

type SponsorshipRecord = {
  id: string;
  employee_code: string;
  first_name: string;
  last_name: string;
  email: string;
  designation: string | null;
  employment_status: string;
  nationality: string | null;
  passport_expiry_date: string | null;
  visa_expiry_date: string | null;
  documents: SponsorshipDocument[];
  sponsorship_updated_at?: string | null;
};

type SponsorshipDetail = {
  nationality: string | null;
  passport_expiry_date: string | null;
  visa_expiry_date: string | null;
  documents: SponsorshipDocument[];
};

type FilterKey = "ALL" | "EXPIRING" | "EXPIRED" | "MISSING";

type ReminderRunResult = {
  documentsInWindow: number;
  sent: number;
  failed: number;
  skipped: number;
};

const DOCUMENT_FIELDS: {
  type: DocumentType;
  field: DocumentField;
  label: string;
  hint: string;
  core: boolean;
}[] = [
  { type: "UK_NATIONALITY_EVIDENCE", field: "nationality_evidence", label: "Nationality evidence", hint: "Optional evidence supporting the declared nationality.", core: false },
  { type: "UK_PASSPORT", field: "passport", label: "Passport", hint: "Current passport image or PDF.", core: true },
  { type: "UK_VISA", field: "visa", label: "Visa", hint: "Current visa or immigration permission evidence.", core: true },
  { type: "UK_CERTIFICATE_OF_SPONSORSHIP", field: "certificate_of_sponsorship", label: "Certificate of Sponsorship", hint: "Certificate of Sponsorship (CoS) evidence.", core: true },
  { type: "UK_RIGHT_TO_WORK", field: "right_to_work", label: "Right to work", hint: "Evidence retained for the right-to-work check.", core: true },
  { type: "UK_JOB_CONTRACT", field: "job_contract", label: "Job contract", hint: "Signed employment contract or offer document.", core: true },
];

const EMPTY_FILES: Record<DocumentField, File | null> = {
  nationality_evidence: null,
  passport: null,
  visa: null,
  certificate_of_sponsorship: null,
  right_to_work: null,
  job_contract: null,
};

function todayInTimeZone(timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return value("year") + "-" + value("month") + "-" + value("day");
}

function parseIsoCalendarDate(value: string): Date | null {
  const match = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(value);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));

  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return null;
  }

  return parsed;
}

function dayDifference(dateValue: string, today: string): number | null {
  const date = parseIsoCalendarDate(dateValue);
  const todayDate = parseIsoCalendarDate(today);
  if (!date || !todayDate) return null;
  return Math.round((date.getTime() - todayDate.getTime()) / 86400000);
}

function displayDate(value: string | null | undefined): string {
  if (!value) return "Not recorded";
  const date = parseIsoCalendarDate(value.slice(0, 10));
  if (!date) return "Not recorded";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}
function expiryState(value: string | null | undefined, today: string) {
  if (!value) return { label: "Not recorded", tone: "muted", days: null as number | null };
  const days = dayDifference(value.slice(0, 10), today);
  if (days === null) return { label: "Invalid date", tone: "muted", days: null as number | null };
  if (days < 0) return { label: "Expired", tone: "danger", days };
  if (days === 0) return { label: "Due today", tone: "danger", days };
  if (days <= 30) return { label: "Due within 30 days", tone: "danger", days };
  if (days <= 90) return { label: "Due within 90 days", tone: "warning", days };
  return { label: "On file", tone: "success", days };
}

function StatusPill({ label, tone }: { label: string; tone: string }) {
  const colors: Record<string, { background: string; color: string; border: string }> = {
    danger: { background: "rgba(201, 70, 70, .10)", color: "var(--danger, #b42318)", border: "rgba(201, 70, 70, .24)" },
    warning: { background: "rgba(190, 126, 32, .12)", color: "var(--warning, #9a6700)", border: "rgba(190, 126, 32, .28)" },
    success: { background: "rgba(38, 142, 91, .10)", color: "var(--success, #16794f)", border: "rgba(38, 142, 91, .24)" },
    muted: { background: "var(--surface-soft, rgba(120,120,120,.08))", color: "var(--muted)", border: "var(--border)" },
  };
  const style = colors[tone] ?? colors.muted;
  return <span style={{ display: "inline-flex", alignItems: "center", borderRadius: 999, padding: "4px 8px", border: "1px solid " + style.border, background: style.background, color: style.color, fontSize: 10, fontWeight: 700, whiteSpace: "nowrap" }}>{label}</span>;
}

function missingCoreDocuments(documents: SponsorshipDocument[]): number {
  const existing = new Set(documents.map((document) => document.type));
  return DOCUMENT_FIELDS.filter((document) => document.core && !existing.has(document.type)).length;
}

function documentExpiryValues(record: SponsorshipRecord): { type: DocumentType; date: string }[] {
  return record.documents
    .filter((document): document is SponsorshipDocument & { effective_to: string } => Boolean(document.effective_to))
    .map((document) => ({ type: document.type, date: document.effective_to.slice(0, 10) }));
}

function recordExpiryStates(record: SponsorshipRecord, today: string) {
  const documentDates = documentExpiryValues(record);
  const values = new Map<DocumentType, string>();

  for (const item of documentDates) values.set(item.type, item.date);
  if (!values.has("UK_PASSPORT") && record.passport_expiry_date) values.set("UK_PASSPORT", record.passport_expiry_date.slice(0, 10));
  if (!values.has("UK_VISA") && record.visa_expiry_date) values.set("UK_VISA", record.visa_expiry_date.slice(0, 10));

  return Array.from(values, ([type, date]) => ({
    type,
    date,
    state: expiryState(date, today),
  }));
}

function earliestExpiry(record: SponsorshipRecord, today: string) {
  const labels = new Map<DocumentType, string>(DOCUMENT_FIELDS.map((field) => [field.type, field.label]));
  return recordExpiryStates(record, today)
    .map((item) => ({
      label: labels.get(item.type) ?? item.type,
      date: item.date,
      days: item.state.days,
    }))
    .sort((left, right) => (left.days ?? Number.MAX_SAFE_INTEGER) - (right.days ?? Number.MAX_SAFE_INTEGER))[0] ?? null;
}

function getRecordStatus(
  record: SponsorshipRecord,
  today: string,
): { label: string; tone: string } {
  const expiries = recordExpiryStates(record, today);
  const expiryDays = expiries.map((item) => item.state.days).filter(
    (days): days is number => days !== null,
  );
  const passport = expiryState(record.passport_expiry_date, today);
  const visa = expiryState(record.visa_expiry_date, today);

  if (expiryDays.some((days) => days < 0)) {
    return { label: "Expired", tone: "danger" };
  }
  if (expiryDays.some((days) => days <= 90)) {
    return { label: "Expiring soon", tone: "warning" };
  }

  const incomplete =
    !record.nationality ||
    passport.days === null ||
    visa.days === null ||
    missingCoreDocuments(record.documents) > 0;

  return incomplete
    ? { label: "Incomplete", tone: "warning" }
    : { label: "Complete", tone: "success" };
}

export function UkSponsorshipWorkspace() {
  const fileInputIds = useRef<Record<DocumentType, string>>({
    UK_NATIONALITY_EVIDENCE: "uksp-file-UK_NATIONALITY_EVIDENCE",
    UK_PASSPORT: "uksp-file-UK_PASSPORT",
    UK_VISA: "uksp-file-UK_VISA",
    UK_CERTIFICATE_OF_SPONSORSHIP: "uksp-file-UK_CERTIFICATE_OF_SPONSORSHIP",
    UK_RIGHT_TO_WORK: "uksp-file-UK_RIGHT_TO_WORK",
    UK_JOB_CONTRACT: "uksp-file-UK_JOB_CONTRACT",
  });
  const { user, timeZone } = useWorkspace();
  const [records, setRecords] = useState<SponsorshipRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [noticeIsError, setNoticeIsError] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterKey>("ALL");
  const [selectedRecord, setSelectedRecord] = useState<SponsorshipRecord | null>(null);
  const [detail, setDetail] = useState<SponsorshipDetail | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [runningReminderJob, setRunningReminderJob] = useState(false);
  const [archivingType, setArchivingType] = useState<DocumentType | null>(null);
  const [drawerError, setDrawerError] = useState("");
  const [nationality, setNationality] = useState("");
  const [documentExpiryDates, setDocumentExpiryDates] = useState<Partial<Record<DocumentType, string>>>({});
  const [files, setFiles] = useState<Record<DocumentField, File | null>>(EMPTY_FILES);
  const requestId = useRef(0);

  const today = useMemo(() => todayInTimeZone(timeZone || "Africa/Kigali"), [timeZone]);
  const canUpdate = user.role === "ORGANIZATION_ADMIN" ||
    (user.role === "HR_MANAGER" && (user.permissions.includes("employee.create") || user.permissions.includes("employee.update")));
  const canArchive = user.role === "ORGANIZATION_ADMIN" ||
    (user.role === "HR_MANAGER" && user.permissions.includes("employee.update"));
  const canRunReminders = user.role === "ORGANIZATION_ADMIN" ||
    (user.role === "HR_MANAGER" &&
      (user.permissions.includes("employee.view") || user.permissions.includes("employee.update")));

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError("");
    try {
      const result = await apiRequest<{ employees?: SponsorshipRecord[] }>("/employees/uk-sponsorship");
      setRecords(Array.isArray(result.employees) ? result.employees : []);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to load UK sponsorship records.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredRecords = useMemo(() => {
    const query = search.trim().toLowerCase();
    return records.filter((record) => {
      const matchesQuery = !query || [
        record.first_name,
        record.last_name,
        record.employee_code,
        record.email,
        record.nationality ?? "",
      ].some((value) => value.toLowerCase().includes(query));
      if (!matchesQuery) return false;
      if (filter === "EXPIRED") {
        return recordExpiryStates(record, today).some((item) => item.state.days !== null && item.state.days < 0);
      }
      if (filter === "EXPIRING") {
        return recordExpiryStates(record, today).some((item) => item.state.days !== null && item.state.days >= 0 && item.state.days <= 90);
      }
      if (filter === "MISSING") return recordNeedsReview(record, today);
      return true;
    });
  }, [records, search, filter, today]);

  async function runExpiryReminders() {
    if (!canRunReminders || runningReminderJob) return;

    const confirmed = window.confirm(
      "Run UK sponsorship expiry reminders for this organization now? This sends all currently due reminder emails to eligible recipients. Reminders already sent successfully will be skipped.",
    );
    if (!confirmed) return;

    setRunningReminderJob(true);
    setNotice("");
    setNoticeIsError(false);

    try {
      const result = await apiRequest<ReminderRunResult>("/cron/uk-sponsorship-expiry-reminders", {
        method: "POST",
      });
      const documentsInWindow = Number.isFinite(result.documentsInWindow) ? result.documentsInWindow : 0;
      const sent = Number.isFinite(result.sent) ? result.sent : 0;
      const failed = Number.isFinite(result.failed) ? result.failed : 0;
      const skipped = Number.isFinite(result.skipped) ? result.skipped : 0;

      setNotice(
        "Reminder job completed. " +
          sent + " email" + (sent === 1 ? "" : "s") + " accepted by the email provider; " +
          documentsInWindow + " expiring document" + (documentsInWindow === 1 ? "" : "s") + " checked; " +
          failed + " failed; " + skipped + " skipped.",
      );
      setNoticeIsError(failed > 0);
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : "Unable to run UK sponsorship expiry reminders.");
      setNoticeIsError(true);
    } finally {
      setRunningReminderJob(false);
    }
  }

  async function loadDetail(employeeId: string, expectedRequestId?: number) {
    const result = await apiRequest<{ sponsorship?: SponsorshipDetail }>("/employees/" + encodeURIComponent(employeeId) + "/sponsorship");
    if (expectedRequestId !== undefined && expectedRequestId !== requestId.current) return;
    const sponsorship = result.sponsorship ?? {
      nationality: "",
      passport_expiry_date: null,
      visa_expiry_date: null,
      documents: [],
    };
    setDetail(sponsorship);
    setNationality(sponsorship.nationality ?? "");
    const initialDocumentExpiryDates = Object.fromEntries(
      sponsorship.documents
        .filter((document) => document.effective_to)
        .map((document) => [document.type, document.effective_to!.slice(0, 10)]),
    ) as Partial<Record<DocumentType, string>>;
    if (!initialDocumentExpiryDates.UK_PASSPORT && sponsorship.passport_expiry_date) {
      initialDocumentExpiryDates.UK_PASSPORT = sponsorship.passport_expiry_date.slice(0, 10);
    }
    if (!initialDocumentExpiryDates.UK_VISA && sponsorship.visa_expiry_date) {
      initialDocumentExpiryDates.UK_VISA = sponsorship.visa_expiry_date.slice(0, 10);
    }
    setDocumentExpiryDates(initialDocumentExpiryDates);
    setFiles(EMPTY_FILES);
  }

  async function openRecord(record: SponsorshipRecord) {
    const nextRequestId = ++requestId.current;
    setSelectedRecord(record);
    setDrawerOpen(true);
    setDetail(null);
    setDrawerError("");
    setDetailLoading(true);
    setFiles(EMPTY_FILES);
    try {
      await loadDetail(record.id, nextRequestId);
    } catch (caught) {
      if (nextRequestId === requestId.current) {
        setDrawerError(caught instanceof Error ? caught.message : "Unable to load sponsorship details.");
      }
    } finally {
      if (nextRequestId === requestId.current) setDetailLoading(false);
    }
  }

  async function submitSponsorship(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedRecord || saving || !canUpdate) return;
    if (nationality.trim().length < 2) {
      setDrawerError("Enter the employee's nationality before saving the sponsorship record.");
      return;
    }

    setSaving(true);
    setDrawerError("");
    try {
      const body = new FormData();
      body.set("nationality", nationality.trim());
      const passportExpiry = documentExpiryDates.UK_PASSPORT ?? "";
      const visaExpiry = documentExpiryDates.UK_VISA ?? "";
      body.set("passport_expiry_date", passportExpiry);
      body.set("visa_expiry_date", visaExpiry);
      for (const definition of DOCUMENT_FIELDS) {
        body.set("expiry_date_" + definition.type, documentExpiryDates[definition.type] ?? "");
      }
      for (const field of DOCUMENT_FIELDS) {
        const file = files[field.field];
        if (file) body.set(field.field, file, file.name);
      }
      await apiRequest("/employees/" + encodeURIComponent(selectedRecord.id) + "/sponsorship", {
        method: "PUT",
        body,
      });
      setNotice("UK sponsorship details and evidence were saved.");
      setNoticeIsError(false);
      setFiles(EMPTY_FILES);
      await Promise.all([load(true), loadDetail(selectedRecord.id)]);
    } catch (caught) {
      setDrawerError(caught instanceof Error ? caught.message : "Unable to save sponsorship details.");
    } finally {
      setSaving(false);
    }
  }

  async function archiveDocument(documentType: DocumentType, label: string) {
    if (!selectedRecord || !canArchive || archivingType) return;
    if (!window.confirm("Archive the current " + label + " from this employee's active sponsorship record? The file remains in document history.")) return;
    setArchivingType(documentType);
    setDrawerError("");
    try {
      await apiRequest(
        "/employees/" + encodeURIComponent(selectedRecord.id) + "/sponsorship/documents/" + encodeURIComponent(documentType),
        { method: "DELETE" },
      );
      await Promise.all([load(true), loadDetail(selectedRecord.id)]);
      setNotice(label + " was archived from the current record.");
      setNoticeIsError(false);
    } catch (caught) {
      setDrawerError(caught instanceof Error ? caught.message : "Unable to archive this document.");
    } finally {
      setArchivingType(null);
    }
  }

  const primaryExpiry = selectedRecord ? earliestExpiry(selectedRecord, today) : null;

  return (
    <>
      <PageHeader
        eyebrow="People compliance"
        title="UK sponsorship"
        description="Manage sponsorship details and evidence for UK-based workforce members. Date alerts are calculated against your organization time zone."
        action={canRunReminders ? (
          <Button
            variant="primary"
            busy={runningReminderJob}
            disabled={runningReminderJob}
            onClick={() => void runExpiryReminders()}
            leading={<SponsorshipIcon name="calendar-clock" size={15} />}
          >
            {runningReminderJob ? "Running reminders…" : "Run expiry reminders"}
          </Button>
        ) : null}
      />

      {notice ? <div className={noticeIsError ? "form-error" : "info-callout"} role={noticeIsError ? "alert" : "status"} style={{ marginBottom: 14 }}>{notice}</div> : null}
      {error ? <div className="form-error" role="alert" style={{ marginBottom: 14 }}>{error} <Button size="sm" variant="ghost" onClick={() => void load()}>Retry</Button></div> : null}

      <Panel>
        <PanelHeading
          title="Sponsorship records"
          description="All UK workforce profiles are included, including inactive profiles awaiting evidence or invitation retry."
        />
        <div className="toolbar">
          <div className="toolbar-left">
            <label className="search-field"><SponsorshipIcon name="search" size={15} /><input aria-label="Search UK sponsorship records" placeholder="Search name, employee code, email…" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
            <select className="filter-select" aria-label="Filter sponsorship records" value={filter} onChange={(event) => setFilter(event.target.value as FilterKey)}>
              <option value="ALL">All records</option>
              <option value="EXPIRING">Expiring within 90 days</option>
              <option value="EXPIRED">Expired</option>
              <option value="MISSING">Needs review</option>
            </select>
          </div>
          <div className="toolbar-right"><span style={{ color: "var(--muted)", fontSize: 11 }}>{loading ? "Loading…" : filteredRecords.length + " of " + records.length + " people"}</span></div>
        </div>

        {loading && !records.length ? <div className="loading-state">Loading UK sponsorship records…</div> : null}
        {!loading && !error && records.length === 0 ? (
          <div className="empty-state"><div className="state-icon"><SponsorshipIcon name="file-check" size={19} /></div><h3>No UK workforce members found</h3><p>Employees whose country is set to United Kingdom, UK, or GB will appear here.</p></div>
        ) : null}
        {!loading && records.length > 0 && filteredRecords.length === 0 ? (
          <div className="empty-state"><div className="state-icon"><SponsorshipIcon name="search" size={18} /></div><h3>No matching sponsorship records</h3><p>Change the search text or selected filter.</p></div>
        ) : null}

        {filteredRecords.length > 0 ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Employee</th><th>Passport expires</th><th>Visa expires</th><th>Documents</th><th>Record status</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {filteredRecords.map((record) => {
                  const recordStatus = getRecordStatus(record, today);
                  return (
                    <tr key={record.id}>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                          <ProfilePhoto
                            name={record.first_name + " " + record.last_name}
                            employeeId={record.id}
                          />
                          <div style={{ display: "grid", gap: 2, minWidth: 0 }}>
                            <span className="table-primary">{record.first_name} {record.last_name}</span>
                            <span className="table-secondary">{record.employee_code} · {record.employment_status.toLowerCase()}</span>
                          </div>
                        </div>
                      </td>
                      <td><span className="table-primary">{displayDate(record.passport_expiry_date)}</span></td>
                      <td><span className="table-primary">{displayDate(record.visa_expiry_date)}</span></td>
                      <td><span className="table-primary">{record.documents.length === 0 ? "No files" : record.documents.length + (record.documents.length === 1 ? " document" : " documents")}</span></td>
                      <td><StatusPill label={recordStatus.label} tone={recordStatus.tone} /></td>
                      <td><Button size="sm" variant="secondary" onClick={() => void openRecord(record)}>Manage</Button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </Panel>

      <Drawer
        open={drawerOpen}
        width="wide"
        title={selectedRecord ? selectedRecord.first_name + " " + selectedRecord.last_name : "UK sponsorship record"}
        description={selectedRecord ? selectedRecord.employee_code + " · " + selectedRecord.email : "Manage UK sponsorship metadata and evidence."}
        onClose={() => { if (!saving && !archivingType) setDrawerOpen(false); }}
        footer={<><Button variant="secondary" disabled={saving || Boolean(archivingType)} onClick={() => setDrawerOpen(false)}>Close</Button><Button variant="primary" busy={saving} disabled={!canUpdate || detailLoading || Boolean(archivingType)} onClick={() => document.querySelector<HTMLFormElement>("#uk-sponsorship-form")?.requestSubmit()}>Save sponsorship record</Button></>}
      >
        {detailLoading ? <div className="loading-state">Loading current sponsorship details…</div> : null}
        {drawerError ? <div className="form-error" role="alert" style={{ marginBottom: 12 }}>{drawerError}</div> : null}
        {detail && selectedRecord ? (
          <form id="uk-sponsorship-form" onSubmit={submitSponsorship}>
            {!canUpdate ? <div className="info-callout" style={{ marginBottom: 14 }}>You have read-only access to this sponsorship record.</div> : null}
            <div className="form-grid">
              <Field label="Nationality" hint="Required for a sponsorship record.">
                <TextInput value={nationality} onChange={(event) => setNationality(event.target.value)} maxLength={120} disabled={!canUpdate || saving} placeholder="Enter nationality" />
              </Field>
            </div>

            <div style={{ marginTop: 20, marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700 }}>Evidence files</h3>
              <p className="table-secondary" style={{ marginTop: 4 }}>Replacing a file creates a new version. Archiving removes it from the current record but retains the existing document history.</p>
            </div>

            <div style={{ display: "grid", gap: 12 }}>
              {DOCUMENT_FIELDS.map((definition) => {
                const existing = detail.documents.find((document) => document.type === definition.type);
                const selectedFile = files[definition.field];
                return (
                  <section key={definition.type} style={{ padding: 12, border: "1px solid var(--border)", borderRadius: 12, background: "var(--surface)" }}>
                    <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                      <div style={{ minWidth: 0 }}>
                        <strong style={{ display: "block", fontSize: 12 }}>{definition.label}{definition.core ? " · key evidence slot" : " · optional"}</strong>
                        <span className="table-secondary">{definition.hint}</span>
                      </div>
                      {existing ? <StatusPill label={"Version " + existing.version_number + " on file"} tone="success" /> : <StatusPill label="No current file" tone="muted" />}
                    </div>
                    <Field
                      label="Document expiry date"
                      hint="Optional. Leave blank if this document has no expiry date."
                    >
                      <TextInput
                        type="date"
                        value={documentExpiryDates[definition.type] ?? ""}
                        disabled={!canUpdate || saving || Boolean(archivingType)}
                        onChange={(event) => {
                          const nextValue = event.target.value;
                          setDocumentExpiryDates((current) => ({ ...current, [definition.type]: nextValue }));
                        }}
                      />
                    </Field>
                    {existing ? (
                      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 9 }}>
                        <SponsorshipIcon name="file-text" size={14} />
                        <span className="table-secondary" style={{ flex: "1 1 220px" }}>
                          {existing.file_name} · Uploaded {displayDate(existing.uploaded_at)}
                          {existing.effective_to ? " · Expires " + displayDate(existing.effective_to) : " · No expiry date"}
                        </span>
                        <a className="button button-sm button-ghost" href={"/api/backend" + existing.download_url}><SponsorshipIcon name="download" size={13} /> Download</a>
                        {canArchive ? <Button size="sm" variant="ghost" disabled={Boolean(archivingType) || saving} type="button" onClick={() => void archiveDocument(definition.type, definition.label)} leading={<SponsorshipIcon name="trash" size={13} />}>{archivingType === definition.type ? "Archiving…" : "Archive"}</Button> : null}
                      </div>
                    ) : null}
                    <Field label={existing ? "Replace current file" : "Upload file"} hint="PDF, JPEG, PNG, WebP, or UTF-8 text. Maximum 10 MB per file.">
                      <TextInput
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,application/pdf,image/jpeg,image/png,image/webp,text/plain"
                        disabled={!canUpdate || saving || Boolean(archivingType)}
                        onChange={(event) => setFiles((current) => ({ ...current, [definition.field]: event.target.files?.[0] ?? null }))}
                      />
                    </Field>
                    {selectedFile ? <span className="table-secondary" style={{ display: "block", marginTop: 5 }}>Selected: {selectedFile.name}</span> : null}
                  </section>
                );
              })}
            </div>
            {primaryExpiry ? <div className="info-callout" style={{ marginTop: 14 }}><SponsorshipIcon name="calendar-clock" size={15} /> Nearest expiry: {primaryExpiry.label} · {displayDate(primaryExpiry.date)}.</div> : null}
            <div className="info-callout" style={{ marginTop: 14 }}><SponsorshipIcon name="check-circle" size={15} /> Expiry states are operational reminders, not a legal assessment of immigration or right-to-work status.</div>
          </form>
        ) : null}
      </Drawer>
    </>
  );
}