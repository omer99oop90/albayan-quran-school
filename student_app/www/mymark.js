/**
 * MYMARK - Student Exclusive Portal Engine (Mobile-First Native App UX)
 * مدرسة البيان لتعليم القرآن الكريم
 */

let studentDataState = null;
let currentExamFilter = "all";
let currentSearchQuery = "";
let activeModalResultId = null;

function setGradesSyncBanner(message = "", showRetry = false) {
  const banner = document.getElementById("gradesSyncBanner");
  if (!banner) return;
  if (!message) {
    banner.style.display = "none";
    banner.innerHTML = "";
    return;
  }
  const safeEsc = typeof escapeHtml === "function" ? escapeHtml : (s => String(s || ""));
  const retryHtml = showRetry
    ? `<button type="button" class="portal-sync-retry-btn" onclick="loadStudentPortalData(true)"><i data-lucide="refresh-cw" style="width:13px;height:13px;"></i><span>إعادة المحاولة</span></button>`
    : "";
  banner.innerHTML = `<span>${safeEsc(message)}</span>${retryHtml}`;
  banner.style.display = "flex";
  if (window.lucide) lucide.createIcons({ root: banner });
}

function updateOutboxPendingUI() {
  const pill = document.getElementById("outboxPendingPill");
  const textEl = document.getElementById("outboxPendingText");
  if (!pill) return;
  try {
    const outbox = JSON.parse(localStorage.getItem("albayan_student_results_outbox") || "[]");
    const count = Array.isArray(outbox) ? outbox.length : 0;
    if (count > 0) {
      if (textEl) textEl.textContent = `مزامنة ${count} نتيجة معلقة`;
      pill.style.display = "inline-flex";
    } else {
      pill.style.display = "none";
    }
  } catch (e) {
    pill.style.display = "none";
  }
}

