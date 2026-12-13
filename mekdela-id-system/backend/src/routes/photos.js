
import express from "express";
import multer from "multer";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import { pool } from "../config/database.js";
import { supabase, photoBucket } from "../config/supabase.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

export const photosRouter = express.Router();

// Temporary files only. Permanent photographs are stored in Supabase.
const uploadDirectory = path.join(os.tmpdir(), "mekdela-photo-uploads");
fs.mkdirSync(uploadDirectory, { recursive: true });

const upload = multer({
  dest: uploadDirectory,
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_request, file, callback) => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)) {
      return callback(new Error("Only JPG, PNG, and WebP photographs are accepted."));
    }
    callback(null, true);
  },
});

photosRouter.post(
  "/:id/photo",
  requireAuth,
  requireRole("Super Administrator", "Registrar"),
  upload.single("photo"),
  async (request, response) => {
    if (!request.file) {
      return response.status(400).json({ error: "Select a photograph to upload." });
    }

    const temporaryPath = request.file.path;
    let storagePath = null;
    let uploadedToStorage = false;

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
        return response.status(400).json({
          error: "The uploaded file content is not a valid image.",
        });
      }

      const metadata = await sharp(fileBuffer, {
        limitInputPixels: 20_000_000,
      }).metadata();

      const expectedFormat = {
        "image/jpeg": "jpeg",
        "image/png": "png",
        "image/webp": "webp",
      }[detectedType];

      if (metadata.format !== expectedFormat) {
        return response.status(400).json({
          error: "The photograph could not be decoded as a supported image.",
        });
      }

      const person = await pool.query(
        "SELECT id FROM people WHERE id = $1",
        [request.params.id],
      );

      if (person.rowCount === 0) {
        return response.status(404).json({ error: "Person not found." });
      }

      const extension = {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/webp": ".webp",
      }[detectedType];

      const storedName = `${crypto.randomUUID()}${extension}`;
      storagePath = `people/${crypto.randomUUID()}/${storedName}`;

      // Upload photograph to the private Supabase bucket.
      const { error: storageError } = await supabase.storage
        .from(photoBucket)
        .upload(storagePath, fileBuffer, {
          contentType: detectedType,
          upsert: false,
        });

      if (storageError) throw storageError;
      uploadedToStorage = true;

      const client = await pool.connect();

      try {
        await client.query("BEGIN");

        const file = await client.query(
          `INSERT INTO uploaded_files
             (owner_person_id, original_name, stored_name, mime_type,
              size_bytes, storage_path, sha256, uploaded_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id`,
          [
            request.params.id,
            path.basename(request.file.originalname),
            storedName,
            detectedType,
            request.file.size,
            storagePath,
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
        throw error;
      } finally {
        client.release();
      }
    } catch (error) {
      // Remove the uploaded object if the database operation failed.
      if (uploadedToStorage && storagePath) {
        const { error: cleanupError } = await supabase.storage
          .from(photoBucket)
          .remove([storagePath]);

        if (cleanupError) {
          console.error("Supabase photo cleanup failed:", cleanupError.message);
        }
      }

      throw error;
    } finally {
      if (fs.existsSync(temporaryPath)) {
        fs.rmSync(temporaryPath, { force: true });
      }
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

    if (result.rowCount === 0) {
      return response.status(404).json({ error: "Photograph not found." });
    }

    const { storage_path: storagePath, mime_type: mimeType } = result.rows[0];

    const { data, error } = await supabase.storage
      .from(photoBucket)
      .download(storagePath);

    if (error || !data) {
      console.error("Supabase photo download failed:", error?.message);
      return response.status(404).json({
        error: "Photograph file is unavailable.",
      });
    }

    const photoBuffer = Buffer.from(await data.arrayBuffer());

    response.set({
      "Content-Type": mimeType,
      "Content-Length": photoBuffer.length,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });

    response.send(photoBuffer);
  },
);
