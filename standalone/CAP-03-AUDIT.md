# CAP-03 Audit — Current Storage Strategy

## Current Database Layer (Redis-only)

### Persistent Data (Must migrate to PostgreSQL)

**1. Site Keys** (`key:{siteKey}` hash)
- `config` (JSON): Protocol, difficulty, challenge count, etc.
- `jwtSecret`: JWT signing secret
- `name`: Display name
- `created`: Timestamp
- Indexed by: Set `keys` (all active site keys)

**2. API Keys** (`apikey:{id}` hash)
- `key`: The actual API key value
- `siteKey`: Associated site key
- `name`: Display name
- `created`: Timestamp
- Indexed by: Set `apikeys` (all active API key IDs)

**3. Global Settings** (String keys, JSON values)
- `settings:headers`: CORS headers configuration
- `settings:ratelimit`: Rate limiting configuration
- `settings:cors`: CORS origins configuration
- `settings:filtering`: Filtering/blocking configuration

---

## Ephemeral Data (Retain in Redis with TTLs)

**1. Metrics** (Hash `metrics:{siteKey}:*`)
- `metrics:verified:{siteKey}`: Verified challenges (bucket-based counts)
- `metrics:failed:{siteKey}`: Failed challenges (bucket-based counts)
- `metrics:ratelimited:{siteKey}`: Rate-limited requests (bucket-based counts)
- `metrics:latency_sum:{siteKey}`: Total latency per bucket
- `metrics:latency_count:{siteKey}`: Challenge count per bucket
- `metrics:country:{siteKey}`: Country-based metrics
- `metrics:asn:{siteKey}`: ASN-based metrics
- `metrics:platform:{siteKey}`: Platform metrics
- `metrics:os:{siteKey}`: OS metrics
- TTL: None (or configurable)

**2. Sessions** (String `session:{hash}`)
- JSON payload with session data
- Indexed by: Set `sessions` (all active hashes)
- Used in: Auth flow, admin access

**3. Blocked IPs** (Hash `blocked:{siteKey}`)
- Key: IP address
- Value: Expiration timestamp
- TTL: Expiration handled via HDEL after timestamp check

**4. Challenge State** (if any)
- Transient data related to in-flight CAPTCHA challenges
- Better kept ephemeral

---

## PostgreSQL Tables to Create

1. `site_keys` - Site key configuration and metadata
2. `api_keys` - API key credentials and bindings
3. `settings` - Global system settings (headers, ratelimit, cors, filtering)
4. Indexes on all frequently-queried fields

---

## Redis Responsibilities Retained

- All metrics and counters (ephemeral)
- Session storage (ephemeral)
- Blocked IP tracking (ephemeral)
- Challenge state (ephemeral)
- Cache layers (in-memory session/key caches)

---

## Environment Variables to Add

```bash
DATABASE_URL=postgresql://user:password@localhost:5432/cap
DATABASE_POOL_SIZE=10
DATABASE_SSL=false
POSTGRES_MIGRATIONS_PATH=./migrations
```

---

## Migration Strategy

1. Create PostgreSQL connection layer (pg package)
2. Create versioned migration files (001_initial_schema.sql)
3. Refactor data access layer to support dual-write during transition
4. Migrate existing Redis data to PostgreSQL
5. Switch read operations to PostgreSQL
6. Validate all CRUD operations
7. Clean up migration code

---

## Validation Checkpoints

- [ ] PostgreSQL starts and migrations run
- [ ] Site keys can be created and read
- [ ] API keys can be created and read
- [ ] Settings can be saved and retrieved
- [ ] Metrics still work in Redis
- [ ] Sessions still work in Redis
- [ ] CAPTCHA challenge flow works end-to-end
- [ ] Clean restart with PostgreSQL initialization
- [ ] Blocked IPs still work (Redis)
