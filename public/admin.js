const loginView = document.querySelector("#login-view");
const dashboardView = document.querySelector("#dashboard-view");
const loginForm = document.querySelector("#login-form");
const loginMessage = document.querySelector("#login-message");
const linkForm = document.querySelector("#link-form");
const linkMessage = document.querySelector("#link-message");
const createLinkButton = document.querySelector("#create-link");
const setupWarning = document.querySelector("#setup-warning");
const setupList = document.querySelector("#setup-list");
const createdLink = document.querySelector("#created-link");
const output = document.querySelector("#link-output");
const copyButton = document.querySelector("#copy-link");
const whatsappLink = document.querySelector("#share-whatsapp");
const adminVideo = document.querySelector("#admin-video");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let ready = false;

async function updateBackground() {
  if (reducedMotion.matches) {
    adminVideo.pause();
    return;
  }
  try {
    await adminVideo.play();
  } catch {
    console.warn("No se pudo reproducir el video de fondo.");
  }
}

reducedMotion.addEventListener("change", updateBackground);
updateBackground();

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
  linkForm.reset();
  linkMessage.textContent = "";
  createdLink.classList.add("hidden");
  output.removeAttribute("href");
  output.textContent = "";
  whatsappLink.removeAttribute("href");
}

function setReadiness(config) {
  const labels = {
    adminPassword: "Contraseña de panel segura (mínimo 12 caracteres).",
    appSecret: "Secreto de aplicación aleatorio (mínimo 32 caracteres).",
    publicUrl: "URL pública configurada (HTTPS en producción).",
    storage: "Upstash Redis configurado para conservar enlaces.",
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
  ready = missing.length === 0;
  createLinkButton.disabled = !ready;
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

linkForm.addEventListener("input", () => {
  createdLink.classList.add("hidden");
});

linkForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  linkMessage.textContent = "";
  const details = {
    clientName: document.querySelector("#client-name").value,
    clientRut: document.querySelector("#client-rut").value,
    clientPhone: document.querySelector("#client-phone").value,
    service: document.querySelector("#service").value
  };
  const fields = linkForm.querySelectorAll("input, select");
  fields.forEach((field) => { field.disabled = true; });
  createLinkButton.disabled = true;
  createdLink.classList.add("hidden");
  copyButton.textContent = "Copiar enlace";
  try {
    const data = await request("/api/admin/links", {
      method: "POST",
      body: JSON.stringify(details)
    });
    output.href = data.url;
    output.textContent = data.url;
    const message = `Hola, te comparto el enlace para completar tu formulario: ${data.url}`;
    whatsappLink.href = `https://wa.me/${data.whatsappNumber}?text=${encodeURIComponent(message)}`;
    createdLink.classList.remove("hidden");
  } catch (error) {
    linkMessage.textContent = error.message;
  } finally {
    fields.forEach((field) => { field.disabled = false; });
    createLinkButton.disabled = !ready;
  }
});

copyButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(output.href);
    copyButton.textContent = "Enlace copiado";
  } catch {
    copyButton.textContent = "Selecciona y copia el enlace";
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
