/* ====================================================
   STUDENT EXAM QUESTIONS ENGINE
   بناء الأسئلة، التحقق من الاسم الثلاثي، ونظام المتابعة والتنقل
==================================================== */

window.questions = [];
window.answeredCount = 0;
window.activeExamStudentName = "";
window.matchingEngines = {};

let nameInputDebounceTimer = null;
let studentCheckTimeout = null;

function validateArabicTripleName(name) {
  if (!name || name.trim().length < 2) {
    return { valid: false, message: "⚠️ يرجى إدخال اسم الطالب (حرفين على الأقل)." };
  }

  const trimmed = name.trim();
  const words = trimmed.split(/\s+/).filter(w => w.length >= 1);
  if (words.length >= 3) {
    return { valid: true, message: "✓ الاسم الثلاثي مكتمل ومعتمد" };
  } else {
    return { valid: true, message: "✓ تم قبول اسم الطالب" };
  }
}

function getExamDupHelpers() {
  const esc = typeof escapeHtml === "function" ? escapeHtml : (v) => String(v == null ? "" : v);
  const fbBase = typeof getStudentFbBase === "function"
    ? getStudentFbBase()
    : "https://bayan-56e77-default-rtdb.asia-southeast1.firebasedatabase.app";
  const normName = typeof normalizeArabicName === "function"
    ? normalizeArabicName
    : (n) => String(n || "").trim().replace(/\s+/g, " ");
  return { esc, fbBase, normName };
}

function getActiveExamIdentity() {
  const metaId = window.currentActiveExamMeta && window.currentActiveExamMeta.id != null
    ? String(window.currentActiveExamMeta.id).trim()
    : "";
  const diagId = window.diagnosticsState && window.diagnosticsState.examId
    ? String(window.diagnosticsState.examId).replace(/^exams_/, "").trim()
    : "";
  const examId = metaId || diagId || "1";
  const titleElem = document.getElementById("examTitleDisplay");
  const examTitle = ((window.currentActiveExamMeta && window.currentActiveExamMeta.title)
    || (titleElem ? titleElem.textContent.trim() : "")
    || "").trim();
  return { examId, examTitle };
}

function getSubmittedExamStorageKey(studentId, studentName, examId) {
  const { fbBase, normName } = getExamDupHelpers();
  const identity = studentId ? `id:${String(studentId).trim()}` : `name:${normName(studentName)}`;
  return `${fbBase}::${identity}::exam:${String(examId || "1").trim()}`;
}

function markExamSubmittedLocally(studentId, studentName, examId, examTitle) {
  try {
    const key = "albayan_submitted_exams_registry";
    const reg = JSON.parse(localStorage.getItem(key) || "{}");
    const entryKey = getSubmittedExamStorageKey(studentId, studentName, examId);
    reg[entryKey] = {
      exam_id: String(examId || "1"),
      exam_title: String(examTitle || ""),
      submitted_at: new Date().toISOString()
    };
    localStorage.setItem(key, JSON.stringify(reg));
  } catch (e) {}
}

function doesExamRecordMatchActive(rec, examId, examTitle) {
  if (!rec || typeof rec !== "object") return false;
  if (typeof isRecordDeleted === "function" && isRecordDeleted(rec)) return false;
  const recId = rec.exam_id != null ? String(rec.exam_id).replace(/^exams_/, "").trim() : "";
  if (recId && examId) {
    return recId === String(examId).replace(/^exams_/, "").trim();
  }
  const recTitle = String(rec.exam_title || "").trim();
  return !!(examTitle && recTitle && recTitle === examTitle);
}

