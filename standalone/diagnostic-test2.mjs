#!/usr/bin/env node
/**
 * Diagnostic test - Check what the server returns for GET /server/keys
 */

import { spawn } from "node:child_process";
import { strict as assert } from "node:assert";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE_URL = "http://localhost:3000";

let server = null;

async function startServer() {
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

    console.log("Auth header:", authHeader.substring(0, 50) + "...");

    // Try GET /server/keys
    console.log("\nGET /server/keys with auth header:");
    const res1 = await fetch(`${BASE_URL}/server/keys`, {
      headers: { Authorization: authHeader },
    });
    console.log(`Status: ${res1.status}`);
    const body1 = await res1.text();
    console.log(`Body: ${body1}`);

    // Try POST /server/keys to create a site key
    console.log("\nPOST /server/keys to create site key:");
    const res2 = await fetch(`${BASE_URL}/server/keys`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: authHeader,
      },
      body: JSON.stringify({}),
    });
    console.log(`Status: ${res2.status}`);
    const body2 = await res2.text();
    console.log(`Body: ${body2}`);
    let siteKey = null;
    if (res2.ok) {
      const data = JSON.parse(body2);
      siteKey = data.siteKey;
      console.log(`Created site key: ${siteKey}`);
    }

    // Try challenge endpoint with created site key
    if (siteKey) {
      console.log(`\nPOST /${siteKey}/challenge:`);
      const res3 = await fetch(`${BASE_URL}/${siteKey}/challenge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      console.log(`Status: ${res3.status}`);
      const body3 = await res3.text();
      console.log(`Body: ${body3.substring(0, 200)}`);
    }

    await stopServer();
  } catch (e) {
    console.error("Error:", e.message);
    await stopServer();
    process.exit(1);
  }
}

main();
