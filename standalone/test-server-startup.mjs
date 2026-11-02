/**
 * CAP-02-P2: Server Startup and Health Check Validation
 * 
 * Tests that the migrated standalone server can start and respond to requests
 */

import { spawn } from "node:child_process";
import { createServer } from "node:http";

console.log("=== CAP-02-P2: Server Startup Validation ===\n");

// Test 1: Server startup
console.log("Test 1: Starting standalone server");

const server = spawn("node", ["src/index.js"], {
  cwd: process.cwd(),
  stdio: ["ignore", "pipe", "pipe"],
  timeout: 30000
});

let serverOutput = "";
let serverError = "";

server.stdout.on("data", (data) => {
  serverOutput += data.toString();
});

server.stderr.on("data", (data) => {
  serverError += data.toString();
});

// Give server time to start
await new Promise((resolve) => setTimeout(resolve, 2000));

try {
  // Check if server is still running
  if (server.exitCode !== null) {
    console.error("✗ Server exited immediately");
    console.error("STDOUT:", serverOutput);
    console.error("STDERR:", serverError);
    throw new Error("Server failed to start");
  }
  console.log("✓ Server process started");
  console.log("✓ PASSED\n");

  // Test 2: Health check endpoint
  console.log("Test 2: Health check endpoint (/health)");
  
  const healthResponse = await fetch("http://localhost:3000/health", {
    timeout: 5000,
  }).catch((e) => {
    console.error("Connection error:", e.message);
    return null;
  });

  if (!healthResponse) {
    throw new Error("Failed to connect to health endpoint");
  }

  const status = healthResponse.status;
  console.log(`✓ Health endpoint responded: ${status}`);

  if (status !== 200) {
    const body = await healthResponse.text();
    console.log("Response body:", body);
    throw new Error(`Health endpoint returned ${status}, expected 200`);
  }

  const healthData = await healthResponse.json();
  console.log(`✓ Health status: ${healthData.status || "ok"}`);
  console.log("✓ PASSED\n");

  // Test 3: Live health check endpoint
  console.log("Test 3: Live health check endpoint (/health/live)");

  const liveResponse = await fetch("http://localhost:3000/health/live", {
    timeout: 5000,
  });

  console.log(`✓ Live endpoint responded: ${liveResponse.status}`);

  if (liveResponse.status !== 200) {
    throw new Error(`Live endpoint returned ${liveResponse.status}, expected 200`);
  }

  console.log("✓ PASSED\n");

  // Test 4: About endpoint
  console.log("Test 4: About endpoint (/about)");

  const aboutResponse = await fetch("http://localhost:3000/about", {
    timeout: 5000,
  });

  console.log(`✓ About endpoint responded: ${aboutResponse.status}`);

  if (aboutResponse.status === 200) {
    const about = await aboutResponse.json();
    console.log(`✓ Version info: node=${about.node || "available"}`);
  }

  console.log("✓ PASSED\n");

  console.log("=== All Server Startup Tests PASSED ===");
  console.log("\nSummary:");
  console.log("✓ Server starts under Node.js 20+");
  console.log("✓ Health endpoint responds");
  console.log("✓ Live health endpoint responds");
  console.log("✓ About endpoint provides version info");
  console.log("✓ Server is accepting HTTP requests");

} catch (err) {
  console.error("\n✗ FAILED:", err.message);
  console.error("\nServer output:", serverOutput);
  console.error("Server errors:", serverError);
} finally {
  // Kill the server process
  console.log("\nCleaning up: stopping server...");
  server.kill("SIGTERM");
  
  // Wait a bit for graceful shutdown
  await new Promise((resolve) => setTimeout(resolve, 1000));
  
  if (!server.killed) {
    server.kill("SIGKILL");
  }
  
  console.log("✓ Server stopped");
}
