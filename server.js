require("dotenv").config();
const path = require("path");

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");

const { connectDB } = require("./config/db");
const { optionalAuth } = require("./middleware/auth");
const { serveProtectedUpload } = require("./middleware/uploadGuard");
const { notFound, errorHandler } = require("./middleware/errorHandler");
const authRoutes = require("./routes/authRoutes");
const itemRoutes = require("./routes/itemRoutes");
const claimRoutes = require("./routes/claimRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const adminRoutes = require("./routes/adminRoutes");
const { startScheduler } = require("./jobs/scheduler");

// Fail fast if critical security secrets are missing
if (!process.env.JWT_SECRET || !process.env.JWT_SECRET.trim()) {
  console.error("❌ FATAL: JWT_SECRET environment variable is required.");
  process.exit(1);
}

const PORT = Number(process.env.PORT) || 5000;

function createApp() {
  const app = express();

  // Restrict CORS to configured origins (plus same-origin requests with no Origin header)
  const allowedOrigins = (process.env.CORS_ORIGIN || `http://localhost:${PORT},http://127.0.0.1:${PORT}`)
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        const err = new Error("Not allowed by CORS policy");
        err.statusCode = 403;
        return callback(err);
      },
      credentials: true,
    })
  );

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          scriptSrcAttr: ["'none'"],
          styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
          fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
          imgSrc: ["'self'", "data:", "blob:"],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: ["'self'"],
          upgradeInsecureRequests: process.env.NODE_ENV === "production" ? [] : null,
        },
      },
    })
  );
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true }));

  // Serve protected uploads and static frontend assets
  app.get("/uploads/:filename", optionalAuth, serveProtectedUpload);
  app.use(express.static(path.join(__dirname, "public")));

  // Legacy redirect for redundant report.html -> my-reports.html
  app.get("/report.html", (_req, res) => {
    res.redirect(301, "/my-reports.html");
  });

  // Health check
  app.get("/api/health", (_req, res) => {
    res.json({
      success: true,
      message: "College Lost & Found API is running",
      data: { uptime: process.uptime() },
    });
  });

  // API Routes
  app.use("/api/auth", authRoutes);
  app.use("/api/items", itemRoutes);
  app.use("/api/claims", claimRoutes);
  app.use("/api/notifications", notificationRoutes);
  app.use("/api/admin", adminRoutes);

  // Error handling
  app.use(notFound);
  app.use(errorHandler);

  return app;
}

async function startServer() {
  await connectDB();
  if (process.env.USE_MEMORY_DB === "true") {
    const User = require("./models/User");
    if ((await User.countDocuments()) === 0) {
      const { seedDatabase } = require("./scripts/seed");
      await seedDatabase({ closeConnection: false });
    }
  }
  const app = createApp();
  startScheduler();
  const server = app.listen(PORT, () => {
    console.log(`🚀 CampusFind server running at http://localhost:${PORT}`);
  });
  return server;
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error("❌ Failed to start server:", err.message);
    process.exit(1);
  });
}

module.exports = { createApp, startServer };