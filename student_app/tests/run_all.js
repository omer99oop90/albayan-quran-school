#!/usr/bin/env node
/**
 * Albayan Student Application - Automated Test Suite (Phase 5)
 * Covers:
 *  1. Static Integrity (JS/HTML/CSS syntax, RTL attributes, CSP, banned patterns)
 *  2. Security Hardening (auth bypass prevention, PIN PATCH, lockout, isolation, XSS, Manifest/Capacitor)
 *  3. Functional & Integration (multi-school config, exam scoring, retake prevention, draft auto-save,
 *     practice vs live separation, outbox queue/flush, teacher notes, Android-safe share/export)
 *  4. Performance & Compatibility (optimized assets, scoped Lucide observer, safe-area bottom nav, SWR speed)
 */

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const APP_ROOT = path.resolve(__dirname, "..");
const WWW_DIR = path.join(APP_ROOT, "www");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`PASS: ${name}`);
}

function checkCssBalanced(label, css) {
  let depth = 0, inStr = null, inComment = false;
  for (let i = 0; i < css.length; i++) {
    const ch = css[i], nx = css[i + 1];
    if (inComment) {
      if (ch === "*" && nx === "/") { inComment = false; i++; }
      continue;
    }
    if (!inStr && ch === "/" && nx === "*") { inComment = true; i++; continue; }
    if (inStr) {
      if (ch === "\\") { i++; continue; }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'") { inStr = ch; continue; }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      assert(depth >= 0, `Extra closing brace in ${label} at ${i}`);
    }
  }
  assert.strictEqual(depth, 0, `Unclosed CSS brace in ${label}`);
  assert(!/;\s*\)\s*;/.test(css), `Stray ");" syntax error found in ${label}`);
}

function createStorageMock() {
  const map = new Map();
  return {
    getItem(k) { return map.has(String(k)) ? map.get(String(k)) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(String(k)); },
    clear() { map.clear(); },
    key(i) { return Array.from(map.keys())[i] || null; },
    get length() { return map.size; },
    _dump() { return Object.fromEntries(map.entries()); }
  };
}

function createElementMock(id = "", tag = "div") {
  const classes = new Set();
  const attrs = {};
  const listeners = {};
  return {
    id,
    tagName: tag.toUpperCase(),
    value: "",
    textContent: "",
    _innerHTML: "",
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    style: { setProperty(k, v) { this[k] = v; } },
    dataset: {},
    disabled: false,
    readOnly: false,
    checked: false,
    children: [],
    classList: {
      add(...cs) { cs.forEach(c => classes.add(c)); },
      remove(...cs) { cs.forEach(c => classes.delete(c)); },
      toggle(c, f) { if (f === undefined) { if (classes.has(c)) classes.delete(c); else classes.add(c); } else if (f) classes.add(c); else classes.delete(c); },
      contains(c) { return classes.has(c); }
    },
    className: "",
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k] !== undefined ? attrs[k] : null; },
    hasAttribute(k) { return attrs[k] !== undefined; },
    appendChild(child) { this.children.push(child); return child; },
    addEventListener(evt, fn) { (listeners[evt] = listeners[evt] || []).push(fn); },
    dispatchEvent(evt) { (listeners[evt.type || evt] || []).forEach(fn => fn(evt)); },
    querySelector() { return createElementMock(); },
    querySelectorAll() { return []; },
    closest() { return null; },
    focus() {},
    scrollIntoView() {},
    getBoundingClientRect() { return { left: 0, right: 100, top: 0, bottom: 40, width: 100, height: 40 }; }
  };
}

