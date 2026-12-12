import express from "express";
import { z } from "zod";
import { pool } from "../config/database.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

export const idCategoriesRouter = express.Router();
export const customRecordsRouter = express.Router();
const defaultBuiltInLabels = { student: "Student", staff: "Staff" };
const builtInTypeSchema = z.enum(["student", "staff"]);
export const builtInTypeLabelSchema = z.object({
  name: z.string().trim().min(2).max(40),
});

async function getBuiltInTypeLabels() {
  const result = await pool.query("SELECT value FROM system_settings WHERE key = 'id_type_labels'");
  const saved = result.rows[0]?.value;
  return {
    student: typeof saved?.student === "string" ? saved.student : defaultBuiltInLabels.student,
    staff: typeof saved?.staff === "string" ? saved.staff : defaultBuiltInLabels.staff,
  };
}

const fieldSchema = z.object({
  label: z.string().trim().min(1).max(80),
  type: z.enum(["text", "date", "email", "phone", "number", "select"]),
  required: z.boolean().default(false),
  options: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
}).superRefine((field, context) => {
  if (field.type === "select" && field.options.length === 0) {
    context.addIssue({ code: "custom", message: "Select fields need at least one option." });
  }
  if (field.type !== "select" && field.options.length > 0) {
    context.addIssue({ code: "custom", message: "Only select fields can have options." });
  }
});

export const idCategorySchema = z.object({
  name: z.string().trim().min(2).max(100),
  identifierLabel: z.string().trim().min(2).max(80).default("ID number"),
  fields: z.array(fieldSchema).max(15).default([]),
}).superRefine((category, context) => {
  const labels = category.fields.map((field) => field.label.toLocaleLowerCase());
  if (new Set(labels).size !== labels.length) {
    context.addIssue({
      code: "custom",
      path: ["fields"],
      message: "Form field labels must be unique.",
    });
  }
});

export const idCategoryRenameSchema = z.object({
  name: z.string().trim().min(2).max(100),
});

export const customRecordSchema = z.object({
  categoryId: z.string().uuid(),
  identifierNumber: z.string().trim().min(1).max(100),
  firstName: z.string().trim().min(1).max(100),
  middleName: z.string().trim().max(100).optional(),
  lastName: z.string().trim().min(1).max(100),
  gender: z.enum(["male", "female", "other"]).optional(),
  dateOfBirth: z.string().date().optional(),
  email: z.string().email().optional().or(z.literal("")),
  phone: z.string().trim().max(30).optional(),
  department: z.string().trim().max(255).optional(),
  officeName: z.string().trim().max(255).optional(),
  values: z.record(z.string(), z.string().max(500)).default({}),
}).strict();

export function validateFormValues(fields, values) {
  const allowedKeys = new Set(fields.map((field) => field.key));
  if (Object.keys(values).some((key) => !allowedKeys.has(key))) {
    return "The form contains an unrecognized category field.";
  }

  for (const field of fields) {
    const value = typeof values[field.key] === "string" ? values[field.key].trim() : "";
    if (field.required && !value) return `${field.label} is required.`;
    if (!value) continue;
    if (field.type === "email" && !z.string().email().safeParse(value).success) {
      return `Enter a valid ${field.label.toLowerCase()}.`;
    }
    if (field.type === "date" && !z.string().date().safeParse(value).success) {
      return `Enter a valid date for ${field.label.toLowerCase()}.`;
    }
    if (field.type === "number" && !Number.isFinite(Number(value))) {
      return `Enter a valid number for ${field.label.toLowerCase()}.`;
    }
    if (field.type === "select" && !field.options.includes(value)) {
      return `Choose a valid option for ${field.label.toLowerCase()}.`;
    }
  }
  return "";
}

idCategoriesRouter.use(requireAuth);
idCategoriesRouter.get(
  "/",
  requireRole("Super Administrator", "Registrar", "ID Card Officer", "Viewer"),
  async (_request, response) => {
    const [categories, labels] = await Promise.all([
      pool.query(
        `SELECT id, name, identifier_label AS "identifierLabel", fields, is_active AS "isActive"
           FROM id_card_categories
          ORDER BY name`,
      ),
      getBuiltInTypeLabels(),
    ]);
    response.json({
      builtInTypes: [
        { key: "student", name: labels.student, managementPath: "/students" },
        { key: "staff", name: labels.staff, managementPath: "/staff" },
      ],
      categories: categories.rows,
    });
  },
);

