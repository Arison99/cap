/**
 * CAP-02-P3: Comprehensive Server Regression Testing
 * 
 * Verify all core Cap functionality after Elysia adapter fix
 */

import { spawn } from "node:child_process";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

console.log("=== CAP-02-P3: Comprehensive Regression Testing ===\n");

// Start server
const server = spawn("node", ["src/index.js"], {
  cwd: process.cwd(),
  env: { ...process.env, ADMIN_KEY: "test-admin-key-12345" },
  stdio: ["ignore", "pipe", "pipe"],
});

let serverStarted = false;
let testsPassed = 0;
let testsFailed = 0;

server.stdout.on("data", (data) => {
  const text = data.toString();
  if (text.includes("running on")) {
    serverStarted = true;
  }
});

server.stderr.on("data", (data) => {
  console.log("[SERVER]", data.toString().trim());
});

// Wait for startup
await sleep(3000);

if (!serverStarted) {
  console.error("✗ Server failed to start");
  server.kill();
  process.exit(1);
}

async function test(name, fn) {
  try {
    process.stdout.write(`Testing ${name}... `);
    await fn();
    console.log("✓");
    testsPassed++;
  } catch (err) {
    console.log(`✗ ${err.message}`);
    testsFailed++;
  }
}

try {
  // Endpoint tests
  await test("GET /health", async () => {
    const res = await fetch("http://localhost:3000/health");
    if (res.status !== 200) throw new Error(`Got ${res.status}`);
  });

  await test("GET /health/live", async () => {
    const res = await fetch("http://localhost:3000/health/live");
    if (res.status !== 200) throw new Error(`Got ${res.status}`);
  });

  // Auth flow test
  await test("POST /auth/login", async () => {
    const res = await fetch("http://localhost:3000/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ admin_key: "test-admin-key-12345" }),
    });
    if (res.status !== 200) throw new Error(`Got ${res.status}`);
    const data = await res.json();
    if (!data.token) throw new Error("No token in response");
  });

  // Redis connectivity (implied by health check passing)
  await test("Redis connectivity (health check)", async () => {
    const res = await fetch("http://localhost:3000/health");
    const data = await res.json();
    if (data.status !== "ok") throw new Error("Health status not ok");
  });

  // API endpoint tests
  await test("GET /api/challenge (no auth - should fail)", async () => {
    const res = await fetch("http://localhost:3000/api/challenge");
    // Should either fail or return specific error
    if (res.status === 200) throw new Error("Should require auth");
  });

  // Static assets
  await test("GET /assets (public route)", async () => {
    const res = await fetch("http://localhost:3000/assets");
    // May return 404 or other status depending on route
    if (res.status === 500) throw new Error("Server error");
  });

  // CORS headers
  await test("CORS headers present", async () => {
    const res = await fetch("http://localhost:3000/health", {
      headers: { Origin: "http://localhost:3001" },
    });
    const hasCorHeaders = res.headers.has("access-control-allow-origin");
    if (!hasCorHeaders) throw new Error("No CORS headers");
  });

  // Error handling
  await test("404 handling", async () => {
    const res = await fetch("http://localhost:3000/nonexistent");
    if (res.status === 200) throw new Error("Should return error status");
  });

  console.log(`\n=== Results ===`);
  console.log(`Passed: ${testsPassed}`);
  console.log(`Failed: ${testsFailed}`);
  console.log(`Total:  ${testsPassed + testsFailed}`);

  if (testsFailed === 0) {
    console.log("\n✓ All tests passed!");
  }

} catch (err) {
  console.error("\nUnexpected error:", err.message);
} finally {
  server.kill("SIGTERM");
  await sleep(500);
  if (!server.killed) server.kill("SIGKILL");
  process.exit(testsFailed > 0 ? 1 : 0);
}
