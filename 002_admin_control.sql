-- Full studio control: teachers as their own records, photos on rooms,
-- classes, teachers and events, member notes and status, announcements and
-- studio contact details.

CREATE TABLE IF NOT EXISTS instructors (
  id serial PRIMARY KEY,
  name text NOT NULL,
  email text,
  phone text NOT NULL DEFAULT '',
  bio text NOT NULL DEFAULT '',
  specialties text[] NOT NULL DEFAULT '{}',
  instagram text NOT NULL DEFAULT '',
  photo_key text,
  active boolean NOT NULL DEFAULT true,
  sort int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS instructors_email_uniq ON instructors (lower(email)) WHERE email IS NOT NULL;

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS instructor_id int REFERENCES instructors(id) ON DELETE SET NULL;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS notes text NOT NULL DEFAULT '';

-- Turn every free-text teacher name already on the schedule into a record.
INSERT INTO instructors (name, email)
SELECT DISTINCT ON (lower(trim(instructor_name))) trim(instructor_name), lower(instructor_email)
FROM sessions
WHERE trim(instructor_name) <> ''
  AND NOT EXISTS (SELECT 1 FROM instructors i WHERE lower(i.name) = lower(trim(sessions.instructor_name)))
ORDER BY lower(trim(instructor_name)), instructor_email NULLS LAST;

UPDATE sessions s SET instructor_id = i.id
FROM instructors i
WHERE s.instructor_id IS NULL AND lower(i.name) = lower(trim(s.instructor_name));

ALTER TABLE rooms ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS photo_key text;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS sort int NOT NULL DEFAULT 0;

ALTER TABLE class_types ADD COLUMN IF NOT EXISTS photo_key text;
ALTER TABLE class_types ADD COLUMN IF NOT EXISTS level text NOT NULL DEFAULT '';
ALTER TABLE class_types ADD COLUMN IF NOT EXISTS sort int NOT NULL DEFAULT 0;

ALTER TABLE club_events ADD COLUMN IF NOT EXISTS photo_key text;

ALTER TABLE members ADD COLUMN IF NOT EXISTS notes text NOT NULL DEFAULT '';
ALTER TABLE members ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS announcements (
  id serial PRIMARY KEY,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  starts_at timestamptz,
  ends_at timestamptz,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO settings (key, value) VALUES
  ('studio_name', 'Luma Studio'),
  ('studio_tagline', 'Where movement transcends'),
  ('studio_about', 'A boutique studio for Hot Pilates, Barre, Pilates Mat and Functional training in Zibatá, Querétaro.'),
  ('studio_address', 'Zibatá, Querétaro'),
  ('studio_phone', ''),
  ('studio_whatsapp', ''),
  ('studio_email', ''),
  ('studio_instagram', ''),
  ('studio_hours', ''),
  ('hero_photo_key', ''),
  ('club_photo_key', '')
ON CONFLICT (key) DO NOTHING;
