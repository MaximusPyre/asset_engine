-- Bug / feedback tickets for Manticore Asset Engine.
CREATE TABLE IF NOT EXISTS tickets (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  app_version TEXT,
  platform TEXT,
  route TEXT,
  device_label TEXT,
  screenshot_key TEXT,
  reporter_email TEXT,
  claimed_by TEXT,
  claimed_at TEXT,
  resolve_notes TEXT,
  pr_url TEXT,
  agent_log TEXT
);

CREATE INDEX IF NOT EXISTS idx_tickets_status_created
  ON tickets (status, created_at DESC);
