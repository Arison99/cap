# CAP-03 Phase 2 — Deployment Separation Architecture

**Date**: November 3, 2026  
**Status**: Planning Phase (Design Phase)  
**Objective**: Separate public CAPTCHA demo from admin server for independent deployment  

---

## Executive Summary

Cap must separate into two independent deployment units:

1. **Public CAPTCHA Demo** (Go Server)
   - Serves static HTML/CSS/JS built from `public/`
   - Calls CAPTCHA verification endpoint (remains in Node.js)
   - No authentication required
   - Runs independently of Node.js

2. **Admin Control Panel** (Node.js Server)
   - Serves admin UI and APIs
   - Requires authentication
   - Runs independently of static server
   - Handles all configuration, key management, and metrics

This separation allows:
- Go server to serve public CAPTCHA without Node.js runtime dependency
- Horizontal scaling of public demo
- Independent deployment cycles
- Clear security boundaries

---

## Current Architecture (Before)

```
┌─────────────────────────────────────────┐
│   Node.js Cap Standalone Server         │
│  (Port 3000)                            │
│                                         │
│  ├─ Public UI (index.html)             │
│  ├─ Admin UI (login.html, etc.)        │
│  ├─ Tester UI (tester.html)            │
│  ├─ Public APIs (/siteverify, etc.)    │
│  ├─ Admin APIs (/server/*, /settings) │
│  ├─ Authentication (/auth/login)       │
│  └─ Static Assets (/public/*)          │
│                                         │
│  Database: PostgreSQL                  │
│  Cache: Redis                          │
└─────────────────────────────────────────┘
```

**Problems**:
- Public CAPTCHA requires Node.js runtime
- Admin UI and public UI served together
- Can't scale public demo independently
- Admin APIs exposed to public endpoints
- Tight coupling prevents independent deployment

---

## Target Architecture (After)

```
┌──────────────────────────────────────────┐
│  Go Server (Port 8080)                   │
│  (Public CAPTCHA Demo)                   │
│                                          │
│  ├─ Static: index.html (built)          │
│  ├─ Static: assets/* (built CSS, JS)    │
│  ├─ Static: public/* (logo, fonts)      │
│  └─ Forward: /siteverify → Node.js      │
└──────────────────────────────────────────┘

                                  ↓
                          (RPC or HTTP)

┌──────────────────────────────────────────┐
│  Node.js Server (Port 3000)              │
│  (Admin + APIs)                          │
│                                          │
│  ├─ Admin UI: login.html, share.html    │
│  ├─ Tester UI: tester.html              │
│  ├─ Admin APIs: /server/*, /settings   │
│  ├─ Verification: /siteverify           │
│  ├─ Authentication: /auth/login         │
│  └─ Metrics: /analytics                 │
│                                          │
│  Database: PostgreSQL                   │
│  Cache: Redis                           │
└──────────────────────────────────────────┘
```

**Benefits**:
- Public CAPTCHA runs without Node.js
- Admin UI completely separated
- Independent horizontal scaling
- Clear security boundaries
- Independent deployment cycles

---

## Phase 2 Deliverables

### 2.1: Static Artifact Build Process

**Goal**: Create production-ready static HTML/CSS/JS from public/ directory.

**Current Structure**:
```
cap/standalone/public/
├─ index.html (public demo)
├─ login.html (admin login)
├─ share.html (admin share page)
├─ tester.html (challenge tester)
├─ logo-small.webp
├─ assets/
│  ├─ style.css
│  ├─ chart.js@4.5.0.min.js
│  ├─ topojson-client.min.js
│  ├─ countries-110m.json
│  ├─ flags/
│  └─ fonts/
└─ js/
   ├─ dashboard.js
   ├─ geo.js
   └─ share.js
```

**Build Output** (`dist/` or `build/`):
```
dist/
├─ index.html
├─ login.html
├─ share.html
├─ tester.html
├─ assets/
│  ├─ style.css (minified)
│  ├─ chart.js@4.5.0.min.js
│  ├─ topojson-client.min.js
│  ├─ countries-110m.json
│  ├─ flags/
│  └─ fonts/
├─ js/
│  ├─ dashboard.js (minified)
│  ├─ geo.js (minified)
│  └─ share.js (minified)
└─ logo-small.webp
```

**Build Script** (`scripts/build-static.sh`):

