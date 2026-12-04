require("dotenv").config();

const crypto = require("node:crypto");
const path = require("node:path");
const express = require("express");
const helmet = require("helmet");
const nodemailer = require("nodemailer");
const { Redis } = require("@upstash/redis");
const PDFDocument = require("pdfkit");
const { introduction, sections, consentSections, privacySection, consentAcceptance, privacyAcceptance, registrationText } = require("./intake");

const app = express();
const port = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === "production";
const root = __dirname;
const services = ["tatto"];
const redis = process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
  ? new Redis({
      url: process.env.UPSTASH_REDIS_REST_URL,
      token: process.env.UPSTASH_REDIS_REST_TOKEN
    })
  : null;
const consentVersion = `tb-${crypto.createHash("sha256")
  .update(JSON.stringify({ introduction, consentSections, privacySection, consentAcceptance, privacyAcceptance, registrationText }))
  .digest("hex").slice(0, 16)}`;
const ttlDays = Number(process.env.LINK_TTL_DAYS || 7);
const tokens = new Map();
const loginAttempts = new Map();

const configuredUrl = (() => {
  try {
    const url = new URL(process.env.PUBLIC_BASE_URL || "");
    if (url.protocol !== "https:" && !(url.protocol === "http:" && !isProduction)) return null;
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    return url.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
})();

function isSet(value) {
  return Boolean(value && !value.startsWith("CAMBIAR_") && !value.startsWith("PENDIENTE:"));
}

function emailChecks() {
  const smtpPort = Number(process.env.SMTP_PORT);
  return {
    SMTP_HOST: Boolean(process.env.SMTP_HOST),
    SMTP_PORT: Number.isInteger(smtpPort) && smtpPort > 0,
    SMTP_USER: Boolean(process.env.SMTP_USER),
    SMTP_PASS: Boolean(process.env.SMTP_PASS),
    EMAIL_FROM: Boolean(process.env.EMAIL_FROM),
    EMAIL_TO: Boolean(process.env.EMAIL_TO),
    SMTP_SECURE: process.env.SMTP_SECURE === "true" || process.env.SMTP_SECURE === "false"
  };
}

function readiness() {
  const checks = {
    adminPassword: isSet(process.env.ADMIN_PASSWORD) && process.env.ADMIN_PASSWORD.length >= 12,
    appSecret: isSet(process.env.APP_SECRET) && process.env.APP_SECRET.length >= 32,
    publicUrl: Boolean(configuredUrl),
    storage: !isProduction || Boolean(redis),
    services: services.length > 0 && services.every((service) => !service.startsWith("PENDIENTE:")),
    linkExpiry: Number.isInteger(ttlDays) && ttlDays >= 1 && ttlDays <= 30,
    legalApproval: process.env.LEGAL_TEXT_APPROVED === "true",
    email: Object.values(emailChecks()).every(Boolean),
    brand: isSet(process.env.BRAND_NAME)
  };
  if (isProduction && configuredUrl && new URL(configuredUrl).protocol !== "https:") {
    checks.publicUrl = false;
  }
  return { checks, ready: Object.values(checks).every(Boolean) };
}

function secret() {
  if (!isSet(process.env.APP_SECRET)) throw new Error("Missing application secret");
  return process.env.APP_SECRET;
}

function sign(value) {
  return crypto.createHmac("sha256", secret()).update(value).digest("base64url");
}

function safeEqual(a, b) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function readCookie(request, name) {
  const header = request.headers.cookie || "";
  const entry = header.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return entry ? decodeURIComponent(entry.slice(name.length + 1)) : "";
}

function adminSessionValid(request) {
  const value = readCookie(request, "admin_session");
  const separator = value.lastIndexOf(".");
  if (separator < 1) return false;
  const payload = value.slice(0, separator);
  const signature = value.slice(separator + 1);
  const [expiresAt, nonce] = payload.split(".");
  if (!expiresAt || !nonce || Number(expiresAt) < Date.now()) return false;
  try {
    return safeEqual(sign(payload), signature);
  } catch {
    return false;
  }
}

function requireAdmin(request, response, next) {
  if (!adminSessionValid(request)) {
    return response.status(401).json({ error: "Inicia sesión para continuar." });
  }
  next();
}

function findToken(request) {
  const rawToken = readCookie(request, "form_token");
  if (!rawToken) return null;
  const key = crypto.createHash("sha256").update(rawToken).digest("hex");
  return { key };
}

function stateKey(key) {
  return `tattobloom:${key}`;
}

function loginKey(ip) {
  const hash = crypto.createHash("sha256").update(ip).digest("hex");
  return stateKey(`login:${hash}`);
}

function requireStateStorage() {
  if (isProduction && !redis) {
    throw makeError("Configura Upstash Redis para habilitar el almacenamiento en Vercel.", 503);
  }
}

async function getToken(key) {
  requireStateStorage();
  return redis ? redis.get(stateKey(`token:${key}`)) : tokens.get(key) || null;
}

async function setToken(key, record) {
  requireStateStorage();
  if (redis) {
    const remainingSeconds = Math.max(1, Math.ceil((record.expiresAt - Date.now()) / 1000));
    await redis.set(stateKey(`token:${key}`), record, { ex: remainingSeconds + 24 * 60 * 60 });
    return;
  }
  tokens.set(key, record);
}

async function deleteToken(key) {
  requireStateStorage();
  if (redis) {
    await redis.del(stateKey(`token:${key}`));
    return;
  }
  tokens.delete(key);
}

async function getLoginAttempts(ip) {
  requireStateStorage();
  if (redis) return Number(await redis.get(loginKey(ip))) || 0;
  const attempts = loginAttempts.get(ip);
  if (!attempts || attempts.resetAt <= Date.now()) return 0;
  return attempts.count;
}

async function recordLoginFailure(ip) {
  requireStateStorage();
  if (redis) {
    const key = loginKey(ip);
    return redis.eval(
      "local count = redis.call('incr', KEYS[1]); if count == 1 then redis.call('expire', KEYS[1], ARGV[1]); end; return count",
      [key],
      [15 * 60]
    );
  }
  const now = Date.now();
  const attempts = loginAttempts.get(ip);
  const next = !attempts || attempts.resetAt <= now
    ? { count: 1, resetAt: now + 15 * 60 * 1000 }
    : { ...attempts, count: attempts.count + 1 };
  loginAttempts.set(ip, next);
  return next.count;
}

async function clearLoginAttempts(ip) {
  requireStateStorage();
  if (redis) {
    await redis.del(loginKey(ip));
    return;
  }
  loginAttempts.delete(ip);
}

async function claimSubmission(key, record) {
  requireStateStorage();
  if (redis) {
    const lockToken = crypto.randomBytes(16).toString("hex");
    const result = await redis.set(stateKey(`sending:${key}`), lockToken, { nx: true, ex: 120 });
    return result === "OK" ? lockToken : null;
  }
  if (record.sending) return null;
  record.sending = true;
  return "local";
}

async function releaseSubmission(key, record, lockToken) {
  if (redis) {
    await redis.eval(
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
      [stateKey(`sending:${key}`)],
      [lockToken]
    );
    return;
  }
  record.sending = false;
}

function expireOldTokens() {
  const retention = Date.now() - 24 * 60 * 60 * 1000;
  for (const [key, record] of tokens) {
    if (record.expiresAt < retention) tokens.delete(key);
  }
}

function makeError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function asyncRoute(handler) {
  return (request, response, next) => Promise.resolve(handler(request, response, next)).catch(next);
}

function normalizePhone(value) {
  if (!value) return "";
  if (value.length > 30 || !/^\+?[\d\s().-]+$/.test(value)) {
    throw makeError("Ingresa un teléfono válido con código de país.");
  }
  const digits = value.replace(/\D/g, "");
  if (!value.startsWith("+") && /^9\d{8}$/.test(digits)) return `56${digits}`;
  if (!value.startsWith("+") && /^569\d{8}$/.test(digits)) return digits;
  if (value.startsWith("+") && /^[1-9]\d{7,14}$/.test(digits)) return digits;
  throw makeError("Ingresa un celular chileno de 9 dígitos o un número internacional con + y código de país.");
}

function validateAnswers(body) {
  if (!body || typeof body !== "object" || body.accepted !== true || body.privacyAccepted !== true) {
    throw makeError("Debes aceptar el consentimiento y autorizar el tratamiento de datos.");
  }
  if (!body.answers || typeof body.answers !== "object" || !body.observations || typeof body.observations !== "object") {
    throw makeError("Completa todas las preguntas antes de enviar.");
  }
  for (const section of sections) {
    for (const question of section.questions) {
      const answer = body.answers[question.id];
      if (!answer || typeof answer !== "object" || typeof answer.detail !== "string" || answer.detail.length > 1000) {
        throw makeError("Revisa las respuestas y sus detalles (máximo 1000 caracteres).");
      }
      const values = question.multiple ? answer.value : [answer.value];
      if (!Array.isArray(values) || values.length === 0 || values.some((value) => !question.options.includes(value)) ||
          new Set(values).size !== values.length || (values.includes(question.exclusive) && values.length !== 1)) {
        throw makeError(`Revisa la respuesta de la pregunta ${question.id.slice(1)}.`);
      }
      const hasDetail = question.detailWhen && values.includes(question.detailWhen);
      if (question.detailRequired && hasDetail && !answer.detail.trim()) {
        throw makeError(`Indica el detalle solicitado en la pregunta ${question.id.slice(1)}.`);
      }
      if (!hasDetail && answer.detail.trim()) {
        throw makeError(`El detalle de la pregunta ${question.id.slice(1)} no corresponde a la respuesta seleccionada.`);
      }
    }
    const observation = body.observations[section.id];
    if (typeof observation !== "string" || observation.length > 1000) {
      throw makeError("Las observaciones deben tener un máximo de 1000 caracteres por sección.");
    }
  }
  return body;
}

function buildPdf(record, answers, receivedAt) {
  return new Promise((resolve, reject) => {
    const document = new PDFDocument({ margin: 52, size: "A4", info: { Title: "Formulario de admisión y consentimiento informado" } });
    const chunks = [];
    document.on("data", (chunk) => chunks.push(chunk));
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.on("error", reject);

    document.fillColor("#7a3d50").fontSize(10).text("TATTOO BLOOM", { characterSpacing: 1.5 });
    document.moveDown(0.5).fillColor("#28232a").fontSize(20).text("Formulario de admisión y consentimiento informado");
    if (record.demo) {
      document.moveDown(0.5).fillColor("#a63d3d").fontSize(11)
        .text("EJEMPLO CON DATOS FICTICIOS - NO ES UN CONSENTIMIENTO REAL");
    }
    document.moveDown(0.7).fontSize(11).fillColor("#4f4850");
    document.text(`Cliente: ${record.clientName}`);
    if (record.clientRut) document.text(`RUT: ${record.clientRut}`);
    if (record.clientPhone) document.text(`Teléfono: +${record.clientPhone}`);
    document.text(`Servicio: ${record.service}`);
    document.text(`Identificador de ficha: ${record.clientId}`);
    document.text(`Fecha y hora de aceptación y recepción: ${receivedAt.toISOString()} (UTC)`);
    document.text(`Versión del consentimiento: ${consentVersion}`);
    document.text(record.demo ? "Consentimiento informado: ejemplo ficticio" : "Consentimiento informado: aceptado electrónicamente");
    document.text(record.demo ? "Tratamiento de datos personales: ejemplo ficticio" : "Tratamiento de datos personales: autorizado electrónicamente");
    document.moveDown();

    introduction.forEach((paragraph) => document.fillColor("#4f4850").fontSize(10).text(paragraph).moveDown(0.4));
    for (const section of sections) {
      document.fillColor("#7a3d50").fontSize(13).text(section.title);
      document.moveDown(0.3);
      section.questions.forEach((question) => {
        const answer = answers.answers[question.id];
        const value = Array.isArray(answer.value) ? answer.value.join(", ") : answer.value;
        document.fillColor("#28232a").fontSize(10).text(`${question.id.slice(1)}. ${question.text}`);
        document.text(`Respuesta: ${value}`);
        if (answer.detail.trim()) document.text(`Detalle: ${answer.detail.trim()}`);
        document.moveDown(0.3);
      });
      document.moveDown(0.25).fillColor("#4f4850").fontSize(10);
      document.text(`Observaciones: ${answers.observations[section.id].trim() || "Sin observaciones"}`);
      document.moveDown();
    }
    for (const section of [...consentSections, privacySection]) {
      document.fillColor("#7a3d50").fontSize(13).text(section.title);
      document.moveDown(0.3).fillColor("#28232a").fontSize(10).text(section.text);
      document.moveDown();
    }
    document.fillColor("#28232a").fontSize(10).text(`Aceptación del consentimiento: ${consentAcceptance}`);
    document.moveDown(0.3).text(`Autorización de datos: ${privacyAcceptance}`);
    document.moveDown().fillColor("#7a3d50").fontSize(13).text("9. Registro del consentimiento");
    document.moveDown(0.3).fillColor("#28232a").fontSize(10).text(registrationText);
    document.end();
  });
}

function transport() {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT),
    secure: process.env.SMTP_SECURE === "true",
    requireTLS: isProduction && process.env.SMTP_SECURE !== "true",
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 15000,
    greetingTimeout: 10000,
    socketTimeout: 20000
  });
}

