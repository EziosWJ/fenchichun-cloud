import { and, desc, eq } from 'drizzle-orm';
import { drafts, type DraftRow } from '@/db/schema';
import { getDatabase } from './database';

export interface DraftScope {
  serverUrl: string;
  userId: number;
}

export interface SaveDraftInput extends DraftScope {
  id: string;
  domain: string;
  title: string;
  payload: unknown;
}

const memoryDrafts = new Map<string, DraftRow>();

export const draftRepository = {
  async save(input: SaveDraftInput): Promise<void> {
    const now = Date.now();
    const payloadJson = JSON.stringify(input.payload);
    const db = await getDatabase();

    if (!db) {
      const existing = memoryDrafts.get(input.id);
      memoryDrafts.set(input.id, {
        id: input.id,
        serverUrl: input.serverUrl,
        userId: input.userId,
        domain: input.domain,
        title: input.title,
        payloadJson,
        status: 'draft',
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      });
      return;
    }

    await db
      .insert(drafts)
      .values({
        id: input.id,
        serverUrl: input.serverUrl,
        userId: input.userId,
        domain: input.domain,
        title: input.title,
        payloadJson,
        status: 'draft',
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: drafts.id,
        set: {
          title: input.title,
          payloadJson,
          updatedAt: now,
        },
      });
  },

  async listByDomain(scope: DraftScope, domain: string): Promise<DraftRow[]> {
    const db = await getDatabase();
    if (!db) {
      return Array.from(memoryDrafts.values())
        .filter(
          (item) =>
            item.serverUrl === scope.serverUrl &&
            item.userId === scope.userId &&
            item.domain === domain,
        )
        .sort((a, b) => b.updatedAt - a.updatedAt);
    }

    return db
      .select()
      .from(drafts)
      .where(
        and(
          eq(drafts.serverUrl, scope.serverUrl),
          eq(drafts.userId, scope.userId),
          eq(drafts.domain, domain),
        ),
      )
      .orderBy(desc(drafts.updatedAt));
  },

  async countByScope(scope: DraftScope): Promise<number> {
    const db = await getDatabase();
    if (!db) {
      return Array.from(memoryDrafts.values()).filter(
        (item) => item.serverUrl === scope.serverUrl && item.userId === scope.userId,
      ).length;
    }

    const rows = await db
      .select({ id: drafts.id })
      .from(drafts)
      .where(and(eq(drafts.serverUrl, scope.serverUrl), eq(drafts.userId, scope.userId)));
    return rows.length;
  },

  async remove(scope: DraftScope, id: string): Promise<void> {
    const db = await getDatabase();
    if (!db) {
      const existing = memoryDrafts.get(id);
      if (existing && existing.serverUrl === scope.serverUrl && existing.userId === scope.userId) {
        memoryDrafts.delete(id);
      }
      return;
    }

    await db
      .delete(drafts)
      .where(
        and(
          eq(drafts.id, id),
          eq(drafts.serverUrl, scope.serverUrl),
          eq(drafts.userId, scope.userId),
        ),
      );
  },
};
