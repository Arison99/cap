/**
 * Debug: Check auth/login response
 */

import { spawn } from "node:child_process";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn("node", ["src/index.js"], {
  cwd: process.cwd(),
  env: { ...process.env, ADMIN_KEY: "test-admin-key-12345" },
  stdio: ["ignore", "pipe", "pipe"],
});

await sleep(3000);

try {
  const res = await fetch("http://localhost:3000/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ admin_key: "test-admin-key-12345" }),
  });

  console.log("Status:", res.status);
  console.log("Content-Type:", res.headers.get("content-type"));
  
  const text = await res.text();
  console.log("Response:", text);
  
  try {
    const data = JSON.parse(text);
    console.log("Parsed data:", JSON.stringify(data, null, 2));
  } catch (e) {
    console.log("(Not JSON)");
  }

} finally {
  server.kill();
  process.exit(0);
}
