import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { pool } from "../config/database.js";
import { requireAuth } from "../middleware/auth.js";

export const authRouter = express.Router();

authRouter.get("/setup-status", async (_request, response) => {
  const result = await pool.query(
    `SELECT EXISTS (
       SELECT 1 FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id
       WHERE r.name = 'Super Administrator'
     ) AS "hasAdministrator"`,
  );
  response.json({
    hasAdministrator: result.rows[0].hasAdministrator,
    bootstrapConfigured: Boolean(process.env.BOOTSTRAP_SECRET),
  });
});

authRouter.post("/bootstrap", async (request, response) => {
  try {
    if (!process.env.BOOTSTRAP_SECRET) {
      return response.status(503).json({ error: "Bootstrap is not configured." });
    }
    if (request.body.secret !== process.env.BOOTSTRAP_SECRET) {
      return response.status(403).json({ error: "Invalid bootstrap secret." });
    }
    const schema = z.object({
      email: z.string().email(),
      password: z.string().min(12),
      firstName: z.string().min(1),
      lastName: z.string().min(1),
    });
    const input = schema.parse(request.body);
    const passwordHash = await bcrypt.hash(input.password, 12);

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(804213)");
      const existing = await client.query(
        `SELECT 1 FROM user_roles ur
         JOIN roles r ON r.id = ur.role_id
         WHERE r.name = 'Super Administrator' LIMIT 1`,
      );
      if (existing.rowCount > 0) {
        await client.query("ROLLBACK");
        return response.status(409).json({ error: "Initial administrator already exists." });
      }
      const role = await client.query(
        "SELECT id FROM roles WHERE name = 'Super Administrator'",
      );
      if (role.rowCount === 0) {
        await client.query("ROLLBACK");
        return response.status(503).json({ error: "Run the database seed before creating an administrator." });
      }
      const user = await client.query(
        `INSERT INTO users (email, password_hash, first_name, last_name)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [input.email.toLowerCase(), passwordHash, input.firstName, input.lastName],
      );
      await client.query(
        `INSERT INTO user_roles (user_id, role_id)
         SELECT $1, id FROM roles WHERE name = 'Super Administrator'`,
        [user.rows[0].id],
      );
      await client.query("COMMIT");
      return response.status(201).json({ message: "Initial administrator created." });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    if (error?.name === "ZodError") {
      return response.status(400).json({ error: "Invalid administrator information." });
    }
    console.error(error);
    return response.status(500).json({ error: "Administrator bootstrap failed." });
  }
});

authRouter.post("/login", async (request, response) => {
  const schema = z.object({ email: z.string().email(), password: z.string().min(1) });
  const parsed = schema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ error: "Invalid login information." });

  const { email, password } = parsed.data;
  const result = await pool.query(
    "SELECT id, email, password_hash, first_name, last_name, is_active, failed_login_attempts, locked_until, token_version FROM users WHERE email = $1",
    [email.toLowerCase()],
  );
  if (result.rowCount === 0) {
    await pool.query(
      "INSERT INTO login_history (email, success, ip_address, user_agent) VALUES ($1, FALSE, $2, $3)",
      [email.toLowerCase(), request.ip, request.get("User-Agent") || null],
    );
    return response.status(401).json({ error: "Invalid email or password." });
  }

  const user = result.rows[0];
  if (!user.is_active || (user.locked_until && user.locked_until > new Date())) {
    return response.status(423).json({ error: "Account is locked or inactive." });
  }
  const passwordValid = user.password_hash && await bcrypt.compare(password, user.password_hash);
  if (!passwordValid) {
    await pool.query(
      `UPDATE users SET failed_login_attempts = failed_login_attempts + 1,
       locked_until = CASE WHEN failed_login_attempts + 1 >= 5 THEN NOW() + interval '15 minutes' ELSE locked_until END
       WHERE id = $1`,
      [user.id],
    );
    await pool.query(
      "INSERT INTO login_history (user_id, email, success, ip_address, user_agent) VALUES ($1, $2, FALSE, $3, $4)",
      [user.id, email.toLowerCase(), request.ip, request.get("User-Agent") || null],
    );
    return response.status(401).json({ error: "Invalid email or password." });
  }

  await pool.query(
    "UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = NOW() WHERE id = $1",
    [user.id],
  );
  await pool.query(
    "INSERT INTO login_history (user_id, email, success, ip_address, user_agent) VALUES ($1, $2, TRUE, $3, $4)",
    [user.id, user.email, request.ip, request.get("User-Agent") || null],
  );
  const token = jwt.sign(
    { sub: user.id, email: user.email, name: `${user.first_name} ${user.last_name}`, ver: user.token_version },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || "8h" },
  );
  const roles = await pool.query(
    `SELECT r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = $1`,
    [user.id],
  );
  return response.json({
    token,
    user: {
      id: user.id,
      email: user.email,
      name: `${user.first_name} ${user.last_name}`,
      roles: roles.rows.map((row) => row.name),
    },
  });
});

authRouter.post("/logout", requireAuth, async (request, response) => {
  await pool.query("UPDATE users SET token_version = token_version + 1 WHERE id = $1", [request.user.sub]);
  response.json({ message: "Logged out." });
});

authRouter.get("/me", requireAuth, async (request, response) => {
  const result = await pool.query(
    `SELECT u.id, u.email, u.first_name, u.last_name,
            COALESCE(array_agg(r.name) FILTER (WHERE r.name IS NOT NULL), '{}') AS roles
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id
      WHERE u.id = $1 GROUP BY u.id`,
    [request.user.sub],
  );
  response.json(result.rows[0] || null);
});
