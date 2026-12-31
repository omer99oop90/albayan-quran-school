/* ====================================================
   STUDENT EXAM SYNC & SUBMISSION ENGINE
   الاتصال السحابي، بنك الأسئلة المدمج، التصحيح الفوري، وعرض النتيجة
==================================================== */

window.diagnosticsState = {
  firebaseStatus: "checking",
  source: "instant_local",
  count: 0,
  examId: "exams_3",
  student: ""
};

window.isSubmitted = false;
window._submitExamInFlight = false;
window.lastSubmissionData = null;
window.currentExamMode = "live";

function updateExamModeBannerUI(draftRestored = false) {
  const banner = document.getElementById("examModeBanner");
  if (!banner) return;
  const isPractice = window.currentExamMode === "practice";
  const esc = typeof escapeHtml === "function" ? escapeHtml : (v => String(v == null ? "" : v));
  const draftBadge = draftRestored
    ? `<span class="mode-pill-chip">✓ تم استعادة إجاباتك المحفوظة</span>`
    : "";

  if (isPractice) {
    banner.className = "exam-mode-banner is-practice";
    const practiceMsg = window.noExamForStudentCircle
      ? "لا يوجد اختبار رسمي مخصص لحلقتك حالياً — يمكنك التدريب في الوضع التجريبي فقط دون رصد في السجل."
      : "لا يوجد اختبار رسمي نشط حالياً — درجتك للتقييم الذاتي فقط ولا تُرصد في السجل.";
    banner.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <i data-lucide="sparkles" style="width:16px;height:16px;flex-shrink:0;"></i>
        <span><strong>وضع التدريب التجريبي:</strong> ${esc(practiceMsg)}</span>
      </div>
      ${draftBadge}
    `;
  } else {
    banner.className = "exam-mode-banner is-live";
    const metaTitle = (window.currentActiveExamMeta && window.currentActiveExamMeta.title) || "اختبار إلكتروني معتمد";
    banner.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <i data-lucide="shield-check" style="width:16px;height:16px;flex-shrink:0;"></i>
        <span><strong>اختبار رسمي نشط:</strong> ${esc(metaTitle)}</span>
      </div>
      ${draftBadge}
    `;
  }
  banner.style.display = "flex";
  if (window.lucide) window.lucide.createIcons({ root: banner });
}
window.updateExamModeBannerUI = updateExamModeBannerUI;

function updateDiagnosticsUI() {
  const pill = document.getElementById("cloudStatusPill");
  const icon = document.getElementById("cloudStatusIcon");
  const text = document.getElementById("cloudStatusText");
  const diagFb = document.getElementById("diagFirebaseStatus");
  const diagSrc = document.getElementById("diagQuestionsSource");
  const diagCnt = document.getElementById("diagQuestionsCount");
  const diagStd = document.getElementById("diagStudentName");
  const diagExam = document.getElementById("diagExamId");

  if (window.diagnosticsState.firebaseStatus === "online") {
    if (text) text.textContent = "فايربيس متصل";
    if (icon) {
      icon.setAttribute("data-lucide", "cloud");
      icon.style.color = "#16a34a";
    }
    if (diagFb) {
      diagFb.textContent = "🟢 متصل بنجاح";
      diagFb.style.color = "#16a34a";
    }
  } else if (window.diagnosticsState.firebaseStatus === "offline") {
    if (text) text.textContent = "وضع محلي";
    if (icon) {
      icon.setAttribute("data-lucide", "cloud-off");
      icon.style.color = "#d97706";
    }
    if (diagFb) {
      diagFb.textContent = "🟡 وضع محلي بدون إنترنت";
      diagFb.style.color = "#d97706";
    }
  }

  if (diagSrc) {
    diagSrc.textContent = window.diagnosticsState.source === "firebase" ? "سحابي (Firebase RTDB)" : "بنك الأسئلة المدمج (محلي)";
    diagSrc.style.color = window.diagnosticsState.source === "firebase" ? "#16a34a" : "#2563eb";
  }
  if (diagCnt) diagCnt.textContent = `${(window.questions || []).length} أسئلة`;
  if (diagStd) diagStd.textContent = window.activeExamStudentName || "لم يُدخل بعد";
  if (diagExam) diagExam.textContent = window.diagnosticsState.examId || "exams_3";

  if (window.lucide) {
    if (pill) window.lucide.createIcons({ root: pill });
    const modal = document.getElementById("diagnosticsModal");
    if (modal) window.lucide.createIcons({ root: modal });
  }
}

function toggleDiagnosticsModal() {
  const modal = document.getElementById("diagnosticsModal");
  if (!modal) return;
  if (modal.style.display === "flex") {
    modal.style.display = "none";
  } else {
    updateDiagnosticsUI();
    modal.style.display = "flex";
    if (window.lucide) window.lucide.createIcons({ root: modal });
  }
}

async function reloadExamQuestions(force = false) {
  const data = await fetchExamQuestionsWithFallback();
  if (Array.isArray(data) && data.length > 0) {
    if (typeof window.buildQuestions === "function") {
      window.buildQuestions(data);
    }
    updateDiagnosticsUI();
    const modal = document.getElementById("diagnosticsModal");
    if (modal) modal.style.display = "none";
  }
}

