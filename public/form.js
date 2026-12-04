const formShell = document.querySelector("#form-shell");
const welcomeScreen = document.querySelector("#welcome-screen");
const statusScreen = document.querySelector("#status-screen");
const formError = document.querySelector("#form-error");
const stepContent = document.querySelector("#step-content");
const nextButton = document.querySelector("#next-button");
const backButton = document.querySelector("#back-button");
const submitButton = document.querySelector("#submit-button");
const state = { answers: {}, observations: {}, accepted: false, privacyAccepted: false };
let config;
let step = 0;
let demo = window.location.pathname === "/demo";
let submitting = false;
const welcomeVideo = document.querySelector("#welcome-video");
const welcomeBackdrop = document.querySelector("#welcome-backdrop");
const formVideo = document.querySelector("#form-video");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const mobileView = window.matchMedia("(max-width: 700px), (pointer: coarse)");
let activeVideo = welcomeVideo;

async function playWelcomeBackdrop() {
  if (mobileView.matches || welcomeVideo.paused) return;
  welcomeBackdrop.currentTime = welcomeVideo.currentTime;
  try {
    await welcomeBackdrop.play();
    if (welcomeVideo.paused || mobileView.matches) welcomeBackdrop.pause();
  } catch {
    console.warn("No se pudo reproducir la capa de fondo de la bienvenida.");
  }
}

welcomeVideo.addEventListener("playing", playWelcomeBackdrop);
mobileView.addEventListener("change", (event) => {
  if (event.matches) welcomeBackdrop.pause();
  else playWelcomeBackdrop();
});

welcomeVideo.addEventListener("pause", () => welcomeBackdrop.pause());
welcomeVideo.addEventListener("timeupdate", () => {
  if (!mobileView.matches && welcomeBackdrop.readyState > 0 && Math.abs(welcomeBackdrop.currentTime - welcomeVideo.currentTime) > 0.2) {
    welcomeBackdrop.currentTime = welcomeVideo.currentTime;
  }
});

async function playActiveVideo() {
  if (reducedMotion.matches) return;
  try {
    await activeVideo.play();
  } catch {
    console.warn("No se pudo reproducir el video de fondo.");
  }
}

reducedMotion.addEventListener("change", (event) => {
  if (event.matches) {
    activeVideo.pause();
  }
});

document.querySelector("#start-button").addEventListener("click", () => {
  welcomeVideo.pause();
  welcomeScreen.classList.add("hidden");
  document.body.classList.remove("welcome-active");
  activeVideo = formVideo;
  formShell.classList.remove("hidden");
  if (config.demo) document.querySelector("#demo-banner").classList.remove("hidden");
  document.body.classList.add("form-started");
  playActiveVideo();
  document.querySelector("#step-content").focus();
  window.scrollTo({ top: 0, behavior: "smooth" });
});

function showStatus(title, message, showDemo = false) {
  welcomeScreen.classList.add("hidden");
  formShell.classList.add("hidden");
  welcomeVideo.pause();
  formVideo.pause();
  document.body.classList.remove("welcome-active");
  document.querySelector("#demo-banner").classList.add("hidden");
  statusScreen.classList.remove("hidden");
  document.querySelector("#status-title").textContent = title;
  document.querySelector("#status-message").textContent = message;
  document.querySelector("#demo-link").classList.toggle("hidden", !showDemo);
}

async function loadConfig() {
  if (!demo) {
    const status = new URLSearchParams(window.location.search).get("status");
    if (status) {
      const response = await fetch(`/api/form-config?status=${encodeURIComponent(status)}`);
      const result = await response.json();
      throw new Error(result.error);
    }
  }
  const response = await fetch(demo ? "/api/demo-config" : "/api/form-config");
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "No pudimos abrir este formulario.");
  return result;
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function currentSection() {
  return config.sections[step];
}

function captureStep() {
  if (step >= config.sections.length) return;
  const section = currentSection();
  section.questions.forEach((question) => {
    const field = stepContent.querySelector(`[data-question-id="${question.id}"]`);
    const selected = [...field.querySelectorAll("input:checked")].map((input) => input.value);
    const detail = field.querySelector("textarea");
    state.answers[question.id] = {
      value: question.multiple ? selected : selected[0] || "",
      detail: detail && selected.includes(question.detailWhen) ? detail.value : ""
    };
  });
  const notes = stepContent.querySelector(".section-observations");
  state.observations[section.id] = notes ? notes.value : "";
}

function updateQuestionDetail(field, question) {
  const detail = field.querySelector(".question-detail");
  if (!detail) return;
  const selected = [...field.querySelectorAll("input:checked")].map((input) => input.value);
  const visible = selected.includes(question.detailWhen);
  detail.classList.toggle("hidden", !visible);
  if (!visible) detail.querySelector("textarea").value = "";
}

