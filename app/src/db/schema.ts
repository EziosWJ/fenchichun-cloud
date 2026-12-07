import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const drafts = sqliteTable('drafts', {
  id: text('id').primaryKey(),
  serverUrl: text('server_url').notNull(),
  userId: integer('user_id').notNull(),
  domain: text('domain').notNull(),
  title: text('title').notNull(),
  payloadJson: text('payload_json').notNull(),
  status: text('status').notNull().default('draft'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const cacheEntries = sqliteTable('cache_entries', {
  cacheKey: text('cache_key').primaryKey(),
  serverUrl: text('server_url').notNull(),
  userId: integer('user_id').notNull(),
  payloadJson: text('payload_json').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export type DraftRow = typeof drafts.$inferSelect;
export type NewDraftRow = typeof drafts.$inferInsert;
export type CacheEntryRow = typeof cacheEntries.$inferSelect;