async function submitExam(isAutoSubmit = false, forceSubmit = false) {
  if (window.isSubmitted || window._submitExamInFlight) return;

  const studentElem = document.getElementById("studentInput") || document.getElementById("student");
  const student = studentElem ? studentElem.value.trim() : "";
  const btn = document.getElementById("submitBtn");

  if (!student) {
    if (window.AlbayanDialog && window.AlbayanDialog.alert) {
      AlbayanDialog.alert("الرجاء كتابة اسم الطالب أولًا قبل الإرسال.", "تنبيه", "warning");
    } else {
      alert("الرجاء كتابة اسم الطالب أولًا قبل الإرسال.");
    }
    return;
  }

  // Pre-submission check for unanswered questions on manual submission
  if (!isAutoSubmit && !forceSubmit && typeof window.getUnansweredQuestions === "function") {
    const unanswered = window.getUnansweredQuestions();
    if (unanswered.length > 0) {
      if (typeof window.showPreSubmitModal === "function") {
        window.showPreSubmitModal(unanswered);
      }
      return;
    }
  }

  window._submitExamInFlight = true;
  if (btn) btn.disabled = true;

  try {
    const session = typeof getStudentSession === "function" ? getStudentSession() : null;
    const studentId = session && session.student_id ? String(session.student_id).trim() : "";
    const fbBase = typeof getStudentFbBase === "function"
      ? getStudentFbBase()
      : "https://bayan-56e77-default-rtdb.asia-southeast1.firebasedatabase.app";

    const isPracticeMode = window.currentExamMode === "practice";

    // Block retakes on both Capacitor & Web before grading/posting (Live Exam mode only)
    if (!isPracticeMode) {
      if (window.examAlreadyTaken) {
        showDuplicateSessionModal(student, "عذراً، هذا الطالب أدّى هذا الاختبار مسبقاً.");
        return;
      }
      if (typeof window.checkExamAlreadySubmitted === "function") {
        const dupCheck = await window.checkExamAlreadySubmitted(student, session);
        if (dupCheck && dupCheck.already_taken) {
          window.examAlreadyTaken = true;
          showDuplicateSessionModal(student, dupCheck.message || "عذراً، هذا الاسم مسجل مسبقاً في هذا الاختبار.");
          return;
        }
      }
    }

    const questionsList = window.questions || [];
    const answers = questionsList.map((q, i) => {
      if (q.type === "matching") {
        const engine = window.matchingEngines ? window.matchingEngines[i] : null;
        return engine ? engine.getAnswers() : [];
      }

      const checked = document.querySelector(`input[name="q${i}"]:checked`);
      return checked ? parseInt(checked.value, 10) : -1;
    });

    let data = null;

    // 1. Try server submission if server is reachable (skip in Capacitor serverless or practice mode)
    if (!window.IS_CAPACITOR_APP && !isPracticeMode) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 2500);
        const res = await fetch("/submit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ student, student_id: studentId, answers }),
          signal: controller.signal
        });
        clearTimeout(timeoutId);

        const contentType = res.headers.get("content-type") || "";
        if (res.ok && contentType.includes("application/json")) {
          const serverData = await res.json();
          if (serverData && serverData.success) {
            data = serverData;
          } else if (serverData && serverData.message && (serverData.message.includes("مسجل مسبقاً") || serverData.message.includes("الجلسة"))) {
            showDuplicateSessionModal(student, serverData.message);
            return;
          }
        }
      } catch (e) {
        // Standalone or offline fallback
      }
    }

    // 2. Standalone & Offline Local Evaluation Engine
    let earnedScore = 0;
    let totalPossiblePoints = 0;

    if (!data) {
      const details = [];

      questionsList.forEach((q, i) => {
        const userAns = answers[i];
        if (q.type === "matching") {
          const totalPairs = (Array.isArray(q.correctPairs) && q.correctPairs.length)
            || (Array.isArray(q.leftItems) && q.leftItems.length)
            || 4;
          let matchScore = 0;
          const seenLeft = new Set();
          if (Array.isArray(userAns) && Array.isArray(q.correctPairs)) {
            userAns.forEach(pair => {
              if (!pair || pair.leftId == null) return;
              const lid = String(pair.leftId);
              if (seenLeft.has(lid)) return;
              seenLeft.add(lid);
              const isMatch = q.correctPairs.some(
                cp => String(cp.leftId) === lid && String(cp.rightId) === String(pair.rightId)
              );
              if (isMatch) matchScore++;
            });
          }
          matchScore = Math.min(matchScore, totalPairs);
          earnedScore += matchScore;
          totalPossiblePoints += totalPairs;
          const isAllPairsCorrect = totalPairs > 0 && matchScore === totalPairs;
          details.push({
            type: "matching",
            score: matchScore,
            correct_count: matchScore,
            total: totalPairs,
            total_pairs: totalPairs,
            is_correct: isAllPairsCorrect,
            selected: userAns,
            correct: q.correctPairs || q.answer,
            correctPairs: q.correctPairs || []
          });
        } else if (q.type === "true_false") {
          const correctVal = (q.answer === true || q.answer === 1 || q.answer === "1") ? 1 : 0;
          const isCorrect = userAns === correctVal;
          if (isCorrect) earnedScore += 1;
          totalPossiblePoints += 1;
          details.push({
            type: "true_false",
            selected: userAns,
            correct: correctVal,
            is_correct: isCorrect
          });
        } else {
          const correctVal = typeof q.answer === "number" ? q.answer : 0;
          const isCorrect = userAns === correctVal;
          if (isCorrect) earnedScore += 1;
          totalPossiblePoints += 1;
          details.push({
            type: "choice",
            selected: userAns,
            correct: correctVal,
            is_correct: isCorrect
          });
        }
      });

      const safeTotalPoints = Math.max(1, totalPossiblePoints);
      const boundedScore = Math.min(earnedScore, safeTotalPoints);
      const percentage = Math.min(100, Math.max(0, Math.round((boundedScore / safeTotalPoints) * 100)));

      data = {
        success: true,
        score: boundedScore,
        total: safeTotalPoints,
        question_count: questionsList.length,
        percentage: percentage,
        details: details,
        student: student
      };

      // Build formatted answers breakdown for student portal
      const formattedAnswers = questionsList.map((q, i) => {
        const userAns = answers[i];
        let selectedText = "لم تتم الإجابة";
        let correctText = "—";
        let isCorrect = false;

        if (q.type === "matching") {
          const d = details[i] || {};
          const totalPairs = d.total_pairs || (q.leftItems || []).length || 4;
          const matchScore = d.correct_count || 0;
          isCorrect = matchScore === totalPairs && totalPairs > 0;
          selectedText = `${matchScore} من ${totalPairs} أزواج صحيحة`;
          correctText = "توصيل صحيح لكافة الأزواج";
        } else if (q.type === "true_false") {
          const correctVal = (q.answer === true || q.answer === 1 || q.answer === "1") ? 1 : 0;
          isCorrect = userAns === correctVal;
          selectedText = userAns === 1 ? "صح" : (userAns === 0 ? "خطأ" : "لم يُجب");
          correctText = correctVal === 1 ? "صح" : "خطأ";
        } else {
          const correctVal = typeof q.answer === "number" ? q.answer : 0;
          isCorrect = userAns === correctVal;
          if (q.options && typeof userAns === "number" && q.options[userAns]) {
            selectedText = q.options[userAns];
          }
          if (q.options && typeof correctVal === "number" && q.options[correctVal]) {
            correctText = q.options[correctVal];
          }
        }

        return {
          question_index: i + 1,
          question_text: q.question || `السؤال ${i + 1}`,
          question_type: q.type || "choice",
          selected_text: selectedText,
          correct_text: correctText,
          is_correct: isCorrect ? 1 : 0
        };
      });

      const nowIso = new Date().toISOString();
      const examIdentity = typeof window.getActiveExamIdentity === "function"
        ? window.getActiveExamIdentity()
        : {
          examId: (window.currentActiveExamMeta && window.currentActiveExamMeta.id) || 1,
          examTitle: (window.currentActiveExamMeta && window.currentActiveExamMeta.title)
            || (document.getElementById("examTitleDisplay") ? document.getElementById("examTitleDisplay").textContent.trim() : "")
            || "اختبار مدرسة البيان لتعليم القرآن الكريم"
        };
      const currentExamTitle = examIdentity.examTitle || "اختبار مدرسة البيان لتعليم القرآن الكريم";
      const currentExamId = examIdentity.examId || 1;
      const resultScore = data.score != null ? data.score : boundedScore;
      const resultTotal = data.total || safeTotalPoints || 1;
      const resultPercentage = data.percentage != null ? data.percentage : percentage;
      const resultPassed = resultPercentage >= 50 ? 1 : 0;
      const resultId = Date.now();
      const clientSubmissionId = `sub_${currentExamId}_${studentId || student.replace(/\s+/g, "_")}_${resultId}`;

      if (!isPracticeMode) {
        const resultEntry = {
          result_id: resultId,
          id: resultId,
          client_submission_id: clientSubmissionId,
          exam_id: currentExamId,
          exam_title: currentExamTitle,
          student_id: studentId,
          student_name: student,
          score: resultScore,
          total_questions: resultTotal,
          max_points: resultTotal,
          percentage: resultPercentage,
          passed: resultPassed,
          created_at: nowIso,
          date: new Date().toLocaleDateString("ar-SA"),
          duration_minutes: window.totalDurationSeconds ? Math.round(window.totalDurationSeconds / 60) : 20,
          answers: formattedAnswers
        };

        // Store in local storage for student portal "درجاتي" (both results & exams keys)
        try {
          let portalCache = null;
          try {
            portalCache = JSON.parse(localStorage.getItem('albayan_student_portal_cache') || 'null');
          } catch(e) {}

          if (!portalCache || typeof portalCache !== "object") {
            portalCache = {
              success: true,
              student: {
                id: studentId,
                name: student,
                circle_name: (session && session.circle_name) || "—",
                teacher_name: (session && session.teacher_name) || "—"
              },
              stats: {},
              results: [],
              exams: []
            };
          }

          if (!Array.isArray(portalCache.results)) portalCache.results = [];
          if (!Array.isArray(portalCache.exams)) portalCache.exams = [];

          portalCache.results.unshift(resultEntry);
          portalCache.exams.unshift(resultEntry);

          const totalExams = portalCache.results.length;
          const passedExams = portalCache.results.filter(r => r.passed === 1 || r.percentage >= 50).length;
          const totalScore = portalCache.results.reduce((acc, r) => acc + (r.score || 0), 0);
          const totalQuestionsAll = portalCache.results.reduce((acc, r) => acc + (r.total_questions || 0), 0);
          const avgPercentage = totalExams > 0 ? Math.round(portalCache.results.reduce((acc, r) => acc + (r.percentage || 0), 0) / totalExams) : 0;

          portalCache.stats = {
            total_exams: totalExams,
            passed_exams: passedExams,
            failed_exams: totalExams - passedExams,
            avg_percentage: avgPercentage,
            total_score: totalScore,
            total_questions_all: totalQuestionsAll
          };

          localStorage.setItem('albayan_student_portal_cache', JSON.stringify(portalCache));
        } catch(e) {
          console.warn("Error caching result in student portal cache:", e);
        }

        if (typeof window.markExamSubmittedLocally === "function") {
          window.markExamSubmittedLocally(studentId, student, currentExamId, currentExamTitle);
        }

        // Push result to Firebase Realtime Database with outbox fallback if offline/rejected
        const fbPayload = {
          exam_id: currentExamId,
          exam_title: currentExamTitle,
          student_id: studentId,
          student_name: student,
          score: resultScore,
          total_questions: resultTotal,
          max_points: resultTotal,
          percentage: resultPercentage,
          passed: resultPassed,
          client_submission_id: clientSubmissionId,
          created_at: nowIso.replace('T', ' ').substring(0, 19),
          timestamp: nowIso,
          answers: formattedAnswers
        };

        try {
          const fbCtrl = new AbortController();
          const fbTid = setTimeout(() => fbCtrl.abort(), 3000);
          const fbRes = await fetch(`${fbBase}/results.json`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(fbPayload),
            signal: fbCtrl.signal
          });
          clearTimeout(fbTid);
          if (!fbRes || !fbRes.ok) {
            if (typeof queueResultOutbox === "function") queueResultOutbox(fbPayload);
          }
        } catch(e) {
          if (typeof queueResultOutbox === "function") queueResultOutbox(fbPayload);
        }
      }
    } else if (!isPracticeMode && typeof window.markExamSubmittedLocally === "function") {
      const examIdentity = typeof window.getActiveExamIdentity === "function"
        ? window.getActiveExamIdentity()
        : { examId: 1, examTitle: "" };
      window.markExamSubmittedLocally(studentId, student, examIdentity.examId, examIdentity.examTitle);
    }

    if (data) data.is_practice = isPracticeMode;
    window.isSubmitted = true;
    if (typeof window.clearExamDraft === "function") {
      window.clearExamDraft();
    }
    if (typeof window.stopTimer === "function") {
      window.stopTimer();
    }

  const dimOverlay = document.getElementById("warningDimOverlay");
  const floatingWidget = document.getElementById("floatingTimerWidget");
  if (dimOverlay) dimOverlay.style.display = "none";
  if (floatingWidget) floatingWidget.style.display = "none";

  if (studentElem) studentElem.disabled = true;
  document.querySelectorAll("input[type='radio'], input[type='checkbox'], select").forEach(inp => inp.disabled = true);

  // Apply results & color coding
  data.details.forEach((resDetail, i) => {
    const selectedOpt = resDetail.selected;
    const correctOpt = resDetail.correct;
    const q = questionsList[i];

    if (q && q.type === "matching") {
      const engine = window.matchingEngines ? window.matchingEngines[i] : null;
      if (engine && typeof engine.applyGrading === "function") {
        engine.applyGrading(resDetail);
      }
    } else {
      const markWrong = (sel) => {
        const wrongLabel = document.getElementById(`opt-${i}-${sel}`);
        if (wrongLabel) wrongLabel.classList.add("wrong");
      };

      const markCorrect = (idx) => {
        const correctLabel = document.getElementById(`opt-${i}-${idx}`);
        if (correctLabel) correctLabel.classList.add("correct");
      };

      if (Array.isArray(selectedOpt)) {
        selectedOpt.forEach((sel) => {
          if (!Array.isArray(correctOpt) || !correctOpt.includes(sel)) {
            markWrong(sel);
          }
        });
      } else if (selectedOpt !== -1 && selectedOpt !== correctOpt) {
        markWrong(selectedOpt);
      }

      if (Array.isArray(correctOpt)) {
        correctOpt.forEach(markCorrect);
      } else {
        markCorrect(correctOpt);
      }
    }
  });

  // Hide Submit Area
  const submitArea = document.getElementById("submitArea");
  if (submitArea) submitArea.style.display = "none";

  // 2-Second Modern Submission Toast Modal
  const toastModal = document.getElementById("submitToastModal");
  const toastTitle = document.getElementById("submitToastTitle");
  const toastDesc = document.getElementById("submitToastDesc");
  const toastIconWrap = document.getElementById("submitToastIconWrap");
  const toastBarFill = document.getElementById("submitToastBarFill");

  if (toastModal) {
    if (isAutoSubmit) {
      if (toastTitle) toastTitle.textContent = "⏰ انتهى وقت الاختبار!";
      if (toastDesc) toastDesc.textContent = "تم إرسال إجاباتك بنجاح وجارٍ إعداد بطاقة النتيجة...";
      if (toastIconWrap) toastIconWrap.classList.add("timeout");
    } else {
      if (toastTitle) toastTitle.textContent = "تم تسليم الإجابات بنجاح!";
      if (toastDesc) toastDesc.textContent = "جارٍ معالجة التقييم وإعداد بطاقة النتيجة...";
      if (toastIconWrap) toastIconWrap.classList.remove("timeout");
    }

    if (toastBarFill) {
      toastBarFill.style.width = "0%";
    }

    toastModal.classList.add("active");
    if (window.lucide) window.lucide.createIcons({ root: toastModal });

    setTimeout(() => {
      if (toastBarFill) toastBarFill.style.width = "100%";
    }, 50);

    setTimeout(() => {
      toastModal.classList.remove("active");
      showResultScreen(data);
    }, 2000);
  } else {
    showResultScreen(data);
  }
  } finally {
    window._submitExamInFlight = false;
    if (!window.isSubmitted && btn && !window.examAlreadyTaken) {
      btn.disabled = false;
    }
  }
}

