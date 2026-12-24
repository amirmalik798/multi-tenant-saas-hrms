-- Grant every newly created organization a 90-day full-access trial.
-- Existing paid licenses and the one-time legacy grace period are unchanged.
-- Trial start and expiry are assigned atomically by the organization creation API.

BEGIN;

ALTER TABLE public.organization_licenses
  DROP CONSTRAINT IF EXISTS organization_licenses_activation_source_check;

ALTER TABLE public.organization_licenses
  ADD CONSTRAINT organization_licenses_activation_source_check
  CHECK (activation_source IN ('NONE', 'LEGACY_GRACE', 'TRIAL', 'PAYMENT'));

ALTER TABLE public.organization_licenses
  DROP CONSTRAINT IF EXISTS organization_licenses_period_check;

ALTER TABLE public.organization_licenses
  ADD CONSTRAINT organization_licenses_period_check
  CHECK (
    (
      status = 'NOT_ACTIVATED'
      AND activation_source = 'NONE'
      AND starts_at IS NULL
      AND expires_at IS NULL
      AND last_approved_payment_id IS NULL
    )
    OR
    (
      status IN ('ACTIVE', 'EXPIRED')
      AND activation_source IN ('LEGACY_GRACE', 'TRIAL', 'PAYMENT')
      AND starts_at IS NOT NULL
      AND expires_at IS NOT NULL
      AND expires_at > starts_at
      AND (
        (
          activation_source IN ('LEGACY_GRACE', 'TRIAL')
          AND last_approved_payment_id IS NULL
        )
        OR
        (
          activation_source = 'PAYMENT'
          AND last_approved_payment_id IS NOT NULL
        )
      )
    )
  );

COMMENT ON COLUMN public.organization_licenses.activation_source IS
  'NONE for unactivated licenses, LEGACY_GRACE for the one-time migration grace period, TRIAL for the 90-day new-organization trial, or PAYMENT for verified payment activation.';

COMMIT;
