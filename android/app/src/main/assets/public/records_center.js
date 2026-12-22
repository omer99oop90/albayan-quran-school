/* ============================================================================
   ALBAYAN RECORDS CENTER STUDIO CONTROLLER (مركز السجلات)
   Gallery, Live Studio Designer, Column Builder, and Circle Binding Manager
   ============================================================================ */
(function () {
  "use strict";

  const SWATCH_COLORS = [
    "#2563eb", "#059669", "#7c3aed", "#0891b2", "#d97706", "#e11d48", "#0f172a"
  ];

  const TYPE_LABELS = {
    surah_range: "نطاق سور",
    auto_pages: "أوجه تلقائية",
    number: "عداد / كمية",
    absent_days: "أيام الغياب",
    auto_attendance: "حضور تلقائي",
    mark: "درجة رقمية",
    text: "نص / ملاحظة",
    select: "قائمة اختيار"
  };

  let rcState = null;
  let allCircles = [];
  let draftTemplate = null;
  let selectedBindingTemplateId = "tpl_standard_quran";
  let checkedCircleIds = new Set();
  let toastTimer = null;

  function esc(val) {
    return String(val == null ? "" : val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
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
    }, 3000);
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

    // Fallback direct Firebase RTDB fetch
    if (circles.length === 0 && navigator.onLine !== false) {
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

    // Deduplicate circles by normalized ID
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
          <div class="rc-template-stripe" style="background:${esc(tpl.accentColor || '#2563eb')};"></div>
          <div class="rc-template-body">
            <div class="rc-template-head">
              <div class="rc-template-title-wrap">
                <div class="rc-template-icon" style="background:${esc(tpl.accentColor || '#2563eb')};">
                  <i data-lucide="${esc(tpl.icon || 'clipboard-list')}" style="width:20px; height:20px;"></i>
                </div>
                <div>
                  <h3 class="rc-template-title">${esc(tpl.name)}</h3>
                </div>
              </div>
              ${isDefault ? `<span class="rc-default-badge"><i data-lucide="check-circle-2" style="width:12px;height:12px;"></i> الافتراضي</span>` : ""}
            </div>

            <p class="rc-template-desc">${esc(tpl.description || "قالب سجل مخصص لحلقات مدرسة البيان.")}</p>

            <div class="rc-pills-row">
              <span class="rc-pill"><i data-lucide="columns-3" style="width:13px;height:13px;"></i> ${enabledCols.length} عمود</span>
              <span class="rc-pill"><i data-lucide="award" style="width:13px;height:13px;"></i> ${maxTotal} درجة</span>
              <span class="rc-pill"><i data-lucide="link-2" style="width:13px;height:13px;"></i> ${boundIds.length} حلقة مرتبطة</span>
            </div>

            <div class="rc-col-chips">${previewChips}${moreChip}</div>
          </div>
          <div class="rc-template-footer">
            <div class="rc-template-footer-group">
              <button type="button" class="rc-btn rc-btn-primary rc-btn-sm" onclick="openTemplateInDesigner('${esc(tpl.id)}')">
                <i data-lucide="sliders-horizontal" style="width:14px;height:14px;"></i>
                <span>تخصيص</span>
              </button>
              <button type="button" class="rc-btn rc-btn-sm" onclick="openBindingsForTemplate('${esc(tpl.id)}')">
                <i data-lucide="link-2" style="width:14px;height:14px;"></i>
                <span>ربط الحلقات</span>
              </button>
            </div>
            <div class="rc-template-footer-group">
              ${!isDefault ? `<button type="button" class="rc-icon-btn" title="تعيين كافتراضي للجميع" onclick="setAsDefaultTemplate('${esc(tpl.id)}')"><i data-lucide="star" style="width:15px;height:15px;"></i></button>` : ""}
              <button type="button" class="rc-icon-btn" title="نسخ كقالب جديد" onclick="duplicateTemplate('${esc(tpl.id)}')"><i data-lucide="copy" style="width:15px;height:15px;"></i></button>
              <button type="button" class="rc-icon-btn" title="تصدير القالب JSON" onclick="exportTemplateJson('${esc(tpl.id)}')"><i data-lucide="download" style="width:15px;height:15px;"></i></button>
              ${!tpl.isSystemDefault ? `<button type="button" class="rc-icon-btn rc-btn-danger" title="حذف السجل" onclick="confirmDeleteTemplate('${esc(tpl.id)}')"><i data-lucide="trash-2" style="width:15px;height:15px;"></i></button>` : ""}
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
      description: "سجل مصمم خصيصاً لحلقات مختارة في مدرسة البيان.",
      category: "custom",
      accentColor: "#059669",
      icon: "clipboard-list",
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
    switchRcTab("designer");
    showToast("تم إنشاء مسودة سجل جديد — خصّص الأعمدة ثم اضغط حفظ.", "ok");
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
    showToast("تم نسخ القالب بنجاح — يمكنك تخصيصه الآن.", "ok");
  }
  window.duplicateTemplate = duplicateTemplate;

  async function setAsDefaultTemplate(templateId) {
    const res = await window.AlbayanRecordsCenter.setDefaultTemplate(templateId);
    rcState = res.state || window.AlbayanRecordsCenter.loadStateLocal();
    renderGallery();
    showToast("تم تعيين السجل الافتراضي لجميع الحلقات غير المربوطة بسجل خاص.", "ok");
  }
  window.setAsDefaultTemplate = setAsDefaultTemplate;

  async function confirmDeleteTemplate(templateId) {
    const tpl = window.AlbayanRecordsCenter.getTemplateById(templateId);
    if (!tpl || tpl.isSystemDefault) return;
    const ok = (window.AlbayanDialog && typeof window.AlbayanDialog.confirm === "function")
      ? await window.AlbayanDialog.confirm(`هل أنت متأكد من حذف السجل «${tpl.name}»؟ سيتم إعادة الحلقات المرتبطة به إلى السجل الافتراضي.`)
      : window.confirm(`حذف السجل «${tpl.name}»؟`);
    if (!ok) return;
    await window.AlbayanRecordsCenter.deleteTemplate(templateId);
    rcState = window.AlbayanRecordsCenter.loadStateLocal();
    if (draftTemplate && draftTemplate.id === templateId) {
      draftTemplate = clone(rcState.templates[0]);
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
    showToast("تم تصدير ملف القالب بنجاح.", "ok");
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
      showToast(importedCount === 1
        ? `تم استيراد السجل «${lastImported.name}» بنجاح.`
        : `تم استيراد ${importedCount} سجلات بنجاح.`, "ok");
    } catch (e) {
      showToast("تعذر قراءة ملف القالب. تأكد أنه ملف JSON صالح.", "err");
    }
  }
  window.handleImportTemplateFile = handleImportTemplateFile;

  /* --------------------------------------------------------------------------
     TAB 2: STUDIO DESIGNER
     -------------------------------------------------------------------------- */
  function selectTemplateForDesign(templateId) {
    const tpl = window.AlbayanRecordsCenter.getTemplateById(templateId);
    if (tpl) {
      draftTemplate = clone(tpl);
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

    // Template selector
    const sel = document.getElementById("rcDesignerTemplateSelect");
    if (sel) {
      let opts = rcState.templates.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("");
      if (!rcState.templates.some(t => t.id === draftTemplate.id)) {
        opts = `<option value="${esc(draftTemplate.id)}">✨ ${esc(draftTemplate.name)} (مسودة جديدة)</option>` + opts;
      }
      sel.innerHTML = opts;
      sel.value = draftTemplate.id;
    }

    // Meta inputs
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

    // Swatches
    const swatchesEl = document.getElementById("rcColorSwatches");
    if (swatchesEl) {
      swatchesEl.innerHTML = SWATCH_COLORS.map(hex => `
        <button type="button" class="rc-swatch ${draftTemplate.accentColor === hex ? 'active' : ''}" style="background:${hex};" onclick="pickDraftColor('${hex}')" aria-label="لون ${hex}"></button>
      `).join("");
    }

    renderColumnsBuilder();
    renderQuickBlocks();
    renderLivePreview();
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
    renderLivePreview();
  }
  window.onDesignerMetaChange = onDesignerMetaChange;

  function renderColumnsBuilder() {
    const listEl = document.getElementById("rcColumnsList");
    if (!listEl || !draftTemplate) return;

    const cols = draftTemplate.columns || [];
    listEl.innerHTML = cols.map((col, idx) => {
      const isGraded = col.type === "mark" || col.type === "auto_attendance";
      const isCustom = String(col.key || "").startsWith("custom_");
      const thirdInput = isGraded
        ? `<input type="number" class="rc-input" value="${esc(col.maxMark != null ? col.maxMark : 20)}" min="1" max="500" step="1" title="الدرجة العظمى" placeholder="الدرجة" onchange="updateDraftCol(${idx}, 'maxMark', this.value)" />`
        : (col.type === "select"
          ? `<input type="text" class="rc-input" value="${esc((col.options || []).join(', '))}" title="الخيارات مفصولة بفاصلة" placeholder="الخيارات..." onchange="updateDraftCol(${idx}, 'options', this.value)" />`
          : `<input type="text" class="rc-input" value="${esc(col.unit || '')}" title="الوحدة (اختياري)" placeholder="الوحدة..." onchange="updateDraftCol(${idx}, 'unit', this.value)" />`);

      return `
        <div class="rc-col-row ${col.enabled === false ? 'disabled' : ''}">
          <label class="rc-toggle-label" title="تفعيل أو إخفاء العمود">
            <input type="checkbox" ${col.enabled !== false ? 'checked' : ''} onchange="updateDraftCol(${idx}, 'enabled', this.checked)" />
          </label>
          <div class="rc-col-fields">
            <input type="text" class="rc-input" value="${esc(col.label)}" placeholder="عنوان العمود" oninput="updateDraftCol(${idx}, 'label', this.value)" />
            <span class="rc-col-type-badge">${esc(TYPE_LABELS[col.type] || col.type)}</span>
            ${thirdInput}
            <input type="text" class="rc-input" value="${esc(col.group || '')}" placeholder="مجموعة (اختياري)" onchange="updateDraftCol(${idx}, 'group', this.value)" />
          </div>
          <div class="rc-col-actions">
            <button type="button" class="rc-icon-btn" title="تحريك لأعلى" ${idx === 0 ? 'disabled' : ''} onclick="moveDraftCol(${idx}, -1)"><i data-lucide="chevron-up" style="width:15px;height:15px;"></i></button>
            <button type="button" class="rc-icon-btn" title="تحريك لأسفل" ${idx === cols.length - 1 ? 'disabled' : ''} onclick="moveDraftCol(${idx}, 1)"><i data-lucide="chevron-down" style="width:15px;height:15px;"></i></button>
            <button type="button" class="rc-icon-btn rc-btn-danger" title="${isCustom ? 'حذف العمود' : 'إزالة العمود من هذا القالب'}" onclick="removeDraftCol(${idx})"><i data-lucide="x" style="width:15px;height:15px;"></i></button>
          </div>
        </div>
      `;
    }).join("");
  }

  function updateDraftCol(idx, prop, val) {
    if (!draftTemplate || !draftTemplate.columns || !draftTemplate.columns[idx]) return;
    const col = draftTemplate.columns[idx];
    if (prop === "enabled") {
      col.enabled = Boolean(val);
      renderColumnsBuilder();
    } else if (prop === "maxMark") {
      const n = parseFloat(val);
      col.maxMark = Number.isFinite(n) && n > 0 ? n : 20;
    } else if (prop === "options") {
      col.options = String(val || "").split(/[,،]/).map(s => s.trim()).filter(Boolean);
    } else if (prop === "group") {
      const g = String(val || "").trim();
      if (g) col.group = g;
      else delete col.group;
    } else {
      col[prop] = String(val || "").trim();
    }
    renderLivePreview();
    refreshIcons();
  }
  window.updateDraftCol = updateDraftCol;

  function moveDraftCol(idx, dir) {
    if (!draftTemplate || !Array.isArray(draftTemplate.columns)) return;
    const target = idx + dir;
    if (target < 0 || target >= draftTemplate.columns.length) return;
    const arr = draftTemplate.columns;
    const tmp = arr[idx];
    arr[idx] = arr[target];
    arr[target] = tmp;
    renderColumnsBuilder();
    renderLivePreview();
    refreshIcons();
  }
  window.moveDraftCol = moveDraftCol;

  function removeDraftCol(idx) {
    if (!draftTemplate || !Array.isArray(draftTemplate.columns)) return;
    if (draftTemplate.columns.length <= 1) {
      showToast("يجب أن يحتوي السجل على عمود واحد على الأقل.", "err");
      return;
    }
    draftTemplate.columns.splice(idx, 1);
    renderColumnsBuilder();
    renderQuickBlocks();
    renderLivePreview();
    refreshIcons();
  }
  window.removeDraftCol = removeDraftCol;

  function renderQuickBlocks() {
    const wrap = document.getElementById("rcQuickBlocks");
    if (!wrap || !draftTemplate) return;
    const existingKeys = new Set((draftTemplate.columns || []).map(c => c.key));
    const missing = window.AlbayanRecordsCenter.COLUMN_LIBRARY.filter(b => !existingKeys.has(b.key));
    if (missing.length === 0) {
      wrap.innerHTML = `<span style="font-size:12px; color:var(--rc-muted); font-weight:700;">جميع الحقول القياسية مضافة بالفعل في هذا السجل.</span>`;
      return;
    }
    wrap.innerHTML = missing.map(b => `
      <button type="button" class="rc-quick-block-btn" onclick="addStandardBlockToDraft('${esc(b.key)}')">
        <i data-lucide="plus" style="width:13px;height:13px;"></i>
        <span>${esc(b.label)}</span>
      </button>
    `).join("");
  }

  function addStandardBlockToDraft(key) {
    if (!draftTemplate) return;
    const block = window.AlbayanRecordsCenter.COLUMN_LIBRARY.find(b => b.key === key);
    if (!block) return;
    draftTemplate.columns.push({ ...clone(block), enabled: true });
    renderColumnsBuilder();
    renderQuickBlocks();
    renderLivePreview();
    refreshIcons();
  }
  window.addStandardBlockToDraft = addStandardBlockToDraft;

  function toggleNewColExtraFields() {
    const t = document.getElementById("rcNewColType")?.value || "mark";
    const maxW = document.getElementById("rcNewColMaxWrap");
    const unitW = document.getElementById("rcNewColUnitWrap");
    const optW = document.getElementById("rcNewColOptsWrap");
    if (maxW) maxW.style.display = t === "mark" ? "flex" : "none";
    if (unitW) unitW.style.display = t === "number" ? "flex" : "none";
    if (optW) optW.style.display = t === "select" ? "flex" : "none";
  }
  window.toggleNewColExtraFields = toggleNewColExtraFields;

  function addCustomColumnToDraft() {
    if (!draftTemplate) return;
    const labelEl = document.getElementById("rcNewColLabel");
    const typeEl = document.getElementById("rcNewColType");
    const maxEl = document.getElementById("rcNewColMax");
    const unitEl = document.getElementById("rcNewColUnit");
    const optsEl = document.getElementById("rcNewColOpts");
    const groupEl = document.getElementById("rcNewColGroup");

    const label = (labelEl?.value || "").trim();
    if (!label) {
      showToast("يرجى كتابة اسم العمود أولاً.", "err");
      if (labelEl) labelEl.focus();
      return;
    }
    const type = typeEl?.value || "mark";
    const newCol = {
      key: "custom_" + Date.now().toString(36),
      label,
      type,
      enabled: true
    };
    const grp = (groupEl?.value || "").trim();
    if (grp) newCol.group = grp;

    if (type === "mark") {
      const m = parseFloat(maxEl?.value);
      newCol.maxMark = Number.isFinite(m) && m > 0 ? m : 20;
      newCol.includeInTotal = true;
    } else if (type === "number") {
      const u = (unitEl?.value || "").trim();
      if (u) newCol.unit = u;
    } else if (type === "select") {
      const opts = String(optsEl?.value || "").split(/[,،]/).map(s => s.trim()).filter(Boolean);
      newCol.options = opts.length > 0 ? opts : ["ممتاز", "جيد جداً", "جيد"];
    }

    draftTemplate.columns.push(newCol);
    if (labelEl) labelEl.value = "";
    if (groupEl) groupEl.value = "";
    renderColumnsBuilder();
    renderLivePreview();
    refreshIcons();
    showToast(`تمت إضافة العمود «${label}» إلى السجل.`, "ok");
  }
  window.addCustomColumnToDraft = addCustomColumnToDraft;

  function renderLivePreview() {
    const engine = window.AlbayanRecordsCenter;
    if (!draftTemplate) return;
    const cols = engine.getEnabledColumns(draftTemplate);
    const maxTotal = engine.getTemplateMaxTotal(draftTemplate);

    const totalPill = document.getElementById("rcDesignerTotalPill");
    if (totalPill) totalPill.textContent = `المجموع الكلي: ${maxTotal} درجة`;
    const metaPill = document.getElementById("rcPreviewMetaPill");
    if (metaPill) metaPill.textContent = `${cols.length} عمود مفعّل • ${maxTotal} درجة`;

    const wrap = document.getElementById("rcLivePreviewWrap");
    if (!wrap) return;

    const hasGroups = cols.some(c => c.group);
    const accent = draftTemplate.accentColor || "#2563eb";

    // Build header rows
    let row1 = `<th ${hasGroups ? 'rowspan="2"' : ''} style="border-top:3px solid ${esc(accent)};">#</th>`;
    row1 += `<th ${hasGroups ? 'rowspan="2"' : ''} style="border-top:3px solid ${esc(accent)}; min-width:120px;">اسم الطالب</th>`;
    let row2 = "";

    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (hasGroups && c.group) {
        let span = 1;
        while (i + span < cols.length && cols[i + span].group === c.group) span++;
        row1 += `<th colspan="${span}" style="border-top:3px solid ${esc(accent)};">${esc(c.group)}</th>`;
        for (let j = i; j < i + span; j++) {
          const gc = cols[j];
          const maxTxt = (gc.type === "mark" || gc.type === "auto_attendance") && gc.maxMark ? ` <small style="color:var(--rc-muted);">(${gc.maxMark})</small>` : "";
          row2 += `<th>${esc(gc.label)}${maxTxt}</th>`;
        }
        i += span - 1;
      } else {
        const maxTxt = (c.type === "mark" || c.type === "auto_attendance") && c.maxMark ? ` <small style="color:var(--rc-muted);">(${c.maxMark})</small>` : "";
        row1 += `<th ${hasGroups ? 'rowspan="2"' : ''} style="border-top:3px solid ${esc(accent)};">${esc(c.label)}${maxTxt}</th>`;
      }
    }
    if (draftTemplate.showTotal !== false && maxTotal > 0) {
      row1 += `<th ${hasGroups ? 'rowspan="2"' : ''} style="border-top:3px solid ${esc(accent)};">المجموع <small>(${maxTotal})</small></th>`;
    }
    if (draftTemplate.showPercentage !== false && maxTotal > 0) {
      row1 += `<th ${hasGroups ? 'rowspan="2"' : ''} style="border-top:3px solid ${esc(accent)};">النسبة</th>`;
    }
    if (draftTemplate.showGradeBadge && maxTotal > 0) {
      row1 += `<th ${hasGroups ? 'rowspan="2"' : ''} style="border-top:3px solid ${esc(accent)};">التقدير</th>`;
    }

    // Two sample students
    const samples = [
      { name: "عبدالله محمد السالم", ratio: 0.94, absent: 0, surah: "من النبأ إلى النازعات", pages: 4 },
      { name: "أنس خالد العمري", ratio: 0.78, absent: 2, surah: "من الملك إلى القلم", pages: 2.5 }
    ];

    const bodyRows = samples.map((sp, sIdx) => {
      let sum = 0;
      const cells = cols.map(c => {
        if (c.type === "surah_range") return `<td>${esc(sp.surah)}</td>`;
        if (c.type === "auto_pages") return `<td>${sp.pages} ${esc(c.unit || "وجه")}</td>`;
        if (c.type === "number") return `<td>${sp.pages * 2} ${esc(c.unit || "")}</td>`;
        if (c.type === "absent_days") return `<td>${sp.absent} أيام</td>`;
        if (c.type === "auto_attendance") {
          const maxM = Number(c.maxMark) || 30;
          const pen = Number(draftTemplate.attendancePenalty) || 0.5;
          const v = Math.max(0, Math.round((maxM - sp.absent * pen) * 10) / 10);
          if (c.includeInTotal !== false) sum += v;
          return `<td><strong>${v} / ${maxM}</strong></td>`;
        }
        if (c.type === "mark") {
          const maxM = Number(c.maxMark) || 20;
          const v = Math.round(maxM * sp.ratio);
          if (c.includeInTotal !== false) sum += v;
          return `<td><strong>${v} / ${maxM}</strong></td>`;
        }
        if (c.type === "select") {
          const opt = (c.options && c.options[sIdx % c.options.length]) || "ممتاز";
          return `<td><span class="rc-preview-badge" style="background:var(--rc-primary-soft); color:var(--rc-primary);">${esc(opt)}</span></td>`;
        }
        return `<td style="color:var(--rc-muted);">ممتاز ومنضبط</td>`;
      }).join("");

      sum = Math.round(sum * 10) / 10;
      const pct = maxTotal > 0 ? Math.round((sum / maxTotal) * 1000) / 10 : 0;
      const grade = engine.getVerbalGrade(pct, draftTemplate);
      const pctStyle = pct >= (draftTemplate.excellentThreshold || 90)
        ? "background:#f0fdf4; color:#166534; border:1px solid #bbf7d0;"
        : (pct >= (draftTemplate.passThreshold || 50)
          ? "background:#eff6ff; color:#1e40af; border:1px solid #bfdbfe;"
          : "background:#fff1f2; color:#e11d48; border:1px solid #fecdd3;");

      return `
        <tr>
          <td>${sIdx + 1}</td>
          <td style="text-align:right; font-weight:800;">${esc(sp.name)}</td>
          ${cells}
          ${draftTemplate.showTotal !== false && maxTotal > 0 ? `<td style="font-weight:900; color:${esc(accent)};">${sum} / ${maxTotal}</td>` : ""}
          ${draftTemplate.showPercentage !== false && maxTotal > 0 ? `<td><span class="rc-preview-badge" style="${pctStyle}">${pct}%</span></td>` : ""}
          ${draftTemplate.showGradeBadge && maxTotal > 0 ? `<td><span class="rc-preview-badge" style="${pctStyle}">${esc(grade.label)}</span></td>` : ""}
        </tr>
      `;
    }).join("");

    wrap.innerHTML = `
      <table class="rc-preview-table">
        <thead>
          <tr>${row1}</tr>
          ${hasGroups ? `<tr>${row2}</tr>` : ""}
        </thead>
        <tbody>${bodyRows}</tbody>
      </table>
    `;
  }

  async function saveCurrentDraftTemplate() {
    if (!draftTemplate) return;
    onDesignerMetaChange();
    const enabled = window.AlbayanRecordsCenter.getEnabledColumns(draftTemplate);
    if (enabled.length === 0) {
      showToast("يرجى تفعيل عمود واحد على الأقل قبل الحفظ.", "err");
      return;
    }
    const res = await window.AlbayanRecordsCenter.upsertTemplate(draftTemplate);
    rcState = res.state || window.AlbayanRecordsCenter.loadStateLocal();
    draftTemplate = clone(window.AlbayanRecordsCenter.getTemplateById(draftTemplate.id));
    renderDesigner();
    renderGallery();
    showToast(res.synced ? "تم حفظ السجل ومزامنته مع السحابة بنجاح." : "تم حفظ السجل محلياً (سيُزامن عند عودة الإنترنت).", "ok");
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
      listEl.innerHTML = `<div style="grid-column:1/-1; text-align:center; padding:28px; color:var(--rc-muted); font-weight:700;">لا توجد حلقات مطابقة للبحث حالياً.</div>`;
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
              <i data-lucide="external-link" style="width:15px;height:15px;"></i>
            </a>
          </div>
          <div class="rc-circle-meta">
            ${c.teacher_name ? `المعلم: ${esc(c.teacher_name)} • ` : ""}
            السجل الحالي: <strong style="color:${esc(activeTpl.accentColor || '#2563eb')};">${esc(activeTpl.name)}</strong>
          </div>
          <div class="rc-circle-bottom">
            <select class="rc-select" onchange="quickChangeCircleTemplate('${esc(c.id)}', this.value)" aria-label="تغيير سجل الحلقة">
              ${templateOpts.replace(`value="${esc(boundId)}"`, `value="${esc(boundId)}" selected`)}
            </select>
          </div>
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
    showToast(res.synced ? "تم حفظ ربط الحلقات بالسجل بنجاح." : "تم حفظ الربط محلياً.", "ok");
  }
  window.saveBulkCircleBindings = saveBulkCircleBindings;

  async function quickChangeCircleTemplate(circleId, templateId) {
    const res = await window.AlbayanRecordsCenter.bindCircleToTemplate(circleId, templateId);
    rcState = res.state || window.AlbayanRecordsCenter.loadStateLocal();
    syncBindingCheckboxesFromState();
    renderBindingsList();
    renderGallery();
    showToast("تم تغيير سجل الحلقة بنجاح.", "ok");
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

    // Sync latest from cloud in background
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

    // Support URL params like ?tab=bindings&template=tpl_...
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
