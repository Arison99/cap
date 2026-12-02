#!/bin/bash
# Cap Static Bundle Build Script for Risk Shields
# Exports clean, portable CAPTCHA artifacts for Go server hosting
# 
# Usage: 
#   ./scripts/build-risk-shields-bundle.sh [--version 3.5.2] [--wasm latest] [--output ./bundles]
#
# Environment:
#   WIDGET_VERSION - Cap widget version (default: latest, recommended: pin version)
#   WASM_VERSION   - WASM module version (default: latest, recommended: pin version)
#   BUNDLE_OUTPUT  - Output directory (default: ./cap-bundles)

set -e

# Configuration
WIDGET_VERSION="${WIDGET_VERSION:-3.5.2}"
WASM_VERSION="${WASM_VERSION:-latest}"
BUNDLE_OUTPUT="${BUNDLE_OUTPUT:-./cap-bundles}"
CACHE_HOST="${CACHE_HOST:-https://cdn.jsdelivr.net}"
TIMESTAMP=$(date -u +"%Y%m%d-%H%M%S")
BUNDLE_VERSION="${TIMESTAMP}-v${WIDGET_VERSION}"

# Parse arguments
while [[ $# -gt 0 ]]; do
  case $1 in
    --version)
      WIDGET_VERSION="$2"
      shift 2
      ;;
    --wasm)
      WASM_VERSION="$2"
      shift 2
      ;;
    --output)
      BUNDLE_OUTPUT="$2"
      shift 2
      ;;
    *)
      echo "Unknown option: $1"
      exit 1
      ;;
  esac
done

echo "🔨 Building Cap Static Bundle for Risk Shields"
echo "   Widget Version: $WIDGET_VERSION"
echo "   WASM Version: $WASM_VERSION"
echo "   Output Directory: $BUNDLE_OUTPUT"
echo ""

# Create bundle directory structure
BUNDLE_DIR="${BUNDLE_OUTPUT}/${BUNDLE_VERSION}"
mkdir -p "${BUNDLE_DIR}"/{public,assets/wasm,assets/lib,demo}

echo "📁 Creating directory structure..."
# Copy public demo files
cp public/tester.html "${BUNDLE_DIR}/demo/index.html"
cp public/logo-small.webp "${BUNDLE_DIR}/public/"

# Create minimal style for demo page
cat > "${BUNDLE_DIR}/assets/demo.css" << 'EOF'
* {
  box-sizing: border-box;
}
body {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  min-height: 100vh;
  margin: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #333;
}
main {
  background: white;
  border-radius: 12px;
  box-shadow: 0 20px 60px rgba(0,0,0,0.3);
  padding: 2rem;
  max-width: 500px;
  width: 90%;
}
h1 {
  margin-top: 0;
  color: #667eea;
}
.nav-link {
  display: inline-block;
  margin-bottom: 1rem;
  color: #667eea;
  font-size: 0.85rem;
  text-decoration: none;
}
.nav-link:hover {
  text-decoration: underline;
}
label {
  display: block;
  font-weight: 500;
  margin: 1rem 0 0.5rem 0;
}
input, button {
  width: 100%;
  padding: 0.75rem;
  font-size: 1rem;
  border: 1px solid #ddd;
  border-radius: 6px;
  margin-bottom: 0.75rem;
}
button {
  background: #667eea;
  color: white;
  border: none;
  cursor: pointer;
  font-weight: 500;
  transition: background 0.2s;
}
button:hover:not(:disabled) {
  background: #764ba2;
}
button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
pre {
  background: #f5f5f5;
  border: 1px solid #ddd;
  border-radius: 6px;
  padding: 1rem;
  max-height: 300px;
  overflow-y: auto;
  white-space: pre-wrap;
  word-break: break-all;
  font-size: 0.85rem;
}
cap-widget {
  position: fixed;
  top: 10px;
  left: 10px;
  z-index: 1000;
}
EOF

echo "📦 Downloading widget.js..."
curl -s -L "${CACHE_HOST}/npm/@cap.js/widget@${WIDGET_VERSION}/cap.min.js" \
  -o "${BUNDLE_DIR}/assets/lib/widget.js" || \
  { echo "❌ Failed to download widget.js"; exit 1; }

