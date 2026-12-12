(function (window) {
  const API_BASE = "/api";

  function getToken() {
    return localStorage.getItem("lf_token");
  }

  /**
   * Wrapper around fetch for consistent auth headers, 8s timeout, and JSON parsing.
   */
  async function apiFetch(endpoint, options = {}) {
    const token = getToken();
    const headers = new Headers(options.headers || {});
    const isFormData = options.body instanceof FormData;
    const timeoutMs = typeof options.timeoutMs === "number" ? options.timeoutMs : 8000;

    if (!isFormData && options.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    if (token && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${token}`);
    }

    const controller = new AbortController();
    const externalSignal = options.signal;
    let onExternalAbort = null;
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        onExternalAbort = () => controller.abort();
        externalSignal.addEventListener("abort", onExternalAbort, { once: true });
      }
    }

    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let response;
    try {
      const fetchOptions = { ...options, headers, signal: controller.signal };
      delete fetchOptions.timeoutMs;
      response = await fetch(`${API_BASE}${endpoint}`, fetchOptions);
    } catch (err) {
      if (err && err.name === "AbortError") {
        const timeoutErr = new Error("Request timed out after 8 seconds. Please try again.");
        timeoutErr.isTimeout = true;
        throw timeoutErr;
      }
      throw new Error(err?.message || "Network error. Please check your connection.");
    } finally {
      clearTimeout(timer);
      if (externalSignal && onExternalAbort) {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
    }

    let payload = null;
    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      payload = await response.json();
    } else {
      const text = await response.text();
      payload = { success: response.ok, message: text || response.statusText };
    }

    if (!response.ok) {
      const error = new Error(payload?.message || "Request failed");
      error.status = response.status;
      error.errors = payload?.errors || [];
      error.payload = payload;
      throw error;
    }

    return payload;
  }

  window.API = {
    fetch: apiFetch,
    get: (endpoint) => apiFetch(endpoint, { method: "GET" }),
    post: (endpoint, body) =>
      apiFetch(endpoint, {
        method: "POST",
        body: body instanceof FormData ? body : JSON.stringify(body),
      }),
    put: (endpoint, body) =>
      apiFetch(endpoint, {
        method: "PUT",
        body: body instanceof FormData ? body : JSON.stringify(body),
      }),
    patch: (endpoint, body) =>
      apiFetch(endpoint, {
        method: "PATCH",
        body: body instanceof FormData ? body : JSON.stringify(body || {}),
      }),
    del: (endpoint) => apiFetch(endpoint, { method: "DELETE" }),
  };
})(window);
