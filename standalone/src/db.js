import { createClient } from "redis";

const redisUrl =
  process.env.REDIS_URL || process.env.VALKEY_URL || "redis://localhost:6379";
const prefix = process.env.REDIS_PREFIX || "";

// Node.js compatible sleep utility
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

let client = createClient({
  url: redisUrl,
  socket: {
    reconnectStrategy: (retries) => Math.min(retries * 100, 3000),
  },
});

// Handle connection errors
client.on("error", (err) => console.error("[cap] redis client error", err));

let reconnecting = null;

// Initialize client connection
await client.connect();
await client.ping();

const CONNECTION_ERRORS = new Set([
  "ECONNREFUSED",
  "ETIMEDOUT",
  "ENOTFOUND",
  "ERR_REDIS_CONNECTION_CLOSED",
  "ERR_REDIS_CONNECTION_TIMEOUT",
]);

const reconnect = () => {
  reconnecting ??= (async () => {
    console.error("[cap] redis connection lost, reconnecting");
    for (let delay = 500; ; delay = Math.min(delay * 2, 15000)) {
      try {
        await client.connect();
        await client.ping();
        console.error("[cap] redis reconnected");
        return;
      } catch (err) {
        await sleep(delay);
      }
    }
  })().finally(() => {
    reconnecting = null;
  });
  return reconnecting;
};

async function withReconnect(run) {
  try {
    return await run();
  } catch (error) {
    const isConnectionError = CONNECTION_ERRORS.has(error?.code) || 
                             error?.message?.includes("ECONNREFUSED") ||
                             error?.message?.includes("ETIMEDOUT") ||
                             !client.isReady;
    if (!isConnectionError) throw error;
    await Promise.race([reconnect(), sleep(4000)]);
    try {
      return await run();
    } catch (retryError) {
      const isRetryConnectionError = CONNECTION_ERRORS.has(retryError?.code) || 
                                    !client.isReady;
      if (isRetryConnectionError) reconnect();
      throw retryError;
    }
  }
}

const addPrefix = (k) => (typeof k === "string" && k.length ? prefix + k : k);
const stripPrefix = (k) =>
  typeof k === "string" && k.startsWith(prefix) ? k.slice(prefix.length) : k;

// Redis command wrapper with prefix support
const db = {
  // Key operations
  async get(key) {
    return withReconnect(() => client.get(addPrefix(key)));
  },
  async getBuffer(key) {
    return withReconnect(() => client.getBuffer(addPrefix(key)));
  },
  async set(key, value, ttl) {
    if (ttl) {
      return withReconnect(() => client.setEx(addPrefix(key), ttl, value));
    }
    return withReconnect(() => client.set(addPrefix(key), value));
  },
  async setex(key, ttl, value) {
    return withReconnect(() => client.setEx(addPrefix(key), ttl, value));
  },
  async del(...keys) {
    if (!keys.length) return 0;
    return withReconnect(() => client.del(keys.map(addPrefix)));
  },
  async exists(...keys) {
    if (!keys.length) return 0;
    return withReconnect(() => client.exists(keys.map(addPrefix)));
  },
  async incr(key) {
    return withReconnect(() => client.incr(addPrefix(key)));
  },
  async decr(key) {
    return withReconnect(() => client.decr(addPrefix(key)));
  },
  async expire(key, seconds) {
    return withReconnect(() => client.expire(addPrefix(key), seconds));
  },
  async ttl(key) {
    return withReconnect(() => client.ttl(addPrefix(key)));
  },
  async mget(...keys) {
    if (!keys.length) return [];
    return withReconnect(() => client.mGet(keys.map(addPrefix)));
  },

  // Set operations
  async sadd(key, ...members) {
    return withReconnect(() => client.sAdd(addPrefix(key), members));
  },
  async srem(key, ...members) {
    return withReconnect(() => client.sRem(addPrefix(key), members));
  },
  async smembers(key) {
    return withReconnect(() => client.sMembers(addPrefix(key)));
  },
  async scard(key) {
    return withReconnect(() => client.sCard(addPrefix(key)));
  },
  async sismember(key, member) {
    return withReconnect(() => client.sIsMember(addPrefix(key), member));
  },

  // Hash operations
  async hget(key, field) {
    return withReconnect(() => client.hGet(addPrefix(key), field));
  },
  async hset(key, field, value) {
    return withReconnect(() => client.hSet(addPrefix(key), field, value));
  },
  async hmset(key, fieldValues) {
    return withReconnect(() => client.hSet(addPrefix(key), fieldValues));
  },
  async hmget(key, ...fields) {
    return withReconnect(() => client.hMGet(addPrefix(key), fields));
  },
  async hgetall(key) {
    return withReconnect(() => client.hGetAll(addPrefix(key)));
  },
  async hincrby(key, field, increment) {
    return withReconnect(() => client.hIncrBy(addPrefix(key), field, increment));
  },
  async hdel(key, ...fields) {
    return withReconnect(() => client.hDel(addPrefix(key), fields));
  },

  // Ping and connection
  async ping() {
    return withReconnect(() => client.ping());
  },

  // Generic send method for compatibility (rarely used, converted to specific calls)
  async send(cmd, args = []) {
    const upper = cmd.toUpperCase();
    if (upper === "PING") return db.ping();
    if (upper === "GET") return db.get(args[0]);
    if (upper === "SET" && args.length >= 2) return db.set(args[0], args[1], args[2]);
    if (upper === "DEL") return db.del(...args);
    if (upper === "KEYS") {
      const pattern = addPrefix(args[0]);
      const keys = await withReconnect(() => client.keys(pattern));
      return keys.map(stripPrefix);
    }
    // Fallback: direct command execution (for commands not explicitly wrapped)
    console.warn(`[cap] Unhandled redis command: ${cmd}`);
    return null;
  },
};

export async function hgetall(key) {
  return db.hgetall(key);
}

export { db };
