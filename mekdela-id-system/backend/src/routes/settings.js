import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import sharp from "sharp";
import { z } from "zod";
import { pool } from "../config/database.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

export const settingsRouter = express.Router();

const defaultBranding = {
  universityName: "Mekdela Amba University",
  shortName: "MAU",
  logoDataUrl: null,
  websiteColor: "#1769aa",
  cardHeaderStartColor: "#1f73ba",
  cardHeaderEndColor: "#3993ce",
  cardTextColor: "#2d63a0",
  cardBackgroundColor: "#edf5fb",
  cardDesign: "classic",
};

export const brandingSchema = z.object({
  universityName: z.string().trim().min(2).max(160),
  shortName: z.string().trim().min(1).max(30),
  logoDataUrl: z.string().max(1_400_000).nullable().optional(),
  websiteColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  cardHeaderStartColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  cardHeaderEndColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  cardTextColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  cardBackgroundColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  cardDesign: z.enum(["classic", "modern", "minimal"]).optional(),
});

export const accountSchema = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  email: z.string().trim().email().max(255).transform((email) => email.toLowerCase()),
  currentPassword: z.string().min(1),
  newPassword: z.string().min(12).max(128)
    .refine((password) => Buffer.byteLength(password, "utf8") <= 72)
    .optional(),
});

const isHexColor = (value) => typeof value === "string" && /^#[0-9A-Fa-f]{6}$/.test(value);
const cardDesigns = new Set(["classic", "modern", "minimal"]);

settingsRouter.get("/branding", async (_request, response) => {
  const result = await pool.query(
    "SELECT value FROM system_settings WHERE key = 'branding'",
  );
  const saved = result.rows[0]?.value || {};
  response.json({
    universityName: typeof saved.universityName === "string" ? saved.universityName : defaultBranding.universityName,
    shortName: typeof saved.shortName === "string" ? saved.shortName : defaultBranding.shortName,
    logoDataUrl: typeof saved.logoDataUrl === "string" ? saved.logoDataUrl : defaultBranding.logoDataUrl,
    websiteColor: isHexColor(saved.websiteColor) ? saved.websiteColor : defaultBranding.websiteColor,
    cardHeaderStartColor: isHexColor(saved.cardHeaderStartColor) ? saved.cardHeaderStartColor : defaultBranding.cardHeaderStartColor,
    cardHeaderEndColor: isHexColor(saved.cardHeaderEndColor) ? saved.cardHeaderEndColor : defaultBranding.cardHeaderEndColor,
    cardTextColor: isHexColor(saved.cardTextColor) ? saved.cardTextColor : defaultBranding.cardTextColor,
    cardBackgroundColor: isHexColor(saved.cardBackgroundColor) ? saved.cardBackgroundColor : defaultBranding.cardBackgroundColor,
    cardDesign: cardDesigns.has(saved.cardDesign) ? saved.cardDesign : defaultBranding.cardDesign,
  });
});

