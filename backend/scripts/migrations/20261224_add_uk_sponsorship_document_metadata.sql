BEGIN;

ALTER TABLE public.employee_documents
  ADD COLUMN IF NOT EXISTS sponsorship_metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.employee_uk_sponsorship
  ADD COLUMN IF NOT EXISTS document_metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.employee_uk_sponsorship
  ADD CONSTRAINT employee_uk_sponsorship_document_metadata_object_ck
  CHECK (jsonb_typeof(document_metadata) = 'object');

ALTER TABLE public.employee_documents
  ADD CONSTRAINT employee_documents_sponsorship_metadata_object_ck
  CHECK (jsonb_typeof(sponsorship_metadata) = 'object');

CREATE INDEX IF NOT EXISTS idx_employee_documents_uk_sponsorship_document_number
  ON public.employee_documents (
    organization_id,
    LOWER(BTRIM(sponsorship_metadata ->> 'documentNumber'))
  )
  WHERE is_current IS TRUE
    AND document_type IN (
      'UK_NATIONALITY_EVIDENCE',
      'UK_PASSPORT',
      'UK_VISA',
      'UK_CERTIFICATE_OF_SPONSORSHIP',
      'UK_RIGHT_TO_WORK',
      'UK_JOB_CONTRACT'
    );

COMMENT ON COLUMN public.employee_documents.sponsorship_metadata IS
  'Structured HR-only metadata for UK sponsorship evidence, including document identifiers and issuing details.';

COMMIT;
