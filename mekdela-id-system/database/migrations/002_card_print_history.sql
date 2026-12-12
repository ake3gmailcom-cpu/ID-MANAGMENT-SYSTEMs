BEGIN;

CREATE TABLE card_print_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id UUID NOT NULL REFERENCES id_cards(id) ON DELETE CASCADE,
  printed_by UUID NOT NULL REFERENCES users(id),
  copy_count INTEGER NOT NULL DEFAULT 1 CHECK (copy_count > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_card_print_history_card_created
  ON card_print_history (card_id, created_at DESC);

COMMIT;
