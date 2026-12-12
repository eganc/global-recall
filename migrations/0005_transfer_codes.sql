-- Transfer codes: bringing a player to another device without an account.
-- See src/devices.js. Additive only. Never edit this file once applied.
--
-- A short-lived, one-use code. Only its SHA-256 is kept. The bundle is what
-- the old device handed over (its World token, friend boards and member
-- tokens, display name and Daily state, as JSON); it's deleted when the code
-- is used or expires, after 15 minutes.
CREATE TABLE transfer_codes (
  code_hash  TEXT    PRIMARY KEY,
  bundle     TEXT    NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX transfer_codes_expires ON transfer_codes (expires_at);
