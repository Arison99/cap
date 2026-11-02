/**
 * Test 3: Elysia without any adapter (just .listen())
 */

import { Elysia } from "elysia";

console.log("=== Test 3: Elysia with .listen() (no adapter) ===\n");

try {
  const app = new Elysia()
    .get("/test", () => ({ status: "ok" }));

  console.log("Calling .listen(3000)...");
  app.listen(3000);

  console.log("✓ Test 3: .listen() called");
  console.log("  Note: Server is now running, exit with Ctrl+C");
  
} catch (err) {
  if (err.message.includes("WebStandard")) {
    console.error("✗ Expected error: WebStandard adapter doesn't support listen");
    console.error("  Message:", err.message);
    process.exit(2); // Different exit code for expected error
  } else {
    console.error("✗ Unexpected error:", err.message);
    console.error(err.stack);
    process.exit(1);
  }
}

// Auto-exit after 2 seconds for test
setTimeout(() => {
  console.log("\n✓ Test 3 complete (auto-exit)");
  process.exit(0);
}, 2000);