app.disable("x-powered-by");
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      imgSrc: ["'self'"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"]
    }
  },
  hsts: isProduction ? undefined : false
}));
app.use(express.json({ limit: "80kb", strict: true }));
app.use((request, response, next) => {
  response.setHeader("Cache-Control", "no-store");
  next();
});
app.get("/media/welcome.mp4", (_request, response) => {
  response.sendFile(path.join(root, "images", "video.mp4"));
});
app.get("/media/form-background.mp4", (_request, response) => {
  response.sendFile(path.join(root, "images", "fondo_formulario.mp4"));
});
app.get("/media/background.jpg", (_request, response) => {
  response.sendFile(path.join(root, "images", "cdcf9f6c-6d35-406f-9231-0dbcc7311a75.jpg"));
});
app.use(express.static(path.join(root, "public"), { etag: false, lastModified: false, maxAge: 0 }));

app.get("/", (_request, response) => response.redirect("/admin"));
app.get("/admin", (_request, response) => response.sendFile(path.join(root, "public", "admin.html")));
app.get("/demo", (_request, response) => response.sendFile(path.join(root, "public", "form.html")));
app.get("/form/:token", asyncRoute(async (request, response) => {
  expireOldTokens();
  const key = crypto.createHash("sha256").update(request.params.token).digest("hex");
  const record = await getToken(key);
  if (!record) return response.redirect("/form?status=invalid");
  if (record.expiresAt <= Date.now()) return response.redirect("/form?status=expired");
  response.cookie("form_token", request.params.token, {
    httpOnly: true,
    sameSite: "strict",
    secure: isProduction,
    path: "/api",
    maxAge: Math.max(1000, record.expiresAt - Date.now())
  });
  response.redirect("/form");
}));
app.get("/form", (_request, response) => response.sendFile(path.join(root, "public", "form.html")));

