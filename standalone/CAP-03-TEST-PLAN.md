# CAP-03 PostgreSQL Integration — Test Plan

## Pre-Flight Checks

### Environment Setup
- [ ] PostgreSQL server is running and accessible
- [ ] DATABASE_URL is set to a valid PostgreSQL connection string
- [ ] All npm dependencies installed (`npm ci` successful)
- [ ] Redis server is running and accessible

### Expected Setup
```bash
# Terminal 1: Start PostgreSQL (if using Docker)
docker run -d \
  --name postgres-cap \
  -e POSTGRES_DB=cap \
  -e POSTGRES_USER=postgres \
  -e POSTGRES_PASSWORD=postgres \
  -p 5432:5432 \
  postgres:15

# Terminal 2: Start Redis
redis-server

# Terminal 3: Start Cap server
cd e:\arison99\TENANT\cap\standalone
$env:DATABASE_URL="postgresql://postgres:postgres@localhost:5432/cap"
$env:SERVER_PORT=3001
$env:ADMIN_KEY="demo-admin-key-12-chars"
$env:DEMO_MODE="true"
npm run start
```

---

## Test Suite 1: Basic Connectivity

### Test 1.1: Server Starts Successfully
```bash
# Expectation: Server starts without errors
npm run start

# Verify:
# - "🧢 Cap running on http://0.0.0.0:3001" message appears
# - "[cap-pg] Database connected" message appears
# - "[cap-pg] Migration 001_initial_schema.sql executed successfully" message appears
# - "[cap-pg] Executing migration..." messages appear
```

### Test 1.2: PostgreSQL Connection
```bash
# Verify database is created and accessible
psql postgresql://postgres:postgres@localhost:5432/cap

# Check tables exist:
\dt
# Should show: site_keys, api_keys, settings, schema_migrations
```

### Test 1.3: Health Check Endpoint
```bash
curl http://localhost:3001/health
# Expected: 200 OK with Redis status
```

---

## Test Suite 2: Site Key CRUD Operations

### Test 2.1: Create Site Key
```bash
$response = Invoke-WebRequest -Method POST `
  -Uri "http://localhost:3001/keys" `
  -ContentType "application/json" `
  -Body '{"name":"Test Key 1","instrumentation":true}' `
  -Headers @{"Authorization"="Bearer $(([Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes('{\"token\":\"admin\",\"hash\":\"admin\"}'))))"}

# Expectations:
# - Status: 201 or 200
# - Response contains siteKey (10-char hex)
# - Response contains secretKey (sk-...)
# - Database should have 1 row in site_keys table

$siteKey = ($response.Content | ConvertFrom-Json).siteKey
```

### Test 2.2: Retrieve All Site Keys
```bash
curl http://localhost:3001/keys \
  -H "Authorization: Bearer $(([Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes('{\"token\":\"admin\",\"hash\":\"admin\"}'))))"

# Expectations:
# - Status: 200 OK
# - Array of site keys returned
# - Each key has: siteKey, name, created, solvesLast24h, difference
# - Number of keys matches database count
```

### Test 2.3: Retrieve Single Site Key
```bash
curl "http://localhost:3001/keys/$siteKey" \
  -H "Authorization: Bearer $(([Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes('{\"token\":\"admin\",\"hash\":\"admin\"}'))))"

# Expectations:
# - Status: 200 OK
# - Response contains key object with config
# - config includes: difficulty, challengeCount, protocol, etc.
# - jwtSecret is NOT exposed
```

### Test 2.4: Update Site Key Config
```bash
curl -X PUT "http://localhost:3001/keys/$siteKey/config" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $(([Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes('{\"token\":\"admin\",\"hash\":\"admin\"}'))))" \
  -d '{"name":"Updated Name","difficulty":5}'

# Expectations:
# - Status: 200 OK
# - Response: {"success":true}
# - Retrieve via GET should show updated name
# - Database updated_at timestamp should be recent
```

### Test 2.5: Rotate Secret
```bash
curl -X POST "http://localhost:3001/keys/$siteKey/rotate-secret" \
  -H "Authorization: Bearer $(([Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes('{\"token\":\"admin\",\"hash\":\"admin\"}'))))"

# Expectations:
# - Status: 200 OK
# - Response contains new secretKey (different from original)
# - Old secret no longer works for authentication
```

