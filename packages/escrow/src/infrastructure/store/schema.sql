-- Text keys use the C collation so keyset order matches plain byte order everywhere.
CREATE TABLE IF NOT EXISTS __escrows (
  payment_id text COLLATE "C" PRIMARY KEY,
  state text NOT NULL,
  version int NOT NULL,
  buyer text NOT NULL,
  seller text NOT NULL,
  price bigint NOT NULL,
  asset text NOT NULL,
  schedule_id text,
  expires_at timestamptz,
  verdict jsonb,
  txs jsonb NOT NULL,
  log_pending bool NOT NULL,
  costed bool NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE __escrows ADD COLUMN IF NOT EXISTS pay_to text;
ALTER TABLE __escrows ADD COLUMN IF NOT EXISTS payout_tried_at timestamptz;
ALTER TABLE __escrows ADD COLUMN IF NOT EXISTS measured jsonb;
ALTER TABLE __escrows ADD COLUMN IF NOT EXISTS decision jsonb;
ALTER TABLE __escrows ADD COLUMN IF NOT EXISTS cap_reserved bool NOT NULL DEFAULT false;
-- Whether the verdict is counted in the seller's reputation. Rows from before the column came are
-- null until the UPDATE below: final ones count as done, so history is not replayed.
ALTER TABLE __escrows ADD COLUMN IF NOT EXISTS reputed bool;
ALTER TABLE __escrows ALTER COLUMN reputed SET DEFAULT false;
UPDATE __escrows SET reputed = state IN ('paid_out', 'refunded', 'refunded_late', 'refunded_direct', 'cancelled_by_agent') WHERE reputed IS NULL;
CREATE TABLE IF NOT EXISTS __seller_spend (
  seller text PRIMARY KEY,
  reserved bigint NOT NULL
);
-- The cap table came after escrows already paid out or mid payout, so they are counted here.
-- One statement marks the rows it adds, so a rerun adds nothing and a live claim, which marks
-- its own row, is never counted twice.
WITH marked AS (
  UPDATE __escrows SET cap_reserved = true
  WHERE NOT cap_reserved AND asset = 'HBAR' AND state IN ('cancelling', 'paid_out')
  RETURNING seller, price
)
INSERT INTO __seller_spend (seller, reserved)
SELECT seller, SUM(price) FROM marked GROUP BY seller
ON CONFLICT (seller) DO UPDATE SET reserved = __seller_spend.reserved + excluded.reserved;
CREATE INDEX IF NOT EXISTS __escrows_log_pending ON __escrows (updated_at) WHERE log_pending;
CREATE INDEX IF NOT EXISTS __escrows_created ON __escrows (created_at);
CREATE INDEX IF NOT EXISTS __escrows_state_updated ON __escrows (state, updated_at);
CREATE INDEX IF NOT EXISTS __escrows_uncosted ON __escrows (updated_at) WHERE NOT costed;
CREATE INDEX IF NOT EXISTS __escrows_unreputed ON __escrows (updated_at) WHERE reputed = false;
CREATE INDEX IF NOT EXISTS __escrows_unreceipted ON __escrows (updated_at) WHERE NOT (txs ? 'receipt');
CREATE TABLE IF NOT EXISTS __ledger (
  at timestamptz NOT NULL,
  payment_id text COLLATE "C" NOT NULL,
  kind text COLLATE "C" NOT NULL,
  payer text NOT NULL,
  amount bigint NOT NULL,
  tx_id text NOT NULL,
  PRIMARY KEY (payment_id, kind)
);
CREATE INDEX IF NOT EXISTS __ledger_at ON __ledger (at, payment_id, kind);
CREATE TABLE IF NOT EXISTS __reputation (
  seller text COLLATE "C" PRIMARY KEY,
  version int NOT NULL,
  record text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- The newest drift report, one row overwritten by each audit run.
CREATE TABLE IF NOT EXISTS __audit (
  id text PRIMARY KEY,
  at timestamptz NOT NULL,
  report jsonb NOT NULL
);
