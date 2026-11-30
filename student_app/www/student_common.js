/**
 * Shared Student Portal Utilities, Identity Guard, Sanitization & Cloud Sync
 * مدرسة البيان لتعليم القرآن الكريم - بوابة الطالب الحصرية
 */

/**
 * Resolve active Firebase Realtime Database base URL from AlbayanFirebaseConfig.
 */
function getStudentFbBase() {
  if (window.AlbayanFirebaseConfig && typeof window.AlbayanFirebaseConfig.getDatabaseUrl === "function") {
    return String(window.AlbayanFirebaseConfig.getDatabaseUrl() || "").replace(/\/+$/, "");
  }
  return "https://bayan-56e77-default-rtdb.asia-southeast1.firebasedatabase.app";
}

/**
 * Safely escape untrusted strings before rendering into HTML templates.
 */
function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/**
 * Canonical ID normalizer (strips prefixes like students_12 -> "12").
 */
function normalizeEntityId(rawId, prefix = "") {
  if (rawId === null || rawId === undefined || rawId === "") return "";
  let s = String(rawId).trim();
  if (prefix) {
    s = s.replace(new RegExp("^" + prefix + "_?", "i"), "").trim();
  }
  s = s.replace(/^(students_|circles_|exams_|results_|student_records_)/i, "").trim();
  return s;
}

/**
 * Soft-deletion predicate consistent with Staff RTDB tombstones.
 */
function isRecordDeleted(obj) {
  return Boolean(
    !obj ||
    typeof obj !== "object" ||
    obj.deleted === true ||
    obj.deleted === 1 ||
    obj.is_deleted === 1 ||
    obj.is_deleted === "1" ||
    obj.is_deleted === true
  );
}

/**
 * Normalize an Arabic name for diacritic/alef/taa-marbuta tolerant comparison.
 */
function normalizeArabicName(name) {
  if (!name) return "";
  let s = String(name).trim();
  s = s.replace(/[\u064B-\u065F\u0670\u0640]/g, "");
  s = s.replace(/[أإآٱ]/g, "ا");
  s = s.replace(/[ةه]/g, "ه");
  s = s.replace(/[ىي]/g, "ي");
  s = s.replace(/[ؤ]/g, "و");
  s = s.replace(/[ئ]/g, "ي");
  s = s.replace(/\bعبد\s+/g, "عبد");
  s = s.replace(/\bال\s+/g, "ال");
  s = s.replace(/[^\p{L}\p{N}\s]/gu, "");
  return s.split(/\s+/).join(" ").toLowerCase();
}

/**
 * Strict student name equality using Arabic normalization.
 * Never performs partial substring matching to prevent cross-student data leaks.
 */
function isNameMatch(n1, n2) {
  if (!n1 || !n2) return false;
  if (String(n1).trim() === String(n2).trim()) return true;
  const a = normalizeArabicName(n1);
  const b = normalizeArabicName(n2);
  if (!a || !b) return false;
  return a === b;
}

/**
 * Read current authenticated student session safely.
 */
function getStudentSession() {
  try {
    const raw = localStorage.getItem("albayan_logged_user");
    if (!raw) return null;
    const u = JSON.parse(raw);
    if (!u || typeof u !== "object") return null;
    return u;
  } catch (e) {
    return null;
  }
}

/**
 * Verify whether an RTDB record or exam result belongs to the active student.
 * Enforces immutable student_id comparison when both sides possess an ID.
 */
function doesRecordBelongToStudent(rec, studentSession) {
  if (!rec || typeof rec !== "object" || isRecordDeleted(rec)) return false;
  const session = studentSession || getStudentSession() || {};
  const sessionName = (session.student_name || session.display_name || session.username || "").trim();
  const sessionId = normalizeEntityId(session.student_id !== undefined ? session.student_id : session.id, "students");
  const recStudentId = normalizeEntityId(rec.student_id !== undefined ? rec.student_id : rec.local_student_id, "students");

  if (sessionId && recStudentId) {
    return sessionId === recStudentId;
  }
  const recName = (rec.student_name || rec.student || rec.name || "").trim();
  return Boolean(sessionName && recName && isNameMatch(recName, sessionName));
}

