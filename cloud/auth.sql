CREATE TABLE IF NOT EXISTS teachers(
 name TEXT PRIMARY KEY COLLATE NOCASE CHECK(name IN ('Matt','Steve')),
 salt TEXT NOT NULL, digest TEXT NOT NULL, change_required INTEGER NOT NULL DEFAULT 1,
 epoch INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, teacher TEXT REFERENCES teachers(name), expires INTEGER NOT NULL, epoch INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
CREATE TABLE IF NOT EXISTS login_attempts(client TEXT PRIMARY KEY, until INTEGER NOT NULL, count INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS attempt_expiry ON login_attempts(until);
