-- Suppliers, payments to suppliers, money moved between accounts and settlements with Addi/Sistecrédito.

CREATE TABLE suppliers (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT '',
  branch TEXT,
  status TEXT,
  ref TEXT,
  data TEXT NOT NULL
);
CREATE INDEX suppliers_at ON suppliers (at);
CREATE INDEX suppliers_ref ON suppliers (ref);

CREATE TABLE supplier_payments (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT '',
  branch TEXT,
  status TEXT,
  ref TEXT,
  data TEXT NOT NULL
);
CREATE INDEX supplier_payments_at ON supplier_payments (at);
CREATE INDEX supplier_payments_ref ON supplier_payments (ref);

CREATE TABLE money_moves (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT '',
  branch TEXT,
  status TEXT,
  ref TEXT,
  data TEXT NOT NULL
);
CREATE INDEX money_moves_at ON money_moves (at);
CREATE INDEX money_moves_ref ON money_moves (ref);

CREATE TABLE settlements (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL DEFAULT '',
  branch TEXT,
  status TEXT,
  ref TEXT,
  data TEXT NOT NULL
);
CREATE INDEX settlements_at ON settlements (at);
CREATE INDEX settlements_ref ON settlements (ref);
