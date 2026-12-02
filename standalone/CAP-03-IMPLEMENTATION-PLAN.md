# CAP-03 Implementation Plan — PostgreSQL Integration

## Phase 1: Foundation (✅ Complete)
- [x] Create `pg.js` — PostgreSQL connection pool and migration runner
- [x] Create `repository.js` — SiteKeyRepository, ApiKeyRepository, SettingsRepository
- [x] Create migrations/001_initial_schema.sql — Database schema
- [x] Update package.json — Add `pg` package
- [x] Update index.js — Initialize database on startup
- [x] Add imports to server.js — Repository layer imports

## Phase 2: Endpoint Refactoring (IN PROGRESS)

### Endpoints to Update:

#### GET /keys
- **Current**: Reads from Redis `smembers("keys")` → `hmget(key:...)`
- **New**: Use `SiteKeyRepository.getAll()` with metrics from Redis
- **Change**: Replace `db.smembers()` and `db.hmget()` calls

#### POST /keys
- **Current**: Writes to Redis `hmset()` and `sadd()`
- **New**: Use `SiteKeyRepository.create()`
- **Change**: Replace db.hmset/sadd with repository method

#### GET /keys/:siteKey
- **Current**: Reads from Redis `hgetall(key:...)`
- **New**: Use `SiteKeyRepository.getByKey()`
- **Change**: Fetch from PostgreSQL, metrics from Redis

#### PUT /keys/:siteKey
- **Current**: Updates Redis `hmset()` with partial fields
- **New**: Use `SiteKeyRepository.update()`
- **Change**: Replace db.hmset with repository method

#### DELETE /keys/:siteKey
- **Current**: Deletes from Redis
- **New**: Use `SiteKeyRepository.delete()` (soft delete in PostgreSQL)
- **Change**: Replace db.del calls

#### POST /apikeys
- **Current**: Writes to Redis `hmset()` and `sadd()`
- **New**: Use `ApiKeyRepository.create()`
- **Change**: Replace Redis operations

#### GET /apikeys
- **Current**: Reads from Redis `smembers("apikeys")`
- **New**: Use `ApiKeyRepository.getAll()`
- **Change**: Fetch from PostgreSQL

#### DELETE /apikeys/:id
- **Current**: Deletes from Redis
- **New**: Use `ApiKeyRepository.delete()`
- **Change**: Soft delete in PostgreSQL

### Data to Keep in Redis:
- Metrics (hincrby operations) — no changes
- Sessions — no changes
- Blocked IPs — no changes
- In-memory caches — no changes

## Phase 3: Error Handling & Fallback
- If DATABASE_URL is not set, continue with Redis-only mode
- If PostgreSQL fails to connect, warn but continue
- Add error handling to repository methods

## Phase 4: Testing & Validation
- Test site key creation (POST /keys)
- Test site key listing (GET /keys)
- Test site key retrieval (GET /keys/:siteKey)
- Test site key update (PUT /keys/:siteKey)
- Test site key deletion (DELETE /keys/:siteKey)
- Test API key operations
- Test metrics still work in Redis
- Verify graceful fallback when no DATABASE_URL

## Phase 5: Migration from Existing Redis
- Export existing site keys from Redis
- Import into PostgreSQL
- Validate data integrity
- Support rollback if needed

---

## Implementation Strategy

### Step 1: Refactor GET /keys
Replace Redis smembers + hmget loop with repository getAll()

### Step 2: Refactor POST /keys
Replace Redis hmset/sadd with repository create()

### Step 3: Refactor GET /keys/:siteKey
Replace Redis hgetall with repository getByKey()

### Step 4: Refactor PUT /keys/:siteKey
Replace Redis hmset with repository update()

### Step 5: Refactor DELETE /keys/:siteKey
Replace Redis del with repository delete()

### Step 6: API Keys
Apply same pattern to API key endpoints

### Step 7: Testing
Run full integration tests to verify:
- All CRUD operations work
- Metrics still work in Redis
- Sessions still work
- Error handling is correct
- Graceful degradation if no DATABASE_URL

---

## Critical Notes

1. **Bearer Token Format**: Still stored in Redis (sessions), not changing
2. **Metrics**: All stay in Redis, no PostgreSQL migration
3. **Sessions**: Continue to use Redis
4. **Blocked IPs**: Continue to use Redis
5. **Cache Invalidation**: Repository methods clear Redis caches automatically
6. **Error Handling**: All database errors should return proper HTTP status codes
7. **Backward Compatibility**: Must work with existing Redis-only deployments

---

## Database Schema

```sql
-- site_keys table
id (PK) | site_key (UNIQUE) | config (JSONB) | jwt_secret | name | created_at | updated_at | deleted_at

-- api_keys table
id (PK) | api_key_id (UNIQUE) | api_key_value | site_key_id (FK) | name | created_at | updated_at | deleted_at

-- settings table
id (PK) | key (UNIQUE) | value (JSONB) | created_at | updated_at
```

---

## Success Criteria

✅ All endpoints respond without 500 errors
✅ Site keys persisted to PostgreSQL
✅ API keys persisted to PostgreSQL
✅ Metrics still work in Redis
✅ Sessions still work
✅ Graceful fallback when DATABASE_URL not set
✅ Full integration test passing
✅ No data loss during migration
