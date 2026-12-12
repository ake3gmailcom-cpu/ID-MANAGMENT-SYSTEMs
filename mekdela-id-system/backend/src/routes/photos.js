import express from "express";
import multer from "multer";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { pool } from "../config/database.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

export const photosRouter = express.Router();

const uploadDirectory = path.resolve(process.env.UPLOAD_DIR || "./uploads");
fs.mkdirSync(uploadDirectory, { recursive: true });

const upload = multer({
  dest: uploadDirectory,
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (_request, file, callback) => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)) {
      return callback(new Error("Only JPG, PNG, and WebP photographs are accepted."));
    }
    return callback(null, true);
  },
});

photosRouter.post(
  "/:id/photo",
  requireAuth,
  requireRole("Super Administrator", "Registrar"),
  upload.single("photo"),
  async (request, response) => {
    if (!request.file) return response.status(400).json({ error: "Select a photograph to upload." });

    const temporaryPath = request.file.path;
    try {
      const fileBuffer = fs.readFileSync(temporaryPath);
      const detectedType = fileBuffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
        ? "image/jpeg"
        : fileBuffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
          ? "image/png"
          : fileBuffer.subarray(0, 4).toString() === "RIFF" &&
              fileBuffer.subarray(8, 12).toString() === "WEBP"
            ? "image/webp"
            : null;

      if (!detectedType || detectedType !== request.file.mimetype) {
        fs.rmSync(temporaryPath, { force: true });
        return response.status(400).json({ error: "The uploaded file content is not a valid image." });
      }
      const metadata = await sharp(fileBuffer, { limitInputPixels: 20_000_000 }).metadata();
      const expectedFormat = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp" }[detectedType];
      if (metadata.format !== expectedFormat) {
        fs.rmSync(temporaryPath, { force: true });
        return response.status(400).json({ error: "The photograph could not be decoded as a supported image." });
      }

      const person = await pool.query("SELECT id FROM people WHERE id = $1", [request.params.id]);
      if (person.rowCount === 0) {
        fs.rmSync(temporaryPath, { force: true });
        return response.status(404).json({ error: "Person not found." });
      }

      const extension = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" }[detectedType];
      const storedName = `${crypto.randomUUID()}${extension}`;
      const storedPath = path.join(uploadDirectory, storedName);
      fs.renameSync(temporaryPath, storedPath);

      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const file = await client.query(
          `INSERT INTO uploaded_files
             (owner_person_id, original_name, stored_name, mime_type, size_bytes, storage_path, sha256, uploaded_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id`,
          [
            request.params.id,
            path.basename(request.file.originalname),
            storedName,
            detectedType,
            request.file.size,
            storedPath,
            crypto.createHash("sha256").update(fileBuffer).digest("hex"),
            request.user.sub,
          ],
        );
        await client.query(
          "UPDATE people SET photo_file_id = $1, updated_at = NOW() WHERE id = $2",
          [file.rows[0].id, request.params.id],
        );
        await client.query("COMMIT");
        response.status(201).json({ id: file.rows[0].id });
      } catch (error) {
        await client.query("ROLLBACK");
        fs.rmSync(storedPath, { force: true });
        throw error;
      } finally {
        client.release();
      }
    } catch (error) {
      if (fs.existsSync(temporaryPath)) fs.rmSync(temporaryPath, { force: true });
      throw error;
    }
  },
);

photosRouter.get(
  "/:id/photo",
  requireAuth,
  requireRole("Super Administrator", "Registrar", "ID Card Officer", "Viewer"),
  async (request, response) => {
    const result = await pool.query(
      `SELECT f.storage_path, f.mime_type
         FROM people p
         JOIN uploaded_files f ON f.id = p.photo_file_id
        WHERE p.id = $1`,
      [request.params.id],
    );
    if (result.rowCount === 0) return response.status(404).json({ error: "Photograph not found." });

    response.set({
      "Content-Type": result.rows[0].mime_type,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    response.sendFile(path.resolve(result.rows[0].storage_path), (error) => {
      if (error && !response.headersSent) response.status(404).json({ error: "Photograph file is unavailable." });
    });
  },
);
