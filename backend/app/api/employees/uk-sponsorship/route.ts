import { connection, NextResponse } from "next/server";
import { pool } from "../../../../lib/db";
import { getTenantPermissionActor, hasTenantPermission } from "../../../../lib/permissions";
import { organizationIsActive } from "../../../../lib/schedule-utils";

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

function canReadSponsorship(actor: NonNullable<Awaited<ReturnType<typeof getTenantPermissionActor>>>): boolean {
  if (actor.kind === "ORGANIZATION_ADMIN") return true;
  return actor.roleName === "HR_MANAGER" &&
    (hasTenantPermission(actor, "employee.view") || hasTenantPermission(actor, "employee.update"));
}

export async function GET() {
  await connection();

  try {
    const actor = await getTenantPermissionActor();
    if (!actor) return jsonResponse({ message: "Authentication required." }, 401);
    if (!canReadSponsorship(actor)) {
      return jsonResponse({ message: "You do not have permission to view UK sponsorship records." }, 403);
    }
    if (!(await organizationIsActive(pool, actor.organizationId))) {
      return jsonResponse({ message: "This organization is not active." }, 403);
    }

    const result = await pool.query(
      "SELECT e.id, e.employee_code, e.first_name, e.last_name, e.email, e.phone, e.city, e.country, " +
      "e.designation, e.employment_status, e.joining_date::text AS joining_date, " +
      "d.name AS department_name, workforce_role.name AS workforce_role, " +
      "NULLIF(TRIM(CONCAT_WS(' ', manager.first_name, manager.last_name)), '') AS manager_name, " +
      "s.nationality, s.document_metadata, " +
      "COALESCE(s.passport_expiry_date, document_data.passport_expiry_date)::text AS passport_expiry_date, " +
      "COALESCE(s.visa_expiry_date, document_data.visa_expiry_date)::text AS visa_expiry_date, " +
      "COALESCE(document_data.documents, '[]'::jsonb) AS documents, " +
      "s.updated_at AS sponsorship_updated_at " +
      "FROM public.employees AS e " +
      "LEFT JOIN public.employee_uk_sponsorship AS s ON s.organization_id = e.organization_id AND s.employee_id = e.id " +
      "LEFT JOIN LATERAL (" +
      "  SELECT COALESCE(jsonb_agg(jsonb_build_object(" +
      "    'type', d.document_type, 'file_name', d.original_filename, 'content_type', d.mime_type, " +
      "    'file_size_bytes', d.size_bytes, 'version_number', d.version_number, 'uploaded_at', d.created_at, " +
      "    'effective_from', d.effective_from, 'effective_to', d.effective_to, " +
      "    'metadata', d.sponsorship_metadata, " +
      "    'document_number', d.sponsorship_metadata ->> 'documentNumber', " +
      "    'reference_number', d.sponsorship_metadata ->> 'referenceNumber', " +
      "    'download_url', '/employees/' || e.id::text || '/sponsorship/documents/' || d.document_type " +
      "  ) ORDER BY d.document_type), '[]'::jsonb) AS documents, " +
      "  MAX(d.effective_to) FILTER (WHERE d.document_type = 'UK_PASSPORT') AS passport_expiry_date, " +
      "  MAX(d.effective_to) FILTER (WHERE d.document_type = 'UK_VISA') AS visa_expiry_date " +
      "  FROM public.employee_documents AS d " +
      "  WHERE d.organization_id = e.organization_id AND d.employee_id = e.id " +
      "    AND d.is_current IS TRUE AND d.document_type IN (" +
      "      'UK_NATIONALITY_EVIDENCE', 'UK_PASSPORT', 'UK_VISA', 'UK_CERTIFICATE_OF_SPONSORSHIP', 'UK_RIGHT_TO_WORK', 'UK_JOB_CONTRACT'" +
      "    )" +
      ") AS document_data ON TRUE " +
      "LEFT JOIN public.departments AS d ON d.id = e.department_id AND d.organization_id = e.organization_id " +
      "LEFT JOIN public.roles AS workforce_role ON workforce_role.id = e.workforce_role_id AND workforce_role.organization_id = e.organization_id " +
      "LEFT JOIN public.employees AS manager ON manager.id = e.manager_id AND manager.organization_id = e.organization_id " +
      "WHERE e.organization_id = $1::uuid " +
      "  AND LOWER(BTRIM(e.country)) IN ('united kingdom', 'uk', 'gb') " +
      "ORDER BY LOWER(e.last_name), LOWER(e.first_name), e.employee_code",
      [actor.organizationId],
    );

    return jsonResponse({ status: "ok", employees: result.rows });
  } catch (error) {
    console.error("Failed to load UK sponsorship directory:", error);
    return jsonResponse({ message: "Unable to load UK sponsorship records right now." }, 500);
  }
}