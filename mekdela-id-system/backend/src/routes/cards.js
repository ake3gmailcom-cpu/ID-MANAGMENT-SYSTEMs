import crypto from "node:crypto";
import express from "express";
import { z } from "zod";
import QRCode from "qrcode";
import { pool } from "../config/database.js";
import { supabase, photoBucket } from "../config/supabase.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { createCardPdf } from "../services/cardPdf.js";

export const cardsRouter = express.Router();
export const verificationRouter = express.Router();

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

const cardDetailsSql = `
  SELECT c.id, c.card_number AS "cardNumber", c.status,
         c.issue_date AS "issueDate", c.expiration_date AS "expirationDate",
         c.person_id AS "personId", c.student_id AS "studentRecordId",
         c.staff_id AS "staffRecordId", c.custom_record_id AS "customRecordId",
         concat_ws(' ', p.first_name, p.middle_name, p.last_name) AS name,
         p.gender, p.photo_file_id AS "photoFileId",
         CASE
           WHEN c.student_id IS NOT NULL THEN
             coalesce((SELECT value->>'student' FROM system_settings WHERE key = 'id_type_labels'), 'Student')
           WHEN c.staff_id IS NOT NULL THEN
             coalesce((SELECT value->>'staff' FROM system_settings WHERE key = 'id_type_labels'), 'Staff')
           ELSE custom_category.name
         END AS "cardType",
         coalesce(st.student_id, sf.staff_id, custom_record.identifier_number) AS "identificationNumber",
         coalesce(college.name, office_college.name, custom_record.office_name) AS college,
         coalesce(department.name, office_department.name, sf.office_name, sf.job_title,
                  custom_record.department, custom_record.office_name) AS department,
         coalesce(sf.office_name, custom_record.office_name) AS "officeName",
         sf.job_title AS "jobTitle"
    FROM id_cards c
    JOIN people p ON p.id = c.person_id
    LEFT JOIN students st ON st.id = c.student_id
    LEFT JOIN colleges college ON college.id = st.college_id
    LEFT JOIN departments department ON department.id = st.department_id
    LEFT JOIN staff sf ON sf.id = c.staff_id
    LEFT JOIN colleges office_college ON office_college.id = sf.college_id
    LEFT JOIN departments office_department ON office_department.id = sf.department_id
    LEFT JOIN custom_id_records custom_record ON custom_record.id = c.custom_record_id
    LEFT JOIN id_card_categories custom_category ON custom_category.id = custom_record.category_id
`;

cardsRouter.get(
  "/",
  requireAuth,
  requireRole("Super Administrator", "Registrar", "ID Card Officer", "Viewer"),
  async (_request, response) => {
    const result = await pool.query(
      `${cardDetailsSql.replace(
        "c.status,",
        "CASE WHEN c.status = 'issued' AND c.expiration_date < CURRENT_DATE THEN 'expired' ELSE c.status END AS status,",
      )} ORDER BY c.created_at DESC`,
    );
    response.json({ records: result.rows });
  },
);

