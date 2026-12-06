-- Visibility-only release review for the Golden Rose project.
-- This file rolls back by default. Capture the change journal for review.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TEMP TABLE release_qa_manifest (
  id uuid PRIMARY KEY,
  before_updated_at timestamptz NOT NULL
) ON COMMIT DROP;
INSERT INTO release_qa_manifest (id, before_updated_at) VALUES
  ('05fa6ae4-f269-406f-8424-547549a825b9', '2026-11-15 10:38:20.568911+00'),
  ('3401a607-f0b0-4d03-80d3-8f2e09b165da', '2026-11-15 10:38:20.568911+00'),
  ('3f0ef6bb-fc8b-419b-aa42-179f0233ea50', '2026-11-15 10:38:20.568911+00'),
  ('4043a0dc-cf42-4746-8498-b25164d390e6', '2026-11-15 10:38:20.568911+00'),
  ('45698d38-73c9-4171-9cc6-6022b5084299', '2026-11-15 10:38:20.568911+00'),
  ('48e55d2e-28c3-45ef-a85a-3aa7829cf5b9', '2026-11-15 10:38:20.568911+00'),
  ('66d00e60-9051-4565-b740-a8e63f01d52c', '2026-11-15 10:38:20.568911+00'),
  ('a4da42e7-5782-4cdf-a133-62dc2cf133ca', '2026-11-15 10:38:20.568911+00'),
  ('ab5da774-cd3d-4d27-9ef7-799101068235', '2026-11-15 10:38:20.568911+00'),
  ('ffebd509-cb2d-4cd9-9962-95bfdad4058a', '2026-11-15 10:38:20.568911+00');

CREATE TEMP TABLE release_qa_visibility_journal ON COMMIT DROP AS
WITH changed AS (
  UPDATE golden_rose.products p
  SET is_published = false, updated_at = clock_timestamp()
  FROM release_qa_manifest expected
  WHERE p.id = expected.id
    AND p.is_active AND p.is_published
    AND p.updated_at = expected.before_updated_at
    AND EXISTS (
      SELECT 1
      FROM golden_rose_import.source_links l
      JOIN golden_rose_import.jobs j ON j.id = l.last_job
      WHERE l.target_id = p.id
        AND l.source = 'golden-rose-qa' AND l.kind = 'template'
        AND j.id = '2662344f-1603-40a4-b38f-9980278047b3'::uuid
        AND j.source = l.source AND j.kind = l.kind AND j.status = 'complete'
        AND j.source_hash = 'ccaf7c30d191c79ec3305e99ef555505cf51f134c2156b43d2af19a6d3d90815'
        AND j.filename = 'Golden_Rose_1000_Product_Import_QA.zip'
    )
  RETURNING p.id, p.slug, true AS before_published, expected.before_updated_at,
    p.is_published AS after_published, p.updated_at AS after_updated_at
)
SELECT * FROM changed;

DO $release$
BEGIN
  IF (SELECT count(*) FROM release_qa_visibility_journal) <> 10 THEN
    RAISE EXCEPTION 'Expected ten unchanged, published QA templates. Review the current data and regenerate the manifest.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM golden_rose.products p
    JOIN golden_rose_import.source_links l ON l.target_id = p.id
    WHERE l.source = 'golden-rose-qa' AND l.kind = 'template'
      AND l.last_job = '2662344f-1603-40a4-b38f-9980278047b3'::uuid AND p.is_published
  ) THEN
    RAISE EXCEPTION 'The reviewed QA import still has published products. Reconcile the manifest.';
  END IF;
END
$release$;

SELECT * FROM release_qa_visibility_journal ORDER BY id;

ROLLBACK;