app.post("/api/admin/login", asyncRoute(async (request, response) => {
  const ip = request.ip;
  if (await getLoginAttempts(ip) >= 5) {
    return response.status(429).json({ error: "Demasiados intentos. Prueba nuevamente en 15 minutos." });
  }
  const supplied = typeof request.body?.password === "string" ? request.body.password : "";
  const expected = process.env.ADMIN_PASSWORD || "";
  const valid = expected.length > 0 && supplied.length <= 256 && safeEqual(supplied, expected);
  if (!valid) {
    await recordLoginFailure(ip);
    return response.status(401).json({ error: "La contraseña no es correcta." });
  }
  await clearLoginAttempts(ip);
  const payload = `${Date.now() + 8 * 60 * 60 * 1000}.${crypto.randomBytes(16).toString("base64url")}`;
  let signature;
  try {
    signature = sign(payload);
  } catch {
    return response.status(503).json({ error: "El panel aún no está configurado. Revisa las variables de entorno." });
  }
  response.cookie("admin_session", `${payload}.${signature}`, {
    httpOnly: true,
    sameSite: "strict",
    secure: isProduction,
    path: "/",
    maxAge: 8 * 60 * 60 * 1000
  });
  response.json({ ok: true });
}));

app.post("/api/admin/logout", requireAdmin, (_request, response) => {
  response.clearCookie("admin_session", { httpOnly: true, sameSite: "strict", secure: isProduction, path: "/" });
  response.json({ ok: true });
});