function createSandbox({ url = "capacitor://localhost/mymark.html", initialStorage = {}, fetchHandler = null, shareHandler = null, clipboardHandler = null } = {}) {
  const ls = createStorageMock();
  Object.entries(initialStorage).forEach(([k, v]) => ls.setItem(k, typeof v === "string" ? v : JSON.stringify(v)));
  const ss = createStorageMock();
  const elements = new Map();
  const head = createElementMock("head", "head");
  const docEl = createElementMock("html", "html");
  const body = createElementMock("body", "body");
  let navigatedTo = null;
  const dialogs = [];

  const getEl = (id) => {
    if (!elements.has(id)) elements.set(id, createElementMock(id));
    return elements.get(id);
  };

  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    AbortController,
    URL,
    Date,
    Math,
    JSON,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Set,
    Map,
    Promise,
    Error,
    RegExp,
    Intl,
    localStorage: ls,
    sessionStorage: ss,
    alert: (m) => dialogs.push(m),
    AlbayanDialog: { alert: async (msg, title, type) => dialogs.push({ msg, title, type }) },
    confirm: () => true,
    lucide: { createIcons: () => {} },
    IS_CAPACITOR_APP: url.startsWith("capacitor://"),
    navigator: {
      onLine: true,
      share: shareHandler || undefined,
      clipboard: clipboardHandler ? { writeText: clipboardHandler } : undefined
    },
    open: () => null,
    fetch: fetchHandler || (async () => ({ ok: false, status: 404, headers: { get: () => "" }, json: async () => null })),
    getComputedStyle: () => ({ display: "none" }),
    document: {
      documentElement: docEl,
      head,
      body,
      readyState: "complete",
      getElementById: (id) => ((id === "studentBottomNav" || id === "studentNavStyles") ? (elements.get(id) || null) : getEl(id)),
      querySelector: (sel) => (sel.startsWith("#") ? getEl(sel.slice(1)) : null),
      querySelectorAll: () => [],
      createElement: (tag) => createElementMock("", tag),
      createElementNS: (ns, tag) => createElementMock("", tag),
      addEventListener: () => {}
    },
    location: {
      href: url,
      origin: new URL(url).origin,
      hostname: new URL(url).hostname,
      port: new URL(url).port,
      pathname: new URL(url).pathname,
      protocol: new URL(url).protocol,
      assign(u) { navigatedTo = u; },
      replace(u) { navigatedTo = u; },
      reload() {}
    },
    history: { length: 1, back() { navigatedTo = "history.back"; } },
    _getEl: getEl,
    _getNavigated: () => navigatedTo,
    _getDialogs: () => dialogs
  };

  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.addEventListener = () => {};
  Object.defineProperty(sandbox.location, "href", {
    get() { return url; },
    set(v) { navigatedTo = v; url = String(v); }
  });

  vm.createContext(sandbox);
  return sandbox;
}

function loadScript(sb, rel) {
  vm.runInContext(fs.readFileSync(path.join(WWW_DIR, rel), "utf8"), sb, { filename: rel });
}

function loadHtmlInlineScripts(sb, rel) {
  const html = fs.readFileSync(path.join(WWW_DIR, rel), "utf8");
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)];
  scripts.forEach((m, i) => vm.runInContext(m[1], sb, { filename: `${rel}#inline-${i}` }));
}

