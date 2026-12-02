import { randomBytes } from "node:crypto";
import bcryptjs from "bcryptjs";
import { Elysia, t } from "elysia";
import { authBeforeHandle } from "./auth.js";
import { invalidateBlockCache, invalidateKeyCache } from "./cap.js";
import { db, hgetall } from "./db.js";
import {
  demoGetBlockedIps,
  demoGetGeoStats,
  demoGetKey,
  demoGetKeys,
  isDemoMode,
} from "./demo.js";
import {
  SiteKeyRepository,
  ApiKeyRepository,
  SettingsRepository,
} from "./repository.js";
import {
  deleteDB,
  downloadDB,
  getDownloadProgress,
  getStatus as getIPDBStatus,
} from "./ipdb.js";
import { ensureRswKeypair, getRswStatus } from "./rsw-store.js";
import { hashSecret } from "./secret-hash.js";
import {
  invalidateCorsCache,
  setCorsDefault,
  setFiltering,
  setHeaders,
  setRatelimit,
} from "./settings-cache.js";
import {
  createShare,
  deleteSharesForKey,
  listShares,
  revokeShare,
} from "./share.js";
import { geoStats, keyStats } from "./stats.js";

const keyDefaults = {
  difficulty: 4,
  challengeCount: 80,
  saltSize: 32,
  instrumentation: false,
  obfuscationLevel: 3,
  blockAutomatedBrowsers: false,
  rsw: false,
  rswT: 75_000,
  protocol: "hashwx",
  hashwxDifficulty: 1_000_000,
};

const sumSolutions = (data, startBucket, endBucket) => {
  let sum = 0;
  for (const [bucketStr, countStr] of Object.entries(data)) {
    const bucket = Number(bucketStr);
    const count = Number(countStr);
    if (
      bucket >= startBucket &&
      (endBucket === undefined || bucket < endBucket)
    ) {
      sum += count;
    }
  }
  return sum;
};

const readMethods = new Set(["GET", "HEAD"]);

const scopeGuard = ({ scope, request, params, set, route }) => {
  if (!scope) return;
  if (scope.readonly && !readMethods.has(request.method)) {
    set.status = 403;
    return { success: false, error: "Forbidden. This API key is read-only." };
  }
  if (!scope.siteKeys) return;
  if (params?.siteKey) {
    if (scope.siteKeys.includes(params.siteKey)) return;
  } else if (readMethods.has(request.method) && route === "/server/keys") {
    return;
  }
  set.status = 403;
  return {
    success: false,
    error: "Forbidden. This API key is not scoped to this site key.",
  };
};

const demoWriteGuard = ({ request }) => {
  if (!isDemoMode()) return;
  const method = request.method;
  if (method === "POST" || method === "PUT" || method === "DELETE") {
    return { success: true, demo: true };
  }
};