async function checkExamAlreadySubmitted(studentName, explicitSession = null) {
  const { fbBase, normName } = getExamDupHelpers();
  const session = explicitSession || (typeof getStudentSession === "function" ? getStudentSession() : null);
  const studentId = session && session.student_id ? String(session.student_id).trim() : "";
  const cleanName = normName(studentName || (session && (session.student_name || session.username)) || "");
  if (!cleanName && !studentId) return { already_taken: false };

  const { examId, examTitle } = getActiveExamIdentity();
  const targetSession = { student_id: studentId, student_name: cleanName };
  const belongsFn = typeof doesRecordBelongToStudent === "function"
    ? (rec) => doesRecordBelongToStudent(rec, targetSession)
    : (rec) => normName(rec && (rec.student_name || rec.name || "")) === cleanName;

  // 1. Local receipt registry
  try {
    const reg = JSON.parse(localStorage.getItem("albayan_submitted_exams_registry") || "{}");
    const entryKey = getSubmittedExamStorageKey(studentId, cleanName, examId);
    if (reg[entryKey]) {
      return {
        already_taken: true,
        source: "local_registry",
        message: "تم رصد تسليم سابق لك في هذا الاختبار على هذا الجهاز."
      };
    }
  } catch (e) {}

  // 2. Pending outbox & cached results
  try {
    const outboxRaw = localStorage.getItem("albayan_student_results_outbox");
    const outboxItems = JSON.parse(outboxRaw || "[]") || [];
    if (outboxItems.some((item) => {
      const payload = (item && item.payload) || item;
      return doesExamRecordMatchActive(payload, examId, examTitle) && belongsFn(payload);
    })) {
      return {
        already_taken: true,
        source: "outbox",
        message: "يوجد تسليم مسجل لهذا الطالب في قائمة الانتظار لهذا الاختبار."
      };
    }
  } catch (e) {}

  // 3. Firebase RTDB results check (runs on BOTH Capacitor & Web)
  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 2500);
    const fbRes = await fetch(`${fbBase}/results.json`, { signal: ctrl.signal });
    clearTimeout(tid);
    if (fbRes.ok) {
      const fbData = await fbRes.json();
      if (fbData && typeof fbData === "object") {
        const list = Array.isArray(fbData) ? fbData : Object.values(fbData);
        const dup = list.find((r) => doesExamRecordMatchActive(r, examId, examTitle) && belongsFn(r));
        if (dup) {
          markExamSubmittedLocally(studentId, cleanName, examId, examTitle);
          return {
            already_taken: true,
            source: "firebase",
            message: "عذراً، هذا الطالب أدّى هذا الاختبار مسبقاً وتم رصد درجته في السجل السحابي."
          };
        }
      }
    }
  } catch (e) {}

  // 4. Optional local server check (only when running inside Flask web mode)
  if (!window.IS_CAPACITOR_APP) {
    try {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 1200);
      const res = await fetch("/api/check-student", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ student: cleanName, student_id: studentId, exam_id: examId }),
        signal: ctrl.signal
      });
      clearTimeout(tid);
      if (res.ok) {
        const data = await res.json();
        if (data && data.already_taken) {
          return {
            already_taken: true,
            source: "server",
            message: data.message || "عذراً، هذا الطالب مسجل مسبقاً في هذا الاختبار."
          };
        }
      }
    } catch (e) {}
  }

  return { already_taken: false };
}

window.checkExamAlreadySubmitted = checkExamAlreadySubmitted;
window.markExamSubmittedLocally = markExamSubmittedLocally;
window.getActiveExamIdentity = getActiveExamIdentity;

async function checkStudentAlreadyTaken(studentName, inputElem, feedbackElem, lockElem, qAreaElem, btnElem) {
  if (window.currentExamMode === "practice") {
    window.examAlreadyTaken = false;
    return;
  }
  if (studentCheckTimeout) clearTimeout(studentCheckTimeout);
  studentCheckTimeout = setTimeout(async () => {
    try {
      const result = await checkExamAlreadySubmitted(studentName);
      const lockedEl = lockElem || document.getElementById("lockedOverlay");
      const qAreaEl = qAreaElem || document.getElementById("questionsArea");
      const submitEl = btnElem || document.getElementById("submitBtn");
      const fbEl = feedbackElem || document.getElementById("nameFeedback");

      if (result && result.already_taken) {
        window.examAlreadyTaken = true;
        if (submitEl) submitEl.disabled = true;
        if (lockedEl) {
          lockedEl.classList.add("visible");
          lockedEl.style.display = "flex";
        }
        if (qAreaEl) qAreaEl.classList.add("locked", "disabled-area");
        if (fbEl) {
          fbEl.style.display = "flex";
          fbEl.textContent = "🚫 هذا الاسم مسجل مسبقاً في هذا الاختبار وتم رصد درجاته.";
          fbEl.className = "input-feedback invalid invalid-msg";
        }
        if (typeof window.showDuplicateSessionModal === "function") {
          window.showDuplicateSessionModal(studentName, result.message || "عذراً، هذا الاسم مسجل مسبقاً في هذه الجلسة.");
        }
      } else {
        window.examAlreadyTaken = false;
      }
    } catch (e) {}
  }, 300);
}

