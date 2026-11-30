// theme-init.js — يُشغَّل فوراً في <head> لتطبيق الثيم والخطوط قبل عرض الصفحة وتوفير مشغل الأيقونات الموحد
(function() {
  // 1. Theme Initialization
  try {
    var theme = localStorage.getItem('appTheme') || 'light';
    document.documentElement.setAttribute('data-theme', theme);
    if (theme === 'dark') {
      document.documentElement.classList.add('dark-theme');
    }
  } catch(e) {}

  // 2. Typography & Font System Initialization
  var FONT_MAP = {
    'Cairo': { name: 'كايرو', stack: "'Cairo', system-ui, -apple-system, sans-serif" },
    'Tajawal': { name: 'تجوال', stack: "'Tajawal', 'Cairo', system-ui, -apple-system, sans-serif" },
    'Alexandria': { name: 'الإسكندرية', stack: "'Alexandria', 'Cairo', system-ui, -apple-system, sans-serif" },
    'Amiri': { name: 'أميري', stack: "'Amiri', 'Cairo', serif" },
    'Almarai': { name: 'المراعي', stack: "'Almarai', 'Cairo', system-ui, -apple-system, sans-serif" },
    'custom': { name: 'خط مخصص', stack: "'CustomUserFont', 'Cairo', system-ui, -apple-system, sans-serif" }
  };
  window.APP_FONT_MAP = FONT_MAP;

  // Preload Google Fonts Bundle for the 5 Curated Typefaces
  try {
    if (!document.getElementById('albayan-google-fonts-bundle')) {
      var preconnect1 = document.createElement('link');
      preconnect1.rel = 'preconnect';
      preconnect1.href = 'https://fonts.googleapis.com';
      document.head.appendChild(preconnect1);

      var preconnect2 = document.createElement('link');
      preconnect2.rel = 'preconnect';
      preconnect2.href = 'https://fonts.gstatic.com';
      preconnect2.crossOrigin = 'anonymous';
      document.head.appendChild(preconnect2);

      var fontLink = document.createElement('link');
      fontLink.id = 'albayan-google-fonts-bundle';
      fontLink.rel = 'stylesheet';
      fontLink.href = 'https://fonts.googleapis.com/css2?family=Alexandria:wght@400;500;600;700;800&family=Almarai:wght@400;700;800&family=Amiri:ital,wght@0,400;0,700;1,400;1,700&family=Cairo:wght@400;600;700;800;900&family=Tajawal:wght@400;500;700;800;900&display=swap';
      document.head.appendChild(fontLink);
    }
  } catch(e) {}

  // Preload Albayan Mobile DB for offline-first capabilities
  try {
    if (!window.AlbayanLocalDB && typeof document !== 'undefined' && !document.getElementById('albayan-mobile-db-script')) {
      var dbScript = document.createElement('script');
      dbScript.id = 'albayan-mobile-db-script';
      dbScript.src = 'mobile-db.js?v=2.0';
      document.head.appendChild(dbScript);
    }

    if (typeof document !== 'undefined') {
      if (!document.querySelector('link[rel="manifest"]')) {
        var manifestLink = document.createElement('link');
        manifestLink.rel = 'manifest';
        manifestLink.href = 'manifest.json';
        document.head.appendChild(manifestLink);
      }
    }
  } catch(e) {}

  // Function to register custom uploaded font via @font-face
  function registerCustomFontFace(fontDataUrl, fontFormat) {
    var styleId = 'albayan-custom-font-style';
    var existing = document.getElementById(styleId);
    if (!existing) {
      existing = document.createElement('style');
      existing.id = styleId;
      document.head.appendChild(existing);
    }
    var formatStr = fontFormat ? " format('" + fontFormat + "')" : "";
    existing.textContent = "@font-face { font-family: 'CustomUserFont'; src: url('" + fontDataUrl + "')" + formatStr + "; font-display: swap; }";
  }
  window.registerCustomFontFace = registerCustomFontFace;

  // Check and apply stored custom font if any
  try {
    var storedCustomData = localStorage.getItem('appCustomFontData');
    var storedCustomFormat = localStorage.getItem('appCustomFontFormat');
    if (storedCustomData) {
      registerCustomFontFace(storedCustomData, storedCustomFormat);
    }
  } catch(e) {}

  // Apply Font globally across document
  var DEFAULT_APP_FONT = 'Tajawal';
  try {
    if (!localStorage.getItem('albayan_default_font_migrated_v2')) {
      localStorage.setItem('albayan_default_font_migrated_v2', '1');
      var prevSavedFont = localStorage.getItem('appFontFamily');
      if (!prevSavedFont || prevSavedFont === 'Cairo') {
        localStorage.setItem('appFontFamily', DEFAULT_APP_FONT);
      }
    }
  } catch(e) {}

  function applyAppFont(fontKey) {
    var resolvedKey = FONT_MAP[fontKey] ? fontKey : DEFAULT_APP_FONT;
    var fontInfo = FONT_MAP[resolvedKey];
    var fontStack = fontInfo.stack;

    document.documentElement.style.setProperty('--app-font-family', fontStack);
    document.documentElement.style.setProperty('--font-cairo', fontStack);

    var overrideStyle = document.getElementById('albayan-active-font-override');
    if (!overrideStyle) {
      overrideStyle = document.createElement('style');
      overrideStyle.id = 'albayan-active-font-override';
      document.head.appendChild(overrideStyle);
    }
    overrideStyle.textContent = "body, button, input, select, textarea, table, .roster-table, .circle-card, .sidebar-menu, .content-header h1, h1, h2, h3, h4, h5, h6, span, p, a, div { font-family: " + fontStack + " !important; } .lucide, .nav-svg, svg, i[data-lucide] { font-family: inherit !important; }";

    try {
      localStorage.setItem('appFontFamily', resolvedKey);
    } catch(e) {}
  }
  window.applyAppFont = applyAppFont;

  // Initial Font Application on Page Load
  try {
    var savedFont = localStorage.getItem('appFontFamily') || DEFAULT_APP_FONT;
    applyAppFont(savedFont);
  } catch(e) {}

  // 3. Global Safe Lucide Icon Renderer
  window.safeCreateIcons = function(options) {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      try {
        window.lucide.createIcons(options);
      } catch (e) {
        console.warn("Lucide render error:", e);
      }
    }
  };

  // 3.5 Global High-Responsiveness Input Optimizer
  // Ensures zero-delay typing, instant Backspace deletion, and prevents Android IME composition traps
  function optimizeInputsProjectWide(root) {
    try {
      var scope = root || document;
      if (!scope.querySelectorAll) return;
      var inputs = scope.querySelectorAll("input:not([type='file']):not([type='checkbox']):not([type='radio']):not([type='range']):not([type='color']):not([type='hidden']), textarea");
      for (var i = 0; i < inputs.length; i++) {
        var inp = inputs[i];
        if (!inp.getAttribute('autocomplete') || inp.getAttribute('autocomplete') === 'on' || inp.getAttribute('autocomplete') === 'username' || inp.getAttribute('autocomplete') === 'name') {
          inp.setAttribute('autocomplete', 'off');
        }
        if (!inp.getAttribute('autocorrect')) inp.setAttribute('autocorrect', 'off');
        if (!inp.getAttribute('autocapitalize')) inp.setAttribute('autocapitalize', 'none');
        if (!inp.getAttribute('spellcheck')) inp.setAttribute('spellcheck', 'false');
        inp.style.touchAction = 'auto';
        inp.style.webkitUserSelect = 'text';
        inp.style.userSelect = 'text';
      }
    } catch (e) {}
  }
  window.optimizeInputsProjectWide = optimizeInputsProjectWide;

  // Automatic triggers on page lifecycle
  if (typeof document !== 'undefined') {
    document.addEventListener("DOMContentLoaded", function() {
      // Re-apply font to ensure newly rendered elements inherit it
      try {
        var currentFont = localStorage.getItem('appFontFamily') || DEFAULT_APP_FONT;
        applyAppFont(currentFont);
      } catch(e) {}

      optimizeInputsProjectWide();

      window.safeCreateIcons();

      // Mutation Observer scoped strictly to mutated nodes (prevents full-DOM Lucide/input re-scans)
      try {
        var debounceTimer = null;
        var pendingIconRoots = new Set();
        var flushPendingIcons = function() {
          pendingIconRoots.forEach(function(target) {
            if (target && (target === document.body || document.body.contains(target))) {
              window.safeCreateIcons({ root: target });
            }
          });
          pendingIconRoots.clear();
        };

        var observer = new MutationObserver(function(mutations) {
          for (var i = 0; i < mutations.length; i++) {
            var mut = mutations[i];
            if (mut.addedNodes && mut.addedNodes.length > 0) {
              for (var j = 0; j < mut.addedNodes.length; j++) {
                var node = mut.addedNodes[j];
                if (node && node.nodeType === 1) {
                  if (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || (node.querySelector && node.querySelector('input, textarea'))) {
                    optimizeInputsProjectWide(node);
                  }
                  if ((node.hasAttribute && node.hasAttribute('data-lucide')) || (node.querySelector && node.querySelector('[data-lucide]'))) {
                    var rootTarget = node.tagName === 'I' ? (node.parentElement || document.body) : node;
                    pendingIconRoots.add(rootTarget);
                  }
                }
              }
            }
          }
          if (pendingIconRoots.size > 0) {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(flushPendingIcons, 20);
          }
        });
        observer.observe(document.body || document.documentElement, { childList: true, subtree: true });
      } catch(err) {}
    });

    window.addEventListener("load", function() {
      optimizeInputsProjectWide();
    });
  }

  // 4. Mobile Environment & Universal API / Routing Proxy
  (function() {
    var isCapacitor = (typeof window.Capacitor !== 'undefined') ||
                      window.location.protocol === 'file:' || 
                      window.location.origin.includes('capacitor://') || 
                      (window.location.hostname === 'localhost' && (!window.location.port || window.location.port === '80') && typeof window.navigator !== 'undefined' && /android|iphone|ipad|ipod/i.test(window.navigator.userAgent));

    window.IS_CAPACITOR_APP = isCapacitor;

    // Fetch CSRF token dynamically if missing (only on web server, not offline Capacitor)
    if (typeof document !== 'undefined' && !isCapacitor) {
      try {
        var metaCsrf = document.querySelector('meta[name="csrf-token"]');
        var curToken = metaCsrf ? metaCsrf.getAttribute('content') : '';
        if (!curToken && typeof window.fetch === 'function') {
          window.fetch('/api/csrf-token')
            .then(function(r) { return r.json(); })
            .then(function(d) {
              if (d && d.csrf_token) {
                if (metaCsrf) metaCsrf.setAttribute('content', d.csrf_token);
                try {
                  sessionStorage.setItem('albayan_csrf_token', d.csrf_token);
                  localStorage.setItem('albayan_csrf_token', d.csrf_token);
                } catch(e) {}
              }
            })
            .catch(function() {});
        }
      } catch(e) {}
    }

    // A. Intercept fetch for mobile LAN server routing & universal auth token injection
    if (typeof window.fetch === 'function') {
      var originalFetch = window.fetch;
      window.fetch = function(resource, init) {
        var url = resource;
        init = init || {};
        var isApi = (typeof resource === 'string' && resource.startsWith('/api/'));

        if (isApi) {
          var server = localStorage.getItem('albayan_server_url');
          if (server && isCapacitor) {
            url = server.replace(/\/$/, '') + resource;
          }

          // Inject Mobile Authentication Headers automatically
          var headers = init.headers ? new Headers(init.headers) : new Headers();
          var token = localStorage.getItem('albayan_saved_token');
          var userRaw = localStorage.getItem('albayan_logged_user');

          if (token && !headers.has('Authorization')) {
            headers.set('Authorization', 'Bearer ' + token);
            headers.set('X-Albayan-Token', token);
          }
          if (userRaw) {
            try {
              var u = JSON.parse(userRaw);
              if (u && u.username && !headers.has('X-Albayan-User')) {
                headers.set('X-Albayan-User', u.username);
              }
            } catch(e) {}
          }
          init.headers = headers;
          if (isCapacitor && server) {
            init.credentials = 'include';
          }
        }
        return originalFetch.call(this, url, init);
      };
    }

    // B. Route mapper for mobile standalone pages
    if (typeof document !== 'undefined') {
      document.addEventListener('click', function(e) {
        var link = e.target.closest('a');
        if (!link) return;
        var href = link.getAttribute('href');
        if (!href || href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('http')) return;

        if (isCapacitor) {
          var routeMap = {
            '/': 'mymark.html',
            '/mymark': 'mymark.html',
            '/about_me': 'about_me.html',
            '/about-me': 'about_me.html',
            '/exam': 'exam.html',
            '/student_settings': 'student_settings.html',
            '/student-settings': 'student_settings.html',
            '/login': 'login.html'
          };
          var cleanHref = href.split('?')[0];
          var query = href.includes('?') ? '?' + href.split('?')[1] : '';
          if (routeMap[cleanHref]) {
            e.preventDefault();
            var target = routeMap[cleanHref];
            if (window.location.pathname.endsWith(target) || window.location.href.includes(target)) {
              window.scrollTo({ top: 0, behavior: 'smooth' });
              return;
            }
            window.location.href = target + query;
          }
        }
      }, true);
    }
  })();

  // 4b. Dynamic Multi-School Firebase Config Engine (Student App)
  (function initAlbayanFirebaseConfig() {
    var STORAGE_KEY = 'albayan_custom_firebase_config';
    var DEFAULT_CONFIG = {
      apiKey: 'AIzaSyD3Ny43iSx0-ftK1OmZY5cQIK8rc-wfPwc',
      authDomain: 'bayan-56e77.firebaseapp.com',
      projectId: 'bayan-56e77',
      storageBucket: 'bayan-56e77.firebasestorage.app',
      messagingSenderId: '310709127497',
      appId: '1:310709127497:web:814ade60c1c18ac785f298',
      databaseURL: 'https://bayan-56e77-default-rtdb.asia-southeast1.firebasedatabase.app'
    };

    var PRESERVED_KEYS = {
      albayan_custom_firebase_config: true,
      appTheme: true,
      theme: true,
      appFontFamily: true,
      albayan_default_font_migrated_v2: true,
      appCustomFontData: true,
      appCustomFontFormat: true,
      appCustomFontName: true,
      appCustomFontSize: true
    };

    function normalizeDatabaseUrl(raw) {
      var s = String(raw || '').trim();
      if (!s) return '';
      if (!/^https?:\/\//i.test(s)) {
        s = 'https://' + s;
      }
      s = s.replace(/\/+(?:[a-z0-9_-]+)?\.json(?:\?.*)?$/i, '');
      s = s.replace(/\/+$/, '');
      try {
        var parsed = new URL(s);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
        if (!parsed.hostname || parsed.hostname.indexOf('.') === -1) return '';
        return parsed.origin + (parsed.pathname && parsed.pathname !== '/' ? parsed.pathname.replace(/\/+$/, '') : '');
      } catch (e) {
        return '';
      }
    }

    function deriveProjectIdFromUrl(dbUrl) {
      try {
        var host = new URL(dbUrl).hostname || '';
        if (!host) return '';
        return (host.split('.')[0] || '').replace(/-default-rtdb$/i, '').trim();
      } catch (e) {
        return '';
      }
    }

    function getStoredCustom() {
      try {
        var raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        var parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return null;
        var normUrl = normalizeDatabaseUrl(parsed.databaseURL);
        if (!normUrl) return null;
        return {
          databaseURL: normUrl,
          apiKey: String(parsed.apiKey || '').trim(),
          projectId: String(parsed.projectId || '').trim()
        };
      } catch (e) {
        return null;
      }
    }

    function isCustom() {
      var custom = getStoredCustom();
      return !!(custom && custom.databaseURL && custom.databaseURL !== DEFAULT_CONFIG.databaseURL);
    }

    function getConfig() {
      var custom = getStoredCustom();
      if (!custom || custom.databaseURL === DEFAULT_CONFIG.databaseURL) {
        return Object.assign({}, DEFAULT_CONFIG, {
          apiKey: (custom && custom.apiKey) ? custom.apiKey : DEFAULT_CONFIG.apiKey,
          projectId: (custom && custom.projectId) ? custom.projectId : DEFAULT_CONFIG.projectId
        });
      }
      var pid = custom.projectId || deriveProjectIdFromUrl(custom.databaseURL);
      return {
        apiKey: custom.apiKey || '',
        authDomain: pid ? (pid + '.firebaseapp.com') : '',
        projectId: pid,
        storageBucket: pid ? (pid + '.firebasestorage.app') : '',
        messagingSenderId: '',
        appId: '',
        databaseURL: custom.databaseURL
      };
    }

    function getDatabaseUrl() {
      return getConfig().databaseURL;
    }

    function clearStudentSchoolCache() {
      try {
        var keys = [];
        for (var i = 0; i < localStorage.length; i++) {
          var k = localStorage.key(i);
          if (k && !PRESERVED_KEYS[k]) keys.push(k);
        }
        for (var j = 0; j < keys.length; j++) localStorage.removeItem(keys[j]);
      } catch (e) {}
      try { sessionStorage.clear(); } catch (e) {}
      try {
        if (typeof indexedDB !== 'undefined' && typeof indexedDB.deleteDatabase === 'function') {
          indexedDB.deleteDatabase('AlbayanOfflineDB');
        }
      } catch (e) {}
    }

    function saveConfig(input) {
      var normUrl = normalizeDatabaseUrl(input && input.databaseURL);
      if (!normUrl) {
        return { ok: false, error: 'يرجى إدخال رابط قاعدة بيانات Firebase صحيح.' };
      }
      var prevUrl = getDatabaseUrl();
      var payload = {
        databaseURL: normUrl,
        apiKey: String((input && input.apiKey) || '').trim(),
        projectId: String((input && input.projectId) || '').trim()
      };
      if (normUrl === DEFAULT_CONFIG.databaseURL && !payload.apiKey && !payload.projectId) {
        try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
      } else {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(payload)); } catch (e) {}
      }
      var urlChanged = prevUrl !== normUrl;
      if (urlChanged) clearStudentSchoolCache();
      return { ok: true, urlChanged: urlChanged, config: getConfig() };
    }

    function resetConfig() {
      var prevUrl = getDatabaseUrl();
      try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
      var urlChanged = prevUrl !== DEFAULT_CONFIG.databaseURL;
      if (urlChanged) clearStudentSchoolCache();
      return { ok: true, urlChanged: urlChanged, config: getConfig() };
    }

    async function testConnection(candidateUrl) {
      var normUrl = normalizeDatabaseUrl(candidateUrl || getDatabaseUrl());
      if (!normUrl) {
        return { ok: false, status: 0, message: 'صيغة رابط قاعدة البيانات غير صالحة.' };
      }
      try {
        var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        var tid = ctrl ? setTimeout(function() { ctrl.abort(); }, 5500) : null;
        var res = await fetch(normUrl + '/students.json?shallow=true', {
          signal: ctrl ? ctrl.signal : undefined,
          cache: 'no-store'
        });
        if (tid) clearTimeout(tid);
        if (res.ok) {
          var data = await res.json().catch(function() { return null; });
          var hasStudents = !!(data && typeof data === 'object' && Object.keys(data).length > 0);
          return {
            ok: true,
            status: res.status,
            isEmpty: !hasStudents,
            databaseURL: normUrl,
            message: hasStudents
              ? 'تم الاتصال بنجاح — قاعدة بيانات المدرسة نشطة ومتصلة.'
              : 'تم الاتصال بنجاح — قاعدة البيانات متصلة (لم يُضف طلاب بعد).'
          };
        }
        if (res.status === 401 || res.status === 403) {
          return { ok: false, status: res.status, databaseURL: normUrl, message: 'الرابط موجود لكن قواعد الأمان تمنع القراءة.' };
        }
        if (res.status === 404) {
          return { ok: false, status: res.status, databaseURL: normUrl, message: 'قاعدة البيانات غير موجودة (404).' };
        }
        return { ok: false, status: res.status, databaseURL: normUrl, message: 'تعذّر الاتصال (رمز: ' + res.status + ').' };
      } catch (err) {
        return { ok: false, status: 0, databaseURL: normUrl, message: 'تعذّر الوصول إلى الخادم، تحقق من الاتصال بالإنترنت.' };
      }
    }

    window.AlbayanFirebaseConfig = {
      STORAGE_KEY: STORAGE_KEY,
      getConfig: getConfig,
      getDefaultConfig: function() { return Object.assign({}, DEFAULT_CONFIG); },
      getDatabaseUrl: getDatabaseUrl,
      isCustom: isCustom,
      normalizeDatabaseUrl: normalizeDatabaseUrl,
      saveConfig: saveConfig,
      resetConfig: resetConfig,
      clearStudentSchoolCache: clearStudentSchoolCache,
      testConnection: testConnection
    };
  })();

  // 4c. Student-Only Route & Session Guard
  (function enforceStudentSessionGuard() {
    if (typeof window === 'undefined') return;
    var path = (window.location.pathname || window.location.href || '').toLowerCase();
    var isPublic = path.indexOf('login') !== -1 || path.endsWith('/index.html') || path === '/' || path === '';
    if (isPublic) return;
    try {
      var raw = localStorage.getItem('albayan_logged_user');
      var u = raw ? JSON.parse(raw) : null;
      if (!u || !u.logged_in || (!u.student_name && !u.username) || (u.role && u.role !== 'student')) {
        window.location.replace('login.html');
      }
    } catch (e) {
      window.location.replace('login.html');
    }
  })();

  // 5. Intelligent Mobile Hardware & Gesture Back Button Handling (Student App Only)
  window.albayanHandleBack = function() {
    try {
      var modalSelectors = [
        '#answersBreakdownModal',
        '#wrongAnswersModal',
        '#preSubmitModal',
        '#diagnosticsModal',
        '#duplicateSessionModal',
        '#floatingAuthModal',
        '#loginFbModal',
        '.albayan-dialog-overlay.active',
        '.portal-modal-overlay[style*="display: flex"]',
        '.presubmit-modal-overlay.active',
        '.review-modal-overlay.active',
        '.security-modal-overlay.active'
      ];

      for (var i = 0; i < modalSelectors.length; i++) {
        var elements = document.querySelectorAll(modalSelectors[i]);
        for (var j = elements.length - 1; j >= 0; j--) {
          var el = elements[j];
          var computed = window.getComputedStyle ? window.getComputedStyle(el).display : el.style.display;
          if (el && computed !== 'none') {
            el.classList.remove('show', 'active', 'open');
            if (el.id !== 'floatingAuthModal' && el.id !== 'loginFbModal' && el.style) {
              el.style.display = 'none';
            }
            if (el.id === 'floatingAuthModal' || el.id === 'loginFbModal') {
              el.style.display = 'none';
            }
            return true;
          }
        }
      }

      var path = (window.location.pathname || '').toLowerCase();
      var isRoot = path.endsWith('mymark.html') ||
                   path.endsWith('login.html') ||
                   path.endsWith('/index.html') ||
                   path === '/' ||
                   path === '';

      if (!isRoot) {
        if (window.history.length > 1) {
          window.history.back();
          return true;
        } else {
          window.location.href = 'mymark.html';
          return true;
        }
      }

      return false;
    } catch(err) {
      console.warn("albayanHandleBack error:", err);
      return false;
    }
  };

  // Cordova / Capacitor event listener
  if (typeof document !== 'undefined') {
    document.addEventListener('backbutton', function(e) {
      if (window.albayanHandleBack && window.albayanHandleBack()) {
        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
      }
    }, false);
  }

  // 6. Universal Clean Logout Handler
  window.albayanLogout = async function() {
    try {
      localStorage.removeItem('albayan_logged_user');
      localStorage.removeItem('albayan_saved_token');
      sessionStorage.clear();
    } catch(e) {}

    var isCap = window.IS_CAPACITOR_APP || 
                window.location.protocol === 'file:' || 
                window.location.origin.includes('capacitor://') || 
                (window.location.hostname === 'localhost' && (!window.location.port || window.location.port === '80'));

    if (!isCap) {
      try {
        await fetch('/api/logout', { method: 'POST' });
      } catch(e) {}
    }

    window.location.href = isCap ? 'login.html?logout=1' : '/login?logout=1';
  };
  window.logout = window.albayanLogout;
  window.confirmLogout = window.albayanLogout;
})();