function getWrongQuestionsCount(data) {
  if (data && Array.isArray(data.details)) {
    return data.details.filter(d => {
      if (!d) return false;
      if (d.type === "matching") {
        const tp = d.total_pairs || d.total || 0;
        const cc = d.correct_count != null ? d.correct_count : (d.score || 0);
        return !(d.is_correct || (tp > 0 && cc === tp));
      }
      return !d.is_correct;
    }).length;
  }
  const total = (data && data.total) || 1;
  const score = (data && data.score) || 0;
  return Math.max(0, total - score);
}

function showResultScreen(data) {
  const resultScreen = document.getElementById("resultScreen");
  if (!resultScreen) return;

  window.lastSubmissionData = data;

  const safeTotal = Math.max(1, Number(data.total || 1));
  const safeScore = Math.min(safeTotal, Math.max(0, Number(data.score || 0)));
  const rawPct = data.percentage !== undefined ? Number(data.percentage) : ((safeScore / safeTotal) * 100);
  const percentage = Math.min(100, Math.max(0, Math.round(rawPct)));
  const isPassed = percentage >= 50;
  const wrongCount = getWrongQuestionsCount(data);

  const studentInput = document.getElementById("studentInput");
  const studentName = (studentInput && studentInput.value.trim()) ? studentInput.value.trim() : "طالبنا العزيز";

  let appraisalText = "ممتاز";
  if (percentage >= 90) appraisalText = "ممتاز مرتفع 🌟";
  else if (percentage >= 80) appraisalText = "جيد جداً 🟢";
  else if (percentage >= 65) appraisalText = "جيد 🔵";
  else if (percentage >= 50) appraisalText = "مقبول 🟡";
  else appraisalText = "يحتاج إلى تحسين 🔴";

  const greetingElem = document.getElementById("resultGreeting");
  const iconWrapper = document.getElementById("resultIconWrapper");
  const iconBox = document.getElementById("resultIconBox");
  const scoreElem = document.getElementById("resultScore");
  const statusPill = document.getElementById("resultStatusPill");
  const gradeLabel = document.getElementById("resultGradeLabel");

  const statCorrect = document.getElementById("statCorrect");
  const statPercent = document.getElementById("statPercent");
  const statWrong = document.getElementById("statWrong");
  const statGrade = document.getElementById("statGrade");

  const wrongBtnText = document.getElementById("wrongReviewBtnText");
  const wrongCountPill = document.getElementById("wrongCountPill");

  const subtitleEl = document.getElementById("resultSubtitle");
  if (subtitleEl) {
    subtitleEl.textContent = (data && data.is_practice)
      ? "نتيجة التدريب التجريبي (تقييم ذاتي — غير مرصودة في السجل)"
      : "تقرير التقييم الإلكتروني المعتمد";
  }

  if (greetingElem) {
    greetingElem.textContent = isPassed ? `مبارك يا ${studentName}!` : `معوض خيراً يا ${studentName}`;
  }

  if (resultScreen) {
    resultScreen.style.display = "block";
    resultScreen.className = `result-screen visible ${isPassed ? 'pass-theme' : 'fail-theme'}`;
  }

  if (iconWrapper) {
    iconWrapper.className = `result-icon-wrapper ${isPassed ? '' : 'fail-theme'}`;
  }

  if (iconBox) {
    iconBox.innerHTML = isPassed
      ? '<i data-lucide="trophy" class="result-lucide-icon"></i>'
      : '<i data-lucide="refresh-cw" class="result-lucide-icon"></i>';
  }

  if (scoreElem) {
    scoreElem.textContent = `${percentage}%`;
    scoreElem.className = `result-score-val ${isPassed ? '' : 'fail-val'}`;
  }

  if (statusPill && gradeLabel) {
    statusPill.className = `result-status-pill ${isPassed ? '' : 'fail'}`;
    gradeLabel.textContent = isPassed ? "تم اجتياز الاختبار بنجاح" : "لم يتم الاجتياز — نوصي بالمراجعة";
  }

  if (statCorrect) statCorrect.textContent = `${data.score} / ${data.total}`;
  if (statPercent) statPercent.textContent = `${percentage}%`;
  if (statWrong) statWrong.textContent = `${wrongCount}`;
  if (statGrade) statGrade.textContent = appraisalText;

  if (wrongBtnText && wrongCountPill) {
    if (wrongCount > 0) {
      wrongBtnText.textContent = "مراجعة الأسئلة الخاطئة والتصحيح";
      wrongCountPill.textContent = `${wrongCount} أسئلة خاطئة`;
      wrongCountPill.className = "wrong-count-pill";
    } else {
      wrongBtnText.textContent = "استعراض الإجابات النموذجية (الدرجة كاملة 🎉)";
      wrongCountPill.textContent = "العلامة الكاملة ✨";
      wrongCountPill.className = "wrong-count-pill perfect-score";
    }
  }

  resultScreen.classList.add("visible");
  if (window.lucide) {
    window.lucide.createIcons({ root: resultScreen });
  }

  resultScreen.scrollIntoView({ behavior: "smooth", block: "start" });
}

