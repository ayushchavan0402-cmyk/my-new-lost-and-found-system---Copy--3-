(async function () {
  const user = await window.Auth.fetchOptionalUser();
  window.Nav.renderNavbar(user);

  const carousel = document.getElementById("recent-found-carousel");

  async function loadStats() {
    try {
      const statsRes = await window.API.get("/items/stats");
      const s = statsRes.data || {};
      window.UI.animateCounter(document.getElementById("stat-lost"), s.totalLost || 0);
      window.UI.animateCounter(document.getElementById("stat-found"), s.totalFound || 0);
      window.UI.animateCounter(document.getElementById("stat-returned"), s.returnedCount || 0);
    } catch {
      // Leave 0 gracefully if unreachable
    }
  }

  async function loadRecentFound() {
    try {
      const res = await window.API.get("/items?type=found&limit=6&sort=newest");
      const items = res.data?.items || [];
      if (!items.length) {
        carousel.innerHTML = `
          <div class="empty-state" style="grid-column:1/-1;width:100%;">
            <div class="empty-state-icon">🎁</div>
            <h3>No Found Items Yet</h3>
            <p>Found something on campus? Be the first to log it and help a fellow student.</p>
            <a href="/found.html" class="btn btn-primary">Report Found Item</a>
          </div>
        `;
      } else {
        carousel.innerHTML = items
          .map(
            (item) => `
            <article class="item-card">
              <div class="item-card-media">
                <img src="${window.UI.escapeHtml(window.UI.itemImageUrl(item.image))}" alt="${window.UI.escapeHtml(item.itemName)}" class="${item.blurPhoto ? "img-blurred" : ""}">
                <div class="item-card-badge">${window.UI.statusBadge(item.status)}</div>
              </div>
              <div class="item-card-body">
                <h3 style="font-size:1.05rem;">${window.UI.escapeHtml(item.itemName)}</h3>
                <div class="item-meta">
                  <span>🏷️ ${window.UI.escapeHtml(item.category)}</span>
                  <span>📍 ${window.UI.escapeHtml(item.location)}</span>
                  <span>📅 ${window.UI.formatDate(item.dateFound)}</span>
                </div>
                <p style="font-size:0.86rem;color:var(--text-secondary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">
                  ${window.UI.escapeHtml(item.description)}
                </p>
                <div style="margin-top:auto;padding-top:10px;">
                  <a href="/search.html?openType=found&openId=${window.UI.escapeHtml(item._id)}" class="btn btn-outline btn-sm btn-block">
                    Inspect & Claim →
                  </a>
                </div>
              </div>
            </article>
          `
          )
          .join("");
      }
    } catch (err) {
      carousel.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1;width:100%;">
          <h3>Unable to load recent items</h3>
          <p>${window.UI.escapeHtml(err.message || "Please try again.")}</p>
          <button type="button" class="btn btn-primary btn-sm" id="retryIndexItemsBtn">Retry</button>
        </div>
      `;
      const retryBtn = document.getElementById("retryIndexItemsBtn");
      if (retryBtn) retryBtn.addEventListener("click", loadRecentFound);
    }
  }

  await Promise.allSettled([loadStats(), loadRecentFound()]);

  const prevBtn = document.getElementById("carousel-prev");
  const nextBtn = document.getElementById("carousel-next");
  if (prevBtn) {
    prevBtn.addEventListener("click", () => {
      carousel.scrollBy({ left: -320, behavior: "smooth" });
    });
  }
  if (nextBtn) {
    nextBtn.addEventListener("click", () => {
      carousel.scrollBy({ left: 320, behavior: "smooth" });
    });
  }
})();
