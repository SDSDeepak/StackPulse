-- ============================================================
--  StackPulse — Production PostgreSQL Schema (PostgreSQL 14+)
-- ============================================================
CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS citext;     -- case-insensitive emails

-- ---------- Shoppers & PulseCredits ----------
CREATE TABLE users (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  anon_token_hash  CHAR(64) UNIQUE,                    -- SHA-256 of the sp_uid cookie
  email            CITEXT UNIQUE,                      -- optional, after sign-up
  phone            VARCHAR(15) UNIQUE,
  display_name     VARCHAR(80),
  city             VARCHAR(40),
  pulse_credits    INTEGER NOT NULL DEFAULT 30 CHECK (pulse_credits >= 0),
  pending_credits  INTEGER NOT NULL DEFAULT 0 CHECK (pending_credits >= 0),
  is_banned        BOOLEAN NOT NULL DEFAULT FALSE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at     TIMESTAMPTZ
);

CREATE TABLE credit_ledger (                          -- auditable credit movements
  id          BIGSERIAL PRIMARY KEY,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  delta       INTEGER NOT NULL,
  reason      VARCHAR(40) NOT NULL CHECK (reason IN ('signup_bonus','scratch_spend','deposit_reward','admin_adjust','refund')),
  ref_id      UUID,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_ledger_user ON credit_ledger(user_id, created_at DESC);

-- ---------- Merchants / cashback stores ----------
CREATE TABLE merchants (
  id              VARCHAR(32) PRIMARY KEY,              -- 'amazon', 'flipkart' …
  name            VARCHAR(80) NOT NULL,
  domain          VARCHAR(120) NOT NULL,
  affiliate_network VARCHAR(20) NOT NULL CHECK (affiliate_network IN ('amazon','cuelinks','direct')),
  cashback_label  VARCHAR(60),                          -- 'Up to 13% Cashback'
  cashback_max_pct NUMERIC(5,2),
  brand_color     CHAR(7),
  logo_url        TEXT,
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order      SMALLINT NOT NULL DEFAULT 100,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- Deals (3-layer smart stack) ----------
CREATE TABLE deals (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug              VARCHAR(80) NOT NULL UNIQUE,         -- used by /go/:slug
  title             VARCHAR(160) NOT NULL,
  merchant_id       VARCHAR(32) NOT NULL REFERENCES merchants(id),
  category          VARCHAR(30) NOT NULL CHECK (category IN ('Electronics','Fashion','Footwear','Watches','Beauty','Home','Grocery')),
  asin              VARCHAR(20),
  sku               VARCHAR(60),
  merchant_url      TEXT NOT NULL,                       -- PRIVATE: never sent to the storefront
  image_url         TEXT,
  mrp_paise         BIGINT NOT NULL CHECK (mrp_paise > 0),
  sale_price_paise  BIGINT NOT NULL CHECK (sale_price_paise > 0 AND sale_price_paise <= mrp_paise),
  bank_offer_label  VARCHAR(60),
  bank_offer_paise  BIGINT NOT NULL DEFAULT 0 CHECK (bank_offer_paise >= 0),
  scratch_match_paise BIGINT NOT NULL DEFAULT 0 CHECK (scratch_match_paise >= 0),
  net_price_paise   BIGINT GENERATED ALWAYS AS (GREATEST(0, sale_price_paise - bank_offer_paise - scratch_match_paise)) STORED,
  discount_pct      SMALLINT GENERATED ALWAYS AS (((mrp_paise - sale_price_paise) * 100 / mrp_paise)::SMALLINT) STORED,
  coupon_code       VARCHAR(40),
  heat              INTEGER NOT NULL DEFAULT 1,
  success_rate      SMALLINT NOT NULL DEFAULT 100 CHECK (success_rate BETWEEN 0 AND 100),
  used_today        INTEGER NOT NULL DEFAULT 0,
  outbound_clicks   BIGINT NOT NULL DEFAULT 0,
  status            VARCHAR(12) NOT NULL DEFAULT 'live' CHECK (status IN ('draft','live','expired','deleted')),
  source            VARCHAR(20) NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','pipeline','api')),
  telegram_msg_id   BIGINT,
  expires_at        TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Dedupe live deals by ASIN / SKU (deal_pipeline.js relies on this)
CREATE UNIQUE INDEX uq_deals_live_asin ON deals(asin) WHERE asin IS NOT NULL AND status = 'live';
CREATE UNIQUE INDEX uq_deals_live_sku  ON deals(merchant_id, sku) WHERE sku IS NOT NULL AND status = 'live';
CREATE INDEX idx_deals_feed  ON deals(status, created_at DESC);
CREATE INDEX idx_deals_hot   ON deals(status, heat DESC);
CREATE INDEX idx_deals_merchant_cat ON deals(merchant_id, category) WHERE status = 'live';

CREATE TABLE deal_votes (
  deal_id    UUID NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (deal_id, user_id)
);

-- ---------- P2P Scratch-Reward Exchange ----------
CREATE TABLE scratch_vouchers (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  issuer_app       VARCHAR(20) NOT NULL CHECK (issuer_app IN ('Google Pay','PhonePe','CRED','Paytm')),
  offer_title      VARCHAR(80) NOT NULL,
  value_paise      BIGINT NOT NULL DEFAULT 0 CHECK (value_paise >= 0),
  code_sha256      CHAR(64) NOT NULL UNIQUE,             -- SHA-256(UPPERCASE(TRIM(code))) → 409 on duplicate
  code_aes256_enc  TEXT NOT NULL,                        -- AES-256-GCM: base64(iv).base64(tag).base64(ciphertext)
  key_version      SMALLINT NOT NULL DEFAULT 1,          -- supports key rotation
  status           VARCHAR(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','expired')),
  depositor_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  claimed_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  claimed_at       TIMESTAMPTZ,
  moderated_by     VARCHAR(60),
  moderated_at     TIMESTAMPTZ,
  expires_at       TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (claimed_by IS NULL OR claimed_by <> depositor_id)
);
CREATE INDEX idx_vouchers_vault ON scratch_vouchers(status, created_at DESC) WHERE claimed_by IS NULL;

-- ---------- Hyperlocal city vouchers ----------
CREATE TABLE local_deals (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  city          VARCHAR(30) NOT NULL CHECK (city IN ('Delhi-NCR','Mumbai','Bengaluru','Hyderabad','Pune')),
  mood          VARCHAR(30) NOT NULL CHECK (mood IN ('Foodie & Buffets','Party Mode','Relax & Spa','Fun & Games','Instant Gift Cards')),
  title         VARCHAR(120) NOT NULL,
  venue         VARCHAR(120) NOT NULL,
  neighbourhood VARCHAR(80),
  rating        NUMERIC(2,1) CHECK (rating BETWEEN 0 AND 5),
  bought_count  INTEGER NOT NULL DEFAULT 0,
  mrp_paise     BIGINT NOT NULL,
  price_paise   BIGINT NOT NULL CHECK (price_paise <= mrp_paise),
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_local_city_mood ON local_deals(city, mood) WHERE is_active;

-- ---------- B2B Brand Sponsorship CRM ----------
CREATE TABLE crm_brand_leads (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_name      VARCHAR(80) NOT NULL,
  contact_name    VARCHAR(80),
  contact_email   VARCHAR(120),
  contact_phone   VARCHAR(20),
  linkedin_url    TEXT,
  tier            VARCHAR(30) NOT NULL DEFAULT 'Launchpad Boost'
                  CHECK (tier IN ('Launchpad Boost','Growth Scratch Scale','Enterprise Hybrid')),
  stage           VARCHAR(20) NOT NULL DEFAULT 'Prospect'
                  CHECK (stage IN ('Prospect','Contacted','Demo Booked','Proposal Sent','Negotiation','Won','Lost')),
  monthly_value_inr INTEGER NOT NULL DEFAULT 14999,
  cps_pct         NUMERIC(4,2) DEFAULT 0,               -- Enterprise Hybrid: 10% CPS
  click_match_keyword VARCHAR(40),                      -- links /go/ clicks to this brand
  attributed_clicks BIGINT NOT NULL DEFAULT 0,
  notes           TEXT,
  next_action_at  TIMESTAMPTZ,
  lost_reason     VARCHAR(120),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_crm_stage ON crm_brand_leads(stage);

-- ---------- Outbound /go/:slug telemetry ----------
CREATE TABLE click_telemetry (
  id           BIGSERIAL PRIMARY KEY,
  deal_id      UUID REFERENCES deals(id) ON DELETE SET NULL,
  slug         VARCHAR(80) NOT NULL,
  merchant_id  VARCHAR(32),
  category     VARCHAR(30),
  user_id      UUID REFERENCES users(id) ON DELETE SET NULL,
  crm_lead_id  UUID REFERENCES crm_brand_leads(id) ON DELETE SET NULL,
  referer      VARCHAR(200),
  user_agent   VARCHAR(160),
  ip_hash      CHAR(64),                                 -- SHA-256(ip + daily salt); never store raw IPs
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_clicks_time     ON click_telemetry(created_at DESC);
CREATE INDEX idx_clicks_deal     ON click_telemetry(deal_id, created_at DESC);
CREATE INDEX idx_clicks_merchant ON click_telemetry(merchant_id, created_at DESC);

-- keep updated_at fresh
CREATE OR REPLACE FUNCTION touch_updated_at() RETURNS trigger AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$ LANGUAGE plpgsql;
CREATE TRIGGER trg_deals_touch BEFORE UPDATE ON deals FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER trg_crm_touch   BEFORE UPDATE ON crm_brand_leads FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
