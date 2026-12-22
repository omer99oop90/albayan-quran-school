/**
 * Student Settings Page Logic
 * - Theme Switcher (Light / Dark mode)
 * - Secret Passcode Management
 * - Student Profile Snapshot & Logout
 */

document.addEventListener("DOMContentLoaded", () => {
  initThemeSelectionUI();
  initFontSelectionUI();
  syncSettingsFirebaseUI();
  loadSettingsStudentProfile();
  const loading = document.getElementById("portalLoading");
  if (loading) loading.style.display = "none";
  if (window.lucide) {
    window.lucide.createIcons();
  }
});

function initFontSelectionUI() {
  const savedFont = localStorage.getItem("appFontFamily") || "Tajawal";
  document.querySelectorAll(".font-chip-btn").forEach(btn => {
    const isSelected = btn.getAttribute("data-font") === savedFont;
    btn.classList.toggle("active", isSelected);
    btn.setAttribute("aria-pressed", isSelected ? "true" : "false");
  });
}

function selectStudentFont(fontKey) {
  if (typeof window.applyAppFont === "function") {
    window.applyAppFont(fontKey);
  } else {
    try { localStorage.setItem("appFontFamily", fontKey); } catch (e) {}
  }
  initFontSelectionUI();
}
window.selectStudentFont = selectStudentFont;

async function loadSettingsStudentProfile() {
  const session = typeof getStudentSession === "function" ? getStudentSession() : null;
  const fallbackName = (session && (session.student_name || session.username)) || "الطالب";
  const renderSnapshot = (name, circle, teacher) => {
    const nameEl = document.getElementById("settingsStudentName");
    const initEl = document.getElementById("settingsStudentInitials");
    const circleEl = document.getElementById("settingsCircleName");
    const teacherEl = document.getElementById("settingsTeacherName");
    const cleanName = (name || "الطالب").trim();
    if (nameEl) nameEl.textContent = cleanName;
    if (initEl) {
      const parts = cleanName.split(/\s+/);
      initEl.textContent = parts.length >= 2 ? (parts[0][0] + " " + parts[1][0]) : cleanName.substring(0, 2);
    }
    if (circleEl) circleEl.textContent = circle && circle !== "غير محدد" ? `حلقة ${circle}` : "حلقة قرآنية";
    if (teacherEl) teacherEl.textContent = teacher && teacher !== "غير محدد" ? `الشيخ ${teacher}` : "كادر التحفيظ";
  };

  renderSnapshot(fallbackName, session && session.circle_name, session && session.teacher_name);

  if (typeof hydrateStudentProfile === "function" && session) {
    try {
      const profile = await hydrateStudentProfile(session);
      if (profile) {
        renderSnapshot(profile.name || fallbackName, profile.circle_name, profile.teacher_name);
      }
    } catch (e) {}
  }
}

function syncSettingsFirebaseUI() {
  const api = window.AlbayanFirebaseConfig;
  if (!api) return;
  const cfg = api.getConfig();
  const isCustom = api.isCustom();
  const label = document.getElementById("settingsDbHostLabel");
  const resetBtn = document.getElementById("settingsFbResetBtn");
  if (resetBtn) resetBtn.style.display = isCustom ? "block" : "none";
  if (label) {
    let host = cfg.databaseURL || "";
    try { host = new URL(cfg.databaseURL).hostname; } catch (e) {}
    label.textContent = isCustom ? host : "المدرسة الافتراضية";
  }
}

function setSettingsFbMsg(msg, isOk) {
  const box = document.getElementById("settingsFbMsg");
  if (!box) return;
  if (!msg) {
    box.style.display = "none";
    box.textContent = "";
    return;
  }
  box.textContent = msg;
  box.className = `alert-banner ${isOk ? "success" : "error"}`;
  box.style.display = "flex";
}

function openSettingsFirebaseModal() {
  const api = window.AlbayanFirebaseConfig;
  const modal = document.getElementById("settingsFbModal");
  if (!api || !modal) return;
  const cfg = api.getConfig();
  document.getElementById("settingsFbUrlInput").value = cfg.databaseURL || "";
  document.getElementById("settingsFbApiKeyInput").value = cfg.apiKey || "";
  document.getElementById("settingsFbProjectIdInput").value = cfg.projectId || "";
  setSettingsFbMsg("", true);
  syncSettingsFirebaseUI();
  modal.style.display = "flex";
  if (window.lucide) window.lucide.createIcons({ root: modal });
}

