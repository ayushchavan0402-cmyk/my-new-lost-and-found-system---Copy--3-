const fs = require("fs");
const path = require("path");
const { UPLOAD_DIR } = require("./upload");
const FoundItem = require("../models/FoundItem");
const LostItem = require("../models/LostItem");
const Claim = require("../models/Claim");
const DiscrepancyCase = require("../models/DiscrepancyCase");

/**
 * Authorize access to /uploads/:filename before serving the file.
 * - Admins can access all uploaded files.
 * - Sensitive FoundItem photos, LostItem photos, Claim proofs, and Discrepancy evidence
 *   are restricted to authorized owners/admins.
 */
async function serveProtectedUpload(req, res, next) {
  try {
    const filename = path.basename(req.params.filename || "");
    if (!filename || filename === ".gitkeep") {
      return res.status(404).json({ success: false, message: "File not found." });
    }

    const fullPath = path.join(UPLOAD_DIR, filename);
    if (!fullPath.startsWith(UPLOAD_DIR) || !fs.existsSync(fullPath)) {
      return res.status(404).json({ success: false, message: "File not found." });
    }

    const isAdmin = Boolean(
      req.user && String(req.user.role || "").toLowerCase() === "admin"
    );
    if (isAdmin) {
      return res.sendFile(fullPath);
    }

    const relUrl = `/uploads/${filename}`;
    const userId = req.user ? String(req.user._id) : null;

    const [foundItem, lostItem, claimDoc, discrepancyDoc] = await Promise.all([
      FoundItem.findOne({ image: relUrl }).select("reporter category status").lean(),
      LostItem.findOne({ image: relUrl }).select("reporter").lean(),
      Claim.findOne({ proofFile: relUrl }).select("student").lean(),
      DiscrepancyCase.findOne({ "evidenceFiles.path": relUrl }).select("_id").lean(),
    ]);

    if (discrepancyDoc) {
      return res.status(403).json({ success: false, message: "Access forbidden." });
    }

    if (claimDoc) {
      if (userId && String(claimDoc.student) === userId) {
        return res.sendFile(fullPath);
      }
      return res.status(403).json({ success: false, message: "Access forbidden." });
    }

    if (lostItem) {
      if (userId && String(lostItem.reporter) === userId) {
        return res.sendFile(fullPath);
      }
      return res.status(403).json({ success: false, message: "Access forbidden." });
    }

    if (foundItem) {
      if (foundItem.status === "archived") {
        return res.status(403).json({ success: false, message: "Access forbidden." });
      }
      const isSensitive = FoundItem.SENSITIVE_CATEGORIES.includes(foundItem.category);
      if (isSensitive) {
        if (userId && String(foundItem.reporter) === userId) {
          return res.sendFile(fullPath);
        }
        return res.status(403).json({
          success: false,
          message: "Sensitive item photo is restricted to Admin and reporter.",
        });
      }
      return res.sendFile(fullPath);
    }

    return res.status(403).json({ success: false, message: "Access forbidden." });
  } catch (err) {
    next(err);
  }
}

module.exports = { serveProtectedUpload };