settingsRouter.put(
  "/branding",
  requireAuth,
  requireRole("Super Administrator"),
  async (request, response) => {
    const parsed = brandingSchema.safeParse(request.body);
    if (!parsed.success) {
      return response.status(400).json({ error: "Enter a valid university name and abbreviation." });
    }

    const current = await pool.query(
      "SELECT value FROM system_settings WHERE key = 'branding'",
    );
    let logoDataUrl = current.rows[0]?.value?.logoDataUrl ?? null;
    if (Object.hasOwn(parsed.data, "logoDataUrl")) {
      if (parsed.data.logoDataUrl === null) {
        logoDataUrl = null;
      } else {
        const match = parsed.data.logoDataUrl.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
        if (!match) {
          return response.status(400).json({ error: "Upload a PNG, JPG, or WebP logo image." });
        }
        const imageBuffer = Buffer.from(match[2], "base64");
        if (imageBuffer.length === 0 || imageBuffer.length > 1024 * 1024) {
          return response.status(400).json({ error: "The logo must be 1 MB or smaller." });
        }

        const expectedFormat = { png: "png", jpeg: "jpeg", webp: "webp" }[match[1]];
        let logoBuffer;
        try {
          const image = sharp(imageBuffer, { limitInputPixels: 20_000_000 });
          const metadata = await image.metadata();
          if (metadata.format !== expectedFormat) {
            return response.status(400).json({ error: "The logo file content does not match its image type." });
          }
          logoBuffer = await sharp(imageBuffer, { limitInputPixels: 20_000_000 })
            .rotate()
            .resize(512, 512, { fit: "inside", withoutEnlargement: true })
            .png()
            .toBuffer();
        } catch {
          return response.status(400).json({ error: "The uploaded logo could not be decoded." });
        }
        logoDataUrl = `data:image/png;base64,${logoBuffer.toString("base64")}`;
      }
    }

    const value = {
      universityName: parsed.data.universityName,
      shortName: parsed.data.shortName,
      logoDataUrl,
      websiteColor: parsed.data.websiteColor || (isHexColor(current.rows[0]?.value?.websiteColor) ? current.rows[0].value.websiteColor : defaultBranding.websiteColor),
      cardHeaderStartColor: parsed.data.cardHeaderStartColor || (isHexColor(current.rows[0]?.value?.cardHeaderStartColor) ? current.rows[0].value.cardHeaderStartColor : defaultBranding.cardHeaderStartColor),
      cardHeaderEndColor: parsed.data.cardHeaderEndColor || (isHexColor(current.rows[0]?.value?.cardHeaderEndColor) ? current.rows[0].value.cardHeaderEndColor : defaultBranding.cardHeaderEndColor),
      cardTextColor: parsed.data.cardTextColor || (isHexColor(current.rows[0]?.value?.cardTextColor) ? current.rows[0].value.cardTextColor : defaultBranding.cardTextColor),
      cardBackgroundColor: parsed.data.cardBackgroundColor || (isHexColor(current.rows[0]?.value?.cardBackgroundColor) ? current.rows[0].value.cardBackgroundColor : defaultBranding.cardBackgroundColor),
      cardDesign: parsed.data.cardDesign || (cardDesigns.has(current.rows[0]?.value?.cardDesign) ? current.rows[0].value.cardDesign : defaultBranding.cardDesign),
    };
    await pool.query(
      `INSERT INTO system_settings (key, value, updated_by, updated_at)
       VALUES ('branding', $1::jsonb, $2, NOW())
       ON CONFLICT (key) DO UPDATE
         SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [JSON.stringify(value), request.user.sub],
    );
    response.json(value);
  },
);

settingsRouter.put(
  "/account",
  requireAuth,
  requireRole("Super Administrator"),
  async (request, response) => {
    const parsed = accountSchema.safeParse(request.body);
    if (!parsed.success) {
      return response.status(400).json({ error: "Check the account details. New passwords must be at least 12 characters and no more than 72 UTF-8 bytes." });
    }

    const input = parsed.data;
    const existing = await pool.query(
      "SELECT password_hash FROM users WHERE id = $1 AND is_active = TRUE",
      [request.user.sub],
    );
    if (
      existing.rowCount === 0 ||
      !existing.rows[0].password_hash ||
      !(await bcrypt.compare(input.currentPassword, existing.rows[0].password_hash))
    ) {
      return response.status(401).json({ error: "Current password is incorrect." });
    }

    const passwordHash = input.newPassword
      ? await bcrypt.hash(input.newPassword, 12)
      : null;
    let updated;
    try {
      updated = await pool.query(
        `UPDATE users
            SET first_name = $1, last_name = $2, email = $3,
                password_hash = COALESCE($4, password_hash),
                token_version = token_version + 1, updated_at = NOW()
          WHERE id = $5
          RETURNING id, email, first_name, last_name, token_version`,
        [input.firstName, input.lastName, input.email, passwordHash, request.user.sub],
      );
    } catch (error) {
      if (error.code === "23505") {
        return response.status(409).json({ error: "That email address is already in use." });
      }
      throw error;
    }

    const user = updated.rows[0];
    const roles = await pool.query(
      "SELECT r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = $1",
      [user.id],
    );
    const name = `${user.first_name} ${user.last_name}`;
    const token = jwt.sign(
      { sub: user.id, email: user.email, name, ver: user.token_version },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || "8h" },
    );
    response.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        name,
        roles: roles.rows.map((row) => row.name),
      },
    });
  },
);
