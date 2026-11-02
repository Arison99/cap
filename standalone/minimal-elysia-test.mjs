/**
 * CAP-02-P3: Minimal Elysia Server - Isolated Reproduction
 * 
 * Purpose: Reproduce the Elysia/Node adapter error in isolation
 * to identify root cause and compatibility issues.
 */

import { Elysia } from "elysia";
import { node } from "@elysiajs/node";
import { cors } from "@elysiajs/cors";

console.log("=== Phase 1: Root-Cause Investigation ===\n");
console.log("Environment:");
console.log(`  Node.js: ${process.version}`);
console.log(`  CWD: ${process.cwd()}`);

try {
  console.log("\n1. Creating Elysia instance...");
  const app = new Elysia();
  console.log("  ✓ Elysia instance created");

  console.log("\n2. Adding CORS middleware...");
  app.use(cors());
  console.log("  ✓ CORS middleware added");

  console.log("\n3. Adding simple route...");
  app.get("/test", () => ({ status: "ok" }));
  console.log("  ✓ Route added");

  console.log("\n4. Adding Node adapter...");
  app.use(node({ port: 3000, hostname: "127.0.0.1" }));
  console.log("  ✓ Node adapter added");

  console.log("\n✓ Server initialized successfully");
  process.exit(0);
} catch (err) {
  console.error("\n✗ ERROR during initialization:");
  console.error(`  Type: ${err.name}`);
  console.error(`  Message: ${err.message}`);
  console.error(`  Location: ${err.stack.split("\n")[1]}`);

  if (err.message.includes("undefined")) {
    console.error("\nDEBUG: Error relates to undefined property access");
  }

  if (err.stack.includes("propagatePromiseModules")) {
    console.error("DEBUG: Error originates from propagatePromiseModules");
  }

  if (err.stack.includes("use")) {
    console.error("DEBUG: Error triggered during .use() call");
  }

  console.error("\nFull stack:");
  console.error(err.stack);
  process.exit(1);
}
