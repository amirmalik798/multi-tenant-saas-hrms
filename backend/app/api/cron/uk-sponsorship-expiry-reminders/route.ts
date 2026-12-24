import { Buffer } from "node:buffer";
import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

import { pool } from "../../../../lib/db";
import { getTenantPermissionActor, hasTenantPermission } from "../../../../lib/permissions";
import { validateSameOriginRequest } from "../../../../lib/request-security";
import {
  sendUkSponsorshipDocumentExpiryReminderEmail,
  sendUkSponsorshipEmployeeDocumentExpiryReminderEmail,
} from "../../../../lib/email";

const DOCUMENT_LABELS: Readonly<Record<string, string>> = {
  UK_NATIONALITY_EVIDENCE: "Nationality evidence",
  UK_PASSPORT: "Passport",
  UK_VISA: "Visa",
  UK_CERTIFICATE_OF_SPONSORSHIP: "Certificate of Sponsorship",
  UK_RIGHT_TO_WORK: "Right to work",
  UK_JOB_CONTRACT: "Job contract",
};

type ExpiringDocumentRow = {
  organization_id: string;
  organization_name: string;
  employee_id: string;
  employee_name: string;
  employee_email: string | null;
  employee_employment_status: string;
  employee_code: string;
  document_type: string;
  expiry_date: string;
  local_today: string;
  days_until_expiry: number;
};

type RecipientRow = {
  email: string;
  recipient_type: "WORKSPACE" | "EMPLOYEE";
  portal_path: string | null;
};

type ReminderRow = {
  id: string;
  delivery_status: "PENDING" | "PROCESSING" | "SENT" | "FAILED";
  reminder_date: string;
};

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store, max-age=0",
      Pragma: "no-cache",
      Expires: "0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function isAuthorized(request: Request): boolean {
  const configuredSecret = process.env.CRON_SECRET?.trim();
  const authorization = request.headers.get("authorization") ?? "";

  if (!configuredSecret || !authorization.startsWith("Bearer ")) {
    return false;
  }

  const suppliedSecret = authorization.slice("Bearer ".length);
  const expected = Buffer.from(configuredSecret, "utf8");
  const supplied = Buffer.from(suppliedSecret, "utf8");

  return expected.length === supplied.length &&
    timingSafeEqual(expected, supplied);
}

function getWorkspaceUrl(path: string): string | null {
  const configuredOrigin =
    process.env.FRONTEND_URL?.trim() ||
    process.env.APP_ORIGIN?.trim();

  if (!configuredOrigin) return null;

  try {
    const origin = new URL(configuredOrigin);
    const localDevelopmentOrigin =
      origin.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);

    if (
      (origin.protocol !== "https:" && !localDevelopmentOrigin) ||
      origin.username ||
      origin.password
    ) {
      return null;
    }

    return new URL(path, origin.origin).toString();
  } catch {
    return null;
  }
}

async function getWorkspaceRecipients(organizationId: string): Promise<RecipientRow[]> {
  const result = await pool.query<RecipientRow>(
    `SELECT DISTINCT ON (LOWER(BTRIM(u.email)))
       LOWER(BTRIM(u.email)) AS email,
       'WORKSPACE'::text AS recipient_type,
       CASE
         WHEN r.name = 'ORGANIZATION_ADMIN' THEN '/org/uk-sponsorship'
         ELSE '/hr/uk-sponsorship'
       END AS portal_path
     FROM public.users AS u
     JOIN public.roles AS r
       ON r.id = u.role_id
      AND r.organization_id = u.organization_id
      AND r.scope = 'ORGANIZATION'
     WHERE u.organization_id = $1::uuid
       AND u.account_scope = 'ORGANIZATION'
       AND u.status = 'ACTIVE'
       AND NULLIF(BTRIM(u.email), '') IS NOT NULL
       AND (
         r.name = 'ORGANIZATION_ADMIN'
         OR (
           r.name = 'HR_MANAGER'
           AND EXISTS (
             SELECT 1
             FROM public.role_permissions AS rp
             JOIN public.permissions AS p
               ON p.id = rp.permission_id
              AND p.scope = 'ORGANIZATION'
             WHERE rp.role_id = r.id
               AND rp.scope = 'ORGANIZATION'
               AND p.permission_key IN ('employee.view', 'employee.update')
           )
         )
       )
     ORDER BY
       LOWER(BTRIM(u.email)),
       CASE WHEN r.name = 'ORGANIZATION_ADMIN' THEN 0 ELSE 1 END,
       u.created_at ASC`,
    [organizationId],
  );

  return result.rows;
}

