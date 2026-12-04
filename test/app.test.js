const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { readFileSync } = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { once } = require("node:events");
const { after, before, test } = require("node:test");
const { inflateSync } = require("node:zlib");

let appProcess;
let smtpServer;
let baseUrl;
let smtpPort;
let receivedMail = "";
let clientCookie;
let failDelivery = false;

async function unusedPort() {
  const server = net.createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function startFakeSmtp() {
  smtpServer = net.createServer((socket) => {
    let buffer = "";
    let readingMessage = false;
    socket.write("220 localhost ESMTP\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      while (buffer.includes("\r\n")) {
        const end = buffer.indexOf("\r\n");
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (readingMessage) {
          if (line === ".") {
            readingMessage = false;
            socket.write("250 message accepted\r\n");
          } else {
            receivedMail += `${line}\r\n`;
          }
          continue;
        }
        if (/^EHLO /i.test(line) || /^HELO /i.test(line)) {
          socket.write("250-localhost\r\n250-AUTH PLAIN LOGIN\r\n250 SIZE 10000000\r\n");
        } else if (/^AUTH PLAIN /i.test(line)) {
          socket.write("235 authentication successful\r\n");
        } else if (/^AUTH LOGIN/i.test(line)) {
          socket.write("334 VXNlcm5hbWU6\r\n");
        } else if (/^MAIL FROM:/i.test(line) || /^RCPT TO:/i.test(line)) {
          socket.write("250 ok\r\n");
        } else if (/^DATA$/i.test(line)) {
          if (failDelivery) {
            socket.write("451 temporary failure\r\n");
            continue;
          }
          receivedMail = "";
          readingMessage = true;
          socket.write("354 end with dot\r\n");
        } else if (line === ".") {
          socket.write("250 ok\r\n");
        } else if (/^QUIT$/i.test(line)) {
          socket.write("221 bye\r\n");
          socket.end();
        } else if (/^[A-Za-z0-9+/=]+$/.test(line)) {
          socket.write("334 UGFzc3dvcmQ6\r\n");
        } else {
          socket.write("250 ok\r\n");
        }
      }
    });
  });
  smtpServer.listen(0, "127.0.0.1");
}

async function waitForApp(url = baseUrl) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`${url}/api/demo-config`);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Application did not start");
}

async function jsonRequest(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers }
  });
  return { response, data: await response.json() };
}

function pdfTextFromMail(mail) {
  const match = mail.match(/Content-Type: application\/pdf[\s\S]*?\r\n\r\n([A-Za-z0-9+/=\r\n]+)\r\n--/i);
  assert.ok(match, "PDF attachment missing");
  const pdf = Buffer.from(match[1].replace(/\s/g, ""), "base64");
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  const binary = pdf.toString("latin1");
  let text = "";
  const streams = /stream\r?\n/g;
  for (let stream = streams.exec(binary); stream; stream = streams.exec(binary)) {
    const end = binary.indexOf("endstream", streams.lastIndex);
    if (end < 0) break;
    try {
      const content = inflateSync(pdf.subarray(streams.lastIndex, end)).toString("latin1");
      for (const fragment of content.matchAll(/<([a-f0-9]+)>/gi)) {
        text += Buffer.from(fragment[1], "hex").toString("latin1");
      }
    } catch {
      // Some PDF streams are not compressed text.
    }
    streams.lastIndex = end + "endstream".length;
  }
  return text;
}

before(async () => {
  startFakeSmtp();
  await once(smtpServer, "listening");
  smtpPort = smtpServer.address().port;
  const port = await unusedPort();
  baseUrl = `http://127.0.0.1:${port}`;
  appProcess = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    cwd: path.join(__dirname, ".."),
    stdio: "ignore",
    env: {
      ...process.env,
      NODE_ENV: "development",
      PORT: String(port),
      BRAND_NAME: "tattoo bloom",
      LINK_TTL_DAYS: "7",
      PUBLIC_BASE_URL: baseUrl,
      ADMIN_PASSWORD: "test-password-long-enough",
      APP_SECRET: "test-only-secret-".repeat(4),
      LEGAL_TEXT_APPROVED: "true",
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: String(smtpPort),
      SMTP_SECURE: "false",
      SMTP_USER: "test-user",
      SMTP_PASS: "test-pass",
      EMAIL_FROM: "test@example.test",
      EMAIL_TO: "professional@example.test"
    }
  });
  await waitForApp();
});

