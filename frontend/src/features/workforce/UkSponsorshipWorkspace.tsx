"use client";
import { EmailAddress } from "@/components/ui/EmailAddress";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Drawer";
import { Field, SelectInput, TextInput } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { Panel, PanelHeading } from "@/components/ui/Panel";
import { apiRequest } from "@/lib/api-client";
import { useWorkspace } from "@/components/layout/WorkspaceGate";
import { ProfilePhoto } from "@/components/ui/ProfilePhoto";
import { CitySelect } from "@/components/ui/CitySelect";
import {
  COUNTRY_OPTIONS,
  CountrySelect,
  countryOption,
  isCallingCodeOnly,
  replacePhoneCountryCode,
} from "@/components/ui/CountryPhoneFields";
import { loadAllPages } from "@/lib/paginated-data";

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
  document_number?: string | null;
  metadata?: {
    documentNumber?: string | null;
    issuingAuthority?: string | null;
    issuingCountry?: string | null;
    issueDate?: string | null;
  };
  download_url: string;
};

type DocumentMetadataField =
  | "documentNumber"
  | "issuingAuthority"
  | "issuingCountry"
  | "issueDate";
type DocumentMetadataState = Partial<Record<DocumentType, Partial<Record<DocumentMetadataField, string>>>>;

type SponsorshipRecord = {
  id: string;
  employee_code: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  city: string | null;
  country: string | null;
  designation: string | null;
  workforce_role: string | null;
  department_name: string | null;
  department_id?: string | null;
  manager_id?: string | null;
  manager_name: string | null;
  joining_date: string | null;
  employment_status: string;
  nationality: string | null;
  passport_expiry_date: string | null;
  visa_expiry_date: string | null;
  documents: SponsorshipDocument[];
  document_metadata?: Partial<Record<DocumentType, {
    documentNumber?: string | null;
    issuingAuthority?: string | null;
    issuingCountry?: string | null;
    issueDate?: string | null;
    expiryDate?: string | null;
  }>>;
  sponsorship_updated_at?: string | null;
};

type SponsorshipDetail = {
  employee_profile?: EmployeeProfileData | null;
  nationality: string | null;
  passport_expiry_date: string | null;
  visa_expiry_date: string | null;
  documents: SponsorshipDocument[];
  document_metadata?: Partial<Record<DocumentType, {
    documentNumber?: string | null;
    issuingAuthority?: string | null;
    issuingCountry?: string | null;
    issueDate?: string | null;
    expiryDate?: string | null;
  }>>;
};

type EmployeeProfileData = {
  employee_code: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  country: string | null;
  city: string | null;
  designation: string;
  joining_date: string | null;
  workforce_role: string;
  department_id: string | null;
  department_name: string | null;
  manager_id: string | null;
  manager_name: string | null;
  emergency_contact_name: string | null;
  emergency_contact_relationship: string | null;
  emergency_contact_phone: string | null;
};

type EmployeeProfileForm = {
  employee_code: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  country: string;
  city: string;
  designation: string;
  joining_date: string;
  workforce_role: string;
  department_id: string;
  manager_id: string;
  emergency_contact_name: string;
  emergency_contact_relationship: string;
  emergency_contact_phone: string;
};

type DepartmentOption = {
  id: string;
  name: string;
  status?: string;
  manager_id?: string | null;
  manager_name?: string | null;
};

type ManagerOption = {
  id: string;
  employee_code: string;
  first_name: string;
  last_name: string;
  workforce_role: string;
  is_primary_hr_manager?: boolean;
};

const blankEmployeeProfileForm = (): EmployeeProfileForm => ({
  employee_code: "",
  first_name: "",
  last_name: "",
  email: "",
  phone: "",
  country: "",
  city: "",
  designation: "",
  joining_date: "",
  workforce_role: "EMPLOYEE",
  department_id: "",
  manager_id: "",
  emergency_contact_name: "",
  emergency_contact_relationship: "",
  emergency_contact_phone: "",
});

function detectCountryFromPhone(phone: string, preferredCountry?: string): string | null {
  const value = phone.trim();
  if (!value.startsWith("+")) return null;
  const digits = value.replace(/\D/g, "");
  if (!digits) return null;

  const matches = COUNTRY_OPTIONS
    .filter((country) => digits.startsWith(country.callingCode))
    .sort((left, right) => right.callingCode.length - left.callingCode.length);
  const preferred = countryOption(preferredCountry);
  return matches.find((country) => country.code === preferred?.code)?.name ?? matches[0]?.name ?? null;
}

function toEmployeeProfileForm(profile: EmployeeProfileData): EmployeeProfileForm {
  const savedPhone = profile.phone ?? "";
  const detectedCountry = detectCountryFromPhone(savedPhone, profile.country || undefined);
  const country = profile.country || detectedCountry || "";
  const phone = country ? replacePhoneCountryCode(savedPhone, country, country) : savedPhone;
  return {
    employee_code: profile.employee_code ?? "",
    first_name: profile.first_name ?? "",
    last_name: profile.last_name ?? "",
    email: profile.email ?? "",
    phone,
    country,
    city: profile.city ?? "",
    designation: profile.designation ?? "",
    joining_date: profile.joining_date?.slice(0, 10) ?? "",
    workforce_role: profile.workforce_role ?? "EMPLOYEE",
    department_id: profile.department_id ?? "",
    manager_id: profile.manager_id ?? "",
    emergency_contact_name: profile.emergency_contact_name ?? "",
    emergency_contact_relationship: profile.emergency_contact_relationship ?? "",
    emergency_contact_phone: profile.emergency_contact_phone ?? "",
  };
}

type FilterKey = "ALL" | "COMPLETE" | "EXPIRING" | "EXPIRED" | "MISSING";
type SponsorshipSortBy = "name" | "employee_code" | "department" | "designation" | "workforce_role" | "employment_status" | "joining_date" | "compliance_status" | "nearest_expiry" | "updated_at";
type SortDirection = "asc" | "desc";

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
  { type: "UK_NATIONALITY_EVIDENCE", field: "nationality_evidence", label: "Nationality evidence (Driving licence or ID card)", hint: "Optional evidence supporting the declared nationality.", core: false },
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

function isUkCountryValue(value: string): boolean {
  return ["united kingdom", "uk", "gb"].includes(value.trim().toLowerCase());
}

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
  const values = new Map<DocumentType, string>();
  for (const document of record.documents) {
    if (document.effective_to) values.set(document.type, document.effective_to.slice(0, 10));
  }
  for (const [type, metadata] of Object.entries(record.document_metadata ?? {}) as [DocumentType, { expiryDate?: string | null }][]) {
    if (!values.has(type) && metadata?.expiryDate) values.set(type, metadata.expiryDate.slice(0, 10));
  }
  return Array.from(values, ([type, date]) => ({ type, date }));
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