async function getExpiringDocuments(organizationId: string | null): Promise<ExpiringDocumentRow[]> {
  const result = await pool.query<ExpiringDocumentRow>(
    `WITH organization_clock AS (
       SELECT
         o.id AS organization_id,
         o.name AS organization_name,
         COALESCE(NULLIF(os.time_zone, ''), 'Africa/Kigali') AS time_zone,
         (NOW() AT TIME ZONE COALESCE(NULLIF(os.time_zone, ''), 'Africa/Kigali'))::date AS local_today
       FROM public.organizations AS o
       LEFT JOIN public.organization_settings AS os
         ON os.organization_id = o.id
       WHERE o.status = 'ACTIVE'
         AND ($1::uuid IS NULL OR o.id = $1::uuid)
     ),
     passport_visa_expiries AS (
       SELECT
         e.organization_id,
         e.id AS employee_id,
         expiry.document_type,
         expiry.expiry_date::date AS expiry_date
       FROM public.employees AS e
       JOIN organization_clock AS oc
         ON oc.organization_id = e.organization_id
       LEFT JOIN public.employee_uk_sponsorship AS s
         ON s.organization_id = e.organization_id
        AND s.employee_id = e.id
       LEFT JOIN LATERAL (
         SELECT
           MAX(d.effective_to) FILTER (WHERE d.document_type = 'UK_PASSPORT') AS passport_expiry_date,
           MAX(d.effective_to) FILTER (WHERE d.document_type = 'UK_VISA') AS visa_expiry_date
         FROM public.employee_documents AS d
         WHERE d.organization_id = e.organization_id
           AND d.employee_id = e.id
           AND d.is_current IS TRUE
           AND d.document_type IN ('UK_PASSPORT', 'UK_VISA')
       ) AS current_documents ON TRUE
       CROSS JOIN LATERAL (
         VALUES
           ('UK_PASSPORT'::varchar, COALESCE(current_documents.passport_expiry_date, s.passport_expiry_date)),
           ('UK_VISA'::varchar, COALESCE(current_documents.visa_expiry_date, s.visa_expiry_date))
       ) AS expiry(document_type, expiry_date)
       WHERE LOWER(BTRIM(e.country)) IN ('united kingdom', 'uk', 'gb')
         AND expiry.expiry_date IS NOT NULL
     ),
     other_document_expiries AS (
       SELECT
         d.organization_id,
         d.employee_id,
         d.document_type,
         d.effective_to::date AS expiry_date
       FROM public.employee_documents AS d
       JOIN public.employees AS e
         ON e.id = d.employee_id
        AND e.organization_id = d.organization_id
       WHERE d.is_current IS TRUE
         AND d.effective_to IS NOT NULL
         AND d.document_type IN (
           'UK_NATIONALITY_EVIDENCE',
           'UK_CERTIFICATE_OF_SPONSORSHIP',
           'UK_RIGHT_TO_WORK',
           'UK_JOB_CONTRACT'
         )
         AND LOWER(BTRIM(e.country)) IN ('united kingdom', 'uk', 'gb')
     ),
     metadata_document_expiries AS (
       SELECT
         s.organization_id,
         s.employee_id,
         metadata.document_type,
         (metadata.document_metadata ->> 'expiryDate')::date AS expiry_date
       FROM public.employee_uk_sponsorship AS s
       JOIN public.employees AS e
         ON e.id = s.employee_id
        AND e.organization_id = s.organization_id
       CROSS JOIN LATERAL jsonb_each(s.document_metadata) AS metadata(document_type, document_metadata)
       WHERE metadata.document_type IN (
         'UK_NATIONALITY_EVIDENCE',
         'UK_PASSPORT',
         'UK_VISA',
         'UK_CERTIFICATE_OF_SPONSORSHIP',
         'UK_RIGHT_TO_WORK',
         'UK_JOB_CONTRACT'
       )
         AND COALESCE(metadata.document_metadata ->> 'expiryDate', '') ~ '^\\d{4}-\\d{2}-\\d{2}     ),
     all_document_expiries AS (
       SELECT * FROM passport_visa_expiries
       UNION
       SELECT * FROM other_document_expiries
       UNION
       SELECT * FROM metadata_document_expiries
     )
     SELECT
       e.organization_id::text AS organization_id,
       oc.organization_name,
       e.id::text AS employee_id,
       BTRIM(CONCAT_WS(' ', e.first_name, e.last_name)) AS employee_name,
       e.email AS employee_email,
       e.employment_status AS employee_employment_status,
       COALESCE(e.employee_code, '') AS employee_code,
       expiries.document_type,
       expiries.expiry_date::text AS expiry_date,
       oc.local_today::text AS local_today,
       (expiries.expiry_date - oc.local_today)::integer AS days_until_expiry
     FROM all_document_expiries AS expiries
     JOIN public.employees AS e
       ON e.id = expiries.employee_id
      AND e.organization_id = expiries.organization_id
     JOIN organization_clock AS oc
       ON oc.organization_id = e.organization_id
     WHERE expiries.expiry_date > oc.local_today
       AND expiries.expiry_date <= oc.local_today + 30
     ORDER BY e.organization_id, e.id, expiries.document_type`,
    [organizationId],
  );

  return result.rows;
}

