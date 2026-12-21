import { NextResponse } from "next/server";
import { pool } from "../../../../../lib/db";
import { getTenantPermissionActor, hasTenantPermission } from "../../../../../lib/permissions";
import { validateSameOriginRequest } from "../../../../../lib/request-security";
import { isSponsorshipDocumentType, readSponsorshipUpload } from "../../../../../lib/uk-sponsorship";

type RouteContext = { params: Promise<{ id: string }> };
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: {
    "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache",
    Expires: "0", "X-Content-Type-Options": "nosniff",
  }});
}
function mayManage(actor: NonNullable<Awaited<ReturnType<typeof getTenantPermissionActor>>>) {
  return actor.kind === "ORGANIZATION_ADMIN" ||
    (actor.kind === "ORGANIZATION_USER" && actor.roleName === "HR_MANAGER" &&
      (hasTenantPermission(actor, "employee.view") || hasTenantPermission(actor, "employee.update")));
}
async function requireSponsorshipActor() {
  const actor = await getTenantPermissionActor();
  if (!actor) return { actor: null, response: jsonResponse({ message: "Authentication required" }, 401) };
  if (!mayManage(actor)) return { actor: null, response: jsonResponse({ message: "You do not have permission to access UK sponsorship records." }, 403) };
  return { actor, response: null };
}

export async function GET(_request: Request, context: RouteContext) {
  const { actor, response } = await requireSponsorshipActor();
  if (response) return response;
  const { id } = await context.params;
  if (!UUID_PATTERN.test(id)) return jsonResponse({ message: "Invalid employee ID." }, 400);
  try {
    const result = await pool.query(
      `SELECT s.nationality, s.passport_expiry_date::text, s.visa_expiry_date::text, s.updated_at,
              d.document_type, d.file_name, d.content_type, d.file_size_bytes, d.created_at AS uploaded_at
       FROM public.employees e
       LEFT JOIN public.employee_uk_sponsorship s
         ON s.employee_id = e.id AND s.organization_id = e.organization_id
       LEFT JOIN public.employee_uk_sponsorship_documents d
         ON d.employee_id = e.id AND d.organization_id = e.organization_id
       WHERE e.id = $1::uuid AND e.organization_id = $2::uuid
         AND LOWER(BTRIM(e.country)) IN ('united kingdom', 'uk', 'gb')
       ORDER BY d.document_type NULLS LAST`,
      [id, actor.organizationId],
    );
    if (!result.rows.length) return jsonResponse({ message: "UK workforce member not found." }, 404);
    const first = result.rows[0];
    return jsonResponse({ sponsorship: {
      nationality: first.nationality,
      passport_expiry_date: first.passport_expiry_date,
      visa_expiry_date: first.visa_expiry_date,
      updated_at: first.updated_at,
      documents: result.rows.filter(row => row.document_type).map(row => ({
        type: row.document_type, file_name: row.file_name, content_type: row.content_type,
        file_size_bytes: row.file_size_bytes, uploaded_at: row.uploaded_at,
        download_url: `/employees/${encodeURIComponent(id)}/sponsorship/documents/${encodeURIComponent(row.document_type)}`,
      })),
    }});
  } catch (error) {
    console.error("Failed to load UK sponsorship details:", error);
    return jsonResponse({ message: "Unable to load UK sponsorship details right now." }, 500);
  }
}

export async function PUT(request: Request, context: RouteContext) {
  const originError = validateSameOriginRequest(request);
  if (originError) return originError;
  const { actor, response } = await requireSponsorshipActor();
  if (response) return response;
  const { id } = await context.params;
  if (!UUID_PATTERN.test(id)) return jsonResponse({ message: "Invalid employee ID." }, 400);
  const upload = await readSponsorshipUpload(request);
  if (!upload.ok) return jsonResponse({ message: upload.message }, upload.status);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const employee = await client.query(
      `SELECT id FROM public.employees
       WHERE id = $1::uuid AND organization_id = $2::uuid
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
        employee_id, organization_id, nationality, passport_expiry_date, visa_expiry_date,
        created_by_user_id, updated_by_user_id
       ) VALUES ($1::uuid, $2::uuid, $3, $4::date, $5::date, $6::uuid, $6::uuid)
       ON CONFLICT (employee_id) DO UPDATE SET
        nationality = EXCLUDED.nationality,
        passport_expiry_date = EXCLUDED.passport_expiry_date,
        visa_expiry_date = EXCLUDED.visa_expiry_date,
        updated_by_user_id = EXCLUDED.updated_by_user_id,
        updated_at = NOW()`,
      [id, actor.organizationId, upload.nationality, upload.passportExpiryDate, upload.visaExpiryDate, actor.userId],
    );
    for (const document of upload.documents) {
      await client.query(
        `INSERT INTO public.employee_uk_sponsorship_documents (
          organization_id, employee_id, document_type, file_name, content_type,
          file_size_bytes, file_data, uploaded_by_user_id
         ) VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8::uuid)
         ON CONFLICT (organization_id, employee_id, document_type) DO UPDATE SET
          file_name = EXCLUDED.file_name, content_type = EXCLUDED.content_type,
          file_size_bytes = EXCLUDED.file_size_bytes, file_data = EXCLUDED.file_data,
          uploaded_by_user_id = EXCLUDED.uploaded_by_user_id, updated_at = NOW()`,
        [actor.organizationId, id, document.documentType, document.fileName, document.contentType, document.bytes.length, document.bytes, actor.userId],
      );
    }
    await client.query("COMMIT");
    return jsonResponse({
      status: "ok", message: "UK sponsorship details saved.",
      uploaded_documents: upload.documents.map(document => document.documentType),
    });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* Preserve original failure. */ }
    console.error("Failed to save UK sponsorship details:", error);
    return jsonResponse({ message: "Unable to save UK sponsorship details right now." }, 500);
  } finally {
    client.release();
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const originError = validateSameOriginRequest(request);
  if (originError) return originError;
  const { actor, response } = await requireSponsorshipActor();
  if (response) return response;
  const { id, documentType } = await context.params as unknown as { id: string; documentType?: string };
  if (!UUID_PATTERN.test(id) || !documentType || !isSponsorshipDocumentType(documentType)) {
    return jsonResponse({ message: "Invalid sponsorship document." }, 400);
  }
  try {
    const deleted = await pool.query(
      `DELETE FROM public.employee_uk_sponsorship_documents d
       USING public.employees e
       WHERE d.employee_id = e.id AND d.organization_id = e.organization_id
         AND d.organization_id = $1::uuid AND d.employee_id = $2::uuid
         AND d.document_type = $3
         AND LOWER(BTRIM(e.country)) IN ('united kingdom', 'uk', 'gb')
       RETURNING d.id`,
      [actor.organizationId, id, documentType],
    );
    if (!deleted.rowCount) return jsonResponse({ message: "Sponsorship document not found." }, 404);
    return jsonResponse({ status: "ok" });
  } catch (error) {
    console.error("Failed to delete sponsorship document:", error);
    return jsonResponse({ message: "Unable to delete sponsorship document right now." }, 500);
  }
}