function resetExamAnswers(resetTimer = true) {
  // 1. Uncheck and clear all radio inputs
  document.querySelectorAll('input[type="radio"]').forEach(r => {
    r.checked = false;
    const optLabel = r.closest('.opt-label') || r.closest('.option');
    if (optLabel) optLabel.classList.remove('checked', 'wrong', 'correct');
  });

  // 2. Uncheck and clear all true/false checkboxes
  document.querySelectorAll('input[type="checkbox"]').forEach(cb => {
    cb.checked = false;
    const tfLabel = cb.closest('.tf-label');
    if (tfLabel) tfLabel.classList.remove('checked');
    const row = cb.closest('.truefalse-row');
    if (row) {
      row.querySelectorAll('.opt-label').forEach(l => l.classList.remove('checked', 'wrong', 'correct'));
    }
  });

  // 3. Reset all matching questions
  if (window.matchingEngines) {
    Object.values(window.matchingEngines).forEach(engine => {
      if (engine && typeof engine.reset === "function") {
        engine.reset();
      }
    });
  }

  // 4. Reset progress indicators
  window.answeredCount = 0;
  updateProgress();

  // 5. Reset timer if requested
  if (resetTimer && typeof window.resetTimerUI === "function") {
    window.resetTimerUI();
  }
}

function onNameInput(immediate = false) {
  if (nameInputDebounceTimer) {
    clearTimeout(nameInputDebounceTimer);
    nameInputDebounceTimer = null;
  }

  if (immediate === true) {
    executeNameValidation();
  } else {
    nameInputDebounceTimer = setTimeout(executeNameValidation, 200);
  }
}

function executeNameValidation() {
  const studentInputElem = document.getElementById("studentInput") || document.getElementById("student");
  if (!studentInputElem) return;

  const rawInput = studentInputElem.value || "";
  const trimmed = rawInput.trim();

  const lockedOverlay = document.getElementById("lockedOverlay") || document.getElementById("examOverlay");
  const questionsArea = document.getElementById("questionsArea") || document.getElementById("questions");
  const submitBtn = document.getElementById("submitBtn");
  const feedback = document.getElementById("nameFeedback") || document.getElementById("studentHelperMsg");

  // Keep questionsArea accessible and questions visible
  if (questionsArea) questionsArea.classList.remove("locked", "disabled-area");
  if (lockedOverlay) {
    lockedOverlay.classList.remove("visible");
    lockedOverlay.style.display = "none";
  }

  if (trimmed.length === 0) {
    window.activeExamStudentName = "";

    studentInputElem.classList.remove("invalid", "valid", "input-invalid", "input-valid");
    if (feedback) {
      feedback.style.display = "flex";
      feedback.textContent = "💡 أدخل اسمك لتفعيل زر إرسال الإجابات";
      feedback.className = "input-feedback";
    }
    if (submitBtn) submitBtn.disabled = true;
    if (typeof window.stopTimer === "function") {
      window.stopTimer();
    }
    if (typeof window.updateDiagnosticsUI === "function") {
      window.updateDiagnosticsUI();
    }
    return;
  }

  const validation = validateArabicTripleName(trimmed);

  if (validation.valid) {
    studentInputElem.classList.remove("invalid", "input-invalid");
    studentInputElem.classList.add("valid", "input-valid");
    if (feedback) {
      feedback.style.display = "flex";
      feedback.textContent = validation.message;
      feedback.className = "input-feedback valid valid-msg";
    }
    if (submitBtn && !window.examAlreadyTaken) submitBtn.disabled = false;

    window.activeExamStudentName = trimmed;

    // Enforce retake check across Capacitor & Web for any valid student identity
    checkStudentAlreadyTaken(trimmed, studentInputElem, feedback, null, null, submitBtn);

    if (!window.examTimer && !window.isSubmitted && typeof window.startTimer === "function") {
      window.startTimer();
    }
  } else {
    studentInputElem.classList.add("invalid", "input-invalid");
    studentInputElem.classList.remove("valid", "input-valid");
    if (feedback) {
      feedback.style.display = "flex";
      feedback.textContent = validation.message;
      feedback.className = "input-feedback invalid invalid-msg";
    }
    if (submitBtn) submitBtn.disabled = true;
  }

  if (typeof window.updateDiagnosticsUI === "function") {
    window.updateDiagnosticsUI();
  }
}

