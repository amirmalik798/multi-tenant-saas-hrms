import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { pool } from "../../../../../lib/db";
import { getTenantPermissionActor, hasTenantPermission } from "../../../../../lib/permissions";
import { validateSameOriginRequest } from "../../../../../lib/request-security";
import { isSponsorshipDocumentType, readSponsorshipUpload } from "../../../../../lib/uk-sponsorship";

type RouteContext = { params: Promise<{ id: string }> };
type SponsorshipPermission = "read" | "write";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      Pragma: "no-cache",
      Expires: "0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function canAccessSponsorship(
  actor: NonNullable<Awaited<ReturnType<typeof getTenantPermissionActor>>>,
  permission: SponsorshipPermission,
): boolean {
  if (actor.kind === "ORGANIZATION_ADMIN") return true;
  if (actor.roleName !== "HR_MANAGER") return false;

  return permission === "read"
    ? hasTenantPermission(actor, "employee.view") || hasTenantPermission(actor, "employee.update")
    : hasTenantPermission(actor, "employee.create") || hasTenantPermission(actor, "employee.update");
}

async function requireSponsorshipActor(permission: SponsorshipPermission) {
  const actor = await getTenantPermissionActor();
  if (!actor) {
    return {
      actor: null,
      response: jsonResponse({ message: "Authentication required" }, 401),
    };
  }

  if (!canAccessSponsorship(actor, permission)) {
    return {
      actor: null,
      response: jsonResponse(
        { message: "You do not have permission to access UK sponsorship records." },
        403,
      ),
    };
  }

  return { actor, response: null };
}

export async function GET(_request: Request, context: RouteContext) {
  const { actor, response } = await requireSponsorshipActor("read");
  if (response) return response;

  const { id } = await context.params;
  if (!UUID_PATTERN.test(id)) {
    return jsonResponse({ message: "Invalid employee ID." }, 400);
  }

  // Match the employee directory's profile-read permission. Sponsorship-only
  // access must not grant access to employee profile or emergency-contact data.
  const canViewEmployeeProfile =
    actor.kind === "ORGANIZATION_ADMIN" ||
    (actor.roleName === "HR_MANAGER" && hasTenantPermission(actor, "employee.view"));

  try {
    const result = await pool.query(
      `SELECT
         e.employee_code,
         e.first_name,
         e.last_name,
         e.email,
         e.phone,
         e.country,
         e.city,
         e.designation,
         e.joining_date::text AS joining_date,
         e.department_id::text AS department_id,
         e.manager_id::text AS manager_id,
         workforce_role.name AS workforce_role,
         department_record.name AS department_name,
         NULLIF(TRIM(CONCAT_WS(' ', profile_manager.first_name, profile_manager.last_name)), '') AS manager_name,
         e.emergency_contact_name,
         e.emergency_contact_relationship,
         e.emergency_contact_phone,
         s.nationality,
         COALESCE(
           s.passport_expiry_date,
           (
             SELECT MAX(passport_document.effective_to)
             FROM public.employee_documents AS passport_document
             WHERE passport_document.organization_id = e.organization_id
               AND passport_document.employee_id = e.id
               AND passport_document.document_type = 'UK_PASSPORT'
               AND passport_document.is_current IS TRUE
           )
         )::text AS passport_expiry_date,
         COALESCE(
           s.visa_expiry_date,
           (
             SELECT MAX(visa_document.effective_to)
             FROM public.employee_documents AS visa_document
             WHERE visa_document.organization_id = e.organization_id
               AND visa_document.employee_id = e.id
               AND visa_document.document_type = 'UK_VISA'
               AND visa_document.is_current IS TRUE
           )
         )::text AS visa_expiry_date,
         s.updated_at,
         s.document_metadata,
         d.document_type,
         d.original_filename,
         d.mime_type,
         d.size_bytes,
         TO_CHAR(d.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS uploaded_at,
         d.effective_from::text AS effective_from,
         d.effective_to::text AS effective_to,
         d.sponsorship_metadata,
         d.version_number
       FROM public.employees AS e
       LEFT JOIN public.employee_uk_sponsorship AS s
         ON s.organization_id = e.organization_id
        AND s.employee_id = e.id
       LEFT JOIN public.roles AS workforce_role
         ON workforce_role.id = e.workforce_role_id
        AND workforce_role.organization_id = e.organization_id
        AND workforce_role.scope = 'ORGANIZATION'
       LEFT JOIN public.departments AS department_record
         ON department_record.id = e.department_id
        AND department_record.organization_id = e.organization_id
       LEFT JOIN public.employees AS profile_manager
         ON profile_manager.id = e.manager_id
        AND profile_manager.organization_id = e.organization_id
       LEFT JOIN public.employee_documents AS d
         ON d.organization_id = e.organization_id
        AND d.employee_id = e.id
        AND d.document_type IN (
          'UK_NATIONALITY_EVIDENCE',
          'UK_PASSPORT',
          'UK_VISA',
          'UK_CERTIFICATE_OF_SPONSORSHIP',
          'UK_RIGHT_TO_WORK',
          'UK_JOB_CONTRACT'
        )
        AND d.is_current IS TRUE
       WHERE e.id = $1::uuid
         AND e.organization_id = $2::uuid
         AND LOWER(BTRIM(e.country)) IN ('united kingdom', 'uk', 'gb')
       ORDER BY d.document_type NULLS LAST`,
      [id, actor.organizationId],
    );

    if (!result.rows.length) {
      return jsonResponse({ message: "UK workforce member not found." }, 404);
    }

    const first = result.rows[0];
    const documents = result.rows
      .filter((row) => row.document_type)
      .map((row) => ({
        type: row.document_type,
        file_name: row.original_filename,
        content_type: row.mime_type,
        file_size_bytes: Number(row.size_bytes),
        version_number: row.version_number,
        uploaded_at: row.uploaded_at,
        effective_from: row.effective_from,
        effective_to: row.effective_to,
        metadata: row.sponsorship_metadata ?? {},
        download_url: `/employees/${encodeURIComponent(id)}/sponsorship/documents/${encodeURIComponent(row.document_type)}`,
      }));
    const passportExpiryDate = documents.find((document) => document.type === "UK_PASSPORT")?.effective_to ?? first.passport_expiry_date;
    const visaExpiryDate = documents.find((document) => document.type === "UK_VISA")?.effective_to ?? first.visa_expiry_date;

    return jsonResponse({
      sponsorship: {
        employee_profile: canViewEmployeeProfile ? {
          employee_code: first.employee_code,
          first_name: first.first_name,
          last_name: first.last_name,
          email: first.email,
          phone: first.phone,
          country: first.country,
          city: first.city,
          designation: first.designation,
          joining_date: first.joining_date,
          workforce_role: first.workforce_role,
          department_id: first.department_id,
          department_name: first.department_name,
          manager_id: first.manager_id,
          manager_name: first.manager_name,
          emergency_contact_name: first.emergency_contact_name,
          emergency_contact_relationship: first.emergency_contact_relationship,
          emergency_contact_phone: first.emergency_contact_phone,
        } : null,
        nationality: first.nationality,
        passport_expiry_date: passportExpiryDate,
        visa_expiry_date: visaExpiryDate,
        updated_at: first.updated_at,
        documents,
        document_metadata: first.document_metadata ?? {},
      },
    });
  } catch (error) {
    console.error("Failed to load UK sponsorship details:", error);
    return jsonResponse({ message: "Unable to load UK sponsorship details right now." }, 500);
  }
}

