/**
 * Unified Cloudflare D1 SQLite Database Adapter
 * - On Cloudflare Workers / Pages Functions: uses native `env.DB` D1 binding.
 * - On Node.js (local dev / Express / CLI scripts): uses Node 22 built-in `node:sqlite`
 *   persisted to `.local-d1/balitrava.sqlite` with the exact same D1 PreparedStatement API.
 */

export interface D1ResultLike<T = Record<string, any>> {
  results: T[];
  success: boolean;
  meta?: {
    changes?: number;
    last_row_id?: number;
  };
}

export interface D1PreparedStatementLike {
  bind(...values: any[]): D1PreparedStatementLike;
  first<T = Record<string, any>>(colName?: string): Promise<T | null>;
  all<T = Record<string, any>>(): Promise<D1ResultLike<T>>;
  run(): Promise<D1ResultLike>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch<T = unknown>(statements: D1PreparedStatementLike[]): Promise<Array<D1ResultLike<T>>>;
  exec?(query: string): Promise<any>;
}

export interface D1EnvConfig {
  DB?: D1DatabaseLike;
  ADMIN_EMAIL?: string;
  SUPERADMIN_SETUP_SECRET?: string;
  LOCAL_SQLITE_PATH?: string;
  sessionToken?: string;
  // Backward-compatible optional fields
  CONVEX_URL?: string;
  VITE_CONVEX_URL?: string;
  NEXT_PUBLIC_CONVEX_URL?: string;
  CONVEX_SERVER_SECRET?: string;
}

const SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS documents (
    collection TEXT NOT NULL,
    doc_id TEXT NOT NULL,
    data TEXT NOT NULL,
    email TEXT,
    role TEXT,
    status TEXT,
    slug TEXT,
    tour_id TEXT,
    user_id TEXT,
    supplier_id TEXT,
    category TEXT,
    location TEXT,
    customer_email TEXT,
    code TEXT,
    chat_id TEXT,
    is_published INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (collection, doc_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_documents_collection_created ON documents (collection, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_documents_collection_updated ON documents (collection, updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_documents_collection_slug ON documents (collection, slug)`,
  `CREATE INDEX IF NOT EXISTS idx_documents_collection_status ON documents (collection, status)`,
  `CREATE INDEX IF NOT EXISTS idx_documents_collection_email ON documents (collection, email)`,
  `CREATE INDEX IF NOT EXISTS idx_documents_collection_role ON documents (collection, role)`,
  `CREATE INDEX IF NOT EXISTS idx_documents_collection_tour_id ON documents (collection, tour_id)`,
  `CREATE INDEX IF NOT EXISTS idx_documents_collection_user_id ON documents (collection, user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_documents_collection_supplier_id ON documents (collection, supplier_id)`,
  `CREATE INDEX IF NOT EXISTS idx_documents_collection_customer_email ON documents (collection, customer_email)`,
  `CREATE INDEX IF NOT EXISTS idx_documents_collection_code ON documents (collection, code)`,
  `CREATE INDEX IF NOT EXISTS idx_documents_collection_chat_id ON documents (collection, chat_id)`,
  `CREATE INDEX IF NOT EXISTS idx_documents_collection_published ON documents (collection, is_published)`,
  `CREATE TABLE IF NOT EXISTS auth_accounts (
    user_id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    display_name TEXT NOT NULL,
    photo_url TEXT DEFAULT '',
    role TEXT NOT NULL DEFAULT 'customer',
    is_super_admin INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active',
    email_verified INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_auth_accounts_role ON auth_accounts (role)`,
  `CREATE TABLE IF NOT EXISTS auth_sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    email TEXT NOT NULL,
    role TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_id ON auth_sessions (user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at ON auth_sessions (expires_at)`,
  `CREATE TABLE IF NOT EXISTS auth_login_attempts (
    email TEXT PRIMARY KEY,
    failed_count INTEGER NOT NULL DEFAULT 0,
    window_start INTEGER NOT NULL,
    locked_until INTEGER,
    updated_at INTEGER NOT NULL
  )`,
];

const initializedDbs = new WeakSet<object>();
const initPromises = new WeakMap<object, Promise<void>>();

let localSqliteAdapterPromise: Promise<D1DatabaseLike | null> | null = null;

function isNodeRuntime(): boolean {
  return (
    typeof process !== 'undefined' &&
    Boolean(process.versions?.node) &&
    typeof (globalThis as any).WebSocketPair === 'undefined'
  );
}

function normalizeSqlParam(val: any): any {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  return val;
}

/**
 * Creates a D1-compatible wrapper around Node.js built-in `node:sqlite` (`DatabaseSync`)
 * for local development, AI Studio preview, and CLI scripts.
 */
async function getLocalNodeSqliteD1(customPath?: string): Promise<D1DatabaseLike | null> {
  if (!isNodeRuntime()) return null;
  if (!localSqliteAdapterPromise) {
    localSqliteAdapterPromise = (async () => {
      try {
        // Use dynamic specifiers so Cloudflare Workers bundler never tries to bundle node:sqlite
        const sqliteModName = ['node', 'sqlite'].join(':');
        const fsModName = ['node', 'fs'].join(':');
        const pathModName = ['node', 'path'].join(':');
        const [{ DatabaseSync }, fsMod, pathMod] = await Promise.all([
          import(/* @vite-ignore */ sqliteModName),
          import(/* @vite-ignore */ fsModName),
          import(/* @vite-ignore */ pathModName),
        ]);

        const dbFilePath =
          customPath ||
          (typeof process !== 'undefined' && process.env?.LOCAL_SQLITE_PATH) ||
          pathMod.resolve(process.cwd(), '.local-d1', 'balitrava.sqlite');

        if (dbFilePath !== ':memory:') {
          const dir = pathMod.dirname(dbFilePath);
          if (!fsMod.existsSync(dir)) {
            fsMod.mkdirSync(dir, { recursive: true });
          }
        }

        const nativeDb = new DatabaseSync(dbFilePath);
        try {
          nativeDb.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;');
        } catch {
          // Ignore PRAGMA errors for in-memory DBs
        }

        for (const ddl of SCHEMA_STATEMENTS) {
          nativeDb.exec(ddl);
        }

        const makeStmt = (sql: string, boundParams: any[] = []): D1PreparedStatementLike & { __sql: string; __params: any[] } => ({
          __sql: sql,
          __params: boundParams,
          bind(...values: any[]) {
            return makeStmt(sql, values.map(normalizeSqlParam));
          },
          async first<T = Record<string, any>>(colName?: string): Promise<T | null> {
            const stmt = nativeDb.prepare(sql);
            const row = stmt.get(...boundParams) as Record<string, any> | undefined;
            if (!row) return null;
            if (colName) return (row[colName] ?? null) as T | null;
            return { ...row } as T;
          },
          async all<T = Record<string, any>>(): Promise<D1ResultLike<T>> {
            const stmt = nativeDb.prepare(sql);
            const rows = (stmt.all(...boundParams) as Array<Record<string, any>>).map((r) => ({ ...r })) as T[];
            return { results: rows, success: true };
          },
          async run(): Promise<D1ResultLike> {
            const stmt = nativeDb.prepare(sql);
            const info: any = stmt.run(...boundParams);
            return {
              results: [],
              success: true,
              meta: {
                changes: Number(info?.changes ?? 0),
                last_row_id: Number(info?.lastInsertRowid ?? 0),
              },
            };
          },
        });

        const adapter: D1DatabaseLike = {
          prepare(query: string) {
            return makeStmt(query);
          },
          async batch<T = unknown>(statements: D1PreparedStatementLike[]): Promise<Array<D1ResultLike<T>>> {
            nativeDb.exec('BEGIN IMMEDIATE');
            try {
              const results: Array<D1ResultLike<T>> = [];
              for (const st of statements as Array<D1PreparedStatementLike & { __sql?: string; __params?: any[] }>) {
                const sql = st.__sql || '';
                const params = st.__params || [];
                const isSelect = /^\s*SELECT\b/i.test(sql);
                if (isSelect) {
                  const res = await st.all<T>();
                  results.push(res);
                } else {
                  const res = await st.run();
                  results.push(res as D1ResultLike<T>);
                }
              }
              nativeDb.exec('COMMIT');
              return results;
            } catch (err) {
              try {
                nativeDb.exec('ROLLBACK');
              } catch {
                // ignore rollback failure
              }
              throw err;
            }
          },
          async exec(query: string) {
            nativeDb.exec(query);
            return { count: 1 };
          },
        };

        initializedDbs.add(adapter);
        return adapter;
      } catch (err: any) {
        console.error('[D1 Local SQLite] Failed to initialize local SQLite database:', err?.message || err);
        return null;
      }
    })();
  }
  return localSqliteAdapterPromise;
}

/**
 * Ensures the D1 tables & indexes exist (idempotent, runs once per Worker isolate).
 */
export async function ensureD1Schema(db: D1DatabaseLike): Promise<void> {
  if (initializedDbs.has(db)) return;
  let pending = initPromises.get(db);
  if (!pending) {
    pending = (async () => {
      const statements = SCHEMA_STATEMENTS.map((sql) => db.prepare(sql));
      await db.batch(statements);
      initializedDbs.add(db);
    })().catch((err) => {
      initPromises.delete(db);
      throw err;
    });
    initPromises.set(db, pending);
  }
  await pending;
}

/**
 * Resolves the active D1 database:
 * 1. Native Cloudflare D1 binding (`env.DB`) on Workers / Pages Functions
 * 2. Local Node.js SQLite (`node:sqlite`) when running under Express / CLI
 */
export async function resolveD1Database(overrideEnv?: D1EnvConfig): Promise<D1DatabaseLike | null> {
  if (overrideEnv?.DB) {
    await ensureD1Schema(overrideEnv.DB);
    return overrideEnv.DB;
  }
  if (isNodeRuntime()) {
    return getLocalNodeSqliteD1(overrideEnv?.LOCAL_SQLITE_PATH);
  }
  return null;
}

export function isD1Configured(overrideEnv?: D1EnvConfig): boolean {
  if (overrideEnv?.DB) return true;
  if (isNodeRuntime()) return true;
  return false;
}
