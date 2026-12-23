import { createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import { NextResponse } from "next/server";
import { pool } from "../../../../../../../lib/db";
import { getTenantPermissionActor, hasTenantPermission } from "../../../../../../../lib/permissions";
import { validateSameOriginRequest } from "../../../../../../../lib/request-security";
import {
  isSponsorshipDocumentType,
  MAX_SPONSORSHIP_DOCUMENT_BYTES,
  sanitizeSponsorshipFileName,
} from "../../../../../../../lib/uk-sponsorship";

type RouteContext = { params: Promise<{ id: string; documentType: string }> };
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

function mayReadSponsorship(
  actor: NonNullable<Awaited<ReturnType<typeof getTenantPermissionActor>>>,
): boolean {
  return actor.kind === "ORGANIZATION_ADMIN" ||
    (actor.kind === "ORGANIZATION_USER" &&
      actor.roleName === "HR_MANAGER" &&
      (hasTenantPermission(actor, "employee.view") ||
        hasTenantPermission(actor, "employee.update")));
}

export async function GET(request: Request, context: RouteContext) {
  const inlinePreview = new URL(request.url).searchParams.get("preview") === "1";
  const actor = await getTenantPermissionActor();
  if (!actor) return jsonResponse({ message: "Authentication required." }, 401);
  if (!mayReadSponsorship(actor)) {
    return jsonResponse({ message: "You do not have permission to access UK sponsorship documents." }, 403);
  }

  const { id, documentType } = await context.params;
  if (!UUID_PATTERN.test(id) || !isSponsorshipDocumentType(documentType)) {
    return jsonResponse({ message: "Invalid sponsorship document." }, 400);
  }

  try {
    const result = await pool.query<{
      content: Buffer;
      original_filename: string;
      mime_type: string;
      size_bytes: number | string;
      sha256: string;
    }>(
      `SELECT
         d.content,
         d.original_filename,
         d.mime_type,
         d.size_bytes,
         d.sha256
       FROM public.employee_documents AS d
       JOIN public.employees AS e
         ON e.organization_id = d.organization_id
        AND e.id = d.employee_id
       WHERE d.organization_id = $1::uuid
         AND d.employee_id = $2::uuid
         AND d.document_type = $3
         AND d.is_current IS TRUE
         AND LOWER(BTRIM(e.country)) IN ('united kingdom', 'uk', 'gb')
       ORDER BY d.version_number DESC, d.created_at DESC
       LIMIT 1`,
      [actor.organizationId, id, documentType],
    );

    const document = result.rows[0];
    if (!document) return jsonResponse({ message: "Sponsorship document not found." }, 404);

    const fileSize = Number(document.size_bytes);
    if (
      !Buffer.isBuffer(document.content) ||
      fileSize < 1 ||
      fileSize > MAX_SPONSORSHIP_DOCUMENT_BYTES ||
      document.content.length !== fileSize ||
      !["application/pdf", "image/jpeg", "image/png", "image/webp", "text/plain"].includes(document.mime_type)
    ) {
      return jsonResponse({ message: "The stored sponsorship document is invalid." }, 500);
    }

    const actualHash = createHash("sha256").update(document.content).digest("hex");
    if (actualHash !== document.sha256.trim()) {
      return jsonResponse({ message: "The stored sponsorship document failed its integrity check." }, 500);
    }

    const filename = sanitizeSponsorshipFileName(document.original_filename)
      .replace(/["\\]/g, "_");

    return new NextResponse(new Uint8Array(document.content), {
      status: 200,
      headers: {
        "Content-Type": document.mime_type,
        "Content-Length": String(fileSize),
        "Content-Disposition": `${inlinePreview ? "inline" : "attachment"}; filename="${filename}"`,
        "Cache-Control": "private, no-store, max-age=0",
        Pragma: "no-cache",
        Expires: "0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Failed to download UK sponsorship document:", error);
    return jsonResponse({ message: "Unable to download sponsorship document right now." }, 500);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const originError = validateSameOriginRequest(request);
  if (originError) return originError;

  const actor = await getTenantPermissionActor();
  if (!actor) return jsonResponse({ message: "Authentication required." }, 401);
  const mayManage = actor.kind === "ORGANIZATION_ADMIN" ||
    (actor.kind === "ORGANIZATION_USER" &&
      actor.roleName === "HR_MANAGER" &&
      hasTenantPermission(actor, "employee.update"));
  if (!mayManage) {
    return jsonResponse({ message: "You do not have permission to manage UK sponsorship documents." }, 403);
  }

  const { id, documentType } = await context.params;
  if (!UUID_PATTERN.test(id) || !isSponsorshipDocumentType(documentType)) {
    return jsonResponse({ message: "Invalid sponsorship document." }, 400);
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query(
      `SELECT d.id
       FROM public.employee_documents AS d
       JOIN public.employees AS e
         ON e.organization_id = d.organization_id
        AND e.id = d.employee_id
       WHERE d.organization_id = $1::uuid
         AND d.employee_id = $2::uuid
         AND d.document_type = $3
         AND d.is_current IS TRUE
         AND LOWER(BTRIM(e.country)) IN ('united kingdom', 'uk', 'gb')
       FOR UPDATE OF d`,
      [actor.organizationId, id, documentType],
    );

    if (!current.rows.length) {
      await client.query("ROLLBACK");
      return jsonResponse({ message: "Sponsorship document not found." }, 404);
    }

    await client.query(
      `UPDATE public.employee_documents
       SET is_current = FALSE, updated_at = NOW()
       WHERE organization_id = $1::uuid
         AND employee_id = $2::uuid
         AND document_type = $3
         AND is_current IS TRUE`,
      [actor.organizationId, id, documentType],
    );

    await client.query("COMMIT");
    return jsonResponse({ status: "ok", message: "Document archived from the current sponsorship record." });
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* Preserve the original failure. */ }
    console.error("Failed to archive UK sponsorship document:", error);
    return jsonResponse({ message: "Unable to archive sponsorship document right now." }, 500);
  } finally {
    client.release();
  }
}