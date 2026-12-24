import { Buffer } from "node:buffer";

export const UK_SPONSORSHIP_DOCUMENT_TYPES = [
  "UK_NATIONALITY_EVIDENCE",
  "UK_PASSPORT",
  "UK_VISA",
  "UK_CERTIFICATE_OF_SPONSORSHIP",
  "UK_RIGHT_TO_WORK",
  "UK_JOB_CONTRACT",
] as const;

export type UkSponsorshipDocumentType =
  (typeof UK_SPONSORSHIP_DOCUMENT_TYPES)[number];

export type UkSponsorshipContentType =
  | "application/pdf"
  | "image/jpeg"
  | "image/png"
  | "image/webp"
  | "text/plain";

export const MAX_SPONSORSHIP_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const MAX_SPONSORSHIP_REQUEST_BYTES = 60 * 1024 * 1024 + 128 * 1024;

export const UK_SPONSORSHIP_DOCUMENT_FIELDS: Record<UkSponsorshipDocumentType, string> = {
  UK_NATIONALITY_EVIDENCE: "nationality_evidence",
  UK_PASSPORT: "passport",
  UK_VISA: "visa",
  UK_CERTIFICATE_OF_SPONSORSHIP: "certificate_of_sponsorship",
  UK_RIGHT_TO_WORK: "right_to_work",
  UK_JOB_CONTRACT: "job_contract",
};

const ALLOWED_CONTENT_TYPES = new Set<UkSponsorshipContentType>([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "text/plain",
]);

export type ValidatedSponsorshipDocument = {
  documentType: UkSponsorshipDocumentType;
  fileName: string;
  contentType: UkSponsorshipContentType;
  bytes: Buffer;
};

export type SponsorshipDocumentMetadata = {
  documentNumber: string | null;
  issuingAuthority: string | null;
  issuingCountry: string | null;
  issueDate: string | null;
};

const SPONSORSHIP_METADATA_FIELDS = [
  "document_number",
  "issuing_authority",
  "issuing_country",
  "issue_date",
] as const;

function normalizeMetadataText(value: FormDataEntryValue | null, maxLength: number): string | null | false {
  if (value === null || value === "") return null;
  if (typeof value !== "string") return false;
  const normalized = value.trim().replace(/\\s+/g, " ");
  return normalized.length <= maxLength ? (normalized || null) : false;
}

export function isUkCountry(value: unknown): boolean {
  return typeof value === "string" &&
    ["united kingdom", "uk", "gb"].includes(value.trim().toLowerCase());
}

export function isSponsorshipDocumentType(value: string): value is UkSponsorshipDocumentType {
  return (UK_SPONSORSHIP_DOCUMENT_TYPES as readonly string[]).includes(value);
}

export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function detectContentType(bytes: Buffer): UkSponsorshipContentType | null {
  if (
    bytes.length >= 20 &&
    bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) &&
    bytes.subarray(-12).equals(Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]))
  ) return "image/png";

  if (
    bytes.length >= 4 &&
    bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff &&
    bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9
  ) return "image/jpeg";

  if (
    bytes.length >= 20 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP" &&
    bytes.readUInt32LE(4) === bytes.length - 8 &&
    ["VP8 ", "VP8L", "VP8X"].includes(bytes.toString("ascii", 12, 16)) &&
    bytes.readUInt32LE(16) > 0 &&
    bytes.readUInt32LE(16) <= bytes.length - 20
  ) return "image/webp";

  if (
    bytes.length >= 8 &&
    bytes.subarray(0, 5).toString("ascii") === "%PDF-" &&
    !bytes.includes(0) &&
    bytes.toString("latin1").includes("%%EOF")
  ) return "application/pdf";

  if (bytes.length > 0 && !bytes.includes(0)) {
    try {
      const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (!decoded.includes("\uFFFD")) return "text/plain";
    } catch {
      return null;
    }
  }

  return null;
}

export function sanitizeSponsorshipFileName(value: string): string {
  const leaf = value.replace(/\\/g, "/").split("/").pop() ?? "document";
  return leaf.normalize("NFKC")
    .replace(/[^\p{L}\p{N} ._()-]/gu, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 180) || "document";
}

