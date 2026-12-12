import fs from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import "dotenv/config";

const { Pool } = pg;
const sslEnabled =
  process.env.DATABASE_SSL === "true" || process.env.NODE_ENV === "production";

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: sslEnabled
    ? {
        rejectUnauthorized: true,
        ...(process.env.DATABASE_CA_CERT
          ? { ca: readFileSync(process.env.DATABASE_CA_CERT, "utf8") }
          : {}),
      }
    : false,
});

async function migrate() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name VARCHAR(255) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const migrationsDirectory = path.resolve("..", "database", "migrations");
  const files = (await fs.readdir(migrationsDirectory))
    .filter((file) => /^\d+.*\.sql$/.test(file))
    .sort();

  for (const file of files) {
    const applied = await pool.query(
      "SELECT 1 FROM schema_migrations WHERE name = $1",
      [file],
    );
    if (applied.rowCount > 0) continue;

    const sql = await fs.readFile(path.join(migrationsDirectory, file), "utf8");
    await pool.query(sql);
    await pool.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
    console.log(`Applied migration: ${file}`);
  }
}

migrate()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
