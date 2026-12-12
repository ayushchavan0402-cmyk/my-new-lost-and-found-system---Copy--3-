(function (window) {
  const TOKEN_KEY = "lf_token";
  const USER_KEY = "lf_user";

  function getToken() {
    return localStorage.getItem(TOKEN_KEY);
  }

  function getStoredUser() {
    try {
      const raw = localStorage.getItem(USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function setAuth(token, user) {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
  }

  function clearAuth() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  }

  /**
   * Verify session with backend /api/auth/profile.
   * Redirects to login.html if unauthenticated or unauthorized.
   */
  async function requireAuth(allowedRoles = null) {
    const token = getToken();
    if (!token) {
      window.location.href = "/login.html";
      return null;
    }

    try {
      const res = await window.API.get("/auth/profile");
      const user = res.data.user;
      setAuth(token, user);

      if (allowedRoles && allowedRoles.length) {
        const normalizedAllowed = allowedRoles.map((r) => String(r).toLowerCase());
        const userRole = String(user.role || "").toLowerCase();
        if (!normalizedAllowed.includes(userRole)) {
          window.UI.showToast("Access denied: insufficient permissions.", "error");
          window.location.href = userRole === "admin" ? "/admin.html" : "/dashboard.html";
          return null;
        }
      }

      const path = window.location.pathname;
      if (user.mustChangePassword && !path.endsWith("/change-password.html")) {
        window.location.href = "/change-password.html";
        return null;
      }

      return user;
    } catch (err) {
      const isAuthFailure = err && (err.status === 401 || err.status === 403);
      const cached = getStoredUser();
      if (!isAuthFailure && cached && (err?.isTimeout || !err?.status || err?.status >= 500)) {
        if (window.UI) {
          window.UI.showToast(err.message || "Server unreachable; using cached session.", "warning");
        }
        return cached;
      }
      clearAuth();
      window.location.href = "/login.html";
      return null;
    }
  }

  /**
   * Optional session fetch for public pages (index, search).
   */
  async function fetchOptionalUser() {
    const token = getToken();
    if (!token) return null;
    try {
      const res = await window.API.get("/auth/profile");
      const user = res.data.user;
      setAuth(token, user);
      return user;
    } catch {
      clearAuth();
      return null;
    }
  }

  async function redirectIfAuthenticated() {
    const token = getToken();
    if (!token) return false;
    try {
      const res = await window.API.get("/auth/profile");
      const user = res.data.user;
      setAuth(token, user);
      if (user.mustChangePassword) {
        window.location.href = "/change-password.html";
        return true;
      }
      const userRole = String(user.role || "").toLowerCase();
      window.location.href = userRole === "admin" ? "/admin.html" : "/dashboard.html";
      return true;
    } catch {
      clearAuth();
      return false;
    }
  }

  async function logout() {
    try {
      if (getToken()) {
        await window.API.post("/auth/logout", {});
      }
    } catch {
      // Proceed with local cleanup regardless
    }
    clearAuth();
    window.location.href = "/login.html";
  }

  function openChangePasswordModal({ onSuccess } = {}) {
    if (!window.UI) return;
    const currentUser = getStoredUser();
    const modal = window.UI.openModal({
      title: "Change Password",
      bodyHtml: `
        <p style="color:var(--text-secondary);font-size:0.9rem;margin-bottom:14px;">
          ${
            currentUser?.mustChangePassword
              ? "Replace the default password (<code>1234</code>) with a personal password of at least 6 characters."
              : "Update your account password. Choose at least 6 characters."
          }
        </p>
        <form id="changePasswordForm" novalidate>
          <div class="form-group">
            <label class="form-label" for="cpCurrent">Current Password *</label>
            <input type="password" id="cpCurrent" class="form-control" placeholder="${currentUser?.mustChangePassword ? "Default: 1234" : "Enter current password"}" autocomplete="current-password" required>
            <span class="field-error" id="cpCurrentError"></span>
          </div>
          <div class="form-group">
            <label class="form-label" for="cpNew">New Password *</label>
            <input type="password" id="cpNew" class="form-control" placeholder="Minimum 6 characters" autocomplete="new-password" required>
            <span class="field-error" id="cpNewError"></span>
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label" for="cpConfirm">Confirm New Password *</label>
            <input type="password" id="cpConfirm" class="form-control" placeholder="Re-enter new password" autocomplete="new-password" required>
            <span class="field-error" id="cpConfirmError"></span>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="cpCancelBtn">Cancel</button>
        <button type="button" class="btn btn-primary" id="cpSaveBtn">Update Password</button>
      `,
    });

    modal.querySelector("#cpCancelBtn").addEventListener("click", window.UI.closeModal);
    const saveBtn = modal.querySelector("#cpSaveBtn");
    const submitChange = async () => {
      const currentPassword = modal.querySelector("#cpCurrent").value;
      const newPassword = modal.querySelector("#cpNew").value;
      const confirmPassword = modal.querySelector("#cpConfirm").value;

      modal.querySelector("#cpCurrentError").textContent = "";
      modal.querySelector("#cpNewError").textContent = "";
      modal.querySelector("#cpConfirmError").textContent = "";

      let valid = true;
      if (!currentPassword) {
        modal.querySelector("#cpCurrentError").textContent = "Current password is required.";
        valid = false;
      }
      if (newPassword.length < 6) {
        modal.querySelector("#cpNewError").textContent = "New password must be at least 6 characters.";
        valid = false;
      }
      if (confirmPassword !== newPassword) {
        modal.querySelector("#cpConfirmError").textContent = "Passwords do not match.";
        valid = false;
      }
      if (!valid) return;

      window.UI.setButtonLoading(saveBtn, true, "Updating...");
      try {
        const res = await window.API.post("/auth/change-password", {
          currentPassword,
          newPassword,
        });
        if (res.data?.user) {
          setAuth(getToken(), res.data.user);
        }
        window.UI.closeModal();
        window.UI.showToast("Password updated successfully!", "success");
        if (typeof onSuccess === "function") onSuccess(res.data?.user);
      } catch (err) {
        window.UI.showToast(err.message || "Failed to update password", "error");
      } finally {
        window.UI.setButtonLoading(saveBtn, false);
      }
    };

    saveBtn.addEventListener("click", submitChange);
    modal.querySelector("#changePasswordForm").addEventListener("submit", (e) => {
      e.preventDefault();
      submitChange();
    });
  }

  window.Auth = {
    getToken,
    getStoredUser,
    setAuth,
    clearAuth,
    requireAuth,
    fetchOptionalUser,
    redirectIfAuthenticated,
    logout,
    openChangePasswordModal,
  };
})(window);
