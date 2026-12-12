const bcrypt = require("bcryptjs");
const User = require("../models/User");
const LostItem = require("../models/LostItem");
const FoundItem = require("../models/FoundItem");
const Claim = require("../models/Claim");
const ClaimMessage = require("../models/ClaimMessage");
const Notification = require("../models/Notification");
const AuditLog = require("../models/AuditLog");
const Counter = require("../models/Counter");
const Receipt = require("../models/Receipt");
const DiscrepancyCase = require("../models/DiscrepancyCase");
const { AppError } = require("../middleware/errorHandler");
const { recordAudit } = require("../utils/audit");
const { findAdminMatchSuggestions } = require("../utils/smartMatch");
const { runMaintenanceSweep } = require("../jobs/scheduler");

const TRUST_PENALTY_MISCONDUCT = 25;

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function computeCashComparison({
  claimedCash = null,
  lostReportCash = null,
  declaredCash = null,
  countedCash = null,
}) {
  const cClaim = claimedCash !== null && claimedCash !== undefined ? Number(claimedCash) : null;
  const cLost = lostReportCash !== null && lostReportCash !== undefined ? Number(lostReportCash) : null;
  const cDecl = declaredCash !== null && declaredCash !== undefined ? Number(declaredCash) : null;
  const cCount = countedCash !== null && countedCash !== undefined ? Number(countedCash) : null;

  const flags = [];
  if (cClaim !== null && cCount !== null && cClaim > cCount) {
    flags.push("claim_vs_counted_mismatch");
  }
  if (cLost !== null && cCount !== null && cLost !== cCount) {
    flags.push("lostreport_vs_counted_mismatch");
  }
  if (cDecl !== null && cCount !== null && cDecl !== cCount) {
    flags.push("declared_vs_counted_mismatch");
  }

  return {
    claimedCash: cClaim,
    lostReportCash: cLost,
    finderDeclaredCash: cDecl,
    adminCountedCash: cCount,
    flags,
  };
}

/**
 * GET /api/admin/dashboard (Protected — student stats for students, overview for admin)
 */
exports.getDashboardSummary = async (req, res, next) => {
  try {
    const userId = req.user._id;
    const isAdmin = String(req.user.role || "").toLowerCase() === "admin";

    const [
      myLostCount,
      myFoundCount,
      myClaimsCount,
      myReturnedClaims,
      myResolvedLost,
      recentLost,
      recentFound,
      recentClaims,
      leaderboard,
    ] = await Promise.all([
      LostItem.countDocuments({ reporter: userId }),
      FoundItem.countDocuments({ reporter: userId }),
      Claim.countDocuments({ student: userId }),
      Claim.countDocuments({ student: userId, status: "collected" }),
      LostItem.countDocuments({ reporter: userId, status: "resolved" }),
      LostItem.find({ reporter: userId }).sort({ createdAt: -1 }).limit(4).lean(),
      FoundItem.find({ reporter: userId }).sort({ createdAt: -1 }).limit(4).lean(),
      Claim.find({ student: userId })
        .populate("foundItem", "itemName status")
        .sort({ createdAt: -1 })
        .limit(4)
        .lean(),
      User.find({
        role: "student",
        isBanned: false,
        $or: [{ rewardPoints: { $gt: 0 } }, { returnedCount: { $gt: 0 } }],
      })
        .select("name department rewardPoints returnedCount badges")
        .sort({ rewardPoints: -1, returnedCount: -1, name: 1 })
        .limit(5)
        .lean(),
    ]);

    const recentActivity = [
      ...recentLost.map((i) => ({
        kind: "Lost Report",
        title: i.itemName,
        status: i.status,
        date: i.createdAt,
        link: "/my-reports.html",
      })),
      ...recentFound.map((i) => ({
        kind: "Found Report",
        title: i.itemName,
        status: i.status,
        date: i.createdAt,
        link: "/my-reports.html",
      })),
      ...recentClaims.map((c) => ({
        kind: "Claim",
        title: c.foundItem?.itemName || "Found Item",
        status: c.status,
        date: c.createdAt,
        link: "/dashboard.html",
      })),
    ]
      .sort((a, b) => new Date(b.date) - new Date(a.date))
      .slice(0, 6);

    const payload = {
      studentStats: {
        myLostCount,
        myFoundCount,
        myClaimsCount,
        myReturnedCount: myReturnedClaims + myResolvedLost,
      },
      finderStats: {
        rewardPoints: req.user.rewardPoints || 0,
        returnedCount: req.user.returnedCount || 0,
        badges: req.user.badges || [],
        certificateUnlocked: (req.user.returnedCount || 0) >= 5,
      },
      leaderboard,
      recentActivity,
    };

    if (isAdmin) {
      payload.adminStats = await computeAdminOverview();
    }

    res.json({
      success: true,
      message: "Dashboard summary fetched",
      data: payload,
    });
  } catch (error) {
    next(error);
  }
};

