-- Remove launch-day test editions from the sample paper (their dispatches return to the wire) and the debug paper.
DELETE FROM editions WHERE paper_slug = 'hollyhock-ledger' AND number >= 23;
DELETE FROM papers WHERE slug LIKE 'debug-gazette-%';