export const server = new Elysia({
  prefix: "/server",
  detail: {
    security: [
      {
        apiKey: [],
      },
    ],
  },
})
  .onBeforeHandle(isDemoMode() ? () => {} : authBeforeHandle)
  .onBeforeHandle(scopeGuard)
  .onBeforeHandle(demoWriteGuard)
  .get(
    "/keys",
    async ({ scope }) => {
      if (isDemoMode()) return demoGetKeys();

      const now = Math.floor(Date.now() / 1000);
      const day = 24 * 60 * 60;

      const currentStart = now - day;
      const previousStart = now - 2 * day;

      try {
        const keys = await SiteKeyRepository.getAll();
        
        // Filter by scope if needed
        const filteredKeys = keys.filter(
          (k) => !scope?.siteKeys || scope.siteKeys.includes(k.siteKey),
        );

        return await Promise.all(
          filteredKeys.map(async (key) => {
            const data = await hgetall(`metrics:verified:${key.siteKey}`);
            const current = sumSolutions(data, currentStart);
            const previous = sumSolutions(data, previousStart, currentStart);

            let change = 0;
            let direction = "";

            if (previous > 0) {
              change = ((current - previous) / previous) * 100;
              direction =
                current > previous ? "up" : current < previous ? "down" : "";
            } else if (current > 0) {
              change = 100;
              direction = "up";
            }

            return {
              siteKey: key.siteKey,
              name: key.name,
              created: new Date(key.createdAt).getTime(),
              solvesLast24h: current,
              difference: {
                value: change.toFixed(2),
                direction,
              },
            };
          }),
        );
      } catch (err) {
        console.error("[cap] GET /keys error:", err.message);
        // Fallback to empty list on error
        return [];
      }
    },
    {
      detail: {
        tags: ["Keys"],
      },
    },
  )
  .post(
    "/keys",
    async ({ body }) => {
      const siteKey = randomBytes(5).toString("hex");
      const secretKey = `sk-${randomBytes(32)
        .toString("base64")
        .replace(/\+/g, "")
        .replace(/\//g, "")
        .replace(/=+$/, "")}`;
      const jwtSecret = randomBytes(32).toString("base64url");

      const config = {
        ...keyDefaults,
        instrumentation: body?.instrumentation ?? false,
        blockAutomatedBrowsers: body?.blockAutomatedBrowsers ?? false,
        rsw: body?.rsw ?? keyDefaults.rsw,
        rswT: body?.rswT ?? keyDefaults.rswT,
        protocol: body?.protocol ?? keyDefaults.protocol,
        hashwxDifficulty:
          body?.hashwxDifficulty ?? keyDefaults.hashwxDifficulty,
      };

      if (
        body?.corsOrigins &&
        Array.isArray(body.corsOrigins) &&
        body.corsOrigins.length
      ) {
        config.corsOrigins = body.corsOrigins;
      }

      try {
        await SiteKeyRepository.create(
          siteKey,
          config,
          jwtSecret,
          body?.name || siteKey
        );

        // Still write secret hash to Redis for auth validation
        await db.hset(`key:${siteKey}`, "secretHash", hashSecret(secretKey));

        if (config.protocol === "rsw") {
          ensureRswKeypair().catch((e) =>
            console.warn("[cap] RSW keypair generation:", e.message),
          );
        }

        return {
          siteKey,
          secretKey,
        };
      } catch (err) {
        console.error("[cap] POST /keys error:", err.message);
        throw {
          status: 500,
          value: {
            success: false,
            error: "Failed to create site key",
          },
        };
      }
    },
    {
      body: t.Object({
        name: t.Optional(t.String()),
        instrumentation: t.Optional(t.Boolean()),
        blockAutomatedBrowsers: t.Optional(t.Boolean()),
        corsOrigins: t.Optional(t.Array(t.String())),
        rsw: t.Optional(t.Boolean()),
        rswT: t.Optional(t.Number({ minimum: 10000, maximum: 300000 })),
        protocol: t.Optional(
          t.Union([
            t.Literal("sha256-pow"),
            t.Literal("rsw"),
            t.Literal("hashwx"),
          ]),
        ),
        hashwxDifficulty: t.Optional(
          t.Number({ minimum: 50000, maximum: 5000000 }),
        ),
      }),
      detail: {
        tags: ["Keys"],
      },
    },
  )
  .get(
    "/keys/:siteKey",
    async ({ params, query }) => {
      if (isDemoMode()) {
        const d = demoGetKey(params.siteKey, query.chartDuration || "today");
        return d || { success: false, error: "Key not found" };
      }

      const sk = params.siteKey;
      const chartDuration = query.chartDuration || "today";

      try {
        const key = await SiteKeyRepository.getByKey(sk);

        if (!key) {
          return { success: false, error: "Key not found" };
        }

        return {
          key: {
            siteKey: key.siteKey,
            name: key.name,
            created: new Date(key.createdAt).getTime(),
            config: key.config,
          },
          ...(await keyStats(sk, chartDuration)),
        };
      } catch (err) {
        console.error("[cap] GET /keys/:siteKey error:", err.message);
        return { success: false, error: "Failed to retrieve key" };
      }
    },
    {
      params: t.Object({
        siteKey: t.String(),
      }),
      query: t.Object({
        chartDuration: t.Optional(
          t.Union([
            t.Literal("today"),
            t.Literal("yesterday"),
            t.Literal("last7days"),
            t.Literal("last28days"),
            t.Literal("last91days"),
            t.Literal("alltime"),
          ]),
        ),
      }),
      detail: {
        tags: ["Keys"],
      },
    },
  )
  .put(
    "/keys/:siteKey/config",
    async ({ params, body }) => {
      try {
        const key = await SiteKeyRepository.getByKey(params.siteKey);

        if (!key) {
          return { success: false, error: "Key not found" };
        }

        const existingConfig = key.config;
        const {
          name,
          difficulty,
          challengeCount,
          instrumentation,
          obfuscationLevel,
          blockAutomatedBrowsers,
          ratelimitMax,
          ratelimitDuration,
          corsOrigins,
          blockNonBrowserUA,
          requiredHeaders,
          rsw,
          rswT,
          protocol,
          hashwxDifficulty,
        } = body;

        const config = {
          ...keyDefaults,
          ...existingConfig,
          name: name ?? existingConfig.name,
          difficulty: difficulty ?? existingConfig.difficulty,
          challengeCount: challengeCount ?? existingConfig.challengeCount,
          saltSize: 32,
          instrumentation:
            instrumentation ?? existingConfig.instrumentation ?? false,
          obfuscationLevel:
            obfuscationLevel ?? existingConfig.obfuscationLevel ?? 3,
          blockAutomatedBrowsers:
            blockAutomatedBrowsers ??
            existingConfig.blockAutomatedBrowsers ??
            false,
          ratelimitMax:
            ratelimitMax !== undefined
              ? ratelimitMax
              : (existingConfig.ratelimitMax ?? null),
          ratelimitDuration:
            ratelimitDuration !== undefined
              ? ratelimitDuration
              : (existingConfig.ratelimitDuration ?? null),
          corsOrigins:
            corsOrigins !== undefined
              ? corsOrigins
              : (existingConfig.corsOrigins ?? null),
          blockNonBrowserUA:
            blockNonBrowserUA !== undefined
              ? blockNonBrowserUA
              : (existingConfig.blockNonBrowserUA ?? null),
          requiredHeaders:
            requiredHeaders !== undefined
              ? requiredHeaders
              : (existingConfig.requiredHeaders ?? null),
          rsw: rsw ?? existingConfig.rsw ?? false,
          rswT: rswT ?? existingConfig.rswT ?? keyDefaults.rswT,
          protocol:
            protocol ??
            existingConfig.protocol ??
            ((rsw ?? existingConfig.rsw) ? "rsw" : "sha256-pow"),
          hashwxDifficulty:
            hashwxDifficulty ??
            existingConfig.hashwxDifficulty ??
            keyDefaults.hashwxDifficulty,
        };

        await SiteKeyRepository.update(params.siteKey, {
          config,
          name: config.name || key.name,
        });

        invalidateCorsCache(params.siteKey);
        invalidateKeyCache(params.siteKey);

        return { success: true };
      } catch (err) {
        console.error("[cap] PUT /keys/:siteKey/config error:", err.message);
        return { success: false, error: "Failed to update key config" };
      }
    },
    {
      body: t.Object({
        name: t.Optional(t.String({ maxLength: 600 })),
        difficulty: t.Optional(t.Number({ minimum: 1, maximum: 8 })),
        challengeCount: t.Optional(t.Number({ minimum: 1, maximum: 500 })),
        instrumentation: t.Optional(t.Boolean()),
        obfuscationLevel: t.Optional(t.Number({ minimum: 1, maximum: 10 })),
        blockAutomatedBrowsers: t.Optional(t.Boolean()),
        ratelimitMax: t.Optional(
          t.Union([t.Number({ minimum: 1, maximum: 10000 }), t.Null()]),
        ),
        ratelimitDuration: t.Optional(
          t.Union([t.Number({ minimum: 1000, maximum: 3600000 }), t.Null()]),
        ),
        corsOrigins: t.Optional(t.Union([t.Array(t.String()), t.Null()])),
        blockNonBrowserUA: t.Optional(t.Union([t.Boolean(), t.Null()])),
        requiredHeaders: t.Optional(t.Union([t.Array(t.String()), t.Null()])),
        rsw: t.Optional(t.Boolean()),
        rswT: t.Optional(t.Number({ minimum: 10000, maximum: 300000 })),
        protocol: t.Optional(
          t.Union([
            t.Literal("sha256-pow"),
            t.Literal("rsw"),
            t.Literal("hashwx"),
          ]),
        ),
        hashwxDifficulty: t.Optional(
          t.Number({ minimum: 50000, maximum: 5000000 }),
        ),
      }),
      detail: {
        tags: ["Keys"],
      },
    },
  )
  .delete(
    "/keys/:siteKey",
    async ({ params, set }) => {
      try {
        const key = await SiteKeyRepository.getByKey(params.siteKey);

        if (!key) {
          set.status = 404;
          return { success: false, error: "Key not found" };
        }

        // Delete from PostgreSQL (soft delete handled by repository)
        await SiteKeyRepository.delete(params.siteKey);

        // Clean up shares
        await deleteSharesForKey(params.siteKey);

        invalidateBlockCache(params.siteKey);
        invalidateKeyCache(params.siteKey);

        return { success: true };
      } catch (err) {
        console.error("[cap] DELETE /keys/:siteKey error:", err.message);
        set.status = 500;
        return { success: false, error: "Failed to delete key" };
      }
    },
    {
      params: t.Object({
        siteKey: t.String(),
      }),
      detail: {
        tags: ["Keys"],
      },
    },
  )
  .post(
    "/keys/:siteKey/rotate-secret",
    async ({ params }) => {
      try {
        const key = await SiteKeyRepository.getByKey(params.siteKey);

        if (!key) {
          return { success: false, error: "Key not found" };
        }

        const newSecretKey = `sk-${randomBytes(32)
          .toString("base64")
          .replace(/\+/g, "")
          .replace(/\//g, "")
          .replace(/=+$/, "")}`;

        // Store secret hash in Redis for auth validation
        await db.hset(`key:${params.siteKey}`, "secretHash", hashSecret(newSecretKey));

        return {
          secretKey: newSecretKey,
        };
      } catch (err) {
        console.error("[cap] POST /keys/:siteKey/rotate-secret error:", err.message);
        return { success: false, error: "Failed to rotate secret" };
      }
    },
    {
      params: t.Object({
        siteKey: t.String(),
      }),
      detail: {
        tags: ["Keys"],
      },
    },
  )
  .get(
    "/keys/:siteKey/geo-stats",
    async ({ params }) => {
      if (isDemoMode()) {
        const d = demoGetGeoStats(params.siteKey);
        return (
          d || {
            countries: [],
            totalCountry: 0,
            asns: [],
            totalAsn: 0,
            platforms: [],
            totalPlatform: 0,
            oses: [],
            totalOs: 0,
          }
        );
      }

      return geoStats(params.siteKey);
    },
    {
      params: t.Object({ siteKey: t.String() }),
      detail: { tags: ["Keys"] },
    },
  )
  .get(
    "/keys/:siteKey/shares",
    async ({ params, set }) => {
      if (isDemoMode()) return [];
      
      try {
        const key = await SiteKeyRepository.getByKey(params.siteKey);
        if (!key) {
          set.status = 404;
          return { success: false, error: "Key not found" };
        }
        return listShares(params.siteKey);
      } catch (err) {
        console.error("[cap] GET /keys/:siteKey/shares error:", err.message);
        set.status = 500;
        return { success: false, error: "Failed to retrieve shares" };
      }
    },
    {
      params: t.Object({ siteKey: t.String() }),
      detail: { tags: ["Keys"] },
    },
  )
  .post(
    "/keys/:siteKey/shares",
    async ({ params, body, set }) => {
      try {
        const key = await SiteKeyRepository.getByKey(params.siteKey);
        if (!key) {
          set.status = 404;
          return { success: false, error: "Key not found" };
        }
        return createShare(params.siteKey, body);
      } catch (err) {
        console.error("[cap] POST /keys/:siteKey/shares error:", err.message);
        set.status = 500;
        return { success: false, error: "Failed to create share" };
      }
    },
    {
      params: t.Object({ siteKey: t.String() }),
      body: t.Object({
        name: t.Optional(t.String({ maxLength: 64 })),
        expiresIn: t.Optional(t.Number({ minimum: 0, maximum: 315_360_000 })),
      }),
      detail: { tags: ["Keys"] },
    },
  )
  .delete(
    "/keys/:siteKey/shares/:id",
    async ({ params, set }) => {
      if (!(await revokeShare(params.siteKey, params.id))) {
        set.status = 404;
        return { success: false, error: "Share link not found" };
      }
      return { success: true };
    },
    {
      params: t.Object({ siteKey: t.String(), id: t.String() }),
      detail: { tags: ["Keys"] },
    },
  )
  .post(
    "/keys/:siteKey/block-ip",
    async ({ params, body, set }) => {
      const sk = params.siteKey;
      try {
        const key = await SiteKeyRepository.getByKey(sk);
        if (!key) {
          set.status = 404;
          return { success: false, error: "Key not found" };
        }

        const type = body.type || "ip";
        let key_name;
        if (type === "ip") {
          key_name = body.ip || body.value;
        } else if (type === "cidr") {
          key_name = `cidr:${body.value}`;
        } else if (type === "asn") {
          key_name = `asn:${body.value}`;
        } else if (type === "country") {
          key_name = `country:${body.value}`;
        } else {
          set.status = 400;
          return { success: false, error: "Invalid block type" };
        }

        if (!key_name) {
          set.status = 400;
          return { success: false, error: "Missing value" };
        }

        const duration = body.duration || 0;
        const expires =
          duration === 0 ? "0" : String(Date.now() + duration * 1000);
        await db.send("HSET", [`blocked:${sk}`, key_name, expires]);
        invalidateBlockCache(sk);

        return { success: true };
      } catch (err) {
        console.error("[cap] POST /keys/:siteKey/block-ip error:", err.message);
        set.status = 500;
        return { success: false, error: "Failed to block IP" };
      }
    },
    {
      params: t.Object({ siteKey: t.String() }),
      body: t.Object({
        ip: t.Optional(t.String()),
        value: t.Optional(t.String()),
        type: t.Optional(t.String()),
        duration: t.Optional(t.Number()),
      }),
      detail: { tags: ["Keys"] },
    },
  )
  .post(
    "/keys/:siteKey/unblock-ip",
    async ({ params, body, set }) => {
      const sk = params.siteKey;
      try {
        const key = await SiteKeyRepository.getByKey(sk);
        if (!key) {
          set.status = 404;
          return { success: false, error: "Key not found" };
        }

        const type = body.type || "ip";
        let blockKey;
        if (type === "ip") {
          blockKey = body.ip || body.value;
        } else if (type === "cidr") {
          blockKey = `cidr:${body.value}`;
        } else if (type === "asn") {
          blockKey = `asn:${body.value}`;
        } else if (type === "country") {
          blockKey = `country:${body.value}`;
        } else {
          blockKey = body.ip;
        }

        if (!blockKey) {
          set.status = 400;
          return { success: false, error: "Missing value" };
        }

        await db.send("HDEL", [`blocked:${sk}`, blockKey]);
        invalidateBlockCache(sk);
        return { success: true };
      } catch (err) {
        console.error("[cap] POST /keys/:siteKey/unblock-ip error:", err.message);
        set.status = 500;
        return { success: false, error: "Failed to unblock IP" };
      }
    },
    {
      params: t.Object({ siteKey: t.String() }),
      body: t.Object({
        ip: t.Optional(t.String()),
        value: t.Optional(t.String()),
        type: t.Optional(t.String()),
      }),
      detail: { tags: ["Keys"] },
    },
  )
  .get(
    "/keys/:siteKey/blocked-ips",
    async ({ params }) => {
      if (isDemoMode()) return demoGetBlockedIps(params.siteKey);

      const sk = params.siteKey;
      const raw = await hgetall(`blocked:${sk}`);
      const now = Date.now();
      const result = [];

      for (const [key, val] of Object.entries(raw)) {
        const permanent = val === "0";
        const expires = permanent ? null : Number(val);

        if (!permanent && expires <= now) {
          await db.send("HDEL", [`blocked:${sk}`, key]);
          continue;
        }

        let type = "ip",
          value = key;
        if (key.startsWith("cidr:")) {
          type = "cidr";
          value = key.slice(5);
        } else if (key.startsWith("asn:")) {
          type = "asn";
          value = key.slice(4);
        } else if (key.startsWith("country:")) {
          type = "country";
          value = key.slice(8);
        }

        result.push({ ip: value, type, permanent, expires });
      }

      return result;
    },
    {
      params: t.Object({ siteKey: t.String() }),
      detail: { tags: ["Keys"] },
    },
  )
  .get(
    "/settings/sessions",
    async () => {
      const hashes = await db.smembers("sessions");
      const sessions = [];
      const stale = [];

      const results = await Promise.all(
        hashes.map(async (hash) => {
          const data = await db.get(`session:${hash}`);
          return { hash, data };
        }),
      );

      for (const { hash, data } of results) {
        if (data) {
          sessions.push({ token: hash, ...JSON.parse(data) });
        } else {
          stale.push(hash);
        }
      }

      if (stale.length > 0) {
        await Promise.all(stale.map((h) => db.srem("sessions", h)));
      }

      return sessions.map((session) => ({
        token: session.token.slice(-14),
        expires: new Date(session.expires).toISOString(),
        created: new Date(session.created).toISOString(),
      }));
    },
    {
      detail: {
        tags: ["Settings"],
      },
    },
  )
  .get(
    "/settings/apikeys",
    async () => {
      try {
        const apikeys = await ApiKeyRepository.getAll();
        
        return apikeys.map((key) => ({
          name: key.name,
          id: key.id,
          created: new Date(key.created).toISOString(),
          siteKeys: key.siteKeys,
          readonly: key.readonly,
        }));
      } catch (err) {
        console.error("[cap] GET /settings/apikeys error:", err.message);
        return [];
      }
    },
    {
      detail: {
        tags: ["Settings"],
      },
    },
  )
  .post(
    "/settings/apikeys",
    async ({ body, set }) => {
      try {
        const siteKeys = [...new Set(body.siteKeys || [])];
        
        // Validate all site keys exist in PostgreSQL
        for (const sk of siteKeys) {
          const existingKey = await SiteKeyRepository.getByKey(sk);
          if (!existingKey) {
            set.status = 400;
            return { success: false, error: `Unknown site key: ${sk}` };
          }
        }

        const id = randomBytes(16).toString("hex");
        const token = randomBytes(32)
          .toString("base64")
          .replace(/\+/g, "")
          .replace(/\//g, "")
          .replace(/=+$/, "");

        const tokenHash = await bcryptjs.hash(token, 12);
        const name = body.name;

        // Store in PostgreSQL
        await ApiKeyRepository.create(id, token, tokenHash, name, siteKeys, body.readonly);
        
        // Also store in Redis for auth validation (backward compatibility)
        await db.hmset(`apikey:${id}`, [
          "name",
          name,
          "tokenHash",
          tokenHash,
          "created",
          String(Date.now()),
          ...(siteKeys.length ? ["siteKeys", JSON.stringify(siteKeys)] : []),
          ...(body.readonly ? ["readonly", "true"] : []),
        ]);
        await db.sadd("apikeys", id);

        return {
          apiKey: `${id}_${token}`,
        };
      } catch (err) {
        console.error("[cap] POST /settings/apikeys error:", err.message);
        set.status = 500;
        return { success: false, error: "Failed to create API key" };
      }
    },
    {
      body: t.Object({
        name: t.String(),
        siteKeys: t.Optional(t.Array(t.String())),
        readonly: t.Optional(t.Boolean()),
      }),
      detail: {
        tags: ["Settings"],
      },
    },
  )
  .delete(
    "/settings/apikeys/:id",
    async ({ params, set }) => {
      try {
        const existingKey = await ApiKeyRepository.getById(params.id);

        if (!existingKey) {
          set.status = 404;
          return { success: false, error: "API key not found" };
        }

        // Delete from PostgreSQL
        await ApiKeyRepository.delete(params.id);
        
        // Also delete from Redis (backward compatibility)
        await db.del(`apikey:${params.id}`);
        await db.srem("apikeys", params.id);

        return { success: true };
      } catch (err) {
        console.error("[cap] DELETE /settings/apikeys error:", err.message);
        set.status = 500;
        return { success: false, error: "Failed to delete API key" };
      }
    },
    {
      params: t.Object({
        id: t.String(),
      }),
      detail: {
        tags: ["Settings"],
      },
    },
  )
  .get(
    "/settings/headers",
    async () => {
      try {
        const settings = await SettingsRepository.get("headers");
        if (!settings) return { ipHeader: "", countryHeader: "", asnHeader: "" };
        return settings;
      } catch {
        return { ipHeader: "", countryHeader: "", asnHeader: "" };
      }
    },
    { detail: { tags: ["Settings"] } },
  )
  .put(
    "/settings/headers",
    async ({ body }) => {
      try {
        const newSettings = {
          ipHeader: body.ipHeader || "",
          countryHeader: body.countryHeader || "",
          asnHeader: body.asnHeader || "",
        };
        await SettingsRepository.set("headers", newSettings);
        setHeaders(newSettings);
        return { success: true };
      } catch (err) {
        console.error("[cap] PUT /settings/headers error:", err.message);
        return { success: false, error: "Failed to update headers settings" };
      }
    },
    {
      body: t.Object({
        ipHeader: t.Optional(t.String()),
        countryHeader: t.Optional(t.String()),
        asnHeader: t.Optional(t.String()),
      }),
      detail: { tags: ["Settings"] },
    },
  )
  .get(
    "/settings/ratelimit",
    async () => {
      try {
        const settings = await SettingsRepository.get("ratelimit");
        if (!settings) return { max: 30, duration: 5000 };
        return settings;
      } catch {
        return { max: 30, duration: 5000 };
      }
    },
    { detail: { tags: ["Settings"] } },
  )
  .put(
    "/settings/ratelimit",
    async ({ body }) => {
      try {
        const newSettings = {
          max: body.max ?? 30,
          duration: body.duration ?? 5000,
        };
        await SettingsRepository.set("ratelimit", newSettings);
        setRatelimit(newSettings);
        return { success: true };
      } catch (err) {
        console.error("[cap] PUT /settings/ratelimit error:", err.message);
        return { success: false, error: "Failed to update ratelimit settings" };
      }
    },
    {
      body: t.Object({
        max: t.Optional(t.Number({ minimum: 1, maximum: 10000 })),
        duration: t.Optional(t.Number({ minimum: 1000, maximum: 3600000 })),
      }),
      detail: { tags: ["Settings"] },
    },
  )
  .get(
    "/settings/cors",
    async () => {
      try {
        const settings = await SettingsRepository.get("cors");
        if (!settings) return { origins: null };
        return settings;
      } catch {
        return { origins: null };
      }
    },
    { detail: { tags: ["Settings"] } },
  )
  .put(
    "/settings/cors",
    async ({ body }) => {
      try {
        const newSettings = {
          origins: body.origins ?? null,
        };
        await SettingsRepository.set("cors", newSettings);
        setCorsDefault(newSettings);
        invalidateCorsCache();
        return { success: true };
      } catch (err) {
        console.error("[cap] PUT /settings/cors error:", err.message);
        return { success: false, error: "Failed to update CORS settings" };
      }
    },
    {
      body: t.Object({
        origins: t.Union([t.Array(t.String()), t.Null()]),
      }),
      detail: { tags: ["Settings"] },
    },
  )
  .get(
    "/settings/filtering",
    async () => {
      try {
        const settings = await SettingsRepository.get("filtering");
        if (!settings) return { blockNonBrowserUA: false, requiredHeaders: [] };
        return settings;
      } catch {
        return { blockNonBrowserUA: false, requiredHeaders: [] };
      }
    },
    { detail: { tags: ["Settings"] } },
  )
  .put(
    "/settings/filtering",
    async ({ body }) => {
      try {
        const newSettings = {
          blockNonBrowserUA: body.blockNonBrowserUA ?? false,
          requiredHeaders: body.requiredHeaders ?? [],
        };
        await SettingsRepository.set("filtering", newSettings);
        setFiltering(newSettings);
        return { success: true };
      } catch (err) {
        console.error("[cap] PUT /settings/filtering error:", err.message);
        return { success: false, error: "Failed to update filtering settings" };
      }
    },
    {
      body: t.Object({
        blockNonBrowserUA: t.Optional(t.Boolean()),
        requiredHeaders: t.Optional(t.Array(t.String())),
      }),
      detail: { tags: ["Settings"] },
    },
  )
  .get(
    "/settings/ipdb",
    async () => {
      return { ...getIPDBStatus(), progress: getDownloadProgress() };
    },
    { detail: { tags: ["Settings"] } },
  )
  .post(
    "/settings/ipdb/download",
    async ({ body, set }) => {
      const progress = getDownloadProgress();
      if (progress.active) {
        set.status = 409;
        return { success: false, error: "Download already in progress" };
      }
      const mode = body.mode;
      if (!["dbip", "maxmind", "ipinfo"].includes(mode)) {
        set.status = 400;
        return { success: false, error: "Invalid mode" };
      }
      if (mode === "maxmind" && (!body.maxmindAccountId || !body.maxmindKey)) {
        set.status = 400;
        return {
          success: false,
          error: "MaxMind account ID and license key required",
        };
      }
      if (mode === "ipinfo" && !body.ipinfoToken) {
        set.status = 400;
        return { success: false, error: "IPInfo token required" };
      }
      downloadDB(mode, {
        maxmindAccountId: body.maxmindAccountId,
        maxmindKey: body.maxmindKey,
        ipinfoToken: body.ipinfoToken,
      }).catch((e) => {
        console.error("[cap] IP DB download failed:", e.message);
      });
      return { success: true };
    },
    {
      body: t.Object({
        mode: t.String(),
        maxmindAccountId: t.Optional(t.String()),
        maxmindKey: t.Optional(t.String()),
        ipinfoToken: t.Optional(t.String()),
      }),
      detail: { tags: ["Settings"] },
    },
  )
  .get("/settings/ipdb/progress", () => getDownloadProgress(), {
    detail: { tags: ["Settings"] },
  })
  .delete(
    "/settings/ipdb",
    async () => {
      await deleteDB();
      return { success: true };
    },
    { detail: { tags: ["Settings"] } },
  )
  .get("/settings/rsw", () => getRswStatus(), {
    detail: { tags: ["Settings"] },
  })
  .post(
    "/settings/rsw/ensure",
    async ({ set }) => {
      try {
        const next = await ensureRswKeypair();
        return { success: true, ...next };
      } catch (e) {
        console.error("[cap] RSW keypair generation failed:", e);
        set.status = 500;
        return { success: false, error: "Generation failed" };
      }
    },
    { detail: { tags: ["Settings"] } },
  )
  .get(
    "/about",
    async () => {
      const pkg = await import("../package.json", { with: { type: "json" } });

      return {
        node: process.version,
        ver: pkg.default.version,
        demo: isDemoMode(),
      };
    },
    {},
  )
  .post(
    "/logout",
    async ({ body, headers, set }) => {
      const { authorization } = headers;
      if (!authorization) {
        set.status = 401;
        return { success: false, error: "Unauthorized" };
      }

      const { hash } = JSON.parse(
        atob(authorization.replace("Bearer ", "").trim()),
      );

      let session = hash;

      if (body.session) {
        if (body.session.length < 10) {
          return { success: false, error: "Session code too short" };
        }

        const allHashes = await db.smembers("sessions");
        const match = allHashes.find((h) => h.endsWith(body.session));

        if (!match) {
          set.status = 404;
          return { success: false, error: "Session not found" };
        }

        session = match;
      }

      await db.del(`session:${session}`);
      await db.srem("sessions", session);

      return { success: true };
    },
    {
      body: t.Optional(
        t.Object({
          session: t.Optional(t.String()),
        }),
      ),
      detail: {
        tags: ["Settings"],
      },
    },
  );
