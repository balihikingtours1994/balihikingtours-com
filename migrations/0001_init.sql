-- Cloudflare D1 SQLite Schema for Bali Adventours Platform
-- Apply locally:  npx wrangler d1 migrations apply baliadventours-db --local
-- Apply remote:   npx wrangler d1 migrations apply baliadventours-db --remote

CREATE TABLE IF NOT EXISTS documents (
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
);

CREATE INDEX IF NOT EXISTS idx_documents_collection_created ON documents (collection, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_documents_collection_updated ON documents (collection, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_documents_collection_slug ON documents (collection, slug);
CREATE INDEX IF NOT EXISTS idx_documents_collection_status ON documents (collection, status);
CREATE INDEX IF NOT EXISTS idx_documents_collection_email ON documents (collection, email);
CREATE INDEX IF NOT EXISTS idx_documents_collection_role ON documents (collection, role);
CREATE INDEX IF NOT EXISTS idx_documents_collection_tour_id ON documents (collection, tour_id);
CREATE INDEX IF NOT EXISTS idx_documents_collection_user_id ON documents (collection, user_id);
CREATE INDEX IF NOT EXISTS idx_documents_collection_supplier_id ON documents (collection, supplier_id);
CREATE INDEX IF NOT EXISTS idx_documents_collection_customer_email ON documents (collection, customer_email);
CREATE INDEX IF NOT EXISTS idx_documents_collection_code ON documents (collection, code);
CREATE INDEX IF NOT EXISTS idx_documents_collection_chat_id ON documents (collection, chat_id);
CREATE INDEX IF NOT EXISTS idx_documents_collection_published ON documents (collection, is_published);

CREATE TABLE IF NOT EXISTS auth_accounts (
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
);

CREATE INDEX IF NOT EXISTS idx_auth_accounts_role ON auth_accounts (role);

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_id ON auth_sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires_at ON auth_sessions (expires_at);

CREATE TABLE IF NOT EXISTS auth_login_attempts (
  email TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL,
  locked_until INTEGER,
  updated_at INTEGER NOT NULL
);
