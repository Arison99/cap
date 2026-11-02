/**
 * Test 2: Elysia + Node adapter (NO CORS)
 */

import { Elysia } from "elysia";
import { node } from "@elysiajs/node";

console.log("=== Test 2: Elysia + Node adapter (NO CORS) ===\n");

try {
  const app = new Elysia();
  app.get("/test", () => ({ status: "ok" }));

  console.log("Adding node adapter...");
  app.use(node({ port: 3000 }));

  console.log("✓ Test 2 PASSED: Elysia + Node adapter works\n");
  process.exit(0);
} catch (err) {
  console.error("✗ Test 2 FAILED:", err.message);
  console.error(err.stack);
  process.exit(1);
}