function openWrongAnswersModal() {
  const modal = document.getElementById("wrongAnswersModal");
  const body = document.getElementById("reviewModalBody");
  if (!modal || !body) return;

  const data = window.lastSubmissionData;
  if (!data || !data.details) return;

  const esc = typeof escapeHtml === "function" ? escapeHtml : (v) => String(v == null ? "" : v);
  const questionsList = window.questions || [];
  const total = Math.max(1, data.total || questionsList.length);
  const score = Math.min(total, Math.max(0, data.score || 0));
  const wrongCount = typeof getWrongQuestionsCount === "function" ? getWrongQuestionsCount(data) : Math.max(0, total - score);
  const rawPct = data.percentage !== undefined ? Number(data.percentage) : ((score / total) * 100);
  const percentage = Math.min(100, Math.max(0, Math.round(rawPct)));

  const modalWrongCount = document.getElementById("modalWrongCount");
  const modalCorrectCount = document.getElementById("modalCorrectCount");
  const modalPercent = document.getElementById("modalPercent");
  const iconBadge = document.getElementById("reviewModalIconBadge");

  if (modalWrongCount) modalWrongCount.textContent = `${wrongCount}`;
  if (modalCorrectCount) modalCorrectCount.textContent = `${score}`;
  if (modalPercent) modalPercent.textContent = `${percentage}%`;

  if (iconBadge) {
    if (wrongCount === 0) {
      iconBadge.className = "review-modal-icon-badge perfect";
      iconBadge.innerHTML = '<i data-lucide="trophy" style="width:24px;height:24px;"></i>';
    } else {
      iconBadge.className = "review-modal-icon-badge";
      iconBadge.innerHTML = '<i data-lucide="file-x-2" style="width:24px;height:24px;"></i>';
    }
  }

  if (wrongCount === 0) {
    body.innerHTML = `
      <div class="review-perfect-state">
        <div class="review-perfect-icon">🏆</div>
        <h4 class="review-perfect-title">ما شاء الله تبارك الله — تفوق استثنائي!</h4>
        <p class="review-perfect-desc">
          تهانينا! لقد أجبت على جميع أسئلة الاختبار بنجاح تام وحصلت على الدرجة الكاملة (${score}/${total}) دون أي أخطاء. نسأل الله لك دوام التوفيق والبركة في حفظ وفهم كتاب الله.
        </p>
      </div>
    `;
  } else {
    let html = "";
    data.details.forEach((resDetail, i) => {
      const q = questionsList[i] || {};
      const qType = q.type || "choice";
      const qText = q.question || q.text || `السؤال رقم ${i + 1}`;

      let isQuestionCorrect = false;
      let studentAnswerDisplay = "";
      let correctAnswerDisplay = "";
      let typeLabel = "اختيار من متعدد";

      if (qType === "choice") {
        typeLabel = "اختيار من متعدد";
        const selIdx = resDetail.selected;
        const corrIdx = resDetail.correct;
        isQuestionCorrect = (selIdx === corrIdx && selIdx !== -1 && selIdx !== undefined);
        const options = q.options || [];
        studentAnswerDisplay = (selIdx !== -1 && selIdx !== undefined && options[selIdx])
          ? esc(options[selIdx])
          : '<span style="color:#94a3b8; font-weight:600;">(لم يتم اختيار إجابة)</span>';
        correctAnswerDisplay = (corrIdx !== undefined && options[corrIdx])
          ? esc(options[corrIdx])
          : esc(resDetail.correct_text || "—");

      } else if (qType === "true_false") {
        typeLabel = "صح أو خطأ";
        const selVal = resDetail.selected;
        const corrVal = resDetail.correct;
        const expectedVal = corrVal ? 1 : 0;
        isQuestionCorrect = (selVal === expectedVal);
        studentAnswerDisplay = (selVal === 1) ? "صح (✓)" : (selVal === 0 ? "خطأ (✗)" : '<span style="color:#94a3b8; font-weight:600;">(لم يتم التحديد)</span>');
        correctAnswerDisplay = corrVal ? "صح (✓)" : "خطأ (✗)";

      } else if (qType === "matching") {
        typeLabel = "توصيل الكلمات بين العمودين";
        const tp = resDetail.total_pairs || resDetail.total || 0;
        const cc = resDetail.correct_count != null ? resDetail.correct_count : (resDetail.score || 0);
        isQuestionCorrect = Boolean(resDetail.is_correct) || (tp > 0 && cc === tp);
      }

      if (!isQuestionCorrect) {
        if (qType === "matching") {
          const leftItems = q.leftItems || (q.left ? q.left.map((t, idx) => ({ id: `L_${idx}`, text: t })) : []);
          const rightItems = q.rightItems || (q.right ? q.right.map((t, idx) => ({ id: `R_${idx}`, text: t })) : []);
          const rightMap = {};
          rightItems.forEach(r => { rightMap[String(r.id)] = r.text; });

          const correctPairs = resDetail.correctPairs || resDetail.correct || [];
          const correctMap = {};
          correctPairs.forEach(p => { correctMap[String(p.leftId)] = String(p.rightId); });

          const studentPairs = resDetail.selected || [];
          const studentMap = {};
          studentPairs.forEach(p => { studentMap[String(p.leftId)] = String(p.rightId); });

          let pairsHtml = "";
          leftItems.forEach(l => {
            const lid = String(l.id);
            const sRid = studentMap[lid];
            const cRid = correctMap[lid];
            const sText = sRid ? (rightMap[sRid] || sRid) : "(لم يتم التوصيل)";
            const cText = cRid ? (rightMap[cRid] || cRid) : "—";
            const isPairMatch = (sRid && sRid === cRid);

            pairsHtml += `
              <div class="matching-pair-row ${isPairMatch ? 'is-correct' : 'is-wrong'}">
                <div style="display:flex; align-items:center; gap:6px;">
                  <span>${isPairMatch ? '✔️' : '❌'}</span>
                  <strong>${esc(l.text)}</strong>
                </div>
                <div style="text-align:left; font-size:12.5px;">
                  ${!isPairMatch ? `<span style="color:#dc2626; text-decoration:line-through; margin-left:8px;">${esc(sText)}</span>` : ''}
                  <span style="color:#16a34a; font-weight:800;">← ${esc(cText)}</span>
                </div>
              </div>
            `;
          });

          html += `
            <div class="wrong-q-card">
              <div class="wrong-q-head">
                <span class="wrong-q-num">
                  <i data-lucide="help-circle" style="width:14px;height:14px;"></i>
                  السؤال رقم ${i + 1}
                </span>
                <span class="wrong-q-type-badge">${esc(typeLabel)}</span>
              </div>
              <h4 class="wrong-q-text">${esc(qText)}</h4>
              <div class="matching-review-container">
                ${pairsHtml}
              </div>
            </div>
          `;
        } else {
          html += `
            <div class="wrong-q-card">
              <div class="wrong-q-head">
                <span class="wrong-q-num">
                  <i data-lucide="help-circle" style="width:14px;height:14px;"></i>
                  السؤال رقم ${i + 1}
                </span>
                <span class="wrong-q-type-badge">${esc(typeLabel)}</span>
              </div>
              <h4 class="wrong-q-text">${esc(qText)}</h4>
              <div class="wrong-answers-compare-grid">
                <div class="compare-box student-answer-box">
                  <span class="compare-box-label">
                    <i data-lucide="x-circle" style="width:14px;height:14px;"></i>
                    إجابتك المسجلة (خاطئة)
                  </span>
                  <div class="compare-box-content">${studentAnswerDisplay}</div>
                </div>
                <div class="compare-box correct-answer-box">
                  <span class="compare-box-label">
                    <i data-lucide="check-circle" style="width:14px;height:14px;"></i>
                    الإجابة النموذجية الصحيحة
                  </span>
                  <div class="compare-box-content">${correctAnswerDisplay}</div>
                </div>
              </div>
            </div>
          `;
        }
      }
    });

    body.innerHTML = html;
  }

  modal.classList.add("active");
  if (window.lucide) {
    window.lucide.createIcons({ root: modal });
  }
}

