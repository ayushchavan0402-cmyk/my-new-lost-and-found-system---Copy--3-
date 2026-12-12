(async function () {
  const currentUser = await window.Auth.fetchOptionalUser();
  window.Nav.renderNavbar(currentUser);

  const urlParams = new URLSearchParams(window.location.search);
  const state = {
    type: urlParams.get("type") || "all",
    q: "",
    category: "",
    location: "",
    dateFrom: "",
    dateTo: "",
    sort: "newest",
    page: 1,
    limit: 9,
    items: [],
  };

  const grid = document.getElementById("itemsGrid");
  const resultCount = document.getElementById("resultCount");
  const loadMoreWrap = document.getElementById("loadMoreWrap");
  const loadMoreBtn = document.getElementById("loadMoreBtn");

  // Sync active tab
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.type === state.type);
    btn.addEventListener("click", () => {
      state.type = btn.dataset.type;
      state.page = 1;
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      fetchItems(false);
    });
  });

  function showSkeletons() {
    grid.innerHTML = Array.from({ length: 6 })
      .map(
        () => `
        <div class="card">
          <div class="skeleton" style="height:185px;margin-bottom:14px;"></div>
          <div class="skeleton" style="height:20px;width:72%;margin-bottom:10px;"></div>
          <div class="skeleton" style="height:14px;width:90%;margin-bottom:8px;"></div>
          <div class="skeleton" style="height:36px;width:100%;margin-top:14px;"></div>
        </div>
      `
      )
      .join("");
  }

  function isClaimableFoundItem(item) {
    if (item.itemType !== "found") return false;
    if (!["received_by_admin", "claim_pending"].includes(item.status)) return false;
    if (currentUser && item.reporter && String(item.reporter._id || item.reporter) === String(currentUser._id)) {
      return false;
    }
    return true;
  }

  function renderCards() {
    if (!state.items.length) {
      grid.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1;">
          <div class="empty-state-icon">🔎</div>
          <h3>No Matching Items Found</h3>
          <p>Try adjusting your search keywords, category, or date range.</p>
          <button type="button" class="btn btn-primary" id="emptyResetBtn">Clear All Filters</button>
        </div>
      `;
      document.getElementById("emptyResetBtn").addEventListener("click", resetFilters);
      return;
    }

    const html = state.items
      .map((item) => {
        const isFound = item.itemType === "found";
        const dateVal = isFound ? item.dateFound : item.dateLost;
        const canClaim = isClaimableFoundItem(item);
        const statusLower = String(item.status || "").toLowerCase();
        const showStatusBadge = statusLower && statusLower !== item.itemType;

        return `
          <article class="item-card">
            <div class="item-card-media">
              <img src="${window.UI.escapeHtml(window.UI.itemImageUrl(item.image))}" alt="${window.UI.escapeHtml(item.itemName)}" class="${item.blurPhoto ? "img-blurred" : ""}">
              <div class="item-card-badge" style="display:flex;gap:6px;flex-wrap:wrap;">
                <span class="badge badge-${isFound ? "found" : "lost"}">${isFound ? "FOUND" : "LOST"}</span>
                ${showStatusBadge ? window.UI.statusBadge(item.status) : ""}
                ${item.blurPhoto || item.photoProtected ? '<span class="badge badge-archived">🔒 Protected</span>' : ""}
              </div>
            </div>
            <div class="item-card-body">
              <h3 style="font-size:1.08rem;">${window.UI.escapeHtml(item.itemName)}</h3>
              <div class="item-meta">
                <span>🏷️ ${window.UI.escapeHtml(item.category)}</span>
                <span>📍 ${window.UI.escapeHtml(item.location)}</span>
                <span>📅 ${window.UI.formatDate(dateVal)}</span>
              </div>
              <p style="font-size:0.88rem;color:var(--text-secondary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">
                ${window.UI.escapeHtml(item.description)}
              </p>
              <div style="margin-top:auto;padding-top:12px;display:flex;gap:8px;align-items:center;">
                <button type="button" class="btn btn-outline btn-sm view-detail-btn" data-type="${item.itemType}" data-id="${item._id}" style="flex:1;">
                  View Details
                </button>
                ${
                  canClaim
                    ? `<button type="button" class="btn btn-primary btn-sm claim-now-btn" data-id="${item._id}" data-name="${window.UI.escapeHtml(item.itemName)}">🙋 This is mine</button>`
                    : ""
                }
              </div>
            </div>
          </article>
        `;
      })
      .join("");

    grid.innerHTML = html;

    grid.querySelectorAll(".view-detail-btn").forEach((btn) => {
      btn.addEventListener("click", () => openItemDetail(btn.dataset.type, btn.dataset.id));
    });
    grid.querySelectorAll(".claim-now-btn").forEach((btn) => {
      btn.addEventListener("click", () => openClaimModal(btn.dataset.id, btn.dataset.name));
    });
  }

  async function fetchItems(append = false) {
    if (!append) {
      showSkeletons();
    } else {
      window.UI.setButtonLoading(loadMoreBtn, true, "Loading...");
    }

    const params = new URLSearchParams({
      type: state.type,
      q: state.q,
      category: state.category,
      location: state.location,
      dateFrom: state.dateFrom,
      dateTo: state.dateTo,
      sort: state.sort,
      page: String(state.page),
      limit: String(state.limit),
    });

    try {
      const res = await window.API.get(`/items?${params.toString()}`);
      const { items = [], pagination = {} } = res.data || {};
      state.items = append ? [...state.items, ...items] : items;
      resultCount.textContent = `Showing ${state.items.length} of ${pagination.total || 0} item(s)`;
      loadMoreWrap.style.display = pagination.hasMore ? "block" : "none";
      renderCards();
    } catch (err) {
      window.UI.showToast(err.message || "Failed to load items", "error");
      resultCount.textContent = "Failed to load items";
      loadMoreWrap.style.display = "none";
      grid.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1;">
          <h3>Unable to load items</h3>
          <p>${window.UI.escapeHtml(err.message)}</p>
          <button type="button" class="btn btn-primary" id="retrySearchBtn">Retry</button>
        </div>
      `;
      const retryBtn = document.getElementById("retrySearchBtn");
      if (retryBtn) retryBtn.addEventListener("click", () => fetchItems(false));
    } finally {
      if (append) window.UI.setButtonLoading(loadMoreBtn, false);
    }
  }

  async function openItemDetail(type, id) {
    const modal = window.UI.openModal({
      title: "Loading Item Details...",
      bodyHtml: `<div class="skeleton" style="height:220px;margin-bottom:14px;"></div><div class="skeleton" style="height:20px;width:60%;"></div>`,
      size: "lg",
    });

    try {
      const res = await window.API.get(`/items/${type}/${id}`);
      const { item, possibleMatches = [] } = res.data;
      const isFound = item.itemType === "found";
      const canClaim = isClaimableFoundItem(item);
      const { escapeHtml, formatDate, statusBadge, itemImageUrl } = window.UI;

      modal.querySelector(".modal-header h3").textContent = item.itemName;
      modal.querySelector(".modal-body").innerHTML = `
        <div class="grid grid-2" style="gap:20px;align-items:start;">
          <div>
            <div style="overflow:hidden;border-radius:var(--radius-md);border:1px solid var(--border);">
              <img src="${escapeHtml(itemImageUrl(item.image))}" alt="${escapeHtml(item.itemName)}" class="${item.blurPhoto ? "img-blurred" : ""}" style="width:100%;max-height:280px;object-fit:cover;">
            </div>
            ${
              item.blurPhoto
                ? `<div style="margin-top:8px;font-size:0.8rem;color:var(--text-muted);">🔒 Photo is blurred for sensitive categories. Only the Admin sees the clear photo during claim verification.</div>`
                : ""
            }
          </div>
          <div>
            <div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap;">
              <span class="badge badge-${isFound ? "found" : "lost"}">${isFound ? "FOUND ITEM" : "LOST ITEM"}</span>
              ${statusBadge(item.status)}
            </div>
            <p style="color:var(--text-secondary);margin-bottom:14px;">${escapeHtml(item.description)}</p>
            <div style="display:grid;gap:8px;font-size:0.9rem;">
              <div><strong>Category:</strong> ${escapeHtml(item.category)}</div>
              <div><strong>${isFound ? "Found At" : "Last Seen"}:</strong> ${escapeHtml(item.location)}</div>
              <div><strong>Date:</strong> ${formatDate(isFound ? item.dateFound : item.dateLost)}</div>
              ${isFound ? `<div><strong>Currently Kept At:</strong> ${escapeHtml(item.currentLocation)}</div>` : ""}
              ${
                item.reporter?.name
                  ? `<div><strong>Reported By:</strong> ${escapeHtml(item.reporter.name)}${item.reporter.department ? ` (${escapeHtml(item.reporter.department)})` : ""}</div>`
                  : isFound
                    ? `<div><strong>Finder Identity:</strong> Hidden until verified by Admin</div>`
                    : ""
              }
            </div>
            ${
              item.hiddenDetails
                ? `<div class="card" style="margin-top:14px;padding:12px;background:var(--status-pending-bg);color:var(--status-pending-text);">
                    <strong>🔒 Admin Private Hidden Details:</strong><br>
                    <span>${escapeHtml(item.hiddenDetails)}</span>
                  </div>`
                : ""
            }
            ${
              canClaim
                ? `<button type="button" class="btn btn-primary btn-block" id="detailClaimBtn" style="margin-top:16px;">🙋 This is mine</button>`
                : isFound && item.status === "reported_awaiting_dropoff"
                  ? `<div style="margin-top:14px;padding:10px 12px;border-radius:var(--radius-sm);background:var(--surface-muted);font-size:0.84rem;color:var(--text-muted);">⏳ Claims open once the finder drops off this item and the Admin confirms receipt.</div>`
                  : ""
            }
          </div>
        </div>
        ${
          possibleMatches.length
            ? `
          <div style="margin-top:22px;padding-top:18px;border-top:1px solid var(--border);">
            <h4 style="margin-bottom:10px;">✨ Possible Matches (${possibleMatches.length})</h4>
            <div class="grid grid-2" style="gap:10px;">
              ${possibleMatches
                .map(
                  (m) => `
                <div class="card" style="padding:12px;">
                  <div style="display:flex;justify-content:space-between;align-items:center;">
                    <strong>${escapeHtml(m.item.itemName)}</strong>
                    <span class="badge badge-approved">${m.score}%</span>
                  </div>
                  <div style="font-size:0.8rem;color:var(--text-muted);margin-top:4px;">${escapeHtml(m.reasons.join(" • "))}</div>
                </div>
              `
                )
                .join("")}
            </div>
          </div>
        `
            : ""
        }
      `;

      const detailClaimBtn = modal.querySelector("#detailClaimBtn");
      if (detailClaimBtn) {
        detailClaimBtn.addEventListener("click", () => {
          window.UI.closeModal();
          openClaimModal(item._id, item.itemName);
        });
      }
    } catch (err) {
      modal.querySelector(".modal-body").innerHTML = `<p style="color:#dc2626;">${window.UI.escapeHtml(err.message)}</p>`;
    }
  }

  function openClaimModal(foundItemId, itemName) {
    if (!currentUser) {
      window.UI.showToast("Please sign in to submit an ownership claim.", "warning");
      setTimeout(() => {
        window.location.href = "/login.html";
      }, 500);
      return;
    }

    const modal = window.UI.openModal({
      title: `This is mine — Claim: ${itemName}`,
      bodyHtml: `
        <p style="color:var(--text-secondary);font-size:0.9rem;margin-bottom:16px;">
          Provide details only the real owner would know. Max 3 attempts per item.
        </p>
        <form id="claimForm" novalidate>
          <div class="form-group">
            <label class="form-label" for="claimColor">Primary Color *</label>
            <input type="text" id="claimColor" class="form-control" placeholder="e.g. Matte Black with red stitching" required>
            <span class="field-error" id="claimColorError"></span>
          </div>
          <div class="form-group">
            <label class="form-label" for="claimBrand">Brand / Model</label>
            <input type="text" id="claimBrand" class="form-control" placeholder="e.g. Wildcraft, Apple, Casio">
          </div>
          <div class="form-group">
            <label class="form-label" for="claimUniqueMark">Description of Contents / Unique Marks *</label>
            <textarea id="claimUniqueMark" class="form-control" rows="2" placeholder="e.g. Library slip #442, cards inside, sticker, scratches, initials" required></textarea>
            <span class="field-error" id="claimUniqueMarkError"></span>
          </div>
          <div class="form-group">
            <label class="form-label" for="claimCash">Cash inside (INR — enter 0 if none)</label>
            <input type="number" id="claimCash" class="form-control" min="0" max="1000000" step="1" placeholder="e.g. 5000 (blind verification)">
            <span class="field-error" id="claimCashError"></span>
          </div>
          <div class="form-group">
            <label class="form-label" for="claimAdditional">When and Where Lost *</label>
            <textarea id="claimAdditional" class="form-control" rows="2" placeholder="e.g. Yesterday around 2 PM near 2nd floor reading table" required></textarea>
            <span class="field-error" id="claimAdditionalError"></span>
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label" for="claimProofFile">Optional Proof Upload (Bill/Photo, JPG/PNG/WEBP, max 5 MB)</label>
            <input type="file" id="claimProofFile" class="form-control" accept="image/jpeg,image/png,image/webp">
            <span class="field-error" id="claimProofError"></span>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="cancelClaimBtn">Cancel</button>
        <button type="button" class="btn btn-primary" id="submitClaimBtn">Submit Verification Claim</button>
      `,
    });

    modal.querySelector("#cancelClaimBtn").addEventListener("click", window.UI.closeModal);
    const submitBtn = modal.querySelector("#submitClaimBtn");

    submitBtn.addEventListener("click", async () => {
      const color = modal.querySelector("#claimColor").value.trim();
      const brand = modal.querySelector("#claimBrand").value.trim();
      const uniqueMark = modal.querySelector("#claimUniqueMark").value.trim();
      const claimedCashRaw = modal.querySelector("#claimCash").value.trim();
      const additionalDetails = modal.querySelector("#claimAdditional").value.trim();
      const proofInput = modal.querySelector("#claimProofFile");
      const proofFile = proofInput.files && proofInput.files[0] ? proofInput.files[0] : null;

      modal.querySelector("#claimColorError").textContent = "";
      modal.querySelector("#claimUniqueMarkError").textContent = "";
      modal.querySelector("#claimCashError").textContent = "";
      modal.querySelector("#claimAdditionalError").textContent = "";
      modal.querySelector("#claimProofError").textContent = "";

      let valid = true;
      if (color.length < 2) {
        modal.querySelector("#claimColorError").textContent = "Color is required for verification.";
        valid = false;
      }
      if (uniqueMark.length < 3) {
        modal.querySelector("#claimUniqueMarkError").textContent =
          "Provide at least 3 characters describing contents or unique marks.";
        valid = false;
      }
      if (claimedCashRaw !== "" && (Number.isNaN(Number(claimedCashRaw)) || Number(claimedCashRaw) < 0 || Number(claimedCashRaw) > 1000000)) {
        modal.querySelector("#claimCashError").textContent = "Enter a valid non-negative cash amount.";
        valid = false;
      }
      if (additionalDetails.length < 3) {
        modal.querySelector("#claimAdditionalError").textContent =
          "Provide at least 3 characters on when and where you lost it.";
        valid = false;
      }
      if (proofFile) {
        const allowed = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
        if (!allowed.includes(proofFile.type.toLowerCase())) {
          modal.querySelector("#claimProofError").textContent = "Only JPG, PNG, or WEBP files are allowed.";
          valid = false;
        } else if (proofFile.size > 5 * 1024 * 1024) {
          modal.querySelector("#claimProofError").textContent = "Proof image must be 5 MB or smaller.";
          valid = false;
        }
      }
      if (!valid) return;

      const fd = new FormData();
      fd.append("foundItemId", foundItemId);
      fd.append("color", color);
      fd.append("brand", brand);
      fd.append("uniqueMark", uniqueMark);
      if (claimedCashRaw !== "") fd.append("claimedCash", claimedCashRaw);
      fd.append("additionalDetails", additionalDetails);
      if (proofFile) fd.append("proofFile", proofFile);

      window.UI.setButtonLoading(submitBtn, true, "Submitting...");
      try {
        const res = await window.API.post("/claims", fd);
        window.UI.closeModal();
        window.UI.showToast(res.message || "Claim submitted!", "success");
        await fetchItems(false);
      } catch (err) {
        window.UI.showToast(err.message || "Unable to submit claim", "error");
      } finally {
        window.UI.setButtonLoading(submitBtn, false);
      }
    });
  }

  function debounce(fn, ms = 300) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), ms);
    };
  }

  const searchInput = document.getElementById("searchInput");
  const categoryFilter = document.getElementById("categoryFilter");
  const locationFilter = document.getElementById("locationFilter");
  const sortSelect = document.getElementById("sortSelect");
  const dateFrom = document.getElementById("dateFrom");
  const dateTo = document.getElementById("dateTo");

  searchInput.addEventListener(
    "input",
    debounce(() => {
      state.q = searchInput.value.trim();
      state.page = 1;
      fetchItems(false);
    }, 300)
  );

  [categoryFilter, locationFilter, sortSelect, dateFrom, dateTo].forEach((el) => {
    el.addEventListener("change", () => {
      state.category = categoryFilter.value;
      state.location = locationFilter.value;
      state.sort = sortSelect.value;
      state.dateFrom = dateFrom.value;
      state.dateTo = dateTo.value;
      state.page = 1;
      fetchItems(false);
    });
  });

  function resetFilters() {
    searchInput.value = "";
    categoryFilter.value = "";
    locationFilter.value = "";
    sortSelect.value = "newest";
    dateFrom.value = "";
    dateTo.value = "";
    state.q = "";
    state.category = "";
    state.location = "";
    state.sort = "newest";
    state.dateFrom = "";
    state.dateTo = "";
    state.page = 1;
    fetchItems(false);
  }

  document.getElementById("clearFiltersBtn").addEventListener("click", resetFilters);
  loadMoreBtn.addEventListener("click", () => {
    state.page += 1;
    fetchItems(true);
  });

  await fetchItems(false);

  const openType = urlParams.get("openType");
  const openId = urlParams.get("openId");
  if (openType && openId) {
    openItemDetail(openType, openId);
  }
})();
