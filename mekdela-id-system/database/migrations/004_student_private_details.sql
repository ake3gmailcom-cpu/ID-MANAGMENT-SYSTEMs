BEGIN;

CREATE TABLE student_private_details (
  student_id UUID PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
  mother_full_name VARCHAR(200) NOT NULL,
  emergency_contact_name VARCHAR(200) NOT NULL,
  emergency_contact_phone VARCHAR(30) NOT NULL,
  woreda VARCHAR(120) NOT NULL,
  kebele VARCHAR(120) NOT NULL,
  zone VARCHAR(120) NOT NULL,
  region VARCHAR(120) NOT NULL,
  nationality VARCHAR(120) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE student_private_details ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE student_private_details FROM PUBLIC;

COMMIT;