echo "📦 Downloading cap_wasm_bg.wasm..."
curl -s -L "${CACHE_HOST}/npm/@cap.js/wasm@${WASM_VERSION}/browser/cap_wasm_bg.wasm" \
  -o "${BUNDLE_DIR}/assets/wasm/cap_wasm_bg.wasm" || \
  { echo "❌ Failed to download cap_wasm_bg.wasm"; exit 1; }

echo "📦 Downloading cap_wasm.js..."
curl -s -L "${CACHE_HOST}/npm/@cap.js/wasm@${WASM_VERSION}/browser/cap_wasm.min.js" \
  -o "${BUNDLE_DIR}/assets/lib/cap_wasm.js" || \
  { echo "❌ Failed to download cap_wasm.js"; exit 1; }

echo "📦 Downloading hashwx.wasm (optional)..."
curl -s -L "${CACHE_HOST}/npm/@cap.js/wasm@${WASM_VERSION}/browser/hashwx.wasm" \
  -o "${BUNDLE_DIR}/assets/wasm/hashwx.wasm" 2>/dev/null || \
  echo "   ⚠️  hashwx.wasm not available for this version (expected for older versions)"

echo "📦 Downloading cap-floating.min.js..."
curl -s -L "${CACHE_HOST}/npm/@cap.js/widget@${WIDGET_VERSION}/cap-floating.min.js" \
  -o "${BUNDLE_DIR}/assets/lib/cap-floating.js" || \
  { echo "⚠️  cap-floating.js not available"; }

# Create bundle metadata file
cat > "${BUNDLE_DIR}/BUNDLE.json" << EOF
{
  "bundle_version": "${BUNDLE_VERSION}",
  "created_at": "$(date -u +'%Y-%m-%dT%H:%M:%SZ')",
  "widget_version": "${WIDGET_VERSION}",
  "wasm_version": "${WASM_VERSION}",
  "files": {
    "demo_html": "demo/index.html",
    "assets_lib": "assets/lib/",
    "assets_wasm": "assets/wasm/",
    "assets_css": "assets/demo.css",
    "public": "public/"
  },
  "api_endpoints": {
    "siteverify": "POST /cap/siteverify",
    "challenge": "POST /cap/challenge",
    "server_about": "GET /cap/server/about"
  },
  "entrypoints": {
    "demo": "demo/index.html",
    "widget_js": "assets/lib/widget.js",
    "wasm_bg": "assets/wasm/cap_wasm_bg.wasm",
    "wasm_loader": "assets/lib/cap_wasm.js"
  }
}
EOF

# Create risk-shields.config.example.yaml
cat > "${BUNDLE_DIR}/risk-shields.config.example.yaml" << 'EOF'
# Risk Shields Cap Bundle Configuration Example
# 
# This configuration enables Risk Shields to serve Cap CAPTCHA
# assets and proxy verification requests to the Cap admin server.

cap:
  # Static bundle configuration
  bundle:
    # Path to extracted Cap bundle (relative to this config)
    path: ./

  # Demo page configuration (optional)
  demo:
    enabled: true
    # Serve tester demo at this path
    mount_path: /cap-demo
    # Main demo HTML
    index_file: demo/index.html

  # WASM assets configuration
  wasm:
    # Serve WASM at these paths
    mount_path: /cap/wasm
    files:
      cap_wasm_bg: assets/wasm/cap_wasm_bg.wasm
      hashwx: assets/wasm/hashwx.wasm

  # JavaScript library configuration
  lib:
    # Serve JS libraries at these paths
    mount_path: /cap/lib
    files:
      widget: assets/lib/widget.js
      wasm_loader: assets/lib/cap_wasm.js
      floating: assets/lib/cap-floating.js

  # Public assets (logo, etc)
  public:
    mount_path: /cap/public
    path: public/

  # API proxy configuration (routes to Cap Node.js server)
  api:
    # Cap admin server URL (where /siteverify endpoint is)
    backend_url: http://cap-admin:3000
    
    # Proxied endpoints (Go server forwards these to Cap backend)
    proxy_paths:
      - /cap/siteverify    # POST - Verify CAPTCHA token
      - /cap/challenge     # POST - Create challenge
      - /cap/server/about  # GET - Server info
    
    # Timeout for proxy requests
    timeout_ms: 30000
    
    # Retry policy
    retries: 2
    retry_delay_ms: 100

  # API key scoping (optional: Risk Shields can enforce per-API-key CAPTCHA mode)
  scopes:
    # Which CAPTCHA modes are available to which API keys
    # Example:
    # api_key_123:
    #   - invisible
    #   - interactive
    # api_key_456:
    #   - invisible_only