idCategoriesRouter.post(
  "/",
  requireRole("Super Administrator"),
  async (request, response) => {
    const parsed = idCategorySchema.safeParse(request.body);
    if (!parsed.success) {
      return response.status(400).json({
        error: "Enter a valid category name and registration form.",
        details: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const category = parsed.data;
    const labels = await getBuiltInTypeLabels();
    const reservedName = [
      ...Object.keys(defaultBuiltInLabels),
      ...Object.values(labels),
    ].some((name) => name.toLowerCase() === category.name.toLowerCase());
    if (reservedName) {
      return response.status(409).json({ error: "Student and Staff are already built-in ID categories." });
    }

    const fields = category.fields.map((field, index) => ({
      ...field,
      key: `field_${index + 1}`,
    }));
    try {
      const result = await pool.query(
        `INSERT INTO id_card_categories (name, identifier_label, fields, created_by)
         VALUES ($1, $2, $3, $4)
         RETURNING id, name, identifier_label AS "identifierLabel", fields, is_active AS "isActive"`,
        [category.name, category.identifierLabel, JSON.stringify(fields), request.user.sub],
      );
      response.status(201).json({ category: result.rows[0] });
    } catch (error) {
      if (error.code === "23505") {
        return response.status(409).json({ error: "An ID category with that name already exists." });
      }
      throw error;
    }
  },
);

idCategoriesRouter.patch(
  "/:id",
  requireRole("Super Administrator"),
  async (request, response) => {
    const categoryId = z.string().uuid().safeParse(request.params.id);
    if (!categoryId.success) return response.status(400).json({ error: "Invalid ID category." });
    const parsed = idCategoryRenameSchema.safeParse(request.body);
    if (!parsed.success) return response.status(400).json({ error: "Enter a valid category name." });
    const labels = await getBuiltInTypeLabels();
    if ([...Object.keys(defaultBuiltInLabels), ...Object.values(labels)]
      .some((name) => name.toLowerCase() === parsed.data.name.toLowerCase())) {
      return response.status(409).json({ error: "That name is already used by a built-in ID type." });
    }

    const duplicate = await pool.query(
      "SELECT 1 FROM id_card_categories WHERE lower(name) = lower($1) AND id <> $2",
      [parsed.data.name, categoryId.data],
    );
    if (duplicate.rowCount > 0) {
      return response.status(409).json({ error: "An ID category with that name already exists." });
    }

    try {
      const result = await pool.query(
        `UPDATE id_card_categories SET name = $2
          WHERE id = $1
          RETURNING id, name, identifier_label AS "identifierLabel", fields, is_active AS "isActive"`,
        [categoryId.data, parsed.data.name],
      );
      if (result.rowCount === 0) return response.status(404).json({ error: "ID category not found." });
      response.json({ category: result.rows[0] });
    } catch (error) {
      if (error.code === "23505") {
        return response.status(409).json({ error: "An ID category with that name already exists." });
      }
      throw error;
    }
  },
);

idCategoriesRouter.patch(
  "/built-in/:type",
  requireRole("Super Administrator"),
  async (request, response) => {
    const type = builtInTypeSchema.safeParse(request.params.type);
    if (!type.success) return response.status(404).json({ error: "Built-in ID type not found." });
    const parsed = builtInTypeLabelSchema.safeParse(request.body);
    if (!parsed.success) return response.status(400).json({ error: "Enter a type name between 2 and 40 characters." });

    const [labels, duplicateCategory] = await Promise.all([
      getBuiltInTypeLabels(),
      pool.query(
        "SELECT 1 FROM id_card_categories WHERE lower(name) = lower($1)",
        [parsed.data.name],
      ),
    ]);
    const otherType = type.data === "student" ? "staff" : "student";
    if (
      labels[otherType].toLowerCase() === parsed.data.name.toLowerCase()
      || duplicateCategory.rowCount > 0
    ) {
      return response.status(409).json({ error: "An ID type with that name already exists." });
    }

    labels[type.data] = parsed.data.name;
    await pool.query(
      `INSERT INTO system_settings (key, value, updated_by)
       VALUES ('id_type_labels', $1::jsonb, $2)
       ON CONFLICT (key) DO UPDATE
         SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [JSON.stringify(labels), request.user.sub],
    );
    response.json({
      builtInType: {
        key: type.data,
        name: labels[type.data],
        managementPath: type.data === "student" ? "/students" : "/staff",
      },
    });
  },
);

idCategoriesRouter.patch(
  "/:id/active",
  requireRole("Super Administrator"),
  async (request, response) => {
    const categoryId = z.string().uuid().safeParse(request.params.id);
    if (!categoryId.success) return response.status(400).json({ error: "Invalid ID category." });
    const parsed = z.object({ isActive: z.boolean() }).safeParse(request.body);
    if (!parsed.success) return response.status(400).json({ error: "Choose whether the category is active." });
    const result = await pool.query(
      `UPDATE id_card_categories SET is_active = $2
        WHERE id = $1
        RETURNING id, name, identifier_label AS "identifierLabel", fields, is_active AS "isActive"`,
        [categoryId.data, parsed.data.isActive],
    );
    if (result.rowCount === 0) return response.status(404).json({ error: "ID category not found." });
    response.json({ category: result.rows[0] });
  },
);

customRecordsRouter.use(requireAuth);
customRecordsRouter.get(
  "/",
  requireRole("Super Administrator", "Registrar", "ID Card Officer", "Viewer"),
  async (_request, response) => {
    const result = await pool.query(
      `SELECT r.id, r.person_id AS "personId", r.category_id AS "categoryId",
              c.name AS "categoryName", r.identifier_number AS "identificationNumber",
              concat_ws(' ', p.first_name, p.middle_name, p.last_name) AS name,
              r.department, r.office_name AS "officeName", r.is_active AS "isActive"
         FROM custom_id_records r
         JOIN id_card_categories c ON c.id = r.category_id
         JOIN people p ON p.id = r.person_id
        ORDER BY r.created_at DESC
        LIMIT 100`,
    );
    response.json({ records: result.rows });
  },
);

customRecordsRouter.get(
  "/:id",
  requireRole("Super Administrator", "Registrar"),
  async (request, response) => {
    const recordId = z.string().uuid().safeParse(request.params.id);
    if (!recordId.success) return response.status(400).json({ error: "Invalid custom ID record." });
    const result = await pool.query(
      `SELECT r.id, r.category_id AS "categoryId", c.name AS "categoryName",
              c.fields, r.identifier_number AS "identificationNumber",
              p.first_name AS "firstName", p.middle_name AS "middleName",
              p.last_name AS "lastName", p.email, p.phone,
              r.department, r.office_name AS "officeName", r.form_values AS "formValues"
         FROM custom_id_records r
         JOIN id_card_categories c ON c.id = r.category_id
         JOIN people p ON p.id = r.person_id
        WHERE r.id = $1`,
      [recordId.data],
    );
    if (result.rowCount === 0) return response.status(404).json({ error: "Custom ID record not found." });
    response.json({ record: result.rows[0] });
  },
);

customRecordsRouter.post(
  "/",
  requireRole("Super Administrator", "Registrar"),
  async (request, response) => {
    const parsed = customRecordSchema.safeParse(request.body);
    if (!parsed.success) {
      return response.status(400).json({
        error: "Invalid custom ID registration information.",
        details: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const input = parsed.data;
    const categoryResult = await pool.query(
      "SELECT fields FROM id_card_categories WHERE id = $1 AND is_active = TRUE",
      [input.categoryId],
    );
    if (categoryResult.rowCount === 0) {
      return response.status(400).json({ error: "Select an active ID category." });
    }
    const fields = categoryResult.rows[0].fields;
    const valuesError = validateFormValues(fields, input.values);
    if (valuesError) return response.status(400).json({ error: valuesError });

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const person = await client.query(
        `INSERT INTO people
           (first_name, middle_name, last_name, gender, date_of_birth, email, phone)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id`,
        [
          input.firstName,
          input.middleName || null,
          input.lastName,
          input.gender || null,
          input.dateOfBirth || null,
          input.email || null,
          input.phone || null,
        ],
      );
      const record = await client.query(
        `INSERT INTO custom_id_records
           (category_id, person_id, identifier_number, department, office_name, form_values)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id`,
        [
          input.categoryId,
          person.rows[0].id,
          input.identifierNumber,
          input.department || null,
          input.officeName || null,
          JSON.stringify(input.values),
        ],
      );
      await client.query("COMMIT");
      response.status(201).json({
        id: record.rows[0].id,
        personId: person.rows[0].id,
      });
    } catch (error) {
      await client.query("ROLLBACK");
      if (error.code === "23505") {
        return response.status(409).json({ error: "That ID number is already registered for this category." });
      }
      throw error;
    } finally {
      client.release();
    }
  },
);
