BEGIN;

-- Sponsorship evidence belongs in the existing employee document lifecycle.
-- That table already provides tenant-scoped FKs, SHA-256 checks, version
-- families, retention policy metadata, legal holds, and HR_ONLY visibility.
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;

ALTER TABLE public.employee_documents
  DROP CONSTRAINT IF EXISTS employee_documents_document_type_check;

ALTER TABLE public.employee_documents
  ADD CONSTRAINT employee_documents_document_type_check
  CHECK (document_type = ANY (ARRAY[
    'IDENTITY',
    'EDUCATION',
    'CERTIFICATION',
    'TAX',
    'BANKING',
    'EMPLOYMENT',
    'OTHER',
    'UK_NATIONALITY_EVIDENCE',
    'UK_PASSPORT',
    'UK_VISA',
    'UK_CERTIFICATE_OF_SPONSORSHIP',
    'UK_RIGHT_TO_WORK',
    'UK_JOB_CONTRACT'
  ]::character varying[]));

ALTER TABLE public.employee_documents
  DROP CONSTRAINT IF EXISTS employee_documents_mime_type_check;

ALTER TABLE public.employee_documents
  ADD CONSTRAINT employee_documents_mime_type_check
  CHECK (mime_type = ANY (ARRAY[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'text/plain'
  ]::character varying[]));

-- Keep only sponsorship-specific scalar metadata here. Files remain in
-- public.employee_documents, not in a parallel bytea table.
CREATE TABLE IF NOT EXISTS public.employee_uk_sponsorship (
  employee_id uuid PRIMARY KEY,
  organization_id uuid NOT NULL,
  nationality varchar(120) NOT NULL,
  passport_expiry_date date,
  visa_expiry_date date,
  created_by_user_id uuid,
  updated_by_user_id uuid,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  CONSTRAINT employee_uk_sponsorship_nationality_ck
    CHECK (length(btrim(nationality)) BETWEEN 2 AND 120),
  CONSTRAINT employee_uk_sponsorship_org_employee_uq
    UNIQUE (organization_id, employee_id)
);

-- Normalize the FKs from the first implementation to the same-tenant
-- composite-FK convention used by the rest of this database.
ALTER TABLE public.employee_uk_sponsorship
  DROP CONSTRAINT IF EXISTS employee_uk_sponsorship_employee_id_fkey;
ALTER TABLE public.employee_uk_sponsorship
  DROP CONSTRAINT IF EXISTS employee_uk_sponsorship_organization_id_fkey;
ALTER TABLE public.employee_uk_sponsorship
  DROP CONSTRAINT IF EXISTS employee_uk_sponsorship_created_by_user_id_fkey;
ALTER TABLE public.employee_uk_sponsorship
  DROP CONSTRAINT IF EXISTS employee_uk_sponsorship_updated_by_user_id_fkey;

DO $constraints$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'fk_employee_uk_sponsorship_employee_same_org'
      AND conrelid = 'public.employee_uk_sponsorship'::regclass
  ) THEN
    ALTER TABLE public.employee_uk_sponsorship
      ADD CONSTRAINT fk_employee_uk_sponsorship_employee_same_org
      FOREIGN KEY (organization_id, employee_id)
      REFERENCES public.employees (organization_id, id)
      ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'fk_employee_uk_sponsorship_organization'
      AND conrelid = 'public.employee_uk_sponsorship'::regclass
  ) THEN
    ALTER TABLE public.employee_uk_sponsorship
      ADD CONSTRAINT fk_employee_uk_sponsorship_organization
      FOREIGN KEY (organization_id)
      REFERENCES public.organizations (id)
      ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'fk_employee_uk_sponsorship_creator_same_org'
      AND conrelid = 'public.employee_uk_sponsorship'::regclass
  ) THEN
    ALTER TABLE public.employee_uk_sponsorship
      ADD CONSTRAINT fk_employee_uk_sponsorship_creator_same_org
      FOREIGN KEY (organization_id, created_by_user_id)
      REFERENCES public.users (organization_id, id)
      ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'fk_employee_uk_sponsorship_updater_same_org'
      AND conrelid = 'public.employee_uk_sponsorship'::regclass
  ) THEN
    ALTER TABLE public.employee_uk_sponsorship
      ADD CONSTRAINT fk_employee_uk_sponsorship_updater_same_org
      FOREIGN KEY (organization_id, updated_by_user_id)
      REFERENCES public.users (organization_id, id)
      ON DELETE RESTRICT;
  END IF;
