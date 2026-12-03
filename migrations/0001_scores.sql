-- Global leaderboard. One row per submission; each mode keeps its top 100.
-- Ties go to whoever got there first (lower id).
CREATE TABLE scores (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  mode     TEXT    NOT NULL,
  initials TEXT    NOT NULL,
  score    INTEGER NOT NULL,
  ts       INTEGER NOT NULL
);
CREATE INDEX scores_board ON scores (mode, score DESC, id);