export async function PUT(request: Request, context: RouteContext) {
  const originError = validateSameOriginRequest(request);
  if (originError) return originError;

  const { actor, response } = await requireSponsorshipActor("write");
  if (response) return response;

  const { id } = await context.params;
  if (!UUID_PATTERN.test(id)) {
    return jsonResponse({ message: "Invalid employee ID." }, 400);
  }

  const upload = await readSponsorshipUpload(request);
  if (!upload.ok) {
    return jsonResponse({ message: upload.message }, upload.status);
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const employee = await client.query(
      `SELECT id
       FROM public.employees
       WHERE id = $1::uuid
         AND organization_id = $2::uuid
         AND LOWER(BTRIM(country)) IN ('united kingdom', 'uk', 'gb')
       FOR UPDATE`,
      [id, actor.organizationId],
    );

    if (employee.rowCount !== 1) {
      await client.query("ROLLBACK");
      return jsonResponse({ message: "UK workforce member not found." }, 404);
    }

    await client.query(
      `INSERT INTO public.employee_uk_sponsorship (
         employee_id,
         organization_id,
         nationality,
         passport_expiry_date,
         visa_expiry_date,
         document_metadata,
         created_by_user_id,
         updated_by_user_id
       )
       VALUES ($1::uuid, $2::uuid, $3, $4::date, $5::date, $7::jsonb, $6::uuid, $6::uuid)
       ON CONFLICT (employee_id) DO UPDATE SET
         nationality = EXCLUDED.nationality,
         passport_expiry_date = EXCLUDED.passport_expiry_date,
         visa_expiry_date = EXCLUDED.visa_expiry_date,
         document_metadata = employee_uk_sponsorship.document_metadata || EXCLUDED.document_metadata,
         updated_by_user_id = EXCLUDED.updated_by_user_id,
         updated_at = NOW()`,
      [
        id,
        actor.organizationId,
        upload.nationality,
        upload.submittedDocumentExpiryTypes.includes("UK_PASSPORT")
          ? upload.documentExpiryDates.UK_PASSPORT ?? null
          : upload.passportExpiryDate,
        upload.submittedDocumentExpiryTypes.includes("UK_VISA")
          ? upload.documentExpiryDates.UK_VISA ?? null
          : upload.visaExpiryDate,
        actor.userId,
        JSON.stringify(Object.fromEntries(
          upload.submittedDocumentMetadataTypes.map((documentType) => [
            documentType,
            upload.documentMetadata[documentType],
          ]),
        )),
      ],
    );

    for (const documentType of upload.submittedDocumentExpiryTypes) {
      const expiryDate = upload.documentExpiryDates[documentType] ?? null;
      const updatedDocument = await client.query(
        `UPDATE public.employee_documents
         SET effective_to = $4::date,
             updated_at = NOW()
         WHERE organization_id = $1::uuid
           AND employee_id = $2::uuid
           AND document_type = $3
           AND is_current IS TRUE
         RETURNING id`,
        [actor.organizationId, id, documentType, expiryDate],
      );

      // A date can be captured before the matching file is uploaded. Retain
      // passport/visa dates in the established sponsorship metadata table;
      // other document types gain an effective_to value when their file exists.
      if (updatedDocument.rowCount === 0 && documentType !== "UK_PASSPORT" && documentType !== "UK_VISA") {
        continue;
      }
    }

    for (const documentType of upload.submittedDocumentMetadataTypes) {
      const metadata = upload.documentMetadata[documentType];
      if (!metadata) continue;
      await client.query(
        `UPDATE public.employee_documents
         SET effective_from = $4::date,
             sponsorship_metadata = $5::jsonb,
             updated_at = NOW()
         WHERE organization_id = $1::uuid
           AND employee_id = $2::uuid
           AND document_type = $3
           AND is_current IS TRUE`,
        [
          actor.organizationId,
          id,
          documentType,
          metadata.issueDate,
          JSON.stringify({
            documentNumber: metadata.documentNumber,
            issuingAuthority: metadata.issuingAuthority,
            issuingCountry: metadata.issuingCountry,
          }),
        ],
      );
    }

    for (const document of upload.documents) {
      if (!isSponsorshipDocumentType(document.documentType)) {
        throw new Error("Unsupported UK sponsorship document type.");
      }

      const previousVersions = await client.query<{
        id: string;
        document_family_id: string;
        version_number: number;
        effective_to: string | null;
      }>(
        `SELECT id, document_family_id, version_number, effective_to::text
         FROM public.employee_documents
         WHERE organization_id = $1::uuid
           AND employee_id = $2::uuid
           AND document_type = $3
         ORDER BY version_number DESC, created_at DESC
         FOR UPDATE`,
        [actor.organizationId, id, document.documentType],
      );

      const previous = previousVersions.rows[0];
      const nextVersion = previous
        ? Math.max(...previousVersions.rows.map((row) => row.version_number)) + 1
        : 1;

      await client.query(
        `UPDATE public.employee_documents
         SET is_current = FALSE
         WHERE organization_id = $1::uuid
           AND employee_id = $2::uuid
           AND document_type = $3
           AND is_current IS TRUE`,
        [actor.organizationId, id, document.documentType],
      );

      const expiryWasSubmitted = upload.submittedDocumentExpiryTypes.includes(document.documentType);
      const expiryDate = expiryWasSubmitted
        ? upload.documentExpiryDates[document.documentType] ?? null
        : previous?.effective_to ?? null;

      const checksum = createHash("sha256").update(document.bytes).digest("hex");

      await client.query(
        `INSERT INTO public.employee_documents (
           organization_id,
           employee_id,
           document_type,
           visibility,
           original_filename,
           mime_type,
           size_bytes,
           sha256,
           content,
           uploaded_by_user_id,
           document_family_id,
           version_number,
           is_current,
           supersedes_document_id,
           effective_from,
           effective_to,
           sponsorship_metadata,
           legal_hold,
           contract_id
         )
         VALUES (
           $1::uuid, $2::uuid, $3, 'HR_ONLY', $4, $5, $6,
           $7, $8, $9::uuid, COALESCE($10::uuid, gen_random_uuid()),
           $11, TRUE, $12::uuid, $13::date, $14::date, $15::jsonb, FALSE, NULL
         )`,
        [
          actor.organizationId,
          id,
          document.documentType,
          document.fileName,
          document.contentType,
          document.bytes.length,
          checksum,
          document.bytes,
          actor.userId,
          previous?.document_family_id ?? null,
          nextVersion,
          previous?.id ?? null,
          upload.documentMetadata[document.documentType]?.issueDate ?? null,
          expiryDate,
          JSON.stringify({
            documentNumber: upload.documentMetadata[document.documentType]?.documentNumber ?? null,
            issuingAuthority: upload.documentMetadata[document.documentType]?.issuingAuthority ?? null,
            issuingCountry: upload.documentMetadata[document.documentType]?.issuingCountry ?? null,
          }),
        ],
      );
    }

    await client.query("COMMIT");

    return jsonResponse({
      status: "ok",
      message: "UK sponsorship details and evidence saved.",
      uploaded_documents: upload.documents.map((document) => document.documentType),
    });
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      /* Preserve the original failure. */
    }
    console.error("Failed to save UK sponsorship details:", error);
    return jsonResponse({ message: "Unable to save UK sponsorship details right now." }, 500);
  } finally {
    client.release();
  }
}