function checkStudentName() {
  onNameInput(true);
}

function updateProgress() {
  if (window.isSubmitted) return;
  const total = (window.questions && window.questions.length) ? window.questions.length : 1;
  window.answeredCount = 0;

  (window.questions || []).forEach((q, i) => {
    let isAns = false;
    if (q.type === "matching") {
      const engine = window.matchingEngines ? window.matchingEngines[i] : null;
      if (engine && typeof engine.isComplete === "function" && engine.isComplete()) {
        isAns = true;
      }
    } else {
      const checked = document.querySelector(`input[name="q${i}"]:checked`);
      if (checked) isAns = true;
    }

    if (isAns) window.answeredCount += 1;

    const navBtn = document.getElementById(`nav-btn-${i}`);
    if (navBtn) {
      if (isAns) navBtn.classList.add("answered");
      else navBtn.classList.remove("answered");
    }
  });

  const percent = Math.round((window.answeredCount / total) * 100);
  const fill = document.getElementById("progressFill");
  const text = document.getElementById("progressText");
  if (fill) fill.style.width = `${percent}%`;
  if (text) text.textContent = `${window.answeredCount} / ${total} (${percent}%)`;

  if (typeof saveExamDraft === "function") {
    saveExamDraft();
  }
}

const EXAM_DRAFT_STORAGE_KEY = "albayan_exam_draft_v1";

function getCurrentDraftScopeKey() {
  const { fbBase, normName } = getExamDupHelpers();
  const { examId } = getActiveExamIdentity();
  const session = typeof getStudentSession === "function" ? getStudentSession() : null;
  const studentId = session && session.student_id ? String(session.student_id).trim() : "";
  const sName = (document.getElementById("studentInput")?.value || window.activeExamStudentName || (session && (session.student_name || session.username)) || "").trim();
  const identity = studentId ? `id:${studentId}` : `name:${normName(sName)}`;
  const mode = window.currentExamMode || "live";
  return `${fbBase}::${identity}::${mode}::exam:${examId}`;
}

function collectCurrentExamAnswers() {
  return (window.questions || []).map((q, i) => {
    if (q.type === "matching") {
      const engine = window.matchingEngines ? window.matchingEngines[i] : null;
      return { type: "matching", value: engine ? engine.getAnswers() : [] };
    }
    const checked = document.querySelector(`input[name="q${i}"]:checked`);
    return {
      type: q.type || "choice",
      value: checked ? String(checked.value) : null
    };
  });
}

function saveExamDraft() {
  if (window.isSubmitted || window.examAlreadyTaken) return false;
  const questionsList = window.questions || [];
  if (questionsList.length === 0) return false;
  try {
    const scopeKey = getCurrentDraftScopeKey();
    const answers = collectCurrentExamAnswers();
    const hasAnyAnswer = answers.some(a => a && ((a.type === "matching" && Array.isArray(a.value) && a.value.length > 0) || (a.type !== "matching" && a.value !== null)));
    if (!hasAnyAnswer) return false;

    const allDrafts = JSON.parse(localStorage.getItem(EXAM_DRAFT_STORAGE_KEY) || "{}");
    allDrafts[scopeKey] = {
      answers,
      timeLeft: typeof window.timeLeft === "number" ? window.timeLeft : null,
      questionCount: questionsList.length,
      savedAt: Date.now()
    };
    localStorage.setItem(EXAM_DRAFT_STORAGE_KEY, JSON.stringify(allDrafts));
    return true;
  } catch (e) {
    return false;
  }
}

