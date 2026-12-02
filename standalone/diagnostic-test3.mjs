#!/usr/bin/env node
/**
 * Diagnostic test with server error logging
 */

import { spawn } from "node:child_process";
import { strict as assert } from "node:assert";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE_URL = "http://localhost:3000";

let server = null;
let serverOutput = "";

async function startServer() {
  server = spawn("node", ["src/index.js"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      ADMIN_KEY: "test-admin-key-secure-12345",
      REDIS_URL: process.env.REDIS_URL || "redis://localhost:6379",
      SHOW_ERRORS: "true", // Enable error details
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  // Capture server output
  server.stdout.on("data", (data) => {
    serverOutput += data.toString();
    console.log("[SERVER OUT]", data.toString().trim());
  });
  server.stderr.on("data", (data) => {
    serverOutput += data.toString();
    console.log("[SERVER ERR]", data.toString().trim());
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
    const hashedToken = loginData.hashed_token;
    const authHeader = `Bearer ${btoa(JSON.stringify({token: sessionToken, hash: hashedToken}))}`;

    // Try GET /server/keys
    console.log("\nGET /server/keys with auth header:");
    const res1 = await fetch(`${BASE_URL}/server/keys`, {
      headers: { Authorization: authHeader },
    });
    console.log(`Status: ${res1.status}`);
    const body1 = await res1.json();
    console.log(`Body:`, JSON.stringify(body1, null, 2));

    await sleep(1000);
    await stopServer();
  } catch (e) {
    console.error("Error:", e.message);
    await stopServer();
    process.exit(1);
  }
}

main();