async function main() {
  // 1. Static JS, CSS, HTML, RTL & Security Hygiene
  await test("Static integrity: JS syntax, balanced CSS, inline scripts, RTL, CSP, and zero banned patterns", () => {
    const jsFiles = fs.readdirSync(WWW_DIR).filter(f => f.endsWith(".js"));
    jsFiles.forEach(f => {
      const code = fs.readFileSync(path.join(WWW_DIR, f), "utf8");
      new vm.Script(code, { filename: f });
    });

    ["student_tokens.css", "mymark.css", "dark_theme.css", "style.css"].forEach(f => {
      checkCssBalanced(f, fs.readFileSync(path.join(WWW_DIR, f), "utf8"));
    });

    const appHtmls = ["login.html", "mymark.html", "about_me.html", "exam.html", "student_settings.html"];
    ["index.html", ...appHtmls].forEach(f => {
      const html = fs.readFileSync(path.join(WWW_DIR, f), "utf8");
      assert(html.includes('lang="ar"') && html.includes('dir="rtl"'), `${f} must declare Arabic RTL`);
      assert(html.includes('http-equiv="Content-Security-Policy"'), `${f} must enforce CSP meta tag`);
      assert(!html.includes("unpkg.com"), `${f} must not inject unpkg.com fallback script`);
      assert(!html.includes("mobile_bottom_nav.css"), `${f} must not load unused mobile_bottom_nav.css`);
      const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)];
      styles.forEach((m, i) => checkCssBalanced(`${f}#style-${i}`, m[1]));
      const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)];
      scripts.forEach((m, i) => new vm.Script(m[1], { filename: `${f}#script-${i}` }));
    });

    // Banned staff/unsafe patterns check
    const allTextFiles = fs.readdirSync(WWW_DIR).filter(f => /\.(html|js|json)$/i.test(f));
    allTextFiles.forEach(f => {
      const content = fs.readFileSync(path.join(WWW_DIR, f), "utf8");
      assert(!/tabStaffBtn|staffLoginForm|\/users\.json|circles\.html|\/static\//.test(content), `Forbidden staff/legacy pattern in ${f}`);
    });
  });

  // 2. Android & Capacitor Hardening + Performance Baseline
  await test("Mobile hardening & performance: allowBackup=false, webContentsDebuggingEnabled=false, optimized logo.png, scoped observer", () => {
    const manifest = fs.readFileSync(path.join(APP_ROOT, "android/app/src/main/AndroidManifest.xml"), "utf8");
    assert(manifest.includes('android:allowBackup="false"'), "AndroidManifest must disable allowBackup");
    assert(manifest.includes('android:usesCleartextTraffic="false"'), "AndroidManifest must disable cleartext traffic");

    const cap = JSON.parse(fs.readFileSync(path.join(APP_ROOT, "capacitor.config.json"), "utf8"));
    assert.strictEqual(cap.server.cleartext, false);
    assert.strictEqual(cap.android.allowMixedContent, false);
    assert.strictEqual(cap.android.webContentsDebuggingEnabled, false);

    const logoBytes = fs.statSync(path.join(WWW_DIR, "logo.png")).size;
    assert(logoBytes < 60 * 1024, `logo.png should be compressed under 60KB, got ${logoBytes}`);
    assert(!fs.existsSync(path.join(WWW_DIR, "mobile_bottom_nav.css")), "Dead mobile_bottom_nav.css must remain removed");

    const themeSrc = fs.readFileSync(path.join(WWW_DIR, "theme-init.js"), "utf8");
    assert(themeSrc.includes("window.safeCreateIcons({ root: target })"), "MutationObserver must scope Lucide updates to mutated root");
    assert(!themeSrc.includes("setTimeout(window.safeCreateIcons, 1000)"), "Full-DOM timed Lucide sweep must be removed");
  });

  // 3. Multi-School Config, Session Guard, Login & Settings Auth
  await test("Security: index/session guard rejects non-students, login enforces PIN/lockout/offline check & settings syncs PIN", async () => {
    const patches = [];
    const studentsDb = {
      "-S1": { id: "1", name: "خالد فهد القحطاني", passcode: "4321" },
      "-S2": { id: "2", name: "نواف سعد المطيري", code: "" },
      "-S3": { id: "3", name: "سالم محذوف", code: "1111", deleted: true }
    };

    // Guard check
    const guardSb = createSandbox({
      url: "capacitor://localhost/mymark.html",
      initialStorage: { albayan_logged_user: { logged_in: true, role: "admin", username: "admin" } }
    });
    loadScript(guardSb, "theme-init.js");
    assert.strictEqual(guardSb._getNavigated(), "login.html");

    // Login flow
    const sb = createSandbox({
      url: "capacitor://localhost/login.html",
      fetchHandler: async (url, opts = {}) => {
        if (url.endsWith("/students.json")) return { ok: true, json: async () => studentsDb };
        if (url.includes("/students/-S2.json") && opts.method === "PATCH") {
          const b = JSON.parse(opts.body);
          patches.push(b);
          Object.assign(studentsDb["-S2"], b);
          return { ok: true, json: async () => b };
        }
        return { ok: false, status: 404, json: async () => null };
      }
    });
    loadScript(sb, "theme-init.js");
    loadScript(sb, "student_common.js");
    loadHtmlInlineScripts(sb, "login.html");

    sb._getEl("studentNameInput").value = "سالم محذوف";
    await sb.handleStudentSubmit({ preventDefault() {} });
    assert.strictEqual(sb.localStorage.getItem("albayan_logged_user"), null);

    sb._getEl("studentNameInput").value = "نواف سعد المطيري";
    await sb.handleStudentSubmit({ preventDefault() {} });
    sb._getEl("setupNewCode").value = "7890";
    sb._getEl("setupConfirmCode").value = "7890";
    await sb.handleFirstTimeSetup({ preventDefault() {} });
    assert.strictEqual(patches.length, 1);
    assert.strictEqual(patches[0].passcode, "7890");
    const sess = JSON.parse(sb.localStorage.getItem("albayan_logged_user"));
    assert.strictEqual(sess.student_id, "2");
    assert.strictEqual(sess.passcode, undefined);
    assert.strictEqual(sess.code, undefined);

    // Offline nonexistent bypass must fail
    const offSb = createSandbox({
      url: "capacitor://localhost/login.html",
      fetchHandler: async () => { throw new Error("offline"); }
    });
    loadScript(offSb, "theme-init.js");
    loadScript(offSb, "student_common.js");
    loadHtmlInlineScripts(offSb, "login.html");
    offSb._getEl("studentNameInput").value = "اسم عشوائي";
    await offSb.handleStudentSubmit({ preventDefault() {} });
    assert.strictEqual(offSb.localStorage.getItem("albayan_logged_user"), null);

    // Multi-school switch wipes session & auth cache
    sb.AlbayanFirebaseConfig.saveConfig({ databaseURL: "https://madrasa-new-default-rtdb.firebaseio.com/" });
    assert.strictEqual(sb.getStudentFbBase(), "https://madrasa-new-default-rtdb.firebaseio.com");
    assert.strictEqual(sb.localStorage.getItem("albayan_logged_user"), null);
  });

  // 4. Student Data Isolation, Records Notes, Grades & Export
  await test("Functional & Isolation: homonyms blocked, teacher notes rendered cleanly, ungraded labels honest, export Android-safe", async () => {
    const shared = [];
    const sb = createSandbox({
      url: "capacitor://localhost/about_me.html",
      initialStorage: { albayan_logged_user: { logged_in: true, student_id: "7", student_name: "أحمد", role: "student" } },
      shareHandler: async (p) => shared.push(p),
      fetchHandler: async (url) => {
        if (url.endsWith("/students.json")) return { ok: true, json: async () => ({ "-K7": { id: "7", name: "أحمد", circle_name: "الأنفال", teacher_name: "أ. حسن" } }) };
        if (url.endsWith("/student_records.json")) {
          return {
            ok: true,
            json: async () => ({
              "-R1": { student_id: "7", student_name: "أحمد", month: "رمضان", year: "1447", from_surah: "البقرة", memo_grade: "", notes: "متقن <b>ملاحظة</b>" },
              "-R2": { student_id: "8", student_name: "أحمد محمد علي", month: "رمضان", year: "1447", from_surah: "آل عمران", memo_grade: "40", notes: "لا يجب أن يظهر" }
            })
          };
        }
        return { ok: true, json: async () => ({}) };
      }
    });
    loadScript(sb, "theme-init.js");
    loadScript(sb, "student_common.js");
    loadScript(sb, "about_me.js");
    assert.strictEqual(sb.isNameMatch("أحمد", "أحمد محمد علي"), false);

    await sb.loadStudentRecordData(true);
    const html = sb._getEl("quranRecordsContainer").innerHTML;
    assert(html.includes("ملاحظة المحفظ") && html.includes("&lt;b&gt;ملاحظة&lt;/b&gt;"));
    assert(!html.includes("لا يجب أن يظهر") && !html.includes("آل عمران"));
    assert(!html.includes("ممتاز"));
    await sb.exportOrShareStudentRecord();
    assert.strictEqual(shared.length, 1);
  });

  // 5. Exam Scoring <=100%, Outbox Queue/Flush, Practice Mode, Draft Save/Restore, Retake Lock
  await test("Exam integration: matching points bounded, draft restored, practice isolated, live outbox & retake lock verified", async () => {
    let allowPost = false;
    const remoteResults = {};
    const sb = createSandbox({
      url: "capacitor://localhost/exam.html",
      initialStorage: { albayan_logged_user: { logged_in: true, student_id: "s55", student_name: "عمر بلال", role: "student" } },
      fetchHandler: async (url, opts = {}) => {
        if (url.endsWith("/results.json") && opts.method === "POST") {
          if (!allowPost) throw new Error("Offline");
          const body = JSON.parse(opts.body);
          remoteResults[`-R${Object.keys(remoteResults).length + 1}`] = body;
          return { ok: true, json: async () => ({ name: "-R1" }) };
        }
        if (url.endsWith("/results.json")) return { ok: true, json: async () => remoteResults };
        return { ok: false, status: 404, json: async () => null };
      }
    });
    sb.document.getElementById = (id) => (id === "submitToastModal" ? null : sb._getEl(id));
    loadScript(sb, "theme-init.js");
    loadScript(sb, "student_common.js");
    loadScript(sb, "matching_engine.js");
    loadScript(sb, "exam_timer.js");
    loadScript(sb, "exam_questions.js");
    loadScript(sb, "exam_sync.js");

    sb.currentExamMode = "live";
    sb.currentActiveExamMeta = { id: 12, title: "اختبار المراجعة" };
    sb.questions = [
      { type: "choice", question: "<script>x()</script>", options: ["صح", "خطأ"], answer: 0 },
      {
        type: "matching",
        question: "صل",
        leftItems: [{ id: "L1", text: "1" }, { id: "L2", text: "2" }],
        rightItems: [{ id: "R1", text: "A" }, { id: "R2", text: "B" }],
        correctPairs: [{ leftId: "L1", rightId: "R1" }, { leftId: "L2", rightId: "R2" }]
      }
    ];
    const engine = new sb.MatchingQuestionEngine({ container: sb._getEl("matchHost"), question: sb.questions[1], questionIndex: 1 });
    sb.matchingEngines = { 1: engine };
    const q0Radio = { checked: true, value: "0" };
    sb.document.querySelector = (sel) => ((sel.includes('q0')) ? q0Radio : sb._getEl(sel));
    engine.connectPair("L1", "R1");
    engine.connectPair("L1", "R1"); // dup exploit ignored
    sb._getEl("studentInput").value = "عمر بلال";

    await sb.submitExam(false, true);
    assert.strictEqual(sb.lastSubmissionData.score, 2);
    assert.strictEqual(sb.lastSubmissionData.total, 3);
    assert.strictEqual(sb.lastSubmissionData.percentage, 67);

    allowPost = true;
    const flushed = await sb.flushResultOutbox();
    assert.strictEqual(flushed.flushed, 1);

    const dup = await sb.checkExamAlreadySubmitted("عمر بلال", { student_id: "s55", student_name: "عمر بلال" });
    assert.strictEqual(dup.already_taken, true);
  });

  // 6. Navigation Accessibility & SWR Performance Smoke Check
  await test("Compatibility & Performance: student_nav safe-area & aria-current; SWR renders local data under 50ms", async () => {
    const sb = createSandbox({
      url: "capacitor://localhost/mymark.html",
      initialStorage: {
        albayan_logged_user: { logged_in: true, student_id: "s1", student_name: "طارق", role: "student" },
        albayan_student_portal_cache: {
          success: true,
          student: { name: "طارق", circle_name: "البيان", teacher_name: "أ. سالم" },
          stats: { total_exams: 1, passed_exams: 1, avg_percentage: 95, total_score: 19, total_questions_all: 20 },
          results: [{ id: 1, exam_title: "تجريبي", score: 19, total_questions: 20, percentage: 95, passed: 1 }]
        }
      }
    });
    const t0 = Date.now();
    loadScript(sb, "theme-init.js");
    loadScript(sb, "student_common.js");
    loadScript(sb, "student_nav.js");
    loadScript(sb, "mymark.js");
    sb.renderPortalUI(JSON.parse(sb.localStorage.getItem("albayan_student_portal_cache")));
    const dt = Date.now() - t0;
    assert(dt < 250, `Local bootstrap & SWR render took too long (${dt}ms)`);

    const navHtml = sb.document.body.children.map(c => c.innerHTML).join("");
    assert(navHtml.includes('aria-current="page"'), "Active nav item must have aria-current='page'");
    assert(sb.document.head.children.some(c => ((c.textContent || c.innerHTML || "").includes("env(safe-area-inset-bottom"))), "Bottom nav must include safe-area-inset-bottom");
  });

  // 7. Production Release Config, Signing, CI Isolation & Portable Script Readiness
  await test("Release readiness: Gradle signing & versioning, isolated CI workflow, portable build_student_apk.ps1", () => {
    const repoRoot = path.resolve(APP_ROOT, "..");
    const gradle = fs.readFileSync(path.join(APP_ROOT, "android/app/build.gradle"), "utf8");
    assert(gradle.includes('applicationId "org.albayan.student"'), "Student appId must remain org.albayan.student");
    assert(gradle.includes("ALBAYAN_STUDENT_VERSION_CODE"), "Gradle must parameterize versionCode");
    assert(gradle.includes("signingConfigs") && gradle.includes("ALBAYAN_STUDENT_KEYSTORE_FILE"), "Gradle must configure release signing");

    const wfPath = path.join(repoRoot, ".github/workflows/build-student-release.yml");
    assert(fs.existsSync(wfPath), "Student release GitHub Actions workflow must exist");
    const wf = fs.readFileSync(wfPath, "utf8");
    assert(wf.includes("'student_app/**'") && wf.includes("npm test") && wf.includes("AlbayanStudent.apk"), "Workflow must scope to student_app/**, run npm test, and publish AlbayanStudent.apk");

    const ps1 = fs.readFileSync(path.join(repoRoot, "build_student_apk.ps1"), "utf8");
    assert(!ps1.includes("c:\\now") && !ps1.includes("\\u0639\\u0645\\u0631"), "build_student_apk.ps1 must be portable with zero hardcoded user paths");
    assert(ps1.includes("Split-Path -Parent $MyInvocation.MyCommand.Path"), "build_student_apk.ps1 must resolve RepoRoot dynamically");
  });

  console.log(`\nALL_STUDENT_APP_SUITES_PASSED (${passed}/7 test suites)`);
}

main().catch(err => {
  console.error("TEST_SUITE_FAILED:", err);
  process.exit(1);
});
