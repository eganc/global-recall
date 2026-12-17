-- Per-pin points for friend board stats ("hardest country this week").
-- Additive only. Never edit this file once applied.
--
-- The points each pin of a Daily scored, comma-separated in question order
-- ("100,56,0,…"), '' for rows posted before this column or by a client that
-- didn't send them. No country names: every player gets the same ten in the
-- same order for a Daily, so the client maps position to country itself.
-- Only ever read back as per-question averages, never per player.
ALTER TABLE board_scores ADD COLUMN pins TEXT NOT NULL DEFAULT '';