export async function POST(request: Request) {
  try {
    const authorization = request.headers.get("authorization")?.trim() ?? "";
    let organizationId: string | null = null;

    if (authorization) {
      const configuredSecret = process.env.CRON_SECRET?.trim();
      if (!authorization.startsWith("Bearer ")) {
        return jsonResponse({ message: "Authentication required." }, 401);
      }
      if (!configuredSecret || Buffer.byteLength(configuredSecret, "utf8") < 32) {
        return jsonResponse({ message: "Scheduled reminder job is not configured." }, 503);
      }
      if (!isAuthorized(request)) {
        return jsonResponse({ message: "Authentication required." }, 401);
      }
    } else {
      const originError = validateSameOriginRequest(request);
      if (originError) return originError;

      const actor = await getTenantPermissionActor();
      if (!actor) {
        return jsonResponse({ message: "Authentication required." }, 401);
      }

      const canRunForOrganization =
        actor.kind === "ORGANIZATION_ADMIN" ||
        (actor.roleName === "HR_MANAGER" &&
          (hasTenantPermission(actor, "employee.view") ||
            hasTenantPermission(actor, "employee.update")));

      if (!canRunForOrganization) {
        return jsonResponse(
          { message: "You do not have permission to run UK sponsorship expiry reminders." },
          403,
        );
      }

      organizationId = actor.organizationId;
    }

    const expiringDocuments = await getExpiringDocuments(organizationId);
    const recipientCache = new Map<string, RecipientRow[]>();
    let sent = 0;
    let failed = 0;
    let skipped = 0;

    for (const document of expiringDocuments) {
      if (!DOCUMENT_LABELS[document.document_type]) {
        skipped += 1;
        continue;
      }

      let workspaceRecipients = recipientCache.get(document.organization_id);
      if (!workspaceRecipients) {
        workspaceRecipients = await getWorkspaceRecipients(document.organization_id);
        recipientCache.set(document.organization_id, workspaceRecipients);
      }

      // Send a separate, employee-facing notice to the person concerned.
      // Only currently active employees with a valid address are contacted.
      // If the same mailbox is already receiving the workspace reminder,
      // one message is sufficient and avoids duplicate delivery.
      const employeeEmail =
        document.employee_employment_status === "ACTIVE" &&
        typeof document.employee_email === "string"
          ? document.employee_email.trim().toLowerCase()
          : "";
      const recipients = [...workspaceRecipients];

      if (
        employeeEmail &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(employeeEmail) &&
        !recipients.some((recipient) => recipient.email === employeeEmail)
      ) {
        recipients.push({
          email: employeeEmail,
          recipient_type: "EMPLOYEE",
          portal_path: null,
        });
      }

      if (recipients.length === 0) {
        skipped += 1;
        continue;
      }

      for (const recipient of recipients) {
        await pool.query(
          `INSERT INTO public.employee_uk_sponsorship_expiry_email_reminders (
             organization_id,
             employee_id,
             document_type,
             expiry_date,
             reminder_days,
             reminder_date,
             days_until_expiry,
             recipient_email,
             delivery_status
           )
           VALUES ($1::uuid, $2::uuid, $3, $4::date, 30, $5::date, $6, $7, 'PENDING')
           ON CONFLICT (
             organization_id,
             employee_id,
             document_type,
             expiry_date,
             reminder_days,
             recipient_email
           ) DO NOTHING`,
          [
            document.organization_id,
            document.employee_id,
            document.document_type,
            document.expiry_date,
            document.local_today,
            document.days_until_expiry,
            recipient.email,
          ],
        );

        const reminderResult = await pool.query<ReminderRow>(
          `SELECT
             id::text AS id,
             delivery_status,
             reminder_date::text AS reminder_date
           FROM public.employee_uk_sponsorship_expiry_email_reminders
           WHERE organization_id = $1::uuid
             AND employee_id = $2::uuid
             AND document_type = $3
             AND expiry_date = $4::date
             AND reminder_days = 30
             AND recipient_email = $5
           LIMIT 1`,
          [
            document.organization_id,
            document.employee_id,
            document.document_type,
            document.expiry_date,
            recipient.email,
          ],
        );

        const reminder = reminderResult.rows[0];
        if (!reminder || reminder.delivery_status === "SENT") {
          skipped += 1;
          continue;
        }

        const claimResult = await pool.query<ReminderRow>(
          `UPDATE public.employee_uk_sponsorship_expiry_email_reminders
           SET delivery_status = 'PROCESSING',
               attempts = attempts + 1,
               last_attempt_at = NOW(),
               last_error = NULL,
               updated_at = NOW()
           WHERE id = $1::uuid
             AND (
               delivery_status IN ('PENDING', 'FAILED')
               OR (
                 delivery_status = 'PROCESSING'
                 AND last_attempt_at < NOW() - INTERVAL '15 minutes'
               )
             )
           RETURNING
             id::text AS id,
             delivery_status,
             reminder_date::text AS reminder_date`,
          [reminder.id],
        );

        const claimedReminder = claimResult.rows[0];
        if (!claimedReminder) {
          skipped += 1;
          continue;
        }

        const workspaceUrl = recipient.portal_path
          ? getWorkspaceUrl(recipient.portal_path)
          : null;
        const documentLabel = DOCUMENT_LABELS[document.document_type];

        try {
          if (recipient.recipient_type === "EMPLOYEE") {
            await sendUkSponsorshipEmployeeDocumentExpiryReminderEmail({
              to: recipient.email,
              organizationName: document.organization_name,
              employeeName: document.employee_name || "there",
              documentLabel,
              expiryDate: document.expiry_date,
              idempotencyKey: `uk-sponsorship-expiry/${claimedReminder.id}`,
            });
          } else {
            await sendUkSponsorshipDocumentExpiryReminderEmail({
              to: recipient.email,
              organizationName: document.organization_name,
              employeeName: document.employee_name || "Workforce member",
              employeeCode: document.employee_code || "Not recorded",
              documentLabel,
              expiryDate: document.expiry_date,
              workspaceUrl,
              idempotencyKey: `uk-sponsorship-expiry/${claimedReminder.id}`,
            });
          }

          await pool.query(
            `UPDATE public.employee_uk_sponsorship_expiry_email_reminders
             SET delivery_status = 'SENT',
                 sent_at = NOW(),
                 last_error = NULL,
                 updated_at = NOW()
             WHERE id = $1::uuid
               AND delivery_status = 'PROCESSING'`,
            [claimedReminder.id],
          );
          sent += 1;
        } catch (error) {
          const errorMessage =
            error instanceof Error
              ? error.message.slice(0, 500)
              : "Unknown email delivery error";

          await pool.query(
            `UPDATE public.employee_uk_sponsorship_expiry_email_reminders
             SET delivery_status = 'FAILED',
                 last_error = $2,
                 updated_at = NOW()
             WHERE id = $1::uuid
               AND delivery_status = 'PROCESSING'`,
            [claimedReminder.id, errorMessage],
          );

          failed += 1;
          console.error("UK sponsorship expiry reminder delivery failed:", {
            error: errorMessage,
          });
        }
      }
    }

    console.info("UK sponsorship expiry reminder run completed.", {
      documentsInWindow: expiringDocuments.length,
      sent,
      failed,
      skipped,
    });

    return jsonResponse({
      status: "ok",
      scope: organizationId ? "organization" : "all-organizations",
      documentsInWindow: expiringDocuments.length,
      sent,
      failed,
      skipped,
    });
  } catch (error) {
    console.error("UK sponsorship expiry reminder job failed:", error);
    return jsonResponse(
      { message: "Unable to process UK sponsorship expiry reminders." },
      500,
    );
  }
}

         AND LOWER(BTRIM(e.country)) IN ('united kingdom', 'uk', 'gb')
     ),
     all_document_expiries AS (
       SELECT * FROM passport_visa_expiries
       UNION
       SELECT * FROM other_document_expiries
       UNION
       SELECT * FROM metadata_document_expiries
     )
     SELECT
       e.organization_id::text AS organization_id,
       oc.organization_name,
       e.id::text AS employee_id,
       BTRIM(CONCAT_WS(' ', e.first_name, e.last_name)) AS employee_name,
       e.email AS employee_email,
       e.employment_status AS employee_employment_status,
       COALESCE(e.employee_code, '') AS employee_code,
       expiries.document_type,
       expiries.expiry_date::text AS expiry_date,
       oc.local_today::text AS local_today,
       (expiries.expiry_date - oc.local_today)::integer AS days_until_expiry
     FROM all_document_expiries AS expiries
     JOIN public.employees AS e
       ON e.id = expiries.employee_id
      AND e.organization_id = expiries.organization_id
     JOIN organization_clock AS oc
       ON oc.organization_id = e.organization_id
     WHERE expiries.expiry_date > oc.local_today
       AND expiries.expiry_date <= oc.local_today + 30
     ORDER BY e.organization_id, e.id, expiries.document_type`,
    [organizationId],
  );

  return result.rows;
}

export async function POST(request: Request) {
  try {
    const authorization = request.headers.get("authorization")?.trim() ?? "";
    let organizationId: string | null = null;

    if (authorization) {
      const configuredSecret = process.env.CRON_SECRET?.trim();
      if (!authorization.startsWith("Bearer ")) {
        return jsonResponse({ message: "Authentication required." }, 401);
      }
      if (!configuredSecret || Buffer.byteLength(configuredSecret, "utf8") < 32) {
        return jsonResponse({ message: "Scheduled reminder job is not configured." }, 503);
      }
      if (!isAuthorized(request)) {
        return jsonResponse({ message: "Authentication required." }, 401);
      }
    } else {
      const originError = validateSameOriginRequest(request);
      if (originError) return originError;

      const actor = await getTenantPermissionActor();
      if (!actor) {
        return jsonResponse({ message: "Authentication required." }, 401);
      }

      const canRunForOrganization =
        actor.kind === "ORGANIZATION_ADMIN" ||
        (actor.roleName === "HR_MANAGER" &&
          (hasTenantPermission(actor, "employee.view") ||
            hasTenantPermission(actor, "employee.update")));

      if (!canRunForOrganization) {
        return jsonResponse(
          { message: "You do not have permission to run UK sponsorship expiry reminders." },
          403,
        );
      }

      organizationId = actor.organizationId;
    }

    const expiringDocuments = await getExpiringDocuments(organizationId);
    const recipientCache = new Map<string, RecipientRow[]>();
    let sent = 0;
    let failed = 0;
    let skipped = 0;

    for (const document of expiringDocuments) {
      if (!DOCUMENT_LABELS[document.document_type]) {
        skipped += 1;
        continue;
      }

      let workspaceRecipients = recipientCache.get(document.organization_id);
      if (!workspaceRecipients) {
        workspaceRecipients = await getWorkspaceRecipients(document.organization_id);
        recipientCache.set(document.organization_id, workspaceRecipients);
      }

      // Send a separate, employee-facing notice to the person concerned.
      // Only currently active employees with a valid address are contacted.
      // If the same mailbox is already receiving the workspace reminder,
      // one message is sufficient and avoids duplicate delivery.
      const employeeEmail =
        document.employee_employment_status === "ACTIVE" &&
        typeof document.employee_email === "string"
          ? document.employee_email.trim().toLowerCase()
          : "";
      const recipients = [...workspaceRecipients];

      if (
        employeeEmail &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(employeeEmail) &&
        !recipients.some((recipient) => recipient.email === employeeEmail)
      ) {
        recipients.push({
          email: employeeEmail,
          recipient_type: "EMPLOYEE",
          portal_path: null,
        });
      }

      if (recipients.length === 0) {
        skipped += 1;
        continue;
      }

      for (const recipient of recipients) {
        await pool.query(
          `INSERT INTO public.employee_uk_sponsorship_expiry_email_reminders (
             organization_id,
             employee_id,
             document_type,
             expiry_date,
             reminder_days,
             reminder_date,
             days_until_expiry,
             recipient_email,
             delivery_status
           )
           VALUES ($1::uuid, $2::uuid, $3, $4::date, 30, $5::date, $6, $7, 'PENDING')
           ON CONFLICT (
             organization_id,
             employee_id,
             document_type,
             expiry_date,
             reminder_days,
             recipient_email
           ) DO NOTHING`,
          [
            document.organization_id,
            document.employee_id,
            document.document_type,
            document.expiry_date,
            document.local_today,
            document.days_until_expiry,
            recipient.email,
          ],
        );

        const reminderResult = await pool.query<ReminderRow>(
          `SELECT
             id::text AS id,
             delivery_status,
             reminder_date::text AS reminder_date
           FROM public.employee_uk_sponsorship_expiry_email_reminders
           WHERE organization_id = $1::uuid
             AND employee_id = $2::uuid
             AND document_type = $3
             AND expiry_date = $4::date
             AND reminder_days = 30
             AND recipient_email = $5
           LIMIT 1`,
          [
            document.organization_id,
            document.employee_id,
            document.document_type,
            document.expiry_date,
            recipient.email,
          ],
        );

        const reminder = reminderResult.rows[0];
        if (!reminder || reminder.delivery_status === "SENT") {
          skipped += 1;
          continue;
        }

        const claimResult = await pool.query<ReminderRow>(
          `UPDATE public.employee_uk_sponsorship_expiry_email_reminders
           SET delivery_status = 'PROCESSING',
               attempts = attempts + 1,
               last_attempt_at = NOW(),
               last_error = NULL,
               updated_at = NOW()
           WHERE id = $1::uuid
             AND (
               delivery_status IN ('PENDING', 'FAILED')
               OR (
                 delivery_status = 'PROCESSING'
                 AND last_attempt_at < NOW() - INTERVAL '15 minutes'
               )
             )
           RETURNING
             id::text AS id,
             delivery_status,
             reminder_date::text AS reminder_date`,
          [reminder.id],
        );

        const claimedReminder = claimResult.rows[0];
        if (!claimedReminder) {
          skipped += 1;
          continue;
        }

        const workspaceUrl = recipient.portal_path
          ? getWorkspaceUrl(recipient.portal_path)
          : null;
        const documentLabel = DOCUMENT_LABELS[document.document_type];

        try {
          if (recipient.recipient_type === "EMPLOYEE") {
            await sendUkSponsorshipEmployeeDocumentExpiryReminderEmail({
              to: recipient.email,
              organizationName: document.organization_name,
              employeeName: document.employee_name || "there",
              documentLabel,
              expiryDate: document.expiry_date,
              idempotencyKey: `uk-sponsorship-expiry/${claimedReminder.id}`,
            });
          } else {
            await sendUkSponsorshipDocumentExpiryReminderEmail({
              to: recipient.email,
              organizationName: document.organization_name,
              employeeName: document.employee_name || "Workforce member",
              employeeCode: document.employee_code || "Not recorded",
              documentLabel,
              expiryDate: document.expiry_date,
              workspaceUrl,
              idempotencyKey: `uk-sponsorship-expiry/${claimedReminder.id}`,
            });
          }

          await pool.query(
            `UPDATE public.employee_uk_sponsorship_expiry_email_reminders
             SET delivery_status = 'SENT',
                 sent_at = NOW(),
                 last_error = NULL,
                 updated_at = NOW()
             WHERE id = $1::uuid
               AND delivery_status = 'PROCESSING'`,
            [claimedReminder.id],
          );
          sent += 1;
        } catch (error) {
          const errorMessage =
            error instanceof Error
              ? error.message.slice(0, 500)
              : "Unknown email delivery error";

          await pool.query(
            `UPDATE public.employee_uk_sponsorship_expiry_email_reminders
             SET delivery_status = 'FAILED',
                 last_error = $2,
                 updated_at = NOW()
             WHERE id = $1::uuid
               AND delivery_status = 'PROCESSING'`,
            [claimedReminder.id, errorMessage],
          );

          failed += 1;
          console.error("UK sponsorship expiry reminder delivery failed:", {
            error: errorMessage,
          });
        }
      }
    }

    console.info("UK sponsorship expiry reminder run completed.", {
      documentsInWindow: expiringDocuments.length,
      sent,
      failed,
      skipped,
    });

    return jsonResponse({
      status: "ok",
      scope: organizationId ? "organization" : "all-organizations",
      documentsInWindow: expiringDocuments.length,
      sent,
      failed,
      skipped,
    });
  } catch (error) {
    console.error("UK sponsorship expiry reminder job failed:", error);
    return jsonResponse(
      { message: "Unable to process UK sponsorship expiry reminders." },
      500,
    );
  }
}

         AND NOT EXISTS (
           SELECT 1
           FROM public.employee_documents AS current_document
           WHERE current_document.organization_id = s.organization_id
             AND current_document.employee_id = s.employee_id
             AND current_document.document_type = metadata.document_type
             AND current_document.is_current IS TRUE
             AND current_document.effective_to IS NOT NULL
         )
         AND LOWER(BTRIM(e.country)) IN ('united kingdom', 'uk', 'gb')
     ),
     all_document_expiries AS (
       SELECT * FROM passport_visa_expiries
       UNION
       SELECT * FROM other_document_expiries
       UNION
       SELECT * FROM metadata_document_expiries
     )
     SELECT
       e.organization_id::text AS organization_id,
       oc.organization_name,
       e.id::text AS employee_id,
       BTRIM(CONCAT_WS(' ', e.first_name, e.last_name)) AS employee_name,
       e.email AS employee_email,
       e.employment_status AS employee_employment_status,
       COALESCE(e.employee_code, '') AS employee_code,
       expiries.document_type,
       expiries.expiry_date::text AS expiry_date,
       oc.local_today::text AS local_today,
       (expiries.expiry_date - oc.local_today)::integer AS days_until_expiry
     FROM all_document_expiries AS expiries
     JOIN public.employees AS e
       ON e.id = expiries.employee_id
      AND e.organization_id = expiries.organization_id
     JOIN organization_clock AS oc
       ON oc.organization_id = e.organization_id
     WHERE expiries.expiry_date > oc.local_today
       AND expiries.expiry_date <= oc.local_today + 30
     ORDER BY e.organization_id, e.id, expiries.document_type`,
    [organizationId],
  );

  return result.rows;
}

