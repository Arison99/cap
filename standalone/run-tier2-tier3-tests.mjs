#!/usr/bin/env node

/**
 * CAP-02-P2-FINAL: Complete Validation Test Runner
 * 
 * Runs all Tier 2 and Tier 3 tests with comprehensive reporting
 */

import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

console.log("\n╔═══════════════════════════════════════════════════════════════╗");
console.log("║  CAP-02-P2-FINAL: Comprehensive Validation Test Suite      ║");
console.log("╚═══════════════════════════════════════════════════════════════╝\n");

const tests = [
  {
    name: "Tier 2: Authentication & Sessions",
    file: "test/tier2-auth-sessions.test.js",
  },
  {
    name: "Tier 2: CAPTCHA Functionality",
    file: "test/tier2-captcha.test.js",
  },
  {
    name: "Tier 2: API Integration",
    file: "test/tier2-api-integration.test.js",
  },
  {
    name: "Tier 3: Operational Validation",
    file: "test/tier3-operational.test.js",
  },
];

const results = [];
let passed = 0;
let failed = 0;
let skipped = 0;

async function runTest(testFile) {
  return new Promise((resolve) => {
    console.log(`📋 Running: ${testFile.name}`);
    console.log(`   File: ${testFile.file}`);

    const proc = spawn("node", ["--test", testFile.file], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        REDIS_URL: process.env.REDIS_URL || "redis://localhost:6379",
        ADMIN_KEY: "test-admin-key-secure-12345",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    proc.stdout.on("data", (data) => {
      stdout += data.toString();
    });

    proc.stderr.on("data", (data) => {
      stderr += data.toString();
    });

    proc.on("close", (code) => {
      const result = {
        name: testFile.name,
        file: testFile.file,
        code,
        stdout,
        stderr,
        passed: code === 0,
      };

      if (code === 0) {
        console.log(`✅ PASSED\n`);
        passed++;
      } else {
        console.log(`❌ FAILED (exit code ${code})\n`);
        failed++;
      }

      results.push(result);
      resolve();
    });
  });
}

// Run tests sequentially
for (const test of tests) {
  await runTest(test);
  await sleep(1000); // Brief pause between tests
}

// Generate report
console.log("╔═══════════════════════════════════════════════════════════════╗");
console.log("║                    TEST RESULTS SUMMARY                       ║");
console.log("╚═══════════════════════════════════════════════════════════════╝\n");

console.log(`Total Tests: ${results.length}`);
console.log(`✅ Passed: ${passed}`);
console.log(`❌ Failed: ${failed}`);
console.log(`⏭️  Skipped: ${skipped}\n`);

if (failed > 0) {
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("FAILED TEST DETAILS");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n");

  results
    .filter((r) => !r.passed)
    .forEach((result) => {
      console.log(`❌ ${result.name}`);
      console.log(`   File: ${result.file}`);
      console.log(`   Exit Code: ${result.code}\n`);

      if (result.stderr) {
        console.log("   STDERR:");
        result.stderr
          .split("\n")
          .filter((l) => l.trim())
          .forEach((line) => {
            console.log(`      ${line}`);
          });
        console.log();
      }

      if (result.stdout) {
        console.log("   STDOUT (last 500 chars):");
        const snippet = result.stdout.slice(-500);
        console.log(`      ${snippet.replace(/\n/g, "\n      ")}\n`);
      }
    });
}

console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
console.log("TEST EXECUTION COMPLETE");
console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n");

if (failed === 0) {
  console.log("✅ All tests passed!\n");
  process.exit(0);
} else {
  console.log(`⚠️  ${failed} test suite(s) failed. See details above.\n`);
  process.exit(1);
}
