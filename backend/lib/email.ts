import { createHash } from "node:crypto";
import type { PoolClient } from "pg";

import { pool } from "./db";

type OrganizationAdminInvitationEmail = {
  to: string;
  organizationName: string;
  invitationUrl: string;
  expiresAt: string | Date;
  idempotencyKey: string;
};

type EmployeeInvitationEmail = {
  to: string;
  organizationName: string;
  employeeName: string;
  workforceRole: string;
  invitationUrl: string;
  expiresAt: string | Date;
  idempotencyKey: string;
};

type PasswordResetEmail = {
  to: string;
  resetUrl: string;
  expiresAt: string | Date;
  idempotencyKey: string;
};

type PasswordChangedNotificationEmail = {
  to: string;
  changedAt: string | Date;
  idempotencyKey: string;
};

type EmailRequest = {
  category: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  idempotencyKey: string;
};

type EmailDeliveryRow = {
  id: string;
  payload_hash: string;
  status: string;
  attempt_count: number;
  last_attempt_at: Date | string | null;
};

const MAX_SEND_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [500, 1500];

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };

    return entities[character];
  });
}

function getResendConfiguration() {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const fromEmail = process.env.MAIL_FROM_EMAIL?.trim();
  const fromName = process.env.MAIL_FROM_NAME?.trim() || "HRMS Platform";

  if (!apiKey) {
    throw new Error("RESEND_API_KEY is not configured.");
  }

  if (!fromEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromEmail)) {
    throw new Error(
      "MAIL_FROM_EMAIL must be a valid address on a verified Resend sending domain.",
    );
  }

  return { apiKey, fromEmail, fromName };
}

function getProviderIdempotencyKey(idempotencyKey: string): string {
  if (!idempotencyKey.trim() || idempotencyKey.length > 256) {
    throw new Error("Email idempotency key must contain 1–256 characters.");
  }

  // Do not expose internal identifiers or reset-token hashes to the provider.
  return `hrms-${createHash("sha256").update(idempotencyKey).digest("hex")}`;
}

function isAlreadyAcceptedStatus(status: string): boolean {
  return ["SENT", "DELIVERED", "DELIVERY_DELAYED"].includes(status);
}

async function updateDeliveryFailure(
  client: PoolClient,
  deliveryId: string,
  errorMessage: string,
): Promise<void> {
  await client.query(
    `UPDATE public.email_deliveries
     SET status = 'FAILED',
         last_error = $2,
         updated_at = NOW()
     WHERE id = $1`,
    [deliveryId, errorMessage.slice(0, 500)],
  );
}

