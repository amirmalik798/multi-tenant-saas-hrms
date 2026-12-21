BEGIN;

CREATE TABLE IF NOT EXISTS public.employee_uk_sponsorship (
  employee_id uuid PRIMARY KEY REFERENCES public.employees(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  nationality varchar(120) NOT NULL,
  passport_expiry_date date,
  visa_expiry_date date,
  created_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  updated_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  CONSTRAINT employee_uk_sponsorship_nationality_ck CHECK (length(btrim(nationality)) BETWEEN 2 AND 120),
  CONSTRAINT employee_uk_sponsorship_org_employee_uq UNIQUE (organization_id, employee_id)
);

CREATE TABLE IF NOT EXISTS public.employee_uk_sponsorship_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  document_type varchar(40) NOT NULL CHECK (document_type IN ('NATIONALITY_EVIDENCE','PASSPORT','VISA','CERTIFICATE_OF_SPONSORSHIP','RIGHT_TO_WORK','JOB_CONTRACT')),
  file_name varchar(255) NOT NULL,
  content_type varchar(100) NOT NULL CHECK (content_type IN ('application/pdf','image/jpeg','image/png','image/webp','text/plain')),
  file_size_bytes integer NOT NULL CHECK (file_size_bytes BETWEEN 1 AND 10485760),
  file_data bytea NOT NULL,
  uploaded_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  CONSTRAINT employee_uk_sponsorship_documents_org_employee_type_uq UNIQUE (organization_id, employee_id, document_type)
);
CREATE INDEX IF NOT EXISTS idx_employee_uk_sponsorship_org_updated ON public.employee_uk_sponsorship (organization_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_employee_uk_sponsorship_documents_employee ON public.employee_uk_sponsorship_documents (organization_id, employee_id);
COMMIT;
