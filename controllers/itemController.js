const fs = require("fs");
const path = require("path");
const LostItem = require("../models/LostItem");
const FoundItem = require("../models/FoundItem");
const Claim = require("../models/Claim");
const DiscrepancyCase = require("../models/DiscrepancyCase");
const User = require("../models/User");
const Notification = require("../models/Notification");
const { AppError } = require("../middleware/errorHandler");
const { recordAudit } = require("../utils/audit");
const {
  computeMatchScore,
  findMatchesForFoundItem,
  findMatchesForLostItem,
} = require("../utils/smartMatch");

const MAX_REPORTS_PER_DAY = 5;

function removeUploadedFile(imageUrl) {
  if (!imageUrl || !imageUrl.startsWith("/uploads/")) return;
  const filename = path.basename(imageUrl);
  const fullPath = path.join(__dirname, "..", "uploads", filename);
  if (fs.existsSync(fullPath)) {
    fs.unlink(fullPath, () => {});
  }
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sanitizeItemForViewer(item, itemType, viewerUser) {
  const copy = { ...item, itemType };
  const isAdmin = Boolean(
    viewerUser && String(viewerUser.role || "").toLowerCase() === "admin"
  );
  const reporterId = copy.reporter?._id
    ? String(copy.reporter._id)
    : String(copy.reporter || "");
  const isReporter = Boolean(
    viewerUser && reporterId && String(viewerUser._id) === reporterId
  );

  if (!isAdmin) {
    delete copy.hiddenDetails;
    delete copy.hiddenIdentifier;
    delete copy.receivedBy;
    delete copy.openedByFinder;
    delete copy.declaredCash;
    delete copy.declaredContents;
    delete copy.declarationAccepted;
    delete copy.declarationTimestamp;
    delete copy.countedCash;
    delete copy.discrepancyFlags;
    delete copy.rewardEligible;
    delete copy.approxCash;
    delete copy.cardsOrIdInside;
    delete copy.privateValuablesRecordedAt;
  }

  if (itemType === "found") {
    const isSensitiveCat = FoundItem.SENSITIVE_CATEGORIES.includes(copy.category);
    if (!isAdmin && !isReporter) {
      delete copy.reporter;
      delete copy.receiptToken;
      delete copy.handover;
      if (copy.image && isSensitiveCat) {
        copy.image = "";
        copy.photoProtected = true;
        copy.blurPhoto = true;
      }
    } else {
      copy.blurPhoto = false;
    }
  } else if (itemType === "lost") {
    if (!isAdmin && !isReporter) {
      if (copy.reporter && typeof copy.reporter === "object") {
        copy.reporter = {
          name: copy.reporter.name,
          department: copy.reporter.department || "",
          year: copy.reporter.year || "",
        };
      } else {
        delete copy.reporter;
      }
      copy.description =
        "Details hidden to protect owner verification. Only Campus Admin and the reporter can view full details.";
      copy.image = "";
      copy.isSensitiveRedacted = true;
    }
  }

  return copy;
}

function sanitizeMatchesForViewer(matches, viewerUser) {
  const isAdmin = Boolean(
    viewerUser && String(viewerUser.role || "").toLowerCase() === "admin"
  );
  return (matches || []).map((m) => {
    const safeItem = sanitizeItemForViewer(m.item, m.itemType, viewerUser);
    const reasons =
      !isAdmin && safeItem.isSensitiveRedacted
        ? (m.reasons || []).map((r) =>
            r.startsWith("Matching keywords:") ? "Matching keywords" : r
          )
        : m.reasons || [];
    return { ...m, item: safeItem, reasons };
  });
}

async function enforceDailyReportLimit(userId) {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [lostToday, foundToday] = await Promise.all([
    LostItem.countDocuments({ reporter: userId, createdAt: { $gte: since } }),
    FoundItem.countDocuments({ reporter: userId, createdAt: { $gte: since } }),
  ]);
  if (lostToday + foundToday >= MAX_REPORTS_PER_DAY) {
    throw new AppError(
      `Daily report limit reached (max ${MAX_REPORTS_PER_DAY} reports per day).`,
      429
    );
  }
}

/**
 * GET /api/items/stats (Public)
 */
exports.getPublicStats = async (_req, res, next) => {
  try {
    const [totalLost, totalFound, returnedCount, resolvedLost] = await Promise.all([
      LostItem.countDocuments(),
      FoundItem.countDocuments({ status: { $ne: "archived" } }),
      FoundItem.countDocuments({ status: "returned" }),
      LostItem.countDocuments({ status: "resolved" }),
    ]);

    res.json({
      success: true,
      message: "Portal statistics fetched",
      data: {
        totalLost,
        totalFound,
        returnedCount: returnedCount + resolvedLost,
        itemsReturned: returnedCount,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/items/leaderboard (Protected or public — returns only display name, department, points, badges)
 */
exports.getLeaderboard = async (_req, res, next) => {
  try {
    const leaders = await User.find({
      role: "student",
      isBanned: false,
      $or: [{ rewardPoints: { $gt: 0 } }, { returnedCount: { $gt: 0 } }],
    })
      .select("name department rewardPoints returnedCount badges")
      .sort({ rewardPoints: -1, returnedCount: -1, name: 1 })
      .limit(10)
      .lean();

    res.json({
      success: true,
      message: "Good Samaritan leaderboard fetched",
      data: { leaders },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/items (Public browse/search with pagination, filters, sorting)
 */
exports.browseItems = async (req, res, next) => {
  try {
    const {
      type = "all",
      q = "",
      category = "",
      location = "",
      status = "",
      dateFrom = "",
      dateTo = "",
      sort = "newest",
    } = req.query;

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 9));
    const isAdmin = Boolean(
      req.user && String(req.user.role || "").toLowerCase() === "admin"
    );

    const buildFilter = (dateField, isFoundFilter) => {
      const filter = {};
      if (q && q.trim()) {
        const regex = new RegExp(escapeRegex(q.trim()), "i");
        filter.$or = [
          { itemName: regex },
          ...(isFoundFilter || isAdmin ? [{ description: regex }] : []),
          { location: regex },
          { category: regex },
        ];
      }
      if (category && category !== "All" && category !== "All Categories") {
        filter.category = category;
      }
      if (location && location !== "All" && location !== "All Locations") {
        filter.location = new RegExp(escapeRegex(location.trim()), "i");
      }
      if (status && status !== "All") {
        if (isFoundFilter && status === "archived" && !isAdmin) {
          filter.status = "__none__";
        } else {
          filter.status = status;
        }
      } else if (isFoundFilter && !isAdmin) {
        filter.status = { $ne: "archived" };
      }

      if (dateFrom || dateTo) {
        filter[dateField] = {};
        if (dateFrom) filter[dateField].$gte = new Date(dateFrom);
        if (dateTo) {
          const end = new Date(dateTo);
          end.setHours(23, 59, 59, 999);
          filter[dateField].$lte = end;
        }
      }
      return filter;
    };

    const includeLost = type === "all" || type === "lost";
    const includeFound = type === "all" || type === "found";

    const [lostDocs, foundDocs] = await Promise.all([
      includeLost
        ? LostItem.find(buildFilter("dateLost", false))
            .populate("reporter", "name department year")
            .lean()
        : Promise.resolve([]),
      includeFound
        ? FoundItem.find(buildFilter("dateFound", true))
            .populate("reporter", isAdmin ? "name prn department year" : "name")
            .lean()
        : Promise.resolve([]),
    ]);

    const normalizedLost = lostDocs.map((item) => ({
      ...sanitizeItemForViewer(item, "lost", req.user),
      eventDate: item.dateLost,
    }));

    const normalizedFound = foundDocs.map((item) => ({
      ...sanitizeItemForViewer(item, "found", req.user),
      eventDate: item.dateFound,
    }));

    const combined = [...normalizedLost, ...normalizedFound];

    combined.sort((a, b) => {
      if (sort === "oldest") {
        return new Date(a.createdAt) - new Date(b.createdAt);
      }
      if (sort === "title") {
        return a.itemName.localeCompare(b.itemName);
      }
      return new Date(b.createdAt) - new Date(a.createdAt);
    });

    const total = combined.length;
    const startIdx = (page - 1) * limit;
    const paginated = combined.slice(startIdx, startIdx + limit);

    res.json({
      success: true,
      message: "Items fetched successfully",
      data: {
        items: paginated,
        pagination: {
          page,
          limit,
          total,
          hasMore: startIdx + paginated.length < total,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/items/my (Protected)
 */
exports.getMyReports = async (req, res, next) => {
  try {
    const [lostItems, foundItems] = await Promise.all([
      LostItem.find({ reporter: req.user._id }).sort({ createdAt: -1 }).lean(),
      FoundItem.find({ reporter: req.user._id }).sort({ createdAt: -1 }).lean(),
    ]);

    res.json({
      success: true,
      message: "Your reports fetched",
      data: {
        lostItems: lostItems.map((i) => ({ ...i, itemType: "lost" })),
        foundItems: foundItems.map((i) => ({ ...i, itemType: "found", blurPhoto: false })),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/items/matches (Protected)
 * Returns smart matches for current student's open lost items, or all active pairs for Admin.
 */
exports.getSmartMatches = async (req, res, next) => {
  try {
    const isAdmin = String(req.user.role || "").toLowerCase() === "admin";
    const lostFilter = isAdmin
      ? { status: { $in: ["open", "matched"] } }
      : { reporter: req.user._id, status: { $in: ["open", "matched"] } };

    const [lostItems, availableFound] = await Promise.all([
      LostItem.find(lostFilter)
        .populate("reporter", isAdmin ? "name department prn" : "name department")
        .lean(),
      FoundItem.find({ status: { $in: ["received_by_admin", "claim_pending"] } })
        .populate("reporter", isAdmin ? "name department prn" : "name")
        .lean(),
    ]);

    const matches = [];
    for (const lost of lostItems) {
      for (const found of availableFound) {
        const { score, reasons } = computeMatchScore(lost, found);
        if (score >= 40) {
          matches.push({
            lostItem: sanitizeItemForViewer(lost, "lost", req.user),
            foundItem: sanitizeItemForViewer(found, "found", req.user),
            score,
            reasons,
          });
        }
      }
    }

    matches.sort((a, b) => b.score - a.score);

    res.json({
      success: true,
      message: "Smart matches computed",
      data: { matches: matches.slice(0, 12) },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/items/:type/:id (Public, enriched for Admin)
 */
exports.getItemById = async (req, res, next) => {
  try {
    const { type, id } = req.params;
    const isAdmin = Boolean(
      req.user && String(req.user.role || "").toLowerCase() === "admin"
    );

    if (type === "lost") {
      const item = await LostItem.findById(id)
        .populate("reporter", isAdmin ? "name prn department year phone" : "name department year")
        .lean();
      if (!item) throw new AppError("Lost item not found.", 404);

      const possibleMatches = sanitizeMatchesForViewer(
        await findMatchesForLostItem(item, FoundItem),
        req.user
      );
      return res.json({
        success: true,
        message: "Lost item fetched",
        data: {
          item: sanitizeItemForViewer(item, "lost", req.user),
          possibleMatches,
        },
      });
    }

    if (type === "found") {
      const query = FoundItem.findById(id).populate(
        "reporter",
        isAdmin ? "name prn department year phone" : "name"
      );
      if (isAdmin) query.select("+hiddenDetails");

      const item = await query.lean();
      if (!item) throw new AppError("Found item not found.", 404);
      if (item.status === "archived" && !isAdmin) {
        throw new AppError("Found item not found.", 404);
      }

      const possibleMatches = sanitizeMatchesForViewer(
        await findMatchesForFoundItem(item, LostItem),
        req.user
      );
      return res.json({
        success: true,
        message: "Found item fetched",
        data: {
          item: sanitizeItemForViewer(item, "found", req.user),
          possibleMatches,
        },
      });
    }

    throw new AppError("Invalid item type. Use 'lost' or 'found'.", 400);
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/items/lost (Protected)
 */
exports.createLostItem = async (req, res, next) => {
  try {
    await enforceDailyReportLimit(req.user._id);

    const {
      itemName,
      category,
      description,
      location,
      dateLost,
      approxCash,
      cardsOrIdInside = "",
    } = req.body;
    const image = req.file ? `/uploads/${req.file.filename}` : "";

    const hasCash =
      approxCash !== undefined && approxCash !== null && String(approxCash).trim() !== "";
    const parsedApproxCash = hasCash ? Number(approxCash) : null;
    const trimmedCards = String(cardsOrIdInside || "").trim();
    const hasPrivateValuables = parsedApproxCash !== null || trimmedCards.length > 0;

    const item = await LostItem.create({
      reporter: req.user._id,
      itemName: itemName.trim(),
      category,
      description: description.trim(),
      location: location.trim(),
      dateLost: new Date(dateLost),
      image,
      approxCash: parsedApproxCash,
      cardsOrIdInside: trimmedCards,
      privateValuablesRecordedAt: hasPrivateValuables ? new Date() : null,
      status: "open",
    });

    const possibleMatches = sanitizeMatchesForViewer(
      await findMatchesForLostItem(item, FoundItem),
      req.user
    );

    res.status(201).json({
      success: true,
      message: "Lost item report submitted successfully",
      data: {
        item: { ...item.toJSON(), itemType: "lost" },
        possibleMatches,
      },
    });
  } catch (error) {
    if (req.file) removeUploadedFile(`/uploads/${req.file.filename}`);
    next(error);
  }
};

/**
 * POST /api/items/found (Protected)
 */
exports.createFoundItem = async (req, res, next) => {
  try {
    await enforceDailyReportLimit(req.user._id);

    const {
      itemName,
      category,
      description,
      location,
      dateFound,
      currentLocation,
      hiddenDetails,
      hiddenIdentifier,
      openedByFinder,
      declaredCash,
      declaredContents = "",
      declarationAccepted,
    } = req.body;
    const secretText = String(hiddenDetails ?? hiddenIdentifier ?? "").trim();
    const openedBool =
      openedByFinder === true ||
      String(openedByFinder || "").trim().toLowerCase() === "yes" ||
      String(openedByFinder || "").trim().toLowerCase() === "true";
    const hasDeclaredCash =
      declaredCash !== undefined && declaredCash !== null && String(declaredCash).trim() !== "";
    const parsedDeclaredCash = hasDeclaredCash ? Number(declaredCash) : null;

    if (openedBool && parsedDeclaredCash === null) {
      throw new AppError("Cash found (INR) is required when you opened the item.", 400);
    }

    const image = req.file ? `/uploads/${req.file.filename}` : "";

    const created = await FoundItem.create({
      reporter: req.user._id,
      itemName: itemName.trim(),
      category,
      description: description.trim(),
      location: location.trim(),
      dateFound: new Date(dateFound),
      currentLocation,
      hiddenDetails: secretText,
      openedByFinder: openedBool,
      declaredCash: parsedDeclaredCash,
      declaredContents: String(declaredContents || "").trim(),
      declarationAccepted:
        declarationAccepted === true ||
        String(declarationAccepted || "").trim().toLowerCase() === "true",
      declarationTimestamp: new Date(),
      image,
      status: "reported_awaiting_dropoff",
      dropoffDeadline: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    const publicItem = sanitizeItemForViewer(
      await FoundItem.findById(created._id).lean(),
      "found",
      req.user
    );

    // Notify Admins about pending drop-off
    const adminUsers = await User.find({ role: "admin", isBanned: false })
      .select("_id")
      .lean();

    const notifications = [
      {
        user: req.user._id,
        type: "dropoff_reminder",
        title: "Deposit Found Item Within 24 Hours",
        message: `Your report for "${created.itemName}" is recorded under PRN ${req.user.prn}. Please deposit it at the Admin/Security office within 24 hours to receive your receipt token.`,
        link: "/my-reports.html",
      },
      ...adminUsers.map((admin) => ({
        user: admin._id,
        type: "system",
        title: "New Found Item Awaiting Drop-Off",
        message: `"${created.itemName}" (${created.category}) was reported by PRN ${req.user.prn} and awaits physical drop-off.`,
        link: "/admin.html",
      })),
    ];

    // Auto-detect matching lost reports and notify admins + owners
    const possibleMatches = await findMatchesForFoundItem(created, LostItem);
    for (const match of possibleMatches) {
      const ownerId = match.item.reporter?._id || match.item.reporter;
      if (ownerId && String(ownerId) !== String(req.user._id)) {
        notifications.push({
          user: ownerId,
          type: "possible_match",
          title: "Possible Match Reported!",
          message: `A found "${created.itemName}" (${match.score}% match) may match your lost "${match.item.itemName}". You can submit a claim once the Admin confirms physical receipt.`,
          link: `/search.html?openType=found&openId=${created._id}`,
        });
      }
    }

    await Notification.insertMany(notifications);

    res.status(201).json({
      success: true,
      message: "Found item report submitted! Please deposit it at the Admin/Security office within 24 hours.",
      data: {
        item: { ...publicItem, itemType: "found", blurPhoto: false },
        possibleMatches: sanitizeMatchesForViewer(possibleMatches, req.user),
      },
    });
  } catch (error) {
    if (req.file) removeUploadedFile(`/uploads/${req.file.filename}`);
    next(error);
  }
};

/**
 * PUT /api/items/:type/:id (Protected: owner or Admin)
 */
exports.updateItem = async (req, res, next) => {
  try {
    const { type, id } = req.params;
    const isAdmin = String(req.user.role || "").toLowerCase() === "admin";

    if (req.body && req.body.description !== undefined) {
      const trimmedDescription = String(req.body.description).trim();
      if (trimmedDescription.length < 3 || trimmedDescription.length > 1000) {
        throw new AppError("Provide at least 3 characters of description.", 400);
      }
      req.body.description = trimmedDescription;
    }

    if (type === "lost") {
      const item = await LostItem.findById(id).select("+approxCash +cardsOrIdInside");
      if (!item) throw new AppError("Lost item not found.", 404);
      if (!item.reporter.equals(req.user._id) && !isAdmin) {
        throw new AppError("You are not authorized to update this report.", 403);
      }

      if (
        !isAdmin &&
        req.body &&
        (req.body.approxCash !== undefined ||
          req.body.cardsOrIdInside !== undefined ||
          req.body.privateValuablesRecordedAt !== undefined)
      ) {
        throw new AppError(
          "Private cash and card details are immutable after submission; contact an admin.",
          403
        );
      }

      const updatable = ["itemName", "category", "description", "location", "dateLost", "status"];
      if (isAdmin) {
        updatable.push("approxCash", "cardsOrIdInside");
      }
      for (const field of updatable) {
        if (req.body && req.body[field] !== undefined && req.body[field] !== "") {
          if (field === "status" && !LostItem.STATUSES.includes(req.body.status)) {
            throw new AppError("Invalid lost item status.", 400);
          }
          item[field] = field === "dateLost" ? new Date(req.body[field]) : req.body[field];
        }
      }
      if (req.file) {
        removeUploadedFile(item.image);
        item.image = `/uploads/${req.file.filename}`;
      }

      await item.save();
      if (isAdmin) {
        await recordAudit({
          admin: req.user,
          action: "edit_lost_item",
          targetType: "LostItem",
          targetId: item._id,
          details: `Updated lost item "${item.itemName}" (status: ${item.status}).`,
        });
      }

      return res.json({
        success: true,
        message: "Lost item updated successfully",
        data: { item: { ...item.toJSON(), itemType: "lost" } },
      });
    }

    if (type === "found") {
      const item = await FoundItem.findById(id).select("+hiddenDetails");
      if (!item) throw new AppError("Found item not found.", 404);
      if (!item.reporter.equals(req.user._id) && !isAdmin) {
        throw new AppError("You are not authorized to update this report.", 403);
      }

      if (!isAdmin && item.status !== "reported_awaiting_dropoff") {
        throw new AppError(
          "You can only edit a found report while it is awaiting drop-off.",
          400
        );
      }

      const updatable = [
        "itemName",
        "category",
        "description",
        "location",
        "dateFound",
        "currentLocation",
      ];
      if (isAdmin) {
        updatable.push("status", "hiddenDetails");
      }

      for (const field of updatable) {
        if (req.body && req.body[field] !== undefined && req.body[field] !== "") {
          if (field === "status" && !FoundItem.STATUSES.includes(req.body.status)) {
            throw new AppError("Invalid found item status.", 400);
          }
          item[field] = field === "dateFound" ? new Date(req.body[field]) : req.body[field];
        }
      }
      if (req.file) {
        removeUploadedFile(item.image);
        item.image = `/uploads/${req.file.filename}`;
      }

      await item.save();
      if (isAdmin) {
        await recordAudit({
          admin: req.user,
          action: "edit_found_item",
          targetType: "FoundItem",
          targetId: item._id,
          details: `Updated found item "${item.itemName}" (status: ${item.status}).`,
        });
      }

      const safeItem = await FoundItem.findById(item._id)
        .populate("reporter", isAdmin ? "name prn department year" : "name")
        .lean();

      return res.json({
        success: true,
        message: "Found item updated successfully",
        data: { item: sanitizeItemForViewer(safeItem, "found", req.user) },
      });
    }

    throw new AppError("Invalid item type.", 400);
  } catch (error) {
    if (req.file) removeUploadedFile(`/uploads/${req.file.filename}`);
    next(error);
  }
};

/**
 * DELETE /api/items/:type/:id (Protected: owner or Admin)
 */
exports.deleteItem = async (req, res, next) => {
  try {
    const { type, id } = req.params;
    const isAdmin = String(req.user.role || "").toLowerCase() === "admin";

    if (type === "lost") {
      const item = await LostItem.findById(id);
      if (!item) throw new AppError("Lost item not found.", 404);
      if (!item.reporter.equals(req.user._id) && !isAdmin) {
        throw new AppError("You are not authorized to delete this report.", 403);
      }
      removeUploadedFile(item.image);
      const itemName = item.itemName;
      await item.deleteOne();
      if (isAdmin) {
        await recordAudit({
          admin: req.user,
          action: "delete_lost_item",
          targetType: "LostItem",
          targetId: id,
          details: `Deleted lost item "${itemName}".`,
        });
      }
      return res.json({
        success: true,
        message: "Lost item report deleted.",
        data: null,
      });
    }

    if (type === "found") {
      const item = await FoundItem.findById(id);
      if (!item) throw new AppError("Found item not found.", 404);
      if (!item.reporter.equals(req.user._id) && !isAdmin) {
        throw new AppError("You are not authorized to delete this report.", 403);
      }
      removeUploadedFile(item.image);
      const itemName = item.itemName;
      await Claim.deleteMany({ foundItem: item._id });
      await item.deleteOne();
      if (isAdmin) {
        await recordAudit({
          admin: req.user,
          action: "delete_found_item",
          targetType: "FoundItem",
          targetId: id,
          details: `Deleted found item "${itemName}".`,
        });
      }
      return res.json({
        success: true,
        message: "Found item report deleted.",
        data: null,
      });
    }

    throw new AppError("Invalid item type.", 400);
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/items/clarifications/my (Protected — neutral view for finder only)
 * Never reveals owner identity, claimed amounts, or admin-counted amounts.
 */
exports.getMyClarifications = async (req, res, next) => {
  try {
    const cases = await DiscrepancyCase.find({ finder: req.user._id })
      .populate("foundItemId", "itemName receiptToken")
      .sort({ createdAt: -1 })
      .lean();

    const safeCases = cases.map((c) => ({
      _id: c._id,
      foundItemName: c.foundItemId?.itemName || "Reported Found Item",
      receiptToken: c.foundItemId?.receiptToken || "",
      status: c.status,
      finderExplanation: c.finderExplanation || "",
      finderExplanationAt: c.finderExplanationAt || null,
      createdAt: c.createdAt,
      prompt: "The admin needs clarification about the item you reported.",
    }));

    res.json({
      success: true,
      message: "Clarification requests fetched",
      data: { clarifications: safeCases },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/items/clarifications/:caseId/explain (Protected — finder only)
 */
exports.submitClarificationExplanation = async (req, res, next) => {
  try {
    const explanation = String(req.body.explanation || "").trim();
    if (explanation.length < 3 || explanation.length > 2000) {
      throw new AppError("Explanation must be between 3 and 2000 characters.", 400);
    }

    const caseDoc = await DiscrepancyCase.findById(req.params.caseId).populate(
      "foundItemId",
      "itemName"
    );
    if (!caseDoc) throw new AppError("Clarification case not found.", 404);
    if (String(caseDoc.finder) !== String(req.user._id)) {
      throw new AppError("Not authorized to reply to this clarification.", 403);
    }

    const oldExp = caseDoc.finderExplanation || "";
    caseDoc.finderExplanation = explanation;
    caseDoc.finderExplanationAt = new Date();
    if (caseDoc.status === "open") {
      caseDoc.status = "investigating";
    }
    await caseDoc.save();

    const admins = await User.find({ role: "admin", isBanned: false })
      .select("_id")
      .lean();
    if (admins.length > 0) {
      await Notification.insertMany(
        admins.map((a) => ({
          user: a._id,
          type: "discrepancy_clarification",
          title: "Finder Submitted Clarification",
          message: `Finder (${req.user.prn}) submitted an explanation for "${caseDoc.foundItemId?.itemName || "Found Item"}".`,
          link: "/admin.html",
        }))
      );
    }

    await recordAudit({
      actorLabel: `${req.user.name} (${req.user.prn})`,
      action: "finder_clarification_reply",
      targetType: "DiscrepancyCase",
      targetId: caseDoc._id,
      details: `Finder submitted clarification for "${caseDoc.foundItemId?.itemName || "Found Item"}".`,
      oldValues: { finderExplanation: oldExp },
      newValues: { finderExplanation: explanation, status: caseDoc.status },
    });

    res.json({
      success: true,
      message: "Your explanation was sent to the Admin.",
      data: {
        clarification: {
          _id: caseDoc._id,
          finderExplanation: caseDoc.finderExplanation,
          finderExplanationAt: caseDoc.finderExplanationAt,
          status: caseDoc.status,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};
