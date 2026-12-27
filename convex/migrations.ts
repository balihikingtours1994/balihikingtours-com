import { mutationGeneric, queryGeneric } from "convex/server";
import { v } from "convex/values";
import {
  extractIndexedFields,
  resolveSessionUser,
  verifyServerSecret,
} from "./lib/security";

/**
 * Versioned, git-tracked schema & data migrations for Convex.
 * Every migration is idempotent and gated behind admin session or CONVEX_SERVER_SECRET.
 */
export const MIGRATION_REGISTRY = [
  {
    id: "001_backfill_document_indexes",
    description: "Re-extract indexed lookup fields (slug, email, status, tourId, etc.) on existing documents.",
  },
  {
    id: "002_purge_expired_sessions",
    description: "Purge expired authentication sessions using the by_expiresAt index.",
  },
] as const;

async function assertMigrationAuthorized(
  ctx: any,
  sessionToken?: string,
  serverSecret?: string
) {
  if (verifyServerSecret(serverSecret)) return;
  const caller = await resolveSessionUser(ctx, sessionToken);
  if (caller?.isAdmin) return;
  throw new Error("Unauthorized: Admin session or CONVEX_SERVER_SECRET is required to run migrations.");
}

export const getMigrationStatus = queryGeneric({
  args: {
    sessionToken: v.optional(v.string()),
    serverSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await assertMigrationAuthorized(ctx, args.sessionToken, args.serverSecret);
    const appliedDocs = await ctx.db
      .query("documents")
      .withIndex("by_collection", (q: any) => q.eq("collection", "_migrations"))
      .collect();

    const appliedMap = new Map(appliedDocs.map((d) => [d.docId, d.data]));
    return MIGRATION_REGISTRY.map((entry) => ({
      ...entry,
      applied: appliedMap.has(entry.id),
      appliedRecord: appliedMap.get(entry.id) ?? null,
    }));
  },
});

export const runBackfillDocumentIndexes = mutationGeneric({
  args: {
    collection: v.optional(v.string()),
    limit: v.optional(v.number()),
    sessionToken: v.optional(v.string()),
    serverSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await assertMigrationAuthorized(ctx, args.sessionToken, args.serverSecret);
    const batchLimit = Math.min(Math.max(1, args.limit ?? 200), 500);
    const rows = args.collection
      ? await ctx.db
          .query("documents")
          .withIndex("by_collection", (q: any) => q.eq("collection", args.collection!))
          .take(batchLimit)
      : await ctx.db.query("documents").take(batchLimit);

    let updated = 0;
    const now = Date.now();
    for (const row of rows) {
      if (row.collection === "_migrations") continue;
      const indexed = extractIndexedFields(row.collection, row.data || {});
      await ctx.db.patch(row._id, {
        ...indexed,
        updatedAt: row.updatedAt || now,
      });
      updated += 1;
    }

    const migrationId = "001_backfill_document_indexes";
    const existingMarker = await ctx.db
      .query("documents")
      .withIndex("by_collection_docId", (q: any) =>
        q.eq("collection", "_migrations").eq("docId", migrationId)
      )
      .unique();

    const markerData = {
      id: migrationId,
      lastRunAt: new Date(now).toISOString(),
      lastBatchUpdated: updated,
      collectionFilter: args.collection ?? "all",
    };

    if (existingMarker) {
      await ctx.db.patch(existingMarker._id, { data: markerData, updatedAt: now });
    } else {
      await ctx.db.insert("documents", {
        collection: "_migrations",
        docId: migrationId,
        data: markerData,
        createdAt: now,
        updatedAt: now,
      });
    }

    return { migrationId, updated };
  },
});

export const runPurgeExpiredAuthSessions = mutationGeneric({
  args: {
    limit: v.optional(v.number()),
    sessionToken: v.optional(v.string()),
    serverSecret: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await assertMigrationAuthorized(ctx, args.sessionToken, args.serverSecret);
    const now = Date.now();
    const batchLimit = Math.min(Math.max(1, args.limit ?? 250), 1000);
    const expired = await ctx.db
      .query("authSessions")
      .withIndex("by_expiresAt", (q: any) => q.lt("expiresAt", now))
      .take(batchLimit);

    for (const session of expired) {
      await ctx.db.delete(session._id);
    }

    const migrationId = "002_purge_expired_sessions";
    const existingMarker = await ctx.db
      .query("documents")
      .withIndex("by_collection_docId", (q: any) =>
        q.eq("collection", "_migrations").eq("docId", migrationId)
      )
      .unique();

    const markerData = {
      id: migrationId,
      lastRunAt: new Date(now).toISOString(),
      purgedCount: expired.length,
    };

    if (existingMarker) {
      await ctx.db.patch(existingMarker._id, { data: markerData, updatedAt: now });
    } else {
      await ctx.db.insert("documents", {
        collection: "_migrations",
        docId: migrationId,
        data: markerData,
        createdAt: now,
        updatedAt: now,
      });
    }

    return { migrationId, purged: expired.length };
  },
});
