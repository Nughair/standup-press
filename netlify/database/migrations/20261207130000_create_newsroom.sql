CREATE TABLE IF NOT EXISTS papers (
  slug        TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  motto       TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS editions (
  id          SERIAL PRIMARY KEY,
  paper_slug  TEXT NOT NULL REFERENCES papers(slug) ON DELETE CASCADE,
  number      INTEGER NOT NULL,
  content     JSONB NOT NULL,
  set_by      TEXT NOT NULL DEFAULT 'ai',
  model       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (paper_slug, number)
);

CREATE TABLE IF NOT EXISTS dispatches (
  id          SERIAL PRIMARY KEY,
  paper_slug  TEXT NOT NULL REFERENCES papers(slug) ON DELETE CASCADE,
  author      TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('shipped','doing','blocked','kudos','note')),
  body        TEXT NOT NULL,
  edition_id  INTEGER REFERENCES editions(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS dispatches_desk ON dispatches (paper_slug, edition_id, created_at);
CREATE INDEX IF NOT EXISTS editions_by_paper ON editions (paper_slug, number DESC);