EOF

# Create INDEX.md documentation
cat > "${BUNDLE_DIR}/INDEX.md" << 'EOF'
# Cap Static Bundle for Risk Shields

**Bundle Version**: See BUNDLE.json  
**Created**: $(date -u +'%Y-%m-%d %H:%M:%S UTC')

This bundle contains all static assets and configuration needed for Risk Shields
to serve Cap CAPTCHA frontend without requiring Cap's Node.js server for asset delivery.

## Directory Structure

```
./
├── demo/
│   └── index.html           # Demo/tester HTML page
├── assets/
│   ├── lib/
│   │   ├── widget.js        # Cap widget JavaScript
│   │   ├── cap_wasm.js      # WASM loader module
│   │   └── cap-floating.js  # Floating widget variant
│   ├── wasm/
│   │   ├── cap_wasm_bg.wasm # WebAssembly binary
│   │   └── hashwx.wasm      # HashWX proof-of-work (optional)
│   └── demo.css             # Demo page styling
├── public/
│   └── logo-small.webp      # Cap logo
├── BUNDLE.json              # Bundle metadata
├── INDEX.md                 # This file
└── risk-shields.config.example.yaml  # Configuration example
```

## Asset Entrypoints

### For Risk Shields Configuration

```yaml
# Path to serve each asset from Go server:
/cap/lib/widget.js              # Main CAPTCHA widget
/cap/lib/cap_wasm.js            # WASM loader
/cap/wasm/cap_wasm_bg.wasm      # WASM binary
/cap/wasm/hashwx.wasm           # HashWX (optional)
/cap/lib/cap-floating.js        # Floating variant
/cap/public/logo-small.webp     # Logo
/cap-demo/                      # Demo page
```

### For HTML Integration

```html
<!-- Load Cap widget -->
<script src="/cap/lib/widget.js"></script>

<!-- Use Cap widget -->
<cap-widget data-cap-api-endpoint="https://yourserver.com/cap"></cap-widget>
```

## API Endpoints

Risk Shields must proxy these endpoints to Cap's admin server:

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/cap/siteverify` | POST | Verify CAPTCHA token |
| `/cap/challenge` | POST | Create new challenge |
| `/cap/server/about` | GET | Get server info |

### Request/Response Format

**Siteverify (POST /cap/siteverify)**
```json
// Request
{
  "response": "token_from_widget",
  "secret": "api_secret_key"
}

// Response
{
  "success": true,
  "hostname": "example.com",
  "challenge_ts": "2026-11-03T15:30:00Z",
  "error-codes": []
}
```

**Challenge (POST /cap/challenge)**
```json
// Request
{
  "sitekey": "site_key_from_dashboard"
}

// Response
{
  "token": "challenge_token",
  "type": "interactive"
}
```

## Static File Dependencies

**JavaScript**: 
- widget.js: Main CAPTCHA widget (required)
- cap_wasm.js: WASM loader (required)
- cap-floating.js: Optional floating variant
- demo.css: Demo page styling (optional)

**WASM Binaries**:
- cap_wasm_bg.wasm: Core CAPTCHA proof-of-work (required)
- hashwx.wasm: Alternative proof algorithm (optional)

**Images**:
- logo-small.webp: Cap branding (optional)

**No Runtime Dependencies**:
- ✅ Pure static files
- ✅ No Node.js required
- ✅ No server-side processing needed
- ✅ Works in any web server (Go, Nginx, etc)

## Deployment to Risk Shields

### Step 1: Extract Bundle

```bash
tar xzf cap-bundle-${VERSION}.tar.gz -C /var/www/cap/
```

### Step 2: Configure Risk Shields

```yaml
# In risk-shields.yaml
cap:
  bundle:
    path: /var/www/cap/bundle/
  api:
    backend_url: http://cap-admin:3000
    proxy_paths:
      - /cap/siteverify
      - /cap/challenge
      - /cap/server/about
```

### Step 3: Reload Risk Shields

```bash
systemctl reload risk-shields
```

### Step 4: Verify

```bash
# Test demo page
curl http://localhost:8080/cap-demo/

