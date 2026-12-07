-- Reprint the sample's latest edition with the byline rule (sample data housekeeping).
DELETE FROM dispatches WHERE paper_slug = 'hollyhock-ledger' AND edition_id IS NULL AND created_at > '2026-12-07 07:00:00+00';
DELETE FROM editions WHERE paper_slug = 'hollyhock-ledger' AND number >= 23;