cardsRouter.post(
  "/",
  requireAuth,
  requireRole("Super Administrator", "Registrar"),
  async (request, response) => {
    const schema = z.object({
      personId: z.string().uuid(),
      studentId: z.string().uuid().optional(),
      staffId: z.string().uuid().optional(),
      customRecordId: z.string().uuid().optional(),
      expirationDate: z.string().date(),
    }).refine((value) => [value.studentId, value.staffId, value.customRecordId].filter(Boolean).length === 1, {
      message: "A card must target exactly one student, staff, or custom ID record.",
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return response.status(400).json({ error: "Invalid card application.", details: parsed.error.issues.map((issue) => ({ field: issue.path.join("."), message: issue.message })) });
    if (new Date(`${parsed.data.expirationDate}T00:00:00`) < new Date(new Date().toDateString())) {
      return response.status(400).json({ error: "Expiration date must be in the future." });
    }

    const input = parsed.data;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const owner = input.studentId
        ? await client.query("SELECT person_id FROM students WHERE id = $1", [input.studentId])
        : input.staffId
          ? await client.query("SELECT person_id FROM staff WHERE id = $1", [input.staffId])
          : await client.query("SELECT person_id FROM custom_id_records WHERE id = $1 AND is_active = TRUE", [input.customRecordId]);
      if (owner.rowCount === 0 || owner.rows[0].person_id !== input.personId) {
        await client.query("ROLLBACK");
        return response.status(400).json({ error: "Cardholder does not match the selected record." });
      }

      const cardNumber = `MAU-${crypto.randomBytes(8).toString("hex").toUpperCase()}`;
      const card = await client.query(
        `INSERT INTO id_cards
           (card_number, person_id, student_id, staff_id, custom_record_id, expiration_date)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, card_number AS "cardNumber", status`,
        [
          cardNumber,
          input.personId,
          input.studentId || null,
          input.staffId || null,
          input.customRecordId || null,
          input.expirationDate,
        ],
      );
      await client.query(
        `INSERT INTO card_approvals (card_id, action, actor_id, comment)
         VALUES ($1, 'submitted', $2, 'Card application submitted.')`,
        [card.rows[0].id, request.user.sub],
      );
      await client.query("COMMIT");
      response.status(201).json(card.rows[0]);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },
);

cardsRouter.post(
  "/:id/approve",
  requireAuth,
  requireRole("Super Administrator", "ID Card Officer"),
  async (request, response) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const card = await client.query(
        `UPDATE id_cards SET status = 'approved', updated_at = NOW()
          WHERE id = $1 AND status = 'pending' RETURNING id`,
        [request.params.id],
      );
      if (card.rowCount === 0) {
        await client.query("ROLLBACK");
        return response.status(409).json({ error: "Only pending cards can be approved." });
      }
      await client.query(
        `INSERT INTO card_approvals (card_id, action, actor_id, comment)
         VALUES ($1, 'approved', $2, $3)`,
        [request.params.id, request.user.sub, request.body.comment || null],
      );
      await client.query("COMMIT");
      response.json({ message: "Card approved." });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },
);

cardsRouter.post(
  "/:id/issue",
  requireAuth,
  requireRole("Super Administrator", "ID Card Officer"),
  async (request, response) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query(
        `SELECT c.id, c.card_number, c.expiration_date
           FROM id_cards c
          WHERE c.id = $1 AND c.status IN ('approved', 'issued')
          FOR UPDATE`,
        [request.params.id],
      );
      if (result.rowCount === 0) {
        await client.query("ROLLBACK");
        return response.status(409).json({ error: "Card must be approved before issuance." });
      }

      const card = result.rows[0];
      if (new Date(`${String(card.expiration_date).slice(0, 10)}T00:00:00`) < new Date(new Date().toDateString())) {
        await client.query("ROLLBACK");
        return response.status(400).json({ error: "Cannot issue a card with an expired validity date." });
      }
      const token = crypto.randomBytes(32).toString("base64url");
      const verificationUrl = `${process.env.PUBLIC_VERIFY_URL || "http://localhost:5173/verify"}/${token}`;
      const qrDataUrl = await QRCode.toDataURL(verificationUrl, { width: 320, margin: 1, errorCorrectionLevel: "H" });

      await client.query(
        `UPDATE id_cards
            SET status = 'issued', issue_date = COALESCE(issue_date, CURRENT_DATE), updated_at = NOW()
          WHERE id = $1`,
        [card.id],
      );
      await client.query(
        `INSERT INTO qr_tokens (card_id, token_hash)
         VALUES ($1, $2)
         ON CONFLICT (card_id) DO UPDATE
           SET token_hash = EXCLUDED.token_hash, is_active = TRUE, revoked_at = NULL, created_at = NOW()`,
        [card.id, hashToken(token)],
      );
      await client.query(
        `INSERT INTO card_approvals (card_id, action, actor_id, comment)
         VALUES ($1, 'issued', $2, 'Card issued with a unique QR token.')`,
        [card.id, request.user.sub],
      );
      await client.query("COMMIT");
      response.json({ token, verificationUrl, qrDataUrl });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },
);

