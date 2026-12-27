import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  /**
   * Unified indexed document store supporting all 32 application collections
   * (tours, bookings, users, settings, posts, reviews, inventory, uploads, etc.)
   * with reactive Convex real-time subscriptions and indexed lookups.
   */
  documents: defineTable({
    collection: v.string(),
    docId: v.string(),
    data: v.any(),
    // Extracted indexed fields for fast Convex index queries
    email: v.optional(v.string()),
    role: v.optional(v.string()),
    status: v.optional(v.string()),
    slug: v.optional(v.string()),
    tourId: v.optional(v.string()),
    userId: v.optional(v.string()),
    supplierId: v.optional(v.string()),
    category: v.optional(v.string()),
    location: v.optional(v.string()),
    customerEmail: v.optional(v.string()),
    code: v.optional(v.string()),
    chatId: v.optional(v.string()),
    isPublished: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_collection_docId", ["collection", "docId"])
    .index("by_collection", ["collection", "createdAt"])
    .index("by_collection_slug", ["collection", "slug"])
    .index("by_collection_status", ["collection", "status"])
    .index("by_collection_email", ["collection", "email"])
    .index("by_collection_role", ["collection", "role"])
    .index("by_collection_tourId", ["collection", "tourId"])
    .index("by_collection_userId", ["collection", "userId"])
    .index("by_collection_supplierId", ["collection", "supplierId"])
    .index("by_collection_customerEmail", ["collection", "customerEmail"])
    .index("by_collection_code", ["collection", "code"])
    .index("by_collection_chatId", ["collection", "chatId"])
    .index("by_collection_published", ["collection", "isPublished"])
    .index("by_collection_updatedAt", ["collection", "updatedAt"]),

  /**
   * Server-side authentication accounts (PBKDF2-SHA256 salted password hashes).
   * Never exposed directly to public document queries.
   */
  authAccounts: defineTable({
    userId: v.string(),
    email: v.string(),
    passwordHash: v.string(),
    passwordSalt: v.string(),
    displayName: v.string(),
    photoURL: v.optional(v.string()),
    role: v.string(),
    isSuperAdmin: v.boolean(),
    status: v.string(),
    emailVerified: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_email", ["email"])
    .index("by_userId", ["userId"])
    .index("by_role", ["role"]),

  /**
   * Server-side authentication sessions (only SHA-256 hash of bearer token is stored).
   */
  authSessions: defineTable({
    tokenHash: v.string(),
    userId: v.string(),
    email: v.string(),
    role: v.string(),
    expiresAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_tokenHash", ["tokenHash"])
    .index("by_userId", ["userId"])
    .index("by_expiresAt", ["expiresAt"]),

  /**
   * Login brute-force throttling state per normalized email address.
   */
  authLoginAttempts: defineTable({
    email: v.string(),
    failedCount: v.number(),
    windowStart: v.number(),
    lockedUntil: v.optional(v.number()),
    updatedAt: v.number(),
  }).index("by_email", ["email"]),
});