function renderQuestionStep() {
  const section = currentSection();
  stepContent.replaceChildren();
  stepContent.append(makeElement("p", "eyebrow", `SECCIÓN ${step + 1}`));
  stepContent.append(makeElement("h2", "step-title", section.title));
  section.questions.forEach((question) => {
    const field = makeElement("fieldset", "question-field");
    field.dataset.questionId = question.id;
    field.append(makeElement("legend", "", `${question.id.slice(1)}. ${question.text}`));
    if (question.multiple) field.append(makeElement("p", "choice-hint", "Selecciona todas las opciones que correspondan."));
    const choices = makeElement("div", `choice-group${question.multiple ? " choice-group-multiple" : ""}`);
    question.options.forEach((answer) => {
      const label = makeElement("label", "choice-option");
      const input = document.createElement("input");
      input.type = question.multiple ? "checkbox" : "radio";
      input.name = question.id;
      input.value = answer;
      const saved = state.answers[question.id].value;
      input.checked = question.multiple ? saved.includes(answer) : saved === answer;
      input.addEventListener("change", () => {
        if (question.multiple && input.checked) {
          choices.querySelectorAll("input").forEach((other) => {
            if (other !== input && (input.value === question.exclusive || other.value === question.exclusive)) {
              other.checked = false;
            }
          });
        }
        updateQuestionDetail(field, question);
      });
      label.append(input, makeElement("span", "", answer));
      choices.append(label);
    });
    field.append(choices);
    if (question.detailWhen) {
      const detail = makeElement("div", "question-detail");
      const label = makeElement("label", "observation-label", question.detailLabel);
      label.htmlFor = `detail-${question.id}`;
      const textarea = makeElement("textarea", "observations");
      textarea.id = label.htmlFor;
      textarea.maxLength = 1000;
      textarea.rows = 2;
      textarea.value = state.answers[question.id].detail;
      detail.append(label, textarea);
      field.append(detail);
      updateQuestionDetail(field, question);
    }
    stepContent.append(field);
  });
  const observationLabel = makeElement("label", "observation-label", "¿Algo más que quieras contarnos? (opcional)");
  observationLabel.htmlFor = `observations-${section.id}`;
  const textarea = makeElement("textarea", "observations section-observations");
  textarea.id = observationLabel.htmlFor;
  textarea.name = observationLabel.htmlFor;
  textarea.maxLength = 1000;
  textarea.rows = 3;
  textarea.placeholder = "Escribe aquí tus observaciones...";
  textarea.value = state.observations[section.id] || "";
  stepContent.append(observationLabel, textarea);
}

function renderReview() {
  stepContent.replaceChildren();
  stepContent.append(makeElement("p", "eyebrow", "REVISA ANTES DE ENVIAR"));
  stepContent.append(makeElement("h2", "step-title", "Tu información, a tu manera."));
  stepContent.append(makeElement("p", "review-intro", "Confirma que tus respuestas sean correctas. Puedes volver atrás para hacer cambios."));
  config.sections.forEach((section) => {
    const group = makeElement("section", "review-section");
    group.append(makeElement("h3", "", section.title));
    section.questions.forEach((question) => {
      const answer = state.answers[question.id];
      const value = Array.isArray(answer.value) ? answer.value.join(", ") : answer.value;
      const row = makeElement("div", "review-answer");
      row.append(makeElement("span", "", `${question.id.slice(1)}. ${question.text}`), makeElement("strong", "", value));
      group.append(row);
      if (answer.detail.trim()) group.append(makeElement("p", "review-observation", `Detalle: ${answer.detail.trim()}`));
    });
    group.append(makeElement("p", "review-observation", `Observaciones: ${state.observations[section.id]?.trim() || "Sin observaciones"}`));
    stepContent.append(group);
  });

  const legal = makeElement("section", "consent-card");
  config.consentSections.forEach((section) => {
    legal.append(makeElement("h3", "legal-title", section.title));
    legal.append(makeElement("p", "legal-copy", section.text));
  });
  legal.append(makeAcceptance("accepted", config.consentAcceptance));
  stepContent.append(legal);

  const privacy = makeElement("section", "privacy-card");
  privacy.append(makeElement("h3", "legal-title", config.privacySection.title));
  privacy.append(makeElement("p", "legal-copy", config.privacySection.text));
  privacy.append(makeAcceptance("privacyAccepted", config.privacyAcceptance));
  stepContent.append(privacy);

  const registration = makeElement("section", "privacy-card");
  registration.append(makeElement("h3", "legal-title", "9. Registro del consentimiento"));
  registration.append(makeElement("p", "legal-copy", config.registrationText));
  registration.append(makeElement("p", "review-observation", `Versión del consentimiento: ${config.consentVersion}`));
  stepContent.append(registration);
  if (demo) stepContent.append(makeElement("p", "pending-note", "Demostración: estas casillas no constituyen una aceptación real y no se enviarán respuestas."));
  if (!demo && !config.canSubmit) {
    stepContent.append(makeElement("p", "pending-note", "El envío real está deshabilitado: la profesional debe completar la configuración antes de usarlo con clientas."));
  }
  updateSubmitButton();
}

