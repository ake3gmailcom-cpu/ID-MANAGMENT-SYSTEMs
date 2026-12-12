
import express from "express";
import "express-async-errors";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import "dotenv/config";

import { pool } from "./config/database.js";
import { authRouter } from "./routes/auth.js";
import { studentsRouter } from "./routes/students.js";
import { staffRouter } from "./routes/staff.js";
import { cardsRouter, verificationRouter } from "./routes/cards.js";
import { reportsRouter } from "./routes/reports.js";
import { photosRouter } from "./routes/photos.js";
import { faceSearchRouter } from "./routes/faceSearch.js";
import { settingsRouter } from "./routes/settings.js";
import {
  customRecordsRouter,
  idCategoriesRouter,
} from "./routes/customRecords.js";

const app = express();

// Render reverse proxy configuration
app.set("trust proxy", 1);

const port = Number(process.env.PORT || 5000);

const requiredEnvironment = [
  "DATABASE_URL",
  "JWT_SECRET",
  "BOOTSTRAP_SECRET",
];

const missingEnvironment = requiredEnvironment.filter(
  (key) => !process.env[key]
);

if (missingEnvironment.length > 0) {
  console.error(
    `Missing required backend configuration: ${missingEnvironment.join(", ")}`
  );
  process.exit(1);
}

if (process.env.JWT_SECRET.length < 32) {
  console.error("JWT_SECRET must contain at least 32 characters.");
  process.exit(1);
}

// Security middleware
app.use(helmet());

app.use(
  cors({
    origin: process.env.FRONTEND_ORIGIN || "http://localhost:5173",
    credentials: true,
  })
);

app.use(express.json({ limit: "2mb" }));

// API rate limiting
app.use(
  "/api",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: "draft-7",
  })
);

// Database health check
app.get("/api/health", async (_request, response) => {
  try {
    await pool.query("SELECT 1");

    response.json({
      status: "ok",
      database: "connected",
    });
  } catch (error) {
    console.error("Database health check failed:", error.message);

    response.status(503).json({
      status: "unavailable",
      database: "unavailable",
    });
  }
});

// Root endpoint
app.get("/", (_request, response) => {
  response.redirect(
    process.env.FRONTEND_ORIGIN || "http://localhost:5173"
  );
});

// API routes
app.use("/api/auth", authRouter);
app.use("/api/students", studentsRouter);
app.use("/api/staff", staffRouter);
app.use("/api/cards", cardsRouter);
app.use("/api/reports", reportsRouter);
app.use("/api/settings", settingsRouter);
app.use("/api/id-categories", idCategoriesRouter);
app.use("/api/custom-records", customRecordsRouter);
app.use("/api/people", photosRouter);
app.use("/api/face-search", faceSearchRouter);
app.use("/api/verify", verificationRouter);

// Error handling
app.use((error, _request, response, _next) => {
  if (error?.code === "LIMIT_FILE_SIZE") {
    return response.status(413).json({
      error: "Photographs must be 2 MB or smaller.",
    });
  }

  if (error?.message?.startsWith("Only JPG")) {
    return response.status(400).json({
      error: error.message,
    });
  }

  console.error(error);

  return response.status(500).json({
    error: "The request could not be completed.",
  });
});

// Start server on Render's public interface
app.listen(port, "0.0.0.0", () => {
  console.log(`Mekdela ID backend listening on port ${port}`);
});
