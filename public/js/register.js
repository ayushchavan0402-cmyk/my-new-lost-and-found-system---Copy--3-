(async function () {
  document.querySelectorAll("[data-theme-toggle]").forEach((b) =>
    b.addEventListener("click", window.UI.toggleTheme)
  );

  await window.Auth.redirectIfAuthenticated();

  const form = document.getElementById("registerForm");
  const registerBtn = document.getElementById("registerBtn");

  function setErr(id, msg) {
    const el = document.getElementById(id + "Error");
    const input = document.getElementById(id);
    if (el) el.textContent = msg;
    if (input) input.classList.toggle("is-invalid", Boolean(msg));
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    ["prn", "name", "email", "phone", "department", "year"].forEach((id) => setErr(id, ""));

    const payload = {
      prn: document.getElementById("prn").value.trim(),
      name: document.getElementById("name").value.trim(),
      email: document.getElementById("email").value.trim(),
      phone: document.getElementById("phone").value.trim(),
      department: document.getElementById("department").value.trim(),
      year: document.getElementById("year").value,
    };

    let valid = true;
    if (payload.prn.length < 3) { setErr("prn", "Enter a valid PRN number (min 3 characters)."); valid = false; }
    if (payload.name.length < 2) { setErr("name", "Enter your full name."); valid = false; }
    if (payload.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) {
      setErr("email", "Enter a valid email address.");
      valid = false;
    }
    if (payload.phone && !/^[0-9+\-\s()]{7,18}$/.test(payload.phone)) {
      setErr("phone", "Enter a valid phone number.");
      valid = false;
    }

    if (!valid) return;

    window.UI.setButtonLoading(registerBtn, true, "Creating account...");
    try {
      const res = await window.API.post("/auth/register", payload);
      window.Auth.setAuth(res.data.token, res.data.user);
      window.UI.showToast("Account created! Please change your default password.", "success");
      setTimeout(() => {
        window.location.href = "/change-password.html";
      }, 450);
    } catch (err) {
      window.UI.setButtonLoading(registerBtn, false);
      if (err.errors && err.errors.length) {
        err.errors.forEach((fe) => setErr(fe.field, fe.message));
      }
      window.UI.showToast(err.message || "Registration failed", "error");
    }
  });
})();
