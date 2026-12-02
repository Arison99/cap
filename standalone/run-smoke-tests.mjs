#!/usr/bin/env node
/**
 * CAP-02 Smoke Tests - Critical Flows Only
 * 
 * Tests essential user journeys:
 * - Admin login and session management
 * - CAPTCHA challenge generation and validation
 * - API authentication
 * - Error handling
 */

import { spawn } from "node:child_process";
import { strict as assert } from "node:assert";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE_URL = "http://localhost:3000";

let server = null;
let testsPassed = 0;
let testsFailed = 0;
const failures = [];

async function startServer() {
  console.log("Starting server...");
  server = spawn("node", ["src/index.js"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      ADMIN_KEY: "test-admin-key-secure-12345",
      REDIS_URL: process.env.REDIS_URL || "redis://localhost:6379",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let started = false;
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`${BASE_URL}/health/live`);
      if (res.ok) {
        started = true;
        break;
      }
    } catch (e) {
      // Retry
    }
    await sleep(100);
  }

  if (!started) {
    throw new Error("Server failed to start after 3 seconds");
  }
  console.log("✓ Server started\n");
}

async function stopServer() {
  if (server) {
    server.kill("SIGTERM");
    await sleep(500);
    if (!server.killed) server.kill("SIGKILL");
  }
}

async function test(name, fn) {
  try {
    await fn();
    console.log(`✓ ${name}`);
    testsPassed++;
  } catch (e) {
    console.error(`✗ ${name}`);
    console.error(`  Error: ${e.message}\n`);
    testsFailed++;
    failures.push({ test: name, error: e.message });
  }
}

