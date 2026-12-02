import { database } from "./pg.js";
import { db as redisDb } from "./db.js";

// ============================================================================
// SITE KEYS — PostgreSQL persistent, with Redis caching
// ============================================================================

export const SiteKeyRepository = {
  async create(siteKey, config, jwtSecret, name) {
    const result = await database.query(
      `INSERT INTO site_keys (site_key, config, jwt_secret, name)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [siteKey, JSON.stringify(config), jwtSecret, name]
    );
    
    // Invalidate Redis cache
    await redisDb.del(`key:${siteKey}`);
    
    return result.rows[0];
  },

  async getByKey(siteKey) {
    const result = await database.query(
      `SELECT * FROM site_keys WHERE site_key = $1 AND deleted_at IS NULL`,
      [siteKey]
    );
    
    if (result.rows.length === 0) return null;
    
    const row = result.rows[0];
    return {
      siteKey: row.site_key,
      config: typeof row.config === "string" ? JSON.parse(row.config) : row.config,
      jwtSecret: row.jwt_secret,
      name: row.name,
      createdAt: row.created_at,
    };
  },

  async getAll() {
    const result = await database.query(
      `SELECT * FROM site_keys WHERE deleted_at IS NULL ORDER BY created_at DESC`
    );
    
    return result.rows.map((row) => ({
      siteKey: row.site_key,
      config: typeof row.config === "string" ? JSON.parse(row.config) : row.config,
      jwtSecret: row.jwt_secret,
      name: row.name,
      createdAt: row.created_at,
    }));
  },

  async update(siteKey, updates) {
    const fields = [];
    const values = [];
    let paramCount = 1;

    if (updates.name !== undefined) {
      fields.push(`name = $${paramCount++}`);
      values.push(updates.name);
    }
    if (updates.config !== undefined) {
      fields.push(`config = $${paramCount++}`);
      values.push(JSON.stringify(updates.config));
    }

    if (fields.length === 0) return null;

    fields.push(`updated_at = CURRENT_TIMESTAMP`);
    values.push(siteKey);

    const result = await database.query(
      `UPDATE site_keys SET ${fields.join(", ")} WHERE site_key = $${paramCount} RETURNING *`,
      values
    );

    // Invalidate Redis cache
    await redisDb.del(`key:${siteKey}`);

    return result.rows[0] || null;
  },

  async delete(siteKey) {
    await database.query(
      `UPDATE site_keys SET deleted_at = CURRENT_TIMESTAMP WHERE site_key = $1`,
      [siteKey]
    );

    // Invalidate Redis cache and metrics
    await Promise.all([
      redisDb.del(`key:${siteKey}`),
      redisDb.del(`metrics:verified:${siteKey}`),
      redisDb.del(`metrics:failed:${siteKey}`),
      redisDb.del(`metrics:ratelimited:${siteKey}`),
      redisDb.del(`metrics:latency_sum:${siteKey}`),
      redisDb.del(`metrics:latency_count:${siteKey}`),
      redisDb.del(`metrics:country:${siteKey}`),
      redisDb.del(`metrics:asn:${siteKey}`),
      redisDb.del(`metrics:platform:${siteKey}`),
      redisDb.del(`metrics:os:${siteKey}`),
      redisDb.del(`blocked:${siteKey}`),
    ]);
  },
};

// ============================================================================
// API KEYS — PostgreSQL persistent
// ============================================================================

export const ApiKeyRepository = {
  async create(apiKeyId, apiKeyValue, tokenHash, name, siteKeys, readonly) {
    const result = await database.query(
      `INSERT INTO api_keys (api_key_id, api_key_value, token_hash, name, site_keys, readonly)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [apiKeyId, apiKeyValue, tokenHash, name, siteKeys ? JSON.stringify(siteKeys) : null, readonly || false]
    );

    // Invalidate Redis cache
    await redisDb.del(`apikey:${apiKeyId}`);

    return result.rows[0];
  },

  async getById(apiKeyId) {
    const result = await database.query(
      `SELECT * FROM api_keys WHERE api_key_id = $1 AND deleted_at IS NULL`,
      [apiKeyId]
    );

    if (result.rows.length === 0) return null;

    const row = result.rows[0];
    return {
      id: row.api_key_id,
      name: row.name,
      created: row.created_at.getTime(),
      siteKeys: row.site_keys ? JSON.parse(row.site_keys) : null,
      readonly: row.readonly,
      tokenHash: row.token_hash,
    };
  },

  async getAll() {
    const result = await database.query(
      `SELECT * FROM api_keys WHERE deleted_at IS NULL ORDER BY created_at DESC`
    );

    return result.rows.map((row) => ({
      id: row.api_key_id,
      name: row.name,
      created: row.created_at.getTime(),
      siteKeys: row.site_keys ? JSON.parse(row.site_keys) : null,
      readonly: row.readonly,
    }));
  },

  async delete(apiKeyId) {
    await database.query(
      `UPDATE api_keys SET deleted_at = CURRENT_TIMESTAMP WHERE api_key_id = $1`,
      [apiKeyId]
    );

    // Invalidate Redis cache
    await redisDb.del(`apikey:${apiKeyId}`);
  },
};

// ============================================================================
// SETTINGS — PostgreSQL persistent
// ============================================================================

export const SettingsRepository = {
  async set(key, value) {
    await database.query(
      `INSERT INTO settings (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = CURRENT_TIMESTAMP`,
      [key, JSON.stringify(value)]
    );

    // Invalidate Redis cache
    await redisDb.del(`settings:${key}`);
  },

  async get(key) {
    const result = await database.query(
      `SELECT value FROM settings WHERE key = $1`,
      [key]
    );

    if (result.rows.length === 0) return null;

    const value = result.rows[0].value;
    return typeof value === "string" ? JSON.parse(value) : value;
  },

  async getAll() {
    const result = await database.query(`SELECT key, value FROM settings`);

    const settings = {};
    for (const row of result.rows) {
      const value = row.value;
      settings[row.key] = typeof value === "string" ? JSON.parse(value) : value;
    }
    return settings;
  },
};