cardsRouter.post(
  "/:id/revoke",
  requireAuth,
  requireRole("Super Administrator", "ID Card Officer"),
  async (request, response) => {
    const schema = z.object({ reason: z.string().trim().min(1).max(1000) });
    const input = schema.safeParse(request.body);
    if (!input.success) return response.status(400).json({ error: "A revocation reason is required." });

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const card = await client.query(
        `UPDATE id_cards
            SET status = 'revoked', revoked_at = NOW(), revoked_by = $2,
                revocation_reason = $3, updated_at = NOW()
          WHERE id = $1 AND status = 'issued'
          RETURNING id`,
        [request.params.id, request.user.sub, input.data.reason],
      );
      if (card.rowCount === 0) {
        await client.query("ROLLBACK");
        return response.status(409).json({ error: "Only issued cards can be revoked." });
      }
      await client.query(
        "UPDATE qr_tokens SET is_active = FALSE, revoked_at = NOW() WHERE card_id = $1",
        [request.params.id],
      );
      await client.query(
        `INSERT INTO card_approvals (card_id, action, actor_id, comment)
         VALUES ($1, 'revoked', $2, $3)`,
        [request.params.id, request.user.sub, input.data.reason],
      );
      await client.query("COMMIT");
      response.json({ message: "Card revoked." });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  },
);

cardsRouter.post(
  "/:id/print",
  requireAuth,
  requireRole("Super Administrator", "Registrar", "ID Card Officer"),
  async (request, response) => {
    const parsed = z.object({ token: z.string().min(32).max(64) }).safeParse(request.body);
    if (!parsed.success) return response.status(400).json({ error: "The active QR token is required to print this card." });
    const card = await pool.query(
      `SELECT c.id
         FROM id_cards c
         JOIN qr_tokens qt ON qt.card_id = c.id
        WHERE c.id = $1 AND c.status = 'issued'
          AND (c.expiration_date IS NULL OR c.expiration_date >= CURRENT_DATE)
          AND qt.is_active = TRUE AND qt.token_hash = $2`,
      [request.params.id, hashToken(parsed.data.token)],
    );
    if (card.rowCount === 0) return response.status(404).json({ error: "Card or active QR token was not found." });
    await pool.query(
      "INSERT INTO card_print_history (card_id, printed_by) VALUES ($1, $2)",
      [request.params.id, request.user.sub],
    );
    response.json({ message: "Print request recorded." });
  },
);

cardsRouter.post(
  "/:id/pdf",
  requireAuth,
  requireRole("Super Administrator", "Registrar", "ID Card Officer"),
  async (request, response) => {
    const parsed = z.object({ token: z.string().min(32).max(64) }).safeParse(request.body);
    if (!parsed.success) return response.status(400).json({ error: "The active QR token is required to print this card." });

    const result = await pool.query(
      `${cardDetailsSql}
       JOIN qr_tokens qt ON qt.card_id = c.id
       LEFT JOIN uploaded_files photo ON photo.id = p.photo_file_id
       WHERE c.id = $1 AND c.status = 'issued'
         AND (c.expiration_date IS NULL OR c.expiration_date >= CURRENT_DATE)
         AND qt.is_active = TRUE AND qt.token_hash = $2`,
      [request.params.id, hashToken(parsed.data.token)],
    );
    if (result.rowCount === 0) {
      return response.status(404).json({ error: "Card or active QR token was not found." });
    }
    const card = result.rows[0];
    const photo = await pool.query(
      `SELECT f.storage_path
         FROM people p
         JOIN uploaded_files f ON f.id = p.photo_file_id
        WHERE p.id = $1`,
      [card.personId],
    );
    if (photo.rows[0]?.storage_path) {
      const { data, error } = await supabase.storage
        .from(photoBucket)
        .download(photo.rows[0].storage_path);

      if (error || !data) {
        throw new Error("Unable to retrieve cardholder photograph from Supabase.");
      }

      card.photoBuffer = Buffer.from(await data.arrayBuffer());
    }
    const verificationUrl = `${process.env.PUBLIC_VERIFY_URL || "http://localhost:5173/verify"}/${parsed.data.token}`;
    const qrBuffer = await QRCode.toBuffer(verificationUrl, { width: 500, margin: 1, errorCorrectionLevel: "H" });
    const settings = await pool.query(
      "SELECT value FROM system_settings WHERE key = 'branding'",
    );
    const pdf = await createCardPdf(card, qrBuffer, settings.rows[0]?.value);
    await pool.query(
      "INSERT INTO card_print_history (card_id, printed_by) VALUES ($1, $2)",
      [card.id, request.user.sub],
    );
    response.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${card.cardNumber}.pdf"`,
      "Content-Length": String(pdf.length),
      "Cache-Control": "no-store",
    });
    response.send(pdf);
  },
);