// Fetch all student data on load (Instant SWR: Local Cache 0ms -> Silent Background Sync)
async function loadStudentPortalData(forceManual = false) {
  const loadingOverlay = document.getElementById("portalLoading");
  const refreshBtn = document.getElementById("refreshGradesBtn");
  if (refreshBtn && forceManual) refreshBtn.disabled = true;
  setGradesSyncBanner("");

  // 1. Immediately read and display locally cached results if present (0ms offline speed)
  let localCache = null;
  try {
    localCache = JSON.parse(localStorage.getItem('albayan_student_portal_cache') || 'null');
    if (localCache && typeof localCache === "object" && !forceManual) {
      studentDataState = localCache;
      renderPortalUI(localCache);
      // Immediately hide overlay so the user never waits or sees full-screen reload!
      if (loadingOverlay) loadingOverlay.style.display = "none";
    }
  } catch(e) {}

  // If no cache at all, only then show overlay while initial fetching
  if ((!studentDataState || forceManual) && loadingOverlay) {
    loadingOverlay.style.display = "flex";
  }

  let cachedUser = {};
  try {
    cachedUser = JSON.parse(localStorage.getItem('albayan_logged_user') || '{}');
  } catch(e) {}
  const studentName = (cachedUser.student_name || cachedUser.display_name || cachedUser.username || "طالب البيان").trim();
  const fbBase = typeof getStudentFbBase === "function"
    ? getStudentFbBase()
    : "https://bayan-56e77-default-rtdb.asia-southeast1.firebasedatabase.app";

  if (typeof flushResultOutbox === "function") {
    try { await flushResultOutbox(fbBase); } catch (e) {}
  }
  updateOutboxPendingUI();

  if (forceManual) {
    try {
      localStorage.removeItem("albayan_student_portal_students");
      localStorage.removeItem("albayan_student_portal_circles");
    } catch (e) {}
  }

  let fetchedData = null;
  let networkFailed = false;

  // 2. Try fetching from server endpoint (skip or fast-timeout on mobile/serverless)
  const isMobileApp = !!(window.Capacitor || window.location.protocol === 'file:');
  if (!isMobileApp) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 600);
      const res = await fetch("/api/student/my-marks", {
        headers: { "Cache-Control": "no-cache" },
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        if (data && data.success) {
          fetchedData = data;
        }
      } else if (res.status === 401) {
        window.location.href = "login.html";
        return;
      }
    } catch (err) {}
  }

  // 3. Fallback / Direct Firebase Realtime Database fetch with hydrated student profile
  if (!fetchedData) {
    try {
      const profilePromise = typeof hydrateStudentProfile === "function"
        ? hydrateStudentProfile(cachedUser, fbBase).catch(() => null)
        : Promise.resolve(null);

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3000);
      const [fbRes, profile] = await Promise.all([
        fetch(`${fbBase}/results.json`, { signal: controller.signal, cache: "no-store" }),
        profilePromise
      ]);
      clearTimeout(timeoutId);

      const resolvedStudent = {
        id: (profile && profile.id) || cachedUser.student_id || cachedUser.id || null,
        name: (profile && profile.name) || studentName,
        circle_name: (profile && profile.circle_name) || (localCache && localCache.student && localCache.student.circle_name) || "حلقة مدرسة البيان",
        teacher_name: (profile && profile.teacher_name) || (localCache && localCache.student && localCache.student.teacher_name) || "كادر التحفيظ"
      };

      if (fbRes && fbRes.ok) {
        const fbRaw = await fbRes.json();
        let standardizedResults = [];
        if (fbRaw && typeof fbRaw === "object") {
          const list = Array.isArray(fbRaw)
            ? fbRaw.filter(Boolean)
            : Object.entries(fbRaw).map(([k, v]) => ({ cloud_id: k, ...(v || {}) }));

          const matched = list.filter(r =>
            typeof doesRecordBelongToStudent === "function"
              ? doesRecordBelongToStudent(r, { ...cachedUser, student_id: resolvedStudent.id, student_name: resolvedStudent.name })
              : (!isRecordDeleted?.(r) && isNameMatch(r.student_name || r.student || "", resolvedStudent.name))
          );

          matched.sort((a, b) => {
            const da = new Date(a.created_at || a.timestamp || 0).getTime();
            const db = new Date(b.created_at || b.timestamp || 0).getTime();
            return db - da;
          });

          standardizedResults = matched.map((r, idx) => ({
            result_id: r.result_id || r.id || r.cloud_id || (Date.now() - idx),
            id: r.result_id || r.id || r.cloud_id || (Date.now() - idx),
            exam_id: r.exam_id || 1,
            exam_title: r.exam_title || r.title || "اختبار مدرسة البيان لتعليم القرآن الكريم",
            student_name: r.student_name || resolvedStudent.name,
            score: Number(r.score != null ? r.score : 0),
            total_questions: Number(r.total_questions || r.total || 1),
            percentage: Number(r.percentage != null ? r.percentage : Math.round(((r.score || 0) / Math.max(1, r.total_questions || 1)) * 100)),
            passed: (r.passed === 1 || r.passed === true || (Number(r.percentage) >= 50)) ? 1 : 0,
            created_at: r.created_at || r.timestamp || new Date().toISOString(),
            duration_minutes: r.duration_minutes || 20,
            answers: r.answers || r.details || []
          }));
        }

        // Preserve any locally submitted / queued results belonging strictly to this student
        const existingLocalResults = ((localCache && (localCache.results || localCache.exams)) || [])
          .filter(lr => typeof doesRecordBelongToStudent !== "function" || doesRecordBelongToStudent(lr, { ...cachedUser, student_id: resolvedStudent.id, student_name: resolvedStudent.name }));
        existingLocalResults.forEach(lr => {
          const isDup = standardizedResults.some(sr =>
            (sr.created_at && lr.created_at && sr.created_at === lr.created_at) ||
            (sr.result_id && lr.result_id && String(sr.result_id) === String(lr.result_id))
          );
          if (!isDup) standardizedResults.push(lr);
        });

        fetchedData = {
          success: true,
          student: resolvedStudent,
          results: standardizedResults,
          exams: standardizedResults
        };
      } else {
        networkFailed = true;
        if (profile) {
          fetchedData = {
            success: true,
            student: resolvedStudent,
            results: (localCache && (localCache.results || localCache.exams)) || [],
            exams: (localCache && (localCache.results || localCache.exams)) || []
          };
        }
      }
    } catch(e) {
      networkFailed = true;
      console.warn("Direct Firebase results fetch note:", e);
    }
  }

  // 4. If we got new data from server or Firebase, update state and cache
  if (fetchedData) {
    const resultsList = fetchedData.results || fetchedData.exams || [];
    let prevSeenCount = null;
    try {
      const rawSeen = localStorage.getItem("albayan_last_seen_results_count");
      if (rawSeen !== null) prevSeenCount = parseInt(rawSeen, 10);
    } catch (e) {}
    const unseenDelta = (prevSeenCount !== null && !isNaN(prevSeenCount) && resultsList.length > prevSeenCount)
      ? (resultsList.length - prevSeenCount)
      : 0;
    resultsList.forEach((r, idx) => {
      r._isNewUpdate = idx < unseenDelta;
    });
    const totalExams = resultsList.length;
    const passedExams = resultsList.filter(r => r.passed === 1 || r.percentage >= 50).length;
    const totalScore = resultsList.reduce((acc, r) => acc + (r.score || 0), 0);
    const totalQuestionsAll = resultsList.reduce((acc, r) => acc + (r.total_questions || 0), 0);
    const avgPercentage = totalExams > 0 ? Math.round(resultsList.reduce((acc, r) => acc + (r.percentage || 0), 0) / totalExams) : 0;

    fetchedData.stats = {
      total_exams: totalExams,
      passed_exams: passedExams,
      failed_exams: totalExams - passedExams,
      avg_percentage: avgPercentage,
      total_score: totalScore,
      total_questions_all: totalQuestionsAll
    };
    fetchedData.results = resultsList;
    fetchedData.exams = resultsList;

    studentDataState = fetchedData;
    try {
      localStorage.setItem('albayan_student_portal_cache', JSON.stringify(fetchedData));
      localStorage.setItem("albayan_last_seen_results_count", String(totalExams));
    } catch(e) {}
    renderPortalUI(fetchedData);
    setGradesSyncBanner(networkFailed ? "تعذّر تحديث الدرجات من السحابة — يتم عرض أحدث نسخة محفوظة." : "", networkFailed);
  } else {
    if (networkFailed) {
      setGradesSyncBanner("تعذّر تحديث الدرجات من السحابة — يتم عرض أحدث نسخة محفوظة.", true);
    }
    if (!studentDataState) {
      // 5. If no network and no cache was found, provide safe state
      const initialData = {
        success: true,
        student: {
          name: studentName,
          circle_name: "حلقة مدرسة البيان",
          teacher_name: "كادر التحفيظ"
        },
        stats: {
          total_exams: 0,
          passed_exams: 0,
          avg_percentage: 0,
          total_score: 0,
          total_questions_all: 0
        },
        results: [],
        exams: []
      };
      studentDataState = initialData;
      renderPortalUI(initialData);
    }
  }

  updateOutboxPendingUI();
  if (refreshBtn) refreshBtn.disabled = false;
  if (loadingOverlay) loadingOverlay.style.display = "none";
}

