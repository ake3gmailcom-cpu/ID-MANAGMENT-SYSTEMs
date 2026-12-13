import express from "express";
import { z } from "zod";
import { pool } from "../config/database.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

export const studentsRouter = express.Router();
studentsRouter.use(requireAuth);

export const studentSchema = z.object({
  studentId: z.string().trim().min(1).max(50),
  firstName: z.string().trim().min(1).max(100),
  middleName: z.string().trim().max(100).optional(),
  lastName: z.string().trim().min(1).max(100),
  gender: z.enum(["male", "female", "other"]).optional(),
  dateOfBirth: z.string().date(),
  email: z.string().email().optional().or(z.literal("")),
  phone: z.string().trim().max(30).optional(),
  college: z.string().trim().min(1).max(255),
  department: z.string().trim().min(1).max(255),
  degreeProgram: z.string().trim().min(1).max(255),
  motherName: z.string().trim().min(1).max(200),
  emergencyContactName: z.string().trim().min(1).max(200),
  emergencyContactPhone: z.string().trim().min(1).max(30),
  woreda: z.string().trim().min(1).max(120),
  kebele: z.string().trim().min(1).max(120),
  zone: z.string().trim().min(1).max(120),
  region: z.string().trim().min(1).max(120),
  nationality: z.string().trim().min(1).max(120),
  faceSearchOptIn: z.boolean().optional().default(false),
  academicYear: z.string().trim().max(30).optional(),
  admissionYear: z.coerce.number().int().min(1900).max(2200).optional(),
});

studentsRouter.get(
  "/",
  requireRole("Super Administrator", "Registrar", "ID Card Officer", "Viewer"),
  async (request, response) => {
    const limit = Math.min(Math.max(Number(request.query.limit) || 25, 1), 100);
    const offset = Math.max(Number(request.query.offset) || 0, 0);
    const result = await pool.query(
      `SELECT s.id, s.person_id AS "personId", s.student_id AS "identificationNumber",
              concat_ws(' ', p.first_name, p.middle_name, p.last_name) AS name,
              c.name AS college, d.name AS department, s.degree_program AS "degreeProgram",
              s.academic_year AS "academicYear", s.admission_year AS "admissionYear",
              s.status, p.email, p.phone, p.gender,
              p.face_search_opt_in AS "faceSearchOptIn"
         FROM students s
         JOIN people p ON p.id = s.person_id
         JOIN colleges c ON c.id = s.college_id
         JOIN departments d ON d.id = s.department_id
        ORDER BY p.last_name, p.first_name
        LIMIT $1 OFFSET $2`,
      [limit, offset],
    );
    response.json({ records: result.rows });
  },
);

studentsRouter.post(
  "/",
  requireRole("Super Administrator", "Registrar"),
  async (request, response) => {
    const parsed = studentSchema.safeParse(request.body);
    if (!parsed.success) {
      return response.status(400).json({
        error: "Invalid student information.",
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
      const college = await client.query(
        `INSERT INTO colleges (name) VALUES ($1)
         ON CONFLICT (name) DO UPDATE SET is_active = TRUE
         RETURNING id`,
        [input.college],
      );
      const department = await client.query(
        `INSERT INTO departments (college_id, name) VALUES ($1, $2)
         ON CONFLICT (college_id, name) DO UPDATE SET is_active = TRUE
         RETURNING id`,
        [college.rows[0].id, input.department],
      );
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
      const student = await client.query(
        `INSERT INTO students
           (person_id, student_id, college_id, department_id, degree_program, academic_year, admission_year)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [
          person.rows[0].id,
          input.studentId,
          college.rows[0].id,
          department.rows[0].id,
          input.degreeProgram,
          input.academicYear || null,
          input.admissionYear || null,
        ],
      );
      await client.query(
        `INSERT INTO student_private_details
           (student_id, mother_full_name, emergency_contact_name, emergency_contact_phone,
            woreda, kebele, zone, region, nationality)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          student.rows[0].id,
          input.motherName,
          input.emergencyContactName,
          input.emergencyContactPhone,
          input.woreda,
          input.kebele,
          input.zone,
          input.region,
          input.nationality,
        ],
      );
      await client.query("COMMIT");
      response.status(201).json({
        id: student.rows[0].id,
        personId: person.rows[0].id,
      });
    } catch (error) {
      await client.query("ROLLBACK");
      if (error.code === "23505") {
        return response.status(409).json({ error: "That student ID is already registered." });
      }
      throw error;
    } finally {
      client.release();
    }
  },
);
