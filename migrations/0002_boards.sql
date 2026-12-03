-- Daily friend boards. A board is a 6-char code and a name; the world board
-- ('world') has no row here. One score per member per board per Daily
-- (board, kind, day); the first one posted stands (INSERT OR IGNORE).
CREATE TABLE boards (
  id      TEXT    PRIMARY KEY,
  name    TEXT    NOT NULL,
  created INTEGER NOT NULL
);
CREATE TABLE board_scores (
  board  TEXT    NOT NULL,
  kind   TEXT    NOT NULL,
  day    INTEGER NOT NULL,
  member TEXT    NOT NULL,
  name   TEXT    NOT NULL,
  points INTEGER NOT NULL,
  score  INTEGER NOT NULL,
  total  INTEGER NOT NULL,
  ms     INTEGER NOT NULL,
  PRIMARY KEY (board, kind, day, member)
);
CREATE INDEX board_scores_rank ON board_scores (board, kind, day, points DESC, ms);
CREATE INDEX board_scores_day ON board_scores (day);