### Test 2.6: Delete Site Key
```bash
curl -X DELETE "http://localhost:3001/keys/$siteKey" \
  -H "Authorization: Bearer $(([Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes('{\"token\":\"admin\",\"hash\":\"admin\"}'))))"

# Expectations:
# - Status: 200 OK
# - Response: {"success":true}
# - GET /keys should not include this key
# - Database should have deleted_at timestamp set
# - Metrics for this key should still be accessible
```

### Test 2.7: Retrieve Deleted Key (Should Fail)
```bash
curl "http://localhost:3001/keys/$siteKey" \
  -H "Authorization: Bearer $(([Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes('{\"token\":\"admin\",\"hash\":\"admin\"}'))))"

# Expectations:
# - Status: 200 OK (endpoint exists)
# - Response: {"success":false,"error":"Key not found"}
# - Should NOT return 500 error
```

---

## Test Suite 3: Error Handling

### Test 3.1: Invalid Site Key (Non-existent)
```bash
curl "http://localhost:3001/keys/notarealkey" \
  -H "Authorization: Bearer $(([Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes('{\"token\":\"admin\",\"hash\":\"admin\"}'))))"

# Expectations:
# - Status: 200 OK (endpoint exists)
# - Response: {"success":false,"error":"Key not found"}
# - Should return 404 semantically, not 500
```

### Test 3.2: Database Disconnected (Simulate Failure)
```bash
# Kill PostgreSQL connection
# Try to create a key

curl -X POST http://localhost:3001/keys \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $(([Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes('{\"token\":\"admin\",\"hash\":\"admin\"}'))))" \
  -d '{"name":"Test"}'

# Expectations:
# - Status: 500 (server error)
# - Response contains error message
# - Server should not crash
# - Server should attempt to reconnect automatically
```

### Test 3.3: Missing Required Fields
```bash
curl -X POST http://localhost:3001/keys \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $(([Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes('{\"token\":\"admin\",\"hash\":\"admin\"}'))))" \
  -d '{}'

# Expectations:
# - Status: 200 OK (body is optional)
# - Response: {"siteKey":"...","secretKey":"..."}
# - Default name should be the siteKey itself
```

---

## Test Suite 4: Redis Integration (Ephemeral Data)

### Test 4.1: Metrics Still Work
```bash
# Trigger a challenge verification to record metrics
# Then check metrics endpoint

curl "http://localhost:3001/keys/$siteKey" \
  -H "Authorization: Bearer ..."

# Expectations:
# - solvesLast24h is visible (from Redis metrics)
# - Metrics not in PostgreSQL
# - Metrics stored in Redis with TTL
```

### Test 4.2: Sessions Still Work
```bash
# Login and verify session
curl -X POST http://localhost:3001/auth/login \
  -H "Content-Type: application/json" \
  -d "{\"password\":\"$(${env:ADMIN_KEY})\"}"

# Expectations:
# - Session created in Redis (not PostgreSQL)
# - Cookie set with session hash
# - Session TTL is active
```

### Test 4.3: Blocked IPs Still Work
```bash
# Block an IP
curl -X POST "http://localhost:3001/keys/$siteKey/block-ip" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer ..." \
  -d '{"type":"ip","ip":"192.168.1.100","duration":3600}'

# Verify it's in Redis (not PostgreSQL)
redis-cli
> HGETALL blocked:$siteKey
# Should show IP with expiration timestamp

# Expectations:
# - Blocked IP stored in Redis
# - TTL respected
# - Not in PostgreSQL
```

---

## Test Suite 5: Graceful Fallback (No DATABASE_URL)

### Test 5.1: Start Without DATABASE_URL
```bash
# Unset DATABASE_URL
$env:DATABASE_URL = ""
npm run start

# Expectations:
# - Server starts successfully
# - "[cap-pg] Skipping database initialization" message
# - "[cap-pg] Continuing without PostgreSQL" message
# - Server functions with Redis-only storage
# - Site keys are NOT persisted across restarts
```

