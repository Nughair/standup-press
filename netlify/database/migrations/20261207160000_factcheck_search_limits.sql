ALTER TABLE editions ADD COLUMN IF NOT EXISTS factcheck JSONB;
ALTER TABLE editions ADD COLUMN IF NOT EXISTS took_ms INTEGER;

-- Search the morgue: full text over every printed front page
ALTER TABLE editions ADD COLUMN IF NOT EXISTS search tsvector
  GENERATED ALWAYS AS (to_tsvector('english', coalesce(content->>'headline','') || ' ' || coalesce(content->>'deck','') || ' ' || coalesce(content::text,''))) STORED;
CREATE INDEX IF NOT EXISTS editions_search ON editions USING GIN (search);

-- Simple per-visitor rate limits
CREATE TABLE IF NOT EXISTS hits (
  bucket  TEXT NOT NULL,
  ip      TEXT NOT NULL,
  at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hits_lookup ON hits (bucket, ip, at);

-- Papers made by the one-click demo are scratch papers, cleaned up after a day
ALTER TABLE papers ADD COLUMN IF NOT EXISTS scratch BOOLEAN NOT NULL DEFAULT false;
