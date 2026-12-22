CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('organizer', 'participant')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS events (
  id            TEXT PRIMARY KEY,
  organizer_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  starts_at     TIMESTAMPTZ NOT NULL,
  location      TEXT NOT NULL,
  capacity      INTEGER NOT NULL CHECK (capacity >= 1),
  price_cents   INTEGER NOT NULL CHECK (price_cents > 0),
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'cancelled')),
  cancelled_at  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_events_organizer ON events (organizer_id);
CREATE INDEX IF NOT EXISTS idx_events_public ON events (starts_at) WHERE status = 'published';

CREATE TABLE IF NOT EXISTS tickets (
  id            TEXT PRIMARY KEY,
  code          TEXT NOT NULL UNIQUE,
  event_id      TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id       TEXT REFERENCES users(id) ON DELETE SET NULL,
  buyer_email   TEXT NOT NULL,
  channel       TEXT NOT NULL CHECK (channel IN ('web', 'partner')),
  price_cents   INTEGER NOT NULL CHECK (price_cents > 0),
  status        TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled', 'refunded')),
  checked_in    BOOLEAN NOT NULL DEFAULT false,
  checked_in_at TIMESTAMPTZ,
  card_last4    TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tickets_event ON tickets (event_id);
CREATE INDEX IF NOT EXISTS idx_tickets_user ON tickets (user_id);
CREATE INDEX IF NOT EXISTS idx_tickets_active_event ON tickets (event_id) WHERE status IN ('pending', 'confirmed');

CREATE TABLE IF NOT EXISTS payment_jobs (
  id           TEXT PRIMARY KEY,
  event_id     TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  ticket_id    TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  outcome      TEXT NOT NULL CHECK (outcome IN ('approved', 'declined')),
  resolve_at   TIMESTAMPTZ NOT NULL,
  processed_at TIMESTAMPTZ,
  resolution   TEXT CHECK (resolution IN ('approved', 'declined', 'skipped_event_cancelled', 'skipped_not_pending')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payment_jobs_due ON payment_jobs (resolve_at) WHERE processed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_payment_jobs_ticket ON payment_jobs (ticket_id);