function closeWrongAnswersModal() {
  const modal = document.getElementById("wrongAnswersModal");
  if (modal) modal.classList.remove("active");
}

function showDuplicateSessionModal(studentName, msg) {
  const modal = document.getElementById("duplicateSessionModal");
  const nameElem = document.getElementById("dupStudentName");
  if (nameElem) {
    nameElem.textContent = studentName || "الطالب";
  }
  if (modal) {
    modal.classList.add("active");
    if (window.lucide) {
      window.lucide.createIcons({ root: modal });
    }
  }
}

function applyFetchedExamDuration(durationMinutes) {
  const dur = parseInt(durationMinutes, 10);
  if (!(dur > 0) || window.isSubmitted || (window.answeredCount || 0) > 0) return;
  const newSeconds = dur * 60;
  window.totalDurationSeconds = newSeconds;
  if (typeof window.resetTimerUI === "function") {
    window.resetTimerUI(newSeconds);
    if (window.activeExamStudentName && !window.examAlreadyTaken && typeof window.startTimer === "function") {
      window.startTimer();
    }
  } else if (!window.examTimer) {
    window.timeLeft = newSeconds;
    const timerDisplay = document.getElementById("timerDisplay");
    if (timerDisplay) {
      const minutes = Math.floor(window.timeLeft / 60);
      const seconds = window.timeLeft % 60;
      timerDisplay.textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    }
  }
}
window.applyFetchedExamDuration = applyFetchedExamDuration;

