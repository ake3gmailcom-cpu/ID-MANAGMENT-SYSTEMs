import pg from "pg";
import fs from "node:fs";
import "dotenv/config";

const { Pool } = pg;
const sslEnabled =
  process.env.DATABASE_SSL === "true" || process.env.NODE_ENV === "production";

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: sslEnabled
    ? {
        rejectUnauthorized: true,
        ...(process.env.DATABASE_CA_CERT
          ? { ca: fs.readFileSync(process.env.DATABASE_CA_CERT, "utf8") }
          : {}),
      }
    : false,
});
