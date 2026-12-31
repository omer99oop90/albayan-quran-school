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
  let selectedColIdx = null;
  let selectedRowIndices = new Set();
  let lastClickedRowIdx = null;
  let selectedBindingTemplateId = "tpl_standard_quran";
  let checkedCircleIds = new Set();
  let toastTimer = null;

  // Undo / Redo history (snapshots of { template, sampleRows })
  const MAX_HISTORY = 40;
  let historyStack = [];
  let historyIdx = -1;
  let isApplyingHistory = false;
  let typingSnapshotTimer = null;
  let typingSnapshotArmed = false;

  // Auto-save state
  const AUTOSAVE_DELAY_MS = 700;
  let autoSaveTimer = null;
  let isSavingNow = false;
  let pendingSaveAfterCurrent = false;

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
     DROPDOWN MENUS (Topbar + Per-Card + Editor 3-Dot Menus)
     -------------------------------------------------------------------------- */
  function closeAllMenus() {
    document.querySelectorAll(".rc-dropdown-menu.open").forEach(m => m.classList.remove("open"));
    document.querySelectorAll(".rc-template-card.menu-open").forEach(c => c.classList.remove("menu-open"));
    document.querySelectorAll("[aria-expanded='true'].rc-menu-trigger, [aria-expanded='true'].rc-card-menu-btn, [aria-expanded='true'].rc-menu-trigger-sm").forEach(b => {
      b.setAttribute("aria-expanded", "false");
    });
  }
  window.closeAllMenus = closeAllMenus;

  function toggleEditorMenu(event) {
    if (event) event.stopPropagation();
    const menu = document.getElementById("rcEditorMenu");
    const btn = document.getElementById("rcEditorMenuBtn");
    if (!menu) return;
    const willOpen = !menu.classList.contains("open");
    closeAllMenus();
    if (willOpen) {
      menu.classList.add("open");
      if (btn) btn.setAttribute("aria-expanded", "true");
    }
  }
  window.toggleEditorMenu = toggleEditorMenu;

  function toggleTopActionsMenu(event) {
    if (event) event.stopPropagation();
    const menu = document.getElementById("rcTopMenu");
    const btn = document.getElementById("rcTopMenuBtn");
    if (!menu) return;
    const willOpen = !menu.classList.contains("open");
    closeAllMenus();
    if (willOpen) {
      menu.classList.add("open");
      if (btn) btn.setAttribute("aria-expanded", "true");
    }
  }
  window.toggleTopActionsMenu = toggleTopActionsMenu;

  function toggleCardMenu(event, templateId) {
    if (event) event.stopPropagation();
    const menu = document.getElementById(`rcCardMenu-${templateId}`);
    const card = menu ? menu.closest(".rc-template-card") : null;
    const btn = event ? event.currentTarget : null;
    if (!menu) return;
    const willOpen = !menu.classList.contains("open");
    closeAllMenus();
    if (willOpen) {
      menu.classList.add("open");
      if (card) card.classList.add("menu-open");
      if (btn) btn.setAttribute("aria-expanded", "true");
    }
  }
  window.toggleCardMenu = toggleCardMenu;

  document.addEventListener("click", () => closeAllMenus());
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeAllMenus();
      closeBindingsModal();
      const activeEl = document.activeElement;
      if (activeEl && activeEl.closest && activeEl.closest("#rcExcelViewport")) {
        activeEl.blur();
      } else if (document.body.classList.contains("rc-mode-designer")) {
        if (selectedColIdx !== null || selectedRowIndices.size > 0) {
          clearEditorSelection();
        }
      }
      return;
    }

    if (!document.body.classList.contains("rc-mode-designer")) return;
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) return;
    const target = e.target;
    const isTextEditable = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
    const key = String(e.key || "").toLowerCase();
    if (!isTextEditable && key === "z") {
      e.preventDefault();
      if (e.shiftKey) redoEditorChange();
      else undoEditorChange();
    } else if (!isTextEditable && key === "y") {
      e.preventDefault();
      redoEditorChange();
    }
  });

  /* --------------------------------------------------------------------------
     VIEW SWITCHING (Gallery <-> Excel Editor; no tab bar)
     -------------------------------------------------------------------------- */
  function switchRcTab(tab) {
    closeAllMenus();
    const target = tab === "designer" ? "designer" : "gallery";
    const galleryPanel = document.getElementById("rcPanelGallery");
    const designerPanel = document.getElementById("rcPanelDesigner");
    if (galleryPanel) galleryPanel.classList.toggle("active", target === "gallery");
    if (designerPanel) designerPanel.classList.toggle("active", target === "designer");
    document.body.classList.toggle("rc-mode-designer", target === "designer");
    if (target === "gallery") renderGallery();
    if (target === "designer") renderDesigner();
    refreshIcons();
  }
  window.switchRcTab = switchRcTab;

  /* --------------------------------------------------------------------------
     VIEW 1: MINIMAL RECORDS GALLERY
     -------------------------------------------------------------------------- */
  function renderGallery() {
    const engine = window.AlbayanRecordsCenter;
    rcState = engine.loadStateLocal();

    const grid = document.getElementById("rcGalleryGrid");
    if (!grid) return;

    grid.innerHTML = rcState.templates.map(tpl => {
      const isDefault = rcState.defaultTemplateId === tpl.id;
      const safeId = esc(tpl.id);

      return `
        <article class="rc-template-card">
          <div class="rc-template-stripe" style="background:${esc(tpl.accentColor || '#15803d')};"></div>
          <div class="rc-card-row">
            <div class="rc-template-title-wrap" role="button" tabindex="0" onclick="openTemplateInDesigner('${safeId}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();openTemplateInDesigner('${safeId}');}">
              <div class="rc-template-icon" style="background:${esc(tpl.accentColor || '#15803d')};">
                <i data-lucide="${esc(tpl.icon || 'table-2')}" style="width:17px; height:17px;" aria-hidden="true"></i>
              </div>
              <div class="rc-title-text-col">
                <h3 class="rc-template-title">${esc(tpl.name)}</h3>
                ${isDefault ? `<span class="rc-default-label">الافتراضي</span>` : ""}
              </div>
            </div>

            <div class="rc-card-actions">
              <button type="button" class="rc-icon-btn rc-edit-pencil-btn" title="تعديل السجل" aria-label="تعديل ${esc(tpl.name)}" onclick="openTemplateInDesigner('${safeId}')">
                <i data-lucide="pencil" style="width:15px; height:15px;" aria-hidden="true"></i>
              </button>

              <div class="rc-dropdown-wrap">
                <button type="button" class="rc-icon-btn rc-card-menu-btn" title="خيارات السجل" aria-label="خيارات ${esc(tpl.name)}" aria-haspopup="menu" aria-expanded="false" onclick="toggleCardMenu(event, '${safeId}')">
                  <i data-lucide="more-vertical" style="width:16px; height:16px;" aria-hidden="true"></i>
                </button>
                <div class="rc-dropdown-menu" id="rcCardMenu-${safeId}" role="menu">
                  <button type="button" class="rc-dropdown-item" role="menuitem" onclick="closeAllMenus(); openBindingsForTemplate('${safeId}');">
                    <i data-lucide="link-2" style="width:15px; height:15px;" aria-hidden="true"></i>
                    <span>ربط السجل</span>
                  </button>
                  <button type="button" class="rc-dropdown-item" role="menuitem" onclick="closeAllMenus(); duplicateTemplate('${safeId}');">
                    <i data-lucide="copy" style="width:15px; height:15px;" aria-hidden="true"></i>
                    <span>نسخ</span>
                  </button>
                  <button type="button" class="rc-dropdown-item" role="menuitem" onclick="closeAllMenus(); exportTemplateJson('${safeId}');">
                    <i data-lucide="download" style="width:15px; height:15px;" aria-hidden="true"></i>
                    <span>تنزيل</span>
                  </button>
                  ${!isDefault ? `
                    <button type="button" class="rc-dropdown-item" role="menuitem" onclick="closeAllMenus(); setAsDefaultTemplate('${safeId}');">
                      <i data-lucide="star" style="width:15px; height:15px;" aria-hidden="true"></i>
                      <span>تعيين كافتراضي</span>
                    </button>
                  ` : ""}
                  ${!tpl.isSystemDefault ? `
                    <div class="rc-dropdown-sep" role="separator"></div>
                    <button type="button" class="rc-dropdown-item danger" role="menuitem" onclick="closeAllMenus(); confirmDeleteTemplate('${safeId}');">
                      <i data-lucide="trash-2" style="width:15px; height:15px;" aria-hidden="true"></i>
                      <span>حذف السجل</span>
                    </button>
                  ` : ""}
                </div>
              </div>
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
    selectedColIdx = null;
    selectedRowIndices.clear();
    lastClickedRowIdx = null;
    resetEditorHistory();
    setSaveStatus("saved", "تم الحفظ");
    switchRcTab("designer");
  }
  window.openTemplateInDesigner = openTemplateInDesigner;

  function openBindingsForTemplate(templateId) {
    selectedBindingTemplateId = templateId;
    syncBindingCheckboxesFromState();
    const tpl = window.AlbayanRecordsCenter.getTemplateById(templateId);
    const sub = document.getElementById("rcBindingsModalSubtitle");
    if (sub) sub.textContent = tpl ? tpl.name : "";
    const search = document.getElementById("rcCirclesSearch");
    if (search) search.value = "";
    renderBindingsList();
    const modal = document.getElementById("rcBindingsModal");
    if (modal) modal.style.display = "flex";
    refreshIcons();
  }
  window.openBindingsForTemplate = openBindingsForTemplate;

  function closeBindingsModal() {
    const modal = document.getElementById("rcBindingsModal");
    if (modal) modal.style.display = "none";
  }
  window.closeBindingsModal = closeBindingsModal;

  async function openBindingsForCurrentDraft() {
    if (draftTemplate && draftTemplate.id) {
      onDesignerMetaChange();
      const enabled = window.AlbayanRecordsCenter.getEnabledColumns(draftTemplate);
      if (enabled.length > 0) {
        const res = await window.AlbayanRecordsCenter.upsertTemplate(draftTemplate);
        rcState = res.state || window.AlbayanRecordsCenter.loadStateLocal();
      }
      openBindingsForTemplate(draftTemplate.id);
    }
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
    selectedColIdx = null;
    selectedRowIndices.clear();
    lastClickedRowIdx = null;
    resetEditorHistory();
    setSaveStatus("local", "غير محفوظ");
    switchRcTab("designer");
    scheduleAutoSave();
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
      selectedColIdx = null;
      selectedRowIndices.clear();
      resetEditorHistory();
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
     VIEW 2: DIRECT MANIPULATION EXCEL SPREADSHEET STUDIO
     -------------------------------------------------------------------------- */
  function captureEditorSnapshot() {
    return {
      template: clone(draftTemplate),
      sampleRows: clone(sampleRows)
    };
  }

  function resetEditorHistory() {
    if (!draftTemplate) {
      historyStack = [];
      historyIdx = -1;
    } else {
      historyStack = [captureEditorSnapshot()];
      historyIdx = 0;
    }
    typingSnapshotArmed = false;
    if (typingSnapshotTimer) {
      clearTimeout(typingSnapshotTimer);
      typingSnapshotTimer = null;
    }
    updateUndoRedoButtons();
  }

  function pushHistory(force = false) {
    if (isApplyingHistory || !draftTemplate) return;
    if (!force && historyStack.length > 0 && historyIdx >= 0) {
      const currentSnap = captureEditorSnapshot();
      const prev = historyStack[historyIdx];
      if (prev && JSON.stringify(prev) === JSON.stringify(currentSnap)) {
        updateUndoRedoButtons();
        return;
      }
      if (historyIdx < historyStack.length - 1) {
        historyStack = historyStack.slice(0, historyIdx + 1);
      }
      historyStack.push(currentSnap);
    } else {
      if (historyIdx < historyStack.length - 1) {
        historyStack = historyStack.slice(0, historyIdx + 1);
      }
      historyStack.push(captureEditorSnapshot());
    }
    if (historyStack.length > MAX_HISTORY) {
      const overflow = historyStack.length - MAX_HISTORY;
      historyStack.splice(0, overflow);
      historyIdx = historyStack.length - 1;
    } else {
      historyIdx = historyStack.length - 1;
    }
    updateUndoRedoButtons();
  }

  function armTypingHistorySnapshot() {
    if (isApplyingHistory || !draftTemplate) return;
    if (!typingSnapshotArmed) {
      // Ensure current committed state sits at historyIdx before typing mutates draft
      pushHistory(false);
      typingSnapshotArmed = true;
    }
    if (typingSnapshotTimer) clearTimeout(typingSnapshotTimer);
    typingSnapshotTimer = setTimeout(() => {
      typingSnapshotArmed = false;
      pushHistory(false);
    }, 850);
  }

  function commitTypingSnapshotIfNeeded() {
    if (typingSnapshotTimer) {
      clearTimeout(typingSnapshotTimer);
      typingSnapshotTimer = null;
    }
    if (typingSnapshotArmed) {
      typingSnapshotArmed = false;
      pushHistory(false);
    }
  }

  function updateUndoRedoButtons() {
    const undoBtn = document.getElementById("rcUndoBtn");
    const redoBtn = document.getElementById("rcRedoBtn");
    if (undoBtn) undoBtn.disabled = historyIdx <= 0;
    if (redoBtn) redoBtn.disabled = historyIdx < 0 || historyIdx >= historyStack.length - 1;
  }

  function applyHistorySnapshot(snap) {
    if (!snap) return;
    isApplyingHistory = true;
    try {
      draftTemplate = clone(snap.template);
      sampleRows = clone(snap.sampleRows);
      if (selectedColIdx !== null && selectedColIdx >= draftTemplate.columns.length) {
        selectedColIdx = null;
      }
      // Clean out-of-range selected rows
      selectedRowIndices = new Set(Array.from(selectedRowIndices).filter(i => i >= 0 && i < sampleRows.length));
      syncMetaInputsFromDraft();
      renderQuickBlocks();
      renderContextBar();
      renderExcelGrid();
      refreshIcons();
      scheduleAutoSave();
    } finally {
      isApplyingHistory = false;
      updateUndoRedoButtons();
    }
  }

  function undoEditorChange() {
    commitTypingSnapshotIfNeeded();
    if (historyIdx <= 0) return;
    historyIdx -= 1;
    applyHistorySnapshot(historyStack[historyIdx]);
  }
  window.undoEditorChange = undoEditorChange;

  function redoEditorChange() {
    if (historyIdx < 0 || historyIdx >= historyStack.length - 1) return;
    historyIdx += 1;
    applyHistorySnapshot(historyStack[historyIdx]);
  }
  window.redoEditorChange = redoEditorChange;

  function setSaveStatus(state, text) {
    const wrap = document.getElementById("rcSaveIndicator");
    const label = document.getElementById("rcSaveText");
    if (wrap) {
      wrap.classList.remove("is-saved", "is-saving", "is-local", "is-error");
      wrap.classList.add(`is-${state}`);
    }
    if (label && text) label.textContent = text;
  }

  function scheduleAutoSave() {
    if (!draftTemplate) return;
    setSaveStatus("saving", "جارٍ الحفظ…");
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => {
      autoSaveTimer = null;
      saveCurrentDraftTemplate(true);
    }, AUTOSAVE_DELAY_MS);
  }

  function toggleSheetSettingsDrawer(forceOpen) {
    const el = document.getElementById("rcSettingsDrawer");
    if (!el) return;
    if (typeof forceOpen === "boolean") el.classList.toggle("open", forceOpen);
    else el.classList.toggle("open");
    if (el.classList.contains("open")) {
      const b = document.getElementById("rcBlocksDrawer");
      if (b) b.classList.remove("open");
    }
    refreshIcons();
  }
  window.toggleSheetSettingsDrawer = toggleSheetSettingsDrawer;

  function toggleStandardBlocksDrawer(forceOpen) {
    const el = document.getElementById("rcBlocksDrawer");
    if (!el) return;
    if (typeof forceOpen === "boolean") el.classList.toggle("open", forceOpen);
    else el.classList.toggle("open");
    if (el.classList.contains("open")) {
      const s = document.getElementById("rcSettingsDrawer");
      if (s) s.classList.remove("open");
    }
    renderQuickBlocks();
    refreshIcons();
  }
  window.toggleStandardBlocksDrawer = toggleStandardBlocksDrawer;

  function selectTemplateForDesign(templateId) {
    const tpl = window.AlbayanRecordsCenter.getTemplateById(templateId);
    if (tpl) {
      draftTemplate = clone(tpl);
      selectedColIdx = null;
      selectedRowIndices.clear();
      lastClickedRowIdx = null;
      resetEditorHistory();
      renderDesigner();
    }
  }
  window.selectTemplateForDesign = selectTemplateForDesign;

  function syncMetaInputsFromDraft() {
    if (!draftTemplate) return;
    const nameEl = document.getElementById("rcEditName");
    const descEl = document.getElementById("rcEditDesc");
    const penEl = document.getElementById("rcEditPenalty");
    const passEl = document.getElementById("rcEditPass");
    const excEl = document.getElementById("rcEditExcellent");
    const tTot = document.getElementById("rcToggleTotal");
    const tPct = document.getElementById("rcTogglePercent");
    const tGrd = document.getElementById("rcToggleGradeBadge");

    if (nameEl && document.activeElement !== nameEl) nameEl.value = draftTemplate.name || "";
    if (descEl && document.activeElement !== descEl) descEl.value = draftTemplate.description || "";
    if (penEl && document.activeElement !== penEl) penEl.value = draftTemplate.attendancePenalty != null ? draftTemplate.attendancePenalty : 0.5;
    if (passEl && document.activeElement !== passEl) passEl.value = draftTemplate.passThreshold != null ? draftTemplate.passThreshold : 50;
    if (excEl && document.activeElement !== excEl) excEl.value = draftTemplate.excellentThreshold != null ? draftTemplate.excellentThreshold : 90;
    if (tTot) tTot.checked = draftTemplate.showTotal !== false;
    if (tPct) tPct.checked = draftTemplate.showPercentage !== false;
    if (tGrd) tGrd.checked = Boolean(draftTemplate.showGradeBadge);

    const swatchesEl = document.getElementById("rcColorSwatches");
    if (swatchesEl) {
      swatchesEl.innerHTML = SWATCH_COLORS.map(hex => `
        <button type="button" class="rc-swatch ${draftTemplate.accentColor === hex ? 'active' : ''}" style="background:${hex};" onclick="pickDraftColor('${hex}')" aria-label="لون ${hex}"></button>
      `).join("");
    }
  }

  function renderDesigner() {
    const engine = window.AlbayanRecordsCenter;
    rcState = engine.loadStateLocal();
    if (!draftTemplate) {
      draftTemplate = clone(rcState.templates[0]);
    }
    if (!Array.isArray(draftTemplate.columns) || draftTemplate.columns.length === 0) {
      draftTemplate.columns = clone(engine.BUILTIN_PRESETS[0].columns);
    }
    if (selectedColIdx !== null && (selectedColIdx < 0 || selectedColIdx >= draftTemplate.columns.length)) {
      selectedColIdx = null;
    }
    if (historyStack.length === 0) {
      resetEditorHistory();
    } else {
      updateUndoRedoButtons();
    }

    syncMetaInputsFromDraft();
    renderQuickBlocks();
    renderContextBar();
    renderExcelGrid();
    refreshIcons();
  }

  function pickDraftColor(hex) {
    if (!draftTemplate || draftTemplate.accentColor === hex) return;
    commitTypingSnapshotIfNeeded();
    draftTemplate.accentColor = hex;
    pushHistory(true);
    syncMetaInputsFromDraft();
    renderExcelGrid();
    refreshIcons();
    scheduleAutoSave();
  }
  window.pickDraftColor = pickDraftColor;

  function onDesignerMetaChange(triggerSave = false) {
    if (!draftTemplate) return;
    const active = document.activeElement;
    const isTypingText = active && (active.id === "rcEditName" || active.id === "rcEditDesc");
    const prevShowTotal = draftTemplate.showTotal;
    const prevShowPct = draftTemplate.showPercentage;
    const prevShowGrade = draftTemplate.showGradeBadge;

    if (isTypingText) armTypingHistorySnapshot();
    else commitTypingSnapshotIfNeeded();

    const nameVal = document.getElementById("rcEditName")?.value;
    if (nameVal !== undefined) draftTemplate.name = String(nameVal).trim() || "سجل مخصص";
    const descVal = document.getElementById("rcEditDesc")?.value;
    if (descVal !== undefined) draftTemplate.description = String(descVal).trim();

    const pen = parseFloat(document.getElementById("rcEditPenalty")?.value);
    if (Number.isFinite(pen) && pen >= 0) draftTemplate.attendancePenalty = pen;
    const pass = parseFloat(document.getElementById("rcEditPass")?.value);
    if (Number.isFinite(pass)) draftTemplate.passThreshold = Math.max(0, Math.min(100, pass));
    const exc = parseFloat(document.getElementById("rcEditExcellent")?.value);
    if (Number.isFinite(exc)) draftTemplate.excellentThreshold = Math.max(0, Math.min(100, exc));

    const tTot = document.getElementById("rcToggleTotal");
    const tPct = document.getElementById("rcTogglePercent");
    const tGrd = document.getElementById("rcToggleGradeBadge");
    if (tTot) draftTemplate.showTotal = Boolean(tTot.checked);
    if (tPct) draftTemplate.showPercentage = Boolean(tPct.checked);
    if (tGrd) draftTemplate.showGradeBadge = Boolean(tGrd.checked);

    const structureChanged = (prevShowTotal !== draftTemplate.showTotal) ||
      (prevShowPct !== draftTemplate.showPercentage) ||
      (prevShowGrade !== draftTemplate.showGradeBadge);

    if (structureChanged) {
      renderExcelGrid();
      refreshIcons();
      pushHistory(true);
    } else if (!isTypingText) {
      updateExcelComputedCells();
      pushHistory(false);
    }

    if (triggerSave) scheduleAutoSave();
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
        <i data-lucide="plus" style="width:12px;height:12px;" aria-hidden="true"></i>
        <span>${esc(b.label)}</span>
      </button>
    `).join("");
  }

  function addStandardBlockToDraft(key) {
    if (!draftTemplate) return;
    const block = window.AlbayanRecordsCenter.COLUMN_LIBRARY.find(b => b.key === key);
    if (!block) return;
    commitTypingSnapshotIfNeeded();
    draftTemplate.columns.push({ ...clone(block), enabled: true });
    selectedRowIndices.clear();
    selectedColIdx = draftTemplate.columns.length - 1;
    pushHistory(true);
    renderQuickBlocks();
    renderContextBar();
    renderExcelGrid();
    refreshIcons();
    scheduleAutoSave();
    scrollColumnIntoView(selectedColIdx);
  }
  window.addStandardBlockToDraft = addStandardBlockToDraft;

  function scrollColumnIntoView(colIdx) {
    setTimeout(() => {
      const th = document.querySelector(`.rc-excel-head-row th[data-col-idx="${colIdx}"]`);
      if (th && typeof th.scrollIntoView === "function") {
        th.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
      }
    }, 30);
  }

  function insertExcelColumn(afterIdx) {
    if (!draftTemplate) return;
    commitTypingSnapshotIfNeeded();
    const newCol = {
      key: "custom_" + Date.now().toString(36),
      label: "عمود جديد",
      type: "mark",
      maxMark: 20,
      includeInTotal: true,
      enabled: true
    };
    let targetIdx;
    if (typeof afterIdx === "number" && afterIdx >= 0 && afterIdx < draftTemplate.columns.length) {
      draftTemplate.columns.splice(afterIdx + 1, 0, newCol);
      targetIdx = afterIdx + 1;
    } else {
      draftTemplate.columns.push(newCol);
      targetIdx = draftTemplate.columns.length - 1;
    }
    selectedRowIndices.clear();
    selectedColIdx = targetIdx;
    pushHistory(true);
    renderQuickBlocks();
    renderContextBar();
    renderExcelGrid();
    refreshIcons();
    scheduleAutoSave();
    scrollColumnIntoView(targetIdx);
    setTimeout(() => {
      const inp = document.querySelector(`.rc-excel-head-row th[data-col-idx="${targetIdx}"] .rc-head-label-input`);
      if (inp) {
        inp.focus();
        inp.select();
      }
    }, 60);
  }
  window.insertExcelColumn = insertExcelColumn;

  function duplicateSelectedCol() {
    if (!draftTemplate || selectedColIdx === null || !draftTemplate.columns[selectedColIdx]) return;
    commitTypingSnapshotIfNeeded();
    const src = draftTemplate.columns[selectedColIdx];
    const copy = clone(src);
    copy.key = "custom_" + Date.now().toString(36) + Math.floor(Math.random() * 99);
    copy.label = `${src.label} (نسخة)`;
    const targetIdx = selectedColIdx + 1;
    draftTemplate.columns.splice(targetIdx, 0, copy);
    // Copy sample row values too
    sampleRows.forEach(r => {
      if (r[src.key] !== undefined) r[copy.key] = r[src.key];
    });
    selectedColIdx = targetIdx;
    pushHistory(true);
    renderQuickBlocks();
    renderContextBar();
    renderExcelGrid();
    refreshIcons();
    scheduleAutoSave();
    scrollColumnIntoView(targetIdx);
  }
  window.duplicateSelectedCol = duplicateSelectedCol;

  function selectExcelColumn(idx, forceSelect = false) {
    if (!draftTemplate || idx < 0 || idx >= draftTemplate.columns.length) return;
    commitTypingSnapshotIfNeeded();
    if (!forceSelect && selectedColIdx === idx && selectedRowIndices.size === 0) {
      selectedColIdx = null;
    } else {
      selectedColIdx = idx;
      selectedRowIndices.clear();
    }
    renderContextBar();
    syncGridSelectionClasses();
    refreshIcons();
  }
  window.selectExcelColumn = selectExcelColumn;

  function clearEditorSelection() {
    selectedColIdx = null;
    selectedRowIndices.clear();
    lastClickedRowIdx = null;
    renderContextBar();
    syncGridSelectionClasses();
    refreshIcons();
  }
  window.clearEditorSelection = clearEditorSelection;

  function toggleRowSelection(rowIdx, event) {
    if (event) event.stopPropagation();
    if (rowIdx < 0 || rowIdx >= sampleRows.length) return;
    commitTypingSnapshotIfNeeded();
    selectedColIdx = null;

    if (event && event.shiftKey && lastClickedRowIdx !== null && lastClickedRowIdx < sampleRows.length) {
      const start = Math.min(lastClickedRowIdx, rowIdx);
      const end = Math.max(lastClickedRowIdx, rowIdx);
      for (let i = start; i <= end; i++) selectedRowIndices.add(i);
    } else if (selectedRowIndices.has(rowIdx)) {
      selectedRowIndices.delete(rowIdx);
    } else {
      selectedRowIndices.add(rowIdx);
    }
    lastClickedRowIdx = rowIdx;
    renderContextBar();
    syncGridSelectionClasses();
    refreshIcons();
  }
  window.toggleRowSelection = toggleRowSelection;

  function toggleSelectAllRows() {
    commitTypingSnapshotIfNeeded();
    selectedColIdx = null;
    if (selectedRowIndices.size === sampleRows.length && sampleRows.length > 0) {
      selectedRowIndices.clear();
    } else {
      selectedRowIndices = new Set(sampleRows.map((_, i) => i));
    }
    renderContextBar();
    syncGridSelectionClasses();
    refreshIcons();
  }
  window.toggleSelectAllRows = toggleSelectAllRows;

  function syncGridSelectionClasses() {
    const viewport = document.getElementById("rcExcelViewport");
    if (!viewport) return;

    viewport.querySelectorAll(".is-selected-col").forEach(el => el.classList.remove("is-selected-col"));
    if (selectedColIdx !== null) {
      viewport.querySelectorAll(`[data-col-idx="${selectedColIdx}"]`).forEach(el => el.classList.add("is-selected-col"));
    }

    viewport.querySelectorAll("tr[data-row-idx]").forEach(tr => {
      const idx = Number(tr.getAttribute("data-row-idx"));
      const sel = selectedRowIndices.has(idx);
      tr.classList.toggle("is-selected-row", sel);
      const handle = tr.querySelector(".rc-row-handle");
      if (handle) handle.setAttribute("aria-pressed", String(sel));
    });

    const selectAllBtn = viewport.querySelector(".rc-select-all-btn");
    if (selectAllBtn) {
      const allSel = sampleRows.length > 0 && selectedRowIndices.size === sampleRows.length;
      const someSel = selectedRowIndices.size > 0 && !allSel;
      selectAllBtn.classList.toggle("is-checked", allSel);
      selectAllBtn.classList.toggle("is-indeterminate", someSel);
      selectAllBtn.setAttribute("aria-pressed", String(allSel));
    }
  }

  function renderContextBar() {
    const bar = document.getElementById("rcContextBar");
    if (!bar) return;

    // 1. Row Multi-Select Bulk Context Bar
    if (selectedRowIndices.size > 0) {
      const count = selectedRowIndices.size;
      const allSelected = count === sampleRows.length && sampleRows.length > 0;
      const labelTxt = count === 1 ? "صف واحد محدد" : `${count} صفوف محددة`;
      bar.style.display = "flex";
      bar.setAttribute("data-mode", "rows");
      bar.innerHTML = `
        <div class="rc-ctx-lead">
          <span class="rc-ctx-badge">${esc(labelTxt)}</span>
          <button type="button" class="rc-ctx-link-btn" onclick="toggleSelectAllRows()">${allSelected ? 'إلغاء الكل' : 'تحديد الكل'}</button>
        </div>
        <div class="rc-ctx-actions">
          <button type="button" class="rc-ctx-btn" onclick="insertRowAfterSelected()" title="إضافة صف بعد التحديد">
            <i data-lucide="plus" style="width:14px;height:14px;color:var(--rc-excel);" aria-hidden="true"></i>
            <span>إضافة صف</span>
          </button>
          <button type="button" class="rc-ctx-btn" onclick="duplicateSelectedRows()" title="نسخ الصفوف المحددة">
            <i data-lucide="copy" style="width:14px;height:14px;" aria-hidden="true"></i>
            <span>نسخ</span>
          </button>
          <button type="button" class="rc-ctx-btn" onclick="clearSelectedRowsValues()" title="مسح القيم">
            <i data-lucide="eraser" style="width:14px;height:14px;" aria-hidden="true"></i>
            <span>مسح</span>
          </button>
          <button type="button" class="rc-ctx-btn danger" onclick="deleteSelectedRows()" title="حذف الصفوف المحددة">
            <i data-lucide="trash-2" style="width:14px;height:14px;" aria-hidden="true"></i>
            <span>حذف</span>
          </button>
          <button type="button" class="rc-icon-btn rc-ctx-close" onclick="clearEditorSelection()" aria-label="إغلاق شريط التحديد" title="إغلاق">
            <i data-lucide="x" style="width:14px;height:14px;" aria-hidden="true"></i>
          </button>
        </div>
      `;
      return;
    }

    // 2. Selected Column Context Bar
    if (selectedColIdx !== null && draftTemplate && draftTemplate.columns[selectedColIdx]) {
      const col = draftTemplate.columns[selectedColIdx];
      const letter = excelColLetter(selectedColIdx + 1);
      const isGraded = col.type === "mark" || col.type === "auto_attendance";
      const typeOpts = COLUMN_TYPES.map(t => `<option value="${t.value}" ${col.type === t.value ? 'selected' : ''}>${t.label}</option>`).join("");

      let extraField = "";
      if (isGraded) {
        extraField = `<input type="number" class="rc-input rc-ctx-extra" min="1" max="500" inputmode="decimal" value="${esc(col.maxMark != null ? col.maxMark : 20)}" title="الدرجة العظمى" placeholder="الدرجة" aria-label="الدرجة العظمى" onchange="updateSelectedCol('maxMark', this.value)" />`;
      } else if (col.type === "select") {
        extraField = `<input type="text" class="rc-input rc-ctx-extra rc-ctx-opts" value="${esc((col.options || []).join(', '))}" title="الخيارات مفصولة بفاصلة" placeholder="ممتاز, جيد…" aria-label="خيارات القائمة" onchange="updateSelectedCol('options', this.value)" />`;
      } else if (col.type === "number" || col.type === "auto_pages" || col.type === "absent_days") {
        extraField = `<input type="text" class="rc-input rc-ctx-extra" value="${esc(col.unit || '')}" title="الوحدة" placeholder="الوحدة" aria-label="الوحدة" onchange="updateSelectedCol('unit', this.value)" />`;
      }

      bar.style.display = "flex";
      bar.setAttribute("data-mode", "col");
      bar.innerHTML = `
        <div class="rc-ctx-lead">
          <span class="rc-ctx-badge rc-ctx-col-tag">عمود ${letter}</span>
          <select class="rc-select rc-ctx-type" onchange="updateSelectedCol('type', this.value)" aria-label="نوع العمود" title="نوع العمود">${typeOpts}</select>
          ${extraField}
          <input type="text" class="rc-input rc-ctx-group" value="${esc(col.group || '')}" placeholder="مجموعة…" aria-label="اسم المجموعة" autocomplete="off" onchange="updateSelectedCol('group', this.value)" />
        </div>
        <div class="rc-ctx-actions">
          <button type="button" class="rc-icon-btn rc-ctx-icon" aria-label="تحريك لليمين" title="تحريك لليمين" ${selectedColIdx === 0 ? 'disabled' : ''} onclick="moveSelectedCol(-1)"><i data-lucide="chevron-right" style="width:14px;height:14px;" aria-hidden="true"></i></button>
          <button type="button" class="rc-icon-btn rc-ctx-icon" aria-label="تحريك لليسار" title="تحريك لليسار" ${selectedColIdx === draftTemplate.columns.length - 1 ? 'disabled' : ''} onclick="moveSelectedCol(1)"><i data-lucide="chevron-left" style="width:14px;height:14px;" aria-hidden="true"></i></button>
          <button type="button" class="rc-icon-btn rc-ctx-icon" aria-label="نسخ العمود" title="نسخ العمود" onclick="duplicateSelectedCol()"><i data-lucide="copy" style="width:14px;height:14px;" aria-hidden="true"></i></button>
          <button type="button" class="rc-icon-btn rc-ctx-icon" aria-label="${col.enabled === false ? 'إظهار العمود' : 'إخفاء العمود'}" title="${col.enabled === false ? 'إظهار العمود' : 'إخفاء العمود'}" onclick="updateSelectedCol('enabled', ${col.enabled === false ? 'true' : 'false'})">
            <i data-lucide="${col.enabled === false ? 'eye-off' : 'eye'}" style="width:14px;height:14px;" aria-hidden="true"></i>
          </button>
          <button type="button" class="rc-icon-btn rc-ctx-icon" aria-label="إدراج عمود بعده" title="إدراج عمود بعده" onclick="insertExcelColumn(${selectedColIdx})"><i data-lucide="plus" style="width:14px;height:14px;color:var(--rc-excel);" aria-hidden="true"></i></button>
          <button type="button" class="rc-icon-btn rc-ctx-icon danger" aria-label="حذف العمود" title="حذف العمود" onclick="deleteSelectedCol()"><i data-lucide="trash-2" style="width:14px;height:14px;" aria-hidden="true"></i></button>
          <button type="button" class="rc-icon-btn rc-ctx-close" onclick="clearEditorSelection()" aria-label="إغلاق شريط العمود" title="إغلاق">
            <i data-lucide="x" style="width:14px;height:14px;" aria-hidden="true"></i>
          </button>
        </div>
      `;
      return;
    }

    // 3. Default: Completely hidden so the table fills the screen!
    bar.style.display = "none";
    bar.removeAttribute("data-mode");
    bar.innerHTML = "";
  }

  function updateSelectedCol(prop, val) {
    if (!draftTemplate || selectedColIdx === null || !draftTemplate.columns[selectedColIdx]) return;
    commitTypingSnapshotIfNeeded();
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
    pushHistory(true);
    renderContextBar();
    renderExcelGrid();
    refreshIcons();
    scheduleAutoSave();
  }
  window.updateSelectedCol = updateSelectedCol;

  function renameHeaderInline(idx, val) {
    if (!draftTemplate || !draftTemplate.columns[idx]) return;
    armTypingHistorySnapshot();
    draftTemplate.columns[idx].label = String(val || "").trim() || "عمود";
    scheduleAutoSave();
  }
  window.renameHeaderInline = renameHeaderInline;

  function moveSelectedCol(dir) {
    if (!draftTemplate || selectedColIdx === null) return;
    const target = selectedColIdx + dir;
    if (target < 0 || target >= draftTemplate.columns.length) return;
    commitTypingSnapshotIfNeeded();
    const arr = draftTemplate.columns;
    const tmp = arr[selectedColIdx];
    arr[selectedColIdx] = arr[target];
    arr[target] = tmp;
    selectedColIdx = target;
    pushHistory(true);
    renderContextBar();
    renderExcelGrid();
    refreshIcons();
    scheduleAutoSave();
  }
  window.moveSelectedCol = moveSelectedCol;

  function deleteSelectedCol() {
    if (!draftTemplate || selectedColIdx === null) return;
    if (draftTemplate.columns.length <= 1) {
      showToast("يجب أن يحتوي السجل على عمود واحد على الأقل.", "err");
      return;
    }
    commitTypingSnapshotIfNeeded();
    draftTemplate.columns.splice(selectedColIdx, 1);
    if (selectedColIdx >= draftTemplate.columns.length) {
      selectedColIdx = draftTemplate.columns.length - 1;
    }
    pushHistory(true);
    renderQuickBlocks();
    renderContextBar();
    renderExcelGrid();
    refreshIcons();
    scheduleAutoSave();
  }
  window.deleteSelectedCol = deleteSelectedCol;

  function handleCellKeydown(event, rowIdx, colKey) {
    if (event.key === "Enter") {
      event.preventDefault();
      const nextTr = document.querySelector(`tr[data-row-idx="${rowIdx + 1}"]`);
      if (nextTr) {
        const nextInp = nextTr.querySelector(`[data-cell-key="${CSS.escape(colKey)}"]`);
        if (nextInp) nextInp.focus();
      } else {
        event.target.blur();
      }
    }
  }
  window.handleCellKeydown = handleCellKeydown;

  function onSampleCellEdit(rowIdx, key, val, isNumeric) {
    if (!sampleRows[rowIdx]) return;
    armTypingHistorySnapshot();
    if (isNumeric) {
      const n = parseFloat(val);
      sampleRows[rowIdx][key] = Number.isFinite(n) && n >= 0 ? n : 0;
    } else {
      sampleRows[rowIdx][key] = val;
    }
    updateExcelComputedCells();
  }
  window.onSampleCellEdit = onSampleCellEdit;

  function createBlankSampleRow() {
    const row = { name: `طالب جديد ${sampleRows.length + 1}` };
    const cols = (draftTemplate && draftTemplate.columns) || [];
    cols.forEach(c => {
      if (c.type === "mark") row[c.key] = 0;
      else if (c.type === "number" || c.type === "auto_pages" || c.type === "absent_days") row[c.key] = 0;
      else if (c.type === "select") row[c.key] = (Array.isArray(c.options) && c.options[0]) || "ممتاز";
      else if (c.type !== "auto_attendance") row[c.key] = "";
    });
    return row;
  }

  function addSampleExcelRow(focusNew = true) {
    commitTypingSnapshotIfNeeded();
    const newRow = createBlankSampleRow();
    sampleRows.push(newRow);
    const newIdx = sampleRows.length - 1;
    pushHistory(true);
    renderExcelGrid();
    refreshIcons();
    if (focusNew) {
      setTimeout(() => {
        const inp = document.querySelector(`tr[data-row-idx="${newIdx}"] .rc-cell-name`);
        if (inp) {
          inp.focus();
          inp.select();
        }
      }, 20);
    }
  }
  window.addSampleExcelRow = addSampleExcelRow;

  function insertRowAfterSelected() {
    if (selectedRowIndices.size === 0) {
      addSampleExcelRow(true);
      return;
    }
    commitTypingSnapshotIfNeeded();
    const maxIdx = Math.max(...Array.from(selectedRowIndices));
    const insertAt = Math.min(sampleRows.length, maxIdx + 1);
    sampleRows.splice(insertAt, 0, createBlankSampleRow());
    selectedRowIndices = new Set([insertAt]);
    lastClickedRowIdx = insertAt;
    pushHistory(true);
    renderContextBar();
    renderExcelGrid();
    refreshIcons();
    setTimeout(() => {
      const inp = document.querySelector(`tr[data-row-idx="${insertAt}"] .rc-cell-name`);
      if (inp) {
        inp.focus();
        inp.select();
      }
    }, 20);
  }
  window.insertRowAfterSelected = insertRowAfterSelected;

  function duplicateSelectedRows() {
    if (selectedRowIndices.size === 0) return;
    commitTypingSnapshotIfNeeded();
    const sorted = Array.from(selectedRowIndices).sort((a, b) => a - b);
    const copies = sorted.map(i => {
      const c = clone(sampleRows[i]);
      c.name = `${c.name || "طالب"} (نسخة)`;
      return c;
    });
    const insertAt = sorted[sorted.length - 1] + 1;
    sampleRows.splice(insertAt, 0, ...copies);
    selectedRowIndices = new Set(copies.map((_, idx) => insertAt + idx));
    pushHistory(true);
    renderContextBar();
    renderExcelGrid();
    refreshIcons();
  }
  window.duplicateSelectedRows = duplicateSelectedRows;

  function clearSelectedRowsValues() {
    if (selectedRowIndices.size === 0) return;
    commitTypingSnapshotIfNeeded();
    const cols = (draftTemplate && draftTemplate.columns) || [];
    selectedRowIndices.forEach(idx => {
      const row = sampleRows[idx];
      if (!row) return;
      cols.forEach(c => {
        if (c.type === "mark" || c.type === "number" || c.type === "auto_pages" || c.type === "absent_days") {
          row[c.key] = 0;
        } else if (c.type === "select") {
          row[c.key] = (Array.isArray(c.options) && c.options[0]) || "";
        } else if (c.type !== "auto_attendance") {
          row[c.key] = "";
        }
      });
    });
    pushHistory(true);
    renderExcelGrid();
    refreshIcons();
  }
  window.clearSelectedRowsValues = clearSelectedRowsValues;

  function deleteSelectedRows() {
    if (selectedRowIndices.size === 0) return;
    commitTypingSnapshotIfNeeded();
    sampleRows = sampleRows.filter((_, i) => !selectedRowIndices.has(i));
    selectedRowIndices.clear();
    lastClickedRowIdx = null;
    pushHistory(true);
    renderContextBar();
    renderExcelGrid();
    refreshIcons();
  }
  window.deleteSelectedRows = deleteSelectedRows;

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
    const maxTotal = engine.getTemplateMaxTotal(draftTemplate);

    const showTotal = draftTemplate.showTotal !== false && maxTotal > 0;
    const showPct = draftTemplate.showPercentage !== false && maxTotal > 0;
    const showGrade = Boolean(draftTemplate.showGradeBadge && maxTotal > 0);
    const hasGroups = cols.some(c => c.group);
    const allRowsSelected = sampleRows.length > 0 && selectedRowIndices.size === sampleRows.length;
    const someRowsSelected = selectedRowIndices.size > 0 && !allRowsSelected;

    // 1. Excel Column Letters Row (A, B, C...) — Click letter to toggle contextual column bar
    let lettersHtml = `<th class="rc-sticky-idx rc-corner-th"></th><th class="rc-col-fixed rc-sticky-name">A</th>`;
    cols.forEach((c, idx) => {
      const selCls = idx === selectedColIdx ? "is-selected-col" : "";
      lettersHtml += `<th class="${selCls}" data-col-idx="${idx}" role="button" tabindex="0" title="تحديد عمود ${excelColLetter(idx + 1)}" onclick="selectExcelColumn(${idx})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();selectExcelColumn(${idx});}">${excelColLetter(idx + 1)}</th>`;
    });
    let extraIdx = cols.length + 1;
    if (showTotal) lettersHtml += `<th>${excelColLetter(extraIdx++)}</th>`;
    if (showPct) lettersHtml += `<th>${excelColLetter(extraIdx++)}</th>`;
    if (showGrade) lettersHtml += `<th>${excelColLetter(extraIdx++)}</th>`;
    lettersHtml += `<th class="rc-add-col-th" title="إضافة عمود جديد" aria-label="إضافة عمود جديد" role="button" tabindex="0" onclick="insertExcelColumn()" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();insertExcelColumn();}">+</th>`;

    // 2. Optional Group Header Row (merge consecutive ungrouped columns cleanly)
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

    // 3. Inline-Editable Column Headers Row + Select-All Row Checkbox in corner
    let headHtml = `
      <th class="rc-sticky-idx rc-corner-head">
        <button type="button" class="rc-select-all-btn ${allRowsSelected ? 'is-checked' : ''} ${someRowsSelected ? 'is-indeterminate' : ''}" onclick="toggleSelectAllRows()" aria-label="تحديد كل الصفوف" aria-pressed="${allRowsSelected}" title="تحديد الكل">
          <span class="rc-check-box" aria-hidden="true"></span>
        </button>
      </th>
      <th class="rc-col-fixed rc-sticky-name">اسم الطالب</th>
    `;
    cols.forEach((c, idx) => {
      const selCls = idx === selectedColIdx ? "is-selected-col" : "";
      const disCls = c.enabled === false ? "is-disabled-col" : "";
      const wideCls = (c.type === "surah_range" || c.type === "text") ? "rc-col-wide" : "";
      const subTxt = (c.type === "mark" || c.type === "auto_attendance")
        ? `${c.maxMark || 20}`
        : (c.unit ? `${c.unit}` : "");
      headHtml += `
        <th class="${selCls} ${disCls} ${wideCls}" data-col-idx="${idx}" onclick="if(event.target === this || event.target.classList.contains('rc-head-sub')) selectExcelColumn(${idx})">
          <input type="text" class="rc-head-label-input" value="${esc(c.label)}" oninput="renameHeaderInline(${idx}, this.value)" onfocus="selectExcelColumn(${idx}, true)" aria-label="اسم العمود ${excelColLetter(idx + 1)}" />
          ${subTxt ? `<span class="rc-head-sub" onclick="event.stopPropagation(); selectExcelColumn(${idx});">${esc(subTxt)}</span>` : ""}
        </th>
      `;
    });
    if (showTotal) headHtml += `<th class="rc-col-fixed">المجموع<span class="rc-head-sub">${maxTotal}</span></th>`;
    if (showPct) headHtml += `<th class="rc-col-fixed">النسبة<span class="rc-head-sub">%</span></th>`;
    if (showGrade) headHtml += `<th class="rc-col-fixed">التقدير</th>`;
    headHtml += `<th class="rc-add-col-th" title="إضافة عمود جديد" aria-label="إضافة عمود" role="button" tabindex="0" onclick="insertExcelColumn()" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();insertExcelColumn();}">+</th>`;

    // 4. Direct-Manipulation Interactive Student Rows
    const totalColSpan = 2 + cols.length + (showTotal ? 1 : 0) + (showPct ? 1 : 0) + (showGrade ? 1 : 0) + 1;
    const bodyRowsHtml = sampleRows.map((row, rIdx) => {
      const calc = computeSampleRow(row);
      const isRowSel = selectedRowIndices.has(rIdx);
      let cellsHtml = `
        <td class="rc-row-num rc-sticky-idx">
          <button type="button" class="rc-row-handle" onclick="toggleRowSelection(${rIdx}, event)" aria-label="تحديد الصف ${rIdx + 1}" aria-pressed="${isRowSel}" title="تحديد الصف">
            <span class="rc-row-idx-txt">${rIdx + 1}</span>
            <span class="rc-row-check-mark" aria-hidden="true">✓</span>
          </button>
        </td>
      `;
      cellsHtml += `<td class="rc-cell rc-sticky-name"><input type="text" class="rc-cell-input rc-cell-name" data-cell-key="name" value="${esc(row.name)}" aria-label="اسم الطالب صف ${rIdx + 1}" oninput="onSampleCellEdit(${rIdx}, 'name', this.value, false)" onkeydown="handleCellKeydown(event, ${rIdx}, 'name')" /></td>`;

      cols.forEach((c, cIdx) => {
        const selCls = cIdx === selectedColIdx ? "is-selected-col" : "";
        const disCls = c.enabled === false ? "is-disabled-col" : "";
        const tdCls = `rc-cell ${selCls} ${disCls}`;
        const safeKey = esc(c.key);

        if (c.type === "auto_attendance") {
          const val = calc.attValues[c.key] !== undefined ? calc.attValues[c.key] : (c.maxMark || 30);
          cellsHtml += `<td class="${tdCls} rc-cell-static" data-col-idx="${cIdx}"><span id="rc-att-${rIdx}-${safeKey}">${val}</span> <small style="color:var(--rc-muted);">/ ${c.maxMark || 30}</small></td>`;
        } else if (c.type === "mark") {
          const m = Number(c.maxMark) || 20;
          const val = row[c.key] !== undefined ? row[c.key] : 0;
          cellsHtml += `<td class="${tdCls}" data-col-idx="${cIdx}"><input type="number" inputmode="decimal" class="rc-cell-input" data-cell-key="${safeKey}" min="0" max="${m}" step="0.5" value="${esc(val)}" aria-label="${esc(c.label)} صف ${rIdx + 1}" oninput="onSampleCellEdit(${rIdx}, '${safeKey}', this.value, true)" onkeydown="handleCellKeydown(event, ${rIdx}, '${safeKey}')" /></td>`;
        } else if (c.type === "absent_days" || c.type === "number" || c.type === "auto_pages") {
          const val = row[c.key] !== undefined ? row[c.key] : 0;
          cellsHtml += `<td class="${tdCls}" data-col-idx="${cIdx}"><input type="number" inputmode="decimal" class="rc-cell-input" data-cell-key="${safeKey}" min="0" step="0.5" value="${esc(val)}" aria-label="${esc(c.label)} صف ${rIdx + 1}" oninput="onSampleCellEdit(${rIdx}, '${safeKey}', this.value, true)" onkeydown="handleCellKeydown(event, ${rIdx}, '${safeKey}')" /></td>`;
        } else if (c.type === "select") {
          const opts = Array.isArray(c.options) && c.options.length > 0 ? c.options : ["ممتاز", "جيد جداً", "جيد"];
          const cur = row[c.key] !== undefined ? row[c.key] : opts[0];
          const optsHtml = opts.map(o => `<option value="${esc(o)}" ${cur === o ? 'selected' : ''}>${esc(o)}</option>`).join("");
          cellsHtml += `<td class="${tdCls}" data-col-idx="${cIdx}"><select class="rc-cell-select" data-cell-key="${safeKey}" aria-label="${esc(c.label)} صف ${rIdx + 1}" onchange="onSampleCellEdit(${rIdx}, '${safeKey}', this.value, false)">${optsHtml}</select></td>`;
        } else {
          const val = row[c.key] !== undefined ? row[c.key] : "";
          cellsHtml += `<td class="${tdCls}" data-col-idx="${cIdx}"><input type="text" class="rc-cell-input" data-cell-key="${safeKey}" value="${esc(val)}" placeholder="—" aria-label="${esc(c.label)} صف ${rIdx + 1}" oninput="onSampleCellEdit(${rIdx}, '${safeKey}', this.value, false)" onkeydown="handleCellKeydown(event, ${rIdx}, '${safeKey}')" /></td>`;
        }
      });

      if (showTotal) cellsHtml += `<td class="rc-cell-formula" style="color:${esc(draftTemplate.accentColor || '#15803d')};" id="rc-tot-${rIdx}"></td>`;
      if (showPct) cellsHtml += `<td class="rc-cell-formula" id="rc-pct-${rIdx}"></td>`;
      if (showGrade) cellsHtml += `<td class="rc-cell-formula" id="rc-grd-${rIdx}"></td>`;
      cellsHtml += `<td class="rc-cell-static"></td>`;

      return `<tr class="${isRowSel ? 'is-selected-row' : ''}" data-row-idx="${rIdx}">${cellsHtml}</tr>`;
    }).join("");

    // 5. Inline Add-Row Trigger inside table body
    const addRowHtml = `
      <tr class="rc-add-row-tr">
        <td class="rc-row-num rc-sticky-idx">
          <button type="button" class="rc-add-row-plus" onclick="addSampleExcelRow(true)" aria-label="إضافة صف جديد" title="إضافة صف">+</button>
        </td>
        <td class="rc-sticky-name rc-add-row-name-td">
          <button type="button" class="rc-add-row-btn" onclick="addSampleExcelRow(true)">
            <i data-lucide="plus" style="width:14px;height:14px;" aria-hidden="true"></i>
            <span>إضافة صف</span>
          </button>
        </td>
        <td colspan="${Math.max(1, totalColSpan - 2)}" class="rc-add-row-fill" onclick="addSampleExcelRow(true)"></td>
      </tr>
    `;

    // 6. Summary / Average Row (Excel SUM/AVG Row)
    const emptyMiddle = cols.map(() => `<td></td>`).join("");
    const footerRow = sampleRows.length > 0 ? `
      <tr class="rc-excel-summary-row">
        <td class="rc-row-num rc-sticky-idx">Σ</td>
        <td class="rc-cell-name rc-sticky-name" style="color:var(--rc-excel);">المتوسط</td>
        ${emptyMiddle}
        ${showTotal ? `<td class="rc-cell-formula" id="rc-avg-tot" style="color:var(--rc-excel);"></td>` : ""}
        ${showPct ? `<td class="rc-cell-formula" id="rc-avg-pct" style="color:var(--rc-excel);"></td>` : ""}
        ${showGrade ? `<td></td>` : ""}
        <td></td>
      </tr>
    ` : "";

    viewport.innerHTML = `
      <table class="rc-excel-table">
        <thead>
          <tr class="rc-excel-letters-row">${lettersHtml}</tr>
          ${groupRowHtml}
          <tr class="rc-excel-head-row">${headHtml}</tr>
        </thead>
        <tbody>
          ${bodyRowsHtml}
          ${addRowHtml}
          ${footerRow}
        </tbody>
      </table>
    `;

    updateExcelComputedCells();
  }

  async function saveCurrentDraftTemplate(silent = false) {
    if (!draftTemplate) return;
    if (autoSaveTimer) {
      clearTimeout(autoSaveTimer);
      autoSaveTimer = null;
    }
    if (isSavingNow) {
      pendingSaveAfterCurrent = true;
      return;
    }
    onDesignerMetaChange(false);
    const enabled = window.AlbayanRecordsCenter.getEnabledColumns(draftTemplate);
    if (enabled.length === 0) {
      setSaveStatus("error", "أظهر عموداً");
      if (!silent) showToast("يرجى إظهار عمود واحد على الأقل قبل الحفظ.", "err");
      return;
    }
    isSavingNow = true;
    setSaveStatus("saving", "جارٍ الحفظ…");
    try {
      const res = await window.AlbayanRecordsCenter.upsertTemplate(draftTemplate);
      rcState = res.state || window.AlbayanRecordsCenter.loadStateLocal();
      const fresh = window.AlbayanRecordsCenter.getTemplateById(draftTemplate.id);
      if (fresh && document.activeElement?.closest("#rcPanelDesigner") == null) {
        draftTemplate = clone(fresh);
      }
      renderGallery();
      if (res.synced) {
        setSaveStatus("saved", "تم الحفظ");
      } else {
        setSaveStatus("local", "محفوظ محلياً");
      }
      if (!silent) {
        showToast(res.synced ? "تم حفظ السجل ومزامنته مع السحابة ✓" : "تم حفظ السجل محلياً ✓", "ok");
      }
    } catch (e) {
      setSaveStatus("error", "تعذر الحفظ");
      if (!silent) showToast("تعذر حفظ السجل حالياً.", "err");
    } finally {
      isSavingNow = false;
      if (pendingSaveAfterCurrent) {
        pendingSaveAfterCurrent = false;
        scheduleAutoSave();
      }
    }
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
    const q = (document.getElementById("rcCirclesSearch")?.value || "").trim().toLowerCase();

    const filtered = allCircles.filter(c => {
      if (!q) return true;
      return String(c.name || "").toLowerCase().includes(q) || String(c.teacher_name || "").toLowerCase().includes(q);
    });

    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="rc-empty-note">لا توجد حلقات مطابقة حالياً.</div>`;
      return;
    }

    listEl.innerHTML = filtered.map(c => {
      const isChecked = checkedCircleIds.has(c.id);
      return `
        <label class="rc-modal-circle-item ${isChecked ? 'checked' : ''}">
          <input type="checkbox" ${isChecked ? 'checked' : ''} onchange="toggleCircleBindingCheck('${esc(c.id)}', this.checked)" />
          <div class="rc-modal-circle-info">
            <strong>${esc(c.name)}</strong>
            ${c.teacher_name ? `<span>${esc(c.teacher_name)}</span>` : ""}
          </div>
        </label>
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
    closeBindingsModal();
    renderGallery();
    showToast(res.synced ? "تم حفظ ربط السجل بالحلقات بنجاح ✓" : "تم حفظ الربط محلياً ✓", "ok");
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
        if (document.getElementById("rcBindingsModal")?.style.display === "flex") {
          syncBindingCheckboxesFromState();
          renderBindingsList();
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
    if (reqTab === "designer") {
      switchRcTab("designer");
    } else if (reqTab === "bindings" && reqTpl) {
      openBindingsForTemplate(reqTpl);
    }
  });
})();
