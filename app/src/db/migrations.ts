export interface SqlMigration {
  version: number;
  name: string;
  statements: string[];
}

export const SQL_MIGRATIONS: SqlMigration[] = [
  {
    version: 1,
    name: '0001_initial_local_tables',
    statements: [
      `CREATE TABLE IF NOT EXISTS _schema_migrations (
        version INTEGER PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        applied_at INTEGER NOT NULL
      );`,
      `CREATE TABLE IF NOT EXISTS drafts (
        id TEXT PRIMARY KEY NOT NULL,
        server_url TEXT NOT NULL,
        user_id INTEGER NOT NULL,
        domain TEXT NOT NULL,
        title TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );`,
      `CREATE INDEX IF NOT EXISTS idx_drafts_scope ON drafts (server_url, user_id, domain, updated_at DESC);`,
      `CREATE TABLE IF NOT EXISTS cache_entries (
        cache_key TEXT PRIMARY KEY NOT NULL,
        server_url TEXT NOT NULL,
        user_id INTEGER NOT NULL,
        payload_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );`,
      `CREATE INDEX IF NOT EXISTS idx_cache_scope ON cache_entries (server_url, user_id);`,
    ],
  },
];
