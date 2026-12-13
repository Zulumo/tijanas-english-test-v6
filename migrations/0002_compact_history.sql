-- Compact history storage (run once, after 0001_init.sql).
-- NOTE: this resets the history table. Intended for the pre-production database (test data only).
-- Guests no longer have stored history; the guest free-test counter lives in a signed cookie.
DROP TABLE IF EXISTS history;
CREATE TABLE history (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ts      INTEGER NOT NULL,          -- completion time (ms); also the row identity
  level   TEXT    NOT NULL,          -- 'A1'..'B2'
  test    NUMERIC NOT NULL,          -- 0-11 stored as an integer; text ids allowed for future tests
  score   INTEGER NOT NULL,
  total   INTEGER NOT NULL,
  data    BLOB,                      -- compressed JSON: topics + mistakes
  PRIMARY KEY (user_id, ts)
) WITHOUT ROWID;