// Render complete portal UI
function renderPortalUI(data) {
  try {
    const student = data.student || {};
    const results = data.results || data.exams || [];
    const stats = data.stats || {};

    // 1. Header & Hero Info
    const studentName = student.name || "الطالب";
    const headerNameEl = document.getElementById("headerStudentName");
    if (headerNameEl) headerNameEl.textContent = studentName;
    
    const heroNameEl = document.getElementById("heroStudentName");
    if (heroNameEl) heroNameEl.textContent = studentName;
    
    // Student initials for avatar
    const parts = studentName.trim().split(" ");
    const initials = parts.length >= 2 ? (parts[0][0] + " " + parts[1][0]) : studentName.substring(0, 2);
    const avatarEl = document.getElementById("studentAvatarInitials");
    if (avatarEl) avatarEl.textContent = initials;

    // Badges in Hero
    const circleEl = document.getElementById("heroCircleName");
    if (circleEl) circleEl.textContent = student.circle_name && student.circle_name !== "غير محدد" ? `حلقة ${student.circle_name}` : "حلقة قرآنية";
    
    const teacherEl = document.getElementById("heroTeacherName");
    if (teacherEl) teacherEl.textContent = student.teacher_name && student.teacher_name !== "غير محدد" ? `الشيخ ${student.teacher_name}` : "كادر التحفيظ";

    // 2. Stats Cards (dynamic calculation fallback)
    const totalExams = stats.total_exams != null ? stats.total_exams : results.length;
    const passedCount = stats.passed_exams != null ? stats.passed_exams : results.filter(r => r.passed === 1 || r.percentage >= 50).length;
    const avg = stats.avg_percentage != null ? stats.avg_percentage : (totalExams > 0 ? Math.round(results.reduce((a, r) => a + (r.percentage || 0), 0) / totalExams) : 0);
    const totalScore = stats.total_score != null ? stats.total_score : results.reduce((a, r) => a + (r.score || 0), 0);
    const totalQuestions = stats.total_questions_all != null ? stats.total_questions_all : results.reduce((a, r) => a + (r.total_questions || 0), 0);
    const passRate = totalExams > 0 ? Math.round((passedCount / totalExams) * 100) : 0;

    const totalExamsEl = document.getElementById("statTotalExams");
    if (totalExamsEl) totalExamsEl.textContent = totalExams;
    
    const avgScoreEl = document.getElementById("statAvgScore");
    if (avgScoreEl) avgScoreEl.textContent = `${avg}%`;
    
    const passedRateEl = document.getElementById("statPassedRate");
    if (passedRateEl) passedRateEl.textContent = `${passRate}%`;
    
    const passedSubEl = document.getElementById("statPassedSub");
    if (passedSubEl) passedSubEl.textContent = `${passedCount} من ${totalExams} مجتازة`;

    const totalPointsEl = document.getElementById("statTotalPoints");
    if (totalPointsEl) totalPointsEl.textContent = `${totalScore} / ${totalQuestions}`;

    // Performance Tier in Hero
    const heroRankPill = document.getElementById("heroRankPill");
    if (heroRankPill) {
      if (avg >= 90 && totalExams > 0) {
        heroRankPill.innerHTML = `<i data-lucide="award" style="width:13px; height:13px;"></i><span>المستوى المتقدم</span>`;
      } else if (avg >= 80 && totalExams > 0) {
        heroRankPill.innerHTML = `<i data-lucide="award" style="width:13px; height:13px;"></i><span>مستوى جيد جداً</span>`;
      } else if (avg >= 65 && totalExams > 0) {
        heroRankPill.innerHTML = `<i data-lucide="award" style="width:13px; height:13px;"></i><span>مستوى جيد</span>`;
      } else {
        heroRankPill.innerHTML = `<i data-lucide="award" style="width:13px; height:13px;"></i><span>مسار التقدم</span>`;
      }
    }

    // 3. Render Exams List
    renderExamsList();

    // Update icons
    if (window.lucide) lucide.createIcons();
  } catch (err) {
    console.error("Error rendering portal UI:", err);
  }
}

