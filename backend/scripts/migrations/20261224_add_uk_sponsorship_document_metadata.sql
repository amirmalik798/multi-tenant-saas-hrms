BEGIN;

ALTER TABLE public.employee_documents
  ADD COLUMN IF NOT EXISTS sponsorship_metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.employee_uk_sponsorship
  ADD COLUMN IF NOT EXISTS document_metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

DO $constraints$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'employee_uk_sponsorship_document_metadata_object_ck'
      AND conrelid = 'public.employee_uk_sponsorship'::regclass
  ) THEN
    ALTER TABLE public.employee_uk_sponsorship
      ADD CONSTRAINT employee_uk_sponsorship_document_metadata_object_ck
      CHECK (jsonb_typeof(document_metadata) = 'object');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'employee_documents_sponsorship_metadata_object_ck'
      AND conrelid = 'public.employee_documents'::regclass
  ) THEN
    ALTER TABLE public.employee_documents
      ADD CONSTRAINT employee_documents_sponsorship_metadata_object_ck
      CHECK (jsonb_typeof(sponsorship_metadata) = 'object');
  END IF;
END;
$constraints$;

CREATE INDEX IF NOT EXISTS idx_employee_uk_sponsorship_document_metadata
  ON public.employee_uk_sponsorship USING gin (document_metadata jsonb_path_ops);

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