/**
 * Extract active PIN/passcode from a student node (supports both `passcode` and `code`).
 */
function extractStudentPin(studentObj) {
  if (!studentObj || typeof studentObj !== "object") return "";
  const raw = (studentObj.passcode !== undefined && studentObj.passcode !== null && String(studentObj.passcode).trim() !== "")
    ? studentObj.passcode
    : studentObj.code;
  return raw !== undefined && raw !== null ? String(raw).trim() : "";
}

/**
 * Fetch and hydrate student profile metadata (student_id, fbKey, circle_name, teacher_name)
 * with short local caching so both `mymark.js` and `about_me.js` share consistent profile state.
 */
async function hydrateStudentProfile(sessionUser, fbBaseOverride = null) {
  const session = sessionUser || getStudentSession() || {};
  const studentName = (session.student_name || session.display_name || session.username || "طالب البيان").trim();
  const fbBase = (fbBaseOverride || getStudentFbBase()).replace(/\/+$/, "");

  const profile = {
    id: normalizeEntityId(session.student_id !== undefined ? session.student_id : session.id, "students") || null,
    fbKey: session.fbKey || null,
    name: studentName,
    circle_id: session.circle_id || null,
    circle_name: session.circle_name || "حلقة قرآنية",
    teacher_name: session.teacher_name || "كادر التحفيظ"
  };

  let studentsRaw = null;
  let circlesRaw = null;
  try {
    const cs = JSON.parse(localStorage.getItem("albayan_student_portal_students") || "null");
    if (cs && cs.data && (Date.now() - cs.time < 300000)) studentsRaw = cs.data;
    const cc = JSON.parse(localStorage.getItem("albayan_student_portal_circles") || "null");
    if (cc && cc.data && (Date.now() - cc.time < 300000)) circlesRaw = cc.data;
  } catch (e) {}

  try {
    const fetches = [];
    if (!studentsRaw) fetches.push(fetch(`${fbBase}/students.json`, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null));
    else fetches.push(Promise.resolve(studentsRaw));
    if (!circlesRaw) fetches.push(fetch(`${fbBase}/circles.json`, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null));
    else fetches.push(Promise.resolve(circlesRaw));

    const [sRes, cRes] = await Promise.all(fetches);
    if (sRes && !studentsRaw) {
      studentsRaw = sRes;
      try { localStorage.setItem("albayan_student_portal_students", JSON.stringify({ time: Date.now(), data: sRes })); } catch (e) {}
    }
    if (cRes && !circlesRaw) {
      circlesRaw = cRes;
      try { localStorage.setItem("albayan_student_portal_circles", JSON.stringify({ time: Date.now(), data: cRes })); } catch (e) {}
    }
  } catch (e) {}

  if (studentsRaw && typeof studentsRaw === "object") {
    const entries = Array.isArray(studentsRaw)
      ? studentsRaw.map((v, i) => [String(i), v])
      : Object.entries(studentsRaw);
    for (const [k, s] of entries) {
      if (isRecordDeleted(s)) continue;
      const sid = normalizeEntityId(s.id !== undefined ? s.id : s.local_id, "students") || normalizeEntityId(k, "students");
      const sName = (s.name || s.student_name || "").trim();
      const idMatch = profile.id && sid && String(profile.id) === String(sid);
      const nameMatch = !profile.id && isNameMatch(sName, studentName);
      if (idMatch || nameMatch) {
        profile.id = sid || profile.id;
        profile.fbKey = k;
        profile.name = sName || profile.name;
        profile.circle_id = s.circle_id !== undefined ? s.circle_id : profile.circle_id;
        if (s.circle_name) profile.circle_name = s.circle_name;
        if (s.teacher_name) profile.teacher_name = s.teacher_name;
        break;
      }
    }
  }

  if (circlesRaw && typeof circlesRaw === "object") {
    const cList = Array.isArray(circlesRaw) ? circlesRaw : Object.values(circlesRaw);
    const cidNorm = normalizeEntityId(profile.circle_id, "circles");
    const matchedCircle = cList.find(c => {
      if (isRecordDeleted(c)) return false;
      const cId = normalizeEntityId(c.id !== undefined ? c.id : c.local_id, "circles");
      return (cidNorm && cId && cidNorm === cId) || (profile.circle_name && c.name && c.name === profile.circle_name);
    });
    if (matchedCircle) {
      profile.circle_name = matchedCircle.name || profile.circle_name;
      profile.teacher_name = matchedCircle.teacher_name || matchedCircle.teacher || profile.teacher_name;
    }
  }

  return profile;
}