function restoreExamDraft() {
  if (window.isSubmitted || window.examAlreadyTaken) return { restored: false };
  const questionsList = window.questions || [];
  if (questionsList.length === 0) return { restored: false };
  try {
    const allDrafts = JSON.parse(localStorage.getItem(EXAM_DRAFT_STORAGE_KEY) || "{}");
    const scopeKey = getCurrentDraftScopeKey();
    const draft = allDrafts[scopeKey];
    if (!draft || !Array.isArray(draft.answers)) return { restored: false };
    // Discard drafts older than 12 hours or mismatched question length
    if (Date.now() - Number(draft.savedAt || 0) > 12 * 3600 * 1000) return { restored: false };
    if (draft.questionCount !== questionsList.length) return { restored: false };

    let restoredItems = 0;
    questionsList.forEach((q, i) => {
      const item = draft.answers[i];
      if (!item) return;
      if (q.type === "matching" && Array.isArray(item.value) && item.value.length > 0) {
        const engine = window.matchingEngines ? window.matchingEngines[i] : null;
        if (engine && typeof engine.restoreAnswers === "function") {
          engine.restoreAnswers(item.value);
          restoredItems++;
        }
      } else if (item.type === "true_false" && item.value !== null && item.value !== undefined) {
        const target = document.querySelector(`input[name="q${i}"][value="${item.value}"]`);
        if (target) {
          target.checked = true;
          selectTfOption(target);
          restoredItems++;
        }
      } else if (item.value !== null && item.value !== undefined) {
        const target = document.querySelector(`input[name="q${i}"][value="${item.value}"]`);
        if (target) {
          target.checked = true;
          restoredItems++;
        }
      }
    });

    if (restoredItems > 0) {
      updateProgress();
      return { restored: true, restoredItems, timeLeft: draft.timeLeft };
    }
    return { restored: false };
  } catch (e) {
    return { restored: false };
  }
}

function clearExamDraft() {
  try {
    const allDrafts = JSON.parse(localStorage.getItem(EXAM_DRAFT_STORAGE_KEY) || "{}");
    const scopeKey = getCurrentDraftScopeKey();
    if (allDrafts && scopeKey in allDrafts) {
      delete allDrafts[scopeKey];
      localStorage.setItem(EXAM_DRAFT_STORAGE_KEY, JSON.stringify(allDrafts));
    }
  } catch (e) {}
}

window.saveExamDraft = saveExamDraft;
window.restoreExamDraft = restoreExamDraft;
window.clearExamDraft = clearExamDraft;

function scrollToQuestion(index) {
  const card = document.getElementById(`q-card-${index}`);
  if (card) {
    card.scrollIntoView({ behavior: "smooth", block: "center" });
    document.querySelectorAll(".q-nav-btn").forEach(btn => btn.classList.remove("current"));
    const btn = document.getElementById(`nav-btn-${index}`);
    if (btn) btn.classList.add("current");
  }
}

function selectTfOption(input) {
  const row = input.closest('.truefalse-row');
  if (row) {
    row.querySelectorAll('input[type="checkbox"]').forEach(cb => {
      if (cb !== input) cb.checked = false;
    });
    row.querySelectorAll('.tf-label').forEach(opt => opt.classList.remove('checked'));
    if (input.checked) {
      input.closest('.tf-label').classList.add('checked');
    }
  }
}

