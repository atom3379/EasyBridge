export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS webhook_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  source_event_id TEXT NOT NULL UNIQUE,
  reference_no TEXT,
  channel TEXT,
  donator_name TEXT,
  message TEXT,
  amount_minor INTEGER,
  currency TEXT,
  occurred_at TEXT,
  received_at TEXT NOT NULL,
  classification TEXT NOT NULL,
  classification_reason TEXT NOT NULL,
  processing_status TEXT NOT NULL,
  error_code TEXT,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_webhook_events_classification ON webhook_events(classification);
CREATE INDEX IF NOT EXISTS idx_webhook_events_received_at ON webhook_events(received_at);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT NOT NULL UNIQUE,
  identity_hash TEXT NOT NULL,
  identity_value TEXT,
  product_reference TEXT,
  total_amount_minor INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_orders_identity_hash ON orders(identity_hash);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id TEXT NOT NULL UNIQUE,
  order_id TEXT,
  amount_minor INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL,
  source_event_id TEXT,
  received_at TEXT NOT NULL,
  processed_at TEXT,
  FOREIGN KEY (order_id) REFERENCES orders(order_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_source_event
  ON transactions(source_event_id) WHERE source_event_id IS NOT NULL;
`;
