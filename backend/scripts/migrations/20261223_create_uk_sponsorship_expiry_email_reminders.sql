BEGIN;

CREATE TABLE IF NOT EXISTS public.employee_uk_sponsorship_expiry_email_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  document_type varchar(40) NOT NULL CHECK (
    document_type IN (
      'UK_NATIONALITY_EVIDENCE',
      'UK_PASSPORT',
      'UK_VISA',
      'UK_CERTIFICATE_OF_SPONSORSHIP',
      'UK_RIGHT_TO_WORK',
      'UK_JOB_CONTRACT'
    )
  ),
  expiry_date date NOT NULL,
  reminder_days smallint NOT NULL DEFAULT 30 CHECK (reminder_days = 30),
  reminder_date date NOT NULL,
  days_until_expiry smallint NOT NULL CHECK (days_until_expiry BETWEEN 1 AND 30),
  recipient_email varchar(254) NOT NULL CHECK (
    recipient_email = LOWER(BTRIM(recipient_email))
    AND recipient_email <> ''
  ),
  delivery_status varchar(16) NOT NULL DEFAULT 'PENDING' CHECK (
    delivery_status IN ('PENDING', 'PROCESSING', 'SENT', 'FAILED')
  ),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_attempt_at timestamptz,
  sent_at timestamptz,
  last_error varchar(500),
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  CONSTRAINT employee_uk_sponsorship_expiry_reminder_once_uq
    UNIQUE (
      organization_id,
      employee_id,
      document_type,
      expiry_date,
      reminder_days,
      recipient_email
    ),
  CONSTRAINT fk_uk_sponsorship_expiry_reminder_employee_same_org
    FOREIGN KEY (organization_id, employee_id)
    REFERENCES public.employees (organization_id, id)
    ON DELETE CASCADE,
  CONSTRAINT fk_uk_sponsorship_expiry_reminder_organization
    FOREIGN KEY (organization_id)
    REFERENCES public.organizations (id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_uk_sponsorship_expiry_reminders_retry
  ON public.employee_uk_sponsorship_expiry_email_reminders (
    delivery_status,
    last_attempt_at
  )
  WHERE delivery_status <> 'SENT';

COMMENT ON TABLE public.employee_uk_sponsorship_expiry_email_reminders IS
  'Idempotent delivery ledger for 30-day UK sponsorship document expiry emails.';

COMMIT;
