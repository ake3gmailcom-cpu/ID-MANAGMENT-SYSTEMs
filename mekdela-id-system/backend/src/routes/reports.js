import express from "express";
import { pool } from "../config/database.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

export const reportsRouter = express.Router();
reportsRouter.use(requireAuth);

reportsRouter.get("/dashboard", requireRole("Super Administrator", "Registrar", "ID Card Officer", "Viewer"), async (_request, response) => {
  const result = await pool.query(`
    SELECT
      (SELECT count(*) FROM students) AS students,
      (SELECT count(*) FROM staff) AS staff,
      (SELECT count(*) FROM id_cards WHERE status = 'issued' AND (expiration_date IS NULL OR expiration_date >= CURRENT_DATE)) AS "issuedCards",
      (SELECT count(*) FROM id_cards WHERE status = 'pending') AS "pendingCards",
      (SELECT count(*) FROM id_cards WHERE status = 'expired' OR (status = 'issued' AND expiration_date < CURRENT_DATE)) AS "expiredCards",
      (SELECT count(*) FROM id_cards WHERE status = 'revoked') AS "revokedCards"
  `);
  const row = result.rows[0];
  response.json(Object.fromEntries(Object.entries(row).map(([key, value]) => [key, Number(value)])));
});
