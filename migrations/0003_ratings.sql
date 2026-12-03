-- One-tap rating after a Daily: was today's good? One row per tap, nothing
-- that identifies the player. score/total ride along so a bad day can be told
-- apart from a hard day.
CREATE TABLE ratings (
  day    INTEGER NOT NULL,
  rating INTEGER NOT NULL,   -- 1 = thumbs down, 2 = meh, 3 = thumbs up
  score  INTEGER NOT NULL,
  total  INTEGER NOT NULL,
  ts     INTEGER NOT NULL
);
CREATE INDEX ratings_day ON ratings (day);