function closeDuplicateSessionModal() {
  const modal = document.getElementById("duplicateSessionModal");
  if (modal) modal.classList.remove("active");
  const studentInput = document.getElementById("studentInput");
  if (studentInput && !studentInput.readOnly) {
    studentInput.disabled = false;
    studentInput.focus();
  }
}

function normalizeCircleIdForExamMatch(rawVal) {
  if (rawVal === null || rawVal === undefined || rawVal === "") return "";
  return String(rawVal).replace(/^circles_/i, "").trim();
}

function examIsGlobalScope(examObj) {
  if (!examObj || typeof examObj !== "object") return true;
  const rawIds = Array.isArray(examObj.target_circle_ids) ? examObj.target_circle_ids : [];
  const cleanIds = rawIds.map(normalizeCircleIdForExamMatch).filter(Boolean);
  if (cleanIds.length === 0) return true;
  if (examObj.target_scope === "all") return true;
  return false;
}

function examMatchesStudentCircle(examObj, studentCircleId, studentCircleName) {
  if (!examObj || typeof examObj !== "object") return false;
  if (examIsGlobalScope(examObj)) return true;

  const cleanStudentCid = normalizeCircleIdForExamMatch(studentCircleId);
  const rawIds = Array.isArray(examObj.target_circle_ids) ? examObj.target_circle_ids : [];
  const cleanIds = rawIds.map(normalizeCircleIdForExamMatch).filter(Boolean);
  if (cleanStudentCid && cleanIds.includes(cleanStudentCid)) return true;

  const normStudentName = String(studentCircleName || "").trim();
  const targetNames = Array.isArray(examObj.target_circle_names) ? examObj.target_circle_names : [];
  if (normStudentName && targetNames.some(n => String(n || "").trim() === normStudentName)) return true;

  return false;
}

async function resolveStudentCircleInfoForExam(fbBase) {
  let circleId = "";
  let circleName = "";
  try {
    const raw = localStorage.getItem("albayan_logged_user");
    if (raw) {
      const u = JSON.parse(raw);
      circleId = normalizeCircleIdForExamMatch(u && u.circle_id);
      circleName = String((u && u.circle_name) || "").trim();
    }
  } catch (e) {}

  if (!circleId && typeof window.hydrateStudentProfile === "function") {
    try {
      const profile = await window.hydrateStudentProfile(null, fbBase);
      if (profile) {
        circleId = normalizeCircleIdForExamMatch(profile.circle_id);
        circleName = String(profile.circle_name || circleName || "").trim();
      }
    } catch (e) {}
  }

  return { circleId, circleName };
}

function pickBestExamForCircle(examsObj, studentCircleId, studentCircleName) {
  if (!examsObj || typeof examsObj !== "object") return { exam: null, hasOtherCircleOpenExam: false };
  const entries = Array.isArray(examsObj) ? examsObj : Object.values(examsObj);
  const openExams = entries.filter(ex => ex && typeof ex === "object" && (ex.is_active === 1 || ex.is_active === "1"));

  if (openExams.length === 0) return { exam: null, hasOtherCircleOpenExam: false };

  const sortByNewest = (a, b) => {
    const tA = new Date(a.updated_at || a.created_at || 0).getTime() || 0;
    const tB = new Date(b.updated_at || b.created_at || 0).getTime() || 0;
    if (tB !== tA) return tB - tA;
    return Number(b.id || 0) - Number(a.id || 0);
  };

  // Priority 1: Open exam specifically assigned to this student's circle
  const circleSpecific = openExams
    .filter(ex => !examIsGlobalScope(ex) && examMatchesStudentCircle(ex, studentCircleId, studentCircleName))
    .sort(sortByNewest);
  if (circleSpecific.length > 0) return { exam: circleSpecific[0], hasOtherCircleOpenExam: false };

  // Priority 2: Open global exam available to all circles
  const globalOpen = openExams
    .filter(ex => examIsGlobalScope(ex))
    .sort(sortByNewest);
  if (globalOpen.length > 0) return { exam: globalOpen[0], hasOtherCircleOpenExam: false };

  // Otherwise, open exams exist ONLY for other circles — never leak them to this student!
  return { exam: null, hasOtherCircleOpenExam: true };
}

