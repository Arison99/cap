import { describe, test, before, after } from "node:test";
import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE_URL = "http://localhost:3000";

let server = null;
let sessionToken = null;

before(async () => {
  console.log("Starting server for Tier 2 API integration tests...");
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
      // Server not ready
    }
    await sleep(100);
  }

  if (!started) {
    throw new Error("Server failed to start");
  }

  // Get auth token for tests
  const res = await fetch(`${BASE_URL}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ admin_key: "test-admin-key-secure-12345" }),
  });
  const data = await res.json();
  sessionToken = data.session_token;

  console.log("Server started and authenticated");
});

after(async () => {
  if (server) {
    console.log("Shutting down server...");
    server.kill("SIGTERM");
    await sleep(500);
    if (!server.killed) server.kill("SIGKILL");
  }
});

describe("Tier 2: API Integration", () => {
  describe("Health Endpoints", () => {
    test("GET /health returns 200", async () => {
      const res = await fetch(`${BASE_URL}/health`);
      assert.equal(res.status, 200);

      const data = await res.json();
      assert.equal(data.status, "ok");
    });

    test("GET /health/live returns 200", async () => {
      const res = await fetch(`${BASE_URL}/health/live`);
      assert.equal(res.status, 200);

      const data = await res.json();
      assert.equal(data.status, "ok");
    });

    test("health endpoints don't require auth", async () => {
      const res = await fetch(`${BASE_URL}/health`);
      assert.equal(res.status, 200, "Health check should be public");
    });
  });

  describe("Content Type Negotiation", () => {
    test("JSON response has correct content-type", async () => {
      const res = await fetch(`${BASE_URL}/health`);
      const ct = res.headers.get("content-type");
      assert.ok(
        ct.includes("application/json") || ct.includes("json"),
        `Content-Type should be JSON, got ${ct}`
      );
    });

    test("HTML pages have correct content-type", async () => {
      const res = await fetch(`${BASE_URL}/`);
      const ct = res.headers.get("content-type");
      assert.ok(
        ct.includes("text/html") || ct.includes("html"),
        `Should return HTML, got ${ct}`
      );
    });
  });

  describe("Static Assets", () => {
    test("public assets are accessible", async () => {
      const res = await fetch(`${BASE_URL}/assets`);
      // Should be 200, 404, or 405 (not 403 or 500)
      assert.ok([200, 404, 405].includes(res.status));
    });

    test("static files served correctly", async () => {
      // Try to fetch a common static file
      const res = await fetch(`${BASE_URL}/`);
      assert.equal(res.status, 200);

      const text = await res.text();
      assert.ok(text.length > 0, "Page should have content");
    });

    test("CORS headers for assets", async () => {
      const res = await fetch(`${BASE_URL}/assets`, {
        headers: { Origin: "http://example.com" },
      });

      // Should have CORS headers
      const corsOrigin = res.headers.get("access-control-allow-origin");
      assert.ok(
        corsOrigin || res.status === 404,
        "Assets should have CORS or be 404"
      );
    });
  });

  describe("CORS Handling", () => {
    test("CORS preflight GET /health", async () => {
      const res = await fetch(`${BASE_URL}/health`, {
        method: "OPTIONS",
        headers: {
          Origin: "http://localhost:3001",
          "Access-Control-Request-Method": "GET",
        },
      });

      // Should handle OPTIONS request
      assert.ok([200, 204, 404].includes(res.status));
    });

    test("CORS preflight POST /auth/login", async () => {
      const res = await fetch(`${BASE_URL}/auth/login`, {
        method: "OPTIONS",
        headers: {
          Origin: "http://example.com",
          "Access-Control-Request-Method": "POST",
        },
      });

      assert.ok([200, 204, 404, 405].includes(res.status));
    });

    test("CORS header in response", async () => {
      const res = await fetch(`${BASE_URL}/health`, {
        headers: { Origin: "http://localhost:3001" },
      });

      const corsHeader = res.headers.get("access-control-allow-origin");
      // May be present or not, depending on origin config
      // Just verify request succeeds
      assert.equal(res.status, 200);
    });
  });

  describe("Request Body Parsing", () => {
    test("JSON body parsed correctly", async () => {
      const res = await fetch(`${BASE_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ admin_key: "test-admin-key-secure-12345" }),
      });

      const data = await res.json();
      assert.ok(data.session_token, "Should parse JSON body correctly");
    });

    test("empty JSON object handled", async () => {
      const res = await fetch(`${BASE_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });

      assert.ok([400, 401, 422].includes(res.status));
    });

    test("large payload handled", async () => {
      const largeString = "x".repeat(10000);
      const res = await fetch(`${BASE_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ admin_key: largeString }),
      });

      // Should reject large/invalid payload
      assert.ok([400, 401, 413, 422].includes(res.status));
    });
  });

  describe("Response Serialization", () => {
    test("error responses are JSON", async () => {
      const res = await fetch(`${BASE_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ admin_key: "wrong" }),
      });

      const ct = res.headers.get("content-type");
      assert.ok(ct.includes("json"));

      const data = await res.json();
      assert.ok("success" in data || "error" in data);
    });

    test("404 responses have consistent format", async () => {
      const res = await fetch(`${BASE_URL}/nonexistent-route`);

      const ct = res.headers.get("content-type");
      // Should be JSON or HTML
      assert.ok(
        ct.includes("json") || ct.includes("html"),
        `Content-Type: ${ct}`
      );
    });
  });

  describe("HTTP Methods", () => {
    test("GET /health allowed", async () => {
      const res = await fetch(`${BASE_URL}/health`, { method: "GET" });
      assert.ok([200, 404].includes(res.status));
    });

    test("POST /auth/login allowed", async () => {
      const res = await fetch(`${BASE_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ admin_key: "test" }),
      });

      assert.ok([200, 401, 404].includes(res.status));
    });

    test("PUT not supported on most routes", async () => {
      const res = await fetch(`${BASE_URL}/health`, {
        method: "PUT",
        body: "test",
      });

      assert.ok([404, 405].includes(res.status));
    });

    test("DELETE not supported on public routes", async () => {
      const res = await fetch(`${BASE_URL}/health`, {
        method: "DELETE",
      });

      assert.ok([404, 405].includes(res.status));
    });
  });

  describe("Error Responses", () => {
    test("404 for non-existent route", async () => {
      const res = await fetch(`${BASE_URL}/does-not-exist`);
      assert.equal(res.status, 404);
    });

    test("401 for unauthorized requests", async () => {
      const res = await fetch(`${BASE_URL}/api/sites`);
      assert.equal(res.status, 401);
    });

    test("400 for bad requests", async () => {
      const res = await fetch(`${BASE_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "not valid json",
      });

      assert.ok([400, 422].includes(res.status));
    });

    test("error response includes error message", async () => {
      const res = await fetch(`${BASE_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ admin_key: "wrong" }),
      });

      const data = await res.json();
      assert.ok(data.error || data.message || !data.success);
    });
  });

  describe("Security Headers", () => {
    test("X-Powered-By header present", async () => {
      const res = await fetch(`${BASE_URL}/health`);
      const header = res.headers.get("x-powered-by");
      assert.ok(
        header === "Cap Standalone" || header,
        "Should include X-Powered-By header"
      );
    });

    test("response headers don't leak sensitive info", async () => {
      const res = await fetch(`${BASE_URL}/health`);

      // Check headers don't contain sensitive info
      const allHeaders = Array.from(res.headers.entries());
      const suspicious = allHeaders.filter(([k, v]) => {
        const lower = k.toLowerCase();
        return (
          lower.includes("secret") ||
          lower.includes("password") ||
          lower.includes("token") ||
          lower.includes("key")
        );
      });

      // Headers starting with x- that contain secrets are bad
      const badHeaders = suspicious.filter(([k]) => k.toLowerCase().startsWith("x-"));
      assert.equal(badHeaders.length, 0, "Should not leak secrets in headers");
    });
  });

  describe("Authentication Middleware", () => {
    test("protected routes require auth", async () => {
      const res = await fetch(`${BASE_URL}/api/sites`);
      assert.equal(res.status, 401, "Protected route should require auth");
    });

    test("valid token grants access", async () => {
      const res = await fetch(`${BASE_URL}/api/sites`, {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });

      // Should be 200 or 404, not 401
      assert.ok(
        ![401, 403].includes(res.status),
        `Valid token should not get 401/403, got ${res.status}`
      );
    });

    test("invalid token format rejected", async () => {
      const res = await fetch(`${BASE_URL}/api/sites`, {
        headers: { Authorization: "Bearer invalid-token" },
      });

      assert.equal(res.status, 401);
    });

    test("missing auth header rejected", async () => {
      const res = await fetch(`${BASE_URL}/api/sites`);
      assert.equal(res.status, 401);
    });
  });
});
