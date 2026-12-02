Set-Location $PSScriptRoot
$env:DATABASE_URL = "postgresql://shield:plmnbvcxz@localhost:5433/cap"
$env:ADMIN_KEY = "admin-test-key-123"
$process = Start-Process -FilePath "node" -ArgumentList "src/index.js" -NoNewWindow -PassThru
try {
  $ready = $false
  1..30 | ForEach-Object {
    if (-not $ready) {
      try { Invoke-WebRequest -Uri "http://localhost:3000/health" -TimeoutSec 1 -ErrorAction Stop | Out-Null; $ready = $true }
      catch { Start-Sleep -Milliseconds 100 }
    }
  }
  if (-not $ready) { throw "Server did not become ready within 3 seconds" }

  try {
    $health = Invoke-WebRequest -Uri "http://localhost:3000/health" -TimeoutSec 5
    "✓ Health: $($health.StatusCode)"
  } catch {
    "✗ Health failed: $($_.Exception.Message)"
  }

  try {
    $headers = @{"Authorization" = "Bearer admin-test-key-123"}
    $keys = Invoke-WebRequest -Uri "http://localhost:3000/keys" -Headers $headers -TimeoutSec 5
    "✓ GET /keys: $($keys.StatusCode) - Content-Length: $($keys.Content.Length)"
  } catch {
    "✗ GET /keys failed: $($_.Exception.Response.StatusCode)"
  }

  try {
    $headers = @{"Authorization" = "Bearer admin-test-key-123"; "Content-Type" = "application/json"}
    $body = '{"siteKey":"postgres-test-001","config":{"allowedOrigins":["http://test.local"]},"name":"PostgreSQL Test Key"}'
    $create = Invoke-WebRequest -Uri "http://localhost:3000/keys" -Method POST -Headers $headers -Body $body -TimeoutSec 5
    "✓ POST /keys: $($create.StatusCode)"
    $create.Content | ConvertFrom-Json | ConvertTo-Json | Write-Host
  } catch {
    "✗ POST /keys failed: $($_.Exception.Response.StatusCode) - $($_.Exception.Message)"
  }

  try {
    $headers = @{"Authorization" = "Bearer admin-test-key-123"}
    $get = Invoke-WebRequest -Uri "http://localhost:3000/keys/postgres-test-001" -Headers $headers -TimeoutSec 5
    "✓ GET /keys/postgres-test-001: $($get.StatusCode)"
    $get.Content | ConvertFrom-Json | ConvertTo-Json | Write-Host
  } catch {
    "✗ GET /keys/postgres-test-001 failed: $($_.Exception.Response.StatusCode)"
  }
} finally {
  if ($process -and -not $process.HasExited) { Stop-Process -Id $process.Id -Force -ErrorAction SilentlyContinue }
}
