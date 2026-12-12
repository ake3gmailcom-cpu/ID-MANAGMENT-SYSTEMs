BEGIN;

CREATE TABLE id_card_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(100) NOT NULL UNIQUE,
  identifier_label VARCHAR(80) NOT NULL DEFAULT 'ID number',
  fields JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(fields) = 'array'),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE custom_id_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID NOT NULL REFERENCES id_card_categories(id) ON DELETE RESTRICT,
  person_id UUID UNIQUE NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  identifier_number VARCHAR(100) NOT NULL,
  department VARCHAR(255),
  office_name VARCHAR(255),
  form_values JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(form_values) = 'object'),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (category_id, identifier_number)
);

CREATE INDEX idx_custom_id_records_category
  ON custom_id_records (category_id, created_at DESC);

ALTER TABLE id_cards
  ADD COLUMN custom_record_id UUID REFERENCES custom_id_records(id) ON DELETE RESTRICT;

ALTER TABLE id_cards
  DROP CONSTRAINT id_cards_target_check,
  ADD CONSTRAINT id_cards_target_check CHECK (
    num_nonnulls(student_id, staff_id, custom_record_id) = 1
  );

CREATE INDEX idx_id_cards_custom_record
  ON id_cards (custom_record_id)
  WHERE custom_record_id IS NOT NULL;

COMMIT;
