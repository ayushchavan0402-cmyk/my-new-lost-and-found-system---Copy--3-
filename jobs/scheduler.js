const cron = require("node-cron");
const FoundItem = require("../models/FoundItem");
const User = require("../models/User");
const Notification = require("../models/Notification");
const { recordAudit } = require("../utils/audit");

let scheduledTask = null;

/**
 * Sweep for:
 * 1) 12h drop-off reminders for awaiting_dropoff items
 * 2) 24h overdue drop-off marking + finder/admin notifications
 * 3) 30-day unclaimed received/pending items -> auto-archived + admin notification + audit log
 */
async function runMaintenanceSweep(now = new Date()) {
  const reminderThreshold = new Date(now.getTime() + 12 * 60 * 60 * 1000);
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const admins = await User.find({ role: "admin", isBanned: false })
    .select("_id")
    .lean();

  // 1. Send drop-off reminder if deadline is within 12 hours and not yet reminded
  const needingReminder = await FoundItem.find({
    status: "reported_awaiting_dropoff",
    isOverdue: false,
    dropoffReminderSentAt: null,
    dropoffDeadline: { $gt: now, $lte: reminderThreshold },
  });

  for (const item of needingReminder) {
    item.dropoffReminderSentAt = now;
    await item.save();
    await Notification.create({
      user: item.reporter,
      type: "dropoff_reminder",
      title: "Drop-Off Reminder (24h Deadline)",
      message: `Please deposit "${item.itemName}" at the Admin/Security office before your 24-hour drop-off deadline.`,
      link: "/my-reports.html",
    });
  }

  // 2. Mark overdue if past 24-hour deadline and still awaiting drop-off
  const overdueItems = await FoundItem.find({
    status: "reported_awaiting_dropoff",
    isOverdue: false,
    dropoffDeadline: { $lte: now },
  });

  for (const item of overdueItems) {
    item.isOverdue = true;
    item.overdueNotifiedAt = now;
    await item.save();

    const notifications = [
      {
        user: item.reporter,
        type: "dropoff_overdue",
        title: "Overdue: Physical Drop-Off Required",
        message: `Your found report "${item.itemName}" is past the 24-hour drop-off deadline. Deposit it at the Admin/Security office immediately.`,
        link: "/my-reports.html",
      },
      ...admins.map((a) => ({
        user: a._id,
        type: "dropoff_overdue",
        title: "Overdue Found Item Drop-Off",
        message: `"${item.itemName}" has exceeded the 24-hour physical drop-off deadline.`,
        link: "/admin.html",
      })),
    ];
    await Notification.insertMany(notifications);
  }

  // 3. Auto-archive unclaimed items older than 30 days
  const Claim = require("../models/Claim");
  const archiveCandidates = await FoundItem.find({
    status: { $in: ["received_by_admin", "claim_pending"] },
    $or: [
      { receivedAt: { $lte: thirtyDaysAgo } },
      { receivedAt: null, createdAt: { $lte: thirtyDaysAgo } },
    ],
  });

  let archivedCount = 0;
  for (const item of archiveCandidates) {
    const hasApprovedClaim = await Claim.exists({
      foundItem: item._id,
      status: "approved",
    });
    if (hasApprovedClaim) continue;

    item.status = "archived";
    item.archivedAt = now;
    await item.save();
    archivedCount += 1;

    await recordAudit({
      actorLabel: "system-cron",
      action: "auto_archive_unclaimed",
      targetType: "FoundItem",
      targetId: item._id,
      details: `Auto-archived "${item.itemName}" after 30 days unclaimed.`,
    });

    if (admins.length > 0) {
      await Notification.insertMany(
        admins.map((a) => ({
          user: a._id,
          type: "item_archived",
          title: "Unclaimed Item Auto-Archived",
          message: `"${item.itemName}" has been unclaimed for 30 days and was archived for disposal review.`,
          link: "/admin.html",
        }))
      );
    }
  }

  return {
    remindersSent: needingReminder.length,
    markedOverdue: overdueItems.length,
    archivedCount,
  };
}

function startScheduler() {
  if (scheduledTask) return scheduledTask;
  // Run every 15 minutes
  scheduledTask = cron.schedule("*/15 * * * *", () => {
    runMaintenanceSweep().catch((err) => {
      console.error("❌ Scheduled maintenance sweep error:", err.message);
    });
  });
  return scheduledTask;
}

function stopScheduler() {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
}

module.exports = {
  runMaintenanceSweep,
  startScheduler,
  stopScheduler,
};
