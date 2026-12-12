const fs = require("fs");
const path = require("path");
const Claim = require("../models/Claim");
const ClaimMessage = require("../models/ClaimMessage");
const FoundItem = require("../models/FoundItem");
const LostItem = require("../models/LostItem");
const DiscrepancyCase = require("../models/DiscrepancyCase");
const User = require("../models/User");
const Notification = require("../models/Notification");
const { AppError } = require("../middleware/errorHandler");
const { recordAudit } = require("../utils/audit");

const MAX_CLAIM_ATTEMPTS_PER_ITEM = 3;
const REWARD_POINTS_PER_RETURN = 10;

function removeUploadedFile(fileUrl) {
  if (!fileUrl || !fileUrl.startsWith("/uploads/")) return;
  const fullPath = path.join(__dirname, "..", "uploads", path.basename(fileUrl));
  if (fs.existsSync(fullPath)) {
    fs.unlink(fullPath, () => {});
  }
}

function parseAnswers(body) {
  let raw = body?.answers;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      raw = {};
    }
  }
  const src = raw && typeof raw === "object" ? raw : body || {};
  const rawCash = src.claimedCash ?? body?.claimedCash;
  const hasCash =
    rawCash !== undefined && rawCash !== null && String(rawCash).trim() !== "";
  const parsedCash = hasCash ? Number(rawCash) : null;
  return {
    color: String(src.color ?? body?.color ?? "").trim(),
    brand: String(src.brand ?? body?.brand ?? "").trim(),
    uniqueMark: String(src.uniqueMark ?? body?.uniqueMark ?? "").trim(),
    additionalDetails: String(
      src.additionalDetails ?? src.whenWhereLost ?? body?.additionalDetails ?? body?.whenWhereLost ?? ""
    ).trim(),
    claimedCash: parsedCash,
  };
}

/**
 * POST /api/claims (Protected)
 */
exports.submitClaim = async (req, res, next) => {
  try {
    const foundItemId = req.body.foundItemId || req.body.itemId || req.body.foundItem;
    const answers = parseAnswers(req.body);
    const proofFile = req.file ? `/uploads/${req.file.filename}` : "";

    if (!foundItemId) {
      throw new AppError("Found item ID is required.", 400);
    }
    if (answers.color.length < 2) {
      throw new AppError("Item color is required for ownership verification.", 400);
    }
    if (answers.uniqueMark.length < 3) {
      throw new AppError(
        "Provide at least 3 characters describing contents or unique marks.",
        400
      );
    }
    if (answers.additionalDetails.length < 3) {
      throw new AppError(
        "Provide at least 3 characters on when and where the item was lost.",
        400
      );
    }
    if (
      answers.claimedCash !== null &&
      (Number.isNaN(answers.claimedCash) ||
        answers.claimedCash < 0 ||
        answers.claimedCash > 1000000)
    ) {
      throw new AppError("Claimed cash (INR) must be between 0 and 1,000,000.", 400);
    }

    const foundItem = await FoundItem.findById(foundItemId);
    if (!foundItem) {
      throw new AppError("Found item not found.", 404);
    }
    if (foundItem.reporter && foundItem.reporter.equals(req.user._id)) {
      throw new AppError(
        "You cannot submit an ownership claim on an item you reported as found.",
        400
      );
    }
    if (foundItem.status === "reported_awaiting_dropoff") {
      throw new AppError(
        "This item has not been received at the Admin office yet. Claims open once drop-off is confirmed.",
        400
      );
    }
    if (foundItem.status === "returned" || foundItem.status === "archived") {
      throw new AppError("This item is no longer available for claims.", 400);
    }
    if (foundItem.status === "claim_approved_awaiting_pickup") {
      throw new AppError("A claim has already been approved for this item.", 400);
    }

    const existingActiveClaim = await Claim.findOne({
      student: req.user._id,
      foundItem: foundItem._id,
      status: { $in: ["pending", "more_info_needed", "approved"] },
    });
    if (existingActiveClaim) {
      throw new AppError(
        "You already have an active claim for this item.",
        409
      );
    }

    const attemptCount = await Claim.countDocuments({
      student: req.user._id,
      foundItem: foundItem._id,
    });
    if (attemptCount >= MAX_CLAIM_ATTEMPTS_PER_ITEM) {
      throw new AppError(
        `Maximum ${MAX_CLAIM_ATTEMPTS_PER_ITEM} claim attempts reached for this item.`,
        429
      );
    }

    const claim = await Claim.create({
      student: req.user._id,
      claimantPRN: req.user.prn,
      foundItem: foundItem._id,
      answers,
      proofFile,
      status: "pending",
    });

    if (foundItem.status === "received_by_admin") {
      foundItem.status = "claim_pending";
      await foundItem.save();
    }

    const adminUsers = await User.find({ role: "admin", isBanned: false })
      .select("_id")
      .lean();
    if (adminUsers.length > 0) {
      await Notification.insertMany(
        adminUsers.map((admin) => ({
          user: admin._id,
          type: "claim_submitted",
          title: "New Claim Submitted",
          message: `${req.user.name} (${req.user.prn}) submitted a claim for "${foundItem.itemName}".`,
          link: "/admin.html",
        }))
      );
    }

    const populated = await Claim.findById(claim._id)
      .populate(
        "foundItem",
        "itemName category location currentLocation dateFound status image"
      )
      .lean();

    res.status(201).json({
      success: true,
      message: "Claim submitted! An admin will review your verification details.",
      data: { claim: populated },
    });
  } catch (error) {
    if (req.file) removeUploadedFile(`/uploads/${req.file.filename}`);
    next(error);
  }
};

