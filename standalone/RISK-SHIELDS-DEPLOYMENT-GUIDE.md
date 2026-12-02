# Risk Shields Cap Bundle — Deployment & Validation Guide

**For**: Risk Shields Operations Team  
**Date**: November 3, 2026  
**Purpose**: Deploy and validate Cap static bundles  

---

## Quick Start (5 minutes)

### 1. Obtain Bundle

```bash
# Option A: Build locally
cd cap/standalone
./scripts/build-risk-shields-bundle.sh --version 3.5.2 --wasm latest
# Output: cap-bundles/20261103-*.tar.gz

# Option B: Download from Cap release
curl -O https://releases.trycap.dev/cap-bundle-v3.5.2.tar.gz
```

### 2. Extract and Verify

```bash
# Extract
tar xzf cap-bundle-*.tar.gz -C /var/www/cap/

# Verify integrity
cd /var/www/cap/bundle-version
sha256sum -c CHECKSUMS.sha256
# All files should show: OK
```

### 3. Test Locally

```bash
# Simple Python HTTP server (for testing)
cd /var/www/cap/bundle-version
python3 -m http.server 8080

# In another terminal:
curl http://localhost:8080/assets/lib/widget.js | head -5
curl -I http://localhost:8080/assets/wasm/cap_wasm_bg.wasm
curl http://localhost:8080/demo/index.html | head -10
```

---

## Pre-Deployment Checklist

### Bundle Integrity

- [ ] **Extract bundle**
  ```bash
  tar xzf cap-bundle-*.tar.gz
  ```

- [ ] **Verify checksums**
  ```bash
  cd bundle-directory
  sha256sum -c CHECKSUMS.sha256
  # Output: all files should show "OK"
  ```

- [ ] **Verify file sizes**
  ```bash
  ls -lh assets/lib/widget.js      # Should be ~50KB
  ls -lh assets/wasm/cap_wasm_bg.wasm  # Should be ~200KB
  ls -lh demo/index.html           # Should be 50+ lines
  ```

### Content Validation

- [ ] **No admin code present**
  ```bash
  grep -r "dashboard.js" .           # Should find nothing
  grep -r "adminKey\|ADMIN" .        # Should find nothing
  grep -r "PostgreSQL\|DATABASE" .   # Should find nothing
  ```

- [ ] **No secrets present**
  ```bash
  grep -ri "password\|secret\|key" . | grep -v "sitekey\|public key"
  # Should find nothing sensitive
  ```

- [ ] **Only public files**
  ```bash
  # Should only see: demo/, assets/, public/, *.json, *.md, *.yaml
  ls -la
  ```

---

## Web Server Configuration

### Nginx (Recommended)

