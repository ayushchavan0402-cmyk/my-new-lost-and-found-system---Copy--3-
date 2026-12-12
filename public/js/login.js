(async function () {
  document.querySelectorAll("[data-theme-toggle]").forEach((b) =>
    b.addEventListener("click", window.UI.toggleTheme)
  );

  await window.Auth.redirectIfAuthenticated();

  const passwordInput = document.getElementById("password");
  const toggleBtn = document.getElementById("togglePassword");
  toggleBtn.addEventListener("click", () => {
    const isHidden = passwordInput.type === "password";
    passwordInput.type = isHidden ? "text" : "password";
    toggleBtn.textContent = isHidden ? "🙈" : "👁️";
    toggleBtn.setAttribute("aria-label", isHidden ? "Hide password" : "Show password");
  });

  const form = document.getElementById("loginForm");
  const loginBtn = document.getElementById("loginBtn");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const prn = document.getElementById("prn").value.trim();
    const password = passwordInput.value;

    document.getElementById("prnError").textContent = "";
    document.getElementById("passwordError").textContent = "";

    let valid = true;
    if (!prn) {
      document.getElementById("prnError").textContent = "PRN Number is required.";
      valid = false;
    }
    if (!password) {
      document.getElementById("passwordError").textContent = "Password is required.";
      valid = false;
    }
    if (!valid) return;

    window.UI.setButtonLoading(loginBtn, true, "Signing in...");
    try {
      const res = await window.API.post("/auth/login", { prn, password });
      const { token, user } = res.data;
      window.Auth.setAuth(token, user);
      window.UI.showToast(`Welcome back, ${user.name}!`, "success");
      const userRole = String(user.role || "").toLowerCase();
      let targetUrl = userRole === "admin" ? "/admin.html" : "/dashboard.html";
      if (user.mustChangePassword) {
        targetUrl = "/change-password.html";
      }
      setTimeout(() => {
        window.location.href = targetUrl;
      }, 350);
    } catch (err) {
      window.UI.setButtonLoading(loginBtn, false);
      window.UI.showToast(err.message || "Invalid credentials", "error");
    }
  });
})();