/**
 * Resilient multi-tier exam questions loader (supports per-circle assigned exams)
 */
async function fetchExamQuestionsWithFallback() {
  let questionsData = null;
  let examsNodeReachable = false;
  window.noExamForStudentCircle = false;
  const fbBase = typeof getStudentFbBase === "function"
    ? getStudentFbBase()
    : "https://bayan-56e77-default-rtdb.asia-southeast1.firebasedatabase.app";

  const { circleId: studentCircleId, circleName: studentCircleName } = await resolveStudentCircleInfoForExam(fbBase);

  // Tier 1: Local server endpoint if reachable (skip in Capacitor serverless mode)
  if (!window.IS_CAPACITOR_APP) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 800);
      const res = await fetch("/questions", { signal: controller.signal });
      clearTimeout(timeoutId);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          questionsData = normalizeQuestionsPayload(data);
          window.currentExamMode = "live";
        }
      }
    } catch (e) {}
  }

  // Tier 2: Firebase RTDB /exams.json (Primary source when per-circle exams may run concurrently!)
  if (!questionsData || questionsData.length === 0) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2500);
      const fbExamsRes = await fetch(`${fbBase}/exams.json?_cb=${Date.now()}`, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (fbExamsRes.ok) {
        examsNodeReachable = true;
        const examsObj = await fbExamsRes.json();
        if (examsObj && typeof examsObj === "object") {
          const { exam: matchedExam, hasOtherCircleOpenExam } = pickBestExamForCircle(examsObj, studentCircleId, studentCircleName);
          if (hasOtherCircleOpenExam) {
            window.noExamForStudentCircle = true;
          }
          if (matchedExam && matchedExam.questions) {
            const raw = typeof matchedExam.questions === "string" ? JSON.parse(matchedExam.questions) : matchedExam.questions;
            if (Array.isArray(raw) && raw.length > 0) {
              questionsData = normalizeQuestionsPayload(raw);
              window.currentExamMode = "live";
              window.diagnosticsState.firebaseStatus = "online";
              window.diagnosticsState.source = "firebase";
              window.diagnosticsState.examId = matchedExam.cloud_id || `exams_${matchedExam.id || 3}`;
              updateDiagnosticsUI();

              if (matchedExam.title) {
                const titleElem = document.getElementById("examTitleDisplay");
                if (titleElem) titleElem.textContent = matchedExam.title;
              }
              window.currentActiveExamMeta = {
                id: matchedExam.id || 1,
                title: matchedExam.title || "اختبار مدرسة البيان لتعليم القرآن الكريم",
                duration_minutes: matchedExam.duration_minutes || 20,
                target_scope: examIsGlobalScope(matchedExam) ? "all" : "circles"
              };
              if (matchedExam.duration_minutes) {
                applyFetchedExamDuration(matchedExam.duration_minutes);
              }
            }
          }
        }
      }
    } catch (e) {
      console.warn("Firebase exams fetch fallback:", e);
    }
  }

  // Tier 3: Dedicated Firebase RTDB /active_exam.json (only if /exams.json wasn't reachable, respecting circle scope)
  if ((!questionsData || questionsData.length === 0) && !examsNodeReachable) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000);
      const fbActiveRes = await fetch(`${fbBase}/active_exam.json?_cb=${Date.now()}`, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (fbActiveRes.ok) {
        const activeExam = await fbActiveRes.json();
        if (activeExam && typeof activeExam === "object" && activeExam.is_active !== 0 && activeExam.is_active !== "0" && activeExam.status !== "closed") {
          if (examMatchesStudentCircle(activeExam, studentCircleId, studentCircleName) && activeExam.questions) {
            const raw = typeof activeExam.questions === "string" ? JSON.parse(activeExam.questions) : activeExam.questions;
            if (Array.isArray(raw) && raw.length > 0) {
              questionsData = normalizeQuestionsPayload(raw);
              window.currentExamMode = "live";
              window.diagnosticsState.firebaseStatus = "online";
              window.diagnosticsState.source = "firebase";
              window.diagnosticsState.examId = activeExam.cloud_id || `exams_${activeExam.id || 1}`;
              updateDiagnosticsUI();

              if (activeExam.title) {
                const titleElem = document.getElementById("examTitleDisplay");
                if (titleElem) titleElem.textContent = activeExam.title;
              }
              window.currentActiveExamMeta = {
                id: activeExam.id || 1,
                title: activeExam.title || "اختبار مدرسة البيان لتعليم القرآن الكريم",
                duration_minutes: activeExam.duration_minutes || 20
              };
              if (activeExam.duration_minutes) {
                applyFetchedExamDuration(activeExam.duration_minutes);
              }
            }
          } else if (!examIsGlobalScope(activeExam)) {
            window.noExamForStudentCircle = true;
          }
        }
      }
    } catch (e) {
      console.warn("Firebase active_exam.json fetch fallback:", e);
    }
  }

  // Tier 3b: Firebase RTDB questions.json directly (only if /exams.json wasn't reachable)
  if ((!questionsData || questionsData.length === 0) && !examsNodeReachable && !window.noExamForStudentCircle) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 1500);
      const fbRes = await fetch(`${fbBase}/questions.json`, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (fbRes.ok) {
        const raw = await fbRes.json();
        if (raw && typeof raw === "object") {
          const list = Array.isArray(raw) ? raw : Object.values(raw);
          if (list.length > 0) {
            questionsData = normalizeQuestionsPayload(list);
            window.currentExamMode = "live";
          }
        }
      }
    } catch (e) {
      console.warn("Firebase questions.json fetch fallback:", e);
    }
  }

  // Tier 4: Bundled questions.json inside the app (Practice Mode)
  if (!questionsData || questionsData.length === 0) {
    try {
      const localRes = await fetch("questions.json");
      if (localRes.ok) {
        const localList = await localRes.json();
        if (Array.isArray(localList) && localList.length > 0) {
          questionsData = normalizeQuestionsPayload(localList);
          window.currentExamMode = "practice";
        }
      }
    } catch (e) {
      console.warn("Local questions.json fetch fallback:", e);
    }
  }

  // Tier 5: Built-in curated Quran questions bank (Practice Mode)
  if (!questionsData || questionsData.length === 0) {
    questionsData = getCuratedDefaultQuestions();
    window.currentExamMode = "practice";
  }

  if (window.currentExamMode === "practice") {
    window.diagnosticsState.source = "practice_local";
    window.currentActiveExamMeta = {
      id: "practice",
      title: "تدريب تجريبي — بنك الأسئلة القرآني",
      duration_minutes: 20
    };
  }
  updateExamModeBannerUI(false);

  return questionsData;
}

