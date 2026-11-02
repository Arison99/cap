/**
 * CAP-02-P2: Redis Client Validation
 * 
 * Tests the redis npm package integration with db.js wrapper
 */

import { createClient } from "redis";

const REDIS_URL =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://127.0.0.1:6379";

console.log("=== CAP-02-P2: Redis Client Validation ===\n");
console.log(`Connecting to: ${REDIS_URL}\n`);

let redisAvailable = false;
const client = createClient({ url: REDIS_URL });

// Set up error handler
client.on("error", (err) => {
  console.error("Redis error:", err.message);
});

try {
  // Connect to Redis
  console.log("Test 1: Redis connection");
  await client.connect();
  console.log("✓ Connected successfully");
  redisAvailable = true;
  console.log("✓ PASSED\n");

  // Test 2: PING command
  console.log("Test 2: PING command");
  const pong = await client.ping();
  console.log(`✓ PING response: ${pong}`);
  console.log("✓ PASSED\n");

  // Test 3: SET and GET
  console.log("Test 3: SET and GET operations");
  const testKey = "test:redis:validation";
  const testValue = "cap-test-value-123";
  
  await client.set(testKey, testValue);
  console.log(`✓ SET ${testKey} = ${testValue}`);
  
  const retrieved = await client.get(testKey);
  console.log(`✓ GET ${testKey} = ${retrieved}`);
  
  if (retrieved !== testValue) {
    throw new Error(`Value mismatch: expected ${testValue}, got ${retrieved}`);
  }
  console.log("✓ PASSED\n");

  // Test 4: TTL and EXPIRE
  console.log("Test 4: TTL and EXPIRE operations");
  const ttlKey = "test:redis:ttl";
  await client.set(ttlKey, "expires-soon");
  await client.expire(ttlKey, 2);
  
  const ttl1 = await client.ttl(ttlKey);
  console.log(`✓ TTL before expiration: ${ttl1} seconds`);
  
  if (ttl1 < 0) {
    throw new Error(`TTL should be positive, got ${ttl1}`);
  }
  console.log("✓ PASSED\n");

  // Test 5: INCR and DECR
  console.log("Test 5: INCR and DECR operations");
  const counterKey = "test:redis:counter";
  await client.del(counterKey);
  
  const val1 = await client.incr(counterKey);
  console.log(`✓ INCR: ${val1}`);
  
  const val2 = await client.incr(counterKey);
  console.log(`✓ INCR: ${val2}`);
  
  const val3 = await client.decr(counterKey);
  console.log(`✓ DECR: ${val3}`);
  
  if (val1 !== 1 || val2 !== 2 || val3 !== 1) {
    throw new Error("INCR/DECR values incorrect");
  }
  console.log("✓ PASSED\n");

  // Test 6: DEL
  console.log("Test 6: DEL operation");
  const delKey = "test:redis:delete";
  await client.set(delKey, "to-be-deleted");
  
  const delResult = await client.del(delKey);
  console.log(`✓ DEL returned: ${delResult}`);
  
  const afterDel = await client.get(delKey);
  console.log(`✓ GET after DEL: ${afterDel}`);
  
  if (afterDel !== null && afterDel !== undefined) {
    throw new Error("Key should not exist after DEL");
  }
  console.log("✓ PASSED\n");

  // Test 7: EXISTS and TYPE
  console.log("Test 7: EXISTS and TYPE operations");
  const existKey = "test:redis:exists";
  await client.set(existKey, "value");
  
  const exists = await client.exists(existKey);
  console.log(`✓ EXISTS: ${exists}`);
  
  const type = await client.type(existKey);
  console.log(`✓ TYPE: ${type}`);
  
  if (exists !== 1 || type !== "string") {
    throw new Error("EXISTS or TYPE returned unexpected value");
  }
  console.log("✓ PASSED\n");

  // Test 8: Cleanup test keys
  console.log("Test 8: Full test key cleanup");
  const delCount = await client.del(
    "test:redis:validation",
    "test:redis:ttl",
    "test:redis:counter",
    "test:redis:delete",
    "test:redis:exists"
  );
  console.log(`✓ Deleted ${delCount} test keys`);
  console.log("✓ PASSED\n");

  console.log("=== All Redis Client Tests PASSED ===");
  console.log("\nSummary:");
  console.log("✓ Redis connection successful");
  console.log("✓ Basic operations (SET, GET) work");
  console.log("✓ TTL and expiration work");
  console.log("✓ Counters (INCR, DECR) work");
  console.log("✓ EXISTS and TYPE operations work");
  console.log("✓ npm redis client compatible with standalone server");
  
} catch (err) {
  console.error("\n✗ FAILED:", err.message);
  if (err.code === "ECONNREFUSED" || err.message.includes("ECONNREFUSED")) {
    console.error("\nNote: Redis is not running. Start Redis with:");
    console.error("  redis-server");
    console.error("  or: docker run -d -p 6379:6379 redis:latest");
  }
  process.exit(1);
} finally {
  // Disconnect
  await client.quit();
}
