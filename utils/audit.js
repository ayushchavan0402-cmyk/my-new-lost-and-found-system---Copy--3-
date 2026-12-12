const AuditLog = require("../models/AuditLog");

/**
 * Append an immutable entry to the audit log.
 */
async function recordAudit({
  admin = null,
  actorLabel = "",
  action,
  targetType,
  targetId = "",
  details = "",
  oldValues = null,
  newValues = null,
}) {
  const label =
    actorLabel ||
    (admin ? `${admin.name || "Admin"} (${admin.prn || admin._id})` : "system");

  return AuditLog.create({
    admin: admin?._id || null,
    actorLabel: label,
    action,
    targetType,
    targetId: targetId ? String(targetId) : "",
    details: String(details || "").slice(0, 1000),
    oldValues,
    newValues,
  });
}

module.exports = { recordAudit };
