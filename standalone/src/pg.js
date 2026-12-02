import pg from "pg";
import path from "node:path";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL;
if (!connectionString) {
  console.warn("[cap-pg] DATABASE_URL not set, PostgreSQL disabled");
}

let pool = null;

export async function initializeDatabase() {
  if (!connectionString) {
    console.log("[cap-pg] Skipping database initialization (no DATABASE_URL)");
    return;
  }

  try {
    pool = new pg.Pool({
      connectionString,
      max: parseInt(process.env.DATABASE_POOL_SIZE || "10", 10),
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    });

    // Test connection
    const client = await pool.connect();
    await client.query("SELECT NOW()");
    client.release();
    console.log("[cap-pg] Database connected");

    // Run migrations
    await runMigrations();
  } catch (err) {
    console.error("[cap-pg] Database initialization failed:", err.message);
    throw err;
  }
}

async function runMigrations() {
  if (!pool) return;

  try {
    // Ensure migrations table exists
    await pool.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Get list of migration files
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const projectRoot = path.dirname(__dirname);
    const migrationsDir = path.join(projectRoot, "migrations");
    
    let files = [];
    try {
      files = await fs.readdir(migrationsDir);
    } catch (err) {
      if (err.code === "ENOENT") {
        console.log("[cap-pg] Migrations directory not found, skipping migrations");
        return;
      }
      throw err;
    }
    
    const migrationFiles = files
      .filter((f) => f.endsWith(".sql"))
      .sort();

    for (const file of migrationFiles) {
      const version = parseInt(file.split("_")[0], 10);
      if (isNaN(version)) continue;

      // Check if already executed
      const { rows } = await pool.query(
        "SELECT 1 FROM schema_migrations WHERE version = $1",
        [version]
      );

      if (rows.length > 0) {
        console.log(`[cap-pg] Migration ${file} already executed`);
        continue;
      }

      // Execute migration
      const filePath = path.join(migrationsDir, file);
      const sql = await fs.readFile(filePath, "utf-8");
      console.log(`[cap-pg] Executing migration ${file}...`);

      // Split by ; and execute each statement
      const statements = sql
        .split(";")
        .map((s) => s.trim())
        .filter((s) => s.length > 0);

      for (const stmt of statements) {
        await pool.query(stmt);
      }

      // Record migration
      await pool.query(
        "INSERT INTO schema_migrations (version, name) VALUES ($1, $2)",
        [version, file]
      );
      console.log(`[cap-pg] Migration ${file} executed successfully`);
    }
  } catch (err) {
    console.error("[cap-pg] Migration failed:", err.message);
    throw err;
  }
}

export async function getPool() {
  if (!pool) {
    throw new Error("Database not initialized. Call initializeDatabase() first.");
  }
  return pool;
}

export async function query(sql, params) {
  const pool = await getPool();
  return pool.query(sql, params);
}

export async function closeDatabase() {
  if (pool) {
    await pool.end();
    pool = null;
    console.log("[cap-pg] Database connection closed");
  }
}

export const database = {
  async query(sql, params) {
    return query(sql, params);
  },
  async close() {
    return closeDatabase();
  },
};
