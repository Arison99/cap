#!/usr/bin/env node

/**
 * Test script for PostgreSQL-backed Cap endpoints
 * Tests CRUD operations on site keys
 */

import http from "node:http";

const baseUrl = "http://localhost:3000";
const adminKey = process.env.ADMIN_KEY || "admin-test-key-123";

let bearerToken = null;
function logResult(result) {
  console.log("  Status:", result.status);
  console.log("  Response:", typeof result.data === "string" ? result.data : JSON.stringify(result.data, null, 2));
  if (result.error) console.log("  Error:", result.error);
}
function makeRequest(method, path, body = null, useAuth = true) {
  return new Promise((resolve) => {
    const options = {
      hostname: "localhost",
      port: 3000,
      path: path,
      method: method,
      headers: {
        "Content-Type": "application/json",
      },
    };

    if (useAuth && bearerToken) {
      options.headers.Authorization = `Bearer ${bearerToken}`;
    }

    const req = http.request(options, (res) => {
      let data = "";

      res.on("data", (chunk) => {
        data += chunk;
      });

      res.on("end", () => {
        let parsed = null;
        try {
          parsed = JSON.parse(data);
        } catch {}

        resolve({
          status: res.statusCode,
          data: parsed || data,
        });
      });
    });

    req.on("error", (err) => {
      console.error(`Request error: ${err.message}`);
      resolve({ status: 0, error: err.message });
    });

    if (body) {
      req.write(JSON.stringify(body));
    }

    req.end();
  });
}

async function runTests() {
  console.log("\n========================================");
  console.log("Cap PostgreSQL Endpoint Tests");
  console.log("========================================\n");

  // Step 1: Authenticate
  console.log("Step 1: Authenticate with /auth/login");
  let result = await makeRequest("POST", "/auth/login", {
    admin_key: adminKey,
  }, false);
  logResult(result);
  
  if (result.status !== 200 || !result.data?.session_token) {
    console.log(`  âœ— Authentication failed!`);
    console.log(`  Response:`, result.data);
    process.exit(1);
  }

  // Prepare bearer token for subsequent requests
  const { session_token, hashed_token } = result.data;
  const tokenJson = JSON.stringify({ token: session_token, hash: hashed_token });
  bearerToken = Buffer.from(tokenJson).toString("base64");
  console.log(`  âœ“ Got session token, ready for API requests\n`);

  // Test 1: Health check
  console.log("Test 1: Health Check");
  result = await makeRequest("GET", "/health", null, false);
  logResult(result);
  console.log(`  Response:`, result.data);

  // Test 2: Get all keys
  console.log("\nTest 2: Get All Keys");
  result = await makeRequest("GET", "/server/keys");
  logResult(result);
  console.log(`  Success:`, result.status === 200);

  // Test 3: Create a new site key
  console.log("\nTest 3: Create Site Key");
  result = await makeRequest("POST", "/server/keys", {
    siteKey: "postgres-test-key-1",
    config: { allowedOrigins: ["http://localhost:3000"] },
    name: "PostgreSQL Test Key 1",
  });
  logResult(result);
  console.log(`  Success:`, result.status === 201 || result.status === 200);
  const createdSuccessfully = result.status === 201 || result.status === 200;

  // Test 4: Get the created key
  if (createdSuccessfully) {
    console.log("\nTest 4: Get Specific Key");
    result = await makeRequest("GET", "/server/keys/postgres-test-key-1");
    logResult(result);
    console.log(`  Success:`, result.status === 200);
  }

  // Test 5: Update the key config
  if (createdSuccessfully) {
    console.log("\nTest 5: Update Key Config");
    result = await makeRequest("PUT", "/server/keys/postgres-test-key-1/config", {
      config: { allowedOrigins: ["http://example.com"] },
    });
    logResult(result);
    console.log(`  Success:`, result.status === 200);
  }

  // Test 6: Get all keys (should have 1 key now)
  console.log("\nTest 6: Get All Keys (After Create)");
  result = await makeRequest("GET", "/server/keys");
  logResult(result);
  console.log(`  Success:`, result.status === 200 && Array.isArray(result.data));

  // Test 7: Delete the key
  if (createdSuccessfully) {
    console.log("\nTest 7: Delete Key");
    result = await makeRequest("DELETE", "/server/keys/postgres-test-key-1");
    logResult(result);
    console.log(`  Success:`, result.status === 200);
  }

  // Test 8: Try to get deleted key (should return 404)
  if (createdSuccessfully) {
    console.log("\nTest 8: Get Deleted Key (Should Fail with 404)");
    result = await makeRequest("GET", "/server/keys/postgres-test-key-1");
    logResult(result);
    console.log(`  Correctly returned 404:`, result.status === 404);
  }

  console.log("\n========================================");
  console.log("Tests Complete");
  console.log("========================================\n");

  process.exit(0);
}

console.log("Waiting for server to be ready...");
setTimeout(runTests, 2000);






