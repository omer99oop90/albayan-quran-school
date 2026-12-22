/* ============================================================================
   ALBAYAN RECORDS CENTER ENGINE (مركز السجلات — المحرك المشترك)
   Shared template registry, presets, circle bindings, and Firebase RTDB sync
   Used by: records_center.html, roster.html, circles.html
   ============================================================================ */
(function (global) {
  "use strict";

  const STORAGE_KEY = "albayan_records_center_v1";
  const DEFAULT_RTDB_URL = "https://bayan-56e77-default-rtdb.asia-southeast1.firebasedatabase.app";

  function getRtdbBase() {
    try {
      if (global.AlbayanFirebaseConfig && typeof global.AlbayanFirebaseConfig.getDatabaseUrl === "function") {
        return String(global.AlbayanFirebaseConfig.getDatabaseUrl() || DEFAULT_RTDB_URL).replace(/\/+$/, "");
      }
    } catch (e) {}
    return DEFAULT_RTDB_URL;
  }

  function normalizeCircleKey(id) {
    if (id === undefined || id === null || id === "") return "";
    let s = String(id).trim();
    if (/^circles_/i.test(s)) s = s.replace(/^circles_/i, "");
    return s;
  }

  function cloneDeep(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  /* --------------------------------------------------------------------------
     Built-in Studio Presets (قوالب جاهزة احترافية)
     -------------------------------------------------------------------------- */
  const BUILTIN_PRESETS = [
    {
      id: "tpl_standard_quran",
      name: "السجل القرآني الشامل",
      description: "السجل الرسمي المتكامل للحفظ والمراجعة والسرد والحضور والنشاط والمواد المصاحبة (200 درجة).",
      category: "quran",
      accentColor: "#2563eb",
      icon: "book-open",
      isSystemDefault: true,
      attendancePenalty: 0.5,
      passThreshold: 50,
      excellentThreshold: 90,
      showTotal: true,
      showPercentage: true,
      showGradeBadge: false,
      columns: [
        { key: "memo", label: "مقدار الحفظ", type: "surah_range", enabled: true },
        { key: "memo_pages", label: "أوجه الحفظ", type: "auto_pages", unit: "وجه", enabled: true },
        { key: "memo_grade", label: "علامة الحفظ", type: "mark", maxMark: 40, includeInTotal: true, enabled: true },
        { key: "rev", label: "مقدار المراجعة", type: "surah_range", enabled: true },
        { key: "sard_pages", label: "أوجه السرد", type: "number", unit: "وجه", enabled: true },
        { key: "rev_grade", label: "علامة المراجعة", type: "mark", maxMark: 30, includeInTotal: true, enabled: true },
        { key: "absent_days", label: "أيام الغياب", type: "absent_days", unit: "أيام", enabled: true },
        { key: "attendance_mark", label: "علامة الحضور", type: "auto_attendance", maxMark: 30, includeInTotal: true, enabled: true },
        { key: "activity_mark", label: "علامة النشاط", type: "mark", maxMark: 20, includeInTotal: true, enabled: true },
        { key: "fiqh", label: "الفقه", type: "mark", group: "المواد المصاحبة", maxMark: 20, includeInTotal: true, enabled: true },
        { key: "tafsir", label: "التفسير", type: "mark", group: "المواد المصاحبة", maxMark: 20, includeInTotal: true, enabled: true },
        { key: "adhkar", label: "الأذكار", type: "mark", group: "المواد المصاحبة", maxMark: 20, includeInTotal: true, enabled: true },
        { key: "seerah", label: "السيرة", type: "mark", group: "المواد المصاحبة", maxMark: 20, includeInTotal: true, enabled: true }
      ]
    },
    {
      id: "tpl_talqeen_kids",
      name: "سجل حلقات التلقين والبراعم",
      description: "سجل مبسط ومرن لحلقات الصغار والمبتدئين يركز على التلقين والنطق السليم والسلوك والأذكار (100 درجة).",
      category: "talqeen",
      accentColor: "#059669",
      icon: "sparkles",
      isSystemDefault: false,
      attendancePenalty: 1,
      passThreshold: 50,
      excellentThreshold: 90,
      showTotal: true,
      showPercentage: true,
      showGradeBadge: true,
      columns: [
        { key: "memo", label: "مقدار التلقين", type: "surah_range", enabled: true },
        { key: "memo_pages", label: "الأوجه المنجزة", type: "auto_pages", unit: "وجه", enabled: true },
        { key: "memo_grade", label: "إتقان التلقين", type: "mark", maxMark: 40, includeInTotal: true, enabled: true },
        { key: "custom_pronunciation", label: "النطق والتلاوة", type: "mark", maxMark: 20, includeInTotal: true, enabled: true },
        { key: "absent_days", label: "أيام الغياب", type: "absent_days", unit: "أيام", enabled: true },
        { key: "attendance_mark", label: "الحضور والانضباط", type: "auto_attendance", maxMark: 20, includeInTotal: true, enabled: true },
        { key: "adhkar", label: "الأذكار والآداب", type: "mark", maxMark: 20, includeInTotal: true, enabled: true },
        { key: "custom_behavior_level", label: "السلوك والتفاعل", type: "select", options: ["متميز", "جيد جداً", "جيد", "يحتاج تشجيع"], enabled: true },
        { key: "custom_teacher_note", label: "ملاحظة المعلم", type: "text", enabled: true }
      ]
    },
    {
      id: "tpl_huffaz_revision",
      name: "سجل المراجعة والتثبيت للحفاظ",
      description: "مصمم لحلقات الإتقان والسرد والمراجعة الكبرى مع تقييم التجويد والأداء (100 درجة).",
      category: "revision",
      accentColor: "#7c3aed",
      icon: "award",
      isSystemDefault: false,
      attendancePenalty: 0.5,
      passThreshold: 60,
      excellentThreshold: 92,
      showTotal: true,
      showPercentage: true,
      showGradeBadge: true,
      columns: [
        { key: "rev", label: "نطاق المراجعة", type: "surah_range", enabled: true },
        { key: "sard_pages", label: "أوجه السرد", type: "number", unit: "وجه", enabled: true },
        { key: "rev_grade", label: "إتقان السرد", type: "mark", maxMark: 50, includeInTotal: true, enabled: true },
        { key: "custom_tajweed_perf", label: "التجويد والأداء", type: "mark", maxMark: 20, includeInTotal: true, enabled: true },
        { key: "absent_days", label: "أيام الغياب", type: "absent_days", unit: "أيام", enabled: true },
        { key: "attendance_mark", label: "علامة الحضور", type: "auto_attendance", maxMark: 20, includeInTotal: true, enabled: true },
        { key: "activity_mark", label: "الاختبار الدوري", type: "mark", maxMark: 10, includeInTotal: true, enabled: true },
        { key: "custom_sard_status", label: "حالة التثبيت", type: "select", options: ["متقن", "قيد التثبيت", "يحتاج إعادة"], enabled: true }
      ]
    },
    {
      id: "tpl_tajweed_correction",
      name: "سجل التجويد وتصحيح التلاوة",
      description: "مخصص لحلقات تحسين التلاوة وتطبيق أحكام التجويد ومخارج الحروف (100 درجة).",
      category: "tajweed",
      accentColor: "#0891b2",
      icon: "mic",
      isSystemDefault: false,
      attendancePenalty: 1,
      passThreshold: 55,
      excellentThreshold: 90,
      showTotal: true,
      showPercentage: true,
      showGradeBadge: true,
      columns: [
        { key: "memo", label: "مقدار التلاوة", type: "surah_range", enabled: true },
        { key: "custom_makharij", label: "مخارج الحروف", type: "mark", group: "تقييم التجويد", maxMark: 30, includeInTotal: true, enabled: true },
        { key: "custom_ahkam", label: "أحكام التجويد", type: "mark", group: "تقييم التجويد", maxMark: 30, includeInTotal: true, enabled: true },
        { key: "custom_fluency", label: "الطلاقة والأداء", type: "mark", group: "تقييم التجويد", maxMark: 20, includeInTotal: true, enabled: true },
        { key: "absent_days", label: "أيام الغياب", type: "absent_days", unit: "أيام", enabled: true },
        { key: "attendance_mark", label: "علامة الحضور", type: "auto_attendance", maxMark: 20, includeInTotal: true, enabled: true },
        { key: "custom_reading_level", label: "مستوى القراءة", type: "select", options: ["متقدم", "متوسط", "مبتدئ"], enabled: true }
      ]
    },
    {
      id: "tpl_intensive_course",
      name: "سجل الدورات المكثفة",
      description: "سجل متكامل للدورات الصيفية والموسمية يجمع الحفظ المكثف والمراجعة والتجويد (150 درجة).",
      category: "intensive",
      accentColor: "#d97706",
      icon: "zap",
      isSystemDefault: false,
      attendancePenalty: 1,
      passThreshold: 50,
      excellentThreshold: 90,
      showTotal: true,
      showPercentage: true,
      showGradeBadge: true,
      columns: [
        { key: "memo", label: "مقدار الحفظ", type: "surah_range", enabled: true },
        { key: "memo_pages", label: "أوجه الحفظ", type: "auto_pages", unit: "وجه", enabled: true },
        { key: "memo_grade", label: "علامة الحفظ", type: "mark", maxMark: 50, includeInTotal: true, enabled: true },
        { key: "rev", label: "مقدار المراجعة", type: "surah_range", enabled: true },
        { key: "sard_pages", label: "أوجه السرد", type: "number", unit: "وجه", enabled: true },
        { key: "rev_grade", label: "علامة المراجعة", type: "mark", maxMark: 40, includeInTotal: true, enabled: true },
        { key: "custom_tajweed_score", label: "التجويد", type: "mark", maxMark: 20, includeInTotal: true, enabled: true },
        { key: "absent_days", label: "أيام الغياب", type: "absent_days", unit: "أيام", enabled: true },
        { key: "attendance_mark", label: "الحضور", type: "auto_attendance", maxMark: 20, includeInTotal: true, enabled: true },
        { key: "activity_mark", label: "الاختبار الختامي", type: "mark", maxMark: 20, includeInTotal: true, enabled: true }
      ]
    }
  ];

  /* Available standard blocks that can be quickly added in the Studio */
  const COLUMN_LIBRARY = [
    { key: "memo", label: "مقدار الحفظ", type: "surah_range" },
    { key: "memo_pages", label: "أوجه الحفظ", type: "auto_pages", unit: "وجه" },
    { key: "memo_grade", label: "علامة الحفظ", type: "mark", maxMark: 40, includeInTotal: true },
    { key: "rev", label: "مقدار المراجعة", type: "surah_range" },
    { key: "sard_pages", label: "أوجه السرد", type: "number", unit: "وجه" },
    { key: "rev_grade", label: "علامة المراجعة", type: "mark", maxMark: 30, includeInTotal: true },
    { key: "absent_days", label: "أيام الغياب", type: "absent_days", unit: "أيام" },
    { key: "attendance_mark", label: "علامة الحضور", type: "auto_attendance", maxMark: 30, includeInTotal: true },
    { key: "activity_mark", label: "علامة النشاط", type: "mark", maxMark: 20, includeInTotal: true },
    { key: "fiqh", label: "الفقه", type: "mark", group: "المواد المصاحبة", maxMark: 20, includeInTotal: true },
    { key: "tafsir", label: "التفسير", type: "mark", group: "المواد المصاحبة", maxMark: 20, includeInTotal: true },
    { key: "adhkar", label: "الأذكار", type: "mark", group: "المواد المصاحبة", maxMark: 20, includeInTotal: true },
    { key: "seerah", label: "السيرة", type: "mark", group: "المواد المصاحبة", maxMark: 20, includeInTotal: true }
  ];

  function createDefaultState() {
    return {
      version: 1,
      defaultTemplateId: "tpl_standard_quran",
      templates: cloneDeep(BUILTIN_PRESETS),
      circleBindings: {},
      updatedAt: new Date().toISOString()
    };
  }

  function sanitizeColumn(col, idx) {
    if (!col || typeof col !== "object") return null;
    const allowedTypes = new Set([
      "surah_range", "auto_pages", "number", "absent_days",
      "auto_attendance", "mark", "text", "select"
    ]);
    const type = allowedTypes.has(col.type) ? col.type : "mark";
    const key = String(col.key || `custom_col_${idx + 1}`).replace(/[^a-zA-Z0-9_]/g, "_");
    const out = {
      key,
      label: String(col.label || "عمود جديد").trim() || "عمود جديد",
      type,
      enabled: col.enabled !== false
    };
    if (col.group && String(col.group).trim()) {
      out.group = String(col.group).trim();
    }
    if (type === "mark" || type === "auto_attendance") {
      const m = parseFloat(col.maxMark);
      out.maxMark = Number.isFinite(m) && m > 0 ? Math.round(m * 10) / 10 : 20;
      out.includeInTotal = col.includeInTotal !== false;
    }
    if (col.unit && String(col.unit).trim()) {
      out.unit = String(col.unit).trim();
    }
    if (type === "select") {
      const opts = Array.isArray(col.options)
        ? col.options.map(o => String(o).trim()).filter(Boolean)
        : ["ممتاز", "جيد جداً", "جيد", "يحتاج متابعة"];
      out.options = opts.length > 0 ? opts : ["ممتاز", "جيد جداً", "جيد"];
    }
    return out;
  }

  function sanitizeTemplate(tpl, idx) {
    if (!tpl || typeof tpl !== "object") return null;
    const id = String(tpl.id || `tpl_custom_${Date.now()}_${idx || 0}`).replace(/[^a-zA-Z0-9_-]/g, "_");
    const rawCols = Array.isArray(tpl.columns)
      ? tpl.columns
      : (tpl.columns && typeof tpl.columns === "object" ? Object.values(tpl.columns) : []);
    const seenKeys = new Set();
    const columns = [];
    rawCols.forEach((c, ci) => {
      const sc = sanitizeColumn(c, ci);
      if (sc && !seenKeys.has(sc.key)) {
        seenKeys.add(sc.key);
        columns.push(sc);
      }
    });
    const penalty = parseFloat(tpl.attendancePenalty);
    const passT = parseFloat(tpl.passThreshold);
    const excT = parseFloat(tpl.excellentThreshold);
    return {
      id,
      name: String(tpl.name || "سجل مخصص").trim() || "سجل مخصص",
      description: String(tpl.description || "").trim(),
      category: String(tpl.category || "custom"),
      accentColor: /^#[0-9a-fA-F]{3,8}$/.test(String(tpl.accentColor || "")) ? tpl.accentColor : "#2563eb",
      icon: String(tpl.icon || "clipboard-list"),
      isSystemDefault: Boolean(tpl.isSystemDefault || id === "tpl_standard_quran"),
      attendancePenalty: Number.isFinite(penalty) && penalty >= 0 ? penalty : 0.5,
      passThreshold: Number.isFinite(passT) && passT >= 0 && passT <= 100 ? passT : 50,
      excellentThreshold: Number.isFinite(excT) && excT >= 0 && excT <= 100 ? excT : 90,
      showTotal: tpl.showTotal !== false,
      showPercentage: tpl.showPercentage !== false,
      showGradeBadge: Boolean(tpl.showGradeBadge),
      columns: columns.length > 0 ? columns : cloneDeep(BUILTIN_PRESETS[0].columns)
    };
  }

  function sanitizeState(raw) {
    if (!raw || typeof raw !== "object") return createDefaultState();
    const rawList = Array.isArray(raw.templates)
      ? raw.templates
      : (raw.templates && typeof raw.templates === "object" ? Object.values(raw.templates) : []);
    const templates = [];
    const seenIds = new Set();
    rawList.forEach((t, i) => {
      const st = sanitizeTemplate(t, i);
      if (st && !seenIds.has(st.id)) {
        seenIds.add(st.id);
        templates.push(st);
      }
    });
    // Guarantee system default exists
    if (!seenIds.has("tpl_standard_quran")) {
      templates.unshift(cloneDeep(BUILTIN_PRESETS[0]));
      seenIds.add("tpl_standard_quran");
    }
    const defaultTemplateId = seenIds.has(raw.defaultTemplateId)
      ? raw.defaultTemplateId
      : "tpl_standard_quran";

    const circleBindings = {};
    if (raw.circleBindings && typeof raw.circleBindings === "object") {
      Object.entries(raw.circleBindings).forEach(([cid, tid]) => {
        const cleanCid = normalizeCircleKey(cid);
        if (cleanCid && tid && seenIds.has(String(tid))) {
          circleBindings[cleanCid] = String(tid);
        }
      });
    }

    return {
      version: 1,
      defaultTemplateId,
      templates,
      circleBindings,
      updatedAt: raw.updatedAt || new Date().toISOString()
    };
  }

  function loadStateLocal() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        return sanitizeState(JSON.parse(raw));
      }
    } catch (e) {}
    const def = createDefaultState();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(def));
    } catch (e) {}
    return def;
  }

  function saveStateLocal(state) {
    const clean = sanitizeState(state);
    clean.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
    } catch (e) {}
    try {
      global.dispatchEvent(new CustomEvent("albayan:records-center-updated", { detail: clean }));
    } catch (e) {}
    return clean;
  }

  async function syncFromCloud(timeoutMs = 5000) {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return loadStateLocal();
    }
    const localState = loadStateLocal();
    try {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), timeoutMs);
      const res = await fetch(`${getRtdbBase()}/settings/records_center.json`, {
        signal: ctrl.signal,
        cache: "no-store"
      });
      clearTimeout(tid);
      if (res && res.ok) {
        const remote = await res.json().catch(() => null);
        if (remote && typeof remote === "object" && remote.templates) {
          const cleanRemote = sanitizeState(remote);
          const localTs = Date.parse(localState.updatedAt || 0) || 0;
          const remoteTs = Date.parse(cleanRemote.updatedAt || 0) || 0;
          if (remoteTs >= localTs || !localStorage.getItem(STORAGE_KEY)) {
            saveStateLocal(cleanRemote);
            return cleanRemote;
          }
        }
      }
    } catch (e) {}
    return localState;
  }

  async function saveState(state) {
    const clean = saveStateLocal(state);
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return { ok: true, synced: false, state: clean };
    }
    try {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 7000);
      const res = await fetch(`${getRtdbBase()}/settings/records_center.json`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(clean),
        signal: ctrl.signal
      });
      clearTimeout(tid);
      return { ok: true, synced: Boolean(res && res.ok), state: clean };
    } catch (e) {
      return { ok: true, synced: false, state: clean };
    }
  }

  function getTemplateMaxTotal(template) {
    if (!template || !Array.isArray(template.columns)) return 200;
    let sum = 0;
    template.columns.forEach(c => {
      if (!c || c.enabled === false) return;
      if ((c.type === "mark" || c.type === "auto_attendance") && c.includeInTotal !== false) {
        const m = parseFloat(c.maxMark);
        if (Number.isFinite(m) && m > 0) sum += m;
      }
    });
    return Math.round(sum * 10) / 10;
  }

  function getEnabledColumns(template) {
    if (!template || !Array.isArray(template.columns)) return [];
    return template.columns.filter(c => c && c.enabled !== false);
  }

  function getVerbalGrade(percentage, template) {
    const pct = Number(percentage) || 0;
    const exc = (template && Number.isFinite(Number(template.excellentThreshold))) ? Number(template.excellentThreshold) : 90;
    const pass = (template && Number.isFinite(Number(template.passThreshold))) ? Number(template.passThreshold) : 50;
    if (pct >= exc) return { label: "ممتاز", tone: "excellent" };
    if (pct >= Math.max(pass + 25, exc - 10)) return { label: "جيد جداً", tone: "very-good" };
    if (pct >= Math.max(pass + 10, exc - 22)) return { label: "جيد", tone: "good" };
    if (pct >= pass) return { label: "مقبول", tone: "pass" };
    return { label: "يحتاج متابعة", tone: "weak" };
  }

  function getTemplates() {
    return loadStateLocal().templates;
  }

  function getTemplateById(templateId) {
    const st = loadStateLocal();
    return st.templates.find(t => t.id === templateId) || st.templates.find(t => t.id === st.defaultTemplateId) || st.templates[0];
  }

  function getTemplateForCircle(circleId) {
    const st = loadStateLocal();
    const cleanCid = normalizeCircleKey(circleId);
    const boundId = cleanCid && st.circleBindings ? st.circleBindings[cleanCid] : null;
    if (boundId) {
      const found = st.templates.find(t => t.id === boundId);
      if (found) return found;
    }
    return st.templates.find(t => t.id === st.defaultTemplateId) || st.templates[0];
  }

  function getBoundCircleIds(templateId) {
    const st = loadStateLocal();
    const out = [];
    Object.entries(st.circleBindings || {}).forEach(([cid, tid]) => {
      if (tid === templateId) out.push(cid);
    });
    return out;
  }

  async function bindCircleToTemplate(circleId, templateId) {
    const cleanCid = normalizeCircleKey(circleId);
    if (!cleanCid) return { ok: false };
    const st = loadStateLocal();
    if (!templateId || templateId === "default") {
      delete st.circleBindings[cleanCid];
    } else if (st.templates.some(t => t.id === templateId)) {
      st.circleBindings[cleanCid] = templateId;
    }
    return saveState(st);
  }

  async function bindMultipleCirclesToTemplate(circleIds, templateId) {
    const st = loadStateLocal();
    const targetSet = new Set((circleIds || []).map(normalizeCircleKey).filter(Boolean));
    // Remove circles that were previously bound to this template but unchecked
    Object.keys(st.circleBindings || {}).forEach(cid => {
      if (st.circleBindings[cid] === templateId && !targetSet.has(cid)) {
        delete st.circleBindings[cid];
      }
    });
    // Bind selected circles
    targetSet.forEach(cid => {
      st.circleBindings[cid] = templateId;
    });
    return saveState(st);
  }

  async function upsertTemplate(templateObj) {
    const st = loadStateLocal();
    const clean = sanitizeTemplate(templateObj);
    if (!clean) return { ok: false };
    const idx = st.templates.findIndex(t => t.id === clean.id);
    if (idx >= 0) {
      st.templates[idx] = clean;
    } else {
      st.templates.push(clean);
    }
    return saveState(st);
  }

  async function deleteTemplate(templateId) {
    const st = loadStateLocal();
    const target = st.templates.find(t => t.id === templateId);
    if (!target || target.isSystemDefault || templateId === "tpl_standard_quran") {
      return { ok: false, reason: "system_default" };
    }
    st.templates = st.templates.filter(t => t.id !== templateId);
    if (st.defaultTemplateId === templateId) {
      st.defaultTemplateId = "tpl_standard_quran";
    }
    Object.keys(st.circleBindings || {}).forEach(cid => {
      if (st.circleBindings[cid] === templateId) {
        delete st.circleBindings[cid];
      }
    });
    return saveState(st);
  }

  async function setDefaultTemplate(templateId) {
    const st = loadStateLocal();
    if (!st.templates.some(t => t.id === templateId)) return { ok: false };
    st.defaultTemplateId = templateId;
    return saveState(st);
  }

  function isStandardDefaultTemplate(template) {
    if (!template) return true;
    const cols = getEnabledColumns(template);
    const stdKeys = [
      "memo", "memo_pages", "memo_grade", "rev", "sard_pages", "rev_grade",
      "absent_days", "attendance_mark", "activity_mark", "fiqh", "tafsir", "adhkar", "seerah"
    ];
    if (cols.length !== stdKeys.length) return false;
    for (let i = 0; i < stdKeys.length; i++) {
      if (cols[i].key !== stdKeys[i]) return false;
    }
    return getTemplateMaxTotal(template) === 200 && !template.showGradeBadge && template.showTotal !== false && template.showPercentage !== false;
  }

  global.AlbayanRecordsCenter = {
    STORAGE_KEY,
    BUILTIN_PRESETS,
    COLUMN_LIBRARY,
    normalizeCircleKey,
    loadStateLocal,
    saveState,
    syncFromCloud,
    getTemplates,
    getTemplateById,
    getTemplateForCircle,
    getBoundCircleIds,
    getTemplateMaxTotal,
    getEnabledColumns,
    getVerbalGrade,
    isStandardDefaultTemplate,
    bindCircleToTemplate,
    bindMultipleCirclesToTemplate,
    upsertTemplate,
    deleteTemplate,
    setDefaultTemplate,
    sanitizeTemplate
  };
})(window);
