BEGIN;

ALTER TABLE people
  ADD COLUMN face_search_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN face_search_consent_at TIMESTAMPTZ,
  ADD COLUMN face_search_consent_by UUID REFERENCES users(id) ON DELETE RESTRICT,
  ADD CONSTRAINT people_face_search_consent_check CHECK (
    (face_search_opt_in AND face_search_consent_at IS NOT NULL AND face_search_consent_by IS NOT NULL)
    OR (NOT face_search_opt_in AND face_search_consent_at IS NULL AND face_search_consent_by IS NULL)
  );

CREATE INDEX idx_people_face_search_candidates
  ON people (id)
  WHERE face_search_opt_in = TRUE AND photo_file_id IS NOT NULL AND is_active = TRUE;

COMMIT;
