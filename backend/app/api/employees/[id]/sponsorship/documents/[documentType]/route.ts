import { Buffer } from "node:buffer";
import { NextResponse } from "next/server";
import { pool } from "../../../../../../../lib/db";
import { getTenantPermissionActor } from "../../../../../../../lib/permissions";
import { isSponsorshipDocumentType, MAX_SPONSORSHIP_DOCUMENT_BYTES, sanitizeSponsorshipFileName } from "../../../../../../../lib/uk-sponsorship";

type RouteContext = { params: Promise<{ id: string; documentType: string }> };
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, context: RouteContext) {
  const actor = await getTenantPermissionActor();
  if (!actor) return NextResponse.json({ message: "Authentication required" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const permitted = actor.kind === "ORGANIZATION_ADMIN" ||
    (actor.kind === "ORGANIZATION_USER" && actor.roleName === "HR_MANAGER" &&
      (actor.permissions.includes("employee.view") || actor.permissions.includes("employee.update")));
  if (!permitted) return NextResponse.json({ message: "You do not have permission to access UK sponsorship documents." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  const { id, documentType } = await context.params;
  if (!UUID_PATTERN.test(id) || !isSponsorshipDocumentType(documentType)) {
    return NextResponse.json({ message: "Invalid sponsorship document." }, { status: 400 });
  }
  try {
    const result = await pool.query<{
      file_data: Buffer; file_name: string; content_type: string; file_size_bytes: number;
    }>(
      `SELECT d.file_data, d.file_name, d.content_type, d.file_size_bytes
       FROM public.employee_uk_sponsorship_documents d
       JOIN public.employees e ON e.id = d.employee_id AND e.organization_id = d.organization_id
       WHERE d.organization_id = $1::uuid AND d.employee_id = $2::uuid
         AND d.document_type = $3
         AND LOWER(BTRIM(e.country)) IN ('united kingdom', 'uk', 'gb')
       LIMIT 1`,
      [actor.organizationId, id, documentType],
    );
    const file = result.rows[0];
    if (!file) return NextResponse.json({ message: "Sponsorship document not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });
    if (!Buffer.isBuffer(file.file_data) || file.file_data.length < 1 ||
        file.file_data.length > MAX_SPONSORSHIP_DOCUMENT_BYTES ||
        file.file_data.length !== file.file_size_bytes ||
        !["application/pdf", "image/jpeg", "image/png", "image/webp", "text/plain"].includes(file.content_type)) {
      return NextResponse.json({ message: "The stored sponsorship document is invalid." }, { status: 500, headers: { "Cache-Control": "no-store" } });
    }
    const filename = sanitizeSponsorshipFileName(file.file_name).replace(/["\\]/g, "_");
    return new NextResponse(new Uint8Array(file.file_data), {
      status: 200,
      headers: {
        "Content-Type": file.content_type,
        "Content-Length": String(file.file_data.length),
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store, max-age=0",
        Pragma: "no-cache",
        Expires: "0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Failed to download UK sponsorship document:", error);
    return NextResponse.json({ message: "Unable to download sponsorship document right now." }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