export async function readSponsorshipUpload(request: Request): Promise<
  | {
      ok: true;
      nationality: string;
      passportExpiryDate: string | null;
      visaExpiryDate: string | null;
      documents: ValidatedSponsorshipDocument[];
      documentExpiryDates: Partial<Record<UkSponsorshipDocumentType, string | null>>;
      documentMetadata: Partial<Record<UkSponsorshipDocumentType, SponsorshipDocumentMetadata>>;
      submittedDocumentMetadataTypes: UkSponsorshipDocumentType[];
  submittedDocumentExpiryTypes: UkSponsorshipDocumentType[];
    }
  | { ok: false; status: 400 | 413; message: string }
> {
  if (!(request.headers.get("content-type") || "").toLowerCase().startsWith("multipart/form-data;")) {
    return { ok: false, status: 400, message: "Upload sponsorship evidence using multipart form data." };
  }

  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    if (!/^\d+$/.test(contentLength.trim())) {
      return { ok: false, status: 400, message: "Invalid upload size." };
    }
    if (Number(contentLength) > MAX_SPONSORSHIP_REQUEST_BYTES) {
      return { ok: false, status: 413, message: "The total sponsorship upload exceeds the 60 MB limit." };
    }
  }

  const reader = request.body?.getReader();
  if (!reader) return { ok: false, status: 400, message: "The sponsorship upload is empty." };

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_SPONSORSHIP_REQUEST_BYTES) {
        try { await reader.cancel(); } catch { /* Request is rejected regardless. */ }
        return { ok: false, status: 413, message: "The total sponsorship upload exceeds the 60 MB limit." };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, message: "Unable to read sponsorship evidence." };
  } finally {
    try { reader.releaseLock(); } catch { /* Ignore cleanup errors. */ }
  }

  const body = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let form: FormData;
  try {
    form = await new Request(request.url, {
      method: "POST",
      headers: request.headers,
      body: body.buffer,
    }).formData();
  } catch {
    return { ok: false, status: 400, message: "The sponsorship upload is malformed." };
  }

  const allowedFields = new Set([
    "nationality",
    "passport_expiry_date",
    "visa_expiry_date",
    ...Object.values(UK_SPONSORSHIP_DOCUMENT_FIELDS),
    ...UK_SPONSORSHIP_DOCUMENT_TYPES.map((documentType) => `expiry_date_${documentType}`),
    ...UK_SPONSORSHIP_DOCUMENT_TYPES.flatMap((documentType) =>
      SPONSORSHIP_METADATA_FIELDS.map((field) => `${field}_${documentType}`),
    ),
  ]);
  if (Array.from(form.keys()).some((key) => !allowedFields.has(key))) {
    return { ok: false, status: 400, message: "The upload contains an unsupported field." };
  }

  const rawNationality = form.get("nationality");
  const nationality = typeof rawNationality === "string"
    ? rawNationality.trim().replace(/\s+/g, " ")
    : "";
  if (nationality.length < 2 || nationality.length > 120) {
    return { ok: false, status: 400, message: "Nationality is required (2–120 characters)." };
  }

  function optionalDate(field: string): string | null | false {
    const value = form.get(field);
    if (value === null || value === "") return null;
    return typeof value === "string" && isValidIsoDate(value) ? value : false;
  }

  const passportExpiryDate = optionalDate("passport_expiry_date");
  const visaExpiryDate = optionalDate("visa_expiry_date");
  if (passportExpiryDate === false || visaExpiryDate === false) {
    return { ok: false, status: 400, message: "Passport and visa expiry dates must be valid dates." };
  }

  const documentExpiryDates: Partial<Record<UkSponsorshipDocumentType, string | null>> = {};
  const submittedDocumentExpiryTypes: UkSponsorshipDocumentType[] = [];
  for (const documentType of UK_SPONSORSHIP_DOCUMENT_TYPES) {
    const submittedDate = optionalDate(`expiry_date_${documentType}`);
    if (submittedDate === false) {
      return {
        ok: false,
        status: 400,
        message: `The expiry date for ${documentType.replace(/^UK_/, "").replace(/_/g, " ").toLowerCase()} is invalid.`,
      };
    }
    const dateFieldName = `expiry_date_${documentType}`;
    if (form.has(dateFieldName)) {
      submittedDocumentExpiryTypes.push(documentType);
      documentExpiryDates[documentType] = submittedDate;
    }
  }

  // Keep legacy passport/visa-only clients compatible. The new per-document
  // fields take precedence when a caller explicitly submits them.
  if (!form.has("expiry_date_UK_PASSPORT") && form.has("passport_expiry_date")) {
    documentExpiryDates.UK_PASSPORT = passportExpiryDate;
    submittedDocumentExpiryTypes.push("UK_PASSPORT");
  }
  if (!form.has("expiry_date_UK_VISA") && form.has("visa_expiry_date")) {
    documentExpiryDates.UK_VISA = visaExpiryDate;
    submittedDocumentExpiryTypes.push("UK_VISA");
  }

  const documentMetadata: Partial<Record<UkSponsorshipDocumentType, SponsorshipDocumentMetadata>> = {};
  const submittedDocumentMetadataTypes: UkSponsorshipDocumentType[] = [];
  for (const documentType of UK_SPONSORSHIP_DOCUMENT_TYPES) {
    if (SPONSORSHIP_METADATA_FIELDS.some((field) => form.has(`${field}_${documentType}`))) {
      submittedDocumentMetadataTypes.push(documentType);
    }
    const field = (name: typeof SPONSORSHIP_METADATA_FIELDS[number]) => form.get(`${name}_${documentType}`);
    const documentNumber = normalizeMetadataText(field("document_number"), 120);
    const issuingAuthority = normalizeMetadataText(field("issuing_authority"), 160);
    const issuingCountry = normalizeMetadataText(field("issuing_country"), 120);
    const rawIssueDate = field("issue_date");
    const issueDate = rawIssueDate === null || rawIssueDate === "" ? null :
      typeof rawIssueDate === "string" && isValidIsoDate(rawIssueDate) ? rawIssueDate : false;
    if ([documentNumber, issuingAuthority, issuingCountry].includes(false) || issueDate === false) {
      return { ok: false, status: 400, message: `Invalid metadata for ${documentType.replace(/^UK_/, "").replace(/_/g, " ").toLowerCase()}.` };
    }
    documentMetadata[documentType] = {
      documentNumber: documentNumber as string | null,
      issuingAuthority: issuingAuthority as string | null,
      issuingCountry: issuingCountry as string | null,
      issueDate: issueDate as string | null,
    };
  }

  // Keep the database effective-date constraint from surfacing as a raw
  // PostgreSQL error. A document's issue date must not follow its expiry date.
  for (const documentType of UK_SPONSORSHIP_DOCUMENT_TYPES) {
    const issueDate = documentMetadata[documentType]?.issueDate;
    const expiryDate = documentExpiryDates[documentType];
    if (issueDate && expiryDate && issueDate > expiryDate) {
      const label = documentType.replace(/^UK_/, "").replace(/_/g, " ").toLowerCase();
      return {
        ok: false,
        status: 400,
        message: `The issue date for the ${label} must be on or before its expiry date.`,
      };
    }
  }

  const documents: ValidatedSponsorshipDocument[] = [];
  for (const [documentType, field] of Object.entries(UK_SPONSORSHIP_DOCUMENT_FIELDS) as [UkSponsorshipDocumentType, string][]) {
    const value = form.get(field);
    if (value === null || value === "") continue;
    if (!(value instanceof File) || value.size < 1) {
      return { ok: false, status: 400, message: `Select a valid file for ${field.replace(/_/g, " ")}.` };
    }
    if (value.size > MAX_SPONSORSHIP_DOCUMENT_BYTES) {
      return { ok: false, status: 413, message: "Each sponsorship document must be no larger than 10 MB." };
    }

    const bytes = Buffer.from(await value.arrayBuffer());
    const detectedType = detectContentType(bytes);
    if (!detectedType || detectedType !== value.type || !ALLOWED_CONTENT_TYPES.has(detectedType)) {
      return {
        ok: false,
        status: 400,
        message: `The ${field.replace(/_/g, " ")} file must be a genuine PDF, JPEG, PNG, WebP, or UTF-8 text file.`,
      };
    }

    documents.push({
      documentType,
      fileName: sanitizeSponsorshipFileName(value.name || "document"),
      contentType: detectedType,
      bytes,
    });
  }

  return {
    ok: true,
    nationality,
    passportExpiryDate,
    visaExpiryDate,
    documents,
    documentExpiryDates,
    documentMetadata,
    submittedDocumentMetadataTypes,
    submittedDocumentExpiryTypes,
  };
}