export async function POST(request: Request) {
  try {
    const authorization = request.headers.get("authorization")?.trim() ?? "";
    let organizationId: string | null = null;

    if (authorization) {
      const configuredSecret = process.env.CRON_SECRET?.trim();
      if (!authorization.startsWith("Bearer ")) {
        return jsonResponse({ message: "Authentication required." }, 401);
      }
      if (!configuredSecret || Buffer.byteLength(configuredSecret, "utf8") < 32) {
        return jsonResponse({ message: "Scheduled reminder job is not configured." }, 503);
      }
      if (!isAuthorized(request)) {
        return jsonResponse({ message: "Authentication required." }, 401);
      }
    } else {
      const originError = validateSameOriginRequest(request);
      if (originError) return originError;

      const actor = await getTenantPermissionActor();
      if (!actor) {
        return jsonResponse({ message: "Authentication required." }, 401);
      }

      const canRunForOrganization =
        actor.kind === "ORGANIZATION_ADMIN" ||
        (actor.roleName === "HR_MANAGER" &&
          (hasTenantPermission(actor, "employee.view") ||
            hasTenantPermission(actor, "employee.update")));

      if (!canRunForOrganization) {
        return jsonResponse(
          { message: "You do not have permission to run UK sponsorship expiry reminders." },
          403,
        );
      }

      organizationId = actor.organizationId;
    }

    const expiringDocuments = await getExpiringDocuments(organizationId);
    const recipientCache = new Map<string, RecipientRow[]>();
    let sent = 0;
    let failed = 0;
    let skipped = 0;

    for (const document of expiringDocuments) {
      if (!DOCUMENT_LABELS[document.document_type]) {
        skipped += 1;
        continue;
      }

      let workspaceRecipients = recipientCache.get(document.organization_id);
      if (!workspaceRecipients) {
        workspaceRecipients = await getWorkspaceRecipients(document.organization_id);
        recipientCache.set(document.organization_id, workspaceRecipients);
      }

      // Send a separate, employee-facing notice to the person concerned.
      // Only currently active employees with a valid address are contacted.
      // If the same mailbox is already receiving the workspace reminder,
      // one message is sufficient and avoids duplicate delivery.
      const employeeEmail =
        document.employee_employment_status === "ACTIVE" &&
        typeof document.employee_email === "string"
          ? document.employee_email.trim().toLowerCase()
          : "";
      const recipients = [...workspaceRecipients];

      if (
        employeeEmail &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(employeeEmail) &&
        !recipients.some((recipient) => recipient.email === employeeEmail)
      ) {
        recipients.push({
          email: employeeEmail,
          recipient_type: "EMPLOYEE",
          portal_path: null,
        });
      }

      if (recipients.length === 0) {
        skipped += 1;
        continue;
      }

      for (const recipient of recipients) {
        await pool.query(
          `INSERT INTO public.employee_uk_sponsorship_expiry_email_reminders (
             organization_id,
             employee_id,
             document_type,
             expiry_date,
             reminder_days,
             reminder_date,
             days_until_expiry,
             recipient_email,
             delivery_status
           )
           VALUES ($1::uuid, $2::uuid, $3, $4::date, 30, $5::date, $6, $7, 'PENDING')
           ON CONFLICT (
             organization_id,
             employee_id,
             document_type,
             expiry_date,
             reminder_days,
             recipient_email
           ) DO NOTHING`,
          [
            document.organization_id,
            document.employee_id,
            document.document_type,
            document.expiry_date,
            document.local_today,
            document.days_until_expiry,
            recipient.email,
          ],
        );

        const reminderResult = await pool.query<ReminderRow>(
          `SELECT
             id::text AS id,
             delivery_status,
             reminder_date::text AS reminder_date
           FROM public.employee_uk_sponsorship_expiry_email_reminders
           WHERE organization_id = $1::uuid
             AND employee_id = $2::uuid
             AND document_type = $3
             AND expiry_date = $4::date
             AND reminder_days = 30
             AND recipient_email = $5
           LIMIT 1`,
          [
            document.organization_id,
            document.employee_id,
            document.document_type,
            document.expiry_date,
            recipient.email,
          ],
        );

        const reminder = reminderResult.rows[0];
        if (!reminder || reminder.delivery_status === "SENT") {
          skipped += 1;
          continue;
        }

        const claimResult = await pool.query<ReminderRow>(
          `UPDATE public.employee_uk_sponsorship_expiry_email_reminders
           SET delivery_status = 'PROCESSING',
               attempts = attempts + 1,
               last_attempt_at = NOW(),
               last_error = NULL,
               updated_at = NOW()
           WHERE id = $1::uuid
             AND (
               delivery_status IN ('PENDING', 'FAILED')
               OR (
                 delivery_status = 'PROCESSING'
                 AND last_attempt_at < NOW() - INTERVAL '15 minutes'
               )
             )
           RETURNING
             id::text AS id,
             delivery_status,
             reminder_date::text AS reminder_date`,
          [reminder.id],
        );

        const claimedReminder = claimResult.rows[0];
        if (!claimedReminder) {
          skipped += 1;
          continue;
        }

        const workspaceUrl = recipient.portal_path
          ? getWorkspaceUrl(recipient.portal_path)
          : null;
        const documentLabel = DOCUMENT_LABELS[document.document_type];

        try {
          if (recipient.recipient_type === "EMPLOYEE") {
            await sendUkSponsorshipEmployeeDocumentExpiryReminderEmail({
              to: recipient.email,
              organizationName: document.organization_name,
              employeeName: document.employee_name || "there",
              documentLabel,
              expiryDate: document.expiry_date,
              idempotencyKey: `uk-sponsorship-expiry/${claimedReminder.id}`,
            });
          } else {
            await sendUkSponsorshipDocumentExpiryReminderEmail({
              to: recipient.email,
              organizationName: document.organization_name,
              employeeName: document.employee_name || "Workforce member",
              employeeCode: document.employee_code || "Not recorded",
              documentLabel,
              expiryDate: document.expiry_date,
              workspaceUrl,
              idempotencyKey: `uk-sponsorship-expiry/${claimedReminder.id}`,
            });
          }

          await pool.query(
            `UPDATE public.employee_uk_sponsorship_expiry_email_reminders
             SET delivery_status = 'SENT',
                 sent_at = NOW(),
                 last_error = NULL,
                 updated_at = NOW()
             WHERE id = $1::uuid
               AND delivery_status = 'PROCESSING'`,
            [claimedReminder.id],
          );
          sent += 1;
        } catch (error) {
          const errorMessage =
            error instanceof Error
              ? error.message.slice(0, 500)
              : "Unknown email delivery error";

          await pool.query(
            `UPDATE public.employee_uk_sponsorship_expiry_email_reminders
             SET delivery_status = 'FAILED',
                 last_error = $2,
                 updated_at = NOW()
             WHERE id = $1::uuid
               AND delivery_status = 'PROCESSING'`,
            [claimedReminder.id, errorMessage],
          );

          failed += 1;
          console.error("UK sponsorship expiry reminder delivery failed:", {
            error: errorMessage,
          });
        }
      }
    }

    console.info("UK sponsorship expiry reminder run completed.", {
      documentsInWindow: expiringDocuments.length,
      sent,
      failed,
      skipped,
    });

    return jsonResponse({
      status: "ok",
      scope: organizationId ? "organization" : "all-organizations",
      documentsInWindow: expiringDocuments.length,
      sent,
      failed,
      skipped,
    });
  } catch (error) {
    console.error("UK sponsorship expiry reminder job failed:", error);
    return jsonResponse(
      { message: "Unable to process UK sponsorship expiry reminders." },
      500,
    );
  }
}

         AND LOWER(BTRIM(e.country)) IN ('united kingdom', 'uk', 'gb')
     ),
     all_document_expiries AS (
       SELECT * FROM passport_visa_expiries
       UNION
       SELECT * FROM other_document_expiries
       UNION
       SELECT * FROM metadata_document_expiries
     )
     SELECT
       e.organization_id::text AS organization_id,
       oc.organization_name,
       e.id::text AS employee_id,
       BTRIM(CONCAT_WS(' ', e.first_name, e.last_name)) AS employee_name,
       e.email AS employee_email,
       e.employment_status AS employee_employment_status,
       COALESCE(e.employee_code, '') AS employee_code,
       expiries.document_type,
       expiries.expiry_date::text AS expiry_date,
       oc.local_today::text AS local_today,
       (expiries.expiry_date - oc.local_today)::integer AS days_until_expiry
     FROM all_document_expiries AS expiries
     JOIN public.employees AS e
       ON e.id = expiries.employee_id
      AND e.organization_id = expiries.organization_id
     JOIN organization_clock AS oc
       ON oc.organization_id = e.organization_id
     WHERE expiries.expiry_date > oc.local_today
       AND expiries.expiry_date <= oc.local_today + 30
     ORDER BY e.organization_id, e.id, expiries.document_type`,
    [organizationId],
  );

  return result.rows;
}

export async function POST(request: Request) {
  try {
    const authorization = request.headers.get("authorization")?.trim() ?? "";
    let organizationId: string | null = null;

    if (authorization) {
      const configuredSecret = process.env.CRON_SECRET?.trim();
      if (!authorization.startsWith("Bearer ")) {
        return jsonResponse({ message: "Authentication required." }, 401);
      }
      if (!configuredSecret || Buffer.byteLength(configuredSecret, "utf8") < 32) {
        return jsonResponse({ message: "Scheduled reminder job is not configured." }, 503);
      }
      if (!isAuthorized(request)) {
        return jsonResponse({ message: "Authentication required." }, 401);
      }
    } else {
      const originError = validateSameOriginRequest(request);
      if (originError) return originError;

      const actor = await getTenantPermissionActor();
      if (!actor) {
        return jsonResponse({ message: "Authentication required." }, 401);
      }

      const canRunForOrganization =
        actor.kind === "ORGANIZATION_ADMIN" ||
        (actor.roleName === "HR_MANAGER" &&
          (hasTenantPermission(actor, "employee.view") ||
            hasTenantPermission(actor, "employee.update")));

      if (!canRunForOrganization) {
        return jsonResponse(
          { message: "You do not have permission to run UK sponsorship expiry reminders." },
          403,
        );
      }

      organizationId = actor.organizationId;
    }

    const expiringDocuments = await getExpiringDocuments(organizationId);
    const recipientCache = new Map<string, RecipientRow[]>();
    let sent = 0;
    let failed = 0;
    let skipped = 0;

    for (const document of expiringDocuments) {
      if (!DOCUMENT_LABELS[document.document_type]) {
        skipped += 1;
        continue;
      }

      let workspaceRecipients = recipientCache.get(document.organization_id);
      if (!workspaceRecipients) {
        workspaceRecipients = await getWorkspaceRecipients(document.organization_id);
        recipientCache.set(document.organization_id, workspaceRecipients);
      }

      // Send a separate, employee-facing notice to the person concerned.
      // Only currently active employees with a valid address are contacted.
      // If the same mailbox is already receiving the workspace reminder,
      // one message is sufficient and avoids duplicate delivery.
      const employeeEmail =
        document.employee_employment_status === "ACTIVE" &&
        typeof document.employee_email === "string"
          ? document.employee_email.trim().toLowerCase()
          : "";
      const recipients = [...workspaceRecipients];

      if (
        employeeEmail &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(employeeEmail) &&
        !recipients.some((recipient) => recipient.email === employeeEmail)
      ) {
        recipients.push({
          email: employeeEmail,
          recipient_type: "EMPLOYEE",
          portal_path: null,
        });
      }

      if (recipients.length === 0) {
        skipped += 1;
        continue;
      }

      for (const recipient of recipients) {
        await pool.query(
          `INSERT INTO public.employee_uk_sponsorship_expiry_email_reminders (
             organization_id,
             employee_id,
             document_type,
             expiry_date,
             reminder_days,
             reminder_date,
             days_until_expiry,
             recipient_email,
             delivery_status
           )
           VALUES ($1::uuid, $2::uuid, $3, $4::date, 30, $5::date, $6, $7, 'PENDING')
           ON CONFLICT (
             organization_id,
             employee_id,
             document_type,
             expiry_date,
             reminder_days,
             recipient_email
           ) DO NOTHING`,
          [
            document.organization_id,
            document.employee_id,
            document.document_type,
            document.expiry_date,
            document.local_today,
            document.days_until_expiry,
            recipient.email,
          ],
        );

        const reminderResult = await pool.query<ReminderRow>(
          `SELECT
             id::text AS id,
             delivery_status,
             reminder_date::text AS reminder_date
           FROM public.employee_uk_sponsorship_expiry_email_reminders
           WHERE organization_id = $1::uuid
             AND employee_id = $2::uuid
             AND document_type = $3
             AND expiry_date = $4::date
             AND reminder_days = 30
             AND recipient_email = $5
           LIMIT 1`,
          [
            document.organization_id,
            document.employee_id,
            document.document_type,
            document.expiry_date,
            recipient.email,
          ],
        );

        const reminder = reminderResult.rows[0];
        if (!reminder || reminder.delivery_status === "SENT") {
          skipped += 1;
          continue;
        }

        const claimResult = await pool.query<ReminderRow>(
          `UPDATE public.employee_uk_sponsorship_expiry_email_reminders
           SET delivery_status = 'PROCESSING',
               attempts = attempts + 1,
               last_attempt_at = NOW(),
               last_error = NULL,
               updated_at = NOW()
           WHERE id = $1::uuid
             AND (
               delivery_status IN ('PENDING', 'FAILED')
               OR (
                 delivery_status = 'PROCESSING'
                 AND last_attempt_at < NOW() - INTERVAL '15 minutes'
               )
             )
           RETURNING
             id::text AS id,
             delivery_status,
             reminder_date::text AS reminder_date`,
          [reminder.id],
        );

        const claimedReminder = claimResult.rows[0];
        if (!claimedReminder) {
          skipped += 1;
          continue;
        }

        const workspaceUrl = recipient.portal_path
          ? getWorkspaceUrl(recipient.portal_path)
          : null;
        const documentLabel = DOCUMENT_LABELS[document.document_type];

        try {
          if (recipient.recipient_type === "EMPLOYEE") {
            await sendUkSponsorshipEmployeeDocumentExpiryReminderEmail({
              to: recipient.email,
              organizationName: document.organization_name,
              employeeName: document.employee_name || "there",
              documentLabel,
              expiryDate: document.expiry_date,
              idempotencyKey: `uk-sponsorship-expiry/${claimedReminder.id}`,
            });
          } else {
            await sendUkSponsorshipDocumentExpiryReminderEmail({
              to: recipient.email,
              organizationName: document.organization_name,
              employeeName: document.employee_name || "Workforce member",
              employeeCode: document.employee_code || "Not recorded",
              documentLabel,
              expiryDate: document.expiry_date,
              workspaceUrl,
              idempotencyKey: `uk-sponsorship-expiry/${claimedReminder.id}`,
            });
          }

          await pool.query(
            `UPDATE public.employee_uk_sponsorship_expiry_email_reminders
             SET delivery_status = 'SENT',
                 sent_at = NOW(),
                 last_error = NULL,
                 updated_at = NOW()
             WHERE id = $1::uuid
               AND delivery_status = 'PROCESSING'`,
            [claimedReminder.id],
          );
          sent += 1;
        } catch (error) {
          const errorMessage =
            error instanceof Error
              ? error.message.slice(0, 500)
              : "Unknown email delivery error";

          await pool.query(
            `UPDATE public.employee_uk_sponsorship_expiry_email_reminders
             SET delivery_status = 'FAILED',
                 last_error = $2,
                 updated_at = NOW()
             WHERE id = $1::uuid
               AND delivery_status = 'PROCESSING'`,
            [claimedReminder.id, errorMessage],
          );

          failed += 1;
          console.error("UK sponsorship expiry reminder delivery failed:", {
            error: errorMessage,
          });
        }
      }
    }

    console.info("UK sponsorship expiry reminder run completed.", {
      documentsInWindow: expiringDocuments.length,
      sent,
      failed,
      skipped,
    });

    return jsonResponse({
      status: "ok",
      scope: organizationId ? "organization" : "all-organizations",
      documentsInWindow: expiringDocuments.length,
      sent,
      failed,
      skipped,
    });
  } catch (error) {
    console.error("UK sponsorship expiry reminder job failed:", error);
    return jsonResponse(
      { message: "Unable to process UK sponsorship expiry reminders." },
      500,
    );
  }
}