```nginx
# /etc/nginx/sites-available/cap

server {
    listen 80;
    server_name cap.example.com;
    
    # Redirect to HTTPS
    return 301 https://$server_name$request_uri;
}

server {
    listen 443 ssl http2;
    server_name cap.example.com;
    
    # SSL certificates
    ssl_certificate /etc/ssl/certs/cap.example.com.crt;
    ssl_certificate_key /etc/ssl/private/cap.example.com.key;
    
    # Root directory
    root /var/www/cap/bundle-version;
    
    # ====== STATIC FILE SERVING ======
    
    # Widget JavaScript
    location /cap/lib/widget.js {
        alias /var/www/cap/bundle-version/assets/lib/widget.js;
        add_header Cache-Control "public, max-age=31536000, immutable";
        add_header Content-Type "application/javascript; charset=utf-8";
        gzip on;
    }
    
    # WASM loader
    location /cap/lib/cap_wasm.js {
        alias /var/www/cap/bundle-version/assets/lib/cap_wasm.js;
        add_header Cache-Control "public, max-age=31536000, immutable";
        add_header Content-Type "application/javascript; charset=utf-8";
        gzip on;
    }
    
    # WASM binary
    location /cap/wasm/cap_wasm_bg.wasm {
        alias /var/www/cap/bundle-version/assets/wasm/cap_wasm_bg.wasm;
        add_header Cache-Control "public, max-age=31536000, immutable";
        add_header Content-Type "application/wasm";
        gzip off;  # Don't compress WASM
    }
    
    # Floating variant
    location /cap/lib/cap-floating.js {
        alias /var/www/cap/bundle-version/assets/lib/cap-floating.js;
        add_header Cache-Control "public, max-age=31536000, immutable";
        add_header Content-Type "application/javascript; charset=utf-8";
        gzip on;
    }
    
    # Logo
    location /cap/public/logo-small.webp {
        alias /var/www/cap/bundle-version/public/logo-small.webp;
        add_header Cache-Control "public, max-age=86400";
    }
    
    # Demo page
    location /cap-demo/ {
        alias /var/www/cap/bundle-version/demo/;
        add_header Cache-Control "public, max-age=3600";
        try_files $uri $uri/ =404;
        add_header Content-Type "text/html; charset=utf-8";
    }
    
    # ====== API PROXY (to Cap admin server) ======
    
    # Siteverify endpoint
    location /cap/siteverify {
        proxy_pass http://cap-admin:3000/siteverify;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        
        # Timeouts
        proxy_connect_timeout 5s;
        proxy_send_timeout 10s;
        proxy_read_timeout 10s;
        
        # Disable caching for dynamic endpoint
        add_header Cache-Control "no-cache, must-revalidate";
        
        # Logging
        access_log /var/log/nginx/cap-siteverify.log;
    }
    
    # Challenge endpoint
    location /cap/challenge {
        proxy_pass http://cap-admin:3000/challenge;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        
        proxy_connect_timeout 5s;
        proxy_send_timeout 10s;
        proxy_read_timeout 10s;
        
        add_header Cache-Control "no-cache, must-revalidate";
        access_log /var/log/nginx/cap-challenge.log;
    }
    
    # Server info
    location /cap/server/about {
        proxy_pass http://cap-admin:3000/server/about;
        proxy_cache_valid 200 1h;
        add_header X-Cache-Status $upstream_cache_status;
    }
}
```

### Apache2

```apache
# /etc/apache2/sites-available/cap.conf

<VirtualHost *:443>
    ServerName cap.example.com
    SSLEngine on
    SSLCertificateFile /etc/ssl/certs/cap.example.com.crt
    SSLCertificateKeyFile /etc/ssl/private/cap.example.com.key
    
    DocumentRoot /var/www/cap/bundle-version
    
    # Enable mod_proxy and mod_rewrite
    <IfModule mod_proxy.c>
        ProxyPreserveHost On
    </IfModule>
    
    # Static assets
    <Directory /var/www/cap/bundle-version>
        Options -Indexes +FollowSymLinks
        AllowOverride All
        Require all granted
        
        # Cache headers for static files
        Header set Cache-Control "public, max-age=31536000, immutable"
    </Directory>
    
    # WASM MIME type
    AddType application/wasm .wasm
    
    # Disable compression for WASM
    SetEnvIfNoCase Request_URI "\.wasm$" no-gzip
    
    # API Proxy
    <Location /cap/siteverify>
        ProxyPass http://cap-admin:3000/siteverify
        ProxyPassReverse http://cap-admin:3000/siteverify
        Header set Cache-Control "no-cache, must-revalidate"
    </Location>
    
    <Location /cap/challenge>
        ProxyPass http://cap-admin:3000/challenge
        ProxyPassReverse http://cap-admin:3000/challenge
    </Location>
</VirtualHost>
```

---

## Validation Testing

### Test 1: Static Files Load

