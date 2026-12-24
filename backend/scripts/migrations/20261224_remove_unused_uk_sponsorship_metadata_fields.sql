BEGIN;

-- Remove metadata fields retired from the UK sponsorship document workflow.
-- The data is stored in JSONB, so no table columns or uploaded files are dropped.
-- This migration is safe to rerun.

UPDATE public.employee_uk_sponsorship AS sponsorship
SET document_metadata = (
  SELECT COALESCE(
    jsonb_object_agg(
      metadata_entry.document_type,
      CASE
        WHEN jsonb_typeof(metadata_entry.metadata) = 'object' THEN
          metadata_entry.metadata
            - ARRAY[
                'referenceNumber',
                'reference_number',
                'placeOfIssue',
                'place_of_issue',
                'notes'
              ]::text[]
        ELSE metadata_entry.metadata
      END
    ),
    '{}'::jsonb
  )
  FROM jsonb_each(sponsorship.document_metadata)
    AS metadata_entry(document_type, metadata)
)
WHERE EXISTS (
  SELECT 1
  FROM jsonb_each(sponsorship.document_metadata)
    AS metadata_entry(document_type, metadata)
  WHERE jsonb_typeof(metadata_entry.metadata) = 'object'
    AND metadata_entry.metadata ?| ARRAY[
      'referenceNumber',
      'reference_number',
      'placeOfIssue',
      'place_of_issue',
      'notes'
    ]::text[]
);

UPDATE public.employee_documents
SET sponsorship_metadata = sponsorship_metadata
  - ARRAY[
      'referenceNumber',
      'reference_number',
      'placeOfIssue',
      'place_of_issue',
      'notes'
    ]::text[]
WHERE document_type IN (
    'UK_NATIONALITY_EVIDENCE',
    'UK_PASSPORT',
    'UK_VISA',
    'UK_CERTIFICATE_OF_SPONSORSHIP',
    'UK_RIGHT_TO_WORK',
    'UK_JOB_CONTRACT'
  )
  AND sponsorship_metadata ?| ARRAY[
    'referenceNumber',
    'reference_number',
    'placeOfIssue',
    'place_of_issue',
    'notes'
  ]::text[];

COMMIT;
