/* ============================================================================
   ALBAYAN RECORDS CENTER — EXCEL SPREADSHEET STUDIO CONTROLLER
   Gallery • Interactive Excel Sheet Designer • Circle Binding Manager
   ============================================================================ */
(function () {
  "use strict";

  const SWATCH_COLORS = [
    "#15803d", "#2563eb", "#7c3aed", "#0891b2", "#d97706", "#e11d48", "#0f172a"
  ];

  const COLUMN_TYPES = [
    { value: "mark", label: "درجة رقمية" },
    { value: "number", label: "عداد / كمية" },
    { value: "select", label: "قائمة اختيار" },
    { value: "text", label: "نص / ملاحظة" },
    { value: "surah_range", label: "نطاق سور" },
    { value: "auto_pages", label: "أوجه تلقائية" },
    { value: "absent_days", label: "أيام الغياب" },
    { value: "auto_attendance", label: "حضور تلقائي" }
  ];

  let rcState = null;
  let allCircles = [];
  let draftTemplate = null;
  let selectedColIdx = 0;
  let selectedBindingTemplateId = "tpl_standard_quran";
  let checkedCircleIds = new Set();
  let toastTimer = null;

  // Interactive Excel sandbox rows so admin can test formulas live like Excel!
  let sampleRows = [
    {
      name: "عبدالله محمد السالم",
      memo: "من النبأ إلى النازعات",
      memo_pages: 4,
      memo_grade: 38,
      rev: "جزء عم",
      sard_pages: 10,
      rev_grade: 28,
      absent_days: 0,
      activity_mark: 19,
      fiqh: 19,
      tafsir: 18,
      adhkar: 20,
      seerah: 19
    },
    {
      name: "أنس خالد العمري",
      memo: "من الملك إلى القلم",
      memo_pages: 3,
      memo_grade: 33,
      rev: "تبارك",
      sard_pages: 6,
      rev_grade: 24,
      absent_days: 2,
      activity_mark: 17,
      fiqh: 16,
      tafsir: 17,
      adhkar: 18,
      seerah: 16
    },
    {
      name: "عمر سعيد الحربي",
      memo: "من الحاقة إلى المعارج",
      memo_pages: 2.5,
      memo_grade: 29,
      rev: "المعارج",
      sard_pages: 4,
      rev_grade: 21,
      absent_days: 4,
      activity_mark: 15,
      fiqh: 14,
      tafsir: 15,
      adhkar: 16,
      seerah: 14
    }
  ];

  function esc(val) {
    return String(val == null ? "" : val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function excelColLetter(idx) {
    let n = idx;
    let out = "";
    while (n >= 0) {
      out = String.fromCharCode(65 + (n % 26)) + out;
      n = Math.floor(n / 26) - 1;
    }
    return out;
  }

  function refreshIcons() {
    try {
      if (window.lucide && typeof window.lucide.createIcons === "function") {
        window.lucide.createIcons();
      }
    } catch (e) {}
  }

  function showToast(msg, type = "ok") {
    const el = document.getElementById("rcToast");
    if (!el) return;
    el.textContent = msg;
    el.className = `rc-toast show ${type}`;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove("show");
    }, 2800);
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  async function loadAllCircles() {
    let circles = [];
    try {
      if (window.CirclesService && typeof window.CirclesService.loadCircles === "function") {
        const res = await window.CirclesService.loadCircles({ forceRefresh: false });
        if (res && Array.isArray(res.circles)) circles = res.circles;
      }
    } catch (e) {}

    if (circles.length === 0 && window.AlbayanLocalDB && typeof window.AlbayanLocalDB.getLocalCircles === "function") {
      try {
        const loc = await window.AlbayanLocalDB.getLocalCircles();
        if (Array.isArray(loc)) circles = loc;
      } catch (e) {}
    }

    if (circles.length === 0) {
      try {
        const raw = localStorage.getItem("albayan_cached_circles") || localStorage.getItem("cached_circles_list");
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) circles = parsed;
        }
      } catch (e) {}
    }

    if (circles.length === 0 && typeof navigator !== "undefined" && navigator.onLine !== false) {
      try {
        const base = (window.AlbayanFirebaseConfig && typeof window.AlbayanFirebaseConfig.getDatabaseUrl === "function")
          ? window.AlbayanFirebaseConfig.getDatabaseUrl()
          : "https://bayan-56e77-default-rtdb.asia-southeast1.firebasedatabase.app";
        const r = await fetch(`${base.replace(/\/+$/, "")}/circles.json`, { cache: "no-store" });
        if (r && r.ok) {
          const rawC = await r.json().catch(() => null);
          if (rawC && window.AlbayanDataNormalizer && typeof window.AlbayanDataNormalizer.resolveCircles === "function") {
            circles = window.AlbayanDataNormalizer.resolveCircles(rawC).circles || [];
          } else if (rawC && typeof rawC === "object") {
            circles = Object.entries(rawC)
              .map(([k, v]) => (v && typeof v === "object" ? { ...v, id: v.id != null ? v.id : k } : null))
              .filter(Boolean);
          }
        }
      } catch (e) {}
    }

    const map = new Map();
    (circles || []).forEach(c => {
      if (!c || c.deleted || c.is_deleted === 1 || c.is_deleted === true) return;
      const cid = window.AlbayanRecordsCenter.normalizeCircleKey(c.id);
      if (!cid) return;
      if (!map.has(cid)) {
        map.set(cid, {
          id: cid,
          name: c.name || `حلقة ${cid}`,
          teacher_name: c.teacher_name || "",
          student_count: Number(c.student_count) || 0
        });
      }
    });
    allCircles = Array.from(map.values());
  }

  /* --------------------------------------------------------------------------
     TAB SWITCHING
     -------------------------------------------------------------------------- */
  function switchRcTab(tab) {
    const map = {
      gallery: ["rcTabGallery", "rcPanelGallery"],
      designer: ["rcTabDesigner", "rcPanelDesigner"],
      bindings: ["rcTabBindings", "rcPanelBindings"]
    };
    Object.entries(map).forEach(([key, [btnId, panelId]]) => {
      const btn = document.getElementById(btnId);
      const panel = document.getElementById(panelId);
      const isAct = key === tab;
      if (btn) {
        btn.classList.toggle("active", isAct);
        btn.setAttribute("aria-selected", isAct ? "true" : "false");
      }
      if (panel) panel.classList.toggle("active", isAct);
    });
    document.body.classList.toggle("rc-mode-designer", tab === "designer");
    document.body.classList.toggle("rc-mode-bindings", tab === "bindings");
    if (tab === "gallery") renderGallery();
    if (tab === "designer") renderDesigner();
    if (tab === "bindings") {
      syncBindingCheckboxesFromState();
      renderBindingsPanel();
    }
    refreshIcons();
  }
  window.switchRcTab = switchRcTab;

  /* --------------------------------------------------------------------------
     TAB 1: GALLERY
     -------------------------------------------------------------------------- */
  function renderGallery() {
    const engine = window.AlbayanRecordsCenter;
    rcState = engine.loadStateLocal();

    const tplCountEl = document.getElementById("rcStatTemplatesCount");
    const cirCountEl = document.getElementById("rcStatCirclesCount");
    const boundCountEl = document.getElementById("rcStatBoundCount");
    if (tplCountEl) tplCountEl.textContent = String(rcState.templates.length);
    if (cirCountEl) cirCountEl.textContent = String(allCircles.length);
    if (boundCountEl) boundCountEl.textContent = String(Object.keys(rcState.circleBindings || {}).length);

    const grid = document.getElementById("rcGalleryGrid");
    if (!grid) return;

    grid.innerHTML = rcState.templates.map(tpl => {
      const enabledCols = engine.getEnabledColumns(tpl);
      const maxTotal = engine.getTemplateMaxTotal(tpl);
      const boundIds = engine.getBoundCircleIds(tpl.id);
      const isDefault = rcState.defaultTemplateId === tpl.id;
      const previewChips = enabledCols.slice(0, 6).map(c => `<span class="rc-col-chip">${esc(c.label)}</span>`).join("");
      const moreChip = enabledCols.length > 6 ? `<span class="rc-col-chip">+${enabledCols.length - 6} أخرى</span>` : "";

      return `
        <article class="rc-template-card">
          <div class="rc-template-stripe" style="background:${esc(tpl.accentColor || '#15803d')};"></div>
          <div class="rc-template-body">
            <div class="rc-template-head">
              <div class="rc-template-title-wrap">
                <div class="rc-template-icon" style="background:${esc(tpl.accentColor || '#15803d')};">
                  <i data-lucide="${esc(tpl.icon || 'table-2')}" style="width:18px; height:18px;"></i>
                </div>
                <h3 class="rc-template-title">${esc(tpl.name)}</h3>
              </div>
              ${isDefault ? `<span class="rc-default-badge">الافتراضي</span>` : ""}
            </div>

            <p class="rc-template-desc">${esc(tpl.description || "قالب سجل مخصص لحلقات مدرسة البيان.")}</p>

            <div class="rc-pills-row">
              <span class="rc-pill">${enabledCols.length} عمود</span>
              <span class="rc-pill">${maxTotal} درجة</span>
              <span class="rc-pill">${boundIds.length} حلقة</span>
            </div>

            <div class="rc-col-chips">${previewChips}${moreChip}</div>
          </div>

          <div class="rc-template-footer">
            <div class="rc-template-footer-group">
              <button type="button" class="rc-btn rc-btn-excel rc-btn-sm" onclick="openTemplateInDesigner('${esc(tpl.id)}')">
                <i data-lucide="sheet" style="width:14px;height:14px;"></i>
                <span>تعديل كإكسل</span>
              </button>
              <button type="button" class="rc-btn rc-btn-sm" onclick="openBindingsForTemplate('${esc(tpl.id)}')">
                <i data-lucide="link-2" style="width:14px;height:14px;"></i>
                <span>ربط الحلقات</span>
              </button>
            </div>
            <div class="rc-template-footer-group">
              ${!isDefault ? `<button type="button" class="rc-icon-btn" title="تعيين كافتراضي" onclick="setAsDefaultTemplate('${esc(tpl.id)}')"><i data-lucide="star" style="width:14px;height:14px;"></i></button>` : ""}
              <button type="button" class="rc-icon-btn" title="نسخ كقالب جديد" onclick="duplicateTemplate('${esc(tpl.id)}')"><i data-lucide="copy" style="width:14px;height:14px;"></i></button>
              <button type="button" class="rc-icon-btn" title="تصدير JSON" onclick="exportTemplateJson('${esc(tpl.id)}')"><i data-lucide="download" style="width:14px;height:14px;"></i></button>
              ${!tpl.isSystemDefault ? `<button type="button" class="rc-icon-btn danger" title="حذف السجل" onclick="confirmDeleteTemplate('${esc(tpl.id)}')"><i data-lucide="trash-2" style="width:14px;height:14px;"></i></button>` : ""}
            </div>
          </div>
        </article>
      `;
    }).join("");

    refreshIcons();
  }

  function openTemplateInDesigner(templateId) {
    const tpl = window.AlbayanRecordsCenter.getTemplateById(templateId);
    draftTemplate = clone(tpl);
    selectedColIdx = 0;
    switchRcTab("designer");
  }
  window.openTemplateInDesigner = openTemplateInDesigner;

  function openBindingsForTemplate(templateId) {
    selectedBindingTemplateId = templateId;
    switchRcTab("bindings");
  }
  window.openBindingsForTemplate = openBindingsForTemplate;

  async function openBindingsForCurrentDraft() {
    if (draftTemplate && draftTemplate.id) {
      onDesignerMetaChange();
      const enabled = window.AlbayanRecordsCenter.getEnabledColumns(draftTemplate);
      if (enabled.length > 0) {
        const res = await window.AlbayanRecordsCenter.upsertTemplate(draftTemplate);
        rcState = res.state || window.AlbayanRecordsCenter.loadStateLocal();
      }
      selectedBindingTemplateId = draftTemplate.id;
    }
    switchRcTab("bindings");
  }
  window.openBindingsForCurrentDraft = openBindingsForCurrentDraft;

  function createNewBlankTemplate() {
    const newId = "tpl_custom_" + Date.now();
    draftTemplate = {
      id: newId,
      name: "سجل مخصص جديد",
      description: "سجل مصمم بأسلوب إكسل لحلقات مختارة.",
      category: "custom",
      accentColor: "#15803d",
      icon: "table-2",
      isSystemDefault: false,
      attendancePenalty: 0.5,
      passThreshold: 50,
      excellentThreshold: 90,
      showTotal: true,
      showPercentage: true,
      showGradeBadge: true,
      columns: [
        { key: "memo", label: "مقدار الحفظ", type: "surah_range", enabled: true },
        { key: "memo_pages", label: "أوجه الحفظ", type: "auto_pages", unit: "وجه", enabled: true },
        { key: "memo_grade", label: "علامة الحفظ", type: "mark", maxMark: 50, includeInTotal: true, enabled: true },
        { key: "absent_days", label: "أيام الغياب", type: "absent_days", unit: "أيام", enabled: true },
        { key: "attendance_mark", label: "علامة الحضور", type: "auto_attendance", maxMark: 30, includeInTotal: true, enabled: true },
        { key: "activity_mark", label: "النشاط والسلوك", type: "mark", maxMark: 20, includeInTotal: true, enabled: true }
      ]
    };
    selectedColIdx = 2;
    switchRcTab("designer");
    showToast("تم فتح ورقة عمل جديدة — عدّل الأعمدة مباشرة ثم اضغط حفظ.", "ok");
  }
  window.createNewBlankTemplate = createNewBlankTemplate;

  async function duplicateTemplate(templateId) {
    const engine = window.AlbayanRecordsCenter;
    const src = engine.getTemplateById(templateId);
    if (!src) return;
    const copy = clone(src);
    copy.id = "tpl_custom_" + Date.now();
    copy.name = `${src.name} (نسخة)`;
    copy.isSystemDefault = false;
    await engine.upsertTemplate(copy);
    rcState = engine.loadStateLocal();
    draftTemplate = clone(copy);
    renderGallery();
    showToast("تم نسخ القالب بنجاح.", "ok");
  }
  window.duplicateTemplate = duplicateTemplate;

  async function setAsDefaultTemplate(templateId) {
    const res = await window.AlbayanRecordsCenter.setDefaultTemplate(templateId);
    rcState = res.state || window.AlbayanRecordsCenter.loadStateLocal();
    renderGallery();
    showToast("تم تعيين السجل الافتراضي بنجاح.", "ok");
  }
  window.setAsDefaultTemplate = setAsDefaultTemplate;

  async function confirmDeleteTemplate(templateId) {
    const tpl = window.AlbayanRecordsCenter.getTemplateById(templateId);
    if (!tpl || tpl.isSystemDefault) return;
    const ok = (window.AlbayanDialog && typeof window.AlbayanDialog.confirm === "function")
      ? await window.AlbayanDialog.confirm(`هل أنت متأكد من حذف السجل «${tpl.name}»؟ ستعود الحلقات المرتبطة به إلى السجل الافتراضي.`)
      : window.confirm(`حذف السجل «${tpl.name}»؟`);
    if (!ok) return;
    await window.AlbayanRecordsCenter.deleteTemplate(templateId);
    rcState = window.AlbayanRecordsCenter.loadStateLocal();
    if (draftTemplate && draftTemplate.id === templateId) {
      draftTemplate = clone(rcState.templates[0]);
      selectedColIdx = 0;
    }
    renderGallery();
    showToast("تم حذف السجل بنجاح.", "ok");
  }
  window.confirmDeleteTemplate = confirmDeleteTemplate;

  function exportTemplateJson(templateId) {
    const tpl = window.AlbayanRecordsCenter.getTemplateById(templateId);
    if (!tpl) return;
    const blob = new Blob([JSON.stringify(tpl, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `albayan_record_${tpl.id}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("تم تصدير القالب بنجاح.", "ok");
  }
  window.exportTemplateJson = exportTemplateJson;

  function triggerImportTemplate() {
    const inp = document.getElementById("rcImportInput");
    if (inp) {
      inp.value = "";
      inp.click();
    }
  }
  window.triggerImportTemplate = triggerImportTemplate;

  async function handleImportTemplateFile(event) {
    const file = event && event.target && event.target.files && event.target.files[0];
    if (!file) return;
    try {
      const txt = await file.text();
      const parsed = JSON.parse(txt);
      const listToImport = Array.isArray(parsed && parsed.templates) ? parsed.templates : [parsed];
      let importedCount = 0;
      let lastImported = null;
      for (let i = 0; i < listToImport.length; i++) {
        const item = listToImport[i];
        if (!item || typeof item !== "object" || !item.columns) continue;
        const clean = window.AlbayanRecordsCenter.sanitizeTemplate({
          ...item,
          id: "tpl_imported_" + Date.now() + "_" + i,
          isSystemDefault: false
        });
        if (!clean) continue;
        await window.AlbayanRecordsCenter.upsertTemplate(clean);
        importedCount++;
        lastImported = clean;
      }
      if (importedCount === 0) throw new Error("invalid");
      rcState = window.AlbayanRecordsCenter.loadStateLocal();
      if (lastImported) draftTemplate = clone(lastImported);
      renderGallery();
      showToast(importedCount === 1 ? `تم استيراد «${lastImported.name}» بنجاح.` : `تم استيراد ${importedCount} سجلات بنجاح.`, "ok");
    } catch (e) {
      showToast("تعذر قراءة ملف القالب. تأكد أنه ملف JSON صالح.", "err");
    }
  }
  window.handleImportTemplateFile = handleImportTemplateFile;

  /* --------------------------------------------------------------------------
     TAB 2: EXCEL SPREADSHEET STUDIO
     -------------------------------------------------------------------------- */
  function toggleSheetSettingsDrawer() {
    const el = document.getElementById("rcSettingsDrawer");
    const btn = document.getElementById("rcToggleSettingsBtn");
    if (el) {
      const open = el.classList.toggle("open");
      if (btn) btn.setAttribute("aria-expanded", String(open));
    }
  }
  window.toggleSheetSettingsDrawer = toggleSheetSettingsDrawer;

  function toggleStandardBlocksDrawer() {
    const el = document.getElementById("rcBlocksDrawer");
    const btn = document.getElementById("rcToggleBlocksBtn");
    if (el) {
      const open = el.classList.toggle("open");
      if (btn) btn.setAttribute("aria-expanded", String(open));
    }
    renderQuickBlocks();
    refreshIcons();
  }
  window.toggleStandardBlocksDrawer = toggleStandardBlocksDrawer;

  function selectTemplateForDesign(templateId) {
    const tpl = window.AlbayanRecordsCenter.getTemplateById(templateId);
    if (tpl) {
      draftTemplate = clone(tpl);
      selectedColIdx = 0;
      renderDesigner();
    }
  }
  window.selectTemplateForDesign = selectTemplateForDesign;

  function renderDesigner() {
    const engine = window.AlbayanRecordsCenter;
    rcState = engine.loadStateLocal();
    if (!draftTemplate) {
      draftTemplate = clone(rcState.templates[0]);
    }
    if (!Array.isArray(draftTemplate.columns) || draftTemplate.columns.length === 0) {
      draftTemplate.columns = clone(engine.BUILTIN_PRESETS[0].columns);
    }
    if (selectedColIdx < 0 || selectedColIdx >= draftTemplate.columns.length) {
      selectedColIdx = 0;
    }

    const sel = document.getElementById("rcDesignerTemplateSelect");
    if (sel) {
      let opts = rcState.templates.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("");
      if (!rcState.templates.some(t => t.id === draftTemplate.id)) {
        opts = `<option value="${esc(draftTemplate.id)}">✨ ${esc(draftTemplate.name)} (جديد)</option>` + opts;
      }
      sel.innerHTML = opts;
      sel.value = draftTemplate.id;
    }

    const nameEl = document.getElementById("rcEditName");
    const descEl = document.getElementById("rcEditDesc");
    const penEl = document.getElementById("rcEditPenalty");
    const passEl = document.getElementById("rcEditPass");
    const excEl = document.getElementById("rcEditExcellent");
    const tTot = document.getElementById("rcToggleTotal");
    const tPct = document.getElementById("rcTogglePercent");
    const tGrd = document.getElementById("rcToggleGradeBadge");

    if (nameEl) nameEl.value = draftTemplate.name || "";
    if (descEl) descEl.value = draftTemplate.description || "";
    if (penEl) penEl.value = draftTemplate.attendancePenalty != null ? draftTemplate.attendancePenalty : 0.5;
    if (passEl) passEl.value = draftTemplate.passThreshold != null ? draftTemplate.passThreshold : 50;
    if (excEl) excEl.value = draftTemplate.excellentThreshold != null ? draftTemplate.excellentThreshold : 90;
    if (tTot) tTot.checked = draftTemplate.showTotal !== false;
    if (tPct) tPct.checked = draftTemplate.showPercentage !== false;
    if (tGrd) tGrd.checked = Boolean(draftTemplate.showGradeBadge);

    const swatchesEl = document.getElementById("rcColorSwatches");
    if (swatchesEl) {
      swatchesEl.innerHTML = SWATCH_COLORS.map(hex => `
        <button type="button" class="rc-swatch ${draftTemplate.accentColor === hex ? 'active' : ''}" style="background:${hex};" onclick="pickDraftColor('${hex}')" aria-label="لون ${hex}"></button>
      `).join("");
    }

    renderQuickBlocks();
    renderFxBar();
    renderExcelGrid();
    refreshIcons();
  }

  function pickDraftColor(hex) {
    if (!draftTemplate) return;
    draftTemplate.accentColor = hex;
    renderDesigner();
  }
  window.pickDraftColor = pickDraftColor;

  function onDesignerMetaChange() {
    if (!draftTemplate) return;
    draftTemplate.name = (document.getElementById("rcEditName")?.value || "").trim() || "سجل مخصص";
    draftTemplate.description = (document.getElementById("rcEditDesc")?.value || "").trim();
    const pen = parseFloat(document.getElementById("rcEditPenalty")?.value);
    draftTemplate.attendancePenalty = Number.isFinite(pen) && pen >= 0 ? pen : 0.5;
    const pass = parseFloat(document.getElementById("rcEditPass")?.value);
    draftTemplate.passThreshold = Number.isFinite(pass) ? Math.max(0, Math.min(100, pass)) : 50;
    const exc = parseFloat(document.getElementById("rcEditExcellent")?.value);
    draftTemplate.excellentThreshold = Number.isFinite(exc) ? Math.max(0, Math.min(100, exc)) : 90;
    draftTemplate.showTotal = Boolean(document.getElementById("rcToggleTotal")?.checked);
    draftTemplate.showPercentage = Boolean(document.getElementById("rcTogglePercent")?.checked);
    draftTemplate.showGradeBadge = Boolean(document.getElementById("rcToggleGradeBadge")?.checked);
    renderExcelGrid();
  }
  window.onDesignerMetaChange = onDesignerMetaChange;

  function renderQuickBlocks() {
    const wrap = document.getElementById("rcQuickBlocks");
    if (!wrap || !draftTemplate) return;
    const existingKeys = new Set((draftTemplate.columns || []).map(c => c.key));
    const missing = window.AlbayanRecordsCenter.COLUMN_LIBRARY.filter(b => !existingKeys.has(b.key));
    if (missing.length === 0) {
      wrap.innerHTML = `<span style="font-size:12px; color:var(--rc-muted); font-weight:700;">جميع الحقول القياسية مضافة بالفعل.</span>`;
      return;
    }
    wrap.innerHTML = missing.map(b => `
      <button type="button" class="rc-block-chip" onclick="addStandardBlockToDraft('${esc(b.key)}')">
        <i data-lucide="plus" style="width:12px;height:12px;"></i>
        <span>${esc(b.label)}</span>
      </button>
    `).join("");
  }

  function addStandardBlockToDraft(key) {
    if (!draftTemplate) return;
    const block = window.AlbayanRecordsCenter.COLUMN_LIBRARY.find(b => b.key === key);
    if (!block) return;
    draftTemplate.columns.push({ ...clone(block), enabled: true });
    selectedColIdx = draftTemplate.columns.length - 1;
    renderQuickBlocks();
    renderFxBar();
    renderExcelGrid();
    refreshIcons();
    showToast(`تمت إضافة عمود «${block.label}».`, "ok");
  }
  window.addStandardBlockToDraft = addStandardBlockToDraft;

  function insertExcelColumn(afterIdx) {
    if (!draftTemplate) return;
    const newCol = {
      key: "custom_" + Date.now().toString(36),
      label: "عمود جديد",
      type: "mark",
      maxMark: 20,
      includeInTotal: true,
      enabled: true
    };
    if (typeof afterIdx === "number" && afterIdx >= 0 && afterIdx < draftTemplate.columns.length) {
      draftTemplate.columns.splice(afterIdx + 1, 0, newCol);
      selectedColIdx = afterIdx + 1;
    } else {
      draftTemplate.columns.push(newCol);
      selectedColIdx = draftTemplate.columns.length - 1;
    }
    renderFxBar();
    renderExcelGrid();
    refreshIcons();
    showToast("تمت إضافة عمود جديد — عدّل اسمه ونوعه من الشريط العلوي أو الجدول.", "ok");
  }
  window.insertExcelColumn = insertExcelColumn;

  function selectExcelColumn(idx) {
    if (!draftTemplate || idx < 0 || idx >= draftTemplate.columns.length) return;
    selectedColIdx = idx;
    renderFxBar();
    renderExcelGrid();
    refreshIcons();
  }
  window.selectExcelColumn = selectExcelColumn;

  function renderFxBar() {
    const bar = document.getElementById("rcFxBar");
    if (!bar || !draftTemplate || !draftTemplate.columns[selectedColIdx]) return;
    const col = draftTemplate.columns[selectedColIdx];
    const letter = excelColLetter(selectedColIdx + 1); // A = name, B+ = columns
    const isGraded = col.type === "mark" || col.type === "auto_attendance";
    const typeOpts = COLUMN_TYPES.map(t => `<option value="${t.value}" ${col.type === t.value ? 'selected' : ''}>${t.label}</option>`).join("");

    let extraField = "";
    if (isGraded) {
      extraField = `
        <input type="number" class="rc-input rc-fx-extra" min="1" max="500" inputmode="decimal" value="${esc(col.maxMark != null ? col.maxMark : 20)}" title="الدرجة العظمى" placeholder="الدرجة" aria-label="الدرجة العظمى" onchange="updateSelectedCol('maxMark', this.value)" />
      `;
    } else if (col.type === "select") {
      extraField = `
        <input type="text" class="rc-input rc-fx-extra" value="${esc((col.options || []).join(', '))}" title="الخيارات مفصولة بفاصلة" placeholder="ممتاز, جيد…" aria-label="خيارات القائمة" onchange="updateSelectedCol('options', this.value)" />
      `;
    } else if (col.type === "number" || col.type === "auto_pages" || col.type === "absent_days") {
      extraField = `
        <input type="text" class="rc-input rc-fx-extra" value="${esc(col.unit || '')}" title="الوحدة" placeholder="الوحدة (وجه)" aria-label="الوحدة" onchange="updateSelectedCol('unit', this.value)" />
      `;
    }

    bar.innerHTML = `
      <div class="rc-fx-header-mobile">
        <span class="rc-fx-tag" title="العمود المحدد">fx ${letter}</span>
        <div class="rc-fx-tools">
          <button type="button" class="rc-icon-btn" aria-label="تحريك لليمين" title="تحريك لليمين" ${selectedColIdx === 0 ? 'disabled' : ''} onclick="moveSelectedCol(-1)"><i data-lucide="chevron-right" style="width:15px;height:15px;" aria-hidden="true"></i></button>
          <button type="button" class="rc-icon-btn" aria-label="تحريك لليسار" title="تحريك لليسار" ${selectedColIdx === draftTemplate.columns.length - 1 ? 'disabled' : ''} onclick="moveSelectedCol(1)"><i data-lucide="chevron-left" style="width:15px;height:15px;" aria-hidden="true"></i></button>
          <button type="button" class="rc-icon-btn" aria-label="${col.enabled === false ? 'إظهار العمود' : 'إخفاء العمود'}" title="${col.enabled === false ? 'إظهار العمود' : 'إخفاء العمود'}" onclick="updateSelectedCol('enabled', ${col.enabled === false ? 'true' : 'false'})">
            <i data-lucide="${col.enabled === false ? 'eye-off' : 'eye'}" style="width:14px;height:14px;" aria-hidden="true"></i>
          </button>
          <button type="button" class="rc-icon-btn" aria-label="إدراج عمود بعده" title="إدراج عمود بعده" onclick="insertExcelColumn(${selectedColIdx})"><i data-lucide="plus" style="width:14px;height:14px;color:var(--rc-excel);" aria-hidden="true"></i></button>
          <button type="button" class="rc-icon-btn danger" aria-label="حذف العمود" title="حذف العمود" onclick="deleteSelectedCol()"><i data-lucide="trash-2" style="width:14px;height:14px;" aria-hidden="true"></i></button>
        </div>
      </div>
      <div class="rc-fx-row-main">
        <div class="rc-fx-fields">
          <input type="text" class="rc-input rc-fx-name" value="${esc(col.label)}" placeholder="اسم العمود…" aria-label="اسم العمود" autocomplete="off" oninput="updateSelectedCol('label', this.value, true)" />
          <select class="rc-select rc-fx-type" onchange="updateSelectedCol('type', this.value)" aria-label="نوع العمود" title="نوع العمود">${typeOpts}</select>
          ${extraField}
          <input type="text" class="rc-input rc-fx-group" value="${esc(col.group || '')}" placeholder="مجموعة (اختياري)…" aria-label="اسم المجموعة" autocomplete="off" onchange="updateSelectedCol('group', this.value)" />
        </div>
      </div>
    `;
  }

  function updateSelectedCol(prop, val, silentFx = false) {
    if (!draftTemplate || !draftTemplate.columns[selectedColIdx]) return;
    const col = draftTemplate.columns[selectedColIdx];
    if (prop === "label") {
      col.label = String(val || "").trim() || "عمود";
    } else if (prop === "type") {
      col.type = val;
      if ((val === "mark" || val === "auto_attendance") && !col.maxMark) {
        col.maxMark = 20;
        col.includeInTotal = true;
      }
      if (val === "select" && (!Array.isArray(col.options) || col.options.length === 0)) {
        col.options = ["ممتاز", "جيد جداً", "جيد", "يحتاج متابعة"];
      }
    } else if (prop === "maxMark") {
      const n = parseFloat(val);
      col.maxMark = Number.isFinite(n) && n > 0 ? n : 20;
    } else if (prop === "options") {
      const arr = String(val || "").split(/[,،]/).map(s => s.trim()).filter(Boolean);
      col.options = arr.length > 0 ? arr : ["ممتاز", "جيد"];
    } else if (prop === "group") {
      const g = String(val || "").trim();
      if (g) col.group = g;
      else delete col.group;
    } else if (prop === "enabled") {
      col.enabled = Boolean(val);
    } else if (prop === "unit") {
      col.unit = String(val || "").trim();
    }
    if (!silentFx) renderFxBar();
    renderExcelGrid();
    refreshIcons();
  }
  window.updateSelectedCol = updateSelectedCol;

  function renameHeaderInline(idx, val) {
    if (!draftTemplate || !draftTemplate.columns[idx]) return;
    draftTemplate.columns[idx].label = String(val || "").trim() || "عمود";
    if (idx === selectedColIdx) {
      const fxInput = document.querySelector("#rcFxBar .rc-fx-fields input[type='text']");
      if (fxInput && document.activeElement !== fxInput) fxInput.value = draftTemplate.columns[idx].label;
    }
  }
  window.renameHeaderInline = renameHeaderInline;

  function moveSelectedCol(dir) {
    if (!draftTemplate) return;
    const target = selectedColIdx + dir;
    if (target < 0 || target >= draftTemplate.columns.length) return;
    const arr = draftTemplate.columns;
    const tmp = arr[selectedColIdx];
    arr[selectedColIdx] = arr[target];
    arr[target] = tmp;
    selectedColIdx = target;
    renderFxBar();
    renderExcelGrid();
    refreshIcons();
  }
  window.moveSelectedCol = moveSelectedCol;

  function deleteSelectedCol() {
    if (!draftTemplate) return;
    if (draftTemplate.columns.length <= 1) {
      showToast("يجب أن يحتوي السجل على عمود واحد على الأقل.", "err");
      return;
    }
    draftTemplate.columns.splice(selectedColIdx, 1);
    if (selectedColIdx >= draftTemplate.columns.length) {
      selectedColIdx = draftTemplate.columns.length - 1;
    }
    renderQuickBlocks();
    renderFxBar();
    renderExcelGrid();
    refreshIcons();
  }
  window.deleteSelectedCol = deleteSelectedCol;

  function onSampleCellEdit(rowIdx, key, val, isNumeric) {
    if (!sampleRows[rowIdx]) return;
    if (isNumeric) {
      const n = parseFloat(val);
      sampleRows[rowIdx][key] = Number.isFinite(n) && n >= 0 ? n : 0;
    } else {
      sampleRows[rowIdx][key] = val;
    }
    updateExcelComputedCells();
  }
  window.onSampleCellEdit = onSampleCellEdit;

  function addSampleExcelRow() {
    sampleRows.push({
      name: `طالب تجريبي ${sampleRows.length + 1}`,
      memo: "من سورة المزمل إلى المدثر",
      memo_pages: 2,
      memo_grade: 35,
      rev: "تبارك",
      sard_pages: 5,
      rev_grade: 25,
      absent_days: 1,
      activity_mark: 18,
      fiqh: 18,
      tafsir: 17,
      adhkar: 19,
      seerah: 18
    });
    renderExcelGrid();
  }
  window.addSampleExcelRow = addSampleExcelRow;

  function computeSampleRow(row) {
    const engine = window.AlbayanRecordsCenter;
    const enabledCols = engine.getEnabledColumns(draftTemplate);
    const maxTotal = engine.getTemplateMaxTotal(draftTemplate);
    const penalty = Number(draftTemplate.attendancePenalty) || 0.5;
    const absent = Number(row.absent_days) || 0;

    let sum = 0;
    const attValues = {};
    enabledCols.forEach(col => {
      if (col.type === "auto_attendance") {
        const m = Number(col.maxMark) || 30;
        const v = Math.max(0, Math.round((m - absent * penalty) * 10) / 10);
        attValues[col.key] = v;
        if (col.includeInTotal !== false) sum += v;
      } else if (col.type === "mark") {
        const m = Number(col.maxMark) || 20;
        const raw = row[col.key] !== undefined ? Number(row[col.key]) : Math.round(m * 0.85);
        const clamped = Number.isFinite(raw) ? Math.max(0, Math.min(m, raw)) : 0;
        if (col.includeInTotal !== false) sum += clamped;
      }
    });
    sum = Math.round(sum * 10) / 10;
    const pct = maxTotal > 0 ? Math.round((sum / maxTotal) * 1000) / 10 : 0;
    const grade = engine.getVerbalGrade(pct, draftTemplate);
    return { sum, maxTotal, pct, grade, attValues };
  }

  function updateExcelComputedCells() {
    if (!draftTemplate) return;
    const excT = Number(draftTemplate.excellentThreshold) || 90;
    const passT = Number(draftTemplate.passThreshold) || 50;
    let totalPctSum = 0;
    let totalScoreSum = 0;

    sampleRows.forEach((row, rIdx) => {
      const calc = computeSampleRow(row);
      totalPctSum += calc.pct;
      totalScoreSum += calc.sum;

      Object.entries(calc.attValues).forEach(([k, v]) => {
        const el = document.getElementById(`rc-att-${rIdx}-${k}`);
        if (el) el.textContent = String(v);
      });

      const totEl = document.getElementById(`rc-tot-${rIdx}`);
      if (totEl) totEl.textContent = `${calc.sum} / ${calc.maxTotal}`;

      const badgeStyle = calc.pct >= excT
        ? "background:#dcfce7; color:#166534;"
        : (calc.pct >= passT ? "background:#dbeafe; color:#1e40af;" : "background:#fee2e2; color:#991b1b;");

      const pctEl = document.getElementById(`rc-pct-${rIdx}`);
      if (pctEl) pctEl.innerHTML = `<span class="rc-badge" style="${badgeStyle}">${calc.pct}%</span>`;

      const grdEl = document.getElementById(`rc-grd-${rIdx}`);
      if (grdEl) grdEl.innerHTML = `<span class="rc-badge" style="${badgeStyle}">${esc(calc.grade.label)}</span>`;
    });

    const avgTotEl = document.getElementById("rc-avg-tot");
    const avgPctEl = document.getElementById("rc-avg-pct");
    if (sampleRows.length > 0) {
      if (avgTotEl) avgTotEl.textContent = (totalScoreSum / sampleRows.length).toFixed(1);
      if (avgPctEl) avgPctEl.textContent = `${(totalPctSum / sampleRows.length).toFixed(1)}%`;
    }
  }

  function renderExcelGrid() {
    const engine = window.AlbayanRecordsCenter;
    const viewport = document.getElementById("rcExcelViewport");
    if (!viewport || !draftTemplate) return;

    const cols = draftTemplate.columns || [];
    const enabledCount = engine.getEnabledColumns(draftTemplate).length;
    const maxTotal = engine.getTemplateMaxTotal(draftTemplate);

    const totalPill = document.getElementById("rcDesignerTotalPill");
    const metaPill = document.getElementById("rcPreviewMetaPill");
    if (totalPill) totalPill.textContent = `المجموع: ${maxTotal} درجة`;
    if (metaPill) metaPill.textContent = `${enabledCount} عمود مفعّل`;

    const showTotal = draftTemplate.showTotal !== false && maxTotal > 0;
    const showPct = draftTemplate.showPercentage !== false && maxTotal > 0;
    const showGrade = Boolean(draftTemplate.showGradeBadge && maxTotal > 0);
    const hasGroups = cols.some(c => c.group);

    // 1. Excel Column Letters Row (A, B, C...)
    let lettersHtml = `<th class="rc-sticky-idx"></th><th class="rc-col-fixed rc-sticky-name">A</th>`;
    cols.forEach((c, idx) => {
      const selCls = idx === selectedColIdx ? "is-selected-col" : "";
      lettersHtml += `<th class="${selCls}" onclick="selectExcelColumn(${idx})">${excelColLetter(idx + 1)}</th>`;
    });
    let extraIdx = cols.length + 1;
    if (showTotal) lettersHtml += `<th>${excelColLetter(extraIdx++)}</th>`;
    if (showPct) lettersHtml += `<th>${excelColLetter(extraIdx++)}</th>`;
    if (showGrade) lettersHtml += `<th>${excelColLetter(extraIdx++)}</th>`;
    lettersHtml += `<th class="rc-add-col-th" title="إضافة عمود جديد" onclick="insertExcelColumn()">+</th>`;

    // 2. Optional Group Header Row (merge consecutive ungrouped columns cleanly — no blank grid noise!)
    let groupRowHtml = "";
    if (hasGroups) {
      groupRowHtml = `<tr class="rc-excel-group-row"><th class="rc-sticky-idx"></th><th class="rc-col-fixed rc-sticky-name"></th>`;
      for (let i = 0; i < cols.length; i++) {
        const g = cols[i].group || "";
        let span = 1;
        while (i + span < cols.length && (cols[i + span].group || "") === g) span++;
        if (g) {
          groupRowHtml += `<th colspan="${span}" style="border-bottom:2px solid ${esc(draftTemplate.accentColor || '#15803d')};">${esc(g)}</th>`;
        } else {
          groupRowHtml += `<th colspan="${span}" style="color:var(--rc-muted); font-weight:700;">الأعمدة الأساسية</th>`;
        }
        i += span - 1;
      }
      const summarySpan = (showTotal ? 1 : 0) + (showPct ? 1 : 0) + (showGrade ? 1 : 0) + 1;
      if (summarySpan > 0) groupRowHtml += `<th colspan="${summarySpan}" style="color:var(--rc-muted); font-weight:700;">النتائج</th>`;
      groupRowHtml += `</tr>`;
    }

    // 3. Editable Column Headers Row
    let headHtml = `<th class="rc-sticky-idx">#</th><th class="rc-col-fixed rc-sticky-name">اسم الطالب</th>`;
    cols.forEach((c, idx) => {
      const selCls = idx === selectedColIdx ? "is-selected-col" : "";
      const disCls = c.enabled === false ? "is-disabled-col" : "";
      const wideCls = (c.type === "surah_range" || c.type === "text") ? "rc-col-wide" : "";
      const subTxt = (c.type === "mark" || c.type === "auto_attendance")
        ? `الدرجة: ${c.maxMark || 20}`
        : (c.unit ? `الوحدة: ${c.unit}` : "");
      headHtml += `
        <th class="${selCls} ${disCls} ${wideCls}" onclick="selectExcelColumn(${idx})">
          <input type="text" class="rc-head-label-input" value="${esc(c.label)}" onclick="selectExcelColumn(${idx})" oninput="renameHeaderInline(${idx}, this.value)" aria-label="اسم العمود" />
          ${subTxt ? `<span class="rc-head-sub">${esc(subTxt)}</span>` : ""}
        </th>
      `;
    });
    if (showTotal) headHtml += `<th class="rc-col-fixed">المجموع<span class="rc-head-sub">(${maxTotal})</span></th>`;
    if (showPct) headHtml += `<th class="rc-col-fixed">النسبة<span class="rc-head-sub">(%)</span></th>`;
    if (showGrade) headHtml += `<th class="rc-col-fixed">التقدير</th>`;
    headHtml += `<th class="rc-add-col-th" title="إضافة عمود جديد" onclick="insertExcelColumn()">+</th>`;

    // 4. Interactive Sample Student Rows
    const bodyRowsHtml = sampleRows.map((row, rIdx) => {
      const calc = computeSampleRow(row);
      let cellsHtml = `<td class="rc-row-num rc-sticky-idx">${rIdx + 1}</td>`;
      cellsHtml += `<td class="rc-cell rc-sticky-name"><input type="text" class="rc-cell-input rc-cell-name" value="${esc(row.name)}" aria-label="اسم الطالب" oninput="onSampleCellEdit(${rIdx}, 'name', this.value, false)" /></td>`;

      cols.forEach((c, cIdx) => {
        const selCls = cIdx === selectedColIdx ? "is-selected-col" : "";
        const disCls = c.enabled === false ? "is-disabled-col" : "";
        const tdCls = `rc-cell ${selCls} ${disCls}`;

        if (c.type === "auto_attendance") {
          const val = calc.attValues[c.key] !== undefined ? calc.attValues[c.key] : (c.maxMark || 30);
          cellsHtml += `<td class="${tdCls} rc-cell-static" onclick="selectExcelColumn(${cIdx})"><span id="rc-att-${rIdx}-${esc(c.key)}">${val}</span> <small style="color:var(--rc-muted);">/ ${c.maxMark || 30}</small></td>`;
        } else if (c.type === "mark") {
          const m = Number(c.maxMark) || 20;
          const val = row[c.key] !== undefined ? row[c.key] : Math.round(m * 0.85);
          cellsHtml += `<td class="${tdCls}" onclick="selectExcelColumn(${cIdx})"><input type="number" class="rc-cell-input" min="0" max="${m}" step="0.5" value="${esc(val)}" oninput="onSampleCellEdit(${rIdx}, '${esc(c.key)}', this.value, true)" /></td>`;
        } else if (c.type === "absent_days" || c.type === "number" || c.type === "auto_pages") {
          const val = row[c.key] !== undefined ? row[c.key] : 0;
          cellsHtml += `<td class="${tdCls}" onclick="selectExcelColumn(${cIdx})"><input type="number" class="rc-cell-input" min="0" step="0.5" value="${esc(val)}" oninput="onSampleCellEdit(${rIdx}, '${esc(c.key)}', this.value, true)" /></td>`;
        } else if (c.type === "select") {
          const opts = Array.isArray(c.options) && c.options.length > 0 ? c.options : ["ممتاز", "جيد جداً", "جيد"];
          const cur = row[c.key] || opts[rIdx % opts.length];
          const optsHtml = opts.map(o => `<option value="${esc(o)}" ${cur === o ? 'selected' : ''}>${esc(o)}</option>`).join("");
          cellsHtml += `<td class="${tdCls}" onclick="selectExcelColumn(${cIdx})"><select class="rc-cell-select" onchange="onSampleCellEdit(${rIdx}, '${esc(c.key)}', this.value, false)">${optsHtml}</select></td>`;
        } else {
          const val = row[c.key] !== undefined ? row[c.key] : (c.type === "surah_range" ? "من النبأ إلى النازعات" : "ملاحظة");
          cellsHtml += `<td class="${tdCls}" onclick="selectExcelColumn(${cIdx})"><input type="text" class="rc-cell-input" value="${esc(val)}" oninput="onSampleCellEdit(${rIdx}, '${esc(c.key)}', this.value, false)" /></td>`;
        }
      });

      if (showTotal) cellsHtml += `<td class="rc-cell-formula" style="color:${esc(draftTemplate.accentColor || '#15803d')};" id="rc-tot-${rIdx}"></td>`;
      if (showPct) cellsHtml += `<td class="rc-cell-formula" id="rc-pct-${rIdx}"></td>`;
      if (showGrade) cellsHtml += `<td class="rc-cell-formula" id="rc-grd-${rIdx}"></td>`;
      cellsHtml += `<td class="rc-cell-static" style="color:var(--rc-muted);"></td>`;

      return `<tr>${cellsHtml}</tr>`;
    }).join("");

    // 5. Summary / Average Row (Excel SUM/AVG Row)
    const emptyMiddle = cols.map(() => `<td></td>`).join("");
    const footerRow = `
      <tr class="rc-excel-summary-row">
        <td class="rc-row-num rc-sticky-idx">Σ</td>
        <td class="rc-cell-name rc-sticky-name" style="color:var(--rc-excel);">المتوسط</td>
        ${emptyMiddle}
        ${showTotal ? `<td class="rc-cell-formula" id="rc-avg-tot" style="color:var(--rc-excel);"></td>` : ""}
        ${showPct ? `<td class="rc-cell-formula" id="rc-avg-pct" style="color:var(--rc-excel);"></td>` : ""}
        ${showGrade ? `<td></td>` : ""}
        <td></td>
      </tr>
    `;

    viewport.innerHTML = `
      <table class="rc-excel-table">
        <thead>
          <tr class="rc-excel-letters-row">${lettersHtml}</tr>
          ${groupRowHtml}
          <tr class="rc-excel-head-row">${headHtml}</tr>
        </thead>
        <tbody>
          ${bodyRowsHtml}
          ${footerRow}
        </tbody>
      </table>
    `;

    updateExcelComputedCells();
  }

  async function saveCurrentDraftTemplate() {
    if (!draftTemplate) return;
    onDesignerMetaChange();
    const enabled = window.AlbayanRecordsCenter.getEnabledColumns(draftTemplate);
    if (enabled.length === 0) {
      showToast("يرجى إظهار عمود واحد على الأقل قبل الحفظ.", "err");
      return;
    }
    const res = await window.AlbayanRecordsCenter.upsertTemplate(draftTemplate);
    rcState = res.state || window.AlbayanRecordsCenter.loadStateLocal();
    draftTemplate = clone(window.AlbayanRecordsCenter.getTemplateById(draftTemplate.id));
    renderDesigner();
    renderGallery();
    showToast(res.synced ? "تم حفظ السجل ومزامنته مع السحابة بنجاح ✓" : "تم حفظ السجل محلياً ✓", "ok");
  }
  window.saveCurrentDraftTemplate = saveCurrentDraftTemplate;

  /* --------------------------------------------------------------------------
     TAB 3: CIRCLE BINDINGS
     -------------------------------------------------------------------------- */
  function syncBindingCheckboxesFromState() {
    const engine = window.AlbayanRecordsCenter;
    rcState = engine.loadStateLocal();
    if (!rcState.templates.some(t => t.id === selectedBindingTemplateId)) {
      selectedBindingTemplateId = rcState.defaultTemplateId;
    }
    checkedCircleIds = new Set(engine.getBoundCircleIds(selectedBindingTemplateId));
  }

  function renderBindingsPanel() {
    const sel = document.getElementById("rcBindingTargetTemplate");
    if (sel) {
      sel.innerHTML = rcState.templates.map(t => `<option value="${esc(t.id)}">${esc(t.name)} (${window.AlbayanRecordsCenter.getTemplateMaxTotal(t)} درجة)</option>`).join("");
      sel.value = selectedBindingTemplateId;
    }
    renderBindingsList();
  }

  function onBindingTargetTemplateChange() {
    const sel = document.getElementById("rcBindingTargetTemplate");
    if (!sel) return;
    selectedBindingTemplateId = sel.value;
    syncBindingCheckboxesFromState();
    renderBindingsList();
  }
  window.onBindingTargetTemplateChange = onBindingTargetTemplateChange;

  function renderBindingsList() {
    const listEl = document.getElementById("rcCirclesList");
    if (!listEl) return;
    const engine = window.AlbayanRecordsCenter;
    const q = (document.getElementById("rcCirclesSearch")?.value || "").trim().toLowerCase();

    const filtered = allCircles.filter(c => {
      if (!q) return true;
      return String(c.name || "").toLowerCase().includes(q) || String(c.teacher_name || "").toLowerCase().includes(q);
    });

    if (filtered.length === 0) {
      listEl.innerHTML = `<div style="grid-column:1/-1; text-align:center; padding:24px; color:var(--rc-muted); font-weight:700;">لا توجد حلقات مطابقة للبحث حالياً.</div>`;
      return;
    }

    const templateOpts = `<option value="default">السجل الافتراضي (${esc(engine.getTemplateById(rcState.defaultTemplateId).name)})</option>` +
      rcState.templates.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("");

    listEl.innerHTML = filtered.map(c => {
      const boundId = (rcState.circleBindings && rcState.circleBindings[c.id]) || "default";
      const activeTpl = engine.getTemplateForCircle(c.id);
      const isChecked = checkedCircleIds.has(c.id);

      return `
        <div class="rc-circle-card ${isChecked ? 'selected' : ''}">
          <div class="rc-circle-top">
            <label class="rc-circle-check">
              <input type="checkbox" ${isChecked ? 'checked' : ''} onchange="toggleCircleBindingCheck('${esc(c.id)}', this.checked)" />
              <span>${esc(c.name)}</span>
            </label>
            <a href="roster.html?circle_id=${encodeURIComponent(c.id)}" class="rc-icon-btn" title="فتح سجل الحلقة">
              <i data-lucide="external-link" style="width:14px;height:14px;"></i>
            </a>
          </div>
          <div class="rc-circle-meta">
            ${c.teacher_name ? `المعلم: ${esc(c.teacher_name)} • ` : ""}
            السجل: <strong style="color:${esc(activeTpl.accentColor || '#15803d')};">${esc(activeTpl.name)}</strong>
          </div>
          <select class="rc-select" style="width:100%;" onchange="quickChangeCircleTemplate('${esc(c.id)}', this.value)" aria-label="تغيير سجل الحلقة">
            ${templateOpts.replace(`value="${esc(boundId)}"`, `value="${esc(boundId)}" selected`)}
          </select>
        </div>
      `;
    }).join("");

    refreshIcons();
  }
  window.renderBindingsList = renderBindingsList;

  function toggleCircleBindingCheck(circleId, checked) {
    if (checked) checkedCircleIds.add(circleId);
    else checkedCircleIds.delete(circleId);
    renderBindingsList();
  }
  window.toggleCircleBindingCheck = toggleCircleBindingCheck;

  function toggleSelectAllCircles(selectAll) {
    if (selectAll) {
      allCircles.forEach(c => checkedCircleIds.add(c.id));
    } else {
      checkedCircleIds.clear();
    }
    renderBindingsList();
  }
  window.toggleSelectAllCircles = toggleSelectAllCircles;

  async function saveBulkCircleBindings() {
    const res = await window.AlbayanRecordsCenter.bindMultipleCirclesToTemplate(
      Array.from(checkedCircleIds),
      selectedBindingTemplateId
    );
    rcState = res.state || window.AlbayanRecordsCenter.loadStateLocal();
    renderBindingsList();
    renderGallery();
    showToast(res.synced ? "تم حفظ ربط الحلقات بنجاح ✓" : "تم حفظ الربط محلياً ✓", "ok");
  }
  window.saveBulkCircleBindings = saveBulkCircleBindings;

  async function quickChangeCircleTemplate(circleId, templateId) {
    const res = await window.AlbayanRecordsCenter.bindCircleToTemplate(circleId, templateId);
    rcState = res.state || window.AlbayanRecordsCenter.loadStateLocal();
    syncBindingCheckboxesFromState();
    renderBindingsList();
    renderGallery();
    showToast("تم تغيير سجل الحلقة بنجاح ✓", "ok");
  }
  window.quickChangeCircleTemplate = quickChangeCircleTemplate;

  /* --------------------------------------------------------------------------
     INIT
     -------------------------------------------------------------------------- */
  document.addEventListener("DOMContentLoaded", async () => {
    rcState = window.AlbayanRecordsCenter.loadStateLocal();
    draftTemplate = clone(rcState.templates[0]);
    selectedBindingTemplateId = rcState.defaultTemplateId;

    renderGallery();
    await loadAllCircles();
    renderGallery();

    try {
      const synced = await window.AlbayanRecordsCenter.syncFromCloud();
      if (synced) {
        rcState = synced;
        if (draftTemplate) {
          const fresh = rcState.templates.find(t => t.id === draftTemplate.id);
          if (fresh) draftTemplate = clone(fresh);
        }
        renderGallery();
        if (document.getElementById("rcPanelBindings")?.classList.contains("active")) {
          syncBindingCheckboxesFromState();
          renderBindingsPanel();
        }
      }
    } catch (e) {}

    const params = new URLSearchParams(window.location.search);
    const reqTpl = params.get("template");
    const reqTab = params.get("tab");
    if (reqTpl) {
      const found = rcState.templates.find(t => t.id === reqTpl);
      if (found) {
        draftTemplate = clone(found);
        selectedBindingTemplateId = found.id;
      }
    }
    if (reqTab === "designer" || reqTab === "bindings") {
      switchRcTab(reqTab);
    }
  });
})();