```bash
#!/bin/bash
# test-static-files.sh

BASE_URL="http://localhost:8080"

echo "Testing static file access..."

# Test widget.js
echo -n "widget.js: "
if curl -s "$BASE_URL/cap/lib/widget.js" | grep -q "cap_widget"; then
    echo "✓ OK"
else
    echo "✗ FAIL"
fi

# Test WASM binary
echo -n "WASM binary: "
if curl -s -I "$BASE_URL/cap/wasm/cap_wasm_bg.wasm" | grep -q "200"; then
    echo "✓ OK"
else
    echo "✗ FAIL"
fi

# Test WASM loader
echo -n "WASM loader: "
if curl -s "$BASE_URL/cap/lib/cap_wasm.js" | grep -q "wasm"; then
    echo "✓ OK"
else
    echo "✗ FAIL"
fi

# Test demo page
echo -n "Demo page: "
if curl -s "$BASE_URL/cap-demo/" | grep -q "Challenge tester"; then
    echo "✓ OK"
else
    echo "✗ FAIL"
fi

# Test MIME types
echo ""
echo "Checking MIME types..."
echo -n "widget.js MIME: "
MIME=$(curl -s -I "$BASE_URL/cap/lib/widget.js" | grep Content-Type | cut -d' ' -f2-)
echo "$MIME"

echo -n "WASM MIME: "
MIME=$(curl -s -I "$BASE_URL/cap/wasm/cap_wasm_bg.wasm" | grep Content-Type | cut -d' ' -f2-)
echo "$MIME"
if [[ "$MIME" != *"application/wasm"* ]]; then
    echo "  ⚠️  WARNING: Should be 'application/wasm'"
fi
```

### Test 2: API Proxy

```bash
#!/bin/bash
# test-api-proxy.sh

BASE_URL="http://localhost:8080"
CAP_ADMIN="http://localhost:3000"

echo "Testing API proxy..."

# Test 1: Challenge endpoint
echo "Creating challenge..."
RESPONSE=$(curl -s -X POST "$BASE_URL/cap/challenge" \
  -H "Content-Type: application/json" \
  -d '{"sitekey":"test-key-123"}')

if echo "$RESPONSE" | grep -q "token\|challenge"; then
    echo "✓ Challenge created"
    echo "  Response: $RESPONSE"
else
    echo "✗ Challenge failed"
    echo "  Response: $RESPONSE"
fi

# Test 2: Siteverify endpoint
echo ""
echo "Testing siteverify..."
RESPONSE=$(curl -s -X POST "$BASE_URL/cap/siteverify" \
  -H "Content-Type: application/json" \
  -d '{"response":"test-token","secret":"test-secret"}')

if echo "$RESPONSE" | grep -q "success"; then
    echo "✓ Siteverify responded"
    echo "  Response: $RESPONSE"
else
    echo "✗ Siteverify failed"
    echo "  Response: $RESPONSE"
fi

# Test 3: Server about
echo ""
echo "Testing server/about..."
RESPONSE=$(curl -s "$BASE_URL/cap/server/about")

if echo "$RESPONSE" | grep -q "version\|demo"; then
    echo "✓ Server about responded"
    echo "  Response: $RESPONSE"
else
    echo "✗ Server about failed"
    echo "  Response: $RESPONSE"
fi
```

### Test 3: Browser Integration

1. **Open demo page**
   ```
   https://cap.example.com/cap-demo/
   ```

2. **Check browser console** (F12):
   - No 404 errors
   - No WASM loading errors
   - No JavaScript syntax errors

3. **Test CAPTCHA widget**
   - Enter a site key
   - Enter a secret key
   - Click "Start"
   - Widget should render
   - Challenge should appear

4. **Verify verification**
   - Complete challenge
   - Click "Verify"
   - Should show success/failure response

---

## Performance Monitoring

### Key Metrics

```bash
# Monitor asset load times
curl -w "
  connect: %{time_connect}s
  starttransfer: %{time_starttransfer}s
  total: %{time_total}s
" -o /dev/null -s http://localhost:8080/cap/lib/widget.js

# Monitor proxy latency
time curl -X POST http://localhost:8080/cap/challenge \
  -H "Content-Type: application/json" \
  -d '{}'

# Check compression
curl -H "Accept-Encoding: gzip" -I http://localhost:8080/cap/lib/widget.js | grep Content-Encoding
```

### Expected Performance

| Metric | Target | Typical |
|--------|--------|---------|
| widget.js load | <100ms | 50-100ms |
| WASM binary load | <200ms | 100-200ms |
| Challenge request | <50ms | 20-50ms |
| Siteverify request | <100ms | 50-100ms |