app.get("/api/admin/config", requireAdmin, (_request, response) => {
  response.json({
    brand: process.env.BRAND_NAME || "PENDIENTE: configurar nombre profesional",
    services,
    ttlDays: Number.isInteger(ttlDays) && ttlDays >= 1 && ttlDays <= 30 ? ttlDays : 7,
    readiness: readiness()
  });
});

app.post("/api/admin/links", requireAdmin, asyncRoute(async (request, response) => {
  const { checks, ready } = readiness();
  if (!ready) {
    const labels = {
      adminPassword: "ADMIN_PASSWORD",
      appSecret: "APP_SECRET",
      publicUrl: "PUBLIC_BASE_URL",
      storage: "UPSTASH_REDIS_REST_URL y UPSTASH_REDIS_REST_TOKEN",
      services: "servicios",
      linkExpiry: "LINK_TTL_DAYS",
      legalApproval: "LEGAL_TEXT_APPROVED",
      brand: "BRAND_NAME"
    };
    const missing = Object.entries(checks).filter(([, valid]) => !valid)
      .flatMap(([key]) => key === "email"
        ? Object.entries(emailChecks()).filter(([, valid]) => !valid).map(([name]) => name)
        : [labels[key]]);
    return response.status(503).json({ error: `Revisa la configuración pendiente en Vercel: ${missing.join(", ")}.` });
  }
  const clientName = typeof request.body?.clientName === "string" ? request.body.clientName.trim() : "";
  const clientRut = request.body?.clientRut;
  const clientPhone = request.body?.clientPhone;
  const service = request.body?.service;
  if (!clientName || clientName.length > 100 || /[\u0000-\u001f]/.test(clientName)) {
    return response.status(400).json({ error: "Ingresa un nombre de clienta válido (máximo 100 caracteres)." });
  }
  if (typeof service !== "string" || !services.includes(service)) {
    return response.status(400).json({ error: "Selecciona un servicio disponible." });
  }
  if (clientRut !== undefined && (typeof clientRut !== "string" || clientRut.length > 20 ||
      (clientRut.trim() && !/^[0-9][0-9.kK-]*$/.test(clientRut.trim())))) {
    return response.status(400).json({ error: "Ingresa un RUT válido o deja el campo vacío." });
  }
  if (clientPhone !== undefined && typeof clientPhone !== "string") {
    return response.status(400).json({ error: "Ingresa un teléfono válido o deja el campo vacío." });
  }
  const phone = normalizePhone((clientPhone || "").trim());
  if (!Number.isInteger(ttlDays) || ttlDays < 1 || ttlDays > 30) {
    return response.status(503).json({ error: "LINK_TTL_DAYS debe ser un número entre 1 y 30." });
  }
  expireOldTokens();
  const token = crypto.randomBytes(32).toString("base64url");
  const key = crypto.createHash("sha256").update(token).digest("hex");
  const expiresAt = Date.now() + ttlDays * 24 * 60 * 60 * 1000;
  await setToken(key, { clientName, clientRut: (clientRut || "").trim(), clientPhone: phone, clientId: crypto.randomUUID(), service, expiresAt, sending: false });
  response.json({ url: `${configuredUrl}/form/${token}`, expiresAt: new Date(expiresAt).toISOString(), whatsappNumber: phone });
}));