function buildQuestions(data) {
  if (!Array.isArray(data)) return;
  window.questions = data;
  window.matchingEngines = {};

  const countElem = document.getElementById("questionCount");
  if (countElem) countElem.textContent = data.length;

  const container = document.getElementById("questionsContainer") || document.getElementById("questions");
  if (!container) return;
  container.innerHTML = "";

  const navContainer = document.getElementById("qNavigator");
  if (navContainer) navContainer.style.display = "none";

  const progressCard = document.getElementById("progressCard");
  if (progressCard) progressCard.style.display = "block";

  const submitArea = document.getElementById("submitArea");
  if (submitArea) submitArea.style.display = "block";

  // Build true/false grouping card if needed
  let tfCardCreated = false;
  let tfBodyElem = null;

  data.forEach((q, i) => {
    if (q.type === "true_false") {
      if (!tfCardCreated) {
        tfCardCreated = true;
        const tfCard = document.createElement("article");
        tfCard.className = "question-card truefalse-card";
        tfCard.innerHTML = `
          <div class="question-head truefalse-card-head">
            <div class="q-num-badge tf-head-badge">
              <i data-lucide="check-square" style="width:16px;height:16px;"></i>
            </div>
            <h3 class="q-text tf-head-title">أسئلة الصح والخطأ</h3>
          </div>
          <div class="truefalse-table-wrapper">
            <div class="truefalse-table-header">
              <div class="tf-col-title">الفقرة / السؤال</div>
              <div class="tf-col-head tf-col-true">🟢 صح</div>
              <div class="tf-col-head tf-col-false">🔴 خطأ</div>
            </div>
            <div class="truefalse-table-body" id="tfTableBody"></div>
          </div>
        `;
        container.appendChild(tfCard);
        tfBodyElem = tfCard.querySelector("#tfTableBody");
      }

      const esc = typeof escapeHtml === "function" ? escapeHtml : (v) => String(v == null ? "" : v);
      const row = document.createElement("div");
      row.className = "truefalse-row";
      row.id = `q-card-${i}`;
      row.innerHTML = `
        <div class="truefalse-question">
          <span class="q-num-badge">${i + 1}</span>
          <span class="truefalse-text">${esc(q.question)}</span>
        </div>
        <label class="tf-label tf-true opt-label" id="opt-${i}-1" title="صح">
          <input type="checkbox" name="q${i}" value="1" onchange="selectTfOption(this); updateProgress();" class="custom-tf-box true-box">
        </label>
        <label class="tf-label tf-false opt-label" id="opt-${i}-0" title="خطأ">
          <input type="checkbox" name="q${i}" value="0" onchange="selectTfOption(this); updateProgress();" class="custom-tf-box false-box">
        </label>
      `;
      tfBodyElem.appendChild(row);
    } else if (q.type === "matching") {
      const esc = typeof escapeHtml === "function" ? escapeHtml : (v) => String(v == null ? "" : v);
      const card = document.createElement("article");
      card.className = "question-card";
      card.id = `q-card-${i}`;
      card.innerHTML = `
        <div class="question-head">
          <div class="q-num-badge">${i + 1}</div>
          <h3 class="q-text">${esc(q.question || q.title || "توصيل الكلمات بين العمودين")}</h3>
        </div>
        <div class="options">
          <div id="matching-host-${i}"></div>
        </div>
      `;
      container.appendChild(card);

      const hostElem = card.querySelector(`#matching-host-${i}`);
      if (typeof MatchingQuestionEngine !== "undefined") {
        const engine = new MatchingQuestionEngine({
          container: hostElem,
          question: q,
          questionIndex: i,
          onChange: () => updateProgress()
        });
        window.matchingEngines[i] = engine;
      }
    } else {
      const esc = typeof escapeHtml === "function" ? escapeHtml : (v) => String(v == null ? "" : v);
      const card = document.createElement("article");
      card.className = "question-card";
      card.id = `q-card-${i}`;

      const optionsHtml = (q.options || []).map((o, j) => `
        <label class="opt-label option" id="opt-${i}-${j}">
          <input type="radio" name="q${i}" value="${j}" onchange="updateProgress();">
          <span class="opt-radio-circle"></span>
          <span>${esc(o)}</span>
        </label>
      `).join("");

      card.innerHTML = `
        <div class="question-head">
          <div class="q-num-badge">${i + 1}</div>
          <h3 class="q-text">${esc(q.question)}</h3>
        </div>
        <div class="options">${optionsHtml}</div>
      `;
      container.appendChild(card);
    }
  });

  const lockedOverlay = document.getElementById("lockedOverlay");
  const questionsArea = document.getElementById("questionsArea");
  if (questionsArea) {
    questionsArea.classList.remove("locked", "disabled-area");
  }
  if (lockedOverlay) {
    lockedOverlay.classList.remove("visible");
    lockedOverlay.style.display = "none";
  }

  updateProgress();
  if (typeof window.updateDiagnosticsUI === "function") {
    window.updateDiagnosticsUI();
  }
  if (window.lucide) {
    window.lucide.createIcons();
  }
}

function getUnansweredQuestions() {
  const unanswered = [];
  (window.questions || []).forEach((q, i) => {
    let isAns = false;
    if (q.type === "matching") {
      const engine = window.matchingEngines ? window.matchingEngines[i] : null;
      if (engine && typeof engine.isComplete === "function" && engine.isComplete()) {
        isAns = true;
      }
    } else {
      const checked = document.querySelector(`input[name="q${i}"]:checked`);
      if (checked) isAns = true;
    }
    if (!isAns) {
      let typeLabel = "اختيار من متعدد";
      if (q.type === "true_false") typeLabel = "صح أو خطأ";
      else if (q.type === "matching") typeLabel = "صل الكلمات";

      unanswered.push({
        index: i,
        num: i + 1,
        type: q.type || "choice",
        typeLabel: typeLabel,
        questionText: q.question || q.title || `السؤال رقم ${i + 1}`
      });
    }
  });
  return unanswered;
}