---

## Troubleshooting

### Issue: WASM fails with "Error: failed to fetch"

**Check**:
```bash
# Verify WASM MIME type
curl -I http://localhost:8080/cap/wasm/cap_wasm_bg.wasm | grep Content-Type
# Must be: Content-Type: application/wasm

# Verify file exists
ls -l /var/www/cap/bundle-version/assets/wasm/cap_wasm_bg.wasm

# Test direct download
curl -o /tmp/test.wasm http://localhost:8080/cap/wasm/cap_wasm_bg.wasm
file /tmp/test.wasm
```

**Fix**: Update Nginx/Apache configuration to serve `.wasm` with correct MIME type.

### Issue: "404 Not Found" on assets

**Check**:
```bash
# Verify paths
ls -la /var/www/cap/bundle-version/assets/lib/
ls -la /var/www/cap/bundle-version/assets/wasm/

# Test curl
curl -v http://localhost:8080/cap/lib/widget.js 2>&1 | grep -A5 "HTTP"
```

**Fix**: Verify alias/proxy paths match bundle structure.

### Issue: API proxy returns 502 Bad Gateway

**Check**:
```bash
# Verify Cap admin server is running
curl http://localhost:3000/server/about

# Verify proxy configuration
grep -n "cap-admin" /etc/nginx/sites-available/cap

# Check Nginx error log
tail -20 /var/log/nginx/error.log
```

**Fix**: Ensure Cap admin server is running and reachable.

---

## Deployment Checklist

- [ ] Bundle extracted and checksums verified
- [ ] Directory permissions correct (`755` for directories, `644` for files)
- [ ] Web server configured (Nginx/Apache)
- [ ] API proxy configured
- [ ] MIME types correct (especially `application/wasm` for .wasm files)
- [ ] Cache headers configured
- [ ] SSL/HTTPS enabled
- [ ] Static file serving test passes
- [ ] API proxy test passes
- [ ] Browser demo page loads and works
- [ ] Performance metrics acceptable
- [ ] Logging enabled for monitoring
- [ ] Backup of bundle created
- [ ] Rollback procedure documented

---

## Production Deployment

### Zero-Downtime Update

```bash
#!/bin/bash
# update-cap-bundle.sh

BUNDLE_DIR="/var/www/cap"
NEW_VERSION="20261103-150000-v3.5.2"

# 1. Extract new bundle to temporary directory
mkdir -p "$BUNDLE_DIR/staging"
tar xzf "cap-bundle-${NEW_VERSION}.tar.gz" -C "$BUNDLE_DIR/staging"

# 2. Verify checksums
cd "$BUNDLE_DIR/staging/${NEW_VERSION}"
if ! sha256sum -c CHECKSUMS.sha256 > /dev/null 2>&1; then
    echo "Checksum verification failed!"
    rm -rf "$BUNDLE_DIR/staging"
    exit 1
fi

# 3. Run basic tests
if ! curl -s http://localhost:8080/cap/lib/widget.js | grep -q "cap_widget"; then
    echo "Widget test failed!"
    rm -rf "$BUNDLE_DIR/staging"
    exit 1
fi

# 4. Switch symlink (atomic operation)
cd "$BUNDLE_DIR"
ln -s "staging/${NEW_VERSION}" new-bundle
mv -Tf new-bundle current

# 5. Verify symlink
test -L current && echo "✓ Update successful"

# 6. Cleanup old bundle
rm -rf "old-bundle"
```

---

## Support & Validation

### Bundle Validation Checklist

- [x] No admin code (`dashboard.js`, `geo.js`)
- [x] No secrets (API keys, JWT, credentials)
- [x] No database configuration
- [x] Only public-facing assets included
- [x] All checksums verified
- [x] Static files load correctly
- [x] API proxy working
- [x] WASM loads and executes
- [x] Demo page functional
- [x] Performance acceptable

### Ready for Production When

✅ All validation tests pass  
✅ Performance metrics acceptable  
✅ Security audit complete  
✅ Backup and rollback procedures in place  
✅ Monitoring and alerting configured  

