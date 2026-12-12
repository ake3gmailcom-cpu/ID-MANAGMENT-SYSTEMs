import express from "express";
import { z } from "zod";
import { pool } from "../config/database.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

export const faceSearchRouter = express.Router();
faceSearchRouter.use(
  requireAuth,
  requireRole("Super Administrator", "Registrar", "ID Card Officer"),
);

export const faceSearchAuditSchema = z.object({
  candidateCount: z.number().int().min(0).max(10000),
  faceCount: z.number().int().min(0).max(10),
  suggestionCount: z.number().int().min(0).max(5),
  status: z.enum(["suggestions", "no_face", "multiple_faces", "no_eyes", "no_match"]),
}).strict();

export const faceSearchConsentSchema = z.object({
  optIn: z.boolean(),
}).strict();

faceSearchRouter.patch(
  "/people/:id/consent",
  requireRole("Super Administrator", "Registrar"),
  async (request, response) => {
    const parsed = faceSearchConsentSchema.safeParse(request.body);
    if (!parsed.success) {
      return response.status(400).json({ error: "Choose whether this person has explicitly opted in to face matching." });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const person = await client.query(
        `UPDATE people
            SET face_search_opt_in = $1,
                face_search_consent_at = CASE WHEN $1 THEN NOW() END,
                face_search_consent_by = CASE WHEN $1 THEN $2::uuid END,
                updated_at = NOW()
          WHERE id = $3
          RETURNING face_search_opt_in AS "faceSearchOptIn"`,
        [parsed.data.optIn, request.user.sub, request.params.id],
      );
      if (person.rowCount === 0) {
        await client.query("ROLLBACK");
        return response.status(404).json({ error: "Person not found." });
      }

      await client.query(
        `INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, ip_address, user_agent)
         VALUES ($1, $2, 'person', $3, $4, $5)`,
        [
          request.user.sub,
          parsed.data.optIn ? "face_search_opt_in" : "face_search_opt_out",
          request.params.id,
          request.ip || null,
          request.get("user-agent") || null,
        ],
      );
      await client.query("COMMIT");
      response.json(person.rows[0]);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },
);

faceSearchRouter.get("/candidates", async (request, response) => {
  const result = await pool.query(
    `SELECT person_id AS "personId", name, "recordType", "identificationNumber",
            college, department
       FROM (
         SELECT p.id AS person_id,
                concat_ws(' ', p.first_name, p.middle_name, p.last_name) AS name,
                'Student' AS "recordType",
                s.student_id AS "identificationNumber",
                c.name AS college,
                d.name AS department
           FROM people p
           JOIN students s ON s.person_id = p.id AND s.status = 'active'
           JOIN colleges c ON c.id = s.college_id
           JOIN departments d ON d.id = s.department_id
          WHERE p.is_active = TRUE AND p.face_search_opt_in = TRUE AND p.photo_file_id IS NOT NULL
         UNION ALL
         SELECT p.id AS person_id,
                concat_ws(' ', p.first_name, p.middle_name, p.last_name) AS name,
                'Staff' AS "recordType",
                s.staff_id AS "identificationNumber",
                coalesce(c.name, s.office_name) AS college,
                coalesce(d.name, s.job_title) AS department
           FROM people p
           JOIN staff s ON s.person_id = p.id AND s.employment_status = 'active'
           LEFT JOIN colleges c ON c.id = s.college_id
           LEFT JOIN departments d ON d.id = s.department_id
          WHERE p.is_active = TRUE AND p.face_search_opt_in = TRUE AND p.photo_file_id IS NOT NULL
       ) candidates
      ORDER BY name`,
  );
  await pool.query(
    `INSERT INTO audit_logs (actor_id, action, entity_type, ip_address, user_agent, metadata)
     VALUES ($1, 'face_search_candidate_listed', 'face_search', $2, $3, $4::jsonb)`,
    [
      request.user.sub,
      request.ip || null,
      request.get("user-agent") || null,
      JSON.stringify({ candidateCount: result.rowCount }),
    ],
  );
  response.json({ records: result.rows });
});

faceSearchRouter.post("/audit", async (request, response) => {
  const parsed = faceSearchAuditSchema.safeParse(request.body);
  if (!parsed.success) {
    return response.status(400).json({ error: "Invalid face scan audit details." });
  }

  const { candidateCount, faceCount, suggestionCount, status } = parsed.data;
  await pool.query(
    `INSERT INTO audit_logs (actor_id, action, entity_type, ip_address, user_agent, metadata)
     VALUES ($1, 'face_search_scan', 'face_search', $2, $3, $4::jsonb)`,
    [
      request.user.sub,
      request.ip || null,
      request.get("user-agent") || null,
      JSON.stringify({ candidateCount, faceCount, suggestionCount, status }),
    ],
  );
  response.status(201).json({ recorded: true });
});
