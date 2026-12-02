# CAP-03 API Endpoint Classification

**Purpose**: Identify which endpoints are public vs admin-only for deployment separation.

---

## Public Endpoints (No Authentication Required)

These endpoints can be served by Go server for public CAPTCHA demo:

| Endpoint | Method | Purpose | Authentication |
|----------|--------|---------|-----------------|
| `/siteverify` | POST | Verify CAPTCHA challenge | ❌ None |
| `/server/about` | GET | Server info (version, name) | ❌ None |
| `/challenge` | POST | Create CAPTCHA challenge | ❌ None |
| `/(static assets)` | GET | CSS, JS, images, fonts | ❌ None |

**Total Public Endpoints**: 4

---

## Admin Endpoints (Authentication Required)

These endpoints must remain in Node.js admin server:

### Authentication
| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/auth/login` | POST | Authenticate user (returns Bearer token) |
| `/auth/logout` | POST | Logout user |

### Site Key Management
| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/server/keys` | GET | List all site keys with metrics |
| `/server/keys` | POST | Create new site key |
| `/server/keys/:siteKey` | GET | Get specific site key |
| `/server/keys/:siteKey/config` | PUT | Update site key config |
| `/server/keys/:siteKey` | DELETE | Delete site key |
| `/server/keys/:siteKey/rotate-secret` | POST | Rotate JWT secret |

### Settings Management
| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/settings/headers` | GET | Get header settings |
| `/settings/headers` | PUT | Update header settings |
| `/settings/ratelimit` | GET | Get rate limit settings |
| `/settings/ratelimit` | PUT | Update rate limit settings |
| `/settings/cors` | GET | Get CORS settings |
| `/settings/cors` | PUT | Update CORS settings |
| `/settings/filtering` | GET | Get filtering settings |
| `/settings/filtering` | PUT | Update filtering settings |
| `/settings/ipdb` | GET | Get IP database status |
| `/settings/ipdb` | POST | Update IP database |
| `/settings/ipdb/download` | GET | Download IP database |
| `/settings/ipdb/progress` | GET | Get download progress |
| `/settings/rsw` | GET | Get RSW keypair |
| `/settings/rsw/ensure` | POST | Ensure RSW keypair exists |

### API Key Management
| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/settings/apikeys` | GET | List all API keys |
| `/settings/apikeys` | POST | Create new API key |
| `/settings/apikeys/:id` | DELETE | Delete API key |

### Sharing & Analytics
| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/server/keys/:siteKey/shares` | GET | Get share links |
| `/server/keys/:siteKey/shares` | POST | Create share link |
| `/server/shares/:share` | GET | Get shared key data |

### IP Blocking
| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/server/keys/:siteKey/block-ip` | POST | Block IP address |
| `/server/keys/:siteKey/unblock-ip` | POST | Unblock IP address |

### Dashboard/Admin UI
| Endpoint | Path | Purpose |
|----------|------|---------|
| `/` | GET (after auth) | Admin dashboard (index.html) |
| `/login` | GET | Login page (login.html) |
| `/tester` | GET | Challenge tester (tester.html) |

**Total Admin Endpoints**: 35+

---

## Implementation Notes

### For Go Server (Public)
- Serve static files from `dist/` directory
- Forward `/siteverify` POST requests to Node.js `/siteverify` endpoint
- Serve `/server/about` from Go cache (or forward to Node.js)
- No Node.js runtime required

### For Node.js Admin Server
- Add `@authenticated` decorator to all admin endpoints
- Verify Bearer token in Authorization header
- Return 401 Unauthorized if token invalid or missing
- Log access to admin endpoints for audit trail

### Implementation Order (Phase 2+)
1. Create build script for static assets
2. Test static serve from Go server
3. Verify `/siteverify` works from Go server
4. Implement authentication on admin endpoints
5. Test full flow: public CAPTCHA → Go server → Node.js verification

---

## Migration Checklist

- [ ] Build script created and tested
- [ ] Static artifacts built and verified
- [ ] Go server configured to serve static files
- [ ] Go server configured to forward `/siteverify`
- [ ] Node.js admin endpoints all require auth
- [ ] Public demo works from Go server
- [ ] Admin dashboard works from Node.js
- [ ] No cross-contamination between public/admin
- [ ] Deployment documentation complete
- [ ] Rollback procedure tested