function formatUnansweredArabicMessage(unanswered) {
  const count = unanswered.length;
  const numbersList = unanswered.map(u => u.num);

  if (count === 1) {
    return {
      heading: `تنبيه: لديك سؤال واحد لم تجب عليه (السؤال ${numbersList[0]})!`,
      subtext: `هل ترغب في العودة لحل السؤال ${numbersList[0]} والحصول على الدرجة كاملة، أم تسليم الإجابات كما هي؟`
    };
  } else if (count === 2) {
    return {
      heading: `تنبيه: لديك سؤالان لم تجب عنهما (السؤال ${numbersList[0]} و ${numbersList[1]})!`,
      subtext: `هل ترغب في العودة لإكمالهما والحصول على الدرجة كاملة، أم تسليم الإجابات كما هي؟`
    };
  } else if (count <= 10) {
    const listStr = numbersList.slice(0, 5).join(" و ") + (numbersList.length > 5 ? "..." : "");
    return {
      heading: `تنبيه: لديك ${count} أسئلة لم تجب عليها (الأسئلة ${listStr})!`,
      subtext: `هل ترغب في العودة لإكمال هذه الأسئلة الشاغرة والحصول على أفضل تقييم، أم تسليم الإجابات كما هي؟`
    };
  } else {
    return {
      heading: `تنبيه: لديك ${count} سؤالاً لم تجب عليها بعد!`,
      subtext: `هل ترغب في العودة لإكمال أسئلة الاختبار المتبقية، أم تسليم الإجابات كما هي؟`
    };
  }
}

function showPreSubmitModal(unansweredList) {
  const modal = document.getElementById("preSubmitModal");
  if (!modal) return;

  const msg = formatUnansweredArabicMessage(unansweredList);
  const headingElem = document.getElementById("preSubmitAlertHeading");
  const subtextElem = document.getElementById("preSubmitAlertSubtext");
  const chipsGrid = document.getElementById("preSubmitChipsGrid");

  if (headingElem) headingElem.textContent = msg.heading;
  if (subtextElem) subtextElem.textContent = msg.subtext;

  if (chipsGrid) {
    chipsGrid.innerHTML = unansweredList.map(u => `
      <div class="presubmit-q-chip" onclick="jumpToUnansweredQuestion(${u.index})" title="انتقل إلى السؤال ${u.num}">
        <span class="chip-num">${u.num}</span>
        <span>السؤال ${u.num} (${u.typeLabel})</span>
      </div>
    `).join("");
  }

  modal.classList.add("active");
  if (window.lucide) {
    window.lucide.createIcons({ root: modal });
  }
}

function closePreSubmitModal() {
  const modal = document.getElementById("preSubmitModal");
  if (modal) modal.classList.remove("active");
}

function jumpToUnansweredQuestion(index) {
  closePreSubmitModal();
  const card = document.getElementById(`q-card-${index}`);
  if (card) {
    card.scrollIntoView({ behavior: "smooth", block: "center" });
    card.classList.remove("target-unanswered-pulse");
    void card.offsetWidth; // force reflow
    card.classList.add("target-unanswered-pulse");
    setTimeout(() => {
      card.classList.remove("target-unanswered-pulse");
    }, 2000);
  }
}

function jumpToFirstUnanswered() {
  const unanswered = getUnansweredQuestions();
  if (unanswered.length > 0) {
    jumpToUnansweredQuestion(unanswered[0].index);
  } else {
    closePreSubmitModal();
  }
}

function confirmForceSubmit() {
  closePreSubmitModal();
  if (typeof window.submitExam === "function") {
    window.submitExam(false, true);
  }
}

// Window exports
window.validateArabicTripleName = validateArabicTripleName;
window.resetExamAnswers = resetExamAnswers;
window.onNameInput = onNameInput;
window.executeNameValidation = executeNameValidation;
window.checkStudentName = checkStudentName;
window.updateProgress = updateProgress;
window.scrollToQuestion = scrollToQuestion;
window.selectTfOption = selectTfOption;
window.buildQuestions = buildQuestions;
window.getUnansweredQuestions = getUnansweredQuestions;
window.showPreSubmitModal = showPreSubmitModal;
window.closePreSubmitModal = closePreSubmitModal;
window.jumpToUnansweredQuestion = jumpToUnansweredQuestion;
window.jumpToFirstUnanswered = jumpToFirstUnanswered;
window.confirmForceSubmit = confirmForceSubmit;