after(async () => {
  if (appProcess && !appProcess.killed) appProcess.kill();
  if (smtpServer) await new Promise((resolve) => smtpServer.close(resolve));
});

test("validates links, gates setup behind login, and sends a one-time PDF", async () => {
  const demo = await fetch(`${baseUrl}/api/demo-config`);
  assert.equal(demo.status, 200);
  const demoConfig = await demo.json();
  assert.equal(demoConfig.demo, true);
  assert.equal(demoConfig.service, "tatto");
  assert.equal(demoConfig.sections.flatMap((section) => section.questions).length, 16);

  const invalidPath = await fetch(`${baseUrl}/form/not-a-token`, { redirect: "manual" });
  assert.equal(invalidPath.status, 302);
  assert.equal(invalidPath.headers.get("location"), "/form?status=invalid");
  const invalidConfig = await fetch(`${baseUrl}/api/form-config?status=invalid`);
  assert.equal(invalidConfig.status, 404);
  const missingCookie = await fetch(`${baseUrl}/api/form-config`);
  assert.equal(missingCookie.status, 404);

  const badLogin = await jsonRequest(`${baseUrl}/api/admin/login`, {
    method: "POST",
    body: JSON.stringify({ password: "wrong-password" })
  });
  assert.equal(badLogin.response.status, 401);

  const login = await fetch(`${baseUrl}/api/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: "test-password-long-enough" })
  });
  assert.equal(login.status, 200);
  clientCookie = login.headers.get("set-cookie").split(";")[0];
  const adminConfig = await fetch(`${baseUrl}/api/admin/config`, { headers: { Cookie: clientCookie } });
  assert.equal(adminConfig.status, 200);
  assert.equal((await adminConfig.json()).readiness.ready, true);

  for (const fields of [
    { clientRut: "rut inválido" },
    { clientRut: 123 },
    { clientPhone: "12345" },
    { clientPhone: "+56 ABC" },
    { clientPhone: 123 }
  ]) {
    const invalid = await jsonRequest(`${baseUrl}/api/admin/links`, {
      method: "POST",
      headers: { Cookie: clientCookie },
      body: JSON.stringify({ clientName: "Camila Ejemplo", service: "tatto", ...fields })
    });
    assert.equal(invalid.response.status, 400);
  }
  const international = await jsonRequest(`${baseUrl}/api/admin/links`, {
    method: "POST",
    headers: { Cookie: clientCookie },
    body: JSON.stringify({ clientName: "Ejemplo", service: "tatto", clientPhone: "+1 (202) 555-0123" })
  });
  assert.equal(international.response.status, 200);
  assert.equal(international.data.whatsappNumber, "12025550123");
  const withoutOptional = await jsonRequest(`${baseUrl}/api/admin/links`, {
    method: "POST",
    headers: { Cookie: clientCookie },
    body: JSON.stringify({ clientName: "Ejemplo", service: "tatto" })
  });
  assert.equal(withoutOptional.response.status, 200);
  assert.equal(withoutOptional.data.whatsappNumber, "");

  const linkResponse = await jsonRequest(`${baseUrl}/api/admin/links`, {
    method: "POST",
    headers: { Cookie: clientCookie },
    body: JSON.stringify({ clientName: "Camila Ejemplo", service: "tatto", clientRut: "12.345.678-5", clientPhone: "9 1234 5678" })
  });
  assert.equal(linkResponse.response.status, 200);
  assert.equal(linkResponse.data.whatsappNumber, "56912345678");
  assert.doesNotMatch(linkResponse.data.url, /Camila|tatto/i);

  const openLink = await fetch(linkResponse.data.url, { redirect: "manual" });
  assert.equal(openLink.status, 302);
  assert.equal(openLink.headers.get("location"), "/form");
  const formCookie = openLink.headers.get("set-cookie").split(";")[0];
  const formConfig = await fetch(`${baseUrl}/api/form-config`, { headers: { Cookie: formCookie } });
  assert.equal(formConfig.status, 200);
  const clientConfig = await formConfig.json();
  assert.equal(clientConfig.clientName, "Camila Ejemplo");
  assert.equal(clientConfig.clientRut, undefined);
  assert.equal(clientConfig.clientPhone, undefined);

  const incomplete = await jsonRequest(`${baseUrl}/api/submit`, {
    method: "POST",
    headers: { Cookie: formCookie },
    body: JSON.stringify({ accepted: true, privacyAccepted: true, answers: {}, observations: {} })
  });
  assert.equal(incomplete.response.status, 400);

  const payload = {
    accepted: true,
    privacyAccepted: true,
    answers: Object.fromEntries(demoConfig.sections.flatMap((section) => section.questions).map((question) => [
      question.id, { value: question.multiple ? [question.exclusive] : "No", detail: "" }
    ])),
    observations: Object.fromEntries(demoConfig.sections.map(({ id }) => [id, ""]))
  };
  payload.accepted = false;
  const missingConsent = await jsonRequest(`${baseUrl}/api/submit`, {
    method: "POST",
    headers: { Cookie: formCookie },
    body: JSON.stringify(payload)
  });
  assert.equal(missingConsent.response.status, 400);
  payload.accepted = true;
  payload.privacyAccepted = false;
  const missingPrivacy = await jsonRequest(`${baseUrl}/api/submit`, {
    method: "POST",
    headers: { Cookie: formCookie },
    body: JSON.stringify(payload)
  });
  assert.equal(missingPrivacy.response.status, 400);
  payload.privacyAccepted = true;
  payload.answers.q1.value = "Tal vez";
  const invalidAnswer = await jsonRequest(`${baseUrl}/api/submit`, {
    method: "POST",
    headers: { Cookie: formCookie },
    body: JSON.stringify(payload)
  });
  assert.equal(invalidAnswer.response.status, 400);
  payload.answers.q1.value = "Sí";
  payload.answers.q2.value = "Sí";
  const missingDetail = await jsonRequest(`${baseUrl}/api/submit`, {
    method: "POST",
    headers: { Cookie: formCookie },
    body: JSON.stringify(payload)
  });
  assert.equal(missingDetail.response.status, 400);
  payload.answers.q2.detail = "Irritación de prueba";
  payload.answers.q5.value = ["Ninguno de los anteriores", "Látex"];
  const conflictingOptions = await jsonRequest(`${baseUrl}/api/submit`, {
    method: "POST",
    headers: { Cookie: formCookie },
    body: JSON.stringify(payload)
  });
  assert.equal(conflictingOptions.response.status, 400);
  payload.answers.q5.value = ["Otro"];
  payload.answers.q10.value = "No corresponde";
  payload.observations.health = "Observación de prueba";

  failDelivery = true;
  const failed = await jsonRequest(`${baseUrl}/api/submit`, {
    method: "POST",
    headers: { Cookie: formCookie },
    body: JSON.stringify(payload)
  });
  assert.equal(failed.response.status, 502);
  assert.match(failed.data.error, /vuelve a intentarlo/i);
  failDelivery = false;

  const sent = await jsonRequest(`${baseUrl}/api/submit`, {
    method: "POST",
    headers: { Cookie: formCookie },
    body: JSON.stringify(payload)
  });
  assert.equal(sent.response.status, 200);
  assert.equal(sent.data.ok, true);
  assert.match(receivedMail, /Content-Type: application\/pdf/i);
  assert.match(receivedMail, /JVBERi0/);
  const pdfText = pdfTextFromMail(receivedMail);
  assert.match(pdfText, /Camila Ejemplo/);
  assert.match(pdfText, /RUT: 12\.345\.678-5/);
  assert.match(pdfText, /Tel.fono: \+56912345678/);
  assert.match(pdfText, /tatto/);
  assert.match(pdfText, /Identificador de ficha: [a-f0-9-]{36}/i);
  assert.match(pdfText, /Versi.n del consentimiento: tb-[a-f0-9]{16}/);
  assert.match(pdfText, /202\d-\d\d-\d\dT\d\d:\d\d:\d\d/);
  assert.match(pdfText, /No corresponde/);
  assert.match(pdfText, /Observaci.n de prueba/);
  assert.match(pdfText, /50% corresponde al tatuador/);
  assert.match(pdfText, /Autorizo el tratamiento de mis datos personales/);

  const reused = await fetch(`${baseUrl}/api/submit`, {
    method: "POST",
    headers: { Cookie: formCookie, "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  assert.equal(reused.status, 404);
});

test("serves only the requested visual assets and shows the welcome screen", async () => {
  const demo = await fetch(`${baseUrl}/demo`);
  const html = await demo.text();
  assert.match(html, /id="welcome-screen"/);
  assert.match(html, /id="welcome-backdrop"/);
  assert.doesNotMatch(html, /<header\b|<footer\b/);
  assert.match(html, /src="\/fondo-bienvenida-ida-vuelta\.mp4"/);
  assert.match(html, /src="\/media\/form-background\.mp4"/);
  assert.match(html, /poster="\/fondo-bienvenida\.jpg"/);
  assert.match(html, /poster="\/fondo-formulario\.jpg"/);
  for (const media of ["/fondo-bienvenida-ida-vuelta.mp4", "/media/form-background.mp4", "/fondo-bienvenida.jpg", "/fondo-formulario.jpg"]) {
    const response = await fetch(`${baseUrl}${media}`, { headers: { Range: "bytes=0-15" } });
    assert.equal(response.status, 206);
    assert.match(response.headers.get("content-type"), media.endsWith(".mp4") ? /^video\/mp4/ : /^image\/jpeg/);
    assert.equal((await response.arrayBuffer()).byteLength, 16);
  }
  const formBackground = await fetch(`${baseUrl}/media/form-background.mp4`);
  assert.deepEqual(Buffer.from(await formBackground.arrayBuffer()), readFileSync(path.join(__dirname, "..", "images", "fondo_formulario.mp4")));
  const unrelated = await fetch(`${baseUrl}/media/other.mp4`);
  assert.equal(unrelated.status, 404);
});

test("blocks real links until legal texts are approved", async () => {
  const port = await unusedPort();
  const url = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    cwd: path.join(__dirname, ".."),
    stdio: "ignore",
    env: {
      ...process.env,
      NODE_ENV: "development",
      PORT: String(port),
      PUBLIC_BASE_URL: url,
      ADMIN_PASSWORD: "test-password-long-enough",
      APP_SECRET: "test-only-secret-".repeat(4),
      BRAND_NAME: "tattoo bloom",
      LEGAL_TEXT_APPROVED: "false",
      SMTP_HOST: "smtp.example.test",
      SMTP_PORT: "465",
      SMTP_SECURE: "true",
      SMTP_USER: "resend",
      SMTP_PASS: "",
      EMAIL_FROM: "sender@example.test",
      EMAIL_TO: ""
    }
  });

  try {
    await waitForApp(url);
    const login = await fetch(`${url}/api/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "test-password-long-enough" })
    });
    const cookie = login.headers.get("set-cookie").split(";")[0];
    const config = await fetch(`${url}/api/admin/config`, { headers: { Cookie: cookie } });
    assert.equal((await config.json()).readiness.checks.legalApproval, false);
    const link = await jsonRequest(`${url}/api/admin/links`, {
      method: "POST",
      headers: { Cookie: cookie },
      body: JSON.stringify({ clientName: "Camila Ejemplo", service: "tatto" })
    });
    assert.equal(link.response.status, 503);
    assert.match(link.data.error, /LEGAL_TEXT_APPROVED/);
    assert.match(link.data.error, /SMTP_PASS/);
    assert.match(link.data.error, /EMAIL_TO/);
    assert.doesNotMatch(link.data.error, /SMTP_HOST|SMTP_USER|sender@example\.test/);
  } finally {
    child.kill();
  }
});

test("requires Upstash Redis for production state", async () => {
  const port = await unusedPort();
  const url = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    cwd: path.join(__dirname, ".."),
    stdio: "ignore",
    env: {
      ...process.env,
      NODE_ENV: "production",
      PORT: String(port),
      PUBLIC_BASE_URL: "https://tattobloom.example",
      UPSTASH_REDIS_REST_URL: "",
      UPSTASH_REDIS_REST_TOKEN: ""
    }
  });
  try {
    await waitForApp(url);
    const login = await jsonRequest(`${url}/api/admin/login`, {
      method: "POST",
      body: JSON.stringify({ password: "test-password-long-enough" })
    });
    assert.equal(login.response.status, 503);
    assert.match(login.data.error, /Upstash Redis/);
  } finally {
    child.kill();
  }
});
