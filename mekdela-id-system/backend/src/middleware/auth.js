import jwt from "jsonwebtoken";
import { pool } from "../config/database.js";

export async function requireAuth(request, response, next) {
  const header = request.get("Authorization");
  const token = header?.startsWith("Bearer ") ? header.slice(7) : null;

  if (!token) {
    return response.status(401).json({ error: "Authentication required." });
  }

  try {
    request.user = jwt.verify(token, process.env.JWT_SECRET);
    const user = await pool.query(
      "SELECT token_version, is_active FROM users WHERE id = $1",
      [request.user.sub],
    );
    if (
      user.rowCount === 0 ||
      !user.rows[0].is_active ||
      request.user.ver !== user.rows[0].token_version
    ) {
      return response.status(401).json({ error: "Session has been revoked or expired." });
    }
    return next();
  } catch {
    if (!request.user) return response.status(401).json({ error: "Invalid or expired session." });
    return next(new Error("Session validation failed."));
  }
}

export function requireRole(...allowedRoles) {
  return async (request, response, next) => {
    try {
      const result = await pool.query(
        `SELECT r.name
           FROM user_roles ur
           JOIN roles r ON r.id = ur.role_id
          WHERE ur.user_id = $1`,
        [request.user.sub],
      );
      const roles = result.rows.map((row) => row.name);
      if (!allowedRoles.some((role) => roles.includes(role))) {
        return response.status(403).json({ error: "Permission denied." });
      }
      return next();
    } catch (error) {
      console.error(error);
      return response.status(500).json({ error: "Authorization check failed." });
    }
  };
}