app.get("/api/form-config", asyncRoute(async (request, response) => {
  const status = request.query.status;
  if (status === "invalid" || status === "expired") {
    return response.status(status === "expired" ? 410 : 404).json({
      error: status === "expired" ? "Este enlace venció. Pide a la profesional que te envíe uno nuevo." : "Este enlace no es válido. Verifica el enlace o solicita uno nuevo."
    });
  }
  const token = findToken(request);
  if (!token) return response.status(404).json({ error: "Este enlace no es válido o ya fue utilizado." });
  const record = await getToken(token.key);
  if (!record) return response.status(404).json({ error: "Este enlace no es válido o ya fue utilizado." });
  if (record.expiresAt <= Date.now()) {
    return response.status(410).json({ error: "Este enlace venció. Pide a la profesional que te envíe uno nuevo." });
  }
  response.json({
    brand: process.env.BRAND_NAME || "PENDIENTE: configurar nombre profesional",
    clientName: record.clientName,
    service: record.service,
    introduction,
    sections,
    consentSections,
    privacySection,
    consentAcceptance,
    privacyAcceptance,
    registrationText,
    consentVersion,
    demo: false,
    canSubmit: readiness().ready
  });
}));

app.get("/api/demo-config", (_request, response) => {
  response.json({
    brand: process.env.BRAND_NAME || "tattoo bloom",
    clientName: "Camila Ejemplo",
    service: services[0] || "Servicio de demostración",
    introduction,
    sections,
    consentSections,
    privacySection,
    consentAcceptance,
    privacyAcceptance,
    registrationText,
    consentVersion,
    demo: true,
    canSubmit: true
  });
});

