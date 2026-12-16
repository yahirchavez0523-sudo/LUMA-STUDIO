-- Luma Studio core schema. Times are timestamptz; the studio runs on
-- America/Mexico_City.

CREATE TABLE IF NOT EXISTS settings (
  key text PRIMARY KEY,
  value text NOT NULL
);

INSERT INTO settings (key, value) VALUES
  ('booking_window_hours', '32'),
  ('free_cancel_hours', '12'),
  ('credit_validity_days', '30'),
  ('carryover_pct', '15'),
  ('cash_discount_pct', '5'),
  ('bank_transfer_details', 'Bank details will be shared by reception.'),
  ('unlimited_policy_note', 'Late-cancellation policy for unlimited memberships is being finalized.')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS rooms (
  id serial PRIMARY KEY,
  name text NOT NULL,
  capacity int NOT NULL DEFAULT 12 CHECK (capacity > 0),
  active boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS class_types (
  id serial PRIMARY KEY,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  duration_min int NOT NULL DEFAULT 50,
  active boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS staff (
  email text PRIMARY KEY,
  name text NOT NULL DEFAULT '',
  role text NOT NULL CHECK (role IN ('admin', 'reception', 'instructor')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id serial PRIMARY KEY,
  class_type_id int NOT NULL REFERENCES class_types(id),
  room_id int NOT NULL REFERENCES rooms(id),
  starts_at timestamptz NOT NULL,
  duration_min int NOT NULL,
  capacity int NOT NULL CHECK (capacity > 0),
  instructor_name text NOT NULL DEFAULT '',
  instructor_email text,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_starts_idx ON sessions (starts_at);

CREATE TABLE IF NOT EXISTS members (
  id serial PRIMARY KEY,
  user_key text NOT NULL UNIQUE,
  email text,
  name text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  onboarded boolean NOT NULL DEFAULT false,
  renew_dismissed_plan_id int,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS plans (
  id serial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('single', 'pack', 'monthly', 'unlimited', 'trial', 'founding')),
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  credits int,
  validity_days int NOT NULL DEFAULT 30,
  price_mxn numeric(10, 2),
  spots_limit int,
  active boolean NOT NULL DEFAULT true,
  sort int NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS member_plans (
  id serial PRIMARY KEY,
  member_id int NOT NULL REFERENCES members(id),
  plan_id int REFERENCES plans(id),
  name text NOT NULL,
  kind text NOT NULL,
  credits_total int,
  credits_used int NOT NULL DEFAULT 0,
  starts_at timestamptz,
  expires_at timestamptz,
  status text NOT NULL CHECK (status IN ('pending_payment', 'active', 'expired', 'held', 'cancelled')),
  source text NOT NULL DEFAULT 'purchase' CHECK (source IN ('purchase', 'trial', 'carryover', 'manual')),
  carryover_from int REFERENCES member_plans(id),
  carryover_done boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS member_plans_member_idx ON member_plans (member_id);

CREATE TABLE IF NOT EXISTS bookings (
  id serial PRIMARY KEY,
  session_id int NOT NULL REFERENCES sessions(id),
  member_id int NOT NULL REFERENCES members(id),
  guest_name text,
  member_plan_id int REFERENCES member_plans(id),
  status text NOT NULL CHECK (status IN ('booked', 'cancelled', 'late_cancelled', 'attended', 'no_show')),
  credit_refunded boolean NOT NULL DEFAULT false,
  created_by text NOT NULL DEFAULT 'member',
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  checked_in_at timestamptz
);
CREATE INDEX IF NOT EXISTS bookings_session_idx ON bookings (session_id);
CREATE INDEX IF NOT EXISTS bookings_member_idx ON bookings (member_id);
CREATE UNIQUE INDEX IF NOT EXISTS bookings_one_self_per_session
  ON bookings (session_id, member_id)
  WHERE guest_name IS NULL AND status IN ('booked', 'attended');

CREATE TABLE IF NOT EXISTS waitlist (
  id serial PRIMARY KEY,
  session_id int NOT NULL REFERENCES sessions(id),
  member_id int NOT NULL REFERENCES members(id),
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'booked', 'removed')),
  notified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS waitlist_one_per_member
  ON waitlist (session_id, member_id) WHERE status = 'waiting';

CREATE TABLE IF NOT EXISTS notifications (
  id serial PRIMARY KEY,
  member_id int NOT NULL REFERENCES members(id),
  kind text NOT NULL,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  session_id int REFERENCES sessions(id),
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_member_idx ON notifications (member_id, created_at DESC);

CREATE TABLE IF NOT EXISTS promotions (
  id serial PRIMARY KEY,
  name text NOT NULL,
  code text,
  discount_pct numeric(5, 2) NOT NULL CHECK (discount_pct > 0 AND discount_pct <= 100),
  plan_kinds text[] NOT NULL DEFAULT '{}',
  terms text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT false,
  starts_at timestamptz,
  ends_at timestamptz
);

CREATE TABLE IF NOT EXISTS payments (
  id serial PRIMARY KEY,
  member_id int NOT NULL REFERENCES members(id),
  member_plan_id int REFERENCES member_plans(id),
  method text NOT NULL CHECK (method IN ('mercado_pago', 'card', 'transfer', 'cash')),
  base_mxn numeric(10, 2),
  discount_mxn numeric(10, 2) NOT NULL DEFAULT 0,
  amount_mxn numeric(10, 2),
  promotion_id int REFERENCES promotions(id),
  cash_discount boolean NOT NULL DEFAULT false,
  reference text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'rejected')),
  recorded_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz
);

CREATE TABLE IF NOT EXISTS invoice_requests (
  id serial PRIMARY KEY,
  payment_id int NOT NULL REFERENCES payments(id),
  member_id int NOT NULL REFERENCES members(id),
  rfc text NOT NULL,
  legal_name text NOT NULL,
  tax_regime text NOT NULL,
  cfdi_use text NOT NULL,
  postal_code text NOT NULL,
  email text NOT NULL,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'issued')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS club_events (
  id serial PRIMARY KEY,
  title text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('walk', 'run', 'outdoor_pilates', 'gathering', 'collab', 'other')),
  description text NOT NULL DEFAULT '',
  location text NOT NULL DEFAULT '',
  starts_at timestamptz NOT NULL,
  capacity int,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS club_rsvps (
  event_id int NOT NULL REFERENCES club_events(id),
  member_id int NOT NULL REFERENCES members(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, member_id)
);

CREATE TABLE IF NOT EXISTS interest_list (
  id serial PRIMARY KEY,
  member_id int REFERENCES members(id),
  name text NOT NULL,
  email text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  interests text[] NOT NULL DEFAULT '{}',
  source text NOT NULL DEFAULT '',
  wants_founding boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Seed data: rooms, classes and the plan catalogue (prices to be defined).
INSERT INTO rooms (name, capacity)
SELECT * FROM (VALUES ('Room 1', 12), ('Room 2', 12)) v
WHERE NOT EXISTS (SELECT 1 FROM rooms);

INSERT INTO class_types (name, description, duration_min)
SELECT * FROM (VALUES
  ('Hot Pilates', 'Low-impact, high-intensity Pilates in a heated room.', 50),
  ('Barre', 'Ballet-inspired strength and posture, small precise movements.', 50),
  ('Pilates Mat', 'Classical mat work for core, mobility and control.', 50),
  ('Functional', 'Full-body functional strength and conditioning.', 50)
) v WHERE NOT EXISTS (SELECT 1 FROM class_types);

INSERT INTO plans (kind, name, description, credits, sort, active, spots_limit)
SELECT * FROM (VALUES
  ('trial', 'First class free', 'Your first class at Luma, on us.', 1, 0, true, NULL::int),
  ('single', 'Single class', 'One class, valid for a month.', 1, 1, true, NULL),
  ('pack', '7 classes', 'Seven classes, valid for a month.', 7, 2, true, NULL),
  ('pack', '14 classes', 'Fourteen classes, valid for a month.', 14, 3, true, NULL),
  ('pack', '21 classes', 'Twenty-one classes, valid for a month.', 21, 4, true, NULL),
  ('monthly', 'Monthly membership', 'A month of classes with a set number of credits.', 12, 5, true, NULL),
  ('unlimited', 'Unlimited', 'Unlimited classes for a month.', NULL, 6, true, NULL),
  ('founding', 'Founding membership', 'A limited founding offer for Luma''s first members.', NULL, 7, false, 50)
) v(kind, name, description, credits, sort, active, spots_limit)
WHERE NOT EXISTS (SELECT 1 FROM plans);

INSERT INTO promotions (name, discount_pct, plan_kinds, terms, active)
SELECT * FROM (VALUES
  ('Opening offer: monthly', 20, ARRAY['monthly']::text[], 'Final terms to be confirmed before launch.', false),
  ('Opening offer: weekly', 10, ARRAY[]::text[], 'Final terms to be confirmed before launch.', false)
) v WHERE NOT EXISTS (SELECT 1 FROM promotions);
