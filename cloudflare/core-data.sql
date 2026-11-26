CREATE TABLE IF NOT EXISTS core_state (
  id INTEGER PRIMARY KEY CHECK(id=1),
  revision INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'staging' CHECK(status IN ('staging','ready','frozen')),
  source_hash TEXT NOT NULL DEFAULT '',
  migrated_at INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO core_state(id) VALUES (1);
CREATE TABLE IF NOT EXISTS core_documents (
  collection_name TEXT NOT NULL,
  id TEXT NOT NULL,
  school_year TEXT NOT NULL DEFAULT '',
  school_code TEXT NOT NULL DEFAULT '',
  class_name TEXT NOT NULL DEFAULT '',
  student_id TEXT NOT NULL DEFAULT '',
  access_code TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL CHECK(json_valid(body)),
  revision INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(collection_name,id)
);
CREATE INDEX IF NOT EXISTS core_scope ON core_documents(collection_name,school_year,school_code,class_name,id);
CREATE INDEX IF NOT EXISTS core_student ON core_documents(collection_name,student_id,id);
CREATE INDEX IF NOT EXISTS core_access ON core_documents(collection_name,access_code,id);
CREATE TABLE IF NOT EXISTS core_import_chunks (
  collection_name TEXT NOT NULL,
  id TEXT NOT NULL,
  part INTEGER NOT NULL,
  contents TEXT NOT NULL,
  PRIMARY KEY(collection_name,id,part)
);
CREATE TABLE IF NOT EXISTS core_commits (
  id TEXT PRIMARY KEY,
  expected_revision INTEGER NOT NULL,
  valid INTEGER NOT NULL CHECK(valid=1),
  created_at INTEGER NOT NULL,
  actor_id TEXT NOT NULL
);
