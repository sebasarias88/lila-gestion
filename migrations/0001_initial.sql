-- Lila Gestión: first schema.
-- Every business record keeps its full JSON in `data` (the same shape as src/lib/types.ts);
-- the other columns are copies used to filter and sort. Stock lives apart so it changes atomically.

CREATE TABLE products (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT '',
  branch TEXT,
  status TEXT,
  ref TEXT,
  data TEXT NOT NULL
);
CREATE INDEX products_at ON products (at);
CREATE INDEX products_ref ON products (ref);
CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT '',
  branch TEXT,
  status TEXT,
  ref TEXT,
  data TEXT NOT NULL
);
CREATE INDEX customers_at ON customers (at);
CREATE INDEX customers_ref ON customers (ref);
CREATE TABLE sales (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT '',
  branch TEXT,
  status TEXT,
  ref TEXT,
  data TEXT NOT NULL
);
CREATE INDEX sales_at ON sales (at);
CREATE INDEX sales_ref ON sales (ref);
CREATE TABLE quotes (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT '',
  branch TEXT,
  status TEXT,
  ref TEXT,
  data TEXT NOT NULL
);
CREATE INDEX quotes_at ON quotes (at);
CREATE INDEX quotes_ref ON quotes (ref);
CREATE TABLE transfers (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT '',
  branch TEXT,
  status TEXT,
  ref TEXT,
  data TEXT NOT NULL
);
CREATE INDEX transfers_at ON transfers (at);
CREATE INDEX transfers_ref ON transfers (ref);
CREATE TABLE purchases (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT '',
  branch TEXT,
  status TEXT,
  ref TEXT,
  data TEXT NOT NULL
);
CREATE INDEX purchases_at ON purchases (at);
CREATE INDEX purchases_ref ON purchases (ref);
CREATE TABLE expenses (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT '',
  branch TEXT,
  status TEXT,
  ref TEXT,
  data TEXT NOT NULL
);
CREATE INDEX expenses_at ON expenses (at);
CREATE INDEX expenses_ref ON expenses (ref);
CREATE TABLE receivables (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT '',
  branch TEXT,
  status TEXT,
  ref TEXT,
  data TEXT NOT NULL
);
CREATE INDEX receivables_at ON receivables (at);
CREATE INDEX receivables_ref ON receivables (ref);
CREATE TABLE credit_movements (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT '',
  branch TEXT,
  status TEXT,
  ref TEXT,
  data TEXT NOT NULL
);
CREATE INDEX credit_movements_at ON credit_movements (at);
CREATE INDEX credit_movements_ref ON credit_movements (ref);
CREATE TABLE kardex (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT '',
  branch TEXT,
  status TEXT,
  ref TEXT,
  data TEXT NOT NULL
);
CREATE INDEX kardex_at ON kardex (at);
CREATE INDEX kardex_ref ON kardex (ref);
CREATE TABLE cash_sessions (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT '',
  branch TEXT,
  status TEXT,
  ref TEXT,
  data TEXT NOT NULL
);
CREATE INDEX cash_sessions_at ON cash_sessions (at);
CREATE INDEX cash_sessions_ref ON cash_sessions (ref);
CREATE TABLE collections (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT '',
  branch TEXT,
  status TEXT,
  ref TEXT,
  data TEXT NOT NULL
);
CREATE INDEX collections_at ON collections (at);
CREATE INDEX collections_ref ON collections (ref);
CREATE TABLE audit (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT '',
  branch TEXT,
  status TEXT,
  ref TEXT,
  data TEXT NOT NULL
);
CREATE INDEX audit_at ON audit (at);
CREATE INDEX audit_ref ON audit (ref);
CREATE TABLE drawer_openings (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT '',
  branch TEXT,
  status TEXT,
  ref TEXT,
  data TEXT NOT NULL
);
CREATE INDEX drawer_openings_at ON drawer_openings (at);
CREATE INDEX drawer_openings_ref ON drawer_openings (ref);
CREATE TABLE web_orders (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT '',
  branch TEXT,
  status TEXT,
  ref TEXT,
  data TEXT NOT NULL
);
CREATE INDEX web_orders_at ON web_orders (at);
CREATE INDEX web_orders_ref ON web_orders (ref);
CREATE TABLE counts (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT '',
  branch TEXT,
  status TEXT,
  ref TEXT,
  data TEXT NOT NULL
);
CREATE INDEX counts_at ON counts (at);
CREATE INDEX counts_ref ON counts (ref);
CREATE TABLE bank_lines (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT '',
  branch TEXT,
  status TEXT,
  ref TEXT,
  data TEXT NOT NULL
);
CREATE INDEX bank_lines_at ON bank_lines (at);
CREATE INDEX bank_lines_ref ON bank_lines (ref);
CREATE TABLE employees (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT '',
  branch TEXT,
  status TEXT,
  ref TEXT,
  data TEXT NOT NULL
);
CREATE INDEX employees_at ON employees (at);
CREATE INDEX employees_ref ON employees (ref);
CREATE TABLE payroll_runs (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT '',
  branch TEXT,
  status TEXT,
  ref TEXT,
  data TEXT NOT NULL
);
CREATE INDEX payroll_runs_at ON payroll_runs (at);
CREATE INDEX payroll_runs_ref ON payroll_runs (ref);

-- Units per variant and branch. Changed only with `qty = qty + ?` so two sales never overwrite each other.
CREATE TABLE stock (
  variant_id TEXT NOT NULL,
  branch TEXT NOT NULL,
  qty INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (variant_id, branch)
);

-- Every barcode belongs to one variant only.
CREATE TABLE barcodes (
  code TEXT PRIMARY KEY,
  variant_id TEXT NOT NULL
);
CREATE INDEX barcodes_variant ON barcodes (variant_id);

-- Owner-editable settings: accounts, payment methods, branches, invoicing.
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  data TEXT NOT NULL
);

-- Document numbers (POS, invoice, credit note, quotes...).
CREATE TABLE counters (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  password_hash TEXT,
  pin_hash TEXT,
  role TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  data TEXT NOT NULL
);

-- One row per device that signed in with email and password. The person selling on it
-- (active_user_id) changes with their PIN.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  active_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  failed_pins INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  -- The owner typed her PIN on this device to authorize one sensitive action (return, discount).
  approved_by TEXT,
  approved_until TEXT
);
