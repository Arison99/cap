/**
 * Test 1: Minimal Elysia without adapter - should work
 */
console.log("=== Test 1: Elysia with CORS (no adapter) ===\n");

try {
  import("elysia").then(async (mod) => {
    const Elysia = mod.Elysia;
    import("@elysiajs/cors").then((corsModule) => {
      const cors = corsModule.cors;

      const app = new Elysia();
      app.use(cors());
      app.get("/test", () => ({ status: "ok" }));

      console.log("✓ Test 1 PASSED: Elysia + CORS works without adapter\n");

      // Now test with just the adapter, no CORS
      console.log("=== Test 2: Elysia with Node adapter (no CORS) ===\n");

      try {
        import("@elysiajs/node").then((nodeModule) => {
          const node = nodeModule.node;

          const app2 = new Elysia();
          app2.get("/test", () => ({ status: "ok" }));
          app2.use(node({ port: 3000 }));

          console.log("✓ Test 2 PASSED: Elysia + Node adapter works without CORS\n");
          process.exit(0);
        });
      } catch (err2) {
        console.error("✗ Test 2 FAILED:", err2.message);
        process.exit(1);
      }
    });
  });
} catch (err) {
  console.error("✗ Test 1 FAILED:", err.message);
  process.exit(1);
}