async function computeAdminOverview() {
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const [
    awaitingDropoffCount,
    overdueCount,
    receivedCount,
    pendingClaimsCount,
    awaitingPickupCount,
    returnedThisMonthCount,
    archivedCount,
    disputedCount,
    receiptMismatchCount,
    openDiscrepancyCount,
    totalLostCount,
    totalFoundCount,
    totalUsersCount,
  ] = await Promise.all([
    FoundItem.countDocuments({ status: "reported_awaiting_dropoff" }),
    FoundItem.countDocuments({
      status: "reported_awaiting_dropoff",
      $or: [{ isOverdue: true }, { dropoffDeadline: { $lte: now } }],
    }),
    FoundItem.countDocuments({ status: "received_by_admin" }),
    Claim.countDocuments({ status: { $in: ["pending", "more_info_needed"] } }),
    FoundItem.countDocuments({ status: "claim_approved_awaiting_pickup" }),
    FoundItem.countDocuments({
      status: "returned",
      $or: [
        { "handover.handedOverAt": { $gte: startOfMonth } },
        { "handover.handedOverAt": null, updatedAt: { $gte: startOfMonth } },
      ],
    }),
    FoundItem.countDocuments({ status: "archived" }),
    FoundItem.countDocuments({ status: "disputed" }),
    FoundItem.countDocuments({ discrepancyFlags: "receipt_mismatch" }),
    DiscrepancyCase.countDocuments({ status: { $in: ["open", "investigating", "escalated"] } }),
    LostItem.countDocuments(),
    FoundItem.countDocuments(),
    User.countDocuments(),
  ]);

  return {
    awaitingDropoffCount,
    overdueCount,
    receivedCount,
    pendingClaimsCount,
    awaitingPickupCount,
    returnedThisMonthCount,
    archivedCount,
    disputedCount,
    receiptMismatchCount,
    openDiscrepancyCount,
    totalLostCount,
    totalFoundCount,
    totalUsersCount,
  };
}

/**
 * GET /api/admin/overview (Admin only)
 */