### Test 5.2: CRUD Operations Without PostgreSQL
```bash
# Try to create a site key (in ephemeral mode)
curl -X POST http://localhost:3001/keys \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer ..." \
  -d '{"name":"Ephemeral"}'

# Expectations:
# - Status: 200 OK
# - Site key created and functional
# - Site key lost after server restart
# - Warning in logs but no error
```

---

## Test Suite 6: Data Integrity

### Test 6.1: Duplicate Site Keys Prevented
```bash
# Create first key
curl -X POST http://localhost:3001/keys ...
# Should succeed

# Try to create with same site key (impossible - they're generated randomly)
# Verify constraint works
psql postgresql://postgres:postgres@localhost:5432/cap
> SELECT COUNT(*) FROM site_keys WHERE deleted_at IS NULL GROUP BY site_key;
# Should all return 1 (no duplicates)
```

### Test 6.2: JWT Secret Not Leaked
```bash
# Create key
curl -X POST http://localhost:3001/keys ... 

# Retrieve key
curl http://localhost:3001/keys/$siteKey ...

# Expectations:
# - Response does NOT contain jwtSecret field
# - jwtSecret stored in PostgreSQL
# - jwtSecret not exposed in any response
# - jwtSecret only used internally for JWT signing
```

### Test 6.3: Secret Hash Not Reversible
```bash
# Check database
psql postgresql://postgres:postgres@localhost:5432/cap
> SELECT site_key, jwt_secret FROM site_keys LIMIT 1;
# Verify jwt_secret is NOT stored as plaintext
# Verify config is JSONB not string
```

---

## Performance Baseline

### Test 6.1: Query Performance
```bash
# Time 10 consecutive GET /keys requests
Measure-Command {
  1..10 | ForEach-Object {
    curl -s http://localhost:3001/keys -H "Authorization: Bearer ..." | Out-Null
  }
}

# Record baseline:
# - PostgreSQL query time: _____ ms
# - Total response time: _____ ms
# - Compare to Redis-only baseline (if available)
```

### Test 6.2: Write Performance
```bash
# Time 10 consecutive POST /keys requests
Measure-Command {
  1..10 | ForEach-Object {
    curl -s -X POST http://localhost:3001/keys `
      -H "Content-Type: application/json" `
      -H "Authorization: Bearer ..." `
      -d '{"name":"Test"}' | Out-Null
  }
}

# Record baseline:
# - PostgreSQL insert time: _____ ms
# - Total response time: _____ ms
```

---

## Test Execution Checklist

Before marking CAP-03 as complete:

- [ ] Test 1.1: Server starts successfully
- [ ] Test 1.2: PostgreSQL connection verified
- [ ] Test 1.3: Health check endpoint works
- [ ] Test 2.1: Create site key
- [ ] Test 2.2: Retrieve all site keys
- [ ] Test 2.3: Retrieve single site key
- [ ] Test 2.4: Update site key config
- [ ] Test 2.5: Rotate secret
- [ ] Test 2.6: Delete site key
- [ ] Test 2.7: Retrieve deleted key (should fail gracefully)
- [ ] Test 3.1: Invalid site key error handling
- [ ] Test 3.2: Database disconnection handling
- [ ] Test 3.3: Missing required fields
- [ ] Test 4.1: Metrics still work in Redis
- [ ] Test 4.2: Sessions still work in Redis
- [ ] Test 4.3: Blocked IPs still work in Redis
- [ ] Test 5.1: Start without DATABASE_URL
- [ ] Test 5.2: CRUD operations in ephemeral mode
- [ ] Test 6.1: Duplicate prevention
- [ ] Test 6.2: JWT secret not leaked
- [ ] Test 6.3: Secret hash stored correctly
- [ ] Test 6.1: Query performance baseline
- [ ] Test 6.2: Write performance baseline

---

## Success Criteria

✅ All tests pass with PostgreSQL backend
✅ All tests pass with ephemeral (no DATABASE_URL) mode
✅ No performance regression compared to Redis-only
✅ All error cases return proper HTTP status codes
✅ No data corruption or loss
✅ Graceful degradation when database unavailable
✅ Metrics, sessions, blocked-IPs continue working
✅ All endpoints have error handling
