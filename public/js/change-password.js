(async function () {
  const user = await window.Auth.requireAuth();
  if (!user) return;
  window.Nav.renderNavbar(user);

  const isAdmin = String(user.role || "").toLowerCase() === "admin";
  const homeUrl = isAdmin ? "/admin.html" : "/dashboard.html";
  const cancelBtn = document.getElementById("cancelBackBtn");
  const forcedNotice = document.getElementById("cpForcedNotice");
  const subtitle = document.getElementById("cpSubtitle");

  if (cancelBtn) {
    cancelBtn.href = homeUrl;
    if (user.mustChangePassword) {
      cancelBtn.style.display = "none";
    }
  }
  if (user.mustChangePassword && forcedNotice) {
    forcedNotice.style.display = "block";
    subtitle.textContent = `Welcome ${user.name} (${user.prn}). Please replace the default password to continue.`;
  } else {
    subtitle.textContent = `Signed in as ${user.name} (${user.prn}).`;
  }

  function setErr(id, msg) {
    const el = document.getElementById(id + "Error");
    const input = document.getElementById(id);
    if (el) el.textContent = msg;
    if (input) input.classList.toggle("is-invalid", Boolean(msg));
  }

  const form = document.getElementById("changePasswordPageForm");
  const saveBtn = document.getElementById("savePasswordBtn");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    ["currentPassword", "newPassword", "confirmPassword"].forEach((id) => setErr(id, ""));

    const currentPassword = document.getElementById("currentPassword").value;
    const newPassword = document.getElementById("newPassword").value;
    const confirmPassword = document.getElementById("confirmPassword").value;

    let valid = true;
    if (!currentPassword) {
      setErr("currentPassword", "Current password is required.");
      valid = false;
    }
    if (newPassword.length < 6) {
      setErr("newPassword", "New password must be at least 6 characters.");
      valid = false;
    }
    if (newPassword === currentPassword) {
      setErr("newPassword", "New password must differ from current password.");
      valid = false;
    }
    if (confirmPassword !== newPassword) {
      setErr("confirmPassword", "Passwords do not match.");
      valid = false;
    }
    if (!valid) return;

    window.UI.setButtonLoading(saveBtn, true, "Updating password...");
    try {
      const res = await window.API.post("/auth/change-password", {
        currentPassword,
        newPassword,
      });
      if (res.data?.user) {
        window.Auth.setAuth(window.Auth.getToken(), res.data.user);
      }
      window.UI.showToast("Password updated! Redirecting...", "success");
      setTimeout(() => {
        window.location.href = homeUrl;
      }, 450);
    } catch (err) {
      window.UI.setButtonLoading(saveBtn, false);
      window.UI.showToast(err.message || "Failed to update password", "error");
    }
  });
})();
