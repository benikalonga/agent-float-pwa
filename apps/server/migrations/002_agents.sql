-- Agent network & float management. Customers are referenced only by opaque wallet tokens.

CREATE TABLE IF NOT EXISTS agent_tiers (
  tier VARCHAR(16) NOT NULL PRIMARY KEY,
  max_per_txn BIGINT NOT NULL,
  daily_volume BIGINT NOT NULL,
  min_float BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS agents (
  code VARCHAR(32) NOT NULL PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  tier VARCHAR(16) NOT NULL,
  region_code VARCHAR(32) NOT NULL,
  currency CHAR(3) NOT NULL,
  float_balance BIGINT NOT NULL DEFAULT 0,
  cash_balance BIGINT NOT NULL DEFAULT 0,
  commission_accrued BIGINT NOT NULL DEFAULT 0,
  status ENUM('ACTIVE', 'SUSPENDED') NOT NULL DEFAULT 'ACTIVE',
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_agent_tier FOREIGN KEY (tier) REFERENCES agent_tiers (tier),
  CONSTRAINT chk_agent_float CHECK (float_balance >= 0),
  CONSTRAINT chk_agent_cash CHECK (cash_balance >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS fee_tiers (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  currency CHAR(3) NOT NULL,
  txn_type ENUM('CASH_IN', 'CASH_OUT') NOT NULL,
  min_amount BIGINT NOT NULL,
  max_amount BIGINT NOT NULL,
  fee BIGINT NOT NULL,
  commission_bps INT NOT NULL,
  KEY idx_fee_lookup (currency, txn_type, min_amount)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS agent_transactions (
  id CHAR(36) NOT NULL PRIMARY KEY,
  agent_code VARCHAR(32) NOT NULL,
  txn_type ENUM('CASH_IN', 'CASH_OUT', 'FLOAT_TOPUP', 'FLOAT_RETURN') NOT NULL,
  amount BIGINT NOT NULL,
  fee BIGINT NOT NULL DEFAULT 0,
  commission BIGINT NOT NULL DEFAULT 0,
  currency CHAR(3) NOT NULL,
  wallet_ref VARCHAR(32) NULL,
  float_after BIGINT NOT NULL,
  cash_after BIGINT NOT NULL,
  captured_at DATETIME(3) NOT NULL,
  posted_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  business_date DATE NOT NULL,
  device_id VARCHAR(64) NOT NULL,
  operator_id VARCHAR(64) NOT NULL,
  KEY idx_txn_agent_date (agent_code, business_date),
  CONSTRAINT fk_txn_agent FOREIGN KEY (agent_code) REFERENCES agents (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS day_closures (
  id CHAR(36) NOT NULL PRIMARY KEY,
  agent_code VARCHAR(32) NOT NULL,
  business_date DATE NOT NULL,
  expected_cash BIGINT NOT NULL,
  counted_cash BIGINT NOT NULL,
  variance BIGINT NOT NULL,
  closure_status ENUM('BALANCED', 'SHORT', 'OVER') NOT NULL,
  denominations JSON NOT NULL,
  note VARCHAR(200) NULL,
  closed_by VARCHAR(64) NOT NULL,
  closed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_closure_day (agent_code, business_date),
  CONSTRAINT fk_closure_agent FOREIGN KEY (agent_code) REFERENCES agents (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
