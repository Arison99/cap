#!/usr/bin/env node
/**
 * Diagnostic test - Check what the server returns for /cap/challenge
 */

import { spawn } from "node:child_process";
import { strict as assert } from "node:assert";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE_URL = "http://localhost:3000";

let server = null;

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

async function main() {
  try {
    await startServer();

    // Get session token first
    const loginRes = await fetch(`${BASE_URL}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ admin_key: "test-admin-key-secure-12345" }),
    });
    const loginData = await loginRes.json();
    const sessionToken = loginData.session_token;
    console.log("Session token:", sessionToken);

    // Try the /cap/challenge endpoint
    console.log("\n1. Trying POST /cap/challenge with session token...");
    const res1 = await fetch(`${BASE_URL}/cap/challenge`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({}),
    });
    console.log(`Status: ${res1.status}`);
    const body1 = await res1.text();
    console.log(`Body: ${body1}\n`);

    // Try without leading slash
    console.log("2. Trying POST cap/challenge (without leading slash)...");
    const res2 = await fetch(`${BASE_URL}cap/challenge`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({}),
    });
    console.log(`Status: ${res2.status}`);
    const body2 = await res2.text();
    console.log(`Body: ${body2}\n`);

    // Try with a test site key
    console.log("3. Trying POST /test/challenge (test as siteKey)...");
    const res3 = await fetch(`${BASE_URL}/test/challenge`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${sessionToken}`,
      },
      body: JSON.stringify({}),
    });
    console.log(`Status: ${res3.status}`);
    const body3 = await res3.text();
    console.log(`Body: ${body3}\n`);

    // Check what routes are available
    console.log("4. GET /health to confirm server is working...");
    const res4 = await fetch(`${BASE_URL}/health`);
    console.log(`Status: ${res4.status}`);
    const body4 = await res4.json();
    console.log(`Body: ${JSON.stringify(body4)}\n`);

    await stopServer();
  } catch (e) {
    console.error("Error:", e.message);
    await stopServer();
    process.exit(1);
  }
}

main();
