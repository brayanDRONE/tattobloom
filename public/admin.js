const loginView = document.querySelector("#login-view");
const dashboardView = document.querySelector("#dashboard-view");
const loginForm = document.querySelector("#login-form");
const loginMessage = document.querySelector("#login-message");
const linkForm = document.querySelector("#link-form");
const linkMessage = document.querySelector("#link-message");
const createLinkButton = document.querySelector("#create-link");
const setupWarning = document.querySelector("#setup-warning");
const setupList = document.querySelector("#setup-list");

async function request(url, options) {
  const response = await fetch(url, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "No se pudo completar la solicitud.");
  return data;
}

function showLogin(message = "") {
  loginView.classList.remove("hidden");
  dashboardView.classList.add("hidden");
  loginMessage.textContent = message;
}

function setReadiness(config) {
  const labels = {
    adminPassword: "Contraseña de panel segura (mínimo 12 caracteres).",
    appSecret: "Secreto de aplicación aleatorio (mínimo 32 caracteres).",
    publicUrl: "URL pública configurada (HTTPS en producción).",
    services: "Servicios reales configurados.",
    linkExpiry: "Vencimiento de enlace entre 1 y 30 días.",
    legalApproval: "Confirmar en la configuración la aprobación de los textos de consentimiento y tratamiento de datos.",
    email: "Resend y correo destinatario configurados.",
    brand: "Nombre de marca configurado."
  };
  const missing = Object.entries(config.readiness.checks).filter(([, ready]) => !ready);
  setupWarning.classList.toggle("hidden", missing.length === 0);
  setupList.replaceChildren(...missing.map(([key]) => {
    const item = document.createElement("li");
    item.textContent = labels[key];
    return item;
  }));
  createLinkButton.disabled = missing.length > 0;
}

async function loadDashboard() {
  try {
    const config = await request("/api/admin/config");
    loginView.classList.add("hidden");
    dashboardView.classList.remove("hidden");
    document.querySelector("#expiry-days").textContent = `${config.ttlDays} ${config.ttlDays === 1 ? "día" : "días"}`;
    const serviceSelect = document.querySelector("#service");
    serviceSelect.replaceChildren(...config.services.map((service) => {
      const option = document.createElement("option");
      option.value = service;
      option.textContent = service;
      return option;
    }));
    setReadiness(config);
  } catch (error) {
    if (error.message.includes("Inicia sesión")) return showLogin();
    showLogin(error.message);
  }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginMessage.textContent = "";
  const password = new FormData(loginForm).get("password");
  try {
    await request("/api/admin/login", { method: "POST", body: JSON.stringify({ password }) });
    loginForm.reset();
    await loadDashboard();
  } catch (error) {
    loginMessage.textContent = error.message;
  }
});

linkForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  linkMessage.textContent = "";
  createLinkButton.disabled = true;
  document.querySelector("#created-link").classList.add("hidden");
  try {
    const data = await request("/api/admin/links", {
      method: "POST",
      body: JSON.stringify({
        clientName: document.querySelector("#client-name").value,
        service: document.querySelector("#service").value
      })
    });
    const output = document.querySelector("#link-output");
    output.href = data.url;
    output.textContent = data.url;
    document.querySelector("#created-link").classList.remove("hidden");
  } catch (error) {
    linkMessage.textContent = error.message;
  } finally {
    createLinkButton.disabled = false;
  }
});

document.querySelector("#copy-link").addEventListener("click", async () => {
  const button = document.querySelector("#copy-link");
  try {
    await navigator.clipboard.writeText(document.querySelector("#link-output").href);
    button.textContent = "Enlace copiado";
  } catch {
    button.textContent = "Selecciona y copia el enlace";
  }
});

document.querySelector("#logout-button").addEventListener("click", async () => {
  try {
    await request("/api/admin/logout", { method: "POST", body: "{}" });
    showLogin();
  } catch (error) {
    linkMessage.textContent = error.message;
  }
});

loadDashboard();
