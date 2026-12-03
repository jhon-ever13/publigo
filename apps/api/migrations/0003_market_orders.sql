ALTER TABLE ads ADD COLUMN closed_by_owner INTEGER NOT NULL DEFAULT 0
  CHECK (closed_by_owner = 0 OR status = 'expired');
ALTER TABLE ads ADD COLUMN sold INTEGER NOT NULL DEFAULT 0
  CHECK (sold = 0 OR (type='offer' AND closed_by_owner=1));

CREATE TABLE market_orders (
  id TEXT PRIMARY KEY,
  ad_id TEXT NOT NULL REFERENCES ads(id) ON DELETE CASCADE,
  buyer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('purchase','service')),
  method TEXT NOT NULL CHECK (method IN ('agency','meet','service')),
  details TEXT NOT NULL,
  delivery_note TEXT NOT NULL DEFAULT '',
  amount_pen REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN
    ('pending','unpaid','accepted','rejected','cancelled','completed')),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX market_order_open ON market_orders(ad_id,buyer_id)
  WHERE status IN ('pending','unpaid','accepted');
CREATE INDEX market_orders_buyer ON market_orders(buyer_id);
CREATE INDEX market_orders_ad ON market_orders(ad_id,status);

CREATE TRIGGER market_close_product AFTER UPDATE OF status ON market_orders
WHEN NEW.status = 'completed' AND OLD.status = 'accepted' AND NEW.kind = 'purchase'
BEGIN
  UPDATE ads SET status='expired', closed_by_owner=1, sold=1, updated_at=CURRENT_TIMESTAMP WHERE id=NEW.ad_id;
END;

CREATE TRIGGER market_close_requests AFTER UPDATE OF closed_by_owner ON ads
WHEN NEW.closed_by_owner=1 AND OLD.closed_by_owner=0
BEGIN
  UPDATE market_orders SET status='cancelled', updated_at=CURRENT_TIMESTAMP
    WHERE ad_id=NEW.id AND status IN ('pending','unpaid');
END;