async function reconcileEarlyWebhookEvents(
  client: PoolClient,
  deliveryId: string,
  providerMessageId: string,
): Promise<void> {
  // A webhook can arrive before the send request has persisted its provider
  // message ID. The event is durably recorded first; reconcile it immediately
  // after the message ID becomes available.
  await client.query(
    `UPDATE public.email_deliveries AS delivery
     SET status = CASE event.event_type
           WHEN 'email.complained' THEN 'COMPLAINED'
           WHEN 'email.bounced' THEN
             CASE WHEN delivery.status = 'COMPLAINED'
               THEN delivery.status ELSE 'BOUNCED' END
           WHEN 'email.delivered' THEN
             CASE WHEN delivery.status IN ('BOUNCED', 'COMPLAINED', 'SUPPRESSED')
               THEN delivery.status ELSE 'DELIVERED' END
           WHEN 'email.delivery_delayed' THEN
             CASE WHEN delivery.status IN ('PENDING', 'SENDING', 'SENT', 'DELIVERY_DELAYED')
               THEN 'DELIVERY_DELAYED' ELSE delivery.status END
           WHEN 'email.failed' THEN
             CASE WHEN delivery.status IN ('DELIVERED', 'BOUNCED', 'COMPLAINED', 'SUPPRESSED')
               THEN delivery.status ELSE 'FAILED' END
           WHEN 'email.suppressed' THEN
             CASE WHEN delivery.status IN ('DELIVERED', 'BOUNCED', 'COMPLAINED')
               THEN delivery.status ELSE 'SUPPRESSED' END
           WHEN 'email.sent' THEN
             CASE WHEN delivery.status IN ('PENDING', 'SENDING')
               THEN 'SENT' ELSE delivery.status END
           ELSE delivery.status
         END,
         sent_at = CASE
           WHEN event.event_type = 'email.sent' THEN COALESCE(delivery.sent_at, event.occurred_at)
           ELSE delivery.sent_at
         END,
         delivered_at = CASE
           WHEN event.event_type = 'email.delivered' THEN COALESCE(delivery.delivered_at, event.occurred_at)
           ELSE delivery.delivered_at
         END,
         bounced_at = CASE
           WHEN event.event_type = 'email.bounced' THEN COALESCE(delivery.bounced_at, event.occurred_at)
           ELSE delivery.bounced_at
         END,
         complained_at = CASE
           WHEN event.event_type = 'email.complained' THEN COALESCE(delivery.complained_at, event.occurred_at)
           ELSE delivery.complained_at
         END,
         last_event_at = event.occurred_at,
         last_error = CASE
           WHEN event.event_type IN ('email.sent', 'email.delivered') THEN NULL
           WHEN event.event_type IN (
             'email.bounced',
             'email.failed',
             'email.delivery_delayed',
             'email.suppressed'
           ) THEN COALESCE(LEFT(event.detail, 500), delivery.last_error)
           ELSE delivery.last_error
         END,
         updated_at = NOW()
     FROM (
       SELECT event_type, detail, occurred_at
       FROM public.email_webhook_events
       WHERE provider_message_id = $2
         AND event_type LIKE 'email.%'
       ORDER BY occurred_at DESC, received_at DESC
       LIMIT 1
     ) AS event
     WHERE delivery.id = $1
       AND (delivery.last_event_at IS NULL OR delivery.last_event_at <= event.occurred_at)`,
    [deliveryId, providerMessageId],
  );
}