// Render Mobile Exams Feed with Filters
function renderExamsList() {
  if (!studentDataState) return;
  const results = studentDataState.results || studentDataState.exams || [];
  const container = document.getElementById("examsListContainer");
  if (!container) return;

  // Filter & Search
  let filtered = results.filter(r => {
    // Search query filter
    if (currentSearchQuery) {
      const q = currentSearchQuery.toLowerCase();
      const titleMatch = (r.exam_title || r.title || "").toLowerCase().includes(q);
      const scoreMatch = `${r.score}/${r.total_questions}`.includes(q);
      if (!titleMatch && !scoreMatch) return false;
    }
    // Chip filter
    const pct = r.percentage != null ? r.percentage : 0;
    if (currentExamFilter === "excellent") return pct >= 90;
    if (currentExamFilter === "verygood") return pct >= 80 && pct < 90;
    if (currentExamFilter === "passed") return r.passed === 1 || pct >= 50;
    if (currentExamFilter === "review") return pct < 50;
    return true;
  });

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="portal-empty-state">
        <div class="empty-icon-wrap">
          <i data-lucide="file-question" style="width:32px; height:32px;"></i>
        </div>
        <h4>لا توجد نتائج اختبارات</h4>
        <p>${results.length === 0 ? "لم يتم رصد أي درجات اختبارات إلكترونية لك بعد." : "جرّب تغيير كلمات البحث أو خيارات التصفية."}</p>
      </div>
    `;
    if (window.lucide) lucide.createIcons();
    return;
  }

  container.innerHTML = filtered.map((r, idx) => {
    const pct = r.percentage != null ? r.percentage : 0;
    let gradeClass = "grade-excellent";
    let gradeText = "ممتاز";
    if (pct < 50) {
      gradeClass = "grade-fail";
      gradeText = "يحتاج مراجعة";
    } else if (pct < 65) {
      gradeClass = "grade-pass";
      gradeText = "مقبول";
    } else if (pct < 80) {
      gradeClass = "grade-good";
      gradeText = "جيد";
    } else if (pct < 90) {
      gradeClass = "grade-verygood";
      gradeText = "جيد جداً";
    }

    const safeEsc = typeof escapeHtml === "function" ? escapeHtml : (s => String(s || ""));
    const examTitle = safeEsc(r.exam_title || r.title || "اختبار مادة القرآن والتربية الإسلامية");
    const dateFormatted = safeEsc((r.created_at || r.timestamp || r.date) ? getFormattedDualDate(r.created_at || r.timestamp || r.date) : "تاريخ حديث");
    const iconName = pct >= 90 ? "award" : (pct >= 80 ? "sparkles" : (pct >= 65 ? "check-circle-2" : (pct >= 50 ? "bookmark-check" : "alert-circle")));
    const cardId = safeEsc(String(r.result_id || r.id || idx));

    return `
      <div class="exam-card-item ${gradeClass}" onclick="openExamDetailsModal('${cardId}')">
        <div class="exam-card-header">
          <div class="exam-header-content">
            <div class="exam-icon-wrap">
              <i data-lucide="${iconName}"></i>
            </div>
            <div class="exam-title-group">
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                <h3 class="exam-title-text">${examTitle}</h3>
                ${r._isNewUpdate ? '<span class="badge-new-update">جديد</span>' : ''}
              </div>
              <div class="exam-meta-row">
                <span class="exam-meta-pill">
                  <i data-lucide="calendar"></i>
                  <span>${dateFormatted}</span>
                </span>
                <span class="exam-meta-pill">
                  <i data-lucide="help-circle"></i>
                  <span>${Number(r.total_questions) || 0} أسئلة</span>
                </span>
                <span class="exam-meta-pill">
                  <i data-lucide="clock"></i>
                  <span>${Number(r.duration_minutes) || 20} د</span>
                </span>
              </div>
            </div>
          </div>
        </div>

        <div class="exam-card-score-section">
          <div class="exam-score-header">
            <div class="exam-score-lead">
              <span class="score-caption">الدرجة المحققة</span>
              <div class="score-display">
                <strong class="score-val">${Number(r.score) || 0}</strong>
                <span class="score-slash">/</span>
                <span class="score-total">${Number(r.total_questions) || 0}</span>
              </div>
            </div>
            <div class="percentage-badge ${gradeClass}">
              <span>${Number(pct) || 0}%</span>
              <span>${gradeText}</span>
            </div>
          </div>

          <div class="exam-mini-progress">
            <div class="exam-progress-bar ${gradeClass}" style="width: ${Math.max(4, Math.min(100, pct))}%;"></div>
          </div>
        </div>

        <div class="exam-card-bottom-row">
          <span class="exam-details-text-link">
            <span>تفاصيل الإجابات</span>
            <i data-lucide="chevron-left"></i>
          </span>
        </div>
      </div>
    `;
  }).join("");

  if (window.lucide) lucide.createIcons();
}

// Filter handling
function setExamFilter(filterKey, element) {
  currentExamFilter = filterKey;
  document.querySelectorAll(".filter-chip").forEach(btn => btn.classList.remove("active"));
  if (element) element.classList.add("active");
  renderExamsList();
}

function handleSearchExams(e) {
  currentSearchQuery = e.target.value.trim();
  renderExamsList();
}

// Open Detailed Answers Breakdown Bottom Sheet
function openExamDetailsModal(resultId) {
  if (!studentDataState) return;
  const list = studentDataState.results || studentDataState.exams || [];
  const exam = list.find(r => String(r.result_id) === String(resultId) || String(r.id) === String(resultId));
  if (!exam) return;
  activeModalResultId = resultId;

  const modal = document.getElementById("answersBreakdownModal");
  const titleEl = document.getElementById("modalExamTitle");
  const scoreBadgeEl = document.getElementById("modalExamScoreBadge");
  const listEl = document.getElementById("modalAnswersList");

  titleEl.textContent = exam.exam_title || exam.title || "تفاصيل الإجابات والأسئلة";
  scoreBadgeEl.textContent = `الدرجة: ${exam.score} من ${exam.total_questions} (${exam.percentage}%)`;

  const answers = exam.answers || exam.details || [];
  if (answers.length === 0) {
    listEl.innerHTML = `
      <div class="portal-empty-state">
        <p style="font-weight:700; color:var(--portal-text-main);">الدرجة المسجلة: ${exam.score} من ${exam.total_questions} (${exam.percentage}%)</p>
        <p style="font-size:12px; color:var(--portal-text-muted); margin-top:6px;">تم حفظ النتيجة واعتمادها في سجلك الدراسي بنجاح.</p>
      </div>
    `;
  } else {
    const safeEsc = typeof escapeHtml === "function" ? escapeHtml : (s => String(s || ""));
    listEl.innerHTML = answers.map((a, i) => {
      const isOk = a.is_correct === 1 || a.is_correct === true;
      return `
        <div class="question-breakdown-item ${isOk ? 'correct' : 'wrong'}">
          <div class="q-header-row">
            <span class="q-title-text">س ${Number(a.question_index) || (i + 1)}: ${safeEsc(a.question_text || `السؤال ${i + 1}`)}</span>
            <span class="q-result-badge ${isOk ? 'correct' : 'wrong'}">
              <i data-lucide="${isOk ? 'check-circle-2' : 'x-circle'}" style="width:13px; height:13px;"></i>
              <span>${isOk ? 'صحيحة' : 'خاطئة'}</span>
            </span>
          </div>

          <div class="q-answers-comparison">
            <div class="student-choice-box">
              <div style="font-size:10.5px; font-weight:700; color:var(--portal-text-muted); margin-bottom:2px;">إجابتك:</div>
              <div style="font-weight:800; color:${isOk ? 'var(--student-primary)' : '#ef4444'};">${safeEsc(a.selected_text || 'لم تتم الإجابة')}</div>
            </div>
            <div class="correct-choice-box">
              <div style="font-size:10.5px; font-weight:700; color:var(--portal-text-muted); margin-bottom:2px;">الإجابة الصحيحة:</div>
              <div style="font-weight:800;">${safeEsc(a.correct_text || '—')}</div>
            </div>
          </div>
        </div>
      `;
    }).join("");
  }

  modal.style.display = "flex";
  if (window.lucide) lucide.createIcons();
}

function closeAnswersModal() {
  const modal = document.getElementById("answersBreakdownModal");
  if (modal) modal.style.display = "none";
}

function buildExamCertificateSummary(exam) {
  const stName = (studentDataState && studentDataState.student && studentDataState.student.name) || "الطالب";
  const circleName = (studentDataState && studentDataState.student && studentDataState.student.circle_name) || "حلقة مدرسة البيان";
  const teacherName = (studentDataState && studentDataState.student && studentDataState.student.teacher_name) || "كادر التحفيظ";
  const title = exam.exam_title || exam.title || "اختبار إلكتروني";
  const pct = Number(exam.percentage) || 0;
  const appraisal = pct >= 90 ? "ممتاز" : (pct >= 80 ? "جيد جداً" : (pct >= 65 ? "جيد" : (pct >= 50 ? "مقبول" : "يحتاج مراجعة")));
  return [
    `🏆 بطاقة نتيجة اختبار — مدرسة البيان لتعليم القرآن الكريم`,
    `الطالب: ${stName}`,
    `الحلقة: ${circleName} | المحفظ: ${teacherName}`,
    `الاختبار: ${title}`,
    `الدرجة: ${Number(exam.score) || 0} / ${Number(exam.total_questions) || 0} (${pct}% — ${appraisal})`
  ].join("\n");
}

async function exportOrShareExamCertificate(resultId) {
  if (!studentDataState) return;
  const list = studentDataState.results || studentDataState.exams || [];
  const exam = list.find(r => String(r.result_id) === String(resultId) || String(r.id) === String(resultId));
  if (!exam) return;

  const summaryText = buildExamCertificateSummary(exam);
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({ title: exam.exam_title || "نتيجة اختبار", text: summaryText });
      return;
    } catch (e) {
      if (e && e.name === "AbortError") return;
    }
  }
  if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(summaryText);
      if (window.AlbayanDialog && window.AlbayanDialog.alert) {
        await window.AlbayanDialog.alert("تم نسخ بطاقة النتيجة إلى الحافظة بنجاح.", "مشاركة النتيجة", "success");
        return;
      }
    } catch (e) {}
  }
  if (!window.IS_CAPACITOR_APP) {
    printExamCertificate(resultId);
  } else if (window.AlbayanDialog && window.AlbayanDialog.alert) {
    await window.AlbayanDialog.alert(summaryText, "بطاقة النتيجة", "info");
  }
}

function exportOrShareCurrentCertificate() {
  if (activeModalResultId !== null) {
    exportOrShareExamCertificate(activeModalResultId);
  }
}

// Print Exam Certificate / Card (Android WebView safe fallback)
function printExamCertificate(resultId) {
  if (!studentDataState) return;
  if (window.IS_CAPACITOR_APP) {
    exportOrShareExamCertificate(resultId);
    return;
  }
  const list = studentDataState.results || studentDataState.exams || [];
  const exam = list.find(r => String(r.result_id) === String(resultId) || String(r.id) === String(resultId));
  if (!exam) return;

  const safeEsc = typeof escapeHtml === "function" ? escapeHtml : (s => String(s || ""));
  const stName = safeEsc((studentDataState.student && studentDataState.student.name) || "الطالب");
  const circleName = safeEsc((studentDataState.student && studentDataState.student.circle_name) || "مدرسة البيان لتعليم القرآن");
  const teacherName = safeEsc((studentDataState.student && studentDataState.student.teacher_name) || "إدارة المدرسة");
  const safeExamTitle = safeEsc(exam.exam_title || exam.title || "مادة القرآن الكريم");
  const dateStr = safeEsc((exam.created_at || exam.timestamp || exam.date) ? getFormattedDualDate(exam.created_at || exam.timestamp || exam.date) : new Date().toLocaleDateString('ar-SA'));

  const printWindow = window.open('', '_blank');
  if (!printWindow || !printWindow.document) {
    exportOrShareExamCertificate(resultId);
    return;
  }
  printWindow.document.write(`
    <!DOCTYPE html>
    <html lang="ar" dir="rtl">
    <head>
      <meta charset="utf-8">
      <title>شهادة نتيجة اختبار - ${stName}</title>
      <style>
        body {
          font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
          margin: 0;
          padding: 40px;
          color: #0f172a;
          direction: rtl;
        }
        .cert-card {
          border: 3px solid #1d4ed8;
          border-radius: 24px;
          padding: 40px;
          text-align: center;
          position: relative;
          background: #ffffff;
        }
        .cert-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          border-bottom: 2px solid #e2e8f0;
          padding-bottom: 20px;
          margin-bottom: 30px;
        }
        .cert-title {
          font-size: 28px;
          color: #1e40af;
          font-weight: 800;
          margin: 0 0 10px;
        }
        .cert-student {
          font-size: 24px;
          font-weight: 800;
          color: #0f172a;
          margin: 20px 0;
        }
        .score-box {
          display: inline-block;
          background: #eff6ff;
          border: 2px solid #2563eb;
          border-radius: 16px;
          padding: 16px 36px;
          margin: 20px 0;
        }
        .score-val {
          font-size: 36px;
          font-weight: 900;
          color: #1d4ed8;
        }
        .cert-footer {
          margin-top: 40px;
          display: flex;
          justify-content: space-between;
          border-top: 2px solid #e2e8f0;
          padding-top: 20px;
          font-size: 15px;
        }
      </style>
    </head>
    <body>
      <div class="cert-card">
        <div class="cert-header">
          <div>
            <h2 style="margin:0; font-size:18px;">مدرسة البيان لتعليم القرآن الكريم</h2>
            <small>${circleName}</small>
          </div>
          <div>
            <span>التاريخ: ${dateStr}</span>
          </div>
        </div>

        <div class="cert-title">بطاقة نتيجة اختبار إلكتروني</div>
        <p style="font-size:16px;">تشهد إدارة المدرسة بأن الطالب المتميز:</p>
        
        <div class="cert-student">${stName}</div>
        
        <p style="font-size:16px;">قد أتم اختبار: <strong>${safeExamTitle}</strong> وحصل على التقدير التالي:</p>

        <div class="score-box">
          <div class="score-val">${Number(exam.score) || 0} / ${Number(exam.total_questions) || 0}</div>
          <div style="font-size:18px; font-weight:700; color:#1e40af; margin-top:4px;">النسبة المئوية: ${Number(exam.percentage) || 0}% (${exam.percentage >= 90 ? 'ممتاز' : exam.percentage >= 80 ? 'جيد جداً' : 'ناجح'})</div>
        </div>

        <p style="font-size:14px; color:#64748b; font-style:italic;">﴿ وَفِي ذَٰلِكَ فَلْيَتَنَافَسِ الْمُتَنَافِسُونَ ﴾</p>

        <div class="cert-footer">
          <div>ختم وتوقيع المحفظ: <strong>${teacherName}</strong></div>
          <div>مع تمنياتنا بالتوفيق والنجاح الدائم</div>
        </div>
      </div>
      <script>
        window.onload = function() { window.print(); }
      </script>
    </body>
    </html>
  `);
  printWindow.document.close();
}

// Initialize on DOM ready
document.addEventListener("DOMContentLoaded", () => {
  loadStudentPortalData();
});
