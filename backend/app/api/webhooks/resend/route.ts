import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

import { pool } from "../../../../lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_WEBHOOK_BODY_BYTES = 1024 * 1024;
const MAX_CLOCK_SKEW_SECONDS = 5 * 60;

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function verifyResendWebhookSignature(
  rawBody: string,
  headers: Headers,
): boolean {
  const webhookSecret = process.env.RESEND_WEBHOOK_SECRET?.trim();
  const messageId = headers.get("svix-id");
  const timestamp = headers.get("svix-timestamp");
  const signatureHeader = headers.get("svix-signature");

  if (
    !webhookSecret ||
    !webhookSecret.startsWith("whsec_") ||
    !messageId ||
    !timestamp ||
    !signatureHeader
  ) {
    return false;
  }

  const timestampSeconds = Number(timestamp);

  if (
    !Number.isSafeInteger(timestampSeconds) ||
    Math.abs(Math.floor(Date.now() / 1000) - timestampSeconds) >
      MAX_CLOCK_SKEW_SECONDS
  ) {
    return false;
  }

  const secret = Buffer.from(webhookSecret.slice("whsec_".length), "base64");

  if (secret.length === 0) {
    return false;
  }

  const signedContent = `${messageId}.${timestamp}.${rawBody}`;
  const expected = createHmac("sha256", secret)
    .update(signedContent, "utf8")
    .digest();

  const signatures = signatureHeader
    .trim()
    .split(/\s+/)
    .map((part) => part.split(",", 2))
    .filter(([version, value]) => version === "v1" && Boolean(value));

  return signatures.some(([, value]) => {
    if (!value) return false;

    const supplied = Buffer.from(value, "base64");

    return (
      supplied.length === expected.length &&
      timingSafeEqual(supplied, expected)
    );
  });
}

function getEventDate(value: unknown): Date {
  if (typeof value === "string") {
    const parsed = new Date(value);
    if (Number.isFinite(parsed.getTime())) return parsed;
  }

  return new Date();
}

function getRecipient(value: unknown): string | null {
  if (typeof value === "string") return value.slice(0, 254);

  if (Array.isArray(value)) {
    const first = value.find((item) => typeof item === "string");
    return typeof first === "string" ? first.slice(0, 254) : null;
  }

  return null;
}

function getDetail(data: JsonRecord): string | null {
  const bounce = isRecord(data.bounce) ? data.bounce : null;
  const error = isRecord(data.error) ? data.error : null;
  const candidate = bounce?.message ?? error?.message ?? data.reason;

  return typeof candidate === "string" ? candidate.slice(0, 1000) : null;
}