function documentExpiryDate(record: SponsorshipRecord, type: DocumentType): string | null {
  const document = record.documents.find((item) => item.type === type);
  if (document?.effective_to) return document.effective_to.slice(0, 10);
  const savedExpiry = record.document_metadata?.[type]?.expiryDate;
  if (savedExpiry) return savedExpiry.slice(0, 10);
  if (type === "UK_PASSPORT") return record.passport_expiry_date?.slice(0, 10) ?? null;
  if (type === "UK_VISA") return record.visa_expiry_date?.slice(0, 10) ?? null;
  return null;
}

function sponsorshipSortValue(record: SponsorshipRecord, sortBy: SponsorshipSortBy, today: string): string | null {
  switch (sortBy) {
    case "name":
      return [record.first_name, record.last_name].filter(Boolean).join(" ").trim() || null;
    case "employee_code":
      return record.employee_code || null;
    case "department":
      return record.department_name || null;
    case "designation":
      return record.designation || null;
    case "workforce_role":
      return record.workforce_role ? roleLabel(record.workforce_role) : null;
    case "employment_status":
      return record.employment_status || null;
    case "joining_date":
      return record.joining_date?.slice(0, 10) || null;
    case "compliance_status": {
      const status = getRecordStatus(record, today).label;
      const priority: Record<string, string> = {
        "Expired": "1",
        "Expiring soon": "2",
        "Incomplete": "3",
        "Complete": "4",
      };
      return priority[status] ?? "9";
    }
    case "nearest_expiry":
      return earliestExpiry(record, today)?.date ?? null;
    case "updated_at":
      return record.sponsorship_updated_at?.slice(0, 19) ?? null;
  }
}

function documentNumberValue(record: SponsorshipRecord, type: DocumentType): string | null {
  const document = record.documents.find((item) => item.type === type);
  const value = document?.document_number ??
    document?.metadata?.documentNumber ??
    record.document_metadata?.[type]?.documentNumber;
  return value?.trim() || null;
}

function documentIssueDate(record: SponsorshipRecord, type: DocumentType): string | null {
  const document = record.documents.find((item) => item.type === type);
  const value = document?.metadata?.issueDate ?? record.document_metadata?.[type]?.issueDate;
  return value?.slice(0, 10) || null;
}

function recordNeedsReview(record: SponsorshipRecord, today: string): boolean {
  return getRecordStatus(record, today).label === "Incomplete";
}