function closeSettingsFirebaseModal() {
  const modal = document.getElementById("settingsFbModal");
  if (modal) modal.style.display = "none";
}

async function testSettingsFirebaseConnection() {
  const api = window.AlbayanFirebaseConfig;
  const urlEl = document.getElementById("settingsFbUrlInput");
  const btn = document.getElementById("settingsFbTestBtn");
  if (!api || !urlEl) return;
  if (btn) btn.disabled = true;
  const res = await api.testConnection(urlEl.value);
  if (res.databaseURL) urlEl.value = res.databaseURL;
  setSettingsFbMsg(res.message, res.ok);
  if (btn) btn.disabled = false;
}

function handleSaveSettingsFirebaseConfig(e) {
  e.preventDefault();
  const api = window.AlbayanFirebaseConfig;
  if (!api) return;
  const urlEl = document.getElementById("settingsFbUrlInput");
  const keyEl = document.getElementById("settingsFbApiKeyInput");
  const projEl = document.getElementById("settingsFbProjectIdInput");
  const res = api.saveConfig({
    databaseURL: urlEl ? urlEl.value : "",
    apiKey: keyEl ? keyEl.value : "",
    projectId: projEl ? projEl.value : ""
  });
  if (!res.ok) {
    setSettingsFbMsg(res.error || "صيغة رابط قاعدة البيانات غير صالحة.", false);
    return;
  }
  closeSettingsFirebaseModal();
  if (res.urlChanged) {
    window.location.replace("login.html");
  } else {
    syncSettingsFirebaseUI();
  }
}

function resetSettingsFirebaseConfig() {
  const api = window.AlbayanFirebaseConfig;
  if (!api) return;
  const res = api.resetConfig();
  closeSettingsFirebaseModal();
  if (res.urlChanged) {
    window.location.replace("login.html");
  } else {
    syncSettingsFirebaseUI();
  }
}

function applySchoolConnectCodeInStudentApp() {
  const raw = (document.getElementById("settingsSchoolCodeInput")?.value || "").trim();
  if (!raw) {
    setSettingsFbMsg("يرجى لصق كود ربط المدرسة أولاً.", false);
    return;
  }
  try {
    let parsed = null;
    if (raw.startsWith("ALBAYAN-SCHOOL:")) {
      const b64 = raw.slice("ALBAYAN-SCHOOL:".length).trim();
      const json = decodeURIComponent(escape(atob(b64)));
      parsed = JSON.parse(json);
    } else if (/^https?:\/\//i.test(raw)) {
      parsed = { databaseURL: raw };
    } else {
      parsed = JSON.parse(raw);
    }
    if (!parsed || !parsed.databaseURL) {
      setSettingsFbMsg("كود الربط غير صالح. تأكد من نسخه كاملاً من تطبيق الإدارة.", false);
      return;
    }
    const urlEl = document.getElementById("settingsFbUrlInput");
    const keyEl = document.getElementById("settingsFbApiKeyInput");
    const projEl = document.getElementById("settingsFbProjectIdInput");
    if (urlEl) urlEl.value = parsed.databaseURL || "";
    if (keyEl) keyEl.value = parsed.apiKey || "";
    if (projEl) projEl.value = parsed.projectId || "";
    setSettingsFbMsg("تم استخراج إعدادات المدرسة بنجاح — اضغط «حفظ وتطبيق» لإكمال الربط.", true);
  } catch (e) {
    setSettingsFbMsg("تعذر قراءة كود الربط. تأكد من نسخه بشكل صحيح.", false);
  }
}

window.openSettingsFirebaseModal = openSettingsFirebaseModal;
window.closeSettingsFirebaseModal = closeSettingsFirebaseModal;
window.testSettingsFirebaseConnection = testSettingsFirebaseConnection;
window.handleSaveSettingsFirebaseConfig = handleSaveSettingsFirebaseConfig;
window.resetSettingsFirebaseConfig = resetSettingsFirebaseConfig;
window.applySchoolConnectCodeInStudentApp = applySchoolConnectCodeInStudentApp;

