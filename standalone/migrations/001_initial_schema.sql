-- CAP-03 PostgreSQL Initial Schema
-- Created: 2026-11-03
-- Purpose: Persistent storage for site keys, API keys, and settings

CREATE TABLE IF NOT EXISTS site_keys (
  id SERIAL PRIMARY KEY,
  site_key VARCHAR(255) UNIQUE NOT NULL,
  config JSONB NOT NULL,
  jwt_secret VARCHAR(255) NOT NULL,
  name VARCHAR(255),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  deleted_at TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_site_keys_site_key ON site_keys(site_key) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_site_keys_created_at ON site_keys(created_at);

CREATE TABLE IF NOT EXISTS api_keys (
  id SERIAL PRIMARY KEY,
  api_key_id VARCHAR(255) UNIQUE NOT NULL,
  api_key_value VARCHAR(512) NOT NULL,
  token_hash VARCHAR(255) NOT NULL,
  site_key_id INT REFERENCES site_keys(id) ON DELETE CASCADE,
  site_keys JSONB,
  readonly BOOLEAN DEFAULT FALSE,
  name VARCHAR(255),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  deleted_at TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_api_keys_api_key_id ON api_keys(api_key_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_api_keys_site_key_id ON api_keys(site_key_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS settings (
  id SERIAL PRIMARY KEY,
  key VARCHAR(255) UNIQUE NOT NULL,
  value JSONB NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_settings_key ON settings(key);

-- Migration metadata table
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INT PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
