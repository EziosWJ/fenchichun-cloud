import { Platform } from 'react-native';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import * as schema from '@/db/schema';
import { SQL_MIGRATIONS } from '@/db/migrations';
import { logger } from '@/services/logger';

const DB_NAME = 'fenchichun_app.db';

export type AppDatabase = ReturnType<typeof drizzle<typeof schema>>;

let sqliteDb: SQLiteDatabase | null = null;
let drizzleDb: AppDatabase | null = null;
let initPromise: Promise<AppDatabase | null> | null = null;

async function runMigrations(db: SQLiteDatabase): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL;');
  await db.execAsync('PRAGMA foreign_keys = ON;');

  await db.execAsync(
    `CREATE TABLE IF NOT EXISTS _schema_migrations (
      version INTEGER PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );`,
  );

  const applied = await db.getAllAsync<{ version: number }>('SELECT version FROM _schema_migrations;');
  const appliedSet = new Set(applied.map((row) => row.version));

  for (const migration of SQL_MIGRATIONS) {
    if (appliedSet.has(migration.version)) continue;

    await db.withExclusiveTransactionAsync(async (tx) => {
      for (const stmt of migration.statements) {
        await tx.execAsync(stmt);
      }
      await tx.runAsync(
        'INSERT INTO _schema_migrations (version, name, applied_at) VALUES (?, ?, ?);',
        [migration.version, migration.name, Date.now()],
      );
    });
    logger.info('storage.db', `Applied local SQLite migration ${migration.name}`);
  }
}

export async function getDatabase(): Promise<AppDatabase | null> {
  if (Platform.OS === 'web' || process.env.VITEST) {
    return null;
  }
  if (drizzleDb) {
    return drizzleDb;
  }
  if (!initPromise) {
    initPromise = (async () => {
      try {
        const { openDatabaseAsync } = await import('expo-sqlite');
        sqliteDb = await openDatabaseAsync(DB_NAME);
        await runMigrations(sqliteDb);
        drizzleDb = drizzle(sqliteDb, { schema });
        return drizzleDb;
      } catch (error) {
        logger.error('storage.db', 'SQLite 初始化或迁移失败，已阻止继续使用依赖新结构的本地表', {
          context: { error },
        });
        throw error;
      }
    })();
  }
  return initPromise;
}

export async function closeDatabase(): Promise<void> {
  if (sqliteDb) {
    await sqliteDb.closeAsync();
    sqliteDb = null;
    drizzleDb = null;
    initPromise = null;
  }
}