/**
 * GET /api/claims/my (Protected)
 * Returns student's claims along with Q&A messages (never exposes hiddenDetails or finder PRN).
 */
exports.getMyClaims = async (req, res, next) => {
  try {
    const claims = await Claim.find({ student: req.user._id })
      .populate(
        "foundItem",
        "itemName category location currentLocation dateFound status image description"
      )
      .populate("reviewedBy", "name role")
      .sort({ createdAt: -1 })
      .lean();

    const claimIds = claims.map((c) => c._id);
    const messages = claimIds.length
      ? await ClaimMessage.find({ claimId: { $in: claimIds } })
          .sort({ createdAt: 1 })
          .lean()
      : [];

    const msgByClaim = new Map();
    for (const m of messages) {
      const key = String(m.claimId);
      if (!msgByClaim.has(key)) msgByClaim.set(key, []);
      msgByClaim.get(key).push(m);
    }

    const enriched = claims.map((c) => {
      const item = c.foundItem ? { ...c.foundItem } : null;
      if (item && FoundItem.SENSITIVE_CATEGORIES.includes(item.category) && item.image) {
        item.blurPhoto = true;
      }
      return {
        ...c,
        foundItem: item,
        messages: msgByClaim.get(String(c._id)) || [],
      };
    });

    res.json({
      success: true,
      message: "Your claims fetched",
      data: { claims: enriched },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/claims/:id/messages (Protected: claimant or admin)
 */
exports.getClaimMessages = async (req, res, next) => {
  try {
    const claim = await Claim.findById(req.params.id).lean();
    if (!claim) throw new AppError("Claim not found.", 404);

    const isAdmin = String(req.user.role || "").toLowerCase() === "admin";
    if (!isAdmin && String(claim.student) !== String(req.user._id)) {
      throw new AppError("Not authorized to view this claim thread.", 403);
    }

    const messages = await ClaimMessage.find({ claimId: claim._id })
      .sort({ createdAt: 1 })
      .lean();

    res.json({
      success: true,
      message: "Claim messages fetched",
      data: { messages },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/claims/:id/reply (Protected: claimant only)
 */
exports.replyToClaim = async (req, res, next) => {
  try {
    const messageText = String(req.body.message || "").trim();
    if (messageText.length < 2) {
      throw new AppError("Reply message must be at least 2 characters.", 400);
    }

    const claim = await Claim.findById(req.params.id).populate("foundItem", "itemName");
    if (!claim) throw new AppError("Claim not found.", 404);

    if (String(claim.student) !== String(req.user._id)) {
      throw new AppError("Only the claimant can reply to this claim.", 403);
    }
    if (["rejected", "collected"].includes(claim.status)) {
      throw new AppError(`Cannot reply to a ${claim.status} claim.`, 400);
    }

    const msg = await ClaimMessage.create({
      claimId: claim._id,
      sender: req.user._id,
      senderRole: "student",
      message: messageText,
    });

    if (claim.status === "more_info_needed") {
      claim.status = "pending";
      await claim.save();
    }

    const admins = await User.find({ role: "admin", isBanned: false })
      .select("_id")
      .lean();
    if (admins.length > 0) {
      await Notification.insertMany(
        admins.map((a) => ({
          user: a._id,
          type: "claim_reply",
          title: "Claimant Replied to Question",
          message: `${req.user.name} (${req.user.prn}) replied regarding "${claim.foundItem?.itemName || "Found Item"}".`,
          link: "/admin.html",
        }))
      );
    }

    res.status(201).json({
      success: true,
      message: "Reply sent to admin.",
      data: { message: msg, claimStatus: claim.status },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Shared admin helpers also exposed for /api/claims/* admin routes
 */
exports.askQuestion = async (req, res, next) => {
  try {
    const questionText = String(req.body.message || "").trim();
    if (questionText.length < 2) {
      throw new AppError("Question must be at least 2 characters.", 400);
    }

    const claim = await Claim.findById(req.params.id).populate("foundItem", "itemName");
    if (!claim) throw new AppError("Claim not found.", 404);
    if (["rejected", "collected"].includes(claim.status)) {
      throw new AppError(`Cannot ask a question on a ${claim.status} claim.`, 400);
    }

    const msg = await ClaimMessage.create({
      claimId: claim._id,
      sender: req.user._id,
      senderRole: "admin",
      message: questionText,
    });

    claim.status = "more_info_needed";
    claim.reviewedBy = req.user._id;
    await claim.save();

    await Notification.create({
      user: claim.student,
      type: "admin_question",
      title: "Admin Asked a Verification Question",
      message: `Regarding "${claim.foundItem?.itemName || "Found Item"}": ${questionText}`,
      link: "/dashboard.html",
    });

    await recordAudit({
      admin: req.user,
      action: "ask_claim_question",
      targetType: "Claim",
      targetId: claim._id,
      details: `Asked claimant (${claim.claimantPRN}): "${questionText}"`,
    });

    res.status(201).json({
      success: true,
      message: "Question sent to claimant.",
      data: { message: msg, claimStatus: claim.status },
    });
  } catch (error) {
    next(error);
  }
};

exports.reviewClaim = async (req, res, next) => {
  try {
    const { action, adminNote = "", remarks = "" } = req.body;
    if (!["approve", "reject"].includes(action)) {
      throw new AppError("Action must be 'approve' or 'reject'.", 400);
    }

    const note = String(adminNote || remarks || "").trim();
    if (action === "reject" && !note) {
      throw new AppError("Please provide a rejection note.", 400);
    }

    const claim = await Claim.findById(req.params.id).populate("foundItem");
    if (!claim) throw new AppError("Claim not found.", 404);
    if (!["pending", "more_info_needed"].includes(claim.status)) {
      throw new AppError(`Cannot review a claim that is already ${claim.status}.`, 400);
    }

    const isApprove = action === "approve";
    claim.status = isApprove ? "approved" : "rejected";
    claim.reviewedBy = req.user._id;
    claim.reviewedAt = new Date();
    claim.adminNote = note;
    await claim.save();

    if (claim.foundItem) {
      if (isApprove) {
        claim.foundItem.status = "claim_approved_awaiting_pickup";
        await claim.foundItem.save();
      } else {
        const otherApproved = await Claim.exists({
          foundItem: claim.foundItem._id,
          status: "approved",
        });
        if (!otherApproved && claim.foundItem.status !== "returned") {
          const otherActive = await Claim.exists({
            foundItem: claim.foundItem._id,
            status: { $in: ["pending", "more_info_needed"] },
          });
          claim.foundItem.status = otherActive ? "claim_pending" : "received_by_admin";
          await claim.foundItem.save();
        }
      }
    }

    const itemName = claim.foundItem?.itemName || "the item";
    const pickupLoc = claim.foundItem?.currentLocation || "Admin/Security Office";

    await Notification.create({
      user: claim.student,
      type: isApprove ? "claim_approved" : "claim_rejected",
      title: isApprove ? "Claim Approved — Ready for Pickup" : "Claim Rejected",
      message: isApprove
        ? `Your claim for "${itemName}" was approved! Bring your college ID to ${pickupLoc} for handover.${note ? ` Note: ${note}` : ""}`
        : `Your claim for "${itemName}" was rejected. Reason: ${note}`,
      link: "/dashboard.html",
    });

    await recordAudit({
      admin: req.user,
      action: isApprove ? "approve_claim" : "reject_claim",
      targetType: "Claim",
      targetId: claim._id,
      details: `${isApprove ? "Approved" : "Rejected"} claim by ${claim.claimantPRN} for "${itemName}".${note ? ` Note: ${note}` : ""}`,
    });

    res.json({
      success: true,
      message: isApprove ? "Claim approved! Awaiting physical pickup." : "Claim rejected.",
      data: { claim },
    });
  } catch (error) {
    next(error);
  }
};

exports.confirmHandover = async (req, res, next) => {
  try {
    const {
      collectedByName = "",
      collectedByPrn = "",
      verifiedIdChecked = false,
      cashHandedOver,
      ownerCountedInFrontOfAdmin = false,
      disputed = false,
      disputeNote = "",
      notes = "",
      remarks = "",
    } = req.body || {};

    const claim = await Claim.findById(req.params.id).populate("student", "name prn");
    if (!claim) throw new AppError("Claim not found.", 404);
    if (claim.status !== "approved") {
      throw new AppError("Only approved claims can complete physical handover.", 400);
    }

    const foundItem = await FoundItem.findById(claim.foundItem).select(
      "+declaredCash +countedCash +discrepancyFlags +rewardEligible"
    );

    const collectorName = String(collectedByName || claim.student?.name || "").trim();
    const collectorPrn = String(collectedByPrn || claim.claimantPRN || "").trim().toUpperCase();
    const handoverNotes = String(notes || remarks || "").trim();
    const cleanDisputeNote = String(disputeNote || "").trim();
    const hasCashVal =
      cashHandedOver !== undefined &&
      cashHandedOver !== null &&
      String(cashHandedOver).trim() !== "";
    const parsedCash = hasCashVal ? Number(cashHandedOver) : null;

    if (!verifiedIdChecked) {
      throw new AppError(
        "Please confirm that you checked the student's physical college ID before handover.",
        400
      );
    }
    if (!ownerCountedInFrontOfAdmin) {
      throw new AppError(
        "Please confirm that the owner counted the contents/cash in front of the admin.",
        400
      );
    }
    if (
      parsedCash === null ||
      Number.isNaN(parsedCash) ||
      parsedCash < 0 ||
      parsedCash > 1000000
    ) {
      throw new AppError("Cash handed over (INR) must be between 0 and 1,000,000.", 400);
    }
    if (!collectorName || !collectorPrn) {
      throw new AppError("Collector name and PRN are required.", 400);
    }
    if (disputed && cleanDisputeNote.length < 3) {
      throw new AppError("Please enter a dispute note (min 3 chars) when flagging a dispute.", 400);
    }

    const now = new Date();
    const handoverRecord = {
      collectedByName: collectorName,
      collectedByPrn: collectorPrn,
      verifiedByAdmin: req.user._id,
      handedOverBy: req.user._id,
      verifiedIdChecked: true,
      cashHandedOver: parsedCash,
      ownerCountedInFrontOfAdmin: true,
      disputed: Boolean(disputed),
      disputeNote: cleanDisputeNote,
      handedOverAt: now,
      notes: handoverNotes,
    };

    const oldStatus = foundItem ? foundItem.status : "";

    if (disputed) {
      claim.handover = handoverRecord;
      claim.adminNote = cleanDisputeNote;
      await claim.save();

      let autoCase = null;
      if (foundItem) {
        if (!foundItem.discrepancyFlags.includes("handover_dispute")) {
          foundItem.discrepancyFlags.push("handover_dispute");
        }
        foundItem.status = "disputed";
        foundItem.rewardEligible = false;
        foundItem.handover = handoverRecord;
        await foundItem.save();

        const finderUser = await User.findById(foundItem.reporter).select("prn").lean();
        const ownerLost = await LostItem.findOne({
          reporter: claim.student?._id || claim.student,
          category: foundItem.category,
        })
          .select("+approxCash")
          .sort({ createdAt: -1 })
          .lean();

        autoCase = await DiscrepancyCase.create({
          foundItemId: foundItem._id,
          claimId: claim._id,
          lostItemId: ownerLost?._id || null,
          finder: foundItem.reporter,
          finderPRN: finderUser?.prn || "UNKNOWN",
          openedBy: req.user._id,
          flags: Array.from(new Set([...foundItem.discrepancyFlags, "handover_dispute"])),
          countsSnapshot: {
            lostReportCash: ownerLost?.approxCash ?? null,
            finderDeclaredCash: foundItem.declaredCash ?? null,
            adminCountedCash: foundItem.countedCash ?? null,
            claimedCash: claim.answers?.claimedCash ?? null,
            handedOverCash: parsedCash,
          },
          status: "open",
          notes: `Handover dispute raised: ${cleanDisputeNote}`,
        });

        await Notification.create({
          user: foundItem.reporter,
          type: "discrepancy_clarification",
          title: "Clarification Needed on Your Found Report",
          message: `The admin needs clarification about the item you reported ("${foundItem.itemName}").`,
          link: "/my-reports.html",
        });
      }

      await Notification.create({
        user: claim.student?._id || claim.student,
        type: "handover_disputed",
        title: "Handover Discrepancy Logged",
        message: `A discrepancy case was opened during handover for "${foundItem?.itemName || "your item"}". Admin will follow up shortly.`,
        link: "/dashboard.html",
      });

      await recordAudit({
        admin: req.user,
        action: "handover_disputed",
        targetType: "FoundItem",
        targetId: foundItem?._id || claim._id,
        details: `Handover disputed for "${foundItem?.itemName || "Item"}": ${cleanDisputeNote}`,
        oldValues: { status: oldStatus },
        newValues: {
          status: "disputed",
          cashHandedOver: parsedCash,
          discrepancyCaseId: autoCase?._id,
        },
      });

      return res.json({
        success: true,
        message: "Dispute recorded! Item marked as disputed and Discrepancy Case created.",
        data: { claim, disputed: true, discrepancyCase: autoCase },
      });
    }

    claim.status = "collected";
    claim.collectedAt = now;
    claim.reviewedBy = req.user._id;
    claim.handover = handoverRecord;
    if (handoverNotes) claim.adminNote = handoverNotes;
    await claim.save();

    if (foundItem) {
      foundItem.status = "returned";
      foundItem.handover = handoverRecord;
      await foundItem.save();

      // Close out remaining pending/more_info_needed claims
      const otherClaims = await Claim.find({
        foundItem: foundItem._id,
        _id: { $ne: claim._id },
        status: { $in: ["pending", "more_info_needed"] },
      });

      if (otherClaims.length > 0) {
        await Claim.updateMany(
          {
            foundItem: foundItem._id,
            _id: { $ne: claim._id },
            status: { $in: ["pending", "more_info_needed"] },
          },
          {
            status: "rejected",
            reviewedBy: req.user._id,
            reviewedAt: now,
            adminNote: "Item handed over to verified owner.",
          }
        );

        await Notification.insertMany(
          otherClaims.map((c) => ({
            user: c.student,
            type: "claim_rejected",
            title: "Item Returned to Owner",
            message: `"${foundItem.itemName}" has been handed over to its verified owner.`,
            link: "/dashboard.html",
          }))
        );
      }

      // Award finder +10 reward points & Good Samaritan badge ONLY if clean return (no open/confirmed discrepancy)
      const finderId = foundItem.reporter;
      if (finderId && String(finderId) !== String(claim.student?._id || claim.student)) {
        const [hasOpenCase, hasMisconduct] = await Promise.all([
          DiscrepancyCase.exists({
            foundItemId: foundItem._id,
            status: { $in: ["open", "investigating", "escalated"] },
          }),
          DiscrepancyCase.exists({
            foundItemId: foundItem._id,
            confirmedMisconduct: true,
          }),
        ]);
        const cleanReturn =
          foundItem.rewardEligible !== false && !hasOpenCase && !hasMisconduct;

        const finder = await User.findById(finderId);
        if (finder) {
          if (cleanReturn) {
            finder.rewardPoints = (finder.rewardPoints || 0) + REWARD_POINTS_PER_RETURN;
            finder.returnedCount = (finder.returnedCount || 0) + 1;
            if (!finder.badges.includes("Good Samaritan")) {
              finder.badges.push("Good Samaritan");
            }
            if (finder.returnedCount >= 5 && !finder.badges.includes("Campus Hero")) {
              finder.badges.push("Campus Hero");
            }
            await finder.save();

            await Notification.create({
              user: finder._id,
              type: "reward_earned",
              title: `Thank You! +${REWARD_POINTS_PER_RETURN} Reward Points Earned`,
              message: `The "${foundItem.itemName}" you found was returned to its owner! You earned +${REWARD_POINTS_PER_RETURN} points and the Good Samaritan badge.${finder.returnedCount >= 5 ? " Your Appreciation Certificate is unlocked!" : ""}`,
              link: "/dashboard.html",
            });
          } else {
            await Notification.create({
              user: finder._id,
              type: "item_returned",
              title: "Found Item Returned",
              message: `The "${foundItem.itemName}" you reported has been returned to its owner.`,
              link: "/dashboard.html",
            });
          }
        }
      }
    }

    await Notification.create({
      user: claim.student?._id || claim.student,
      type: "item_returned",
      title: "Handover Confirmed — Item Returned",
      message: `Physical handover completed for "${foundItem?.itemName || "your item"}" (Collected by ${collectorName}, ${collectorPrn}).`,
      link: "/dashboard.html",
    });

    await recordAudit({
      admin: req.user,
      action: "confirm_handover",
      targetType: "Claim",
      targetId: claim._id,
      details: `Handed over "${foundItem?.itemName || "Item"}" (INR ${parsedCash}) to ${collectorName} (${collectorPrn}); ID & count verified by ${req.user.prn}.`,
      oldValues: { status: oldStatus, claimStatus: "approved" },
      newValues: {
        status: "returned",
        claimStatus: "collected",
        cashHandedOver: parsedCash,
        collectedByPrn: collectorPrn,
      },
    });

    res.json({
      success: true,
      message: "Handover confirmed! Item marked as returned.",
      data: { claim, disputed: false },
    });
  } catch (error) {
    next(error);
  }
};