function normalizeQuestionsPayload(list) {
  if (!Array.isArray(list)) return [];
  return list.map((q, idx) => {
    if (!q || typeof q !== "object") return null;
    const item = {
      id: q.id || `q_${idx}`,
      file: q.file || "اسئلة",
      type: q.type || (q.leftItems || q.left ? "matching" : (typeof q.answer === "boolean" ? "true_false" : "choice")),
      question: q.question || q.title || `السؤال ${idx + 1}`
    };

    if (item.type === "choice") {
      item.options = Array.isArray(q.options) ? q.options : ["خيار 1", "خيار 2", "خيار 3", "خيار 4"];
      item.answer = typeof q.answer === "number" ? q.answer : 0;
    } else if (item.type === "true_false") {
      item.options = ["صح", "خطأ"];
      item.answer = q.answer === true || q.answer === 1 || q.answer === "1";
    } else if (item.type === "matching") {
      let leftItems = q.leftItems;
      let rightItems = q.rightItems;
      if (!leftItems && Array.isArray(q.left)) {
        leftItems = q.left.map((t, i) => ({ id: `L${i+1}`, text: String(t) }));
      }
      if (!rightItems && Array.isArray(q.right)) {
        rightItems = q.right.map((t, i) => ({ id: `R${i+1}`, text: String(t) }));
      }
      item.leftItems = leftItems || [];
      item.rightItems = rightItems || [];
      item.left = (leftItems || []).map(x => x.text);
      item.right = (rightItems || []).map(x => x.text);
      item.instructions = q.instructions || "اضغط على الكلمة في العمود الأول ثم اضغط على ما يناسبها في العمود الثاني للتوصيل بينهما.";
      item.correctPairs = q.correctPairs || [];
      item.answer = q.answer || [];
      item.points = q.points || (leftItems ? leftItems.length : 4);
    }
    return item;
  }).filter(Boolean);
}

function getCuratedDefaultQuestions() {
  return [
    {
      type: "choice",
      question: "ما هي السورة التي تُسمى بأم القرآن وأم الكتاب والسبع المثاني؟",
      options: ["سورة الفاتحة", "سورة البقرة", "سورة يس", "سورة الإخلاص"],
      answer: 0
    },
    {
      type: "choice",
      question: "كم عدد آيات سورة الفاتحة الكريمة؟",
      options: ["5 آيات", "6 آيات", "7 آيات", "8 آيات"],
      answer: 2
    },
    {
      type: "choice",
      question: "ما هي أطول سورة في القرآن الكريم؟",
      options: ["سورة النساء", "سورة آل عمران", "سورة البقرة", "سورة المائدة"],
      answer: 2
    },
    {
      type: "choice",
      question: "ما هي السورة التي تعدل ثلث القرآن في الأجر والفضل؟",
      options: ["سورة الكوثر", "سورة الفلق", "سورة الإخلاص", "سورة الناس"],
      answer: 2
    },
    {
      type: "choice",
      question: "كم عدد أجزاء القرآن الكريم؟",
      options: ["25 جزءاً", "30 جزءاً", "35 جزءاً", "40 جزءاً"],
      answer: 1
    },
    {
      type: "true_false",
      question: "سورة الإخلاص تعدل ثلث القرآن الكريم في الأجر والفضل.",
      answer: true
    },
    {
      type: "true_false",
      question: "القرآن الكريم نزل مفرقاً على النبي ﷺ خلال 23 عاماً.",
      answer: true
    },
    {
      type: "true_false",
      question: "عدد سور القرآن الكريم 110 سور فقط.",
      answer: false
    },
    {
      type: "true_false",
      question: "أول ما نزل من القرآن الكريم هي الآيات الأولى من سورة العلق (اقرأ باسم ربك).",
      answer: true
    },
    {
      type: "true_false",
      question: "سورة الكوثر هي أطول سورة في كتاب الله تعالى.",
      answer: false
    },
    {
      id: "match_q1",
      type: "matching",
      question: "صل بين السور القرآنية المباركة وعدد آياتها:",
      instructions: "اضغط على اسم السورة ثم اضغط على عدد آياتها لتوصيلهما معاً",
      left: ["سورة الفاتحة", "سورة الإخلاص", "سورة الفلق", "سورة الكوثر"],
      leftItems: [
        { id: "L1", text: "سورة الفاتحة" },
        { id: "L2", text: "سورة الإخلاص" },
        { id: "L3", text: "سورة الفلق" },
        { id: "L4", text: "سورة الكوثر" }
      ],
      right: ["4 آيات", "7 آيات", "3 آيات", "5 آيات"],
      rightItems: [
        { id: "R1", text: "4 آيات" },
        { id: "R2", text: "7 آيات" },
        { id: "R3", text: "3 آيات" },
        { id: "R4", text: "5 آيات" }
      ],
      correctPairs: [
        { leftId: "L1", rightId: "R2" },
        { leftId: "L2", rightId: "R1" },
        { leftId: "L3", rightId: "R4" },
        { leftId: "L4", rightId: "R3" }
      ],
      answer: [1, 0, 3, 2],
      points: 4
    }
  ];
}

// Window exports
window.submitExam = submitExam;
window.showResultScreen = showResultScreen;
window.openWrongAnswersModal = openWrongAnswersModal;
window.closeWrongAnswersModal = closeWrongAnswersModal;
window.showDuplicateSessionModal = showDuplicateSessionModal;
window.closeDuplicateSessionModal = closeDuplicateSessionModal;
window.updateDiagnosticsUI = updateDiagnosticsUI;
window.toggleDiagnosticsModal = toggleDiagnosticsModal;
window.reloadExamQuestions = reloadExamQuestions;
window.fetchExamQuestionsWithFallback = fetchExamQuestionsWithFallback;
window.normalizeQuestionsPayload = normalizeQuestionsPayload;
window.getCuratedDefaultQuestions = getCuratedDefaultQuestions;
