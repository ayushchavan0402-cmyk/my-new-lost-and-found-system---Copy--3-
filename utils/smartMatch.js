const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "was",
  "are",
  "near",
  "lost",
  "found",
  "item",
  "college",
  "campus",
  "color",
  "colour",
  "inside",
  "outside",
  "having",
]);

function tokenize(text) {
  if (!text) return [];
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

function computeMatchScore(lostItem, foundItem) {
  let score = 0;
  const reasons = [];

  // 1. Category match (35 pts)
  if (lostItem.category && foundItem.category && lostItem.category === foundItem.category) {
    score += 35;
    reasons.push(`Same category (${lostItem.category})`);
  }

  // 2. Keyword overlap across name + description (up to 35 pts)
  const lostTokens = new Set([
    ...tokenize(lostItem.itemName),
    ...tokenize(lostItem.description),
  ]);
  const foundTokens = new Set([
    ...tokenize(foundItem.itemName),
    ...tokenize(foundItem.description),
  ]);

  const shared = [];
  for (const token of lostTokens) {
    if (foundTokens.has(token)) {
      shared.push(token);
    }
  }

  if (shared.length > 0) {
    const unionSize = new Set([...lostTokens, ...foundTokens]).size || 1;
    const jaccard = shared.length / unionSize;
    const kwPoints = Math.min(35, Math.round(shared.length * 10 + jaccard * 25));
    score += kwPoints;
    reasons.push(`Matching keywords: ${shared.slice(0, 4).join(", ")}`);
  }

  // 3. Location similarity (15 pts)
  const lostLoc = (lostItem.location || "").trim().toLowerCase();
  const foundLoc = (foundItem.location || "").trim().toLowerCase();
  if (lostLoc && foundLoc) {
    if (lostLoc === foundLoc) {
      score += 15;
      reasons.push(`Same location (${foundItem.location})`);
    } else if (lostLoc.includes(foundLoc) || foundLoc.includes(lostLoc)) {
      score += 10;
      reasons.push(`Nearby location (${foundItem.location})`);
    }
  }

  // 4. Date proximity (15 pts)
  if (lostItem.dateLost && foundItem.dateFound) {
    const dLost = new Date(lostItem.dateLost).getTime();
    const dFound = new Date(foundItem.dateFound).getTime();
    const diffDays = (dFound - dLost) / (1000 * 60 * 60 * 24);

    if (diffDays < -3) {
      score -= 20;
    } else {
      const absDays = Math.abs(diffDays);
      if (absDays <= 2) {
        score += 15;
        reasons.push("Within 2 days");
      } else if (absDays <= 7) {
        score += 10;
        reasons.push("Within 7 days");
      } else if (absDays <= 14) {
        score += 5;
        reasons.push("Within 2 weeks");
      }
    }
  }

  const clampedScore = Math.max(0, Math.min(100, score));
  return { score: clampedScore, reasons };
}

async function findMatchesForFoundItem(foundItem, LostItemModel, minScore = 40) {
  const candidates = await LostItemModel.find({
    status: { $in: ["open", "matched"] },
  })
    .populate("reporter", "name department year")
    .lean();

  return candidates
    .map((lost) => {
      const { score, reasons } = computeMatchScore(lost, foundItem);
      return { item: lost, itemType: "lost", score, reasons };
    })
    .filter((m) => m.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
}

async function findMatchesForLostItem(lostItem, FoundItemModel, minScore = 40) {
  const candidates = await FoundItemModel.find({
    status: { $in: ["received_by_admin", "claim_pending"] },
  })
    .populate("reporter", "name department year")
    .lean();

  return candidates
    .map((found) => {
      const { score, reasons } = computeMatchScore(lostItem, found);
      return { item: found, itemType: "found", score, reasons };
    })
    .filter((m) => m.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
}

/**
 * Admin match suggestions on receipt: same category, similar location, and date within 7 days.
 */
async function findAdminMatchSuggestions(foundItem, LostItemModel) {
  const foundDate = new Date(foundItem.dateFound || foundItem.createdAt || Date.now());
  const windowStart = new Date(foundDate.getTime() - 7 * 24 * 60 * 60 * 1000);
  const windowEnd = new Date(foundDate.getTime() + 7 * 24 * 60 * 60 * 1000);

  const candidates = await LostItemModel.find({
    status: { $in: ["open", "matched"] },
    category: foundItem.category,
    dateLost: { $gte: windowStart, $lte: windowEnd },
  })
    .populate("reporter", "name prn department phone")
    .lean();

  const foundLoc = String(foundItem.location || "").trim().toLowerCase();

  return candidates
    .map((lost) => {
      const lostLoc = String(lost.location || "").trim().toLowerCase();
      const locationMatches =
        !foundLoc ||
        !lostLoc ||
        lostLoc === foundLoc ||
        lostLoc.includes(foundLoc) ||
        foundLoc.includes(lostLoc);
      const { score, reasons } = computeMatchScore(lost, foundItem);
      return {
        lostItem: lost,
        locationMatches,
        score,
        reasons,
      };
    })
    .filter((m) => m.locationMatches || m.score >= 45)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);
}

module.exports = {
  computeMatchScore,
  findMatchesForFoundItem,
  findMatchesForLostItem,
  findAdminMatchSuggestions,
};