function updateSubmitButton() {
  submitButton.disabled = !state.accepted || !state.privacyAccepted || submitting || (!demo && !config.canSubmit);
}

function makeAcceptance(key, text) {
  const label = makeElement("label", "consent-check");
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.required = true;
  checkbox.checked = state[key];
  checkbox.addEventListener("change", () => {
    state[key] = checkbox.checked;
    updateSubmitButton();
  });
  label.append(checkbox, makeElement("span", "", text));
  return label;
}

function updateProgress() {
  const total = config.sections.length + 1;
  const current = step + 1;
  const percentage = Math.round((current / total) * 100);
  document.querySelector("#step-label").textContent = `PASO ${current} DE ${total}`;
  document.querySelector("#progress-percent").textContent = `${percentage}%`;
  document.querySelector("#progress-fill").style.width = `${percentage}%`;
  const dots = document.querySelector("#step-dots");
  dots.replaceChildren(...Array.from({ length: total }, (_, index) => {
    const dot = makeElement("span", `step-dot${index <= step ? " active" : ""}`);
    return dot;
  }));
  backButton.classList.toggle("hidden", step === 0);
  nextButton.classList.toggle("hidden", step >= config.sections.length);
  submitButton.classList.toggle("hidden", step < config.sections.length);
}

function render() {
  formError.classList.add("hidden");
  updateProgress();
  if (step < config.sections.length) renderQuestionStep();
  else renderReview();
}

function missingAnswers() {
  captureStep();
  return currentSection().questions.some((question) => {
    const answer = state.answers[question.id];
    const selected = question.multiple ? answer.value : [answer.value];
    return selected.length === 0 || !selected[0] ||
      (question.detailRequired && selected.includes(question.detailWhen) && !answer.detail.trim());
  });
}

nextButton.addEventListener("click", () => {
  if (missingAnswers()) {
    formError.textContent = "Responde todas las preguntas e indica los detalles solicitados para continuar.";
    formError.classList.remove("hidden");
    return;
  }
  step += 1;
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
});

backButton.addEventListener("click", () => {
  if (step > 0) {
    captureStep();
    step -= 1;
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
});

document.querySelector("#intake-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submitting) return;
  captureStep();
  if (!state.accepted || !state.privacyAccepted) {
    formError.textContent = "Debes aceptar el consentimiento y autorizar el tratamiento de datos antes de continuar.";
    formError.classList.remove("hidden");
    return;
  }
  if (demo) {
    showStatus("¡Demostración completada!", "No se guardó ni se envió ninguna respuesta. Los datos eran ficticios.");
    return;
  }

  submitting = true;
  submitButton.disabled = true;
  submitButton.textContent = "Enviando...";
  formError.classList.add("hidden");
  try {
    const response = await fetch("/api/submit", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(state)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "No pudimos enviar tus respuestas.");
    showStatus("Gracias por tu confianza.", "Tu seguridad y cuidado son parte fundamental de nuestro trabajo. Recibimos tus respuestas correctamente.");
  } catch (error) {
    submitting = false;
    submitButton.disabled = false;
    submitButton.textContent = "Enviar mis respuestas ↗";
    formError.textContent = error.message || "No se pudo realizar el envío. Tus respuestas siguen aquí para que puedas reintentar.";
    formError.classList.remove("hidden");
  }
});

async function start() {
  try {
    config = await loadConfig();
    if (config.demo) document.querySelector("#welcome-demo-note").classList.remove("hidden");
    document.querySelector("#welcome-name").textContent = config.clientName;
    document.querySelector("#client-name").textContent = config.clientName;
    document.querySelector("#service-name").textContent = config.service === "tatto" ? "Tattoo" : config.service;
    document.querySelector("#form-introduction").textContent = config.introduction.join("\n\n");
    config.sections.forEach((section) => {
      section.questions.forEach((question) => {
        state.answers[question.id] = { value: question.multiple ? [] : "", detail: "" };
      });
      state.observations[section.id] = "";
    });
    render();
    welcomeScreen.classList.remove("hidden");
    document.body.classList.add("welcome-active");
    playActiveVideo();
  } catch (error) {
    showStatus("No pudimos abrir el formulario.", error.message, true);
  }
}

start();