END;
$constraints$;

COMMENT ON TABLE public.employee_uk_sponsorship IS
  'UK sponsorship metadata for a workforce member. Supporting files are stored in employee_documents with HR_ONLY visibility and document retention/version controls.';

COMMENT ON COLUMN public.employee_uk_sponsorship.nationality IS
  'Declared nationality text. Supporting nationality evidence, when supplied, is stored as UK_NATIONALITY_EVIDENCE in employee_documents.';

-- Upgrade safely from the first implementation if its separate file table
-- has already been created. Preserve the file IDs and bytes while moving
-- them into the existing employee_documents version/retention system.
DO $legacy_documents$
BEGIN
  IF to_regclass('public.employee_uk_sponsorship_documents') IS NOT NULL THEN
    EXECUTE $copy$
      INSERT INTO public.employee_documents (
        id,
        organization_id,
        employee_id,
        document_type,
        visibility,
        original_filename,
        mime_type,
        size_bytes,
        sha256,
        content,
        uploaded_by_user_id,
        created_at,
        updated_at,
        document_family_id,
        version_number,
        is_current,
        supersedes_document_id,
        effective_from,
        effective_to,
        retention_policy_id,
        retention_until,
        legal_hold,
        contract_id
      )
      SELECT
        d.id,
        d.organization_id,
        d.employee_id,
        CASE d.document_type
          WHEN 'NATIONALITY_EVIDENCE' THEN 'UK_NATIONALITY_EVIDENCE'
          WHEN 'PASSPORT' THEN 'UK_PASSPORT'
          WHEN 'VISA' THEN 'UK_VISA'
          WHEN 'CERTIFICATE_OF_SPONSORSHIP' THEN 'UK_CERTIFICATE_OF_SPONSORSHIP'
          WHEN 'RIGHT_TO_WORK' THEN 'UK_RIGHT_TO_WORK'
          WHEN 'JOB_CONTRACT' THEN 'UK_JOB_CONTRACT'
        END,
        'HR_ONLY',
        d.file_name,
        d.content_type,
        d.file_size_bytes,
        encode(public.digest(d.file_data, 'sha256'), 'hex'),
        d.file_data,
        d.uploaded_by_user_id,
        d.created_at,
        d.updated_at,
        gen_random_uuid(),
        1,
        TRUE,
        NULL,
        NULL,
        CASE d.document_type
          WHEN 'PASSPORT' THEN s.passport_expiry_date
          WHEN 'VISA' THEN s.visa_expiry_date
          ELSE NULL
        END,
        NULL,
        NULL,
        FALSE,
        NULL
      FROM public.employee_uk_sponsorship_documents AS d
      LEFT JOIN public.employee_uk_sponsorship AS s
        ON s.organization_id = d.organization_id
       AND s.employee_id = d.employee_id
      WHERE d.document_type IN (
        'NATIONALITY_EVIDENCE',
        'PASSPORT',
        'VISA',
        'CERTIFICATE_OF_SPONSORSHIP',
        'RIGHT_TO_WORK',
        'JOB_CONTRACT'
      )
      ON CONFLICT (id) DO NOTHING
    $copy$;

    DROP TABLE public.employee_uk_sponsorship_documents;
  END IF;
END;
$legacy_documents$;

CREATE INDEX IF NOT EXISTS idx_employee_documents_uk_current
  ON public.employee_documents (
    organization_id,
    employee_id,
    document_type,
    created_at DESC
  )
  WHERE document_type IN (
    'UK_NATIONALITY_EVIDENCE',
    'UK_PASSPORT',
    'UK_VISA',
    'UK_CERTIFICATE_OF_SPONSORSHIP',
    'UK_RIGHT_TO_WORK',
    'UK_JOB_CONTRACT'
  ) AND is_current IS TRUE;

COMMIT;
