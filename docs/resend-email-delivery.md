# Resend transactional email delivery

This backend sends all transactional email through the Resend Email API. The existing email subjects, plain-text content, HTML markup, template variables, and calling workflows remain in `backend/lib/email.ts`.

## Required configuration

Configure these variables in the backend runtime (for example, Render):

```env
RESEND_API_KEY=re_...
RESEND_WEBHOOK_SECRET=whsec_...
MAIL_FROM_EMAIL=no-reply@your-verified-domain.com
MAIL_FROM_NAME=HRMS Platform
```

Verify the sender domain in Resend and publish its SPF and DKIM records. Configure DMARC for the domain before production sending.

The Resend webhook URL is:

```
https://YOUR_BACKEND_HOST/api/webhooks/resend
```

Subscribe to these events:

- `email.sent`
- `email.delivered`
- `email.delivery_delayed`
- `email.bounced`
- `email.complained`
- `email.failed`
- `email.suppressed`

Copy the webhook's signing secret (the `whsec_` value) into `RESEND_WEBHOOK_SECRET`. The endpoint verifies the raw request body against the Svix signature and rejects stale or invalid signatures.

## Database migration

Apply this migration to the same PostgreSQL database used by the backend before deploying the application code:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 \
  -f backend/scripts/migrations/20261201_create_email_delivery_tracking.sql
```

It creates:

- `public.email_deliveries`: one metadata record per logical email event, including provider message ID, status, retry count, recipient, subject, and error summary.
- `public.email_webhook_events`: a deduplicated event ledger keyed by Resend's `svix-id`.

Email HTML/text bodies and invitation/password-reset URLs are not persisted.

## Reliability behavior

- Each business event supplies a stable idempotency key (invitation ID, reset-token hash, or password-change session version).
- PostgreSQL advisory locks serialize duplicate sends across multiple backend instances.
- A payload hash prevents accidentally reusing the same key for different content.
- The API retries transient network, rate-limit, concurrent-idempotency, and provider 5xx failures up to three attempts using the same Resend idempotency key.
- Resend message IDs are persisted. Webhooks update delivery outcomes without allowing older events to overwrite newer state.
- Duplicate webhook deliveries are ignored by the unique `svix-id`.
- Terminal failed, bounced, complained, and suppressed events are not silently re-sent with the same key.

This is an immediate bounded-retry design; it does not introduce a background queue or scheduled email worker.

## Existing workflows to verify

1. Organization Admin invitation.
2. Employee invitation during profile creation.
3. Employee invitation resend.
4. Password reset request and subsequent token acceptance.
5. Password-change security notification.

For invitation and password-reset failures, verify that the existing rollback, revocation, and generic-response safeguards still behave as intended.

## Local validation

Run from `backend/`:

```bash
npm ci
npx tsc --noEmit
npm run lint
npm run build
```

A real delivery test requires a configured Resend API key and a verified sender domain. A webhook test requires the Resend webhook signing secret.
