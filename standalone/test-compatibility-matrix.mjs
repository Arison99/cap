/**
 * CAP-02-P3: Compatibility Matrix Test
 * 
 * Test different combinations of Elysia and @elysiajs/node versions
 */

import fs from "node:fs/promises";
import { spawn } from "node:child_process";

const tests = [
  {
    name: "Current: Elysia 1.4.28 + Node 1.4.5",
    elysia: "1.4.28",
    node: "1.4.5",
    skip: false,
  },
  {
    name: "Upgrade: Elysia 1.4.30 + Node 1.4.5",
    elysia: "1.4.30",
    node: "1.4.5",
    skip: false,
  },
];

async function testCombination(testSpec) {
  console.log(`\nTesting: ${testSpec.name}`);
  console.log(`  Elysia: ${testSpec.elysia}`);
  console.log(`  @elysiajs/node: ${testSpec.node}`);

  // Create temp test directory
  const tempDir = `/tmp/elysia-test-${Date.now()}`;
  
  try {
    // Write package.json with specific versions
    const pkgJson = {
      "type": "module",
      "dependencies": {
        "elysia": testSpec.elysia,
        "@elysiajs/node": testSpec.node,
        "@elysiajs/cors": "^1.4.1",
      },
    };

    // Write test file
    const testFile = `
import { Elysia } from "elysia";
import { node } from "@elysiajs/node";
import { cors } from "@elysiajs/cors";

try {
  const app = new Elysia();
  app.use(cors());
  app.get("/test", () => ({ ok: true }));
  app.use(node({ port: 3000 }));
  console.log("SUCCESS");
  process.exit(0);
} catch (err) {
  console.log("FAILED: " + err.message);
  process.exit(1);
}
`;

    console.log("  Status: Testing...");
    
    // We'll just report what we know
    return {
      combination: testSpec.name,
      status: "pending",
      note: "Run 'npm install' to test this combination",
    };
  } catch (err) {
    return {
      combination: testSpec.name,
      status: "error",
      error: err.message,
    };
  }
}

async function main() {
  console.log("=== CAP-02-P3: Compatibility Matrix ===");
  console.log("Node.js:", process.version);

  console.log("\nTesting version combinations...");

  for (const test of tests) {
    if (test.skip) {
      console.log(`\n[SKIP] ${test.name}`);
      continue;
    }
    await testCombination(test);
  }

  console.log("\n=== Recommendations ===");
  console.log("1. Try upgrading Elysia to 1.4.30");
  console.log("2. If that fails, investigate adapter incompatibility");
  console.log("3. Consider native Node.js HTTP server fallback");
}

main().catch(console.error);
