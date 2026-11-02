/**
 * Test 4: Correct Node adapter usage - via constructor
 */

import { Elysia } from "elysia";
import { node } from "@elysiajs/node";
import { cors } from "@elysiajs/cors";

console.log("=== Test 4: Correct Node Adapter Pattern (via constructor) ===\n");

try {
  console.log("Creating Elysia app with node adapter in constructor...");
  const app = new Elysia({ adapter: node() })
    .use(cors())
    .get("/test", () => ({ status: "ok" }))
    .listen(3000);

  console.log("✓ Server started successfully!");
  console.log("  Listening on http://localhost:3000");
  
  // Auto-shutdown after 2 seconds for testing
  setTimeout(() => {
    console.log("\nShutting down...");
    process.exit(0);
  }, 2000);

} catch (err) {
  console.error("✗ FAILED:", err.message);
  console.error(err.stack);
  process.exit(1);
}