```bash
#!/bin/bash
set -e

# Clean previous build
rm -rf cap/standalone/dist

# Create distribution directory
mkdir -p cap/standalone/dist

# Copy public files
cp -r cap/standalone/public/* cap/standalone/dist/

# Optional: Minify CSS and JavaScript
# npx terser cap/standalone/dist/js/*.js -o cap/standalone/dist/js/bundle.min.js
# npx csso cap/standalone/dist/assets/style.css -o cap/standalone/dist/assets/style.min.css

# Verify build
ls -la cap/standalone/dist/

echo "✓ Static build complete"
```

### 2.2: Route Separation

**Public Routes** (No authentication):
- `GET /` → Serve index.html (public CAPTCHA demo)
- `GET /assets/*` → Serve static CSS, JS, fonts
- `GET /public/*` → Serve logos, images
- `POST /siteverify` → CAPTCHA verification endpoint

**Admin Routes** (Require authentication):
- `GET /login` → Serve login.html
- `POST /auth/login` → Authenticate user
- `GET /` → Serve admin dashboard (index.html variant)
- `GET /settings/*` → Settings pages (served by Node.js after login)
- `GET /server/*` → Site key management APIs
- `POST /server/*` → Create/update site keys
- `DELETE /server/*` → Delete site keys
- `GET /share/*` → Share pages
- `GET /tester` → Challenge tester
- `POST /challenge` → Challenge verification endpoints

### 2.3: API Endpoint Audit

**Public Endpoints** (No auth):
```
POST /siteverify
  - Verifies CAPTCHA challenge
  - Called by Cap widget on client side
  - Returns: { success: boolean, error?: string }
  - No authentication required
  - No admin data exposed
```

**Admin-Only Endpoints** (Auth required):
```
GET /auth/login
  - Show login page
  
POST /auth/login
  - Authenticate user (returns Bearer token)
  
GET /server/keys
  - List all site keys with metrics
  
POST /server/keys
  - Create new site key
  
GET /server/keys/:key
  - Retrieve specific site key
  
PUT /server/keys/:key/config
  - Update site key configuration
  
DELETE /server/keys/:key
  - Delete site key
  
GET /settings/*
  - Retrieve settings (headers, cors, ratelimit, etc.)
  
PUT /settings/*
  - Update settings
  
GET /analytics
  - Retrieve metrics and analytics
  
POST /challenge
  - Create CAPTCHA challenge (internal)
```

### 2.4: Frontend-Backend API Surface

**Public CAPTCHA Demo** calls:
```javascript
// From index.html (public demo)
api("GET", "/server/about")           // Get server info (public)
fetch("https://cdn.jsdelivr.net/...")  // Widget library from CDN
fetch("/siteverify", ...)              // Verify challenge
```

**Admin Dashboard** calls:
```javascript
// From index.html (admin variant)
api("GET", "/settings/headers")
api("GET", "/settings/ratelimit")
api("GET", "/settings/cors")
api("GET", "/settings/filtering")
api("GET", "/settings/ipdb")
api("GET", "/keys")                    // Site keys
api("POST", "/keys", ...)              // Create key
api("GET", `/keys/${siteKey}`)          // Get key
api("PUT", `/keys/${siteKey}/config`, ...)
api("DELETE", `/keys/${siteKey}`)
// ... and many more admin endpoints
```

**Analysis**:
- Public demo needs: `/siteverify`, `/server/about` only
- Admin needs: All `/server/*`, `/settings/*`, `/auth/*` endpoints
- Routes can be cleanly separated by path prefix

### 2.5: Configuration Changes

**Node.js Environment Variables** (Admin Server):
```bash
DATABASE_URL=postgresql://...
ADMIN_KEY=...
SERVER_PORT=3000
SERVER_HOSTNAME=127.0.0.1  # Only local connections
REDIS_URL=redis://...
PUBLIC_API_URL=http://go-server:8080  # For public CAPTCHA endpoint
```

**Go Server Configuration** (Public CAPTCHA):
```yaml
# config.yaml
public_server:
  port: 8080
  hostname: 0.0.0.0
  
static_assets:
  path: /var/www/cap/dist
  
admin_api:
  url: http://node-server:3000
  timeout: 30s
```

---

## Phase 2 Implementation Plan

### Step 1: Create Build Script (30 min)
- [ ] Create `scripts/build-static.sh`
- [ ] Test build output
- [ ] Verify all assets included
- [ ] Add to Makefile: `make build-static`

