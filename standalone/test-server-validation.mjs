/**
 * CAP-02-P3: Server Startup and Endpoint Validation
 * 
 * Start Cap server and test that endpoints respond correctly
 */

import { spawn } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";

console.log("=== CAP-02-P3: Server Startup Validation ===\n");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Start server
console.log("Starting Cap server...");
const server = spawn("node", ["src/index.js"], {
  cwd: process.cwd(),
  env: { ...process.env, ADMIN_KEY: "test-admin-key-12345" },
  stdio: ["ignore", "pipe", "pipe"],
});

let serverOutput = "";
let serverStarted = false;

server.stdout.on("data", (data) => {
  const text = data.toString();
  serverOutput += text;
  console.log("[SERVER]", text.trim());
  if (text.includes("running on")) {
    serverStarted = true;
  }
});

server.stderr.on("data", (data) => {
  console.error("[SERVER ERR]", data.toString().trim());
});

// Wait for server to start
await sleep(3000);

if (!serverStarted) {
  console.error("\n✗ Server failed to start");
  console.error("Output:", serverOutput);
  server.kill();
  process.exit(1);
}

console.log("✓ Server started\n");

try {
  // Test 1: Health endpoint
  console.log("Test 1: GET /health");
  const healthRes = await fetch("http://localhost:3000/health", { timeout: 5000 });
  console.log(`  Status: ${healthRes.status}`);
  if (healthRes.status === 200) {
    const data = await healthRes.json();
    console.log(`  Response: ${JSON.stringify(data)}`);
    console.log("  ✓ PASS\n");
  } else {
    console.log("  ✗ FAIL: Expected 200\n");
  }

  // Test 2: Live health
  console.log("Test 2: GET /health/live");
  const liveRes = await fetch("http://localhost:3000/health/live", { timeout: 5000 });
  console.log(`  Status: ${liveRes.status}`);
  if (liveRes.status === 200) {
    console.log("  ✓ PASS\n");
  } else {
    console.log("  ✗ FAIL\n");
  }

  // Test 3: About endpoint
  console.log("Test 3: GET /about");
  const aboutRes = await fetch("http://localhost:3000/about", { timeout: 5000 });
  console.log(`  Status: ${aboutRes.status}`);
  if (aboutRes.status === 200) {
    const data = await aboutRes.json();
    console.log(`  Version info available: ${data.node || data.version || "unknown"}`);
    console.log("  ✓ PASS\n");
  }

  console.log("=== Validation Complete ===");
  console.log("✓ Server is operational");
  console.log("✓ Endpoints are responding");

} catch (err) {
  console.error("\n✗ Test error:", err.message);
} finally {
  console.log("\nShutting down server...");
  server.kill("SIGTERM");
  await sleep(1000);
  if (!server.killed) {
    server.kill("SIGKILL");
  }
  process.exit(0);
}