function roleLabel(value: string | null | undefined): string {
  if (!value) return "Employee";
  return value.toLowerCase().split(/[_\s]+/).map((part) => part ? part[0].toUpperCase() + part.slice(1) : "").join(" ");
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
  const [sortBy, setSortBy] = useState<SponsorshipSortBy>("name");
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");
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
  const [documentMetadata, setDocumentMetadata] = useState<DocumentMetadataState>({});
  const [files, setFiles] = useState<Record<DocumentField, File | null>>(EMPTY_FILES);
  const [profileForm, setProfileForm] = useState<EmployeeProfileForm>(blankEmployeeProfileForm);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileDirty, setProfileDirty] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [departmentOptionsError, setDepartmentOptionsError] = useState("");
  const [managerOptions, setManagerOptions] = useState<ManagerOption[]>([]);
  const [managerOptionsError, setManagerOptionsError] = useState("");
  const [previewDocument, setPreviewDocument] = useState<{ document: SponsorshipDocument; employeeName: string } | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    if (!previewDocument) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPreviewDocument(null);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [previewDocument]);

  const today = useMemo(() => todayInTimeZone(timeZone || "Africa/Kigali"), [timeZone]);
  const canUpdate = user.role === "ORGANIZATION_ADMIN" ||
    (user.role === "HR_MANAGER" && (user.permissions.includes("employee.create") || user.permissions.includes("employee.update")));
  const canViewEmployeeProfile = user.role === "ORGANIZATION_ADMIN" ||
    (user.role === "HR_MANAGER" && user.permissions.includes("employee.view"));
  const canEditEmployeeProfile = user.role === "ORGANIZATION_ADMIN" ||
    (user.role === "HR_MANAGER" && user.permissions.includes("employee.view") && user.permissions.includes("employee.update"));
  const canArchive = user.role === "ORGANIZATION_ADMIN" ||
    (user.role === "HR_MANAGER" && user.permissions.includes("employee.update"));
  const canRunReminders = user.role === "ORGANIZATION_ADMIN" ||
    (user.role === "HR_MANAGER" &&
      (user.permissions.includes("employee.view") || user.permissions.includes("employee.update")));

  const selectedDepartment = departments.find((department) => department.id === profileForm.department_id) ?? null;
  const selectedDepartmentManagerId = profileForm.workforce_role === "EMPLOYEE"
    ? (selectedDepartment ? selectedDepartment.manager_id ?? "" : profileForm.manager_id)
    : "";
  const selectedDepartmentManagerName = selectedDepartment?.manager_name ??
    (selectedDepartmentManagerId && selectedRecord?.manager_id === selectedDepartmentManagerId
      ? selectedRecord.manager_name
      : "") ??
    "";
  const selectedReportingHrManager = managerOptions.find((manager) => manager.id === profileForm.manager_id);
  const reportingHrManagerName = selectedReportingHrManager
    ? `${selectedReportingHrManager.first_name} ${selectedReportingHrManager.last_name}`.trim()
    : selectedRecord?.manager_id === profileForm.manager_id
      ? selectedRecord.manager_name ?? ""
      : "";

  const updateEmployeeProfileField = (key: keyof EmployeeProfileForm, value: string) => {
    setProfileDirty(true);
    setProfileForm((current) => {
      if (key === "country") {
        return {
          ...current,
          country: value,
          city: current.country === value ? current.city : "",
          phone: replacePhoneCountryCode(current.phone, current.country, value),
        };
      }
      if (key === "phone") {
        const detectedCountry = detectCountryFromPhone(value, current.country);
        const nextCountry = detectedCountry ?? current.country;
        return {
          ...current,
          phone: value,
          country: nextCountry,
          city: nextCountry === current.country ? current.city : "",
        };
      }
      if (key === "department_id") {
        const department = departments.find((item) => item.id === value);
        return {
          ...current,
          department_id: value,
          manager_id: current.workforce_role === "EMPLOYEE" ? department?.manager_id ?? "" : current.manager_id,
        };
      }
      return { ...current, [key]: value };
    });
  };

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

  useEffect(() => {
    if (!canEditEmployeeProfile) return;
    let active = true;
    setDepartmentOptionsError("");
    setManagerOptionsError("");

    void loadAllPages<DepartmentOption>(async (page) => {
      const result = await apiRequest<{ departments?: DepartmentOption[]; pagination?: { totalPages?: number } }>(
        `/departments?page=${page}&limit=100&includeInactive=true`,
      );
      return { items: result.departments ?? [], totalPages: result.pagination?.totalPages };
    }).then((values) => {
      if (active) setDepartments(values);
    }).catch((caught) => {
      if (active) setDepartmentOptionsError(caught instanceof Error ? caught.message : "Unable to load the complete department list.");
    });

    if (user.role === "ORGANIZATION_ADMIN") {
      void apiRequest<{ employees?: ManagerOption[] }>("/employees/managers?role=HR_MANAGER")
        .then((result) => {
          if (active) setManagerOptions(result.employees ?? []);
        })
        .catch((caught) => {
          if (active) setManagerOptionsError(caught instanceof Error ? caught.message : "Unable to load eligible HR Managers.");
        });
    } else {
      setManagerOptions([]);
    }

    return () => { active = false; };
  }, [canEditEmployeeProfile, user.role]);

  const filteredRecords = useMemo(() => {
    const query = search.trim().toLowerCase();
    return records.filter((record) => {
      const matchesQuery = !query || [
        record.first_name,
        record.last_name,
        record.employee_code,
        record.email,
        record.phone ?? "",
        record.designation ?? "",
        record.department_name ?? "",
        record.city ?? "",
        record.country ?? "",
        record.nationality ?? "",
        ...Object.values(record.document_metadata ?? {}).flatMap((metadata) => [
          metadata?.documentNumber ?? "",
        ]),
        ...record.documents.flatMap((document) => [
          document.document_number ?? "",
          document.metadata?.documentNumber ?? "",
        ]),
      ].some((value) => value.toLowerCase().includes(query));
      if (!matchesQuery) return false;
      if (filter === "COMPLETE") return getRecordStatus(record, today).label === "Complete";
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

  const sortedRecords = useMemo(() => {
    const compareNullable = (left: string | null, right: string | null): number => {
      // Keep missing values at the bottom in either direction.
      if (left === null && right === null) return 0;
      if (left === null) return 1;
      if (right === null) return -1;
      const comparison = left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" });
      return sortDirection === "asc" ? comparison : -comparison;
    };

    return [...filteredRecords].sort((left, right) => {
      const primary = compareNullable(
        sponsorshipSortValue(left, sortBy, today),
        sponsorshipSortValue(right, sortBy, today),
      );
      if (primary !== 0) return primary;
      const nameTieBreak = [left.first_name, left.last_name].filter(Boolean).join(" ")
        .localeCompare([right.first_name, right.last_name].filter(Boolean).join(" "), undefined, { sensitivity: "base" });
      return nameTieBreak || left.employee_code.localeCompare(right.employee_code, undefined, { numeric: true }) || left.id.localeCompare(right.id);
    });
  }, [filteredRecords, sortBy, sortDirection, today]);

  const summary = useMemo(() => {
    const counts = { total: records.length, complete: 0, review: 0, expiring: 0, expired: 0 };
    for (const record of records) {
      const status = getRecordStatus(record, today).label;
      if (status === "Complete") counts.complete += 1;
      else if (status === "Incomplete") counts.review += 1;
      else if (status === "Expiring soon") counts.expiring += 1;
      else if (status === "Expired") counts.expired += 1;
    }
    return counts;
  }, [records, today]);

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
    const sponsorship: SponsorshipDetail = result.sponsorship ?? {
      employee_profile: undefined,
      nationality: "",
      passport_expiry_date: null,
      visa_expiry_date: null,
      documents: [],
    };
    setDetail(sponsorship);
    setNationality(sponsorship.nationality ?? "");
    setProfileError("");
    if (sponsorship.employee_profile) {
      const nextProfileForm = toEmployeeProfileForm(sponsorship.employee_profile);
      setProfileForm(nextProfileForm);
      setProfileDirty(false);
      setSelectedRecord((current) => current && current.id === employeeId
        ? { ...current, ...sponsorship.employee_profile }
        : current);
    } else {
      setProfileForm(blankEmployeeProfileForm());
      setProfileDirty(false);
    }
    const initialDocumentExpiryDates = Object.fromEntries(
      sponsorship.documents
        .filter((document) => document.effective_to)
        .map((document) => [document.type, document.effective_to!.slice(0, 10)]),
    ) as Partial<Record<DocumentType, string>>;
    for (const [type, metadata] of Object.entries(sponsorship.document_metadata ?? {}) as [DocumentType, { expiryDate?: string | null }][]) {
      if (!initialDocumentExpiryDates[type] && metadata?.expiryDate) {
        initialDocumentExpiryDates[type] = metadata.expiryDate.slice(0, 10);
      }
    }
    if (!initialDocumentExpiryDates.UK_PASSPORT && sponsorship.passport_expiry_date) {
      initialDocumentExpiryDates.UK_PASSPORT = sponsorship.passport_expiry_date.slice(0, 10);
    }
    if (!initialDocumentExpiryDates.UK_VISA && sponsorship.visa_expiry_date) {
      initialDocumentExpiryDates.UK_VISA = sponsorship.visa_expiry_date.slice(0, 10);
    }
    setDocumentExpiryDates(initialDocumentExpiryDates);
    const initialMetadata: DocumentMetadataState = {};
    for (const definition of DOCUMENT_FIELDS) {
      const saved = sponsorship.document_metadata?.[definition.type];
      const uploaded = sponsorship.documents.find((document) => document.type === definition.type);
      initialMetadata[definition.type] = {
        documentNumber: saved?.documentNumber ?? uploaded?.metadata?.documentNumber ?? uploaded?.document_number ?? "",
        issuingAuthority: saved?.issuingAuthority ?? uploaded?.metadata?.issuingAuthority ?? "",
        issuingCountry: saved?.issuingCountry ?? uploaded?.metadata?.issuingCountry ?? "",
        issueDate: saved?.issueDate ?? uploaded?.effective_from?.slice(0, 10) ?? "",
      };
    }
    setDocumentMetadata(initialMetadata);
    setFiles(EMPTY_FILES);
  }

  async function openRecord(record: SponsorshipRecord) {
    const nextRequestId = ++requestId.current;
    setSelectedRecord(record);
    setDrawerOpen(true);
    setDetail(null);
    setDrawerError("");
    setDetailLoading(true);
    setProfileError("");
    setFiles(EMPTY_FILES);
    setProfileForm(blankEmployeeProfileForm());
    setProfileDirty(false);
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
    let employeeProfileSaved = false;

    try {
      // The single drawer save action also persists employee profile edits when the
      // current user has the existing employee update permissions.
      if (canEditEmployeeProfile && profileDirty) {
        const profileFormElement = document.querySelector<HTMLFormElement>("#uk-sponsorship-profile-form");
        if (profileFormElement && !profileFormElement.reportValidity()) return;

        if (!profileForm.employee_code.trim() || !profileForm.first_name.trim() ||
          !profileForm.last_name.trim() || !profileForm.email.trim() ||
          !profileForm.phone.trim() || !profileForm.country.trim() ||
          !profileForm.city.trim() || !profileForm.designation.trim() ||
          !profileForm.joining_date) {
          setProfileError("Complete all required employee, employment and contact fields before saving.");
          return;
        }
        if (isCallingCodeOnly(profileForm.phone, profileForm.country)) {
          setProfileError("Enter the complete phone number after the country calling code.");
          return;
        }
        const emergencyName = profileForm.emergency_contact_name.trim();
        const emergencyPhone = profileForm.emergency_contact_phone.trim();
        if ((emergencyName || emergencyPhone || profileForm.emergency_contact_relationship.trim()) &&
          (!emergencyName || !emergencyPhone)) {
          setProfileError("Provide both an emergency contact name and phone number, or leave all emergency contact fields blank.");
          return;
        }

        setProfileSaving(true);
        setProfileError("");
        try {
          await apiRequest("/employees/" + encodeURIComponent(selectedRecord.id), {
            method: "PATCH",
            body: JSON.stringify({
              employee_code: profileForm.employee_code.trim().toUpperCase(),
              first_name: profileForm.first_name.trim(),
              last_name: profileForm.last_name.trim(),
              email: profileForm.email.trim().toLowerCase(),
              phone: profileForm.phone.trim(),
              country: profileForm.country.trim(),
              city: profileForm.city.trim(),
              designation: profileForm.designation.trim(),
              joining_date: profileForm.joining_date,
              manager_id: profileForm.manager_id || null,
              department_id: profileForm.department_id || null,
              emergency_contact_name: emergencyName || null,
              emergency_contact_relationship: profileForm.emergency_contact_relationship.trim() || null,
              emergency_contact_phone: emergencyPhone || null,
            }),
          });
          employeeProfileSaved = true;
          setProfileDirty(false);
        } catch (caught) {
          setProfileError(caught instanceof Error ? caught.message : "Unable to save employee profile details.");
          return;
        } finally {
          setProfileSaving(false);
        }

        await load(true);
        if (!isUkCountryValue(profileForm.country)) {
          setDrawerOpen(false);
          setSelectedRecord(null);
          setDetail(null);
          setNotice("Employee profile saved. This employee is no longer included in the UK sponsorship directory because their country is no longer the United Kingdom.");
          setNoticeIsError(false);
          return;
        }

        try {
          await loadDetail(selectedRecord.id);
        } catch {
          setDrawerError("Employee details were saved, but the refreshed record could not be loaded. Close and reopen this record to retry.");
          setNotice("Employee details were saved, but the sponsorship record was not saved because the record could not be refreshed.");
          setNoticeIsError(true);
          return;
        }
      }

      const body = new FormData();
      body.set("nationality", nationality.trim());
      const passportExpiry = documentExpiryDates.UK_PASSPORT ?? "";
      const visaExpiry = documentExpiryDates.UK_VISA ?? "";
      body.set("passport_expiry_date", passportExpiry);
      body.set("visa_expiry_date", visaExpiry);
      for (const definition of DOCUMENT_FIELDS) {
        body.set("expiry_date_" + definition.type, documentExpiryDates[definition.type] ?? "");
        const metadata = documentMetadata[definition.type] ?? {};
        body.set("issue_date_" + definition.type, metadata.issueDate ?? "");
        body.set("document_number_" + definition.type, metadata.documentNumber ?? "");
        body.set("issuing_authority_" + definition.type, metadata.issuingAuthority ?? "");
        body.set("issuing_country_" + definition.type, metadata.issuingCountry ?? "");
      }
      for (const field of DOCUMENT_FIELDS) {
        const file = files[field.field];
        if (file) body.set(field.field, file, file.name);
      }
      await apiRequest("/employees/" + encodeURIComponent(selectedRecord.id) + "/sponsorship", {
        method: "PUT",
        body,
      });
      setNotice(employeeProfileSaved
        ? "Employee details, UK sponsorship details and evidence were saved."
        : "UK sponsorship details and evidence were saved.");
      setNoticeIsError(false);
      setFiles(EMPTY_FILES);
      await Promise.all([load(true), loadDetail(selectedRecord.id)]);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Unable to save sponsorship details.";
      setDrawerError(message);
      if (employeeProfileSaved) {
        setNotice("Employee details were saved, but the sponsorship record could not be saved: " + message);
        setNoticeIsError(true);
      }
    } finally {
      setProfileSaving(false);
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

      <section className="uksp-directory">
        <div className="uksp-directory-heading">
          <div>
            <span className="uksp-kicker">WORKFORCE COMPLIANCE</span>
            <h2>Employee sponsorship overview</h2>
            <p>Employment profile, immigration evidence and document expiry information in one place.</p>
          </div>
          <div className="uksp-directory-total">
            <strong>{summary.total}</strong>
            <span>UK workforce members</span>
          </div>
        </div>

        <div className="uksp-overview-stats" aria-label="Sponsorship record summary">
          <button type="button" className={`uksp-overview-stat ${filter === "ALL" ? "is-active" : ""}`} onClick={() => setFilter("ALL")} aria-pressed={filter === "ALL"}>
            <span className="uksp-overview-stat-label">All employees</span><strong>{summary.total}</strong><small>UK workforce records</small>
          </button>
          <button type="button" className={`uksp-overview-stat is-good ${filter === "COMPLETE" ? "is-active" : ""}`} onClick={() => setFilter("COMPLETE")} aria-pressed={filter === "COMPLETE"}>
            <span className="uksp-overview-stat-label">Complete</span><strong>{summary.complete}</strong><small>Required details on file</small>
          </button>
          <button type="button" className={`uksp-overview-stat is-warning ${filter === "MISSING" ? "is-active" : ""}`} onClick={() => setFilter("MISSING")} aria-pressed={filter === "MISSING"}>
            <span className="uksp-overview-stat-label">Needs attention</span><strong>{summary.review}</strong><small>Missing required details</small>
          </button>
          <button type="button" className={`uksp-overview-stat is-alert ${filter === "EXPIRING" ? "is-active" : ""}`} onClick={() => setFilter("EXPIRING")} aria-pressed={filter === "EXPIRING"}>
            <span className="uksp-overview-stat-label">Expiring soon</span><strong>{summary.expiring}</strong><small>Within 90 days</small>
          </button>
          <button type="button" className={`uksp-overview-stat is-danger ${filter === "EXPIRED" ? "is-active" : ""}`} onClick={() => setFilter("EXPIRED")} aria-pressed={filter === "EXPIRED"}>
            <span className="uksp-overview-stat-label">Expired</span><strong>{summary.expired}</strong><small>Past recorded expiry</small>
          </button>
        </div>

        {notice ? <div className={noticeIsError ? "form-error" : "info-callout"} role={noticeIsError ? "alert" : "status"}>{notice}</div> : null}
        {error ? <div className="form-error" role="alert">{error} <Button size="sm" variant="ghost" onClick={() => void load()}>Retry</Button></div> : null}

        <div className="uksp-directory-toolbar">
          <label className="uksp-directory-search">
            <SponsorshipIcon name="search" size={15} />
            <input aria-label="Search UK sponsorship records" placeholder="Search employee, passport number, visa number, CoS reference or document number…" value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
          <label className="uksp-directory-filter">
            <span>View</span>
            <select aria-label="Filter sponsorship records" value={filter} onChange={(event) => setFilter(event.target.value as FilterKey)}>
              <option value="ALL">All employees</option>
              <option value="COMPLETE">Complete records</option>
              <option value="EXPIRING">Expiring within 90 days</option>
              <option value="EXPIRED">Expired documents</option>
              <option value="MISSING">Needs attention</option>
            </select>
          </label>
          <label className="uksp-directory-filter">
            <span>Sort by</span>
            <select aria-label="Sort sponsorship records by" value={sortBy} onChange={(event) => setSortBy(event.target.value as SponsorshipSortBy)}>
              <option value="name">Employee name</option>
              <option value="employee_code">Employee code</option>
              <option value="department">Department</option>
              <option value="designation">Job title</option>
              <option value="workforce_role">Workforce role</option>
              <option value="employment_status">Employment status</option>
              <option value="joining_date">Joining date</option>
              <option value="compliance_status">Compliance priority</option>
              <option value="nearest_expiry">Nearest document expiry</option>
              <option value="updated_at">Last updated</option>
            </select>
          </label>
          <label className="uksp-directory-filter">
            <span>Order</span>
            <select aria-label="Sponsorship sort direction" value={sortDirection} onChange={(event) => setSortDirection(event.target.value as SortDirection)}>
              <option value="asc">Ascending</option>
              <option value="desc">Descending</option>
            </select>
          </label>
          <span className="uksp-directory-count">{loading ? "Refreshing records…" : `Showing ${filteredRecords.length} of ${records.length}`}</span>
        </div>

        {loading && !records.length ? <div className="uksp-directory-empty"><strong>Loading sponsorship records…</strong><span>Retrieving employee details and evidence status.</span></div> : null}
        {!loading && !error && records.length === 0 ? (
          <div className="uksp-directory-empty"><strong>No UK workforce members found</strong><span>Employees whose country is set to United Kingdom, UK or GB will appear here.</span></div>
        ) : null}
        {!loading && records.length > 0 && filteredRecords.length === 0 ? (
          <div className="uksp-directory-empty"><strong>No matching employees</strong><span>Try a different search term or filter.</span></div>
        ) : null}

        <div className="uksp-employee-list">
          {sortedRecords.map((record) => {
            const recordStatus = getRecordStatus(record, today);
            const existingTypes = new Set(record.documents.map((document) => document.type));
            const requiredDocuments = DOCUMENT_FIELDS.filter((document) => document.core);
            const uploadedRequired = requiredDocuments.filter((document) => existingTypes.has(document.type)).length;
            const coverage = Math.round((uploadedRequired / Math.max(requiredDocuments.length, 1)) * 100);
            const nearest = earliestExpiry(record, today);
            const employeeName = [record.first_name, record.last_name].filter(Boolean).join(" ");
            const employeeLocation = [record.city, record.country].filter(Boolean).join(", ");
            const employmentTone = record.employment_status === "ACTIVE" ? "success" : record.employment_status === "INACTIVE" ? "warning" : "muted";
            const updatedAt = record.sponsorship_updated_at ? displayDate(record.sponsorship_updated_at.slice(0, 10)) : "Not updated yet";

            return (
              <article className="uksp-employee-card" key={record.id}>
                <header className="uksp-employee-card-header">
                  <div className="uksp-employee-identity">
                    <ProfilePhoto name={employeeName} employeeId={record.id} />
                    <div className="uksp-employee-identity-copy">
                      <div className="uksp-employee-name-line">
                        <h3>{employeeName || "Unnamed employee"}</h3>
                        <StatusPill label={recordStatus.label} tone={recordStatus.tone} />
                      </div>
                      <div className="uksp-employee-subline">
                        <span>{record.employee_code || "No employee code"}</span>
                        <span>{record.email ? <EmailAddress value={record.email} /> : "No work email"}</span>
                      </div>
                      <div className="uksp-employee-contact-line">
                        {record.phone ? <a href={`tel:${record.phone}`}>{record.phone}</a> : <span>Phone not recorded</span>}
                        {employeeLocation ? <span>{employeeLocation}</span> : <span>Location not recorded</span>}
                      </div>
                    </div>
                  </div>
                  <div className="uksp-employee-card-actions">
                    <StatusPill label={roleLabel(record.employment_status)} tone={employmentTone} />
                    <Button size="sm" variant="secondary" onClick={() => void openRecord(record)}>Manage record</Button>
                  </div>
                </header>

                <section className="uksp-employee-details" aria-label="Employment and personal details">
                  <div className="uksp-employee-detail"><span>Job title</span><strong>{record.designation || "Not recorded"}</strong></div>
                  <div className="uksp-employee-detail"><span>Workforce role</span><strong>{roleLabel(record.workforce_role)}</strong></div>
                  <div className="uksp-employee-detail"><span>Department</span><strong>{record.department_name || "Not assigned"}</strong></div>
                  <div className="uksp-employee-detail"><span>Joining date</span><strong>{displayDate(record.joining_date)}</strong></div>
                  <div className="uksp-employee-detail"><span>Reporting manager</span><strong>{record.manager_name || "Not assigned"}</strong></div>
                  <div className="uksp-employee-detail"><span>Nationality</span><strong>{record.nationality || "Not recorded"}</strong></div>
                </section>

                <section className="uksp-employee-evidence" aria-label="Evidence checklist">
                  <div className="uksp-employee-section-heading">
                    <div><h4>Document evidence</h4><p>Five key evidence slots are expected. Nationality evidence is additional.</p></div>
                    <div className="uksp-employee-coverage-count"><strong>{uploadedRequired}/5</strong><span>key documents</span><small>{record.documents.length}/6 files</small></div>
                  </div>
                  <div className="uksp-coverage-track" role="progressbar" aria-label="Required document coverage" aria-valuemin={0} aria-valuemax={100} aria-valuenow={coverage}>
                    <span style={{ width: coverage + "%" }} />
                  </div>
                  <div className="uksp-document-status-grid">
                    {DOCUMENT_FIELDS.map((definition) => {
                      const document = record.documents.find((item) => item.type === definition.type);
                      const documentNumber = documentNumberValue(record, definition.type);
                      const issueDate = documentIssueDate(record, definition.type);
                      const expiryDate = documentExpiryDate(record, definition.type);
                      const state = expiryState(expiryDate, today);
                      const isMissing = !document;
                      const detailLabel = isMissing
                        ? "No file uploaded"
                        : expiryDate
                          ? state.days !== null && state.days < 0
                            ? `${Math.abs(state.days)} days overdue`
                            : state.days === 0
                              ? "Due today"
                              : state.days !== null && state.days <= 90
                                ? `Due in ${state.days} days`
                                : "No immediate expiry risk"
                          : "Expiry date not recorded";
                      const tone = isMissing ? (definition.core ? "danger" : "muted") : expiryDate ? state.tone : "muted";
                      const expiryDisplay = expiryDate ? displayDate(expiryDate) : "Not recorded";
                      const documentNumberDisplay = documentNumber ?? "Not recorded";
                      const issueDateDisplay = issueDate ? displayDate(issueDate) : "Not recorded";
                      const accessibilitySummary = [
                        definition.label,
                        "Expiry: " + expiryDisplay,
                        "Document number: " + documentNumberDisplay,
                        "Issue date: " + issueDateDisplay,
                        "Status: " + detailLabel,
                      ].join(". ");

                      return (
                        <button
                          type="button"
                          className={`uksp-document-status-item ${document ? "is-uploaded" : definition.core ? "is-missing" : "is-optional"}`}
                          key={definition.type}
                          title={document ? `View ${definition.label}` : `Manage ${definition.label} evidence`}
                          aria-label={accessibilitySummary}
                          onClick={() => {
                            if (document) {
                              setPreviewDocument({ document, employeeName });
                            } else {
                              void openRecord(record);
                            }
                          }}
                        >
                          <span className="uksp-document-status-copy">
                            <strong>{definition.label}</strong>
                            {!document ? <small>{definition.core ? "Required evidence missing" : "Optional evidence not added"}</small> : null}
                          </span>
                          {document ? (
                            <span className={`uksp-document-status-thumb ${document.content_type.startsWith("image/") ? "is-image" : "is-file"}`} aria-hidden="true">
                              {document.content_type.startsWith("image/") ? (
                                <img
                                  src={`/api/backend${document.download_url}?preview=1`}
                                  alt=""
                                  loading="lazy"
                                  decoding="async"
                                />
                              ) : (
                                <>
                                  <SponsorshipIcon name="file-text" size={19} />
                                  <small>{document.content_type === "application/pdf" ? "PDF" : document.content_type === "text/plain" ? "TXT" : "FILE"}</small>
                                </>
                              )}
                            </span>
                          ) : (
                            <span className="uksp-document-status-mark" aria-hidden="true">{definition.core ? "!" : "○"}</span>
                          )}
                          <span className="uksp-document-status-meta-row">
                            <span className="uksp-document-status-meta-item">
                              <small>Expiry</small>
                              <strong>{expiryDisplay}</strong>
                            </span>
                            <span className="uksp-document-status-meta-item">
                              <small>Document number</small>
                              <strong>{documentNumberDisplay}</strong>
                            </span>
                            <span className="uksp-document-status-meta-item">
                              <small>Issue date</small>
                              <strong>{issueDateDisplay}</strong>
                            </span>
                            <span className="uksp-document-status-meta-status">
                              <small>Status</small>
                              <StatusPill label={detailLabel} tone={tone} />
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className="uksp-employee-expiry" aria-label="Document expiry monitoring">
                  <div className="uksp-employee-section-heading">
                    <div><h4>Expiry monitoring</h4><p>Expiry dates, document numbers and issue dates are displayed in each document box.</p></div>
                    {nearest ? <div className={`uksp-nearest-expiry-tag ${(nearest.days ?? 999999) < 0 ? "is-danger" : (nearest.days ?? 999999) <= 90 ? "is-warning" : ""}`}><span>Next expiry</span><strong>{nearest.label} · {displayDate(nearest.date)}</strong></div> : null}
                  </div>
                </section>

                <footer className="uksp-employee-card-footer">
                  <span>Last sponsorship update: <strong>{updatedAt}</strong></span>
                  <button type="button" onClick={() => void openRecord(record)}>View full record <span aria-hidden="true">→</span></button>
                </footer>
              </article>
            );
          })}
        </div>

        <div className="uksp-directory-footnote">
          Expiry and completeness indicators are operational record checks only, not a legal assessment of immigration or right-to-work status.
        </div>
      </section>

      <Drawer
        open={drawerOpen}
        width="wide"
        title={selectedRecord ? selectedRecord.first_name + " " + selectedRecord.last_name : "UK sponsorship record"}
        description={selectedRecord ? <>{selectedRecord.employee_code} · <EmailAddress value={selectedRecord.email} /></> : "Manage UK sponsorship metadata and evidence."}
        onClose={() => { if (!saving && !profileSaving && !archivingType) setDrawerOpen(false); }}
        footer={<>
          <Button variant="secondary" disabled={saving || profileSaving || Boolean(archivingType)} onClick={() => setDrawerOpen(false)}>Close</Button>
          <Button variant="primary" busy={saving} disabled={!canUpdate || detailLoading || profileSaving || Boolean(archivingType)} onClick={() => document.querySelector<HTMLFormElement>("#uk-sponsorship-form")?.requestSubmit()}>Save sponsorship record</Button>
        </>}
      >
        {detailLoading ? <div className="loading-state">Loading current sponsorship details…</div> : null}
        {drawerError ? <div className="form-error" role="alert" style={{ marginBottom: 12 }}>{drawerError}</div> : null}
        {detail && selectedRecord ? (
          <>
            {detail.employee_profile ? (
            <form id="uk-sponsorship-profile-form" onSubmit={(event) => event.preventDefault()}>
              {!canEditEmployeeProfile ? <div className="info-callout" style={{ marginBottom: 14 }}>You have read-only access to employee profile details.</div> : null}
              {profileError ? <div className="form-error" role="alert" style={{ marginBottom: 14 }}>{profileError}</div> : null}

              <section className="form-section">
                <h3 className="form-section-title">Personal & employment</h3>
                <div className="form-grid">
                  <Field label="Employee code">
                    <TextInput required maxLength={50} value={profileForm.employee_code} disabled={!canEditEmployeeProfile || profileSaving || saving} onChange={(event) => updateEmployeeProfileField("employee_code", event.target.value)} placeholder="e.g. EMP-001" />
                  </Field>
                  <Field label="Workforce role" hint="The employee's assigned role is managed through the workforce role workflow.">
                    <SelectInput value={profileForm.workforce_role} disabled>
                      <option value="EMPLOYEE">Employee</option>
                      <option value="DEPARTMENT_MANAGER">Department Manager</option>
                      <option value="HR_MANAGER">HR Manager</option>
                    </SelectInput>
                  </Field>
                  <Field label="First name">
                    <TextInput required minLength={2} maxLength={100} value={profileForm.first_name} disabled={!canEditEmployeeProfile || profileSaving || saving} onChange={(event) => updateEmployeeProfileField("first_name", event.target.value)} />
                  </Field>
                  <Field label="Last name">
                    <TextInput required minLength={2} maxLength={100} value={profileForm.last_name} disabled={!canEditEmployeeProfile || profileSaving || saving} onChange={(event) => updateEmployeeProfileField("last_name", event.target.value)} />
                  </Field>
                  <Field label="Job title">
                    <TextInput required maxLength={100} value={profileForm.designation} disabled={!canEditEmployeeProfile || profileSaving || saving} onChange={(event) => updateEmployeeProfileField("designation", event.target.value)} placeholder="e.g. Finance Officer" />
                  </Field>
                  <Field label="Joining date">
                    <TextInput required type="date" value={profileForm.joining_date} disabled={!canEditEmployeeProfile || profileSaving || saving} onChange={(event) => updateEmployeeProfileField("joining_date", event.target.value)} />
                  </Field>
                  {profileForm.workforce_role === "EMPLOYEE" ? (
                    <Field label="Department" hint={departmentOptionsError || "The selected department determines the employee's Department Manager."}>
                      <SelectInput
                        value={profileForm.department_id}
                        disabled={!canEditEmployeeProfile || Boolean(departmentOptionsError) || profileSaving || saving}
                        onChange={(event) => updateEmployeeProfileField("department_id", event.target.value)}
                      >
                        <option value="">No department assigned</option>
                        {profileForm.department_id && !departments.some((department) => department.id === profileForm.department_id) ? (
                          <option value={profileForm.department_id}>{selectedRecord.department_name || "Current department"}</option>
                        ) : null}
                        {departments.filter((department) => department.status !== "INACTIVE" || department.id === profileForm.department_id).map((department) => (
                          <option key={department.id} value={department.id}>{department.name}{department.status === "INACTIVE" ? " · Inactive" : ""}</option>
                        ))}
                      </SelectInput>
                    </Field>
                  ) : null}
                  {profileForm.workforce_role === "HR_MANAGER" ? (
                    <Field label="Reporting manager" hint="Automatically assigned to the Organization Admin account.">
                      <SelectInput value="ORGANIZATION_ADMIN" disabled>
                        <option value="ORGANIZATION_ADMIN">Organization Admin · Automatically selected</option>
                      </SelectInput>
                    </Field>
                  ) : profileForm.workforce_role === "DEPARTMENT_MANAGER" ? (
                    <Field label="Reporting manager" hint={user.role === "HR_MANAGER" ? "This Department Manager reports to your HR Manager account." : managerOptionsError || "Select an active HR Manager."}>
                      <SelectInput
                        value={profileForm.manager_id}
                        disabled={!canEditEmployeeProfile || user.role === "HR_MANAGER" || Boolean(managerOptionsError) || (user.role === "ORGANIZATION_ADMIN" && managerOptions.length === 0) || profileSaving || saving}
                        onChange={(event) => updateEmployeeProfileField("manager_id", event.target.value)}
                      >
                        <option value="">Select active HR Manager</option>
                        {managerOptions.map((manager) => (
                          <option key={manager.id} value={manager.id}>
                            {manager.first_name} {manager.last_name} · {manager.employee_code}{manager.is_primary_hr_manager ? " · Primary HR Manager" : ""}
                          </option>
                        ))}
                        {user.role === "HR_MANAGER" && profileForm.manager_id && !managerOptions.some((manager) => manager.id === profileForm.manager_id) ? (
                          <option value={profileForm.manager_id}>{reportingHrManagerName || "Assigned HR Manager"} · Current</option>
                        ) : null}
                      </SelectInput>
                    </Field>
                  ) : (
                    <Field label="Reporting manager" hint={selectedDepartmentManagerName ? "Automatically assigned from the selected department." : "Select a department with an assigned Department Manager."}>
                      <SelectInput value={selectedDepartmentManagerId} disabled>
                        {selectedDepartmentManagerId
                          ? <option value={selectedDepartmentManagerId}>{selectedDepartmentManagerName || "Assigned Department Manager"}</option>
                          : <option value="">Select department first</option>}
                      </SelectInput>
                    </Field>
                  )}
                </div>
              </section>

              <section className="form-section">
                <h3 className="form-section-title">Contact details</h3>
                <div className="form-grid">
                  <Field label="Work email">
                    <TextInput type="email" required maxLength={254} value={profileForm.email} disabled={!canEditEmployeeProfile || profileSaving || saving} onChange={(event) => updateEmployeeProfileField("email", event.target.value)} placeholder="person@company.com" />
                  </Field>
                  <div className="field">
                    <label className="field-label" htmlFor="uksp-profile-country">Country</label>
                    <CountrySelect
                      id="uksp-profile-country"
                      value={profileForm.country}
                      onChange={(value) => updateEmployeeProfileField("country", value)}
                      required
                      disabled={!canEditEmployeeProfile || profileSaving || saving}
                      className="text-input"
                      placeholder="Search country, code or calling code…"
                    />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor="uksp-profile-city">City</label>
                    <CitySelect
                      id="uksp-profile-city"
                      countryCode={countryOption(profileForm.country)?.code ?? null}
                      countryName={countryOption(profileForm.country)?.name ?? ""}
                      value={profileForm.city}
                      onChange={(value) => updateEmployeeProfileField("city", value)}
                      required
                      disabled={!canEditEmployeeProfile || profileSaving || saving}
                    />
                  </div>
                  <Field label="Phone number" hint="The country calling code is added automatically. An international prefix entered here also detects the country.">
                    <TextInput type="tel" inputMode="tel" autoComplete="tel" required maxLength={50} value={profileForm.phone} disabled={!canEditEmployeeProfile || profileSaving || saving} onChange={(event) => updateEmployeeProfileField("phone", event.target.value)} placeholder="e.g. +44 7700 900000" />
                  </Field>
                </div>
              </section>

              <section className="form-section">
                <h3 className="form-section-title">Emergency contact <span style={{ marginLeft: 5, color: "var(--muted)", fontWeight: 400, fontSize: 10 }}>(optional)</span></h3>
                <div className="form-grid">
                  <Field label="Contact name">
                    <TextInput value={profileForm.emergency_contact_name} disabled={!canEditEmployeeProfile || profileSaving || saving} onChange={(event) => updateEmployeeProfileField("emergency_contact_name", event.target.value)} />
                  </Field>
                  <Field label="Relationship">
                    <TextInput value={profileForm.emergency_contact_relationship} disabled={!canEditEmployeeProfile || profileSaving || saving} onChange={(event) => updateEmployeeProfileField("emergency_contact_relationship", event.target.value)} />
                  </Field>
                  <Field label="Contact phone">
                    <TextInput type="tel" value={profileForm.emergency_contact_phone} disabled={!canEditEmployeeProfile || profileSaving || saving} onChange={(event) => updateEmployeeProfileField("emergency_contact_phone", event.target.value)} />
                  </Field>
                </div>
                <p className="form-section-description">Provide both a contact name and phone number, or leave all emergency contact fields blank. Relationship is optional.</p>
              </section>
            </form>
            ) : canEditEmployeeProfile || canViewEmployeeProfile ? (
              <div className="info-callout" style={{ marginBottom: 14 }}>
                Employee profile details could not be loaded. Close and reopen this record to retry.
              </div>
            ) : (
              <div className="info-callout" style={{ marginBottom: 14 }}>
                Your sponsorship permissions do not include access to employee profile details.
              </div>
            )}

            <form id="uk-sponsorship-form" onSubmit={submitSponsorship}>
            {!canUpdate ? <div className="info-callout" style={{ marginBottom: 14 }}>You have read-only access to this sponsorship record.</div> : null}
            <div className="form-grid">
              <Field label="Nationality" hint="Required for a sponsorship record.">
                <TextInput value={nationality} onChange={(event) => setNationality(event.target.value)} maxLength={120} disabled={!canUpdate || saving}  />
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
                        <strong style={{ display: "block", fontSize: 12 }}>{definition.label}{!definition.core ? " · optional" : ""}</strong>
                        <span className="table-secondary">{definition.hint}</span>
                      </div>
                      {existing ? <StatusPill label={"Version " + existing.version_number + " on file"} tone="success" /> : <StatusPill label="No current file" tone="muted" />}
                    </div>
                    <div className="form-grid uksp-record-document-metadata" style={{ marginTop: 10 }}>
                      <Field label={definition.type === "UK_PASSPORT" ? "Passport number" : definition.type === "UK_VISA" ? "Visa number" : definition.type === "UK_CERTIFICATE_OF_SPONSORSHIP" ? "CoS reference number" : "Document number"}>
                        <TextInput
                          value={documentMetadata[definition.type]?.documentNumber ?? ""}
                          maxLength={120}
                          disabled={!canUpdate || saving || Boolean(archivingType)}
                          placeholder="Enter document number"
                          onChange={(event) => setDocumentMetadata((current) => ({ ...current, [definition.type]: { ...current[definition.type], documentNumber: event.target.value } }))}
                        />
                      </Field>
                      <div className="uk-sponsorship-document-date-row">
                        <Field label="Issue date">
                          <TextInput type="date" value={documentMetadata[definition.type]?.issueDate ?? ""} disabled={!canUpdate || saving || Boolean(archivingType)} onChange={(event) => setDocumentMetadata((current) => ({ ...current, [definition.type]: { ...current[definition.type], issueDate: event.target.value } }))} />
                        </Field>
                        <Field
                          label="Expiry date"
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
                      </div>
                      <Field label="Issuing authority">
                        <TextInput value={documentMetadata[definition.type]?.issuingAuthority ?? ""} maxLength={160} disabled={!canUpdate || saving || Boolean(archivingType)} onChange={(event) => setDocumentMetadata((current) => ({ ...current, [definition.type]: { ...current[definition.type], issuingAuthority: event.target.value } }))} />
                      </Field>
                      <Field label="Issuing country">
                        <TextInput value={documentMetadata[definition.type]?.issuingCountry ?? ""} maxLength={120} disabled={!canUpdate || saving || Boolean(archivingType)} onChange={(event) => setDocumentMetadata((current) => ({ ...current, [definition.type]: { ...current[definition.type], issuingCountry: event.target.value } }))} />
                      </Field>
                    </div>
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
          </>
        ) : null}
      </Drawer>

      {previewDocument ? (
        <div
          className="uksp-preview-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPreviewDocument(null);
          }}
        >
          <section className="uksp-preview-modal" role="dialog" aria-modal="true" aria-labelledby="uksp-preview-title">
            <header>
              <div>
                <span>EMPLOYEE EVIDENCE · {previewDocument.document.content_type.toUpperCase()}</span>
                <h2 id="uksp-preview-title">{previewDocument.document.file_name}</h2>
                <p>{previewDocument.employeeName} · {previewDocument.document.type.replace(/^UK_/, "").replace(/_/g, " ")}</p>
              </div>
              <button type="button" aria-label="Close document preview" onClick={() => setPreviewDocument(null)}>×</button>
            </header>
            {previewDocument.document.content_type.startsWith("image/") ? (
              <div className="uksp-preview-image-stage">
                <img
                  src={`/api/backend${previewDocument.document.download_url}?preview=1`}
                  alt={`${previewDocument.document.file_name} for ${previewDocument.employeeName}`}
                />
              </div>
            ) : (
              <iframe
                title={`${previewDocument.document.file_name} preview`}
                src={`/api/backend${previewDocument.document.download_url}?preview=1`}
              />
            )}
            <footer>
              <span>Private employee evidence · Authorized access only</span>
              <div>
                <a className="button button-sm button-ghost" href={`/api/backend${previewDocument.document.download_url}`}><SponsorshipIcon name="download" size={13} /> Download original</a>
                <Button size="sm" variant="secondary" onClick={() => setPreviewDocument(null)}>Close preview</Button>
              </div>
            </footer>
          </section>
        </div>
      ) : null}
    </>
  );
}