exports.getOverview = async (_req, res, next) => {
  try {
    const overview = await computeAdminOverview();
    res.json({
      success: true,
      message: "Admin overview fetched",
      data: { overview },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/found (Admin only — includes hiddenDetails, cash declarations, flags, receipt)
 */
exports.getAdminFoundItems = async (req, res, next) => {
  try {
    const { status = "all", q = "", overdue = "", mismatch = "" } = req.query;
    const filter = {};
    if (status && status !== "all") {
      filter.status = status;
    }
    if (overdue === "true") {
      filter.status = "reported_awaiting_dropoff";
      filter.$or = [{ isOverdue: true }, { dropoffDeadline: { $lte: new Date() } }];
    }
    if (mismatch === "true") {
      filter.discrepancyFlags = { $exists: true, $ne: [] };
    }
    if (q && q.trim()) {
      const regex = new RegExp(escapeRegex(q.trim()), "i");
      filter.$and = [
        ...(filter.$and || []),
        {
          $or: [
            { itemName: regex },
            { category: regex },
            { location: regex },
            { receiptToken: regex },
            { description: regex },
          ],
        },
      ];
    }

    const items = await FoundItem.find(filter)
      .select(
        "+hiddenDetails +openedByFinder +declaredCash +declaredContents +declarationAccepted +declarationTimestamp +countedCash +discrepancyFlags +rewardEligible"
      )
      .populate("reporter", "name prn email phone department trustScore")
      .populate("receivedBy", "name prn")
      .sort({ createdAt: -1 })
      .lean();

    const itemIds = items.map((i) => i._id);
    const receipts = itemIds.length
      ? await Receipt.find({ itemId: { $in: itemIds } }).lean()
      : [];
    const receiptMap = new Map(receipts.map((r) => [String(r.itemId), r]));

    const now = Date.now();
    const enriched = items.map((item) => ({
      ...item,
      receipt: receiptMap.get(String(item._id)) || null,
      computedOverdue:
        item.status === "reported_awaiting_dropoff" &&
        (item.isOverdue || new Date(item.dropoffDeadline).getTime() <= now),
    }));

    res.json({
      success: true,
      message: "Admin found items fetched",
      data: { items: enriched },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/lost (Admin only — includes private approxCash & cardsOrIdInside)
 */
exports.getAdminLostItems = async (req, res, next) => {
  try {
    const { status = "all", q = "" } = req.query;
    const filter = {};
    if (status && status !== "all") {
      filter.status = status;
    }
    if (q && q.trim()) {
      const regex = new RegExp(escapeRegex(q.trim()), "i");
      filter.$or = [
        { itemName: regex },
        { category: regex },
        { location: regex },
        { description: regex },
      ];
    }

    const items = await LostItem.find(filter)
      .select("+approxCash +cardsOrIdInside +privateValuablesRecordedAt")
      .populate("reporter", "name prn email phone department")
      .sort({ createdAt: -1 })
      .lean();

    res.json({
      success: true,
      message: "Admin lost items fetched",
      data: { items },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/admin/found/:id/receive (Admin only)
 * Requires countedCash, contentsChecklist, condition, finderPresentConfirmed.
 * Creates Receipt record, flags receipt_mismatch if countedCash != declaredCash.
 */
exports.confirmReceipt = async (req, res, next) => {
  try {
    const {
      countedCash,
      contentsChecklist = "",
      condition = "",
      finderPresentConfirmed = false,
    } = req.body || {};

    const hasCash =
      countedCash !== undefined &&
      countedCash !== null &&
      String(countedCash).trim() !== "";
    const parsedCounted = hasCash ? Number(countedCash) : null;
    const checklist = String(contentsChecklist || "").trim();

    if (
      parsedCounted === null ||
      Number.isNaN(parsedCounted) ||
      parsedCounted < 0 ||
      parsedCounted > 1000000
    ) {
      throw new AppError("Admin-counted cash (INR) must be between 0 and 1,000,000.", 400);
    }
    if (checklist.length < 2 || checklist.length > 1000) {
      throw new AppError("Contents checklist is required (min 2 characters).", 400);
    }
    if (!["sealed", "opened", "damaged"].includes(condition)) {
      throw new AppError("Condition must be 'sealed', 'opened', or 'damaged'.", 400);
    }
    if (
      finderPresentConfirmed !== true &&
      String(finderPresentConfirmed).toLowerCase() !== "true"
    ) {
      throw new AppError(
        "Finder presence and count confirmation checkbox must be checked.",
        400
      );
    }

    const item = await FoundItem.findById(req.params.id)
      .select(
        "+hiddenDetails +openedByFinder +declaredCash +declaredContents +countedCash +discrepancyFlags +rewardEligible"
      )
      .populate("reporter", "name prn");
    if (!item) throw new AppError("Found item not found.", 404);
    if (item.status !== "reported_awaiting_dropoff") {
      throw new AppError(
        `Item status is already '${item.status}', not awaiting drop-off.`,
        400
      );
    }

    const token = await Counter.nextReceiptToken();
    const oldStatus = item.status;
    const oldCounted = item.countedCash;

    let hasMismatch = false;
    if (
      item.declaredCash !== null &&
      item.declaredCash !== undefined &&
      parsedCounted !== Number(item.declaredCash)
    ) {
      hasMismatch = true;
    } else if (
      item.openedByFinder &&
      (item.declaredCash === null || item.declaredCash === undefined) &&
      parsedCounted > 0
    ) {
      hasMismatch = true;
    }

    const flags = Array.isArray(item.discrepancyFlags) ? [...item.discrepancyFlags] : [];
    if (hasMismatch) {
      if (!flags.includes("receipt_mismatch")) flags.push("receipt_mismatch");
      if (!flags.includes("declared_vs_counted_mismatch")) {
        flags.push("declared_vs_counted_mismatch");
      }
    }

    const receipt = await Receipt.create({
      itemId: item._id,
      finder: item.reporter?._id || item.reporter,
      finderPRN: item.reporter?.prn || "UNKNOWN",
      adminId: req.user._id,
      countedCash: parsedCounted,
      declaredCash: item.declaredCash ?? null,
      openedByFinder: Boolean(item.openedByFinder),
      contentsChecklist: checklist,
      condition,
      finderPresentConfirmed: true,
      receiptToken: token,
      hasMismatch,
    });

    item.status = "received_by_admin";
    item.receiptToken = token;
    item.receivedAt = new Date();
    item.receivedBy = req.user._id;
    item.countedCash = parsedCounted;
    item.discrepancyFlags = flags;
    item.isOverdue = false;
    await item.save();

    await Notification.create({
      user: item.reporter?._id || item.reporter,
      type: "receipt_confirmed",
      title: `Drop-Off Confirmed: ${token}`,
      message: `Admin confirmed physical receipt of "${item.itemName}". Your receipt token is ${token}.`,
      link: "/my-reports.html",
    });

    await recordAudit({
      admin: req.user,
      action: "confirm_receipt",
      targetType: "FoundItem",
      targetId: item._id,
      details: `Confirmed receipt ${token} for "${item.itemName}": counted INR ${parsedCounted}, declared INR ${item.declaredCash ?? "N/A"}, condition=${condition}, mismatch=${hasMismatch}.`,
      oldValues: { status: oldStatus, countedCash: oldCounted },
      newValues: {
        status: "received_by_admin",
        receiptToken: token,
        countedCash: parsedCounted,
        condition,
        hasMismatch,
        flags,
      },
    });

    if (hasMismatch) {
      await recordAudit({
        admin: req.user,
        action: "flag_receipt_mismatch",
        targetType: "FoundItem",
        targetId: item._id,
        details: `Flagged receipt_mismatch on "${item.itemName}": declared INR ${item.declaredCash ?? "N/A"} vs counted INR ${parsedCounted}.`,
        oldValues: { discrepancyFlags: [] },
        newValues: { discrepancyFlags: flags },
      });
    }

    const matchSuggestions = await findAdminMatchSuggestions(item, LostItem);

    res.json({
      success: true,
      message: hasMismatch
        ? `Receipt confirmed (${token}) — cash mismatch flagged!`
        : `Receipt confirmed! Token: ${token}`,
      data: {
        receiptToken: token,
        receipt,
        hasMismatch,
        item: item.toObject(),
        matchSuggestions,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/found/:id/matches (Admin only)
 */
exports.getFoundMatchSuggestions = async (req, res, next) => {
  try {
    const item = await FoundItem.findById(req.params.id).lean();
    if (!item) throw new AppError("Found item not found.", 404);
    const matchSuggestions = await findAdminMatchSuggestions(item, LostItem);
    res.json({
      success: true,
      message: "Match suggestions fetched",
      data: { matchSuggestions },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/admin/found/:id/notify-match (Admin only)
 */
exports.notifyMatchedOwner = async (req, res, next) => {
  try {
    const { lostItemId } = req.body;
    const [foundItem, lostItem] = await Promise.all([
      FoundItem.findById(req.params.id),
      LostItem.findById(lostItemId).populate("reporter", "name prn"),
    ]);

    if (!foundItem) throw new AppError("Found item not found.", 404);
    if (!lostItem) throw new AppError("Lost item not found.", 404);

    const oldStatus = lostItem.status;
    if (lostItem.status === "open") {
      lostItem.status = "matched";
      await lostItem.save();
    }

    await Notification.create({
      user: lostItem.reporter._id || lostItem.reporter,
      type: "possible_match",
      title: "Admin Found a Match for Your Lost Item!",
      message: `An admin matched your lost "${lostItem.itemName}" with a received found item ("${foundItem.itemName}"). Open Browse and click "This is mine" to claim it.`,
      link: `/search.html?openType=found&openId=${foundItem._id}`,
    });

    await recordAudit({
      admin: req.user,
      action: "notify_matched_owner",
      targetType: "LostItem",
      targetId: lostItem._id,
      details: `Notified ${lostItem.reporter?.prn || "owner"} about potential match with found item ${foundItem._id} (${foundItem.itemName}).`,
      oldValues: { status: oldStatus },
      newValues: { status: lostItem.status, matchedFoundItemId: foundItem._id },
    });

    res.json({
      success: true,
      message: "Owner notified and lost report marked as matched.",
      data: { lostItem },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/admin/found/:id/archive (Admin only)
 */
exports.archiveFoundItem = async (req, res, next) => {
  try {
    const item = await FoundItem.findById(req.params.id);
    if (!item) throw new AppError("Found item not found.", 404);

    const oldStatus = item.status;
    item.status = "archived";
    item.archivedAt = new Date();
    await item.save();

    await recordAudit({
      admin: req.user,
      action: "archive_found_item",
      targetType: "FoundItem",
      targetId: item._id,
      details: `Archived found item "${item.itemName}".`,
      oldValues: { status: oldStatus },
      newValues: { status: "archived" },
    });

    res.json({
      success: true,
      message: "Found item archived.",
      data: { item },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/admin/found/merge (Admin only)
 */
exports.mergeDuplicateFoundItems = async (req, res, next) => {
  try {
    const { sourceId, targetId } = req.body;
    if (!sourceId || !targetId || sourceId === targetId) {
      throw new AppError("Provide two distinct found item IDs to merge.", 400);
    }

    const [source, target] = await Promise.all([
      FoundItem.findById(sourceId),
      FoundItem.findById(targetId),
    ]);
    if (!source || !target) {
      throw new AppError("Both source and target found items must exist.", 404);
    }

    const sourceClaims = await Claim.find({ foundItem: source._id });
    let movedClaims = 0;
    for (const c of sourceClaims) {
      const existsOnTarget = await Claim.exists({
        foundItem: target._id,
        student: c.student,
        status: { $in: ["pending", "more_info_needed", "approved"] },
      });
      if (!existsOnTarget) {
        c.foundItem = target._id;
        await c.save();
        movedClaims += 1;
      } else {
        c.status = "rejected";
        c.adminNote = "Duplicate report merged into primary item.";
        await c.save();
      }
    }

    const oldSourceStatus = source.status;
    source.status = "archived";
    source.archivedAt = new Date();
    source.mergedInto = target._id;
    await source.save();

    await recordAudit({
      admin: req.user,
      action: "merge_duplicate_items",
      targetType: "FoundItem",
      targetId: target._id,
      details: `Merged duplicate "${source.itemName}" (${source._id}) into "${target.itemName}" (${target._id}); moved ${movedClaims} claim(s).`,
      oldValues: { sourceStatus: oldSourceStatus },
      newValues: { sourceStatus: "archived", mergedInto: target._id, movedClaims },
    });

    res.json({
      success: true,
      message: `Merged duplicate into "${target.itemName}".`,
      data: { target, movedClaims },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/claims (Admin only)
 * Includes side-by-side cash counts, auto-calculated mismatch warnings,
 * owner's original lost-report cash, receipt record, and discrepancy cases.
 */
exports.getAdminClaims = async (req, res, next) => {
  try {
    const { status = "all", q = "" } = req.query;
    const filter = {};
    if (status && status !== "all") {
      filter.status = status;
    }

    let claims = await Claim.find(filter)
      .populate("student", "name prn email phone department year isVerified isBanned")
      .populate({
        path: "foundItem",
        select:
          "+hiddenDetails +openedByFinder +declaredCash +declaredContents +countedCash +discrepancyFlags +rewardEligible itemName category description location currentLocation dateFound image status receiptToken reporter",
        populate: { path: "reporter", select: "name prn department phone trustScore" },
      })
      .populate("reviewedBy", "name prn role")
      .sort({ createdAt: -1 })
      .lean();

    if (q && q.trim()) {
      const term = q.trim().toLowerCase();
      claims = claims.filter(
        (c) =>
          (c.claimantPRN || "").toLowerCase().includes(term) ||
          (c.student?.name || "").toLowerCase().includes(term) ||
          (c.foundItem?.itemName || "").toLowerCase().includes(term) ||
          (c.foundItem?.receiptToken || "").toLowerCase().includes(term)
      );
    }

    const claimIds = claims.map((c) => c._id);
    const foundIds = Array.from(
      new Set(claims.map((c) => c.foundItem?._id).filter(Boolean).map(String))
    );
    const studentIds = Array.from(
      new Set(claims.map((c) => c.student?._id).filter(Boolean).map(String))
    );

    const [messages, receipts, cases, ownerLostReports] = await Promise.all([
      claimIds.length
        ? ClaimMessage.find({ claimId: { $in: claimIds } }).sort({ createdAt: 1 }).lean()
        : [],
      foundIds.length ? Receipt.find({ itemId: { $in: foundIds } }).lean() : [],
      foundIds.length
        ? DiscrepancyCase.find({ foundItemId: { $in: foundIds } })
            .sort({ createdAt: -1 })
            .lean()
        : [],
      studentIds.length
        ? LostItem.find({ reporter: { $in: studentIds } })
            .select("+approxCash +cardsOrIdInside +privateValuablesRecordedAt")
            .sort({ createdAt: -1 })
            .lean()
        : [],
    ]);

    const msgMap = new Map();
    for (const m of messages) {
      const k = String(m.claimId);
      if (!msgMap.has(k)) msgMap.set(k, []);
      msgMap.get(k).push(m);
    }

    const receiptMap = new Map(receipts.map((r) => [String(r.itemId), r]));
    const caseMap = new Map();
    for (const dc of cases) {
      const k = String(dc.foundItemId);
      if (!caseMap.has(k)) caseMap.set(k, []);
      caseMap.get(k).push(dc);
    }

    const enriched = claims.map((c) => {
      const fId = c.foundItem?._id ? String(c.foundItem._id) : "";
      const receipt = fId ? receiptMap.get(fId) || null : null;
      const matchingLost = ownerLostReports.find(
        (l) =>
          String(l.reporter) === String(c.student?._id || c.student) &&
          (!c.foundItem?.category || l.category === c.foundItem.category)
      ) || null;

      const comparison = computeCashComparison({
        claimedCash: c.answers?.claimedCash ?? null,
        lostReportCash: matchingLost?.approxCash ?? null,
        declaredCash: c.foundItem?.declaredCash ?? receipt?.declaredCash ?? null,
        countedCash: receipt?.countedCash ?? c.foundItem?.countedCash ?? null,
      });

      return {
        ...c,
        messages: msgMap.get(String(c._id)) || [],
        receipt,
        ownerLostReport: matchingLost,
        cashComparison: comparison,
        discrepancyCases: fId ? caseMap.get(fId) || [] : [],
      };
    });

    res.json({
      success: true,
      message: "Admin claims fetched",
      data: { claims: enriched },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/discrepancies (Admin only)
 */
exports.getDiscrepancyCases = async (req, res, next) => {
  try {
    const { status = "all", q = "" } = req.query;
    const filter = {};
    if (status && status !== "all") {
      filter.status = status;
    }

    let cases = await DiscrepancyCase.find(filter)
      .populate({
        path: "foundItemId",
        select:
          "+declaredCash +countedCash +declaredContents +hiddenDetails +discrepancyFlags +rewardEligible itemName category location receiptToken status image",
      })
      .populate("finder", "name prn department phone trustScore")
      .populate("openedBy", "name prn")
      .populate("resolvedBy", "name prn")
      .populate("receiptId")
      .populate("claimId", "claimantPRN answers status")
      .populate({
        path: "lostItemId",
        select: "+approxCash +cardsOrIdInside +privateValuablesRecordedAt itemName dateLost",
      })
      .sort({ createdAt: -1 })
      .lean();

    if (q && q.trim()) {
      const term = q.trim().toLowerCase();
      cases = cases.filter(
        (dc) =>
          (dc.finderPRN || "").toLowerCase().includes(term) ||
          (dc.foundItemId?.itemName || "").toLowerCase().includes(term) ||
          (dc.foundItemId?.receiptToken || "").toLowerCase().includes(term) ||
          (dc.notes || "").toLowerCase().includes(term)
      );
    }

    res.json({
      success: true,
      message: "Discrepancy cases fetched",
      data: { cases },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/discrepancies/:id (Admin only — includes timeline/audit entries for printable incident report)
 */
exports.getDiscrepancyCaseById = async (req, res, next) => {
  try {
    const caseDoc = await DiscrepancyCase.findById(req.params.id)
      .populate({
        path: "foundItemId",
        select:
          "+declaredCash +countedCash +declaredContents +hiddenDetails +discrepancyFlags +rewardEligible itemName category location dateFound createdAt receivedAt receiptToken status handover",
      })
      .populate("finder", "name prn department phone trustScore")
      .populate("openedBy", "name prn")
      .populate("resolvedBy", "name prn")
      .populate("receiptId")
      .populate("claimId", "claimantPRN answers status createdAt handover")
      .populate({
        path: "lostItemId",
        select: "+approxCash +cardsOrIdInside +privateValuablesRecordedAt itemName dateLost createdAt",
      })
      .lean();

    if (!caseDoc) throw new AppError("Discrepancy case not found.", 404);

    const targetIds = [
      String(caseDoc._id),
      caseDoc.foundItemId?._id ? String(caseDoc.foundItemId._id) : "",
      caseDoc.claimId?._id ? String(caseDoc.claimId._id) : "",
    ].filter(Boolean);

    const auditHistory = await AuditLog.find({ targetId: { $in: targetIds } })
      .sort({ createdAt: 1 })
      .lean();

    res.json({
      success: true,
      message: "Discrepancy case fetched",
      data: { discrepancyCase: caseDoc, auditHistory },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/admin/discrepancies (Admin only)
 */
exports.openDiscrepancyCase = async (req, res, next) => {
  try {
    const {
      foundItemId,
      claimId = null,
      lostItemId = null,
      notes = "",
      evidenceNote = "",
    } = req.body || {};

    const foundItem = await FoundItem.findById(foundItemId)
      .select("+declaredCash +countedCash +discrepancyFlags +rewardEligible")
      .populate("reporter", "name prn");
    if (!foundItem) throw new AppError("Found item not found.", 404);

    const [receipt, claim, lostItem] = await Promise.all([
      Receipt.findOne({ itemId: foundItem._id }).lean(),
      claimId ? Claim.findById(claimId).lean() : null,
      lostItemId
        ? LostItem.findById(lostItemId).select("+approxCash").lean()
        : null,
    ]);

    const comparison = computeCashComparison({
      claimedCash: claim?.answers?.claimedCash ?? null,
      lostReportCash: lostItem?.approxCash ?? null,
      declaredCash: foundItem.declaredCash ?? receipt?.declaredCash ?? null,
      countedCash: receipt?.countedCash ?? foundItem.countedCash ?? null,
    });

    const combinedFlags = Array.from(
      new Set([...(foundItem.discrepancyFlags || []), ...comparison.flags])
    );

    const evidenceFiles = [];
    if (req.file || String(evidenceNote || "").trim()) {
      evidenceFiles.push({
        path: req.file ? `/uploads/${req.file.filename}` : "",
        note: String(evidenceNote || "").trim(),
        uploadedAt: new Date(),
      });
    }

    const caseDoc = await DiscrepancyCase.create({
      foundItemId: foundItem._id,
      claimId: claim?._id || null,
      receiptId: receipt?._id || null,
      lostItemId: lostItem?._id || null,
      finder: foundItem.reporter?._id || foundItem.reporter,
      finderPRN: foundItem.reporter?.prn || "UNKNOWN",
      openedBy: req.user._id,
      flags: combinedFlags,
      countsSnapshot: {
        lostReportCash: comparison.lostReportCash,
        finderDeclaredCash: comparison.finderDeclaredCash,
        adminCountedCash: comparison.adminCountedCash,
        claimedCash: comparison.claimedCash,
        handedOverCash: foundItem.handover?.cashHandedOver ?? null,
      },
      status: "open",
      notes: String(notes || "").trim(),
      evidenceFiles,
    });

    const oldFlags = [...(foundItem.discrepancyFlags || [])];
    foundItem.discrepancyFlags = combinedFlags;
    foundItem.rewardEligible = false;
    await foundItem.save();

    // Neutral notification to finder (never reveals owner identity or amounts)
    await Notification.create({
      user: foundItem.reporter?._id || foundItem.reporter,
      type: "discrepancy_clarification",
      title: "Clarification Needed on Your Found Report",
      message: `The admin needs clarification about the item you reported ("${foundItem.itemName}").`,
      link: "/my-reports.html",
    });

    await recordAudit({
      admin: req.user,
      action: "open_discrepancy_case",
      targetType: "DiscrepancyCase",
      targetId: caseDoc._id,
      details: `Opened discrepancy case for "${foundItem.itemName}" (finder ${caseDoc.finderPRN}); flags: ${combinedFlags.join(", ") || "manual"}.`,
      oldValues: { discrepancyFlags: oldFlags, rewardEligible: true },
      newValues: {
        caseId: caseDoc._id,
        status: "open",
        flags: combinedFlags,
        countsSnapshot: caseDoc.countsSnapshot,
      },
    });

    res.status(201).json({
      success: true,
      message: "Discrepancy case opened and finder notified neutrally.",
      data: { discrepancyCase: caseDoc },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/admin/discrepancies/:id (Admin only)
 */
exports.updateDiscrepancyCase = async (req, res, next) => {
  try {
    const {
      status,
      notes,
      evidenceNote = "",
      confirmedMisconduct,
      escalatedToCollegeAuthority,
      resolutionNote,
      restoreRewardEligibility = false,
    } = req.body || {};

    const caseDoc = await DiscrepancyCase.findById(req.params.id);
    if (!caseDoc) throw new AppError("Discrepancy case not found.", 404);

    const oldValues = {
      status: caseDoc.status,
      confirmedMisconduct: caseDoc.confirmedMisconduct,
      escalatedToCollegeAuthority: caseDoc.escalatedToCollegeAuthority,
      notes: caseDoc.notes,
    };

    if (status !== undefined) {
      if (!DiscrepancyCase.STATUSES.includes(status)) {
        throw new AppError("Invalid discrepancy case status.", 400);
      }
      caseDoc.status = status;
    }
    if (notes !== undefined) {
      caseDoc.notes = String(notes).trim();
    }
    if (resolutionNote !== undefined) {
      caseDoc.resolutionNote = String(resolutionNote).trim();
    }
    if (req.file || String(evidenceNote || "").trim()) {
      caseDoc.evidenceFiles.push({
        path: req.file ? `/uploads/${req.file.filename}` : "",
        note: String(evidenceNote || "").trim(),
        uploadedAt: new Date(),
      });
    }

    const foundItem = await FoundItem.findById(caseDoc.foundItemId).select(
      "+rewardEligible +discrepancyFlags"
    );

    const misconductBool =
      confirmedMisconduct === true ||
      String(confirmedMisconduct || "").toLowerCase() === "true";
    const escalatedBool =
      escalatedToCollegeAuthority === true ||
      String(escalatedToCollegeAuthority || "").toLowerCase() === "true";

    if (confirmedMisconduct !== undefined) {
      caseDoc.confirmedMisconduct = misconductBool;
      if (misconductBool) {
        if (foundItem) {
          foundItem.rewardEligible = false;
          await foundItem.save();
        }
        if (caseDoc.trustPenaltyApplied === 0) {
          const finder = await User.findById(caseDoc.finder);
          if (finder) {
            const oldTrust = finder.trustScore ?? 100;
            finder.trustScore = Math.max(0, oldTrust - TRUST_PENALTY_MISCONDUCT);
            await finder.save();
            caseDoc.trustPenaltyApplied = TRUST_PENALTY_MISCONDUCT;
            await recordAudit({
              admin: req.user,
              action: "apply_trust_penalty",
              targetType: "User",
              targetId: finder._id,
              details: `Lowered trustScore for ${finder.prn} due to confirmed misconduct on case ${caseDoc._id}.`,
              oldValues: { trustScore: oldTrust },
              newValues: { trustScore: finder.trustScore, rewardEligible: false },
            });
          }
        }
      }
    }

    if (escalatedToCollegeAuthority !== undefined) {
      caseDoc.escalatedToCollegeAuthority = escalatedBool;
      if (escalatedBool && caseDoc.status !== "resolved") {
        caseDoc.status = "escalated";
      }
    }

    if (caseDoc.status === "resolved") {
      caseDoc.resolvedAt = new Date();
      caseDoc.resolvedBy = req.user._id;
      if (
        foundItem &&
        !caseDoc.confirmedMisconduct &&
        (restoreRewardEligibility === true ||
          String(restoreRewardEligibility).toLowerCase() === "true")
      ) {
        foundItem.rewardEligible = true;
        await foundItem.save();
      }
    }

    await caseDoc.save();

    await recordAudit({
      admin: req.user,
      action: "update_discrepancy_case",
      targetType: "DiscrepancyCase",
      targetId: caseDoc._id,
      details: `Updated discrepancy case ${caseDoc._id} (status=${caseDoc.status}, confirmedMisconduct=${caseDoc.confirmedMisconduct}, escalated=${caseDoc.escalatedToCollegeAuthority}).`,
      oldValues,
      newValues: {
        status: caseDoc.status,
        confirmedMisconduct: caseDoc.confirmedMisconduct,
        escalatedToCollegeAuthority: caseDoc.escalatedToCollegeAuthority,
        resolutionNote: caseDoc.resolutionNote,
      },
    });

    res.json({
      success: true,
      message: "Discrepancy case updated.",
      data: { discrepancyCase: caseDoc },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/users (Admin only)
 */
exports.getUsers = async (req, res, next) => {
  try {
    const { q = "", role = "", banned = "" } = req.query;
    const filter = {};
    if (role && role !== "all") {
      filter.role = role.toLowerCase();
    }
    if (banned === "true") filter.isBanned = true;
    if (banned === "false") filter.isBanned = false;

    if (q && q.trim()) {
      const regex = new RegExp(escapeRegex(q.trim()), "i");
      filter.$or = [{ name: regex }, { email: regex }, { prn: regex }, { department: regex }];
    }

    const users = await User.find(filter)
      .select("-password")
      .sort({ createdAt: -1 })
      .lean();

    res.json({
      success: true,
      message: "Users fetched",
      data: { users },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/admin/users/:id (Admin only)
 */
exports.updateUser = async (req, res, next) => {
  try {
    const { isBanned, isVerified } = req.body;
    const targetUser = await User.findById(req.params.id);

    if (!targetUser) {
      throw new AppError("User not found.", 404);
    }

    const oldValues = {
      isBanned: targetUser.isBanned,
      isVerified: targetUser.isVerified,
    };
    const actions = [];

    if (typeof isBanned === "boolean") {
      if (String(targetUser._id) === String(req.user._id) && isBanned) {
        throw new AppError("You cannot ban your own admin account.", 400);
      }
      targetUser.isBanned = isBanned;
      actions.push(isBanned ? "ban_user" : "unban_user");
    }

    if (typeof isVerified === "boolean") {
      targetUser.isVerified = isVerified;
      actions.push(isVerified ? "verify_user" : "unverify_user");
    }

    await targetUser.save();

    if (actions.length > 0) {
      await recordAudit({
        admin: req.user,
        action: actions.join(","),
        targetType: "User",
        targetId: targetUser._id,
        details: `Updated user ${targetUser.name} (${targetUser.prn}): isBanned=${targetUser.isBanned}, isVerified=${targetUser.isVerified}.`,
        oldValues,
        newValues: { isBanned: targetUser.isBanned, isVerified: targetUser.isVerified },
      });
    }

    res.json({
      success: true,
      message: "User updated successfully",
      data: { user: targetUser.toJSON() },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/admin/users/:id/reset-password (Admin only)
 */
exports.resetStudentPassword = async (req, res, next) => {
  try {
    const targetUser = await User.findById(req.params.id);
    if (!targetUser) throw new AppError("User not found.", 404);
    if (String(targetUser.role).toLowerCase() === "admin") {
      throw new AppError("Admin passwords cannot be reset to default 1234.", 400);
    }

    const oldMustChange = targetUser.mustChangePassword;
    const passwordHash = await bcrypt.hash("1234", 10);
    const updatedUser = await User.findByIdAndUpdate(
      targetUser._id,
      {
        $set: {
          password: passwordHash,
          mustChangePassword: true,
        },
      },
      { returnDocument: "after" }
    );

    await Notification.create({
      user: targetUser._id,
      type: "system",
      title: "Password Reset by Admin",
      message: "An administrator reset your password to 1234. You must change it on your next login.",
      link: "/change-password.html",
    });

    await recordAudit({
      admin: req.user,
      action: "reset_student_password",
      targetType: "User",
      targetId: targetUser._id,
      details: `Reset password to default (1234) and forced password change for ${targetUser.name} (${targetUser.prn}).`,
      oldValues: { mustChangePassword: oldMustChange },
      newValues: { mustChangePassword: true },
    });

    res.json({
      success: true,
      message: `Password reset to 1234 for ${targetUser.prn} (mustChangePassword=true).`,
      data: { user: updatedUser.toJSON() },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/audit-logs (Admin only, read-only)
 */
exports.getAuditLogs = async (req, res, next) => {
  try {
    const { action = "", q = "" } = req.query;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));

    const filter = {};
    if (action && action !== "all") {
      filter.action = action;
    }
    if (q && q.trim()) {
      const regex = new RegExp(escapeRegex(q.trim()), "i");
      filter.$or = [
        { actorLabel: regex },
        { action: regex },
        { targetType: regex },
        { targetId: regex },
        { details: regex },
      ];
    }

    const [logs, total] = await Promise.all([
      AuditLog.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AuditLog.countDocuments(filter),
    ]);

    res.json({
      success: true,
      message: "Audit logs fetched",
      data: {
        logs,
        pagination: {
          page,
          limit,
          total,
          hasMore: page * limit < total,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/admin/run-maintenance (Admin only)
 */
exports.triggerMaintenanceSweep = async (req, res, next) => {
  try {
    const summary = await runMaintenanceSweep();
    await recordAudit({
      admin: req.user,
      action: "run_maintenance_sweep",
      targetType: "System",
      details: `Manual sweep: ${JSON.stringify(summary)}`,
      newValues: summary,
    });
    res.json({
      success: true,
      message: "Maintenance sweep completed",
      data: { summary },
    });
  } catch (error) {
    next(error);
  }
};