app.post("/api/submit", asyncRoute(async (request, response) => {
  const token = findToken(request);
  if (!token) return response.status(404).json({ error: "Este enlace no es válido o ya fue utilizado. Solicita uno nuevo." });
  const record = await getToken(token.key);
  if (!record) return response.status(404).json({ error: "Este enlace no es válido o ya fue utilizado. Solicita uno nuevo." });
  if (record.expiresAt <= Date.now()) return response.status(410).json({ error: "Este enlace venció. Pide a la profesional que te envíe uno nuevo." });
  if (!readiness().ready) return response.status(503).json({ error: "El formulario aún no está habilitado porque la configuración profesional está pendiente." });

  let body;
  try {
    body = validateAnswers(request.body);
  } catch (error) {
    return response.status(error.status || 400).json({ error: error.message });
  }

  const lockToken = await claimSubmission(token.key, record);
  if (!lockToken) return response.status(409).json({ error: "El envío ya está en curso. Espera un momento antes de volver a intentarlo." });
  try {
    const receivedAt = new Date();
    const pdf = await buildPdf(record, body, receivedAt);
    await transport().sendMail({
      from: process.env.EMAIL_FROM,
      to: process.env.EMAIL_TO,
      subject: "Formulario de tatuaje recibido",
      text: "Se adjunta el formulario de admisión y consentimiento. El archivo contiene información sensible; guárdalo y compártelo con cuidado.",
      attachments: [{ filename: "admision-y-consentimiento.pdf", content: pdf, contentType: "application/pdf" }]
    });
  } catch {
    console.error("No se pudo generar o enviar el PDF del formulario.");
    await releaseSubmission(token.key, record, lockToken);
    response.status(502).json({ error: "No pudimos enviar el formulario por correo. Tus respuestas siguen en esta pantalla; vuelve a intentarlo en unos minutos." });
    return;
  }
  await deleteToken(token.key);
  await releaseSubmission(token.key, record, lockToken);
  response.clearCookie("form_token", { httpOnly: true, sameSite: "strict", secure: isProduction, path: "/api" });
  response.json({ ok: true });
}));

app.use((error, _request, response, _next) => {
  if (response.headersSent) return;
  const isClientError = Number.isInteger(error.status) && error.status >= 400 && error.status < 500;
  const status = error.status === 503 ? 503 : isClientError ? error.status : 500;
  if (status >= 500) console.error("No se pudo procesar la solicitud.");
  const message = status === 413
    ? "La solicitud es demasiado grande."
    : status === 503
      ? error.message
      : status === 500
        ? "Ocurrió un error interno. Inténtalo nuevamente."
        : "No pudimos procesar la solicitud. Verifica los datos e inténtalo nuevamente.";
  response.status(status).json({ error: message });
});

if (require.main === module) {
  app.listen(port, () => {
    process.stdout.write(`Tattoo Bloom intake listening on port ${port}\n`);
  });
}

module.exports = app;