verificationRouter.get("/:token", async (request, response) => {
  const token = request.params.token;
  if (!/^[A-Za-z0-9_-]{32,64}$/.test(token)) {
    await pool.query(
      "INSERT INTO verification_logs (result, ip_address, user_agent) VALUES ('invalid', $1, $2)",
      [request.ip, request.get("User-Agent") || null],
    );
    return response.status(404).json({ valid: false, error: "Invalid verification token." });
  }

  const result = await pool.query(
    `SELECT c.id, c.card_number, c.status, c.expiration_date,
            p.first_name, p.middle_name, p.last_name,
            c.student_id, c.staff_id, custom_category.name AS "categoryName",
            coalesce((SELECT value->>'student' FROM system_settings WHERE key = 'id_type_labels'), 'Student') AS "studentType",
            coalesce((SELECT value->>'staff' FROM system_settings WHERE key = 'id_type_labels'), 'Staff') AS "staffType",
            s.student_id AS "studentIdentificationNumber",
            sf.staff_id AS "staffIdentificationNumber",
            custom_record.identifier_number AS "customIdentificationNumber",
            coalesce(d.name, sf.office_name, sf.job_title,
                     custom_record.department, custom_record.office_name) AS department
       FROM qr_tokens qt
       JOIN id_cards c ON c.id = qt.card_id
       JOIN people p ON p.id = c.person_id
       LEFT JOIN students s ON s.id = c.student_id
       LEFT JOIN departments d ON d.id = s.department_id
       LEFT JOIN staff sf ON sf.id = c.staff_id
       LEFT JOIN custom_id_records custom_record ON custom_record.id = c.custom_record_id
       LEFT JOIN id_card_categories custom_category ON custom_category.id = custom_record.category_id
      WHERE qt.token_hash = $1 AND qt.is_active = TRUE`,
    [hashToken(token)],
  );
  if (result.rowCount === 0) {
    await pool.query(
      "INSERT INTO verification_logs (result, ip_address, user_agent) VALUES ('invalid', $1, $2)",
      [request.ip, request.get("User-Agent") || null],
    );
    return response.status(404).json({ valid: false, error: "Invalid verification token." });
  }

  const card = result.rows[0];
  const expirationDate = card.expiration_date
    ? new Date(`${String(card.expiration_date).slice(0, 10)}T00:00:00`)
    : null;
  const expired = expirationDate && expirationDate < new Date(new Date().toDateString());
  const valid = card.status === "issued" && !expired;
  const resultType = card.status === "revoked" ? "revoked" : expired ? "expired" : valid ? "valid" : "invalid";
  const verificationStatus = {
    valid: "Active",
    expired: "Expired",
    revoked: "Revoked",
    invalid: "Not valid",
  }[resultType];
  await pool.query(
    "INSERT INTO verification_logs (card_id, result, ip_address, user_agent) VALUES ($1, $2, $3, $4)",
    [card.id, resultType, request.ip, request.get("User-Agent") || null],
  );
  const identificationNumber = card.studentIdentificationNumber
    || card.staffIdentificationNumber
    || card.customIdentificationNumber
    || card.card_number;
  const maskedId = identificationNumber.length > 4
    ? `${identificationNumber.slice(0, 3)}â€¢â€¢â€¢â€¢${identificationNumber.slice(-2)}`
    : `${identificationNumber.slice(0, 1)}â€¢â€¢â€¢â€¢`;
  response.json({
    valid,
    status: verificationStatus,
    name: [card.first_name, card.middle_name, card.last_name].filter(Boolean).join(" "),
    identificationNumber: maskedId,
    department: card.department || "University",
    cardType: card.student_id ? card.studentType : card.staff_id ? card.staffType : card.categoryName,
    expires: card.expiration_date,
  });
});