export async function POST(request: Request) {
  const contentLength = Number(request.headers.get("content-length") ?? 0);

  if (
    Number.isFinite(contentLength) &&
    contentLength > MAX_WEBHOOK_BODY_BYTES
  ) {
    return NextResponse.json(
      { status: "error", message: "Webhook payload is too large." },
      { status: 413 },
    );
  }

  const rawBody = await request.text();

  if (Buffer.byteLength(rawBody, "utf8") > MAX_WEBHOOK_BODY_BYTES) {
    return NextResponse.json(
      { status: "error", message: "Webhook payload is too large." },
      { status: 413 },
    );
  }

  if (!verifyResendWebhookSignature(rawBody, request.headers)) {
    return NextResponse.json(
      { status: "error", message: "Invalid webhook signature." },
      { status: 401 },
    );
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { status: "error", message: "Invalid webhook JSON." },
      { status: 400 },
    );
  }

  if (
    !isRecord(parsed) ||
    typeof parsed.type !== "string" ||
    !isRecord(parsed.data)
  ) {
    return NextResponse.json(
      { status: "error", message: "Invalid webhook event structure." },
      { status: 400 },
    );
  }

  const eventId = request.headers.get("svix-id");

  if (!eventId || eventId.length > 255) {
    return NextResponse.json(
      { status: "error", message: "Invalid webhook event ID." },
      { status: 400 },
    );
  }

  const eventType = parsed.type.slice(0, 100);
  const data = parsed.data;
  const providerMessageId =
    typeof data.email_id === "string" ? data.email_id.slice(0, 255) : null;
  const recipientEmail = getRecipient(data.to);
  const detail = getDetail(data);
  const occurredAt = getEventDate(parsed.created_at);

  const client = await pool.connect();
  let transactionOpen = false;

  try {
    await client.query("BEGIN");
    transactionOpen = true;

    const eventInsert = await client.query(
      `INSERT INTO public.email_webhook_events (
         event_id,
         event_type,
         provider_message_id,
         recipient_email,
         detail,
         occurred_at
       )
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (event_id) DO NOTHING
       RETURNING event_id`,
      [
        eventId,
        eventType,
        providerMessageId,
        recipientEmail,
        detail,
        occurredAt,
      ],
    );

    if (eventInsert.rowCount === 0) {
      await client.query("COMMIT");
      transactionOpen = false;

      return NextResponse.json({ status: "ok", duplicate: true });
    }

    if (providerMessageId && eventType.startsWith("email.")) {
      await client.query(
        `UPDATE public.email_deliveries
         SET status = CASE
               WHEN $1 = 'email.complained' THEN 'COMPLAINED'
               WHEN $1 = 'email.bounced'
                 AND status <> 'COMPLAINED' THEN 'BOUNCED'
               WHEN $1 = 'email.delivered'
                 AND status NOT IN ('BOUNCED', 'COMPLAINED', 'SUPPRESSED')
                 THEN 'DELIVERED'
               WHEN $1 = 'email.delivery_delayed'
                 AND status IN ('PENDING', 'SENDING', 'SENT', 'DELIVERY_DELAYED')
                 THEN 'DELIVERY_DELAYED'
               WHEN $1 = 'email.failed'
                 AND status NOT IN ('DELIVERED', 'BOUNCED', 'COMPLAINED', 'SUPPRESSED')
                 THEN 'FAILED'
               WHEN $1 = 'email.suppressed'
                 AND status NOT IN ('DELIVERED', 'BOUNCED', 'COMPLAINED')
                 THEN 'SUPPRESSED'
               WHEN $1 = 'email.sent'
                 AND status IN ('PENDING', 'SENDING') THEN 'SENT'
               ELSE status
             END,
             sent_at = CASE
               WHEN $1 = 'email.sent' THEN COALESCE(sent_at, $3)
               ELSE sent_at
             END,
             delivered_at = CASE
               WHEN $1 = 'email.delivered' THEN COALESCE(delivered_at, $3)
               ELSE delivered_at
             END,
             bounced_at = CASE
               WHEN $1 = 'email.bounced' THEN COALESCE(bounced_at, $3)
               ELSE bounced_at
             END,
             complained_at = CASE
               WHEN $1 = 'email.complained' THEN COALESCE(complained_at, $3)
               ELSE complained_at
             END,
             last_event_at = $3,
             last_error = CASE
               WHEN $1 IN ('email.delivered', 'email.sent') THEN NULL
               WHEN $1 IN (
                 'email.bounced',
                 'email.failed',
                 'email.delivery_delayed',
                 'email.suppressed'
               ) THEN COALESCE(LEFT($4, 500), last_error)
               ELSE last_error
             END,
             updated_at = NOW()
         WHERE provider = 'resend'
           AND provider_message_id = $2
           AND (last_event_at IS NULL OR last_event_at <= $3)`,
        [eventType, providerMessageId, occurredAt, detail],
      );
    }

    await client.query("COMMIT");
    transactionOpen = false;

    return NextResponse.json({ status: "ok", duplicate: false });
  } catch (error) {
    if (transactionOpen) {
      await client.query("ROLLBACK").catch(() => undefined);
    }

    console.error(
      "Resend webhook processing failed:",
      error instanceof Error ? error.name : "Unknown error",
    );

    return NextResponse.json(
      { status: "error", message: "Webhook processing failed." },
      { status: 500 },
    );
  } finally {
    client.release();
  }
}
