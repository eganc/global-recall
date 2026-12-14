-- Optional sign-in with Google. See worker/signin.js. Additive only. Never
-- edit this file once applied.
--
-- A Google account linked to a player. Only Google's opaque ID for the person
-- (`sub`) is kept: never an email, a name or a picture. The player is their
-- World token (see src/devices.js), and `bundle` is what a new device needs
-- to play as them: that token, their friend boards and display name, and
-- their Daily state, as the linked devices last sent it. One account per
-- player and one player per account.
CREATE TABLE google_links (
  subject   TEXT    PRIMARY KEY,
  world     TEXT    NOT NULL UNIQUE,
  bundle    TEXT    NOT NULL,
  linked_at INTEGER NOT NULL
);

-- A sign-in on its way through Google: kept for 10 minutes at most, and gone
-- once Google sends the browser back. `bundle` is the identity of the device
-- that asked, if it sent one.
CREATE TABLE login_states (
  state_hash TEXT    PRIMARY KEY,
  verifier   TEXT    NOT NULL,
  nonce      TEXT    NOT NULL,
  bundle     TEXT,
  expires_at INTEGER NOT NULL
);
