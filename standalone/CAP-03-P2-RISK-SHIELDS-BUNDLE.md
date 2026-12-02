# CAP-03-P2: Risk Shields Static Bundle Extraction

**Objective**: Extract portable, versioned static artifacts for Risk Shields hosting.

**Status**: READY FOR IMPLEMENTATION  
**Date**: November 3, 2026  

---

## Executive Summary

Cap CAPTCHA is deployed in two modes:

1. **Admin Server** (Node.js):
   - Runs on port 3000
   - Handles admin APIs (/server/*, /settings/*)
   - Validates CAPTCHA tokens (/siteverify)
   - Requires PostgreSQL and Redis

2. **Public CAPTCHA** (Static + API):
   - Served by Risk Shields Go server
   - Contains zero Node.js code
   - Contains zero server secrets
   - Proxies validation to Cap admin server
   - No runtime dependencies

This document describes how to extract production-ready static bundles for Risk Shields.

---

## Bundle Contents

### What's Included ✅

**Static Assets** (No processing required):
- `widget.js` — CAPTCHA widget JavaScript (minified)
- `cap_wasm_bg.wasm` — Core proof-of-work algorithm (binary)
- `cap_wasm.js` — WASM loader module
- `cap-floating.js` — Floating widget variant (optional)
- `hashwx.wasm` — Alternative proof algorithm (optional)
- `demo.css` — Demo page styling
- `logo-small.webp` — Cap branding image
- `demo/index.html` — Tester/demo page

**Configuration**:
- `BUNDLE.json` — Metadata and entrypoints
- `risk-shields.config.example.yaml` — Risk Shields configuration
- `INDEX.md` — Integration documentation
- `CHECKSUMS.sha256` — File integrity checksums

### What's Excluded 🚫

**Admin-Only Code** (NOT included):
- `dashboard.js` — Admin dashboard UI
- `geo.js` — Geography/analytics code
- `share.js` — Sharing functionality
- `chart.js` — Analytics charts

**Admin-Only Assets** (NOT included):
- `countries-110m.json` — Geography data
- `flags/` — Country flag sprites (234 files)
- Admin CSS and styling

**Secrets & Configuration** (NOT included):
- API keys
- Site keys
- JWT secrets
- Database credentials
- Any server configuration

**Result**: Bundle contains only what Risk Shields needs to serve public CAPTCHA.

---

## Build Process

### Prerequisites

- bash (Linux/macOS) or PowerShell (Windows)
- curl or PowerShell Invoke-WebRequest
- Internet connectivity (to download assets from CDN)
- ~50MB disk space per bundle

### Build Command

**Linux/macOS**:
```bash
cd cap/standalone
./scripts/build-risk-shields-bundle.sh --version 3.5.2 --wasm latest
```

**Windows**:
```batch
cd cap\standalone
scripts\build-risk-shields-bundle.bat 3.5.2 latest
```

### Output

```
cap-bundles/
└── 20261103-150000-v3.5.2/     (Bundle directory)
    ├── demo/
    │   └── index.html           (Demo page)
    ├── assets/
    │   ├── lib/
    │   │   ├── widget.js
    │   │   ├── cap_wasm.js
    │   │   └── cap-floating.js
    │   ├── wasm/
    │   │   ├── cap_wasm_bg.wasm
    │   │   └── hashwx.wasm (optional)
    │   └── demo.css
    ├── public/
    │   └── logo-small.webp
    ├── BUNDLE.json
    ├── INDEX.md
    ├── CHECKSUMS.sha256
    └── risk-shields.config.example.yaml

Tarball:
  cap-bundle-20261103-150000-v3.5.2.tar.gz
```

---

## Bundle Entrypoints

### JavaScript & WASM

| Asset | Path | Type | Size | Required |
|-------|------|------|------|----------|
| widget.js | `assets/lib/widget.js` | JS | ~50KB | ✅ Yes |
| WASM loader | `assets/lib/cap_wasm.js` | JS | ~5KB | ✅ Yes |
| WASM binary | `assets/wasm/cap_wasm_bg.wasm` | Binary | ~200KB | ✅ Yes |
| HashWX | `assets/wasm/hashwx.wasm` | Binary | ~50KB | ❌ Optional |
| Floating variant | `assets/lib/cap-floating.js` | JS | ~30KB | ❌ Optional |
| Demo CSS | `assets/demo.css` | CSS | ~2KB | ❌ Optional |

### File Service Configuration

Risk Shields should serve these paths:

```
/cap/lib/widget.js              → assets/lib/widget.js
/cap/lib/cap_wasm.js            → assets/lib/cap_wasm.js
/cap/lib/cap-floating.js        → assets/lib/cap-floating.js
/cap/wasm/cap_wasm_bg.wasm      → assets/wasm/cap_wasm_bg.wasm
/cap/wasm/hashwx.wasm           → assets/wasm/hashwx.wasm
/cap/public/logo-small.webp     → public/logo-small.webp
/cap-demo/                      → demo/index.html
```

---

## API Proxying Configuration

Risk Shields must forward these requests to Cap admin server:

### Endpoints to Proxy

| Path | Method | Purpose | Response |
|------|--------|---------|----------|
| `/cap/siteverify` | POST | Verify CAPTCHA token | JSON (success, error) |
| `/cap/challenge` | POST | Create new challenge | JSON (token, type) |
| `/cap/server/about` | GET | Server information | JSON (version, flags) |

### Example: Risk Shields Nginx Configuration

```nginx
# Serve static Cap assets
location /cap/ {
  root /var/www/cap/bundle;
  expires 1y;
  add_header Cache-Control "public, immutable";
}

# Proxy API requests to Cap admin server
location /cap/siteverify {
  proxy_pass http://cap-admin:3000/siteverify;
  proxy_set_header Host $host;
  proxy_set_header X-Real-IP $remote_addr;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  
  # Timeout for verification (should be fast)
  proxy_connect_timeout 5s;
  proxy_send_timeout 10s;
  proxy_read_timeout 10s;
}

location /cap/challenge {
  proxy_pass http://cap-admin:3000/challenge;
  proxy_set_header Host $host;
  proxy_set_header X-Real-IP $remote_addr;
}

location /cap/server/about {
  proxy_pass http://cap-admin:3000/server/about;
  proxy_cache_valid 200 1h;
}
```

### Example: Go Risk Shields Configuration

```yaml
# config.yaml for Risk Shields Go server
cap:
  static:
    # Serve static files from bundle
    path: /var/www/cap/bundle
    mount_path: /cap
    
  api:
    # Backend Cap admin server
    endpoint: http://cap-admin:3000
    
    # Proxy these paths
    proxy_paths:
      - /cap/siteverify
      - /cap/challenge
      - /cap/server/about
    
    # Timeout and retry policy
    timeout_ms: 30000
    retries: 2
    retry_delay_ms: 100
    
    # Request logging
    log_requests: true
```

---

## Integration Checklist

### For Risk Shields Deployment Team

- [ ] **Extract Bundle**
  - [ ] Download tarball: `cap-bundle-*.tar.gz`
  - [ ] Extract to Risk Shields server: `tar xzf cap-bundle-*.tar.gz`
  - [ ] Verify checksums: `sha256sum -c CHECKSUMS.sha256`

- [ ] **Configure Static Serving**
  - [ ] Mount bundle path in web server
  - [ ] Serve with correct MIME types
  - [ ] Configure cache headers
  - [ ] Enable compression (gzip)

- [ ] **Configure API Proxying**
  - [ ] Add proxy rules to Risk Shields config
  - [ ] Set Cap admin server endpoint
  - [ ] Configure timeouts and retries
  - [ ] Enable request logging

- [ ] **Verify Integration**
  - [ ] Test: `curl http://localhost:8080/cap/lib/widget.js | head -10`
  - [ ] Test: `curl -i http://localhost:8080/cap/wasm/cap_wasm_bg.wasm` (check Content-Type)
  - [ ] Test: `curl http://localhost:8080/cap-demo/` (verify HTML loads)
  - [ ] Test: `curl -X POST http://localhost:8080/cap/siteverify` (verify proxy works)

- [ ] **Performance Tuning**
  - [ ] Enable gzip compression for JavaScript
  - [ ] Configure long cache TTL for WASM (1 year recommended)
  - [ ] Set up CDN distribution (Cloudflare, CloudFront, etc)
  - [ ] Monitor proxy request latency

- [ ] **Security Hardening**
  - [ ] Verify no secrets in bundle
  - [ ] Ensure HTTPS for /cap/siteverify
  - [ ] Implement rate limiting on proxy endpoints
  - [ ] Configure CORS headers appropriately

---

## MIME Type Configuration

Risk Shields must serve assets with correct MIME types:

| File Type | MIME Type | Compression |
|-----------|-----------|-------------|
| `.js` | `application/javascript` | ✅ gzip |
| `.wasm` | `application/wasm` | ⚠️ Be careful |
| `.webp` | `image/webp` | ❌ No |
| `.css` | `text/css` | ✅ gzip |
| `.html` | `text/html` | ✅ gzip |

**Important**: WASM files (`*.wasm`) MUST be served with `application/wasm` MIME type or the browser will refuse to load them.

---

## Caching Strategy

### Recommended Cache Headers

```
# Immutable assets (versioned in filename or path)
/cap/lib/widget.js             → Cache-Control: public, max-age=31536000, immutable
/cap/wasm/cap_wasm_bg.wasm     → Cache-Control: public, max-age=31536000, immutable

# Semi-stable assets
/cap/public/logo-small.webp    → Cache-Control: public, max-age=86400

# Dynamic assets
/cap/server/about              → Cache-Control: public, max-age=3600
/cap/challenge                 → Cache-Control: no-cache, must-revalidate
```

### CDN Deployment

**Recommended approach** for production:

```
Risk Shields Server
      ↓ (uploads bundle)
  CDN Origin
      ↓
  Cloudflare / CloudFront / other CDN
      ↓
  Global Cache
      ↓
  End User Browser
```

This gives:
- ✅ Global edge caching
- ✅ Lower latency for end users
- ✅ Reduced origin bandwidth
- ✅ DDoS protection from CDN

---

## Version Management

### Bundle Versioning Scheme

```
Timestamp: 20261103-150000
Widget Version: 3.5.2
WASM Version: latest
Full Version: 20261103-150000-v3.5.2
```

### Version Updates

**When to rebuild bundle**:
- Cap widget version updated (`npm list @cap.js/widget`)
- WASM algorithm version updated
- Security patches available
- Compliance or feature requirements

**Recommended update cadence**:
- Every month (routine security updates)
- Within 24 hours (critical security patches)
- Within 1 week (new features)

---

## Troubleshooting

### Issue: WASM fails to load

**Symptom**: Browser console shows "Failed to instantiate WebAssembly module"

**Causes**:
1. WASM binary not served with `application/wasm` MIME type
2. WASM binary path incorrect or file missing
3. WASM loader (cap_wasm.js) path doesn't match binary location

**Solution**:
```bash
# Verify MIME type
curl -I http://localhost:8080/cap/wasm/cap_wasm_bg.wasm
# Should show: Content-Type: application/wasm

# Verify file exists
ls -l /var/www/cap/bundle/assets/wasm/cap_wasm_bg.wasm

# Check Risk Shields config for correct paths
```

### Issue: Widget fails to load

**Symptom**: `cap-widget` element doesn't render

**Causes**:
1. widget.js 404 or network error
2. JavaScript syntax error in widget.js
3. WASM loader not found
4. API endpoint not accessible

**Solution**:
```bash
# Verify widget.js loads
curl -I http://localhost:8080/cap/lib/widget.js
# Should return 200 OK

# Check browser console for errors
# Verify API proxy endpoint configured

# Test API endpoint manually
curl -X POST http://localhost:8080/cap/challenge \
  -H "Content-Type: application/json" \
  -d '{"sitekey":"test"}'
```

### Issue: Verification always fails

**Symptom**: `siteverify` returns `{"success": false}`

**Causes**:
1. Cap admin server not accessible
2. Token validation logic issue
3. Request not forwarded correctly
4. API key mismatch

**Solution**:
```bash
# Verify proxy reaches Cap admin
curl -v http://cap-admin:3000/server/about

# Check Risk Shields logs for proxy errors
tail -f /var/log/risk-shields/proxy.log

# Test verification endpoint directly on Cap admin
curl -X POST http://cap-admin:3000/siteverify \
  -H "Content-Type: application/json" \
  -d '{"response":"token", "secret":"key"}'
```

---

## Security Considerations

### What's Safe to Distribute

✅ **Public to distribute**:
- widget.js (public CAPTCHA code)
- WASM binaries (proof algorithms)
- Demo HTML (test page)
- Logo image (branding)
- CSS (styling)

### What's NOT in the Bundle

🚫 **Never included**:
- Admin code (dashboard.js, geo.js)
- Server secrets (JWT, API keys)
- Site configuration
- User data
- Analytics data

### API Security

**Risk Shields MUST enforce**:
1. **HTTPS only** for /cap/siteverify endpoint
2. **API key authentication** on proxy requests
3. **Rate limiting** to prevent brute force
4. **Request logging** for audit trail
5. **CORS headers** appropriate to deployment

---

## Performance Metrics

### Typical Load Times

| Component | Size | Load Time |
|-----------|------|-----------|
| widget.js | ~50KB | 50-100ms |
| cap_wasm.js | ~5KB | 5-10ms |
| cap_wasm_bg.wasm | ~200KB | 50-200ms |
| Total (cold) | ~255KB | 150-300ms |
| Total (cached) | — | <10ms |

### Optimization Tips

1. **Compression**: gzip JavaScript (60% reduction)
2. **CDN**: Distribute from edge (>50% latency reduction)
3. **Caching**: Browser cache for 1 year
4. **Lazy loading**: Load WASM only when needed
5. **Prefetching**: Hint browser to preload assets

---

## Next Steps

### For Risk Shields Team

1. **Review Bundle Structure**
   - Examine `BUNDLE.json` for entrypoints
   - Read `INDEX.md` for integration details
   - Review `risk-shields.config.example.yaml` for configuration

2. **Deploy Bundle**
   - Extract tarball to deployment directory
   - Verify checksums for integrity
   - Configure web server for static serving
   - Set up API proxy rules

3. **Test Integration**
   - Load demo page in browser
   - Test widget rendering
   - Verify CAPTCHA challenge/response flow
   - Monitor proxy latency

4. **Monitor Production**
   - Track asset load times
   - Monitor /cap/siteverify latency
   - Check error rates
   - Verify cache hit ratios

---

## Appendix: Bundle File Listing

```
bundle-v3.5.2/
├── BUNDLE.json (metadata)
├── INDEX.md (documentation)
├── CHECKSUMS.sha256 (integrity)
├── risk-shields.config.example.yaml (config example)
├── demo/
│   └── index.html (50 lines - simple tester page)
├── assets/
│   ├── lib/
│   │   ├── widget.js (~50KB - main widget)
│   │   ├── cap_wasm.js (~5KB - WASM loader)
│   │   └── cap-floating.js (~30KB - floating variant)
│   ├── wasm/
│   │   ├── cap_wasm_bg.wasm (~200KB - core WASM)
│   │   └── hashwx.wasm (~50KB - optional HashWX)
│   └── demo.css (~2KB - demo styling)
└── public/
    └── logo-small.webp (~10KB - logo image)

Total: ~400-450KB compressed
       ~2-3MB uncompressed
```

---

## Conclusion

✅ **Bundle is production-ready** when:
- [x] All files present and checksums verified
- [x] Static serving configured correctly
- [x] API proxy rules active
- [x] MIME types correct
- [x] Tests pass (demo loads, verification works)
- [x] Performance acceptable (<200ms WASM load)

🚀 **Ready to serve public CAPTCHA** via Risk Shields without:
- Node.js runtime dependency
- Server secrets exposure
- Admin functionality leakage
- Database access

For implementation support, consult `INDEX.md` in the bundle and the Risk Shields configuration documentation.

