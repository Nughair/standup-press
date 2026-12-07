-- Reprint the sample paper's latest edition through the new editor + fact-checker pipeline.
DELETE FROM dispatches WHERE paper_slug = 'hollyhock-ledger' AND edition_id IS NULL
  AND created_at BETWEEN '2026-12-07 06:50:50+00' AND '2026-12-07 06:51:00+00';
DELETE FROM editions WHERE paper_slug = 'hollyhock-ledger' AND number >= 23;