// 1. Theme Selection & Toggle
function initThemeSelectionUI() {
  const currentTheme = localStorage.getItem("appTheme") || localStorage.getItem("theme") || document.documentElement.getAttribute("data-theme") || "light";
  applyAppTheme(currentTheme, false);
}

function selectAppTheme(theme) {
  applyAppTheme(theme, true);
}

function applyAppTheme(theme, isUserAction = false) {
  const isDark = (theme === "dark");
  
  // Persist to storage (both keys for cross-page compatibility)
  try {
    localStorage.setItem("appTheme", theme);
    localStorage.setItem("theme", theme);
  } catch(e) {}

  // Apply to root <html> and <body>
  document.documentElement.setAttribute("data-theme", theme);
  if (isDark) {
    document.documentElement.classList.add("dark-theme");
    document.body.classList.add("dark-theme");
  } else {
    document.documentElement.classList.remove("dark-theme");
    document.body.classList.remove("dark-theme");
  }

  updateThemeCardsUI(theme);

  // Sync theme-color meta tag for browser mobile header
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute("content", isDark ? "#0b1329" : "#2563eb");
  }

  // Refresh icons
  if (window.safeCreateIcons) {
    window.safeCreateIcons();
  } else if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

function updateThemeCardsUI(theme) {
  const optLight = document.getElementById("themeOptLight");
  const optDark = document.getElementById("themeOptDark");

  if (optLight && optDark) {
    const isDark = theme === "dark";
    optDark.classList.toggle("active", isDark);
    optLight.classList.toggle("active", !isDark);
    optDark.setAttribute("aria-checked", isDark ? "true" : "false");
    optLight.setAttribute("aria-checked", isDark ? "false" : "true");
  }
}