async function sendConfiguredEmail(email: EmailRequest): Promise<void> {
  const { apiKey, fromEmail, fromName } = getResendConfiguration();
  const providerIdempotencyKey = getProviderIdempotencyKey(
    email.idempotencyKey,
  );

  const categoryTag = email.category
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "-")
    .slice(0, 256);

  const payload = {
    from: `${fromName} <${fromEmail}>`,
    to: [email.to],
    subject: email.subject,
    text: email.text,
    html: email.html,
    tags: [{ name: "category", value: categoryTag }],
  };

  // The body is intentionally not persisted: it can contain invitation or
  // password-reset links. Only a hash and delivery metadata are retained.
  const payloadHash = createHash("sha256")
    .update(JSON.stringify(payload))
    .digest("hex");

  const client = await pool.connect();
  let advisoryLockAcquired = false;
  let deliveryId: string | null = null;
  let releaseError: Error | undefined;
  let deliveryAttemptStarted = false;

  try {
    // Serializes concurrent requests for the same logical email across
    // multiple backend instances, not just within one Node.js process.
    await client.query(
      "SELECT pg_advisory_lock(hashtextextended($1::text, 0))",
      [email.idempotencyKey],
    );
    advisoryLockAcquired = true;

    await client.query(
      `INSERT INTO public.email_deliveries (
         idempotency_key,
         payload_hash,
         provider,
         category,
         recipient_email,
         subject,
         status
       )
       VALUES ($1, $2, 'resend', $3, $4, $5, 'PENDING')
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [
        email.idempotencyKey,
        payloadHash,
        email.category,
        email.to,
        email.subject,
      ],
    );

    const existingResult = await client.query<EmailDeliveryRow>(
      `SELECT id, payload_hash, status, attempt_count, last_attempt_at
       FROM public.email_deliveries
       WHERE idempotency_key = $1
       FOR UPDATE`,
      [email.idempotencyKey],
    );

    const existing = existingResult.rows[0];

    if (!existing) {
      throw new Error("Could not create or load the email delivery record.");
    }

    deliveryId = existing.id;

    if (existing.payload_hash !== payloadHash) {
      throw new Error(
        "An email idempotency key was reused with different message content.",
      );
    }

    if (isAlreadyAcceptedStatus(existing.status)) {
      return;
    }

    if (["FAILED", "BOUNCED", "COMPLAINED", "SUPPRESSED"].includes(existing.status)) {
      throw new Error(
        `This email event is terminal (${existing.status.toLowerCase()}). Correct the recipient or create a new business event before sending again.`,
      );
    }

    if (
      existing.status === "SENDING" &&
      existing.last_attempt_at &&
      Date.now() -
        (existing.last_attempt_at instanceof Date
          ? existing.last_attempt_at.getTime()
          : new Date(existing.last_attempt_at).getTime()) >
        23 * 60 * 60 * 1000
    ) {
      await updateDeliveryFailure(
        client,
        existing.id,
        "Previous send attempt is older than the provider idempotency safety window.",
      );
      throw new Error("The previous email attempt is too old to retry safely.");
    }

    const remainingAttempts = MAX_SEND_ATTEMPTS - existing.attempt_count;

    if (remainingAttempts <= 0) {
      await updateDeliveryFailure(
        client,
        existing.id,
        "Maximum Resend attempts were already consumed.",
      );
      throw new Error("The maximum number of Resend attempts has been reached.");
    }

    let lastError = "Unknown Resend delivery error";

    for (let attempt = 1; attempt <= remainingAttempts; attempt += 1) {
      await client.query(
        `UPDATE public.email_deliveries
         SET status = 'SENDING',
             attempt_count = attempt_count + 1,
             last_attempt_at = NOW(),
             updated_at = NOW()
         WHERE id = $1`,
        [deliveryId],
      );
      deliveryAttemptStarted = true;

      let shouldRetry = false;

      try {
        const response = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            "Idempotency-Key": providerIdempotencyKey,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(15000),
        });

        if (!response.ok) {
          const responseBody = await response.json().catch(() => null) as
            | { message?: unknown; name?: unknown }
            | null;

          const providerMessage =
            typeof responseBody?.message === "string"
              ? responseBody.message.slice(0, 300)
              : `HTTP ${response.status}`;

          lastError = `Resend rejected the request: ${providerMessage}`;

          const providerCode =
            typeof responseBody?.name === "string"
              ? responseBody.name
              : "";

          shouldRetry =
            response.status === 429 ||
            response.status >= 500 ||
            (response.status === 409 &&
              providerCode === "concurrent_idempotent_requests");
        } else {
          const result: unknown = await response.json();

          if (
            typeof result === "object" &&
            result !== null &&
            "id" in result &&
            typeof (result as { id?: unknown }).id === "string"
          ) {
            const providerMessageId = (result as { id: string }).id;

            await client.query(
              `UPDATE public.email_deliveries
               SET status = 'SENT',
                   provider_message_id = $2,
                   sent_at = COALESCE(sent_at, NOW()),
                   last_error = NULL,
                   updated_at = NOW()
               WHERE id = $1`,
              [deliveryId, providerMessageId],
            );

            await reconcileEarlyWebhookEvents(
              client,
              deliveryId,
              providerMessageId,
            );

            return;
          }

          lastError = "Resend returned a successful response without a message ID.";
          shouldRetry = true;
        }
      } catch (error) {
        lastError =
          error instanceof Error
            ? `Resend request failed: ${error.name}`
            : "Resend request failed for an unknown reason.";
        shouldRetry = true;
      }

      if (!shouldRetry || attempt === MAX_SEND_ATTEMPTS) {
        break;
      }

      await new Promise((resolve) =>
        setTimeout(resolve, RETRY_DELAYS_MS[attempt - 1] ?? 1500),
      );
    }

    await updateDeliveryFailure(client, deliveryId, lastError);
    throw new Error(
      `Resend could not accept the email after ${MAX_SEND_ATTEMPTS} attempts.`,
    );
  } catch (error) {
    if (deliveryId && deliveryAttemptStarted) {
      await updateDeliveryFailure(
        client,
        deliveryId,
        error instanceof Error ? error.message : "Unknown email delivery failure.",
      ).catch((updateError) => {
        console.error("Could not update the email delivery failure record:", updateError);
      });
    }
    throw error;
  } finally {
    if (advisoryLockAcquired) {
      await client
        .query(
          "SELECT pg_advisory_unlock(hashtextextended($1::text, 0))",
          [email.idempotencyKey],
        )
        .catch((error) => {
          console.error("Could not release the email delivery advisory lock:", error);
          releaseError =
            error instanceof Error
              ? error
              : new Error("Email delivery advisory lock release failed.");
        });
    }
    // A connection that may still hold a session advisory lock must not
    // return to the shared pool.
    client.release(releaseError);
  }
}

export async function sendOrganizationAdminInvitationEmail({
  to,
  organizationName,
  invitationUrl,
  expiresAt,
  idempotencyKey,
}: OrganizationAdminInvitationEmail): Promise<void> {
  const safeOrganizationName = escapeHtml(organizationName);
  const safeInvitationUrl = escapeHtml(invitationUrl);
  const expiryText = new Date(expiresAt).toUTCString();

  await sendConfiguredEmail({
    category: "Organization Admin Invitation",
    idempotencyKey,
    to,
    subject: `Invitation to ${organizationName} - HRMS Platform`,
    text: [
      `You have been invited to administer ${organizationName}.`,
      "",
      `Accept your invitation: ${invitationUrl}`,
      "",
      `This invitation expires at: ${expiryText}`,
      "",
      "If you were not expecting this invitation, you can ignore this email.",
    ].join("\n"),
    html: `
      <div style="margin:0;padding:28px 12px;background:#080d15;font-family:Arial,Helvetica,sans-serif;color:#e8eef7;line-height:1.6">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:620px;margin:0 auto;border-collapse:separate;border-spacing:0">
          <tr><td style="padding:0 4px 16px">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
              <td style="width:38px;height:38px;border-radius:12px;background:#75c7ff;color:#07111d;text-align:center;vertical-align:middle;font-size:19px;font-weight:900">H</td>
              <td style="padding-left:11px"><div style="font-size:15px;font-weight:800;letter-spacing:.02em;color:#f8fbff">HRMS <span style="color:#75c7ff">Platform</span></div><div style="font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:#8394aa">People operations, thoughtfully connected</div></td>
            </tr></table>
          </td></tr>
          <tr><td style="padding:30px 28px;background:#111a28;border:1px solid #29384b;border-radius:18px">
            <div style="display:inline-block;padding:5px 9px;border:1px solid #3e83a6;border-radius:999px;color:#9bdcff;font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase">Organization administrator</div>
            <h1 style="margin:18px 0 10px;font-size:26px;line-height:1.2;letter-spacing:-.03em;color:#f8fbff">You’re invited to your workspace.</h1>
            <p style="margin:0 0 14px;font-size:15px;color:#c1ccda">You have been invited to administer <strong style="color:#fff">${safeOrganizationName}</strong> on HRMS Platform.</p>
            <p style="margin:0 0 24px;font-size:14px;color:#9aa9bb">Accept your invitation to set up your account and access your organization workspace.</p>
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px"><tr><td align="center" bgcolor="#75c7ff" style="border-radius:10px"><a href="${safeInvitationUrl}" style="display:inline-block;padding:13px 22px;border:1px solid #75c7ff;border-radius:10px;color:#07111d;text-decoration:none;font-size:14px;font-weight:800">Accept invitation&nbsp; →</a></td></tr></table>
            <div style="padding:13px 15px;border:1px solid #29384b;border-radius:12px;background:#0b121d"><div style="font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#73869d">Invitation expires</div><div style="margin-top:4px;font-size:13px;color:#d4deeb">${escapeHtml(expiryText)}</div></div>
            <p style="margin:20px 0 0;font-size:12px;color:#7f90a6">If you were not expecting this invitation, you can safely ignore this email. For security, do not forward your invitation link.</p>
          </td></tr>
          <tr><td style="padding:16px 8px 0;text-align:center;font-size:11px;line-height:1.7;color:#64758c">Sent by HRMS Platform · This is an automated invitation email.</td></tr>
        </table>
      </div>
    `,
  });
}

export async function sendEmployeeInvitationEmail({
  to,
  organizationName,
  employeeName,
  workforceRole,
  invitationUrl,
  expiresAt,
  idempotencyKey,
}: EmployeeInvitationEmail): Promise<void> {
  const greetingName = employeeName.trim() || "there";
  const displayRoleName = workforceRole.replace(/_/g, " ");

  const safeEmployeeName = escapeHtml(greetingName);
  const safeOrganizationName = escapeHtml(organizationName);
  const safeWorkforceRole = escapeHtml(displayRoleName);
  const safeInvitationUrl = escapeHtml(invitationUrl);
  const expiryText = new Date(expiresAt).toUTCString();

  await sendConfiguredEmail({
    category: "Employee Invitation",
    idempotencyKey,
    to,
    subject: `Invitation to join ${organizationName} - HRMS Platform`,
    text: [
      `Hello ${greetingName},`,
      "",
      `You have been invited to join ${organizationName} on HRMS Platform as ${displayRoleName}.`,
      "",
      `Accept your invitation: ${invitationUrl}`,
      "",
      `This invitation expires at: ${expiryText}`,
      "",
      "If you were not expecting this invitation, you can ignore this email.",
    ].join("\n"),
    html: `
      <div style="margin:0;padding:28px 12px;background:#080d15;font-family:Arial,Helvetica,sans-serif;color:#e8eef7;line-height:1.6">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:620px;margin:0 auto;border-collapse:separate;border-spacing:0">
          <tr><td style="padding:0 4px 16px">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
              <td style="width:38px;height:38px;border-radius:12px;background:#75c7ff;color:#07111d;text-align:center;vertical-align:middle;font-size:19px;font-weight:900">H</td>
              <td style="padding-left:11px"><div style="font-size:15px;font-weight:800;letter-spacing:.02em;color:#f8fbff">HRMS <span style="color:#75c7ff">Platform</span></div><div style="font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:#8394aa">Your work, clearly connected</div></td>
            </tr></table>
          </td></tr>
          <tr><td style="padding:30px 28px;background:#111a28;border:1px solid #29384b;border-radius:18px">
            <div style="display:inline-block;padding:5px 9px;border:1px solid #3e83a6;border-radius:999px;color:#9bdcff;font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase">Workforce invitation</div>
            <h1 style="margin:18px 0 10px;font-size:26px;line-height:1.2;letter-spacing:-.03em;color:#f8fbff">Welcome to ${safeOrganizationName}.</h1>
            <p style="margin:0 0 14px;font-size:15px;color:#c1ccda">Hello <strong style="color:#fff">${safeEmployeeName}</strong>, you have been invited to join your organization’s HRMS workspace.</p>
            <div style="margin:18px 0 22px;padding:13px 15px;border:1px solid #29384b;border-radius:12px;background:#0b121d"><div style="font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#73869d">Your assigned role</div><div style="margin-top:4px;font-size:14px;font-weight:700;color:#eaf5ff">${safeWorkforceRole}</div></div>
            <p style="margin:0 0 24px;font-size:14px;color:#9aa9bb">Set up your account to securely accept the invitation and continue to your employee workspace.</p>
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px"><tr><td align="center" bgcolor="#75c7ff" style="border-radius:10px"><a href="${safeInvitationUrl}" style="display:inline-block;padding:13px 22px;border:1px solid #75c7ff;border-radius:10px;color:#07111d;text-decoration:none;font-size:14px;font-weight:800">Accept invitation&nbsp; →</a></td></tr></table>
            <div style="padding:13px 15px;border:1px solid #29384b;border-radius:12px;background:#0b121d"><div style="font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#73869d">Invitation expires</div><div style="margin-top:4px;font-size:13px;color:#d4deeb">${escapeHtml(expiryText)}</div></div>
            <p style="margin:20px 0 0;font-size:12px;color:#7f90a6">If you were not expecting this invitation, you can safely ignore this email. For security, do not forward your invitation link.</p>
          </td></tr>
          <tr><td style="padding:16px 8px 0;text-align:center;font-size:11px;line-height:1.7;color:#64758c">Sent by HRMS Platform · This is an automated invitation email.</td></tr>
        </table>
      </div>
    `,
  });
}

export async function sendPasswordResetEmail({
  to,
  resetUrl,
  expiresAt,
  idempotencyKey,
}: PasswordResetEmail): Promise<void> {
  const safeResetUrl = escapeHtml(resetUrl);
  const expiryText = new Date(expiresAt).toUTCString();

  await sendConfiguredEmail({
    category: "Password Reset",
    idempotencyKey,
    to,
    subject: "Reset your password - HRMS Platform",
    text: [
      "We received a request to reset the password for your HRMS Platform account.",
      "",
      `Reset your password using this link: ${resetUrl}`,
      "",
      `This link expires at: ${expiryText}`,
      "",
      "If you did not request this password reset, ignore this email. Your password will not change unless the reset link is used.",
    ].join("\n"),
    html: `
      <div style="margin:0;padding:28px 12px;background:#080d15;font-family:Arial,Helvetica,sans-serif;color:#e8eef7;line-height:1.6">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:620px;margin:0 auto;border-collapse:separate;border-spacing:0">
          <tr><td style="padding:0 4px 16px">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
              <td style="width:38px;height:38px;border-radius:12px;background:#75c7ff;color:#07111d;text-align:center;vertical-align:middle;font-size:19px;font-weight:900">H</td>
              <td style="padding-left:11px"><div style="font-size:15px;font-weight:800;letter-spacing:.02em;color:#f8fbff">HRMS <span style="color:#75c7ff">Platform</span></div><div style="font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:#8394aa">People operations, thoughtfully connected</div></td>
            </tr></table>
          </td></tr>
          <tr><td style="padding:30px 28px;background:#111a28;border:1px solid #29384b;border-radius:18px">
            <div style="display:inline-block;padding:5px 9px;border:1px solid #3e83a6;border-radius:999px;color:#9bdcff;font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase">Account security</div>
            <h1 style="margin:18px 0 10px;font-size:26px;line-height:1.2;letter-spacing:-.03em;color:#f8fbff">Reset your password.</h1>
            <p style="margin:0 0 14px;font-size:15px;color:#c1ccda">We received a request to reset the password for your HRMS Platform account.</p>
            <p style="margin:0 0 24px;font-size:14px;color:#9aa9bb">Use the secure button below to choose a new password. If you did not request this, you can safely ignore this email.</p>
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px"><tr><td align="center" bgcolor="#75c7ff" style="border-radius:10px"><a href="${safeResetUrl}" style="display:inline-block;padding:13px 22px;border:1px solid #75c7ff;border-radius:10px;color:#07111d;text-decoration:none;font-size:14px;font-weight:800">Reset password&nbsp; →</a></td></tr></table>
            <div style="padding:13px 15px;border:1px solid #29384b;border-radius:12px;background:#0b121d"><div style="font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#73869d">Reset link expires</div><div style="margin-top:4px;font-size:13px;color:#d4deeb">${escapeHtml(expiryText)}</div></div>
            <p style="margin:20px 0 0;font-size:12px;color:#7f90a6">For your security, never forward this link. Your password will not change unless the link is used.</p>
          </td></tr>
          <tr><td style="padding:16px 8px 0;text-align:center;font-size:11px;line-height:1.7;color:#64758c">Sent by HRMS Platform · This is an automated account security email.</td></tr>
        </table>
      </div>
    `,
  });
}

export async function sendPasswordChangedNotificationEmail({
  to,
  changedAt,
  idempotencyKey,
}: PasswordChangedNotificationEmail): Promise<void> {
  const changedAtText = new Date(changedAt).toUTCString();

  await sendConfiguredEmail({
    category: "Password Changed Security Notification",
    idempotencyKey,
    to,
    subject: "Your HRMS Platform password was changed",
    text: [
      "The password for your HRMS Platform account was changed successfully.",
      "",
      `Date and time: ${changedAtText}`,
      "",
      "If you made this change, no further action is required.",
      "",
      "If you did not change your password, contact your platform or organization administrator immediately.",
      "",
      "For your security, this notification does not contain your password.",
    ].join("\n"),
    html: `
      <div style="margin:0;padding:28px 12px;background:#080d15;font-family:Arial,Helvetica,sans-serif;color:#e8eef7;line-height:1.6">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:620px;margin:0 auto;border-collapse:separate;border-spacing:0">
          <tr><td style="padding:0 4px 16px">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
              <td style="width:38px;height:38px;border-radius:12px;background:#75c7ff;color:#07111d;text-align:center;vertical-align:middle;font-size:19px;font-weight:900">H</td>
              <td style="padding-left:11px"><div style="font-size:15px;font-weight:800;letter-spacing:.02em;color:#f8fbff">HRMS <span style="color:#75c7ff">Platform</span></div><div style="font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:#8394aa">People operations, thoughtfully connected</div></td>
            </tr></table>
          </td></tr>
          <tr><td style="padding:30px 28px;background:#111a28;border:1px solid #29384b;border-radius:18px">
            <div style="display:inline-block;padding:5px 9px;border:1px solid #3e83a6;border-radius:999px;color:#9bdcff;font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase">Security notification</div>
            <h1 style="margin:18px 0 10px;font-size:26px;line-height:1.2;letter-spacing:-.03em;color:#f8fbff">Your password was changed.</h1>
            <p style="margin:0 0 18px;font-size:15px;color:#c1ccda">The password for your HRMS Platform account was changed successfully.</p>
            <div style="padding:13px 15px;border:1px solid #29384b;border-radius:12px;background:#0b121d"><div style="font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#73869d">Change recorded</div><div style="margin-top:4px;font-size:13px;color:#d4deeb">${escapeHtml(changedAtText)}</div></div>
            <p style="margin:20px 0 16px;font-size:14px;color:#9aa9bb">If you made this change, no further action is required.</p>
            <div style="padding:15px;border:1px solid #7d493d;border-radius:12px;background:#211719"><div style="font-size:12px;font-weight:800;color:#ffb8a8">Didn’t change your password?</div><p style="margin:6px 0 0;font-size:13px;color:#e6c1b9">Contact your platform or organization administrator immediately to secure your account.</p></div>
            <p style="margin:20px 0 0;font-size:12px;color:#7f90a6">For your security, this notification never includes your password.</p>
          </td></tr>
          <tr><td style="padding:16px 8px 0;text-align:center;font-size:11px;line-height:1.7;color:#64758c">Sent by HRMS Platform · This is an automated account security email.</td></tr>
        </table>
      </div>
    `,
  });
}