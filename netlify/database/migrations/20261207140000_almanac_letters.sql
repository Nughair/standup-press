CREATE TABLE IF NOT EXISTS almanac_letters (
  paper_slug     TEXT NOT NULL REFERENCES papers(slug) ON DELETE CASCADE,
  year           INTEGER NOT NULL,
  letter         JSONB NOT NULL,
  dispatch_count INTEGER NOT NULL,
  model          TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (paper_slug, year)
);
