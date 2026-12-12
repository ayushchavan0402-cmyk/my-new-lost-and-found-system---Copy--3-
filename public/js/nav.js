(function (window) {
  function isActive(pageName) {
    const path = window.location.pathname;
    if (pageName === "index.html" && (path === "/" || path.endsWith("/index.html"))) {
      return "active";
    }
    return path.endsWith(`/${pageName}`) ? "active" : "";
  }

  function renderNavbar(user) {
    const navRoot = document.getElementById("app-navbar");
    if (!navRoot) return;

    const { escapeHtml } = window.UI;
    const isLoggedIn = Boolean(user);
    const isAdmin = isLoggedIn && String(user.role || "").toLowerCase() === "admin";

    const linksHtml = isLoggedIn
      ? isAdmin
        ? `
        <a href="/admin.html" class="nav-link ${isActive("admin.html")}">Admin Desk</a>
        <a href="/audit-log.html" class="nav-link ${isActive("audit-log.html")}">Audit Log</a>
        <a href="/search.html" class="nav-link ${isActive("search.html")}">Browse Items</a>
      `
        : `
        <a href="/dashboard.html" class="nav-link ${isActive("dashboard.html")}">Dashboard</a>
        <a href="/search.html" class="nav-link ${isActive("search.html")}">Browse Items</a>
        <a href="/lost.html" class="nav-link ${isActive("lost.html")}">Report Lost</a>
        <a href="/found.html" class="nav-link ${isActive("found.html")}">Report Found</a>
        <a href="/my-reports.html" class="nav-link ${isActive("my-reports.html")}">My Reports</a>
      `
      : `
        <a href="/index.html" class="nav-link ${isActive("index.html")}">Home</a>
        <a href="/search.html" class="nav-link ${isActive("search.html")}">Browse Items</a>
        <a href="/login.html" class="nav-link ${isActive("login.html")}">Login</a>
      `;

    const initial = user?.name ? user.name.trim().charAt(0).toUpperCase() : "U";

    const actionsHtml = isLoggedIn
      ? `
        <div class="notif-wrapper">
          <button type="button" class="icon-btn" id="notif-bell-btn" aria-label="Notifications" aria-expanded="false">
            🔔
            <span class="notif-badge" id="notif-unread-badge" style="display:none;">0</span>
          </button>
          <div class="notif-dropdown" id="notif-dropdown" role="region" aria-label="Notifications">
            <div class="notif-header">
              <span>Notifications</span>
              <button type="button" class="btn btn-ghost btn-sm" id="notif-read-all-btn">Mark all read</button>
            </div>
            <div class="notif-list" id="notif-list">
              <div style="padding:20px;text-align:center;color:var(--text-muted);font-size:0.88rem;">Loading...</div>
            </div>
          </div>
        </div>
        <button type="button" class="icon-btn" data-theme-toggle aria-label="Toggle dark mode"></button>
        <div class="user-pill" title="${escapeHtml(user.email || user.prn)}">
          <span class="user-avatar">${escapeHtml(initial)}</span>
          <span class="user-pill-name">${escapeHtml(user.name)}</span>
          <span class="role-chip">${escapeHtml(user.role)}</span>
        </div>
        <a href="/change-password.html" class="btn btn-outline btn-sm" id="nav-change-password-link">Change Password</a>
        <button type="button" class="btn btn-outline btn-sm" id="nav-logout-btn">Logout</button>
      `
      : `
        <button type="button" class="icon-btn" data-theme-toggle aria-label="Toggle dark mode"></button>
        <a href="/register.html" class="btn btn-primary btn-sm">Get Started</a>
      `;

    navRoot.innerHTML = `
      <header class="navbar">
        <div class="container navbar-inner">
          <a href="${isLoggedIn ? (isAdmin ? "/admin.html" : "/dashboard.html") : "/index.html"}" class="brand">
            <span class="brand-mark">🎒</span>
            <span>CampusFind</span>
          </a>
          <nav class="nav-links" aria-label="Primary navigation">
            ${linksHtml}
          </nav>
          <div class="nav-actions">
            ${actionsHtml}
          </div>
        </div>
      </header>
      ${
        isLoggedIn
          ? isAdmin
            ? `
        <nav class="mobile-bottom-nav" aria-label="Mobile navigation">
          <a href="/admin.html" class="mobile-nav-item ${isActive("admin.html")}">
            <span class="mobile-nav-icon">🛡️</span><span>Admin</span>
          </a>
          <a href="/audit-log.html" class="mobile-nav-item ${isActive("audit-log.html")}">
            <span class="mobile-nav-icon">📜</span><span>Audit</span>
          </a>
          <a href="/search.html" class="mobile-nav-item ${isActive("search.html")}">
            <span class="mobile-nav-icon">🔍</span><span>Browse</span>
          </a>
          <a href="/change-password.html" class="mobile-nav-item ${isActive("change-password.html")}">
            <span class="mobile-nav-icon">🔑</span><span>Password</span>
          </a>
        </nav>
      `
            : `
        <nav class="mobile-bottom-nav" aria-label="Mobile navigation">
          <a href="/dashboard.html" class="mobile-nav-item ${isActive("dashboard.html")}">
            <span class="mobile-nav-icon">🏠</span><span>Home</span>
          </a>
          <a href="/search.html" class="mobile-nav-item ${isActive("search.html")}">
            <span class="mobile-nav-icon">🔍</span><span>Browse</span>
          </a>
          <a href="/lost.html" class="mobile-nav-item ${isActive("lost.html")}">
            <span class="mobile-nav-icon">📦</span><span>Lost</span>
          </a>
          <a href="/found.html" class="mobile-nav-item ${isActive("found.html")}">
            <span class="mobile-nav-icon">🎁</span><span>Found</span>
          </a>
          <a href="/my-reports.html" class="mobile-nav-item ${isActive("my-reports.html")}">
            <span class="mobile-nav-icon">📋</span><span>Reports</span>
          </a>
        </nav>
      `
          : ""
      }
    `;

    if (isLoggedIn) {
      document.body.classList.add("has-app-nav");
    }

    navRoot.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
      btn.addEventListener("click", window.UI.toggleTheme);
    });
    window.UI.initTheme();

    const logoutBtn = document.getElementById("nav-logout-btn");
    if (logoutBtn) {
      logoutBtn.addEventListener("click", window.Auth.logout);
    }

    if (isLoggedIn) {
      initNotificationBell();
    }
  }

  async function initNotificationBell() {
    const bellBtn = document.getElementById("notif-bell-btn");
    const dropdown = document.getElementById("notif-dropdown");
    const readAllBtn = document.getElementById("notif-read-all-btn");

    if (!bellBtn || !dropdown) return;

    await loadNotifications();

    bellBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const willOpen = !dropdown.classList.contains("open");
      dropdown.classList.toggle("open", willOpen);
      bellBtn.setAttribute("aria-expanded", String(willOpen));
      if (willOpen) {
        await loadNotifications();
      }
    });

    document.addEventListener("click", (e) => {
      if (!dropdown.contains(e.target) && !bellBtn.contains(e.target)) {
        dropdown.classList.remove("open");
        bellBtn.setAttribute("aria-expanded", "false");
      }
    });

    if (readAllBtn) {
      readAllBtn.addEventListener("click", async () => {
        try {
          await window.API.patch("/notifications/read-all", {});
          await loadNotifications();
          window.UI.showToast("All notifications marked as read.", "success");
        } catch (err) {
          window.UI.showToast(err.message, "error");
        }
      });
    }
  }

  async function loadNotifications() {
    const badge = document.getElementById("notif-unread-badge");
    const list = document.getElementById("notif-list");
    if (!badge || !list) return;

    try {
      const res = await window.API.get("/notifications");
      const { notifications = [], unreadCount = 0 } = res.data || {};

      if (unreadCount > 0) {
        badge.textContent = unreadCount > 99 ? "99+" : String(unreadCount);
        badge.style.display = "flex";
      } else {
        badge.style.display = "none";
      }

      if (!notifications.length) {
        list.innerHTML = `<div style="padding:24px;text-align:center;color:var(--text-muted);font-size:0.88rem;">You're all caught up! 🎉</div>`;
        return;
      }

      const typeIcons = {
        claim_submitted: "📝",
        claim_approved: "✅",
        claim_rejected: "❌",
        admin_question: "❓",
        claim_reply: "💬",
        item_collected: "🤝",
        item_returned: "🎉",
        receipt_confirmed: "🧾",
        dropoff_reminder: "⏰",
        dropoff_overdue: "🚨",
        reward_earned: "🏅",
        possible_match: "✨",
        item_archived: "🗄️",
        discrepancy_clarification: "⚠️",
        handover_disputed: "🚨",
        system: "ℹ️",
      };

      list.innerHTML = notifications
        .map(
          (n) => `
          <div class="notif-item ${n.isRead ? "" : "unread"}" data-id="${window.UI.escapeHtml(n._id)}" data-link="${window.UI.escapeHtml(n.link || "/dashboard.html")}">
            <span class="notif-dot"></span>
            <span style="font-size:1.1rem;">${typeIcons[n.type] || "🔔"}</span>
            <div style="flex:1;min-width:0;">
              <div style="font-weight:600;font-size:0.85rem;">${window.UI.escapeHtml(n.title)}</div>
              <div style="font-size:0.8rem;color:var(--text-secondary);margin-top:2px;">${window.UI.escapeHtml(n.message)}</div>
              <div style="font-size:0.72rem;color:var(--text-muted);margin-top:4px;">${window.UI.timeAgo(n.createdAt)}</div>
            </div>
          </div>
        `
        )
        .join("");

      list.querySelectorAll(".notif-item").forEach((item) => {
        item.addEventListener("click", async () => {
          const id = item.dataset.id;
          const link = item.dataset.link;
          try {
            await window.API.patch(`/notifications/${id}/read`, {});
          } catch {
            // Ignore read failure on navigation
          }
          window.location.href = link;
        });
      });
    } catch {
      // Notifications endpoint might not be mounted yet during early phases
    }
  }

  window.Nav = {
    renderNavbar,
    loadNotifications,
  };
})(window);
