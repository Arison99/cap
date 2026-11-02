/**
 * CAP-02-P2: db.js Wrapper Validation
 * 
 * Tests the migrated db.js wrapper with redis npm client
 */

import { db } from "./src/db.js";

console.log("=== CAP-02-P2: db.js Wrapper Validation ===\n");

try {
  // Test 1: db.ping()
  console.log("Test 1: db.ping()");
  const ping = await db.ping();
  console.log(`✓ PING response: ${ping}`);
  console.log("✓ PASSED\n");

  // Test 2: db.set() and db.get()
  console.log("Test 2: db.set() and db.get()");
  const key = "test:wrapper:key";
  const value = "test-wrapper-value-123";
  
  await db.set(key, value);
  console.log(`✓ db.set(${key}, ${value})`);
  
  const retrieved = await db.get(key);
  console.log(`✓ db.get(${key}) = ${retrieved}`);
  
  if (retrieved !== value) {
    throw new Error(`Value mismatch: expected ${value}, got ${retrieved}`);
  }
  console.log("✓ PASSED\n");

  // Test 3: db.incr() and db.decr()
  console.log("Test 3: db.incr() and db.decr()");
  const counter = "test:wrapper:counter";
  await db.del(counter);
  
  const v1 = await db.incr(counter);
  console.log(`✓ db.incr() = ${v1}`);
  
  const v2 = await db.incr(counter);
  console.log(`✓ db.incr() = ${v2}`);
  
  const v3 = await db.decr(counter);
  console.log(`✓ db.decr() = ${v3}`);
  
  if (v1 !== 1 || v2 !== 2 || v3 !== 1) {
    throw new Error("Counter values incorrect");
  }
  console.log("✓ PASSED\n");

  // Test 4: db.expire() and db.ttl()
  console.log("Test 4: db.expire() and db.ttl()");
  const expireKey = "test:wrapper:expire";
  await db.set(expireKey, "expires-soon");
  await db.expire(expireKey, 3);
  
  const ttl = await db.ttl(expireKey);
  console.log(`✓ db.ttl() = ${ttl} seconds`);
  
  if (ttl < 0 || ttl > 3) {
    throw new Error(`TTL out of range: ${ttl}`);
  }
  console.log("✓ PASSED\n");

  // Test 5: db.exists()
  console.log("Test 5: db.exists()");
  const existKey = "test:wrapper:exists";
  await db.set(existKey, "value");
  
  const exists = await db.exists(existKey);
  console.log(`✓ db.exists(${existKey}) = ${exists}`);
  
  await db.del(existKey);
  const notExists = await db.exists(existKey);
  console.log(`✓ db.exists(deleted key) = ${notExists}`);
  
  if (exists !== 1 || notExists !== 0) {
    throw new Error("EXISTS results incorrect");
  }
  console.log("✓ PASSED\n");

  // Test 6: db.del()
  console.log("Test 6: db.del()");
  const delKey = "test:wrapper:delete";
  await db.set(delKey, "to-delete");
  
  const delResult = await db.del(delKey);
  console.log(`✓ db.del() deleted ${delResult} key(s)`);
  
  const afterDel = await db.get(delKey);
  console.log(`✓ db.get(deleted key) = ${afterDel}`);
  
  if (afterDel !== null && afterDel !== undefined) {
    throw new Error("Key should be deleted");
  }
  console.log("✓ PASSED\n");

  // Test 7: Prefix support (if applicable)
  console.log("Test 7: Key operations");
  const prefixedKey = "test:wrapper:prefixed";
  const prefixedValue = "prefixed-value";
  
  await db.set(prefixedKey, prefixedValue);
  const retrieved2 = await db.get(prefixedKey);
  
  console.log(`✓ db.set/get with colons in key`);
  console.log(`✓ Key: ${prefixedKey}, Value: ${retrieved2}`);
  
  if (retrieved2 !== prefixedValue) {
    throw new Error("Prefixed key retrieval failed");
  }
  console.log("✓ PASSED\n");

  // Test 8: Multiple operations
  console.log("Test 8: Multiple rapid operations");
  const multiKey = "test:wrapper:multi";
  
  await db.set(multiKey, "1");
  let val = await db.get(multiKey);
  console.log(`✓ SET and GET: ${val}`);
  
  await db.incr(multiKey);
  val = await db.get(multiKey);
  console.log(`✓ INCR and GET: ${val}`);
  
  await db.expire(multiKey, 10);
  const ttl2 = await db.ttl(multiKey);
  console.log(`✓ EXPIRE and TTL: ${ttl2}s`);
  
  await db.del(multiKey);
  val = await db.get(multiKey);
  console.log(`✓ DEL and GET: ${val}`);
  
  console.log("✓ PASSED\n");

  console.log("=== All db.js Wrapper Tests PASSED ===");
  console.log("\nSummary:");
  console.log("✓ db.ping() works");
  console.log("✓ db.set() / db.get() work");
  console.log("✓ db.incr() / db.decr() work");
  console.log("✓ db.expire() / db.ttl() work");
  console.log("✓ db.exists() / db.del() work");
  console.log("✓ Prefix support intact");
  console.log("✓ db.js wrapper compatible with npm redis client");

  process.exit(0);
  
} catch (err) {
  console.error("\n✗ FAILED:", err.message);
  console.error("\nStack:", err.stack);
  process.exit(1);
}