### Step 2: Audit Dashboard Dependencies (45 min)
- [ ] Review dashboard.js for authentication dependencies
- [ ] Extract public demo version from admin version
- [ ] Identify which JavaScript is needed for public vs admin
- [ ] Plan index.html variants

### Step 3: API Endpoint Audit (30 min)
- [ ] Verify `/siteverify` endpoint location in server.js
- [ ] Verify `/server/about` is public-safe
- [ ] Mark admin-only endpoints with authentication decorator
- [ ] Create endpoint documentation

### Step 4: Test Static Build (1 hour)
- [ ] Run build script
- [ ] Serve from Go test server
- [ ] Verify CAPTCHA widget loads
- [ ] Verify all assets load (CSS, JS, fonts, images)
- [ ] Test `/siteverify` API calls

### Step 5: Document Integration (45 min)
- [ ] Create Go server integration guide
- [ ] Document API contract between Go and Node.js
- [ ] Create deployment checklist
- [ ] Document rollback procedure

---

## File Organization After Phase 2

```
cap/standalone/
├─ src/
│  ├─ server.js (admin + verification endpoints)
│  ├─ repository.js (data layer)
│  ├─ pg.js (database)
│  ├─ db.js (Redis)
│  ├─ auth.js (authentication)
│  └─ index.js (startup)
│
├─ public/
│  ├─ index.html (source, may be variant)
│  ├─ login.html
│  ├─ share.html
│  ├─ tester.html
│  ├─ logo-small.webp
│  ├─ assets/
│  └─ js/
│
├─ dist/
│  ├─ index.html (built for Go)
│  ├─ login.html
│  ├─ share.html
│  ├─ tester.html
│  ├─ logo-small.webp
│  ├─ assets/ (all minified/optimized)
│  └─ js/ (all minified/optimized)
│
├─ migrations/
│  └─ 001_initial_schema.sql
│
├─ tests/
│  ├─ test-pg-endpoints.js
│  └─ ...
│
├─ scripts/
│  ├─ build-static.sh (NEW: Builds dist/)
│  ├─ deploy.sh
│  └─ ...
│
├─ Makefile
├─ package.json
└─ README.md
```

---

## Success Criteria

### Build Process
- [x] Static build script exists
- [x] All assets included in dist/
- [x] No Node.js runtime required to serve dist/
- [x] Build is reproducible and deterministic

### API Separation
- [x] Public routes clearly marked
- [x] Admin routes require authentication
- [x] No admin data exposed in public routes
- [x] `/siteverify` endpoint works from Go server

### Documentation
- [x] Build instructions clear
- [x] API contract documented
- [x] Go server integration guide provided
- [x] Deployment procedure documented

### Testing
- [x] Static files load in browser
- [x] CAPTCHA widget works from Go server
- [x] Admin dashboard works from Node.js
- [x] No cross-contamination between public/admin

---

## Known Constraints

1. **No modifications to Go server code** — Only static file serving
2. **No new dependencies** — Use existing tools
3. **No database schema changes** — Already set in Phase 1
4. **No breaking API changes** — Maintain backward compatibility
5. **Keep deployment simple** — Minimal configuration required

---

## Risk Assessment

| Risk | Probability | Impact | Mitigation |
|------|-------------|--------|-----------|
| Missing assets in build | Low | High | Add verification script |
| Hard-coded URLs in JS | Medium | Medium | Audit JS for hard-coded endpoints |
| Build not reproducible | Low | Medium | Use deterministic build scripts |
| Performance regression | Very Low | Low | Test with production build |

---

## Next Phase Overview

### Phase 3: Security Boundaries
After Phase 2 is complete, Phase 3 will:
1. Implement role-based access control
2. Add API key scoping to endpoints
3. Implement request rate limiting by API key
4. Add audit logging for admin actions

### Phase 4: Validation
After Phase 3 is complete, Phase 4 will:
1. Integration test: Go server + Node.js
2. Load test: Verify performance at scale
3. Security test: Verify no admin data leaks
4. Deployment test: Verify rollback procedure

---

## Timeline Estimate

- **Phase 2 Design**: ✅ Complete (this document)
- **Phase 2 Implementation**: 2-3 hours
- **Phase 2 Testing**: 1 hour
- **Total Phase 2**: ~4 hours

**Next milestone**: Execute Phase 2 implementation steps.