/**
 * Safely resolve the exact RTDB student key and PATCH PIN fields (`code`, `passcode`, `has_code`).
 * Preserves all existing staff/student record fields by avoiding full-object PUT overwrites.
 */
async function resolveStudentRecordKeyAndPatch(studentRef, patchFields, fbBaseOverride = null) {
  const fbBase = (fbBaseOverride || getStudentFbBase()).replace(/\/+$/, "");
  let targetKey = studentRef && studentRef.fbKey ? String(studentRef.fbKey).trim() : "";
  const refId = normalizeEntityId(studentRef && (studentRef.student_id !== undefined ? studentRef.student_id : studentRef.id), "students");
  const refName = (studentRef && (studentRef.student_name || studentRef.name) || "").trim();

  if (!targetKey) {
    try {
      const res = await fetch(`${fbBase}/students.json`, { cache: "no-store" });
      if (res.ok) {
        const raw = await res.json();
        if (raw && typeof raw === "object") {
          const entries = Array.isArray(raw) ? raw.map((v, i) => [String(i), v]) : Object.entries(raw);
          for (const [k, s] of entries) {
            if (isRecordDeleted(s)) continue;
            const sid = normalizeEntityId(s.id !== undefined ? s.id : s.local_id, "students") || normalizeEntityId(k, "students");
            const sName = (s.name || s.student_name || "").trim();
            if ((refId && sid && refId === sid) || (!refId && refName && isNameMatch(sName, refName))) {
              targetKey = k;
              break;
            }
          }
        }
      }
    } catch (e) {}
  }

  if (!targetKey) {
    return { ok: false, reason: "KEY_NOT_FOUND" };
  }

  const patchRes = await fetch(`${fbBase}/students/${encodeURIComponent(targetKey)}.json`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patchFields)
  });

  if (!patchRes.ok) {
    return { ok: false, status: patchRes.status, reason: "PATCH_FAILED" };
  }

  // Invalidate short student cache so subsequent loads observe the updated PIN
  try { localStorage.removeItem("albayan_student_portal_students"); } catch (e) {}
  return { ok: true, key: targetKey };
}

/**
 * Offline Exam Result Outbox Queue & Replay
 */
const STUDENT_RESULTS_OUTBOX_KEY = "albayan_student_results_outbox";

function queueResultOutbox(resultPayload) {
  if (!resultPayload || typeof resultPayload !== "object") return;
  try {
    const queue = JSON.parse(localStorage.getItem(STUDENT_RESULTS_OUTBOX_KEY) || "[]");
    const list = Array.isArray(queue) ? queue : [];
    const dedupKey = `${resultPayload.exam_id}::${resultPayload.student_id || normalizeArabicName(resultPayload.student_name)}::${resultPayload.client_submission_id || resultPayload.timestamp}`;
    if (!list.some(item => item && item._outboxKey === dedupKey)) {
      list.push({ _outboxKey: dedupKey, payload: resultPayload, queued_at: Date.now() });
      localStorage.setItem(STUDENT_RESULTS_OUTBOX_KEY, JSON.stringify(list));
    }
  } catch (e) {}
}

