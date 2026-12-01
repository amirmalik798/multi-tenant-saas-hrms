BEGIN;

-- Stores delivery metadata only. Email bodies are deliberately not persisted
-- because invitation and password-reset templates contain sensitive links.
CREATE TABLE IF NOT EXISTS public.email_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key varchar(256) NOT NULL UNIQUE,
  payload_hash varchar(64) NOT NULL,
  provider varchar(32) NOT NULL DEFAULT 'resend'
    CHECK (provider = 'resend'),
  provider_message_id varchar(255) UNIQUE,
  category varchar(120) NOT NULL,
  recipient_email varchar(254) NOT NULL,
  subject text NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'PENDING'
    CHECK (
      status IN (
        'PENDING',
        'SENDING',
        'SENT',
        'DELIVERED',
        'DELIVERY_DELAYED',
        'BOUNCED',
        'COMPLAINED',
        'SUPPRESSED',
        'FAILED'
      )
    ),
  attempt_count integer NOT NULL DEFAULT 0
    CHECK (attempt_count >= 0),
  last_attempt_at timestamptz,
  sent_at timestamptz,
  delivered_at timestamptz,
  bounced_at timestamptz,
  complained_at timestamptz,
  last_event_at timestamptz,
  last_error varchar(500),
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  CONSTRAINT email_deliveries_payload_hash_ck
    CHECK (payload_hash ~ '^[a-f0-9]{64}$')
);

CREATE INDEX IF NOT EXISTS idx_email_deliveries_status_created
  ON public.email_deliveries (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_deliveries_recipient_created
  ON public.email_deliveries (recipient_email, created_at DESC);

CREATE TABLE IF NOT EXISTS public.email_webhook_events (
  event_id varchar(255) PRIMARY KEY,
  event_type varchar(100) NOT NULL,
  provider_message_id varchar(255),
  recipient_email varchar(254),
  detail varchar(1000),
  occurred_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_webhook_events_message_time
  ON public.email_webhook_events (provider_message_id, occurred_at DESC)
  WHERE provider_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_email_webhook_events_received
  ON public.email_webhook_events (received_at DESC);

COMMIT;
