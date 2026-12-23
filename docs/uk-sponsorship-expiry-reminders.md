# UK sponsorship document expiry reminders

The HRMS backend can send automatic email reminders for UK sponsorship documents approaching their recorded expiry date.

## What gets checked

The scheduled job runs daily at 07:15 UTC and evaluates dates using each organization's configured IANA time zone from `public.organization_settings.time_zone` (falling back to `Africa/Kigali` only when no value is configured).

It covers the six current UK sponsorship document types:

- Nationality evidence
- Passport
- Visa
- Certificate of Sponsorship
- Right to work
- Job contract

Passport and visa dates are read from the current document's `effective_to` value first, with the existing `employee_uk_sponsorship` metadata date as a compatibility fallback. Other document dates are read from the current `employee_documents.effective_to` value.

A reminder becomes eligible when the expiry date is within the next 30 days and is still in the future. On a normal daily run this means the first reminder is sent 30 days before expiry. The window also catches up if a scheduled run is missed, while still avoiding reminders after the expiry date.

## Recipients and privacy

Emails are sent to active Organization Admin accounts and active HR Manager accounts that have the `employee.view` or `employee.update` permission in the same organization. The affected employee also receives a separate, employee-facing reminder at the email address on their employee record when their employment status is `ACTIVE` and the address is valid. Department Managers and platform-level accounts are not recipients.

The employee email identifies only that employee's own document type and recorded expiry date and asks them to contact HR or the Organization Admin. It does not include the document, its contents, or another employee's information. HR/Admin emails include the employee name/code, document label, expiry date, and days remaining—not the file or its contents.

If the employee email address is the same as an Organization Admin or authorized HR Manager recipient, the system sends one reminder to that mailbox rather than two duplicate messages. HR/Admin recipients get a direct link to the relevant UK sponsorship workspace when `FRONTEND_URL` or `APP_ORIGIN` is configured.

## One-time database migration

Apply this migration to the HRMS PostgreSQL database after deploying the code:

```bash
psql \
  -h "$DB_HOST" \
  -p "${DB_PORT:-5432}" \
  -U "$DB_USER" \
  -d "$DB_NAME" \
  -v ON_ERROR_STOP=1 \
  -f backend/scripts/migrations/20261223_create_uk_sponsorship_expiry_email_reminders.sql
```

The migration creates `public.employee_uk_sponsorship_expiry_email_reminders`, a delivery ledger with a unique key per organization, employee, document type, expiry date, and recipient.

## Configure the scheduled job

1. Generate a unique secret (at least 32 bytes):

   ```bash
   node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
   ```

2. Add that exact value as `CRON_SECRET` in the backend hosting environment.
3. In the GitHub repository, add these Actions repository secrets:
   - `BACKEND_BASE_URL`: the backend's public origin, without an API path, for example `https://hrms-api.example.com`.
   - `CRON_SECRET`: the same value configured on the backend.
4. Deploy the backend and ensure the workflow file on the default branch is active.

The GitHub Actions workflow `.github/workflows/uk-sponsorship-expiry-reminders.yml` invokes the protected endpoint daily at 07:15 UTC. It also supports manual execution through **Actions → UK sponsorship document expiry reminders → Run workflow**.

Organization Admins and HR Managers with `employee.view` or `employee.update` can also select **Run expiry reminders** from the UK Sponsorship page. This manual action processes only the signed-in user's organization and sends every eligible reminder that has not already been sent successfully, including failed reminders that are ready to retry. It uses the same 30-day eligibility window, recipient rules, delivery ledger, and duplicate protection as the scheduled job. The page displays aggregate counts after the run. The manual action uses the signed-in workspace session and same-origin request protection; it does not expose or require the cron secret in the browser.

## Delivery and duplicate protection

- Scheduled calls require an `Authorization: Bearer` token and compare the secret in constant time. Manual workspace calls require a valid signed-in Organization Admin or authorized HR Manager session, an allowed same-origin request, and are limited to that user's organization.
- A database claim prevents overlapping job runs from sending the same reminder concurrently.
- The reminder ledger records pending, processing, sent, and failed attempts. Failed deliveries can be retried on a later run while the document remains unexpired.
- The Resend request includes a deterministic idempotency key, so retries of the same reminder do not create duplicate emails within Resend's 24-hour idempotency window.
- The database unique constraint prevents a second successful reminder for the same recipient/document/expiry date.
- The endpoint returns aggregate counts only. It does not return employee names or email addresses.

Check the GitHub Actions run output and backend logs for the counts `documentsInWindow`, `sent`, `failed`, and `skipped`. A completed workflow confirms the endpoint ran; the `sent` count reflects provider acceptance, not inbox delivery.