async function flushResultOutbox(fbBaseOverride = null) {
  const fbBase = (fbBaseOverride || getStudentFbBase()).replace(/\/+$/, "");
  let list = [];
  try {
    const parsed = JSON.parse(localStorage.getItem(STUDENT_RESULTS_OUTBOX_KEY) || "[]");
    if (Array.isArray(parsed)) list = parsed;
  } catch (e) {
    return { flushed: 0, remaining: 0 };
  }
  if (list.length === 0) return { flushed: 0, remaining: 0 };

  const remaining = [];
  let flushed = 0;
  for (const item of list) {
    if (!item || !item.payload) continue;
    try {
      const res = await fetch(`${fbBase}/results.json`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(item.payload)
      });
      if (res.ok) {
        flushed++;
      } else {
        remaining.push(item);
      }
    } catch (e) {
      remaining.push(item);
    }
  }
  try {
    if (remaining.length > 0) {
      localStorage.setItem(STUDENT_RESULTS_OUTBOX_KEY, JSON.stringify(remaining));
    } else {
      localStorage.removeItem(STUDENT_RESULTS_OUTBOX_KEY);
    }
  } catch (e) {}
  return { flushed, remaining: remaining.length };
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    flushResultOutbox().catch(() => {});
  });
}

/**
 * Format a date string into dual Hijri/Gregorian representation via hijri_date.js.
 */
function getFormattedDualDate(dateStr) {
  if (window.HijriDate && typeof window.HijriDate.formatDualDate === "function") {
    const dual = window.HijriDate.formatDualDate(dateStr);
    if (dual && typeof dual === "object") {
      return dual.combined || dual.hijri || dateStr || "—";
    }
    return dual || dateStr || "—";
  }
  try {
    const d = dateStr ? new Date(dateStr) : new Date();
    return d.toLocaleDateString("ar-SA") + " هـ / " + d.toLocaleDateString("ar-EG") + " م";
  } catch (e) {
    return dateStr || "—";
  }
}

/**
 * Confirm and log out the current student, clearing local session keys while preserving device settings.
 */
async function studentLogout() {
  let ok = false;
  if (window.AlbayanDialog && window.AlbayanDialog.confirm) {
    ok = await AlbayanDialog.confirm("هل أنت متأكد من رغبتك في تسجيل الخروج من حسابك؟", "تسجيل الخروج", {
      confirmText: "تسجيل الخروج",
      cancelText: "إلغاء",
      isDestructive: true,
      type: "danger"
    });
  } else {
    ok = confirm("هل أنت متأكد من رغبتك في تسجيل الخروج؟");
  }
  if (!ok) return;

  try {
    if (!window.IS_CAPACITOR_APP) {
      await fetch("/api/logout", { method: "POST", credentials: "same-origin" });
    }
  } catch (e) {
    console.error("Logout error:", e);
  } finally {
    try {
      localStorage.removeItem("albayan_logged_user");
      localStorage.removeItem("albayan_saved_token");
      sessionStorage.clear();
    } catch (e) {}
    window.location.href = "login.html?logout=1";
  }
}

window.escapeHtml = escapeHtml;
window.getStudentFbBase = getStudentFbBase;
window.normalizeEntityId = normalizeEntityId;
window.isRecordDeleted = isRecordDeleted;
window.normalizeArabicName = normalizeArabicName;
window.isNameMatch = isNameMatch;
window.getStudentSession = getStudentSession;
window.doesRecordBelongToStudent = doesRecordBelongToStudent;
window.extractStudentPin = extractStudentPin;
window.hydrateStudentProfile = hydrateStudentProfile;
window.resolveStudentRecordKeyAndPatch = resolveStudentRecordKeyAndPatch;
window.queueResultOutbox = queueResultOutbox;
window.flushResultOutbox = flushResultOutbox;