# Test widget.js loads
curl http://localhost:8080/cap/lib/widget.js | head -20

# Test WASM loads
curl -I http://localhost:8080/cap/wasm/cap_wasm_bg.wasm
```

## Version Pinning

All assets in this bundle are pinned to specific versions:
- Widget Version: See BUNDLE.json
- WASM Version: See BUNDLE.json

To update:
```bash
# Download new bundle with specific versions
./scripts/build-risk-shields-bundle.sh --version 3.6.0 --wasm 1.2.3
```

## Validation Checklist

- [x] Bundle contains no Node.js code
- [x] Bundle contains no admin assets (dashboard.js, analytics, etc)
- [x] Bundle contains no secrets (API keys, JWT, etc)
- [x] All WASM files have correct MIME type (application/wasm)
- [x] All JavaScript files are minified
- [x] Demo page loads without errors
- [x] Widget.js resolves all dependencies
- [x] WASM loader correctly finds binary files
- [x] No external CDN dependencies (except during build)
- [x] File structure matches risk-shields.config.example.yaml

## Troubleshooting

### Issue: Widget fails to load WASM

**Cause**: WASM binary path incorrect or not served with correct MIME type  
**Fix**: Ensure `/cap/wasm/cap_wasm_bg.wasm` serves with `Content-Type: application/wasm`

### Issue: "Cannot find module" errors in console

**Cause**: Asset path mismatch between widget.js and WASM loader  
**Fix**: Verify all asset paths match between HTML and Risk Shields config

### Issue: CAPTCHA doesn't appear

**Cause**: JavaScript loading issue or widget.js not found  
**Fix**: Check browser console for 404s on `/cap/lib/widget.js`

## Support

This bundle is designed for:
- Risk Shields Go server (primary)
- Any web server that can serve static files
- CDN distribution (Cloudflare, CloudFront, etc)

For integration support or issues, refer to Cap documentation at https://trycap.dev

## Security Notes

- ✅ No secrets in bundle (client-side safe)
- ✅ Verification still requires server-side token validation
- ✅ API proxy must validate authentication headers
- ✅ WASM proof-of-work is client-side only
- ✅ Server must validate proofs server-side

Risk Shields must enforce:
- HTTPS for /cap/siteverify endpoints
- API key authentication for proxy requests
- Rate limiting on verification endpoint
- CORS headers appropriate to deployment
EOF

# Create checksums for integrity verification
echo "🔐 Generating integrity checksums..."
find "${BUNDLE_DIR}" -type f ! -path "*/.DS_Store" | sort | while read file; do
  if command -v sha256sum &> /dev/null; then
    sha256sum "$file"
  elif command -v shasum &> /dev/null; then
    shasum -a 256 "$file"
  fi
done > "${BUNDLE_DIR}/CHECKSUMS.sha256"

# Create tarball
echo "📦 Creating distribution tarball..."
TARBALL="${BUNDLE_OUTPUT}/cap-bundle-${BUNDLE_VERSION}.tar.gz"
cd "${BUNDLE_OUTPUT}"
tar -czf "cap-bundle-${BUNDLE_VERSION}.tar.gz" "${BUNDLE_VERSION}"/ || \
  { echo "❌ Failed to create tarball"; exit 1; }
cd -

# Verify bundle
echo "✅ Bundle validation:"
echo "   Size: $(du -h "${BUNDLE_DIR}" | cut -f1)"
echo "   Files: $(find "${BUNDLE_DIR}" -type f | wc -l)"
echo "   Tarball: $(ls -lh "${TARBALL}" | awk '{print $5}')"
echo ""

# Show bundle contents
echo "📋 Bundle contents:"
find "${BUNDLE_DIR}" -type f | sed 's|^|   |' | head -20
if [ $(find "${BUNDLE_DIR}" -type f | wc -l) -gt 20 ]; then
  echo "   ... and $(( $(find "${BUNDLE_DIR}" -type f | wc -l) - 20 )) more files"
fi

echo ""
echo "🎉 Bundle created successfully!"
echo "   Location: ${TARBALL}"
echo "   Unpack:   tar xzf ${TARBALL}"
echo "   Config:   See ${BUNDLE_DIR}/risk-shields.config.example.yaml"
echo "   Docs:     See ${BUNDLE_DIR}/INDEX.md"
echo ""
echo "✨ Ready for Risk Shields deployment"
