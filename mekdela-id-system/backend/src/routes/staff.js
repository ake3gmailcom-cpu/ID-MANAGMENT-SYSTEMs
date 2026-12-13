import express from "express";
import { z } from "zod";
import { pool } from "../config/database.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

export const staffRouter = express.Router();
staffRouter.use(requireAuth);

export const staffSchema = z.object({
  staffId: z.string().trim().min(1).max(50),
  firstName: z.string().trim().min(1).max(100),
  middleName: z.string().trim().max(100).optional(),
  lastName: z.string().trim().min(1).max(100),
  gender: z.enum(["male", "female", "other"]).optional(),
  dateOfBirth: z.string().date().optional(),
  email: z.string().email().optional().or(z.literal("")),
  phone: z.string().trim().max(30).optional(),
  college: z.string().trim().max(255).optional(),
  department: z.string().trim().max(255).optional(),
  officeName: z.string().trim().max(255).optional(),
  jobTitle: z.string().trim().min(1).max(255),
  employmentDate: z.string().date().optional(),
  faceSearchOptIn: z.boolean().optional().default(false),
});

staffRouter.get(
  "/",
  requireRole("Super Administrator", "Registrar", "ID Card Officer", "Viewer"),
  async (_request, response) => {
    const result = await pool.query(
      `SELECT s.id, s.person_id AS "personId", s.staff_id AS "identificationNumber",
              concat_ws(' ', p.first_name, p.middle_name, p.last_name) AS name,
              c.name AS college, d.name AS department, s.office_name AS "officeName",
              s.job_title AS "jobTitle", s.employment_status AS status, p.email, p.phone, p.gender,
              p.face_search_opt_in AS "faceSearchOptIn"
         FROM staff s
         JOIN people p ON p.id = s.person_id
         LEFT JOIN colleges c ON c.id = s.college_id
         LEFT JOIN departments d ON d.id = s.department_id
        ORDER BY p.last_name, p.first_name`,
    );
    response.json({ records: result.rows });
  },
);

staffRouter.post(
  "/",
  requireRole("Super Administrator", "Registrar"),
  async (request, response) => {
    const parsed = staffSchema.safeParse(request.body);
    if (!parsed.success) {
      return response.status(400).json({
        error: "Invalid staff information.",
        details: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const input = parsed.data;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      let collegeId = null;
      let departmentId = null;
      if (input.college) {
        const college = await client.query(
          `INSERT INTO colleges (name) VALUES ($1)
           ON CONFLICT (name) DO UPDATE SET is_active = TRUE
           RETURNING id`,
          [input.college],
        );
        collegeId = college.rows[0].id;
        if (input.department) {
          const department = await client.query(
            `INSERT INTO departments (college_id, name) VALUES ($1, $2)
             ON CONFLICT (college_id, name) DO UPDATE SET is_active = TRUE
             RETURNING id`,
            [collegeId, input.department],
          );
          departmentId = department.rows[0].id;
        }
      }

      const person = await client.query(
        `INSERT INTO people
           (first_name, middle_name, last_name, gender, date_of_birth, email, phone,
            face_search_opt_in, face_search_consent_at, face_search_consent_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $8 THEN NOW() END, CASE WHEN $8 THEN $9::uuid END)
         RETURNING id`,
        [
          input.firstName,
          input.middleName || null,
          input.lastName,
          input.gender || null,
          input.dateOfBirth || null,
          input.email || null,
          input.phone || null,
          input.faceSearchOptIn,
          request.user.sub,
        ],
      );
      const staff = await client.query(
        `INSERT INTO staff
           (person_id, staff_id, college_id, department_id, job_title, office_name, employment_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [
          person.rows[0].id,
          input.staffId,
          collegeId,
          departmentId,
          input.jobTitle,
          input.officeName || null,
          input.employmentDate || null,
        ],
      );
      await client.query("COMMIT");
      response.status(201).json({
        id: staff.rows[0].id,
        personId: person.rows[0].id,
      });
    } catch (error) {
      await client.query("ROLLBACK");
      if (error.code === "23505") {
        return response.status(409).json({ error: "That staff ID is already registered." });
      }
      throw error;
    } finally {
      client.release();
    }
  },
);