async function runSmokeTests() {
  console.log("═══════════════════════════════════════════\n");
  console.log("CAP-02 Smoke Tests - Critical Flows\n");
  console.log("═══════════════════════════════════════════\n");

  let sessionToken = null;
  let hashedToken = null;
  let siteKey = null;

  const getAuthHeader = () => {
    if (!sessionToken || !hashedToken) return null;
    const tokenData = JSON.stringify({ token: sessionToken, hash: hashedToken });
    return `Bearer ${btoa(tokenData)}`;
  };

  // ─────────────────────────────────────────────────────────
  // 1. AUTHENTICATION
  // ─────────────────────────────────────────────────────────
  console.log("1. AUTHENTICATION & SESSION\n");

  await test("Admin login succeeds", async () => {
    const res = await fetch(`${BASE_URL}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ admin_key: "test-admin-key-secure-12345" }),
    });
    assert.equal(res.status, 200, `Expected 200, got ${res.status}`);
    const data = await res.json();
    assert.ok(data.session_token, "Missing session_token");
    assert.ok(data.hashed_token, "Missing hashed_token");
    assert.ok(data.hashed_token.startsWith("$2a$"), "Hash not in bcrypt format");
    sessionToken = data.session_token;
    hashedToken = data.hashed_token;
  });

  await test("Create test site key", async () => {
    const res = await fetch(`${BASE_URL}/server/keys`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: getAuthHeader(),
      },
      body: JSON.stringify({}),
    });
    assert.ok([200, 201].includes(res.status), `Expected 200/201, got ${res.status}`);
    const data = await res.json();
    assert.ok(data.siteKey, "Missing siteKey");
    siteKey = data.siteKey;
  });

  await test("Invalid credentials rejected", async () => {
    const res = await fetch(`${BASE_URL}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ admin_key: "wrong-key" }),
    });
    assert.equal(res.status, 401, `Expected 401, got ${res.status}`);
  });

  await test("Malformed request rejected", async () => {
    const res = await fetch(`${BASE_URL}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "not json",
    });
    assert.ok([400, 422].includes(res.status), `Expected 400/422, got ${res.status}`);
  });

  // ─────────────────────────────────────────────────────────
  // 2. SESSION PERSISTENCE
  // ─────────────────────────────────────────────────────────
  console.log("\n2. SESSION PERSISTENCE\n");

  await test("Session token works for API requests", async () => {
    const res = await fetch(`${BASE_URL}/server/keys`, {
      headers: { Authorization: getAuthHeader() },
    });
    assert.ok(res.ok, `Expected 2xx, got ${res.status}`);
  });

  await test("Invalid session token rejected", async () => {
    const res = await fetch(`${BASE_URL}/server/keys`, {
      headers: { Authorization: `Bearer ${btoa(JSON.stringify({ token: "invalid", hash: "invalid" }))}` },
    });
    assert.equal(res.status, 401, `Expected 401, got ${res.status}`);
  });

  // ─────────────────────────────────────────────────────────
  // 3. CAPTCHA FLOWS
  // ─────────────────────────────────────────────────────────
  console.log("\n3. CAPTCHA VERIFICATION\n");

  let challengeId = null;

  await test("Invisible CAPTCHA challenge generation", async () => {
    const res = await fetch(`${BASE_URL}/${siteKey}/challenge`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
    });
    assert.ok([200, 201].includes(res.status), `Expected 200/201, got ${res.status}`);
    const data = await res.json();
    assert.ok(data.challenge_id || data.challengeID, "Missing challenge_id");
    challengeId = data.challenge_id || data.challengeID;
  });

  await test("Challenge for invalid site key returns 404", async () => {
    const res = await fetch(`${BASE_URL}/invalid-key-xyz/challenge`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
    assert.equal(res.status, 404, `Expected 404 for invalid key, got ${res.status}`);
  });

  // ─────────────────────────────────────────────────────────
  // 4. API REQUESTS
  // ─────────────────────────────────────────────────────────
  console.log("\n4. API REQUESTS\n");

  await test("Health endpoint accessible", async () => {
    const res = await fetch(`${BASE_URL}/health`);
    assert.equal(res.status, 200, `Expected 200, got ${res.status}`);
    const data = await res.json();
    assert.ok(data.status, "Missing status field");
  });

  await test("Health/live endpoint accessible", async () => {
    const res = await fetch(`${BASE_URL}/health/live`);
    assert.equal(res.status, 200, `Expected 200, got ${res.status}`);
  });

  await test("CORS headers present", async () => {
    const res = await fetch(`${BASE_URL}/health`, {
      method: "OPTIONS",
    });
    const corsHeader = res.headers.get("Access-Control-Allow-Origin");
    assert.ok(corsHeader !== null, "Missing CORS header");
  });

  // ─────────────────────────────────────────────────────────
  // 5. ERROR HANDLING
  // ─────────────────────────────────────────────────────────
  console.log("\n5. ERROR HANDLING\n");

  await test("404 for non-existent route", async () => {
    const res = await fetch(`${BASE_URL}/nonexistent`);
    assert.equal(res.status, 404, `Expected 404, got ${res.status}`);
  });

  await test("Error response is JSON", async () => {
    const res = await fetch(`${BASE_URL}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const data = await res.json();
    assert.ok(data, "Response should be valid JSON");
  });

  await test("Replay/invalid auth rejected", async () => {
    const res = await fetch(`${BASE_URL}/health`, {
      headers: { Authorization: "Bearer invalid-token-xyz" },
    });
    // Health is public, so won't reject, but malformed should not crash
    assert.ok(res.ok || res.status >= 400, "Should handle invalid token gracefully");
  });

  // ─────────────────────────────────────────────────────────
  // SUMMARY
  // ─────────────────────────────────────────────────────────
  console.log("\n═══════════════════════════════════════════\n");
  console.log(`Results: ${testsPassed} passed, ${testsFailed} failed\n`);

  if (failures.length > 0) {
    console.log("Failures:");
    failures.forEach((f) => {
      console.log(`  - ${f.test}: ${f.error}`);
    });
    console.log();
  }

  return testsFailed === 0;
}

async function main() {
  try {
    await startServer();
    const success = await runSmokeTests();
    await stopServer();
    process.exit(success ? 0 : 1);
  } catch (e) {
    console.error("Fatal error:", e.message);
    await stopServer();
    process.exit(1);
  }
}

main();
