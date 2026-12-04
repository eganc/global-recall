-- Our own event log for the web beta: what people play, whether they come
-- back, and what they share. One row per event, nothing that identifies a
-- player or a device. Return visits show up as `gap` (local days since the
-- player's last Daily) and `streak` on the `open` event, read from the
-- player's own localStorage, so no id is needed to tell new from returning.
--
--   name    open | start | finish | share
--   mode    the game mode, where there is one
--   tag     open: the ?ref= tag the player arrived on; share: what was shared
--   score, total   finish only
--   streak  Daily streak (open, and finish of a Daily)
--   gap     open only: local days since the last Daily, NULL if never played
--   day     Daily number (UTC) the event fell on, for grouping by day
CREATE TABLE events (
  ts     INTEGER NOT NULL,
  day    INTEGER NOT NULL,
  name   TEXT    NOT NULL,
  mode   TEXT,
  tag    TEXT,
  score  INTEGER,
  total  INTEGER,
  streak INTEGER,
  gap    INTEGER
);
CREATE INDEX events_day_name ON events (day, name);