// 2. Handle Passcode Change
async function handleSettingsChangeCode(e) {
  e.preventDefault();
  const oldCodeEl = document.getElementById("settingsOldCode");
  const newCodeEl = document.getElementById("settingsNewCode");
  const confirmCodeEl = document.getElementById("settingsConfirmCode");
  const oldCode = oldCodeEl.value.trim();
  const newCode = newCodeEl.value.trim();
  const confirmCode = confirmCodeEl.value.trim();
  const alertEl = document.getElementById("settingsAlertBanner");
  const btn = document.getElementById("settingsSaveCodeBtn");

  if (!alertEl || !btn) return;

  // Reset alert
  alertEl.style.display = "none";
  alertEl.className = "alert-banner";

  if (newCode.length < 3) {
    showAlert(alertEl, "الرمز السري الجديد يجب ألا يقل عن 3 خانات.", "error");
    return;
  }

  if (newCode !== confirmCode) {
    showAlert(alertEl, "الرمز السري الجديد وتأكيده غير متطابقين.", "error");
    return;
  }

  const onCodeUpdateSuccess = () => {
    showAlert(alertEl, "✓ تم تحديث رمز المرور بنجاح! احتفظ به للدخول في المرات القادمة.", "success");
    oldCodeEl.value = "";
    newCodeEl.value = "";
    confirmCodeEl.value = "";
  };

  btn.disabled = true;
  btn.innerHTML = `<div style="width:18px;height:18px;border:2.5px solid rgba(255,255,255,0.3);border-top-color:#fff;border-radius:50%;animation:spin 0.6s linear infinite;"></div><span>جاري حفظ الرمز...</span>`;

  try {
    if (!window.IS_CAPACITOR_APP) {
      const res = await fetch("/api/student/change-code", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": document.querySelector('meta[name="csrf-token"]')?.getAttribute("content") || ""
        },
        body: JSON.stringify({ old_code: oldCode, new_code: newCode })
      });
      const data = await res.json();

      if (res.ok && data.success) {
        onCodeUpdateSuccess();
        return;
      } else {
        showAlert(alertEl, data.message || "فشل في تحديث الرمز. تحقق من صحة الرمز الحالي.", "error");
        return;
      }
    }
  } catch (err) {}

  // Serverless / Capacitor Firebase PIN update with strict oldCode verification
  try {
    const u = (typeof getStudentSession === "function" ? getStudentSession() : null) || JSON.parse(localStorage.getItem("albayan_logged_user") || "{}");
    const studentName = (u.student_name || u.username || "").trim();
    const studentId = typeof normalizeEntityId === "function"
      ? normalizeEntityId(u.student_id !== undefined ? u.student_id : u.id, "students")
      : "";
    if (!studentName) {
      showAlert(alertEl, "تعذّر تحديد بيانات الطالب، يرجى إعادة تسجيل الدخول.", "error");
      return;
    }

    const fbBase = typeof getStudentFbBase === "function"
      ? getStudentFbBase()
      : "https://bayan-56e77-default-rtdb.asia-southeast1.firebasedatabase.app";

    let currentExpectedPin = "";
    let resolvedFbKey = u.fbKey || "";
    try {
      const stRes = await fetch(`${fbBase}/students.json`, { cache: "no-store" });
      if (stRes.ok) {
        const raw = await stRes.json();
        if (raw && typeof raw === "object") {
          const entries = Array.isArray(raw) ? raw.map((v, i) => [String(i), v]) : Object.entries(raw);
          for (const [k, s] of entries) {
            if (typeof isRecordDeleted === "function" ? isRecordDeleted(s) : (!s || s.deleted)) continue;
            const sid = typeof normalizeEntityId === "function"
              ? (normalizeEntityId(s.id !== undefined ? s.id : s.local_id, "students") || normalizeEntityId(k, "students"))
              : String(s.id || k);
            const sName = String(s.name || s.student_name || "").trim();
            if ((studentId && sid && studentId === sid) || (!studentId && typeof isNameMatch === "function" && isNameMatch(sName, studentName))) {
              resolvedFbKey = k;
              currentExpectedPin = typeof extractStudentPin === "function" ? extractStudentPin(s) : String(s.passcode || s.code || "").trim();
              break;
            }
          }
        }
      }
    } catch (netErr) {}

    const authCacheKey = "albayan_student_auth_cache_" + (typeof normalizeArabicName === "function" ? normalizeArabicName(studentName) : studentName);
    let cachedAuth = null;
    try { cachedAuth = JSON.parse(localStorage.getItem(authCacheKey) || "null"); } catch (e) {}
    if (!currentExpectedPin && cachedAuth && cachedAuth.pin) {
      currentExpectedPin = String(cachedAuth.pin).trim();
    }

    if (currentExpectedPin && oldCode !== currentExpectedPin) {
      showAlert(alertEl, "الرمز السري الحالي غير صحيح.", "error");
      return;
    }

    if (typeof resolveStudentRecordKeyAndPatch === "function") {
      const patchRes = await resolveStudentRecordKeyAndPatch(
        { id: studentId, fbKey: resolvedFbKey, student_name: studentName },
        { code: newCode, passcode: newCode, has_code: true, updated_at: new Date().toISOString() },
        fbBase
      );
      if (!patchRes || !patchRes.ok) {
        showAlert(alertEl, "تعذّر حفظ الرمز في السحابة، يرجى التحقق من اتصال الإنترنت.", "error");
        return;
      }
      resolvedFbKey = patchRes.key || resolvedFbKey;
    }

    try {
      localStorage.setItem(authCacheKey, JSON.stringify({
        student_id: studentId || null,
        fbKey: resolvedFbKey || null,
        circle_id: u.circle_id || null,
        student_name: studentName,
        pin: newCode,
        updated_at: Date.now()
      }));
    } catch (e) {}
    onCodeUpdateSuccess();
  } catch (e) {
    showAlert(alertEl, "تعذّر حفظ الرمز، يرجى المحاولة لاحقاً.", "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<i data-lucide="save" style="width:17px; height:17px;"></i><span>حفظ رمز المرور الجديد</span>`;
    if (window.lucide) window.lucide.createIcons();
  }
}

function showAlert(el, msg, type) {
  el.textContent = msg;
  el.className = `alert-banner ${type}`;
  el.style.display = "flex";
  el.scrollIntoView({ behavior: "smooth", block: "nearest" });
}
