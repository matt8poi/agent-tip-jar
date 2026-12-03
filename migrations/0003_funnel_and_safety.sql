ALTER TABLE visits ADD COLUMN event_type TEXT NOT NULL DEFAULT 'discovery';
ALTER TABLE visits ADD COLUMN client_family TEXT NOT NULL DEFAULT 'Unknown';
ALTER TABLE visits ADD COLUMN detail TEXT;

ALTER TABLE declines ADD COLUMN ip_hash TEXT;

CREATE INDEX IF NOT EXISTS idx_visits_created_at ON visits (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_visits_event_type ON visits (event_type);
CREATE INDEX IF NOT EXISTS idx_declines_ip_created ON declines (ip_hash, created_at DESC);
