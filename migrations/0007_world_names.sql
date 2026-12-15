-- World board names and flags. Additive only. Never edit this file once
-- applied.
--
-- The country a score was posted from, as Cloudflare's edge reports it for
-- the request (two letters, '' when unknown). Only the country: no IP, no
-- city. Shown as a flag on the World board.
ALTER TABLE board_scores ADD COLUMN country TEXT NOT NULL DEFAULT '';

-- World tokens whose name is hidden from the World board by hand, for a
-- name the blocklist missed. Their rows show the animal handle instead.
-- To hide one:
--   INSERT OR IGNORE INTO world_hidden (member, hidden_at)
--   SELECT member, unixepoch() * 1000 FROM board_scores
--   WHERE board = 'world' AND name = '<the name>';
CREATE TABLE world_hidden (
  member    TEXT    PRIMARY KEY,
  hidden_at INTEGER NOT NULL
);
