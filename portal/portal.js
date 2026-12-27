"use strict";
(function () {
  var authToken = null;
  var currentUser = null;
  var setupMode = false;
  var activeTab = "overview";
  var activeRoleWs = "";
  var workspaceState = null;
  var envManaged = false;

  var WORKSPACE_ROLE_OPTIONS = [
    ["admin", "Admin"],
    ["ceo", "CEO & CTO"],
    ["coo", "COO"],
    ["cfo", "CFO"],
    ["ciso", "Comms & CISO"],
    ["cpo", "CPO"],
    ["cmo", "CMO"],
    ["chro", "CHRO"],
    ["general", "Team"]
  ];

  var BOARD_DIRECTORY = [
    { tier: "Tier 01", name: "Mr. Sarverun Simeon Tertese", role: "Chief Executive Officer & Chief Technology Officer (CEO & CTO)", slug: "director-simeon-sarverun" },
    { tier: "Tier 02", name: "Mr. Ishaq Muhammad Idris", role: "Chief Operating Officer (COO)", slug: "director-ishaq-muhammad-idris" },
    { tier: "Tier 03", name: "Miss. Simon Nancy Mshellia", role: "Chief Financial Officer (CFO)", slug: "director-simon-nancy-mshellia" },
    { tier: "Tier 03", name: "Mr. Abubakar M. Sadiq", role: "Chief Communications Officer & Chief Information Security Officer (CISO)", slug: "director-abubakar-m-sadiq" },
    { tier: "Tier 03", name: "Miss. Abel Priscilla", role: "Chief Project Officer (CPO)", slug: "director-abel-priscilla" },
    { tier: "Tier 03", name: "Mr. Ahmad Abdullahi", role: "Chief Marketing Officer (CMO)", slug: "director-ahmad-abdullahi" },
    { tier: "Tier 03", name: "Mr. Ishaya Hakuri", role: "Chief Human Resources Officer (CHRO)", slug: "director-ishaya-hakuri" }
  ];

  var authView = document.getElementById("auth-view");
  var workspaceView = document.getElementById("workspace-view");
  var authForm = document.getElementById("auth-form");
  var authKicker = document.getElementById("auth-kicker");
  var authTitle = document.getElementById("auth-title");
  var authSubtitle = document.getElementById("auth-subtitle");
  var authAlert = document.getElementById("auth-alert");
  var setupNameWrap = document.getElementById("setup-name-wrap");
  var authDisplayName = document.getElementById("auth-display-name");
  var authUsername = document.getElementById("auth-username");
  var authPassword = document.getElementById("auth-password");
  var authConfirm = document.getElementById("auth-confirm");
  var confirmWrap = document.getElementById("confirm-wrap");
  var authSubmit = document.getElementById("auth-submit");
  var userBadge = document.getElementById("user-badge");
  var logoutBtn = document.getElementById("logout-btn");
  var tabFinanceBtn = document.getElementById("tab-finance-btn");
  var tabWorkspaceBtn = document.getElementById("tab-workspace-btn");
  var tabUsersBtn = document.getElementById("tab-users-btn");
  var requestsBadge = document.getElementById("requests-badge");
  var productShareCompose = document.getElementById("product-share-compose");
  var productShareForm = document.getElementById("product-share-form");
  var financeFilters = { type: "all", category: "all", status: "all", query: "" };
  var customerFilters = { status: "all", product: "all", query: "" };
  var requestFilters = { scope: "all", role: "all", query: "" };
  var prefillRequestCustomer = "";
  var wsError = document.getElementById("ws-error");
  var wsNotice = document.getElementById("ws-notice");
  var refreshBtn = document.getElementById("refresh-btn");
  var resetBtn = document.getElementById("reset-btn");
  var noticeComposePanel = document.getElementById("notice-compose-panel");
  var noticeForm = document.getElementById("notice-form");
  var apkUploadPanel = document.getElementById("apk-upload-panel");
  var apkUploadForm = document.getElementById("apk-upload-form");
  var apkUploadBtn = document.getElementById("apk-upload-btn");
  var apkAppSelect = document.getElementById("apk-app-id");
  var apkCustomFields = document.getElementById("apk-custom-fields");
  var apkCustomName = document.getElementById("apk-custom-name");
  var createUserForm = document.getElementById("create-user-form");

  function setHidden(el, hide) {
    if (!el) { return; }
    if (hide) { el.classList.add("hidden"); } else { el.classList.remove("hidden"); }
  }

  function showAuthError(msg) {
    authAlert.textContent = msg;
    setHidden(authAlert, !msg);
  }

  var toastRegion = document.getElementById("portal-toast-region");
  var confirmOverlay = document.getElementById("confirm-dialog-overlay");
  var confirmTitleEl = document.getElementById("confirm-dialog-title");
  var confirmMsgEl = document.getElementById("confirm-dialog-message");
  var confirmCancelBtn = document.getElementById("confirm-dialog-cancel");
  var confirmOkBtn = document.getElementById("confirm-dialog-ok");
  var confirmCallback = null;
  var confirmLastFocus = null;

  function showToast(msg, kind) {
    if (!toastRegion || !msg) { return; }
    var item = document.createElement("div");
    item.className = "toast-item " + (kind === "error" ? "is-error" : "is-ok");
    item.setAttribute("role", kind === "error" ? "alert" : "status");
    var txt = document.createElement("span");
    txt.textContent = String(msg);
    var close = document.createElement("button");
    close.type = "button";
    close.className = "toast-close";
    close.setAttribute("aria-label", "Dismiss notification");
    close.textContent = "×";
    var timer = null;
    function dismiss() {
      if (timer) { window.clearTimeout(timer); timer = null; }
      if (item.parentNode) { item.parentNode.removeChild(item); }
    }
    close.addEventListener("click", dismiss);
    item.appendChild(txt);
    item.appendChild(close);
    while (toastRegion.children.length >= 4) {
      toastRegion.removeChild(toastRegion.firstChild);
    }
    toastRegion.appendChild(item);
    timer = window.setTimeout(dismiss, kind === "error" ? 6000 : 4000);
  }

  function closeConfirmDialog() {
    if (!confirmOverlay) { return; }
    confirmOverlay.classList.add("hidden");
    confirmCallback = null;
    if (confirmLastFocus && typeof confirmLastFocus.focus === "function") {
      try { confirmLastFocus.focus(); } catch (e) {}
    }
    confirmLastFocus = null;
  }

  function openConfirmDialog(opts) {
    var cfg = opts || {};
    if (!confirmOverlay || !confirmTitleEl || !confirmMsgEl || !confirmOkBtn) {
      if (typeof cfg.onConfirm === "function") { cfg.onConfirm(); }
      return;
    }
    confirmLastFocus = document.activeElement;
    confirmTitleEl.textContent = cfg.title || "Confirm action";
    confirmMsgEl.textContent = cfg.message || "Are you sure you want to continue?";
    confirmOkBtn.textContent = cfg.confirmLabel || "Confirm";
    confirmOkBtn.className = "portal-btn " + (cfg.danger === false ? "portal-btn-primary" : "portal-btn-danger");
    confirmCallback = typeof cfg.onConfirm === "function" ? cfg.onConfirm : null;
    confirmOverlay.classList.remove("hidden");
    if (confirmCancelBtn) { confirmCancelBtn.focus(); }
  }

  if (confirmCancelBtn) {
    confirmCancelBtn.addEventListener("click", closeConfirmDialog);
  }
  if (confirmOkBtn) {
    confirmOkBtn.addEventListener("click", function () {
      var cb = confirmCallback;
      closeConfirmDialog();
      if (cb) { cb(); }
    });
  }
  if (confirmOverlay) {
    confirmOverlay.addEventListener("click", function (event) {
      if (event.target === confirmOverlay) { closeConfirmDialog(); }
    });
  }

  function closePrintOverlay() {
    var overlay = document.getElementById("print-doc-overlay");
    if (!overlay) { return; }
    overlay.classList.add("hidden");
    overlay.textContent = "";
  }

  (function bindOverlayShortcuts() {
    var pOverlay = document.getElementById("print-doc-overlay");
    if (pOverlay) {
      pOverlay.addEventListener("click", function (event) {
        if (event.target === pOverlay) { closePrintOverlay(); }
      });
    }
    document.addEventListener("keydown", function (event) {
      if (event.key !== "Escape") { return; }
      if (confirmOverlay && !confirmOverlay.classList.contains("hidden")) {
        closeConfirmDialog();
        return;
      }
      var ov = document.getElementById("print-doc-overlay");
      if (ov && !ov.classList.contains("hidden")) {
        closePrintOverlay();
      }
    });
  }());

  function setButtonBusy(btn, busy, busyText) {
    if (!btn) { return; }
    if (busy) {
      if (!btn.dataset.origText) { btn.dataset.origText = btn.textContent; }
      btn.disabled = true;
      btn.classList.add("is-busy");
      if (busyText) { btn.textContent = busyText; }
    } else {
      btn.disabled = false;
      btn.classList.remove("is-busy");
      if (btn.dataset.origText) { btn.textContent = btn.dataset.origText; }
    }
  }

  function renderSkeleton(container, title, subtitle) {
    if (!container) { return; }
    container.textContent = "";
    var panel = document.createElement("section");
    panel.className = "portal-panel";
    var head = document.createElement("div");
    head.className = "panel-head";
    var h2 = document.createElement("h2");
    h2.textContent = title || "Loading";
    head.appendChild(h2);
    if (subtitle) {
      var sp = document.createElement("span");
      sp.textContent = subtitle;
      head.appendChild(sp);
    }
    panel.appendChild(head);
    var stack = document.createElement("div");
    stack.className = "skeleton-stack";
    stack.setAttribute("aria-busy", "true");
    ["is-lg", "is-md", "is-md", ""].forEach(function (cls) {
      var b = document.createElement("div");
      b.className = "skeleton-block" + (cls ? " " + cls : "");
      stack.appendChild(b);
    });
    panel.appendChild(stack);
    container.appendChild(panel);
  }

  function scorePassword(pw) {
    var s = String(pw || "");
    if (!s.length) { return { cls: "", pct: 0, text: "" }; }
    var pts = 0;
    if (s.length >= 8) { pts += 1; }
    if (s.length >= 12) { pts += 1; }
    if (/[a-z]/.test(s) && /[A-Z]/.test(s)) { pts += 1; }
    if (/\d/.test(s)) { pts += 1; }
    if (/[^A-Za-z0-9]/.test(s)) { pts += 1; }
    if (s.length < 8 || pts <= 1) { return { cls: "is-weak", pct: 25, text: "Weak — use at least 8 characters with mixed types" }; }
    if (pts === 2) { return { cls: "is-fair", pct: 50, text: "Fair — add uppercase, numbers, or symbols" }; }
    if (pts === 3 || pts === 4) { return { cls: "is-good", pct: 75, text: "Good password strength" }; }
    return { cls: "is-strong", pct: 100, text: "Strong password" };
  }

  function updatePasswordStrength(inputEl, meterEl, enabled) {
    if (!inputEl || !meterEl) { return; }
    if (!enabled || !inputEl.value) {
      meterEl.classList.add("hidden");
      meterEl.className = "pw-strength hidden";
      return;
    }
    var res = scorePassword(inputEl.value);
    meterEl.className = "pw-strength " + res.cls;
    var bar = meterEl.querySelector(".pw-strength-bar");
    var lbl = meterEl.querySelector(".pw-strength-label");
    if (bar) { bar.style.width = res.pct + "%"; }
    if (lbl) { lbl.textContent = res.text; }
  }

  document.querySelectorAll("[data-toggle-pw]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var targetId = btn.getAttribute("data-toggle-pw");
      var inp = targetId ? document.getElementById(targetId) : null;
      if (!inp) { return; }
      var show = inp.type === "password";
      inp.type = show ? "text" : "password";
      btn.textContent = show ? "Hide" : "Show";
      btn.setAttribute("aria-label", show ? "Hide password" : "Show password");
      btn.setAttribute("aria-pressed", show ? "true" : "false");
    });
  });

  var setupPwMeter = document.getElementById("setup-pw-strength");
  var newUserPwInput = document.getElementById("new-user-password");
  var newUserPwMeter = document.getElementById("new-user-pw-strength");
  if (authPassword && setupPwMeter) {
    authPassword.addEventListener("input", function () {
      updatePasswordStrength(authPassword, setupPwMeter, setupMode);
    });
  }
  if (newUserPwInput && newUserPwMeter) {
    newUserPwInput.addEventListener("input", function () {
      updatePasswordStrength(newUserPwInput, newUserPwMeter, true);
    });
  }

  function showWorkspaceMessage(errorMsg, okMsg) {
    wsError.textContent = errorMsg || "";
    setHidden(wsError, !errorMsg);
    wsNotice.textContent = okMsg || "";
    setHidden(wsNotice, !okMsg);
    if (errorMsg) { showToast(errorMsg, "error"); }
    else if (okMsg) { showToast(okMsg, "ok"); }
  }

  var standaloneWs = typeof window.SILABS_STANDALONE_WORKSPACE === "string" ? window.SILABS_STANDALONE_WORKSPACE : "";
  var prefillQuoteCustomer = null;
  var auditFilterQuery = "";
  var billingState = { documents: [], billingSettings: null, customers: [] };
  var WORKSPACE_FOLDER_META = {
    admin: { short: "Admin", title: "System Administrator", desc: "Users, APK releases, backups & audit logs" },
    ceo: { short: "CEO & CTO", title: "Executive & Engineering", desc: "Architecture roadmap, R&D & company KPIs" },
    coo: { short: "COO", title: "Operations & SOPs", desc: "Daily runbooks, vendor SLAs & delivery" },
    cfo: { short: "CFO", title: "Financial Management", desc: "Budgets, ledger, quotes, invoices & receipts" },
    ciso: { short: "Comms & CISO", title: "Security & Compliance", desc: "Audits, NDPR register & communications" },
    cpo: { short: "CPO", title: "Project Delivery", desc: "Milestones, sprints & client rollouts" },
    cmo: { short: "CMO", title: "Marketing & Pipeline", desc: "Leads, deals, campaigns & outreach" },
    chro: { short: "CHRO", title: "People & HR", desc: "Staff roster, onboarding & leave" }
  };

  function apiFetch(url, options) {
    var opts = options || {};
    var headers = Object.assign({ "X-Requested-With": "SilabsWorkspace" }, opts.headers || {});
    if (authToken) {
      headers.Authorization = "Bearer " + authToken;
    }
    return fetch(url, Object.assign({ credentials: "same-origin" }, opts, { headers: headers })).then(function (res) {
      if (res.status === 401 && (authToken || currentUser)) {
        signOutLocal("Session expired. Please sign in again.");
      }
      return res;
    });
  }

  function setAuthMode(isSetup, defaultUser) {
    setupMode = isSetup;
    if (isSetup) {
      authKicker.textContent = "FIRST-TIME SETUP";
      authTitle.textContent = "Create Workspace Admin";
      authSubtitle.textContent = "No administrator account exists yet. Create your primary admin login to unlock Silabs Workspace.";
      setHidden(setupNameWrap, false);
      authDisplayName.required = true;
      authPassword.minLength = 8;
      authPassword.autocomplete = "new-password";
      authPassword.placeholder = "Minimum 8 characters";
      authConfirm.required = true;
      setHidden(confirmWrap, false);
      authSubmit.textContent = "Create Admin & Enter Workspace →";
      updatePasswordStrength(authPassword, setupPwMeter, true);
    } else {
      authKicker.textContent = "SILABS WORKSPACE";
      authTitle.textContent = "Sign in to Silabs Workspace";
      authSubtitle.textContent = "Authorized team access for website analytics, director card sharing links, internal notices, and user administration.";
      setHidden(setupNameWrap, true);
      authDisplayName.required = false;
      authPassword.minLength = 1;
      authPassword.autocomplete = "current-password";
      authPassword.placeholder = "Enter password";
      authConfirm.required = false;
      setHidden(confirmWrap, true);
      authSubmit.textContent = "Enter Silabs Workspace →";
      updatePasswordStrength(authPassword, setupPwMeter, false);
    }
    if (defaultUser && !authUsername.value) {
      authUsername.value = defaultUser;
    }
  }

  function signOutLocal(reason) {
    authToken = null;
    currentUser = null;
    activeTab = "overview";
    activeRoleWs = "";
    workspaceState = null;
    prefillQuoteCustomer = null;
    prefillRequestCustomer = "";
    auditFilterQuery = "";
    billingState = { documents: [], billingSettings: null, customers: [] };
    closePrintOverlay();
    closeConfirmDialog();
    if (authPassword) { authPassword.value = ""; authPassword.type = "password"; }
    if (authConfirm) { authConfirm.value = ""; }
    if (newUserPwInput) { newUserPwInput.value = ""; newUserPwInput.type = "password"; }
    updatePasswordStrength(authPassword, setupPwMeter, false);
    updatePasswordStrength(newUserPwInput, newUserPwMeter, false);
    ["panel-finance", "panel-workspace", "panel-customers", "panel-requests"].forEach(function (id) {
      var node = document.getElementById(id);
      if (node) { node.textContent = ""; }
    });
    var usersWrap = document.getElementById("users-table-wrap");
    if (usersWrap) { usersWrap.textContent = ""; }
    setHidden(workspaceView, true);
    setHidden(logoutBtn, true);
    setHidden(userBadge, true);
    setHidden(authView, false);
    showWorkspaceMessage("", "");
    showAuthError(reason || "");
  }

  function performLogout() {
    fetch("/api/portal/logout", {
      method: "POST",
      credentials: "same-origin",
      headers: { "X-Requested-With": "SilabsWorkspace" }
    }).catch(function () {}).finally(function () {
      signOutLocal("");
    });
  }

  function hasFinanceAccess(user) {
    if (!user) { return false; }
    var wsRole = user.workspaceRole || (user.role === "admin" ? "admin" : "general");
    return user.role === "admin" || wsRole === "cfo" || wsRole === "ceo";
  }

  function switchTab(tab) {
    if (tab === "users" && (!currentUser || currentUser.role !== "admin")) {
      tab = "overview";
    }
    if (tab === "finance" && !hasFinanceAccess(currentUser)) {
      tab = "overview";
    }
    if (tab === "workspace" && (!currentUser || ((currentUser.workspaceRole || "general") === "general" && currentUser.role !== "admin"))) {
      tab = "overview";
    }
    activeTab = tab;
    document.querySelectorAll(".workspace-tab").forEach(function (btn) {
      if (btn.getAttribute("data-tab") === tab) {
        btn.classList.add("is-active");
      } else {
        btn.classList.remove("is-active");
      }
    });
    ["overview", "finance", "workspace", "customers", "requests", "directory", "notices", "apks", "users"].forEach(function (name) {
      setHidden(document.getElementById("panel-" + name), name !== tab);
    });
    if (tab === "overview") { loadAnalytics(); }
    if (tab === "finance") { loadFinancialWorkspace(); }
    if (tab === "workspace") { loadRoleWorkspace(); }
    if (tab === "customers") { loadCustomers(); }
    if (tab === "requests") { loadRequests(); }
    if (tab === "directory") { renderDirectory(); loadProductShares(); }
    if (tab === "notices") { loadNotices(); }
    if (tab === "apks") { loadApks(); }
    if (tab === "users") { loadUsers(); }
  }

  function renderMetricList(containerId, map, emptyMsg) {
    var container = document.getElementById(containerId);
    container.textContent = "";
    var entries = Object.keys(map || {}).map(function (key) {
      return [key, Number(map[key] || 0)];
    }).sort(function (a, b) {
      return b[1] - a[1];
    }).slice(0, 8);

    if (!entries.length) {
      var p = document.createElement("p");
      p.className = "portal-empty";
      p.textContent = emptyMsg;
      container.appendChild(p);
      return;
    }

    var ul = document.createElement("ul");
    ul.className = "metric-list";
    entries.forEach(function (pair) {
      var li = document.createElement("li");
      var span = document.createElement("span");
      span.textContent = pair[0];
      var strong = document.createElement("strong");
      strong.textContent = String(pair[1]);
      li.appendChild(span);
      li.appendChild(strong);
      ul.appendChild(li);
    });
    container.appendChild(ul);
  }

  function renderSources(referrers, devices) {
    var container = document.getElementById("list-sources");
    container.textContent = "";
    var items = [];
    Object.keys(referrers || {}).sort(function (a, b) {
      return (referrers[b] || 0) - (referrers[a] || 0);
    }).slice(0, 5).forEach(function (k) {
      items.push(["Source: " + k, Number(referrers[k] || 0)]);
    });
    Object.keys(devices || {}).sort(function (a, b) {
      return (devices[b] || 0) - (devices[a] || 0);
    }).slice(0, 5).forEach(function (k) {
      items.push(["Device: " + k, Number(devices[k] || 0)]);
    });

    if (!items.length) {
      var p = document.createElement("p");
      p.className = "portal-empty";
      p.textContent = "No visit source data recorded yet.";
      container.appendChild(p);
      return;
    }

    var ul = document.createElement("ul");
    ul.className = "metric-list";
    items.forEach(function (pair) {
      var li = document.createElement("li");
      var span = document.createElement("span");
      span.textContent = pair[0];
      var strong = document.createElement("strong");
      strong.textContent = String(pair[1]);
      li.appendChild(span);
      li.appendChild(strong);
      ul.appendChild(li);
    });
    container.appendChild(ul);
  }

  function renderChart(days14) {
    var chart = document.getElementById("chart-bars");
    chart.textContent = "";
    var maxVal = 1;
    days14.forEach(function (d) {
      if (d.views > maxVal) { maxVal = d.views; }
    });

    days14.forEach(function (d) {
      var col = document.createElement("div");
      col.className = "chart-col";
      col.title = d.date + ": " + d.views + " views";

      var track = document.createElement("div");
      track.className = "chart-track";
      var fill = document.createElement("div");
      fill.className = "chart-fill";
      var pct = d.views > 0 ? Math.max(6, Math.round((d.views / maxVal) * 100)) : 3;
      fill.style.height = pct + "%";
      track.appendChild(fill);

      var b = document.createElement("b");
      b.textContent = String(d.views);
      var small = document.createElement("small");
      small.textContent = d.date.slice(5);

      col.appendChild(track);
      col.appendChild(b);
      col.appendChild(small);
      chart.appendChild(col);
    });
  }

  function renderRecent(recent) {
    var wrap = document.getElementById("recent-wrap");
    wrap.textContent = "";
    var rows = (recent || []).slice(0, 15);
    if (!rows.length) {
      var p = document.createElement("p");
      p.className = "portal-empty";
      p.textContent = "Activity will appear here as visitors browse silabs.com.ng, share director cards, or start enquiries.";
      wrap.appendChild(p);
      return;
    }

    var holder = document.createElement("div");
    holder.className = "table-wrap";
    var table = document.createElement("table");
    table.className = "portal-table";

    var thead = document.createElement("thead");
    var headRow = document.createElement("tr");
    ["Event", "Target / Label", "Device", "Source", "Time (UTC)"].forEach(function (h) {
      var th = document.createElement("th");
      th.textContent = h;
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);

    var tbody = document.createElement("tbody");
    rows.forEach(function (row) {
      var tr = document.createElement("tr");

      var tdEvent = document.createElement("td");
      var pill = document.createElement("span");
      pill.className = "event-pill";
      pill.textContent = row.type || "";
      tdEvent.appendChild(pill);

      var tdLabel = document.createElement("td");
      tdLabel.textContent = row.label || "";
      var tdDevice = document.createElement("td");
      tdDevice.textContent = row.device || "";
      var tdRef = document.createElement("td");
      tdRef.textContent = row.referrer || "";
      var tdTime = document.createElement("td");
      tdTime.textContent = String(row.timestamp || "").slice(0, 19);

      tr.appendChild(tdEvent);
      tr.appendChild(tdLabel);
      tr.appendChild(tdDevice);
      tr.appendChild(tdRef);
      tr.appendChild(tdTime);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    holder.appendChild(table);
    wrap.appendChild(holder);
  }

  function loadAnalytics() {
    return apiFetch("/api/portal/analytics").then(function (res) {
      if (!res.ok) { return null; }
      return res.json();
    }).then(function (data) {
      if (!data) { return; }
      var totals = data.totals || {};
      var views = Number(totals.page_view || 0);
      var shares = Number(totals.director_share || 0);
      var wa = Number(totals.enquiry_whatsapp || 0);
      var email = Number(totals.enquiry_email || 0);
      var products = Number(totals.product_click || 0);

      document.getElementById("kpi-views").textContent = String(views);
      document.getElementById("kpi-views-7").textContent = String(data.views7 || 0) + " in the last 7 days";
      document.getElementById("kpi-shares").textContent = String(shares);
      document.getElementById("kpi-enquiries").textContent = String(wa + email);
      document.getElementById("kpi-enquiry-split").textContent = wa + " WhatsApp · " + email + " Email";
      document.getElementById("kpi-products").textContent = String(products);
      document.getElementById("updated-at").textContent = "Updated " + (data.updatedAt || "");

      renderChart(data.days14 || []);
      renderMetricList("list-directors", data.directors, "No director card share events recorded yet.");
      renderMetricList("list-products", data.products, "No product or partner clicks recorded yet.");
      renderMetricList("list-services", data.services, "No enquiry drafts recorded yet.");
      renderSources(data.referrers, data.devices);
      renderRecent(data.recent);
    });
  }

  function renderDirectory() {
    var grid = document.getElementById("directory-grid");
    grid.textContent = "";
    BOARD_DIRECTORY.forEach(function (dir) {
      var cardUrl = "https://silabs.com.ng/#" + dir.slug;
      var article = document.createElement("article");
      article.className = "dir-item";

      var top = document.createElement("div");
      top.className = "dir-item-top";
      var tier = document.createElement("span");
      tier.className = "event-pill";
      tier.textContent = dir.tier;
      top.appendChild(tier);

      var h3 = document.createElement("h3");
      h3.textContent = dir.name;

      var role = document.createElement("p");
      role.textContent = dir.role;

      var urlBox = document.createElement("div");
      urlBox.className = "dir-url";
      urlBox.textContent = cardUrl;

      var actions = document.createElement("div");
      actions.className = "dir-actions";

      var copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "portal-btn portal-btn-light portal-btn-sm";
      copyBtn.textContent = "Copy link";
      copyBtn.addEventListener("click", function () {
        if (window.navigator && window.navigator.clipboard) {
          window.navigator.clipboard.writeText(cardUrl).then(function () {
            copyBtn.textContent = "Copied!";
            window.setTimeout(function () { copyBtn.textContent = "Copy link"; }, 1800);
          }).catch(function () {});
        }
      });

      var openLink = document.createElement("a");
      openLink.className = "portal-btn portal-btn-light portal-btn-sm";
      openLink.href = "/#" + dir.slug;
      openLink.textContent = "Open card ↗";

      actions.appendChild(copyBtn);
      actions.appendChild(openLink);
      article.appendChild(top);
      article.appendChild(h3);
      article.appendChild(role);
      article.appendChild(urlBox);
      article.appendChild(actions);
      grid.appendChild(article);
    });
  }

  function isSafeHref(url) {
    var raw = String(url || "").trim();
    return /^https?:\/\//i.test(raw) || raw.indexOf("/#") === 0 || raw.indexOf("/portal/download.php?app=") === 0;
  }

  function roleShortLabel(roleKey) {
    var found = WORKSPACE_ROLE_OPTIONS.filter(function (pair) { return pair[0] === roleKey; })[0];
    return found ? found[1] : String(roleKey || "Team").toUpperCase();
  }

  function loadProductShares() {
    var grid = document.getElementById("product-shares-grid");
    var kpis = document.getElementById("product-shares-kpis");
    if (!grid || !kpis) { return Promise.resolve(); }
    return apiFetch("/api/portal/product-shares").then(function (res) {
      if (!res.ok) { return null; }
      return res.json();
    }).then(function (data) {
      if (!data || !Array.isArray(data.products)) { return; }
      var products = data.products;
      var canEdit = currentUser && (currentUser.role === "admin" || currentUser.role === "editor");
      setHidden(productShareCompose, !canEdit);

      var activeCount = products.filter(function (p) { return p.shareEnabled !== false; }).length;
      var totalShares = products.reduce(function (acc, p) { return acc + Number(p.shareCount || 0); }, 0);
      var totalClicks = products.reduce(function (acc, p) { return acc + Number(p.clickCount || 0); }, 0);

      kpis.textContent = "";
      [
        { title: "Shareable Products", value: String(products.length), sub: "Built-in, custom & APK releases" },
        { title: "Active Share Links", value: String(activeCount), sub: (products.length - activeCount) + " paused on public site" },
        { title: "Total Product Shares", value: String(totalShares), sub: "Direct share button actions" },
        { title: "Total Product Clicks", value: String(totalClicks), sub: "Outbound & APK download clicks" }
      ].forEach(function (c) {
        var card = el("article", "kpi-card");
        card.appendChild(el("span", "", c.title));
        card.appendChild(el("strong", "", c.value));
        card.appendChild(el("small", "", c.sub));
        kpis.appendChild(card);
      });

      grid.textContent = "";
      products.forEach(function (p) {
        var shareUrl = p.shareUrl || ("https://silabs.com.ng/#product-" + p.slug);
        var enabled = p.shareEnabled !== false;
        var card = el("article", "share-card");

        var head = el("div", "share-card-head");
        var left = el("div");
        left.appendChild(el("h3", "", p.name || p.slug));
        var kindLabel = p.fromApk ? "Android APK Release" : (p.isBuiltin ? "Core Product" : "Custom Share Link");
        left.appendChild(el("div", "share-card-meta", (p.category || "Product") + " · " + kindLabel));
        var stText = el("span", "share-status-text " + (enabled ? "is-active-state" : "is-paused-state"), enabled ? "● Sharing Active" : "○ Paused");
        head.appendChild(left);
        head.appendChild(stText);
        card.appendChild(head);

        card.appendChild(el("div", "share-card-stats", "Shares: " + Number(p.shareCount || 0) + "  ·  Clicks: " + Number(p.clickCount || 0) + "  ·  Slug: #product-" + p.slug));

        var urlBox = el("div", "dir-url", shareUrl);
        card.appendChild(urlBox);

        var actions = el("div", "dir-actions");
        actions.appendChild(makeCopyButton("Copy share link", shareUrl));
        if (isSafeHref(p.targetUrl)) {
          var visitLink = el("a", "portal-btn portal-btn-light portal-btn-sm", "Open target ↗");
          visitLink.href = p.targetUrl;
          visitLink.target = "_blank";
          visitLink.rel = "noopener noreferrer";
          actions.appendChild(visitLink);
        }
        var previewCard = el("a", "portal-btn portal-btn-light portal-btn-sm", "View on site ↗");
        previewCard.href = "/#product-" + p.slug;
        actions.appendChild(previewCard);
        card.appendChild(actions);

        if (canEdit && !p.fromApk) {
          var editWrap = el("div", "share-edit-form");
          var pitchIn = el("input", "share-input");
          pitchIn.type = "text";
          pitchIn.maxLength = 200;
          pitchIn.value = p.sharePitch || "";
          pitchIn.placeholder = "Share pitch message...";
          pitchIn.setAttribute("aria-label", "Share pitch for " + (p.name || p.slug));

          var targetIn = el("input", "share-input");
          targetIn.type = "url";
          targetIn.maxLength = 240;
          targetIn.value = p.targetUrl || "";
          targetIn.placeholder = "https://...";
          targetIn.setAttribute("aria-label", "Target URL for " + (p.name || p.slug));

          var ctrlRow = el("div", "dir-actions");
          var stateSel = el("select", "inline-select");
          [["1", "Sharing Active"], ["0", "Paused"]].forEach(function (pair) {
            var opt = el("option", "", pair[1]);
            opt.value = pair[0];
            if ((enabled ? "1" : "0") === pair[0]) { opt.selected = true; }
            stateSel.appendChild(opt);
          });

          var saveBtn = el("button", "portal-btn portal-btn-light portal-btn-sm", "Save");
          saveBtn.type = "button";
          saveBtn.addEventListener("click", function () {
            showWorkspaceMessage("", "");
            apiFetch("/api/portal/product-shares/" + encodeURIComponent(p.id), {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                shareEnabled: stateSel.value === "1",
                sharePitch: pitchIn.value.trim(),
                targetUrl: targetIn.value.trim()
              })
            }).then(function (res) {
              return res.json().then(function (json) { return { ok: res.ok, json: json }; });
            }).then(function (result) {
              if (!result.ok) {
                showWorkspaceMessage(result.json.error || "Could not update product share settings.", "");
                return;
              }
              showWorkspaceMessage("", (p.name || "Product") + " share settings saved.");
              loadProductShares();
            });
          });

          ctrlRow.appendChild(stateSel);
          ctrlRow.appendChild(saveBtn);

          if (!p.isBuiltin) {
            var delBtn = el("button", "portal-btn portal-btn-danger portal-btn-sm", "Delete");
            delBtn.type = "button";
            delBtn.addEventListener("click", function () {
              openConfirmDialog({
                title: "Delete product share link?",
                message: "Remove the custom shareable link for " + (p.name || "this product") + " from the workspace directory?",
                confirmLabel: "Delete link",
                onConfirm: function () {
                  apiFetch("/api/portal/product-shares/" + encodeURIComponent(p.id), {
                    method: "DELETE"
                  }).then(function (res) {
                    return res.json().then(function (json) { return { ok: res.ok, json: json }; });
                  }).then(function (result) {
                    if (!result.ok) {
                      showWorkspaceMessage(result.json.error || "Could not delete share link.", "");
                      return;
                    }
                    showWorkspaceMessage("", "Custom product share link removed.");
                    loadProductShares();
                  });
                }
              });
            });
            ctrlRow.appendChild(delBtn);
          }

          editWrap.appendChild(pitchIn);
          editWrap.appendChild(targetIn);
          editWrap.appendChild(ctrlRow);
          card.appendChild(editWrap);
        } else if (p.fromApk) {
          card.appendChild(el("div", "notice-meta", "Managed automatically from Mobile APKs tab."));
        }

        grid.appendChild(card);
      });
    });
  }

  function exportCustomersCsv(rows) {
    var lines = [["Organization", "Contact", "Email", "Phone", "Product", "Status", "Owner_Role", "Account_Value_NGN", "Notes"].join(",")];
    rows.forEach(function (c) {
      lines.push([
        csvCell(c.name || ""),
        csvCell(c.contactName || ""),
        csvCell(c.email || ""),
        csvCell(c.phone || ""),
        csvCell(c.product || ""),
        csvCell(c.status || ""),
        csvCell(roleShortLabel(c.ownerRole)),
        String(Math.round(Number(c.accountValue || 0))),
        csvCell(c.notes || "")
      ].join(","));
    });
    var blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "silabs-customers-" + new Date().toISOString().slice(0, 10) + ".csv";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showWorkspaceMessage("", "Customer directory CSV exported.");
  }

  function renderCustomersView(container, customers) {
    container.textContent = "";
    var canEdit = currentUser && (currentUser.role === "admin" || currentUser.role === "editor");

    var top = el("div", "portal-dash-top");
    var topLeft = el("div");
    topLeft.appendChild(el("span", "portal-kicker", "CUSTOMER ACCOUNTS"));
    topLeft.appendChild(el("h1", "", "Customers & Client Directory"));
    var subP = el("p", "portal-sub", "Track active clients, onboarding implementations, and leads across Silabs products and services.");
    subP.style.margin = "0";
    topLeft.appendChild(subP);
    top.appendChild(topLeft);

    var controls = el("div", "portal-dash-controls");
    var expBtn = el("button", "portal-btn portal-btn-light", "Export CSV ↓");
    expBtn.type = "button";
    expBtn.addEventListener("click", function () { exportCustomersCsv(customers); });
    controls.appendChild(expBtn);
    if (!canEdit) {
      controls.appendChild(el("span", "role-pill role-pill-viewer", "READ-ONLY VIEW"));
    }
    top.appendChild(controls);
    container.appendChild(top);

    var activeCount = customers.filter(function (c) { return c.status === "Active"; }).length;
    var onboardingCount = customers.filter(function (c) { return c.status === "Onboarding" || c.status === "Lead"; }).length;
    var totalValue = customers.reduce(function (acc, c) { return acc + Math.max(0, Number(c.accountValue || 0)); }, 0);

    container.appendChild(makeKpiRow([
      { title: "Total Customers", value: String(customers.length), sub: "Registered client records" },
      { title: "Active Accounts", value: String(activeCount), sub: "Live product or retainer clients" },
      { title: "Onboarding & Leads", value: String(onboardingCount), sub: "Implementations & proposals" },
      { title: "Account Value (NGN)", value: formatNgn(totalValue), sub: "Combined contract & pipeline value" }
    ]));

    if (canEdit) {
      var addPanel = makePanel("Add Customer Account", "Shared across role workspaces");
      var form = el("form", "portal-form");
      var grid = el("div", "portal-form-grid");
      var cName = makeInputField("Customer / Organization Name", "name", "text", { required: true, maxLength: 100, placeholder: "e.g. Summit Hospitality Ltd" });
      var cContact = makeInputField("Primary Contact Person", "contactName", "text", { maxLength: 80, placeholder: "e.g. Chinedu Okafor" });
      var cEmail = makeInputField("Email", "email", "email", { maxLength: 100, placeholder: "ops@clientdomain.ng" });
      var cPhone = makeInputField("Phone / WhatsApp", "phone", "text", { maxLength: 40, placeholder: "+234 803 000 0000" });
      var cProduct = makeSelectField("Product / Service", "product", ["UniXpress", "CampPhoto AI", "iRoya", "MyPlatoon", "TechDialect", "Silabs AI", "OvaAI", "Minimids", "Custom Software", "IT Consulting", "Technology Training"], "Custom Software");
      var cStatus = makeSelectField("Account Status", "status", ["Active", "Onboarding", "Lead", "Inactive"], "Onboarding");
      var ownerOpts = WORKSPACE_ROLE_OPTIONS.filter(function (p) { return p[0] !== "general"; });
      var defaultOwner = (currentUser && currentUser.workspaceRole && currentUser.workspaceRole !== "general") ? currentUser.workspaceRole : "cmo";
      var cOwner = makeSelectField("Account Owner Role", "ownerRole", ownerOpts, defaultOwner);
      var cValue = makeInputField("Account Value (₦ NGN)", "accountValue", "number", { min: 0, value: 0 });
      var cNotes = makeInputField("Notes", "notes", "textarea", { rows: 2, maxLength: 300, placeholder: "Deployment scope, next milestone, or support notes..." });

      [cName, cContact, cEmail, cPhone, cProduct, cStatus, cOwner, cValue].forEach(function (f) { grid.appendChild(f.label); });
      form.appendChild(grid);
      form.appendChild(cNotes.label);
      var addBtn = el("button", "portal-btn portal-btn-primary", "Add Customer");
      addBtn.type = "submit";
      form.appendChild(el("div")).appendChild(addBtn);

      form.addEventListener("submit", function (e) {
        e.preventDefault();
        showWorkspaceMessage("", "");
        apiFetch("/api/portal/customers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: cName.input.value.trim(),
            contactName: cContact.input.value.trim(),
            email: cEmail.input.value.trim(),
            phone: cPhone.input.value.trim(),
            product: cProduct.input.value,
            status: cStatus.input.value,
            ownerRole: cOwner.input.value,
            accountValue: Number(cValue.input.value || 0),
            notes: cNotes.input.value.trim()
          })
        }).then(function (res) {
          return res.json().then(function (json) { return { ok: res.ok, json: json }; });
        }).then(function (result) {
          if (!result.ok) {
            showWorkspaceMessage(result.json.error || "Could not add customer.", "");
            return;
          }
          showWorkspaceMessage("", "Customer added to directory.");
          loadCustomers();
        });
      });
      addPanel.appendChild(form);
      container.appendChild(addPanel);
    }

    var dirPanel = makePanel("Customer Directory", customers.length + " records");
    var toolbar = el("div", "finance-toolbar");
    var seg = el("div", "segmented-control");
    var resultsHost = el("div");

    function updateSegButtons() {
      Array.prototype.forEach.call(seg.children, function (btnEl) {
        if (btnEl.getAttribute("data-status") === customerFilters.status) {
          btnEl.classList.add("is-active");
        } else {
          btnEl.classList.remove("is-active");
        }
      });
    }

    function renderCustomersTable() {
      resultsHost.textContent = "";
      var q = customerFilters.query.trim().toLowerCase();
      var filtered = customers.filter(function (c) {
        if (customerFilters.status !== "all" && c.status !== customerFilters.status) { return false; }
        if (customerFilters.product !== "all" && c.product !== customerFilters.product) { return false; }
        if (q) {
          var hay = [c.name, c.contactName, c.email, c.phone, c.product, c.notes].join(" ").toLowerCase();
          if (hay.indexOf(q) === -1) { return false; }
        }
        return true;
      });

      if (!filtered.length) {
        resultsHost.appendChild(el("p", "portal-empty", "No customer records match the selected filters."));
        return;
      }
      var tWrap = el("div", "table-wrap");
      var table = el("table", "portal-table");
      var thead = el("thead");
      var htr = el("tr");
      ["Customer", "Contact", "Product & Owner", "Value (₦)", "Status", "Actions"].forEach(function (h, idx) {
        var th = el("th", idx === 3 ? "text-right" : "", h);
        htr.appendChild(th);
      });
      thead.appendChild(htr);
      table.appendChild(thead);
      var tbody = el("tbody");
      var ownerRoleList = WORKSPACE_ROLE_OPTIONS.filter(function (p) { return p[0] !== "general"; });

      filtered.forEach(function (c) {
        var tr = el("tr");
        var tdName = el("td");
        tdName.appendChild(el("strong", "", c.name || ""));
        if (c.source === "website_whatsapp" || c.source === "website_email") {
          var srcLabel = c.source === "website_email" ? "Website enquiry · Email" : "Website enquiry · WhatsApp";
          tdName.appendChild(el("span", "customer-subline", srcLabel));
        }
        if (c.notes) {
          tdName.appendChild(el("span", "customer-subline", c.notes));
        }

        var tdContact = el("td");
        tdContact.appendChild(el("span", "", c.contactName || "—"));
        var contactBits = [c.email, c.phone].filter(Boolean).join(" · ");
        if (contactBits) {
          tdContact.appendChild(el("span", "customer-subline", contactBits));
        }

        var tdProd = el("td");
        tdProd.appendChild(el("strong", "", c.product || "Custom Software"));
        tdProd.appendChild(el("span", "customer-subline", "Owner: " + roleShortLabel(c.ownerRole)));

        var tdVal = el("td", "text-right");
        tdVal.appendChild(el("strong", "", formatNgn(c.accountValue)));

        var tdSt = el("td");
        var stClass = c.status === "Active" ? "is-active-state" : (c.status === "Inactive" ? "is-paused-state" : "is-review-state");
        tdSt.appendChild(el("span", "share-status-text " + stClass, c.status || "Active"));

        var tdAct = el("td");
        var cell = el("div", "user-actions-cell");
        if (canEdit) {
          var stSel = el("select", "inline-select");
          ["Active", "Onboarding", "Lead", "Inactive"].forEach(function (st) {
            var o = el("option", "", st);
            o.value = st;
            if (c.status === st) { o.selected = true; }
            stSel.appendChild(o);
          });
          var owSel = el("select", "inline-select");
          ownerRoleList.forEach(function (pair) {
            var o = el("option", "", pair[1]);
            o.value = pair[0];
            if (c.ownerRole === pair[0]) { o.selected = true; }
            owSel.appendChild(o);
          });
          var svBtn = el("button", "portal-btn portal-btn-light portal-btn-sm", "Save");
          svBtn.type = "button";
          svBtn.addEventListener("click", function () {
            setButtonBusy(svBtn, true, "Saving…");
            apiFetch("/api/portal/customers/" + encodeURIComponent(c.id), {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ status: stSel.value, ownerRole: owSel.value })
            }).then(function (res) {
              return res.json().then(function (json) { return { ok: res.ok, json: json }; });
            }).then(function (result) {
              if (!result.ok) {
                showWorkspaceMessage(result.json.error || "Could not update customer.", "");
                return;
              }
              showWorkspaceMessage("", "Customer account updated.");
              loadCustomers();
            }).finally(function () {
              setButtonBusy(svBtn, false);
            });
          });
          var reqBtn = el("button", "portal-btn portal-btn-light portal-btn-sm", "Request →");
          reqBtn.type = "button";
          reqBtn.addEventListener("click", function () {
            prefillRequestCustomer = c.name || "";
            switchTab("requests");
          });
          var projBtn = el("button", "portal-btn portal-btn-light portal-btn-sm", "Start Project →");
          projBtn.type = "button";
          projBtn.addEventListener("click", function () {
            showWorkspaceMessage("", "");
            setButtonBusy(projBtn, true, "Starting…");
            apiFetch("/api/portal/customers/" + encodeURIComponent(c.id) + "/handoff", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({})
            }).then(function (res) {
              return res.json().then(function (json) { return { ok: res.ok, json: json }; });
            }).then(function (result) {
              if (!result.ok) {
                showWorkspaceMessage(result.json.error || "Could not start project.", "");
                return;
              }
              showWorkspaceMessage("", "Project started: " + (result.json.project && result.json.project.name || c.name) + ". Customer moved to Onboarding.");
              loadCustomers();
            }).finally(function () {
              setButtonBusy(projBtn, false);
            });
          });
          var quoteBtn = null;
          if (hasFinanceAccess(currentUser) || (currentUser && currentUser.workspaceRole === "cmo")) {
            quoteBtn = el("button", "portal-btn portal-btn-primary portal-btn-sm", "Quote →");
            quoteBtn.type = "button";
            quoteBtn.addEventListener("click", function () {
              prefillQuoteCustomer = c;
              if (standaloneWs) {
                window.location.href = "/portal/workspaces/cfo/";
                return;
              }
              if (hasFinanceAccess(currentUser)) {
                switchTab("finance");
              } else {
                prefillRequestCustomer = c.name || "";
                showWorkspaceMessage("", "Opened Role Requests so CFO can issue the quote for " + c.name + ".");
                switchTab("requests");
              }
            });
          }
          var delBtn = el("button", "portal-btn portal-btn-danger portal-btn-sm", "Delete");
          delBtn.type = "button";
          delBtn.addEventListener("click", function () {
            openConfirmDialog({
              title: "Remove customer account?",
              message: "Delete " + (c.name || "this customer") + " from the customer directory? Linked invoices or projects are preserved.",
              confirmLabel: "Remove customer",
              onConfirm: function () {
                apiFetch("/api/portal/customers/" + encodeURIComponent(c.id), {
                  method: "DELETE"
                }).then(function (res) {
                  if (!res.ok) {
                    showWorkspaceMessage("Could not remove customer.", "");
                    return;
                  }
                  showWorkspaceMessage("", "Customer removed.");
                  loadCustomers();
                });
              }
            });
          });
          cell.appendChild(stSel);
          cell.appendChild(owSel);
          cell.appendChild(svBtn);
          if (quoteBtn) { cell.appendChild(quoteBtn); }
          cell.appendChild(projBtn);
          cell.appendChild(reqBtn);
          cell.appendChild(delBtn);
        } else {
          cell.appendChild(el("span", "notice-meta", "View only"));
        }
        tdAct.appendChild(cell);

        tr.appendChild(tdName);
        tr.appendChild(tdContact);
        tr.appendChild(tdProd);
        tr.appendChild(tdVal);
        tr.appendChild(tdSt);
        tr.appendChild(tdAct);
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      tWrap.appendChild(table);
      resultsHost.appendChild(tWrap);
    }

    [["all", "All"], ["Active", "Active"], ["Onboarding", "Onboarding"], ["Lead", "Leads"], ["Inactive", "Inactive"]].forEach(function (pair) {
      var b = el("button", "segmented-btn" + (customerFilters.status === pair[0] ? " is-active" : ""), pair[1]);
      b.type = "button";
      b.setAttribute("data-status", pair[0]);
      b.addEventListener("click", function () {
        customerFilters.status = pair[0];
        updateSegButtons();
        renderCustomersTable();
      });
      seg.appendChild(b);
    });
    toolbar.appendChild(seg);

    var filtersWrap = el("div", "finance-filters");
    var prodFilter = el("select", "inline-select");
    prodFilter.setAttribute("aria-label", "Filter by product");
    var prodSet = {};
    customers.forEach(function (c) { if (c.product) { prodSet[c.product] = true; } });
    var prodOpts = [["all", "All Products"]].concat(Object.keys(prodSet).sort().map(function (k) { return [k, k]; }));
    prodOpts.forEach(function (pair) {
      var o = el("option", "", pair[1]);
      o.value = pair[0];
      if (customerFilters.product === pair[0]) { o.selected = true; }
      prodFilter.appendChild(o);
    });
    prodFilter.addEventListener("change", function () {
      customerFilters.product = prodFilter.value;
      renderCustomersTable();
    });

    var searchIn = el("input", "finance-search-input");
    searchIn.type = "search";
    searchIn.placeholder = "Search customer, contact, email...";
    searchIn.value = customerFilters.query;
    searchIn.addEventListener("input", function () {
      customerFilters.query = searchIn.value;
      renderCustomersTable();
    });
    filtersWrap.appendChild(prodFilter);
    filtersWrap.appendChild(searchIn);
    toolbar.appendChild(filtersWrap);
    dirPanel.appendChild(toolbar);
    dirPanel.appendChild(resultsHost);
    renderCustomersTable();
    container.appendChild(dirPanel);
  }

  function loadCustomers() {
    var container = document.getElementById("panel-customers");
    if (!container) { return Promise.resolve(); }
    if (!container.children.length) {
      renderSkeleton(container, "Customers & Client Directory", "Loading client records...");
    }
    return apiFetch("/api/portal/customers").then(function (res) {
      if (!res.ok) { return null; }
      return res.json();
    }).then(function (data) {
      if (!data) { return; }
      renderCustomersView(container, data.customers || []);
    });
  }

  function updateRequestsBadge(requestsList) {
    if (!requestsBadge || !currentUser) { return; }
    var myRole = currentUser.workspaceRole || (currentUser.role === "admin" ? "admin" : "general");
    var assignedOpen = (requestsList || []).filter(function (r) {
      return r.toRole === myRole && (r.status === "Open" || r.status === "In Review");
    }).length;
    requestsBadge.textContent = String(assignedOpen);
    setHidden(requestsBadge, assignedOpen <= 0);
  }

  function renderRequestsView(container, requestsList, customerNames) {
    container.textContent = "";
    var myRole = (currentUser && (currentUser.workspaceRole || (currentUser.role === "admin" ? "admin" : "general"))) || "general";
    var canEdit = currentUser && (currentUser.role === "admin" || currentUser.role === "editor");

    var top = el("div", "portal-dash-top");
    var topLeft = el("div");
    topLeft.appendChild(el("span", "portal-kicker", "INTER-ROLE COORDINATION"));
    topLeft.appendChild(el("h1", "", "Portal Requests Across Roles"));
    var subP = el("p", "portal-sub", "Send, track, and resolve cross-department approvals, customer handoffs, budgets, and provisioning tasks.");
    subP.style.margin = "0";
    topLeft.appendChild(subP);
    top.appendChild(topLeft);
    if (!canEdit) {
      top.appendChild(el("span", "role-pill role-pill-viewer", "READ-ONLY VIEW"));
    }
    container.appendChild(top);

    var openCount = requestsList.filter(function (r) { return r.status === "Open" || r.status === "In Review"; }).length;
    var assignedToMe = requestsList.filter(function (r) { return r.toRole === myRole && (r.status === "Open" || r.status === "In Review"); }).length;
    var doneCount = requestsList.filter(function (r) { return r.status === "Approved" || r.status === "Completed"; }).length;

    container.appendChild(makeKpiRow([
      { title: "Total Requests", value: String(requestsList.length), sub: "Cross-role portal log" },
      { title: "Open / In Review", value: String(openCount), sub: "Awaiting action or sign-off" },
      { title: "Assigned to My Role", value: String(assignedToMe), sub: "Routed to " + roleShortLabel(myRole) },
      { title: "Approved / Completed", value: String(doneCount), sub: "Resolved items" }
    ]));

    if (canEdit) {
      var addPanel = makePanel("Submit Cross-Role Request", "From: " + roleShortLabel(myRole));
      var form = el("form", "portal-form");
      var grid = el("div", "portal-form-grid");
      var roleOpts = WORKSPACE_ROLE_OPTIONS.filter(function (p) { return p[0] !== "general"; });
      var defaultTo = myRole === "cmo" ? "cpo" : "cfo";
      var rTitle = makeInputField("Request Summary", "title", "text", { required: true, maxLength: 120, placeholder: "e.g. Approve hosting renewal or client onboarding setup" });
      var rTo = makeSelectField("Assign To Role", "toRole", roleOpts, defaultTo);
      var rCat = makeSelectField("Category", "category", ["Sales & Customer", "Project Delivery", "Budget & Invoice", "HR & Onboarding", "Security & Access", "Operations & Vendor", "Executive Approval"], prefillRequestCustomer ? "Sales & Customer" : "Operations & Vendor");
      var rPrio = makeSelectField("Priority", "priority", ["Normal", "High", "Urgent", "Low"], "Normal");
      var custOpts = [["", "None (Internal request)"]].concat((customerNames || []).map(function (n) { return [n, n]; }));
      if (prefillRequestCustomer && (customerNames || []).indexOf(prefillRequestCustomer) === -1) {
        custOpts.push([prefillRequestCustomer, prefillRequestCustomer]);
      }
      var rCust = makeSelectField("Linked Customer (optional)", "customerName", custOpts, prefillRequestCustomer || "");
      prefillRequestCustomer = "";
      var rDue = makeInputField("Target Due Date", "dueDate", "date", { value: new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10) });
      var rDesc = makeInputField("Details & Context", "description", "textarea", { rows: 2, maxLength: 400, placeholder: "Include expected deliverable, customer context, or approval notes..." });

      [rTitle, rTo, rCat, rPrio, rCust, rDue].forEach(function (f) { grid.appendChild(f.label); });
      form.appendChild(grid);
      form.appendChild(rDesc.label);
      var subBtn = el("button", "portal-btn portal-btn-primary", "Send Portal Request");
      subBtn.type = "submit";
      form.appendChild(el("div")).appendChild(subBtn);

      form.addEventListener("submit", function (e) {
        e.preventDefault();
        showWorkspaceMessage("", "");
        apiFetch("/api/portal/requests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: rTitle.input.value.trim(),
            toRole: rTo.input.value,
            category: rCat.input.value,
            priority: rPrio.input.value,
            customerName: rCust.input.value,
            dueDate: rDue.input.value,
            description: rDesc.input.value.trim()
          })
        }).then(function (res) {
          return res.json().then(function (json) { return { ok: res.ok, json: json }; });
        }).then(function (result) {
          if (!result.ok) {
            showWorkspaceMessage(result.json.error || "Could not submit portal request.", "");
            return;
          }
          showWorkspaceMessage("", "Portal request routed to " + roleShortLabel(rTo.input.value) + ".");
          loadRequests();
        });
      });
      addPanel.appendChild(form);
      container.appendChild(addPanel);
    }

    var listPanel = makePanel("Role Request Queue", requestsList.length + " total items");
    var toolbar = el("div", "finance-toolbar");
    var seg = el("div", "segmented-control");
    [["all", "All"], ["assigned", "Assigned to Me"], ["sent", "Sent by Me"], ["open", "Open / Review"], ["done", "Completed"]].forEach(function (pair) {
      var b = el("button", "segmented-btn" + (requestFilters.scope === pair[0] ? " is-active" : ""), pair[1]);
      b.type = "button";
      b.setAttribute("data-scope", pair[0]);
      b.addEventListener("click", function () {
        requestFilters.scope = pair[0];
        Array.prototype.forEach.call(seg.children, function (btnEl) {
          if (btnEl.getAttribute("data-scope") === requestFilters.scope) {
            btnEl.classList.add("is-active");
          } else {
            btnEl.classList.remove("is-active");
          }
        });
        renderRequestsCards();
      });
      seg.appendChild(b);
    });
    toolbar.appendChild(seg);

    var filtersWrap = el("div", "finance-filters");
    var roleSel = el("select", "inline-select");
    roleSel.setAttribute("aria-label", "Filter by role");
    [["all", "All Roles"]].concat(WORKSPACE_ROLE_OPTIONS.filter(function (p) { return p[0] !== "general"; })).forEach(function (pair) {
      var o = el("option", "", pair[1]);
      o.value = pair[0];
      if (requestFilters.role === pair[0]) { o.selected = true; }
      roleSel.appendChild(o);
    });
    roleSel.addEventListener("change", function () {
      requestFilters.role = roleSel.value;
      renderRequestsCards();
    });

    var searchIn = el("input", "finance-search-input");
    searchIn.type = "search";
    searchIn.placeholder = "Search title, customer, notes...";
    searchIn.value = requestFilters.query;
    searchIn.addEventListener("input", function () {
      requestFilters.query = searchIn.value;
      renderRequestsCards();
    });
    filtersWrap.appendChild(roleSel);
    filtersWrap.appendChild(searchIn);
    toolbar.appendChild(filtersWrap);
    listPanel.appendChild(toolbar);

    var reqListWrap = el("div", "request-list");

    function renderRequestsCards() {
      reqListWrap.textContent = "";
      var q = requestFilters.query.trim().toLowerCase();
      var filtered = requestsList.filter(function (r) {
        if (requestFilters.scope === "assigned" && r.toRole !== myRole) { return false; }
        if (requestFilters.scope === "sent" && r.fromRole !== myRole && (!currentUser || r.fromUserId !== currentUser.id)) { return false; }
        if (requestFilters.scope === "open" && r.status !== "Open" && r.status !== "In Review") { return false; }
        if (requestFilters.scope === "done" && r.status !== "Completed" && r.status !== "Approved") { return false; }
        if (requestFilters.role !== "all" && r.toRole !== requestFilters.role && r.fromRole !== requestFilters.role) { return false; }
        if (q) {
          var hay = [r.title, r.description, r.customerName, r.resolutionNote, r.fromUser, r.category].join(" ").toLowerCase();
          if (hay.indexOf(q) === -1) { return false; }
        }
        return true;
      });

      if (!filtered.length) {
        reqListWrap.appendChild(el("p", "portal-empty", "No portal requests match the selected filters."));
        return;
      }
      filtered.forEach(function (r) {
        var isAssignedOpen = r.toRole === myRole && (r.status === "Open" || r.status === "In Review");
        var card = el("article", "request-card" + (isAssignedOpen ? " is-assigned" : ""));
        var head = el("div", "request-head");
        var left = el("div");
        var metaParts = [roleShortLabel(r.fromRole) + " → " + roleShortLabel(r.toRole), r.category || "Request", r.priority || "Normal"];
        if (r.customerName) { metaParts.push("Customer: " + r.customerName); }
        if (r.dueDate) { metaParts.push("Due " + r.dueDate); }
        left.appendChild(el("div", "request-route", metaParts.join(" · ")));
        left.appendChild(el("h3", "", r.title || ""));

        var stClass = (r.status === "Approved" || r.status === "Completed")
          ? "is-active-state"
          : (r.status === "Declined" ? "is-paused-state" : "is-review-state");
        head.appendChild(left);
        head.appendChild(el("span", "share-status-text " + stClass, r.status || "Open"));
        card.appendChild(head);

        if (r.description) {
          card.appendChild(el("p", "request-desc", r.description));
        }
        card.appendChild(el("div", "notice-meta", "Requested by " + (r.fromUser || roleShortLabel(r.fromRole)) + " · " + (r.createdAt || "")));

        if (r.resolutionNote) {
          card.appendChild(el("div", "request-response-box", "Resolution (" + (r.respondedBy || "Team") + " · " + (r.updatedAt || "") + "): " + r.resolutionNote));
        }

        var canRespond = canEdit && currentUser && (
          currentUser.role === "admin" ||
          myRole === "ceo" ||
          myRole === r.toRole ||
          myRole === r.fromRole ||
          currentUser.id === r.fromUserId
        );
        var canDelete = canEdit && currentUser && (
          currentUser.role === "admin" ||
          myRole === r.fromRole ||
          currentUser.id === r.fromUserId
        );

        if (canRespond || canDelete) {
          var ctrl = el("div", "request-controls-row");
          if (canRespond) {
            var noteIn = el("input", "inline-note-input");
            noteIn.type = "text";
            noteIn.maxLength = 300;
            noteIn.value = r.resolutionNote || "";
            noteIn.placeholder = "Add response or resolution note...";
            noteIn.setAttribute("aria-label", "Resolution note for " + (r.title || ""));

            var stSel = el("select", "inline-select");
            ["Open", "In Review", "Approved", "Completed", "Declined"].forEach(function (st) {
              var o = el("option", "", st);
              o.value = st;
              if (r.status === st) { o.selected = true; }
              stSel.appendChild(o);
            });

            var updBtn = el("button", "portal-btn portal-btn-light portal-btn-sm", "Update");
            updBtn.type = "button";
            updBtn.addEventListener("click", function () {
              showWorkspaceMessage("", "");
              setButtonBusy(updBtn, true, "Saving…");
              apiFetch("/api/portal/requests/" + encodeURIComponent(r.id), {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ status: stSel.value, resolutionNote: noteIn.value.trim() })
              }).then(function (res) {
                return res.json().then(function (json) { return { ok: res.ok, json: json }; });
              }).then(function (result) {
                if (!result.ok) {
                  showWorkspaceMessage(result.json.error || "Could not update request.", "");
                  return;
                }
                showWorkspaceMessage("", "Request updated (" + stSel.value + ").");
                loadRequests();
              }).finally(function () {
                setButtonBusy(updBtn, false);
              });
            });
            ctrl.appendChild(noteIn);
            ctrl.appendChild(stSel);
            ctrl.appendChild(updBtn);
          }

          if (canDelete) {
            var delBtn = el("button", "portal-btn portal-btn-danger portal-btn-sm", "Delete");
            delBtn.type = "button";
            delBtn.addEventListener("click", function () {
              openConfirmDialog({
                title: "Delete portal request?",
                message: "Remove \"" + (r.title || "this request") + "\" permanently?",
                confirmLabel: "Delete request",
                onConfirm: function () {
                  apiFetch("/api/portal/requests/" + encodeURIComponent(r.id), {
                    method: "DELETE"
                  }).then(function (res) {
                    if (!res.ok) {
                      showWorkspaceMessage("Could not remove request.", "");
                      return;
                    }
                    showWorkspaceMessage("", "Portal request removed.");
                    loadRequests();
                  });
                }
              });
            });
            ctrl.appendChild(delBtn);
          }
          card.appendChild(ctrl);
        }
        reqListWrap.appendChild(card);
      });
    }

    renderRequestsCards();
    listPanel.appendChild(reqListWrap);
    container.appendChild(listPanel);
  }

  function loadRequests() {
    var container = document.getElementById("panel-requests");
    if (container && activeTab === "requests" && !container.children.length) {
      renderSkeleton(container, "Portal Requests Across Roles", "Loading cross-department requests...");
    }
    return apiFetch("/api/portal/requests").then(function (res) {
      if (!res.ok) { return null; }
      return res.json();
    }).then(function (data) {
      if (!data) { return; }
      var list = data.requests || [];
      updateRequestsBadge(list);
      if (container && activeTab === "requests") {
        renderRequestsView(container, list, data.customerNames || []);
      }
    });
  }

  function loadNotices() {
    return apiFetch("/api/portal/notices").then(function (res) {
      if (!res.ok) { return null; }
      return res.json();
    }).then(function (data) {
      if (!data) { return; }
      var items = data.notices || [];
      document.getElementById("notices-count").textContent = items.length + " entries";
      var wrap = document.getElementById("notices-list");
      wrap.textContent = "";
      if (!items.length) {
        var empty = document.createElement("p");
        empty.className = "portal-empty";
        empty.textContent = "No workspace notices posted yet.";
        wrap.appendChild(empty);
        return;
      }
      var canEdit = currentUser && (currentUser.role === "admin" || currentUser.role === "editor");
      items.forEach(function (item) {
        var card = document.createElement("article");
        card.className = "notice-card";

        var head = document.createElement("div");
        head.className = "notice-head";
        var left = document.createElement("div");
        var cat = document.createElement("span");
        cat.className = "event-pill";
        cat.textContent = item.category || "General";
        var h3 = document.createElement("h3");
        h3.textContent = item.title || "";
        left.appendChild(cat);
        left.appendChild(h3);
        head.appendChild(left);

        if (canEdit) {
          var delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.className = "portal-btn portal-btn-danger portal-btn-sm";
          delBtn.textContent = "Remove";
          delBtn.addEventListener("click", function () {
            openConfirmDialog({
              title: "Remove team notice?",
              message: "Remove \"" + (item.title || "this notice") + "\" for all workspace members?",
              confirmLabel: "Remove notice",
              onConfirm: function () {
                apiFetch("/api/portal/notices/" + encodeURIComponent(item.id), {
                  method: "DELETE"
                }).then(function (res) {
                  if (res.ok) {
                    showWorkspaceMessage("", "Workspace notice removed.");
                    loadNotices();
                  }
                });
              }
            });
          });
          head.appendChild(delBtn);
        }

        var body = document.createElement("p");
        body.textContent = item.body || "";

        var meta = document.createElement("div");
        meta.className = "notice-meta";
        meta.textContent = "Posted by " + (item.author || "Team") + " · " + String(item.createdAt || "").slice(0, 10);

        card.appendChild(head);
        card.appendChild(body);
        card.appendChild(meta);
        wrap.appendChild(card);
      });
    });
  }

  function formatBytes(bytes) {
    var num = Number(bytes || 0);
    if (num >= 1048576) { return (num / 1048576).toFixed(2) + " MB"; }
    if (num >= 1024) { return (num / 1024).toFixed(1) + " KB"; }
    return num + " B";
  }

  function makeCopyButton(label, textToCopy) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "portal-btn portal-btn-light portal-btn-sm";
    btn.textContent = label;
    btn.addEventListener("click", function () {
      if (window.navigator && window.navigator.clipboard && textToCopy) {
        window.navigator.clipboard.writeText(textToCopy).then(function () {
          btn.textContent = "Copied!";
          window.setTimeout(function () { btn.textContent = label; }, 1800);
        }).catch(function () {});
      }
    });
    return btn;
  }

  function syncApkCustomFields() {
    if (!apkAppSelect || !apkCustomFields) { return; }
    var isCustom = apkAppSelect.value === "__custom__";
    setHidden(apkCustomFields, !isCustom);
    if (apkCustomName) {
      apkCustomName.required = isCustom;
    }
  }

  function refreshApkSelectOptions(customApps) {
    if (!apkAppSelect) { return; }
    var previous = apkAppSelect.value || "ovaai";
    apkAppSelect.textContent = "";
    [
      { value: "ovaai", label: "OvaAI (Built-in)" },
      { value: "minimids", label: "Minimids (Built-in)" }
    ].forEach(function (item) {
      var opt = document.createElement("option");
      opt.value = item.value;
      opt.textContent = item.label;
      apkAppSelect.appendChild(opt);
    });
    (customApps || []).forEach(function (app) {
      var opt = document.createElement("option");
      opt.value = app.id;
      opt.textContent = app.name + " (Custom · Replace APK)";
      apkAppSelect.appendChild(opt);
    });
    var customOpt = document.createElement("option");
    customOpt.value = "__custom__";
    customOpt.textContent = "+ Add custom Android app";
    apkAppSelect.appendChild(customOpt);

    var stillExists = Array.prototype.some.call(apkAppSelect.options, function (o) {
      return o.value === previous;
    });
    apkAppSelect.value = stillExists ? previous : "ovaai";
    syncApkCustomFields();
  }

  function loadApks() {
    return apiFetch("/api/portal/apks").then(function (res) {
      if (!res.ok) { return null; }
      return res.json();
    }).then(function (data) {
      if (!data || !data.apps) { return; }
      var grid = document.getElementById("apks-grid");
      grid.textContent = "";
      var isAdmin = currentUser && currentUser.role === "admin";
      var appsList = [
        { id: "ovaai", name: "OvaAI", isCustom: false },
        { id: "minimids", name: "Minimids", isCustom: false }
      ];
      var customApps = Array.isArray(data.customApps) ? data.customApps : [];
      customApps.forEach(function (item) {
        if (item && item.id) {
          appsList.push({ id: item.id, name: item.name || item.id, isCustom: true });
        }
      });
      refreshApkSelectOptions(customApps);

      appsList.forEach(function (meta) {
        var apk = data.apps[meta.id] || null;
        var card = document.createElement("article");
        card.className = "apk-card";

        var head = document.createElement("div");
        head.className = "apk-card-head";
        var left = document.createElement("div");
        var pill = document.createElement("span");
        pill.className = "event-pill";
        pill.textContent = meta.isCustom ? "CUSTOM ANDROID APK" : "ANDROID APK";
        var h3 = document.createElement("h3");
        h3.textContent = apk ? (apk.name || meta.name) : meta.name;
        left.appendChild(pill);
        left.appendChild(h3);

        var statusBadge = document.createElement("span");
        statusBadge.className = "status-pill-ws " + (apk ? "status-active" : "status-disabled");
        statusBadge.textContent = apk ? "Ready for download" : "Not uploaded";

        head.appendChild(left);
        head.appendChild(statusBadge);
        card.appendChild(head);

        var pageShareUrl = (apk && apk.shareUrl) || ("https://silabs.com.ng/#product-" + meta.id);
        var directApkUrl = (apk && apk.directDownloadUrl) || ("https://silabs.com.ng/portal/download.php?app=" + meta.id);

        var info = document.createElement("p");
        info.className = "apk-meta";
        if (apk) {
          info.textContent = "Version " + (apk.version || "1.0.0") + " · " + formatBytes(apk.sizeBytes) + " · Uploaded " + String(apk.updatedAt || "").slice(0, 10);
          card.appendChild(info);

          if (meta.isCustom && apk.description) {
            var desc = document.createElement("p");
            desc.className = "apk-meta";
            desc.textContent = apk.description;
            card.appendChild(desc);
          }

          if (apk.notes) {
            var notes = document.createElement("p");
            notes.className = "apk-notes";
            notes.textContent = apk.notes;
            card.appendChild(notes);
          }

          var shareList = document.createElement("div");
          shareList.className = "apk-share-list";
          [
            { label: "Shareable Product Card URL", value: pageShareUrl },
            { label: "Shareable Direct APK Link", value: directApkUrl }
          ].forEach(function (pair) {
            var row = document.createElement("div");
            row.className = "apk-share-row";
            var lbl = document.createElement("span");
            lbl.className = "apk-share-label";
            lbl.textContent = pair.label;
            var urlBox = document.createElement("div");
            urlBox.className = "dir-url";
            urlBox.textContent = pair.value;
            row.appendChild(lbl);
            row.appendChild(urlBox);
            shareList.appendChild(row);
          });
          card.appendChild(shareList);

          var actions = document.createElement("div");
          actions.className = "dir-actions";
          var dlLink = document.createElement("a");
          dlLink.className = "portal-btn portal-btn-light portal-btn-sm";
          dlLink.href = apk.downloadUrl;
          dlLink.textContent = "Download APK ↓";
          actions.appendChild(dlLink);
          actions.appendChild(makeCopyButton("Copy page link", pageShareUrl));
          actions.appendChild(makeCopyButton("Copy APK link", directApkUrl));

          if (isAdmin) {
            var delBtn = document.createElement("button");
            delBtn.type = "button";
            delBtn.className = "portal-btn portal-btn-danger portal-btn-sm";
            delBtn.textContent = "Remove APK";
            delBtn.addEventListener("click", function () {
              openConfirmDialog({
                title: "Remove APK release?",
                message: "Delete the published APK for " + (meta.name || "this app") + " from the server?",
                confirmLabel: "Remove APK",
                onConfirm: function () {
                  apiFetch("/api/portal/apks/" + encodeURIComponent(meta.id), {
                    method: "DELETE"
                  }).then(function (res) {
                    if (!res.ok) {
                      showWorkspaceMessage("Could not remove APK.", "");
                      return;
                    }
                    showWorkspaceMessage("", meta.name + " APK removed.");
                    loadApks();
                  });
                }
              });
            });
            actions.appendChild(delBtn);
          }
          card.appendChild(actions);
        } else {
          info.textContent = "No APK uploaded yet. The public product card shows an early-access status until an administrator uploads the installer.";
          card.appendChild(info);

          var pendingShare = document.createElement("div");
          pendingShare.className = "apk-share-list";
          var row = document.createElement("div");
          row.className = "apk-share-row";
          var lbl = document.createElement("span");
          lbl.className = "apk-share-label";
          lbl.textContent = "Product Card URL";
          var urlBox = document.createElement("div");
          urlBox.className = "dir-url";
          urlBox.textContent = pageShareUrl;
          row.appendChild(lbl);
          row.appendChild(urlBox);
          pendingShare.appendChild(row);
          card.appendChild(pendingShare);

          var pendingActions = document.createElement("div");
          pendingActions.className = "dir-actions";
          pendingActions.appendChild(makeCopyButton("Copy page link", pageShareUrl));
          card.appendChild(pendingActions);
        }

        grid.appendChild(card);
      });
    });
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) { node.className = className; }
    if (text !== undefined && text !== null) { node.textContent = String(text); }
    return node;
  }

  function formatNgn(amount) {
    return "₦" + Math.round(Number(amount || 0)).toLocaleString();
  }

  function makeSelectField(labelText, name, options, defaultVal) {
    var label = el("label");
    label.appendChild(el("span", "", labelText));
    var sel = el("select");
    sel.name = name;
    options.forEach(function (pair) {
      var val = Array.isArray(pair) ? pair[0] : pair;
      var txt = Array.isArray(pair) ? pair[1] : pair;
      var opt = el("option", "", txt);
      opt.value = val;
      if (defaultVal !== undefined && val === defaultVal) { opt.selected = true; }
      sel.appendChild(opt);
    });
    label.appendChild(sel);
    return { label: label, input: sel };
  }

  function makeInputField(labelText, name, type, opts) {
    var cfg = opts || {};
    var label = el("label");
    label.appendChild(el("span", "", labelText));
    var input = el(type === "textarea" ? "textarea" : "input");
    input.name = name;
    if (type !== "textarea") { input.type = type || "text"; }
    if (cfg.rows) { input.rows = cfg.rows; }
    if (cfg.required) { input.required = true; }
    if (cfg.maxLength) { input.maxLength = cfg.maxLength; }
    if (cfg.min !== undefined) { input.min = String(cfg.min); }
    if (cfg.max !== undefined) { input.max = String(cfg.max); }
    if (cfg.placeholder) { input.placeholder = cfg.placeholder; }
    if (cfg.value !== undefined) { input.value = String(cfg.value); }
    label.appendChild(input);
    return { label: label, input: input };
  }

  function makeKpiRow(cards) {
    var sec = el("section", "portal-kpis");
    cards.forEach(function (c) {
      var card = el("article", "kpi-card");
      card.appendChild(el("span", "", c.title));
      card.appendChild(el("strong", "", c.value));
      card.appendChild(el("small", "", c.sub));
      sec.appendChild(card);
    });
    return sec;
  }

  function makePanel(title, subtitle) {
    var panel = el("section", "portal-panel");
    var head = el("div", "panel-head");
    head.appendChild(el("h2", "", title));
    if (subtitle) { head.appendChild(el("span", "", subtitle)); }
    panel.appendChild(head);
    return panel;
  }

  function reloadActiveWorkspaceView() {
    if (activeTab === "finance") {
      return loadFinancialWorkspace();
    }
    return loadRoleWorkspace();
  }

  function workspacePost(section, payload, okMessage) {
    showWorkspaceMessage("", "");
    return apiFetch("/api/portal/workspace/" + encodeURIComponent(section), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }).then(function (res) {
      return res.json().then(function (json) { return { ok: res.ok, json: json }; });
    }).then(function (result) {
      if (!result.ok) {
        showWorkspaceMessage(result.json.error || "Could not save record.", "");
        return false;
      }
      showWorkspaceMessage("", okMessage || "Saved to workspace.");
      reloadActiveWorkspaceView();
      return true;
    });
  }

  function workspacePatch(section, id, payload) {
    showWorkspaceMessage("", "");
    return apiFetch("/api/portal/workspace/" + encodeURIComponent(section) + "/" + encodeURIComponent(id), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    }).then(function (res) {
      return res.json().then(function (json) { return { ok: res.ok, json: json }; });
    }).then(function (result) {
      if (!result.ok) {
        showWorkspaceMessage(result.json.error || "Could not update record.", "");
        return;
      }
      showWorkspaceMessage("", "Workspace record updated.");
      reloadActiveWorkspaceView();
    });
  }

  function workspaceDelete(section, id) {
    openConfirmDialog({
      title: "Delete workspace record?",
      message: "Remove this entry from the " + section + " workspace section? This action cannot be undone.",
      confirmLabel: "Delete record",
      onConfirm: function () {
        showWorkspaceMessage("", "");
        apiFetch("/api/portal/workspace/" + encodeURIComponent(section) + "/" + encodeURIComponent(id), {
          method: "DELETE"
        }).then(function (res) {
          if (!res.ok) {
            showWorkspaceMessage("Could not delete record.", "");
            return;
          }
          showWorkspaceMessage("", "Workspace record removed.");
          reloadActiveWorkspaceView();
        });
      }
    });
  }

  function loadFinancialWorkspace() {
    var container = document.getElementById("panel-finance");
    if (container && !workspaceState) {
      renderSkeleton(container, "Financial Management", "Loading budgets, expense logs, and cash flow charts...");
    }
    return apiFetch("/api/portal/workspace").then(function (res) {
      if (!res.ok) { return null; }
      return res.json();
    }).then(function (state) {
      if (!state) { return; }
      workspaceState = state;
      var editable = state.editableWorkspaces || [];
      var canEdit = editable.indexOf("cfo") !== -1;
      var data = state.data || {};
      renderFinancialManagement(container, data.finance || [], data.budgets || [], canEdit, true);
    });
  }

  function loadRoleWorkspace() {
    var container = document.getElementById("panel-workspace");
    if (container && !workspaceState) {
      renderSkeleton(container, "Role Workspace", "Loading department tools and records...");
    }
    return apiFetch("/api/portal/workspace").then(function (res) {
      if (!res.ok) { return null; }
      return res.json();
    }).then(function (state) {
      if (!state) { return; }
      workspaceState = state;
      var allowed = state.allowedWorkspaces || [];
      if (!activeRoleWs || allowed.indexOf(activeRoleWs) === -1) {
        var userWs = (currentUser && currentUser.workspaceRole) || "";
        activeRoleWs = allowed.indexOf(userWs) !== -1 ? userWs : (allowed[0] || "");
      }
      renderRoleWorkspace();
    });
  }

  function renderRoleWorkspace() {
    var container = document.getElementById("panel-workspace");
    if (!container || !workspaceState) { return; }
    container.textContent = "";

    var allowed = workspaceState.allowedWorkspaces || [];
    var editable = workspaceState.editableWorkspaces || [];
    var catalog = workspaceState.roleCatalog || {};
    var data = workspaceState.data || {};
    var summary = workspaceState.summary || {};

    if (!allowed.length) {
      var none = makePanel("Role Workspace", "");
      none.appendChild(el("p", "portal-empty", "Your account uses the standard Overview, Leadership Links, and Notices workspace."));
      container.appendChild(none);
      return;
    }

    var meta = catalog[activeRoleWs] || { label: activeRoleWs.toUpperCase(), short: activeRoleWs.toUpperCase(), summary: "" };
    var canEdit = editable.indexOf(activeRoleWs) !== -1;

    var top = el("div", "portal-dash-top");
    var topLeft = el("div");
    topLeft.appendChild(el("span", "portal-kicker", "ROLE WORKSPACE · " + String(meta.short || "").toUpperCase()));
    topLeft.appendChild(el("h1", "", meta.label || ""));
    var subP = el("p", "portal-sub", meta.summary || "");
    subP.style.margin = "0";
    topLeft.appendChild(subP);
    top.appendChild(topLeft);
    if (!canEdit) {
      top.appendChild(el("span", "role-pill role-pill-viewer", "READ-ONLY VIEW"));
    }
    container.appendChild(top);

    if (standaloneWs) {
      var banner = el("div", "ws-standalone-banner");
      banner.appendChild(el("span", "", "Autonomous Workspace Folder: /portal/workspaces/" + activeRoleWs + "/"));
      var linkRow = el("div", "ws-standalone-links");
      var hubLink = el("a", "portal-btn portal-btn-light portal-btn-sm", "← Main Portal Hub");
      hubLink.href = "/portal/";
      linkRow.appendChild(hubLink);
      allowed.forEach(function (wsKey) {
        if (wsKey === activeRoleWs) { return; }
        var rMeta = WORKSPACE_FOLDER_META[wsKey];
        var a = el("a", "role-switch-btn", (rMeta && rMeta.short) || wsKey.toUpperCase());
        a.href = "/portal/workspaces/" + wsKey + "/";
        linkRow.appendChild(a);
      });
      banner.appendChild(linkRow);
      container.appendChild(banner);
    } else if (allowed.length > 0) {
      var folderPanel = makePanel("Autonomous Executive Workspace Folders", "Open any authorized role in its own workspace folder");
      var folderGrid = el("div", "ws-folder-grid");
      allowed.forEach(function (wsKey) {
        var rMeta = WORKSPACE_FOLDER_META[wsKey] || { short: wsKey.toUpperCase(), title: wsKey.toUpperCase(), desc: "" };
        var card = el("a", "ws-folder-card" + (activeRoleWs === wsKey ? " is-current" : ""));
        card.href = "/portal/workspaces/" + wsKey + "/";
        card.appendChild(el("span", "ws-folder-kicker", rMeta.short));
        card.appendChild(el("h3", "", rMeta.title));
        card.appendChild(el("p", "", rMeta.desc));
        card.appendChild(el("span", "ws-folder-path", "/portal/workspaces/" + wsKey + "/ ↗"));
        folderGrid.appendChild(card);
      });
      folderPanel.appendChild(folderGrid);
      container.appendChild(folderPanel);
    }

    if (!standaloneWs && allowed.length > 1) {
      var switcher = el("nav", "role-switcher");
      switcher.setAttribute("aria-label", "Switch role workspace");
      allowed.forEach(function (wsKey) {
        var shortLabel = (catalog[wsKey] && catalog[wsKey].short) || wsKey.toUpperCase();
        var btn = el("button", "role-switch-btn" + (activeRoleWs === wsKey ? " is-active" : ""), shortLabel);
        btn.type = "button";
        btn.addEventListener("click", function () {
          activeRoleWs = wsKey;
          showWorkspaceMessage("", "");
          renderRoleWorkspace();
        });
        switcher.appendChild(btn);
      });
      container.appendChild(switcher);
    }

    if (activeRoleWs === "admin") {
      renderAdminToolsWorkspace(container, workspaceState.audit || []);
    } else if (activeRoleWs === "ceo") {
      renderCeoWorkspace(container, data.executive || [], summary, canEdit);
    } else if (activeRoleWs === "cfo") {
      renderFinancialManagement(container, data.finance || [], data.budgets || [], canEdit, false);
    } else if (activeRoleWs === "cpo") {
      renderCpoWorkspace(container, data.projects || [], canEdit);
    } else if (activeRoleWs === "chro") {
      renderChroWorkspace(container, data.hr || [], canEdit);
    } else if (activeRoleWs === "coo") {
      renderCooWorkspace(container, data.operations || [], canEdit);
    } else if (activeRoleWs === "ciso") {
      renderCisoWorkspace(container, data.security || [], canEdit);
    } else if (activeRoleWs === "cmo") {
      renderCmoWorkspace(container, data.marketing || [], canEdit);
    }
  }

  function renderAdminToolsWorkspace(container, auditEntries) {
    container.appendChild(makeKpiRow([
      { title: "Role Suites Active", value: "8", sub: "Admin + 7 Executive Roles" },
      { title: "Audit Events", value: String(auditEntries.length), sub: "Tracked system & role actions" },
      { title: "Backup Format", value: "JSON", sub: "Full server-side snapshot" },
      { title: "Production Domain", value: "silabs.com.ng", sub: "HosterCity cPanel ready" }
    ]));

    var toolsPanel = makePanel("Admin System Tools & Backups", "Platform Maintenance");
    var toolsGrid = el("div", "admin-tools-grid");

    var backupCard = el("div", "tool-action-card");
    backupCard.appendChild(el("h3", "", "Export Full Workspace Backup"));
    backupCard.appendChild(el("p", "", "Download a JSON snapshot of analytics, financial ledger, projects, HR roster, notices, APK metadata, and user records (passwords excluded)."));
    var backupBtn = el("button", "portal-btn portal-btn-primary portal-btn-sm", "Download JSON Backup ↓");
    backupBtn.type = "button";
    backupBtn.addEventListener("click", function () {
      apiFetch("/api/portal/admin/backup").then(function (res) {
        if (!res.ok) { throw new Error("Backup failed"); }
        return res.blob();
      }).then(function (blob) {
        var url = URL.createObjectURL(blob);
        var a = document.createElement("a");
        a.href = url;
        a.download = "silabs-workspace-backup-" + new Date().toISOString().slice(0, 10) + ".json";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showWorkspaceMessage("", "Workspace backup snapshot downloaded.");
      }).catch(function () {
        showWorkspaceMessage("Could not export backup snapshot.", "");
      });
    });
    backupCard.appendChild(backupBtn);

    var quickCard = el("div", "tool-action-card");
    quickCard.appendChild(el("h3", "", "Quick Administration Shortcuts"));
    quickCard.appendChild(el("p", "", "Jump straight to team access provisioning or Android APK release management."));
    var quickActions = el("div", "dir-actions");
    var toUsers = el("button", "portal-btn portal-btn-light portal-btn-sm", "Manage Users →");
    toUsers.type = "button";
    toUsers.addEventListener("click", function () { switchTab("users"); });
    var toApks = el("button", "portal-btn portal-btn-light portal-btn-sm", "Manage APKs →");
    toApks.type = "button";
    toApks.addEventListener("click", function () { switchTab("apks"); });
    quickActions.appendChild(toUsers);
    quickActions.appendChild(toApks);
    quickCard.appendChild(quickActions);

    toolsGrid.appendChild(backupCard);
    toolsGrid.appendChild(quickCard);
    toolsPanel.appendChild(toolsGrid);
    container.appendChild(toolsPanel);

    var auditPanel = makePanel("Workspace Audit Log", "Latest administrative & department actions");
    if (!auditEntries.length) {
      auditPanel.appendChild(el("p", "portal-empty", "No administrative or department actions recorded yet."));
    } else {
      var filterRow = el("div", "audit-filter-row");
      var filterInput = el("input", "audit-filter-input");
      filterInput.type = "search";
      filterInput.placeholder = "Filter audit log by actor, role, action, or target...";
      filterInput.setAttribute("aria-label", "Filter audit log");
      filterInput.value = auditFilterQuery;
      var countLabel = el("span", "notice-meta", "");
      filterRow.appendChild(filterInput);
      filterRow.appendChild(countLabel);
      auditPanel.appendChild(filterRow);

      var auditHost = el("div");
      auditPanel.appendChild(auditHost);

      function renderAuditRows() {
        auditHost.textContent = "";
        var aq = auditFilterQuery.trim().toLowerCase();
        var filtered = auditEntries.filter(function (row) {
          if (!aq) { return true; }
          var hay = [row.actor, row.actorRole, row.action, row.target, row.timestamp].join(" ").toLowerCase();
          return hay.indexOf(aq) !== -1;
        });
        countLabel.textContent = filtered.length + " matching event" + (filtered.length === 1 ? "" : "s");
        if (!filtered.length) {
          auditHost.appendChild(el("p", "portal-empty", "No audit events match your filter."));
          return;
        }
        var wrap = el("div", "table-wrap");
        var table = el("table", "portal-table");
        var thead = el("thead");
        var htr = el("tr");
        ["Actor", "Role", "Action", "Target", "Time (UTC)"].forEach(function (h) { htr.appendChild(el("th", "", h)); });
        thead.appendChild(htr);
        table.appendChild(thead);
        var tbody = el("tbody");
        filtered.slice(0, 40).forEach(function (row) {
          var tr = el("tr");
          var tdA = el("td");
          tdA.appendChild(el("strong", "", row.actor || ""));
          var tdR = el("td");
          tdR.appendChild(el("span", "event-pill", String(row.actorRole || "").toUpperCase()));
          tr.appendChild(tdA);
          tr.appendChild(tdR);
          tr.appendChild(el("td", "", row.action || ""));
          tr.appendChild(el("td", "", row.target || ""));
          tr.appendChild(el("td", "", String(row.timestamp || "").slice(0, 19)));
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        wrap.appendChild(table);
        auditHost.appendChild(wrap);
      }

      filterInput.addEventListener("input", function () {
        auditFilterQuery = filterInput.value;
        renderAuditRows();
      });
      renderAuditRows();
    }
    container.appendChild(auditPanel);
    renderWorkspaceStandardsPanel(container);
  }

  function renderWorkspaceStandardsPanel(container) {
    var panel = makePanel("Workspace Uniformity Standards", "Shared design, session, and folder contract across all 8 executive workspaces");
    var toolbar = el("div", "dir-actions");
    toolbar.style.marginBottom = "12px";
    var recheckBtn = el("button", "portal-btn portal-btn-light portal-btn-sm", "Re-check all 8 folders");
    recheckBtn.type = "button";
    var copyCmdBtn = el("button", "portal-btn portal-btn-light portal-btn-sm", "Copy check command");
    copyCmdBtn.type = "button";
    copyCmdBtn.addEventListener("click", function () {
      if (navigator.clipboard) {
        navigator.clipboard.writeText("npm run check:workspaces").then(function () {
          copyCmdBtn.textContent = "Copied!";
          setTimeout(function () { copyCmdBtn.textContent = "Copy check command"; }, 1800);
        }).catch(function () {});
      }
    });
    var syncCmdBtn = el("button", "portal-btn portal-btn-light portal-btn-sm", "Copy shell sync command");
    syncCmdBtn.type = "button";
    syncCmdBtn.addEventListener("click", function () {
      if (navigator.clipboard) {
        navigator.clipboard.writeText("node portal/workspaces/check-workspaces.mjs --sync-shell").then(function () {
          syncCmdBtn.textContent = "Copied!";
          setTimeout(function () { syncCmdBtn.textContent = "Copy shell sync command"; }, 1800);
        }).catch(function () {});
      }
    });
    var summaryText = el("span", "notice-meta", "Checking executive workspace folders...");
    toolbar.appendChild(recheckBtn);
    toolbar.appendChild(copyCmdBtn);
    toolbar.appendChild(syncCmdBtn);
    toolbar.appendChild(summaryText);
    panel.appendChild(toolbar);

    var body = el("div", "");
    panel.appendChild(body);
    container.appendChild(panel);

    function loadReport() {
      summaryText.textContent = "Checking executive workspace folders...";
      apiFetch("/api/portal/workspace-standards").then(function (res) {
        if (!res.ok) { throw new Error("Failed"); }
        return res.json();
      }).then(function (report) {
        while (body.firstChild) { body.removeChild(body.firstChild); }
        summaryText.textContent = "Standard v" + (report.standardVersion || "1.0.0") + " · " + String(report.compliantCount || 0) + "/" + String(report.totalWorkspaces || 8) + " compliant";
        var wrap = el("div", "table-wrap");
        var table = el("table", "portal-table");
        var thead = el("thead");
        var htr = el("tr");
        ["Role / Folder", "Owner", "Build Status", "Uniformity", "Notes / Issues", "Open"].forEach(function (h) {
          htr.appendChild(el("th", "", h));
        });
        thead.appendChild(htr);
        table.appendChild(thead);
        var tbody = el("tbody");
        (report.workspaces || []).forEach(function (ws) {
          var tr = el("tr");
          var tdRole = el("td");
          tdRole.appendChild(el("strong", "", ws.short || ws.id));
          tdRole.appendChild(el("span", "customer-subline", "/portal/workspaces/" + ws.id + "/"));
          tr.appendChild(tdRole);

          tr.appendChild(el("td", "", ws.owner || "—"));

          var tdBuild = el("td");
          tdBuild.appendChild(el("span", "event-pill", String(ws.status || "building").toUpperCase() + (ws.standardVersion ? " · v" + ws.standardVersion : "")));
          tr.appendChild(tdBuild);

          var tdComp = el("td");
          tdComp.appendChild(el("span", "share-status-text " + (ws.compliant ? "is-active-state" : "is-paused-state"), ws.compliant ? "Aligned (" + ws.passedCount + " ok)" : "Drift (" + ws.issueCount + ")"));
          tr.appendChild(tdComp);

          var tdNotes = el("td");
          if (ws.compliant) {
            tdNotes.appendChild(el("span", "notice-meta", "Matches shared design, login & security rules."));
          } else {
            (ws.issues || []).forEach(function (iss) {
              tdNotes.appendChild(el("div", "notice-meta", iss.code + ": " + iss.message));
            });
          }
          tr.appendChild(tdNotes);

          var tdOpen = el("td");
          if (/^[a-z]+$/.test(String(ws.id || ""))) {
            var openLink = el("a", "portal-btn portal-btn-light portal-btn-sm", "Open ↗");
            openLink.href = "/portal/workspaces/" + ws.id + "/";
            tdOpen.appendChild(openLink);
          }
          tr.appendChild(tdOpen);
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        wrap.appendChild(table);
        body.appendChild(wrap);
      }).catch(function () {
        summaryText.textContent = "Could not load workspace standards check.";
      });
    }

    recheckBtn.addEventListener("click", loadReport);
    loadReport();
  }

  function renderCeoWorkspace(container, execList, summary, canEdit) {
    container.appendChild(makeKpiRow([
      { title: "Net Cash Flow", value: formatNgn(summary.netCashFlow), sub: String(summary.pendingFinance || 0) + " pending finance items" },
      { title: "Active Projects", value: String(summary.activeProjects || 0), sub: String(summary.totalProjects || 0) + " total deliverables" },
      { title: "Active Personnel", value: String(summary.activeStaff || 0), sub: String(summary.totalStaff || 0) + " total roster" },
      { title: "Sales Pipeline", value: formatNgn(summary.pipelineValue), sub: String(summary.openSecurity || 0) + " open security alerts" }
    ]));

    if (canEdit) {
      var addPanel = makePanel("Add Strategic / R&D Initiative", "CEO & CTO Architecture Roadmap");
      var form = el("form", "portal-form");
      var grid = el("div", "portal-form-grid");
      var fTitle = makeInputField("Initiative Title", "title", "text", { required: true, maxLength: 100, placeholder: "e.g. Offline-First AI SDK v2" });
      var fStream = makeInputField("Stream", "stream", "text", { maxLength: 50, value: "Architecture & R&D" });
      var fQuarter = makeInputField("Target Quarter", "targetQuarter", "text", { maxLength: 24, value: "Q1 2027" });
      var fStatus = makeSelectField("Status", "status", ["Planning", "Active", "Completed"], "Planning");
      var fNotes = makeInputField("Strategic Notes", "notes", "textarea", { rows: 2, maxLength: 240, placeholder: "Technical architecture goals or business outcomes..." });
      grid.appendChild(fTitle.label);
      grid.appendChild(fStream.label);
      grid.appendChild(fQuarter.label);
      grid.appendChild(fStatus.label);
      form.appendChild(grid);
      form.appendChild(fNotes.label);
      var subBtn = el("button", "portal-btn portal-btn-primary", "Add Initiative");
      subBtn.type = "submit";
      form.appendChild(el("div")).appendChild(subBtn);
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        workspacePost("executive", {
          title: fTitle.input.value.trim(),
          stream: fStream.input.value.trim(),
          targetQuarter: fQuarter.input.value.trim(),
          status: fStatus.input.value,
          notes: fNotes.input.value.trim()
        }, "Executive initiative added.");
      });
      addPanel.appendChild(form);
      container.appendChild(addPanel);
    }

    var listPanel = makePanel("Executive & R&D Roadmap", execList.length + " initiatives");
    var listWrap = el("div", "notices-list");
    execList.forEach(function (ex) {
      var card = el("article", "notice-card");
      var head = el("div", "notice-head");
      var left = el("div");
      left.appendChild(el("span", "event-pill", (ex.stream || "") + " · " + (ex.targetQuarter || "")));
      left.appendChild(el("h3", "", ex.title || ""));
      head.appendChild(left);
      head.appendChild(el("span", "status-pill-ws " + (ex.status === "Completed" ? "status-active" : "event-pill"), ex.status || ""));
      card.appendChild(head);
      card.appendChild(el("p", "", ex.notes || ""));
      if (canEdit) {
        var actions = el("div", "dir-actions");
        var sel = el("select", "inline-select");
        ["Planning", "Active", "Completed"].forEach(function (st) {
          var o = el("option", "", st);
          o.value = st;
          if (ex.status === st) { o.selected = true; }
          sel.appendChild(o);
        });
        var upd = el("button", "portal-btn portal-btn-light portal-btn-sm", "Update");
        upd.type = "button";
        upd.addEventListener("click", function () { workspacePatch("executive", ex.id, { status: sel.value }); });
        var del = el("button", "portal-btn portal-btn-danger portal-btn-sm", "Remove");
        del.type = "button";
        del.addEventListener("click", function () { workspaceDelete("executive", ex.id); });
        actions.appendChild(sel);
        actions.appendChild(upd);
        actions.appendChild(del);
        card.appendChild(actions);
      }
      listWrap.appendChild(card);
    });
    listPanel.appendChild(listWrap);
    container.appendChild(listPanel);
    renderWorkspaceStandardsPanel(container);
  }

  function csvCell(val) {
    var s = String(val === undefined || val === null ? "" : val);
    if (/^[=+\-@\t\r]/.test(s)) { s = "'" + s; }
    return '"' + s.replace(/"/g, '""') + '"';
  }

  function exportLedgerCsv(rows) {
    var lines = [["Date", "Reference", "Type", "Description", "Category", "Amount_NGN", "Status", "Notes"].join(",")];
    rows.forEach(function (r) {
      lines.push([
        csvCell(r.date || ""),
        csvCell(r.reference || ""),
        csvCell(r.type || ""),
        csvCell(r.title || ""),
        csvCell(r.category || ""),
        String(Math.round(Number(r.amount || 0))),
        csvCell(r.status || ""),
        csvCell(r.notes || "")
      ].join(","));
    });
    var blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "silabs-financial-ledger-" + new Date().toISOString().slice(0, 10) + ".csv";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showWorkspaceMessage("", "Financial ledger CSV exported.");
  }

  function renderFinancialManagement(container, finList, budgetList, canEdit, standalone) {
    if (!container) { return; }
    if (standalone) {
      container.textContent = "";
    }

    var totalInc = 0;
    var totalExp = 0;
    var pending = 0;
    var incCount = 0;
    var expCount = 0;
    var spendByCategory = {};

    finList.forEach(function (r) {
      var a = Math.max(0, Number(r.amount || 0));
      if (r.type === "income") {
        totalInc += a;
        incCount += 1;
      } else {
        totalExp += a;
        expCount += 1;
        var cat = r.category || "Operations";
        spendByCategory[cat] = (spendByCategory[cat] || 0) + a;
      }
      if (r.status === "Pending") { pending += 1; }
    });

    var totalAllocated = 0;
    var totalBudgetSpent = 0;
    (budgetList || []).forEach(function (b) {
      totalAllocated += Math.max(0, Number(b.allocated || 0));
      totalBudgetSpent += (spendByCategory[b.category] || 0);
    });
    var budgetPct = totalAllocated > 0 ? Math.round((totalBudgetSpent / totalAllocated) * 100) : 0;

    if (standalone) {
      var top = el("div", "portal-dash-top");
      var topLeft = el("div");
      topLeft.appendChild(el("span", "portal-kicker", "FINANCIAL MANAGEMENT"));
      topLeft.appendChild(el("h1", "", "Budgets, Expense Logs & Cash Flow"));
      var subP = el("p", "portal-sub", "Track category budgets, review expense and income logs, and monitor NGN cash flow trends.");
      subP.style.margin = "0";
      topLeft.appendChild(subP);
      top.appendChild(topLeft);

      var controls = el("div", "portal-dash-controls");
      var exportBtn = el("button", "portal-btn portal-btn-light", "Export CSV ↓");
      exportBtn.type = "button";
      exportBtn.addEventListener("click", function () { exportLedgerCsv(finList); });
      controls.appendChild(exportBtn);
      if (!canEdit) {
        controls.appendChild(el("span", "role-pill role-pill-viewer", "READ-ONLY VIEW"));
      }
      top.appendChild(controls);
      container.appendChild(top);
    }

    container.appendChild(makeKpiRow([
      { title: "Total Cash Inflow", value: formatNgn(totalInc), sub: incCount + " revenue entries" },
      { title: "Total Expenses", value: formatNgn(totalExp), sub: expCount + " logged outflows" },
      { title: "Net Cash Flow", value: (totalInc - totalExp < 0 ? "-" : "") + formatNgn(Math.abs(totalInc - totalExp)), sub: pending + " pending approval" },
      { title: "Budget Utilization", value: budgetPct + "%", sub: formatNgn(totalBudgetSpent) + " of " + formatNgn(totalAllocated) + " allocated" }
    ]));

    // Recharts interactive charts mount target
    var chartsHost = el("section", "");
    chartsHost.id = standalone ? "finance-charts-root" : "role-finance-charts-root";
    container.appendChild(chartsHost);
    if (window.SilabsFinanceCharts && typeof window.SilabsFinanceCharts.mount === "function") {
      window.SilabsFinanceCharts.mount(chartsHost, { entries: finList, budgets: budgetList || [] });
    } else {
      var fallbackPanel = makePanel("Cash Flow & Budget Charts", "Recharts visualization");
      fallbackPanel.appendChild(el("p", "portal-empty", "Charts bundle is loading. Refresh if charts do not appear."));
      chartsHost.appendChild(fallbackPanel);
    }

    // Budget Tracking Panel
    var budgetPanel = makePanel("Budget Tracking & Category Limits", (budgetList || []).length + " active categories");
    var bListWrap = el("div", "budget-list");
    if (!budgetList || !budgetList.length) {
      bListWrap.appendChild(el("p", "portal-empty", "No category budgets set yet. Add a budget target below to monitor spending."));
    } else {
      budgetList.forEach(function (b) {
        var alloc = Math.max(0, Number(b.allocated || 0));
        var spent = spendByCategory[b.category] || 0;
        var remaining = alloc - spent;
        var pct = alloc > 0 ? Math.round((spent / alloc) * 100) : 0;
        var barPct = Math.min(100, Math.max(0, pct));
        var healthClass = pct > 100 ? "budget-over" : (pct >= 80 ? "budget-warn" : "budget-ok");
        var fillClass = pct > 100 ? "is-over" : (pct >= 80 ? "is-warn" : "is-ok");
        var healthLabel = pct > 100 ? "Over Budget" : (pct >= 80 ? "Near Limit" : "On Track");

        var row = el("article", "budget-row");
        var head = el("div", "budget-row-head");

        var left = el("div", "budget-row-title");
        left.appendChild(el("strong", "", b.category || ""));
        left.appendChild(el("span", "budget-row-meta", (b.period || "Monthly") + (b.notes ? " · " + b.notes : "")));

        var right = el("div", "budget-row-numbers");
        right.appendChild(el("span", "", "Spent: " + formatNgn(spent) + " / " + formatNgn(alloc)));
        right.appendChild(el("span", "budget-row-meta", remaining >= 0 ? ("Remaining: " + formatNgn(remaining)) : ("Over by: " + formatNgn(Math.abs(remaining)))));
        right.appendChild(el("span", "budget-status-text " + healthClass, pct + "% · " + healthLabel));

        head.appendChild(left);
        head.appendChild(right);
        row.appendChild(head);

        var track = el("div", "progress-track");
        var fill = el("div", "progress-fill " + fillClass);
        fill.style.width = barPct + "%";
        track.appendChild(fill);
        row.appendChild(track);

        if (canEdit) {
          var actions = el("div", "dir-actions");
          var limitIn = el("input", "inline-pw-input");
          limitIn.type = "number";
          limitIn.min = "1";
          limitIn.value = String(alloc);
          limitIn.setAttribute("aria-label", "Allocated budget for " + (b.category || ""));
          var perSel = el("select", "inline-select");
          ["Monthly", "Quarterly", "Annual"].forEach(function (pr) {
            var o = el("option", "", pr);
            o.value = pr;
            if ((b.period || "Monthly") === pr) { o.selected = true; }
            perSel.appendChild(o);
          });
          var updBtn = el("button", "portal-btn portal-btn-light portal-btn-sm", "Update Limit");
          updBtn.type = "button";
          updBtn.addEventListener("click", function () {
            workspacePatch("budgets", b.id, { allocated: Number(limitIn.value || 0), period: perSel.value });
          });
          var delBtn = el("button", "portal-btn portal-btn-danger portal-btn-sm", "Remove");
          delBtn.type = "button";
          delBtn.addEventListener("click", function () {
            workspaceDelete("budgets", b.id);
          });
          actions.appendChild(limitIn);
          actions.appendChild(perSel);
          actions.appendChild(updBtn);
          actions.appendChild(delBtn);
          row.appendChild(actions);
        }
        bListWrap.appendChild(row);
      });
    }
    budgetPanel.appendChild(bListWrap);

    if (canEdit) {
      var addBudgetWrap = el("div", "budget-divider");
      var bForm = el("form", "portal-form");
      var bGrid = el("div", "portal-form-grid");
      var bCat = makeSelectField("Budget Category", "category", ["Infrastructure", "Operations", "Payroll", "Marketing", "Tax & Compliance", "Software & R&D", "Travel & Logistics"], "Infrastructure");
      var bPer = makeSelectField("Budget Period", "period", ["Monthly", "Quarterly", "Annual"], "Monthly");
      var bAlloc = makeInputField("Allocated Limit (₦ NGN)", "allocated", "number", { required: true, min: 1, placeholder: "200000" });
      var bNotes = makeInputField("Budget Notes", "notes", "text", { maxLength: 240, placeholder: "Scope or cost center notes..." });
      bGrid.appendChild(bCat.label);
      bGrid.appendChild(bPer.label);
      bGrid.appendChild(bAlloc.label);
      bGrid.appendChild(bNotes.label);
      bForm.appendChild(bGrid);
      var bBtn = el("button", "portal-btn portal-btn-primary portal-btn-sm", "Add Budget Target");
      bBtn.type = "submit";
      bForm.appendChild(el("div")).appendChild(bBtn);
      bForm.addEventListener("submit", function (e) {
        e.preventDefault();
        workspacePost("budgets", {
          category: bCat.input.value,
          period: bPer.input.value,
          allocated: Number(bAlloc.input.value || 0),
          notes: bNotes.input.value.trim()
        }, "Budget target saved.");
      });
      addBudgetWrap.appendChild(bForm);
      budgetPanel.appendChild(addBudgetWrap);
    }
    container.appendChild(budgetPanel);

    // Log Expense / Income + NGN Invoice Estimator
    var topGrid = el("section", "portal-grid-2");
    var fType, fAmount, fTitle;
    var categoryList = ["Infrastructure", "Operations", "Payroll", "Marketing", "Tax & Compliance", "Software & R&D", "Client Revenue", "Product Sales"];
    (budgetList || []).forEach(function (b) {
      if (b.category && categoryList.indexOf(b.category) === -1) {
        categoryList.push(b.category);
      }
    });

    if (canEdit) {
      var formPanel = makePanel("Log Expense or Cash Inflow", "Syncs directly with budgets & cash flow charts");
      var form = el("form", "portal-form");
      var g1 = el("div", "portal-form-grid");
      fType = makeSelectField("Entry Type", "type", [["expense", "Expense / Outflow"], ["income", "Income / Cash Inflow"]], "expense");
      fAmount = makeInputField("Amount (₦ NGN)", "amount", "number", { required: true, min: 1, placeholder: "150000" });
      g1.appendChild(fType.label);
      g1.appendChild(fAmount.label);
      fTitle = makeInputField("Description", "title", "text", { required: true, maxLength: 100, placeholder: "e.g. Monthly Cloud Hosting Renewal" });
      var g2 = el("div", "portal-form-grid");
      var fCat = makeSelectField("Category", "category", categoryList, "Infrastructure");
      var fStatus = makeSelectField("Status", "status", ["Pending", "Approved", "Paid"], "Pending");
      var fRef = makeInputField("Reference / Invoice #", "reference", "text", { maxLength: 40, placeholder: "EXP-SL-2026-09" });
      var fDate = makeInputField("Date", "date", "date", { value: new Date().toISOString().slice(0, 10) });
      g2.appendChild(fCat.label);
      g2.appendChild(fStatus.label);
      g2.appendChild(fRef.label);
      g2.appendChild(fDate.label);
      var fNotes = makeInputField("Notes", "notes", "textarea", { rows: 2, maxLength: 240, placeholder: "Payment channel, vendor, or tax details..." });
      form.appendChild(g1);
      form.appendChild(fTitle.label);
      form.appendChild(g2);
      form.appendChild(fNotes.label);
      var saveBtn = el("button", "portal-btn portal-btn-primary", "Save Entry");
      saveBtn.type = "submit";
      form.appendChild(el("div")).appendChild(saveBtn);
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        workspacePost("finance", {
          type: fType.input.value,
          amount: Number(fAmount.input.value || 0),
          title: fTitle.input.value.trim(),
          category: fCat.input.value,
          status: fStatus.input.value,
          reference: fRef.input.value.trim(),
          date: fDate.input.value,
          notes: fNotes.input.value.trim()
        }, "Financial entry saved.");
      });
      formPanel.appendChild(form);
      topGrid.appendChild(formPanel);
    }

    var invPanel = makePanel("NGN Invoice & VAT Estimator", "7.5% Nigeria VAT helper");
    var invWrap = el("div", "portal-form");
    var invClient = makeInputField("Client / Organization", "invClient", "text", { placeholder: "e.g. Acme Nigeria Ltd" });
    var invItem = makeInputField("Service / Deliverable", "invItem", "text", { placeholder: "e.g. Custom Web Platform Setup" });
    var invGrid = el("div", "portal-form-grid");
    var invSub = makeInputField("Subtotal (₦)", "invSub", "number", { min: 0, value: 250000 });
    var invVat = makeSelectField("VAT Rate", "invVat", [["0.075", "7.5% Standard VAT"], ["0", "0% Exempt / Zero-rated"]], "0.075");
    invGrid.appendChild(invSub.label);
    invGrid.appendChild(invVat.label);
    var previewBox = el("div", "invoice-summary-box tabular-nums", "");
    function calcInv() {
      var sub = Math.max(0, Math.round(Number(invSub.input.value || 0)));
      var vat = Math.round(sub * Number(invVat.input.value || 0));
      var tot = sub + vat;
      previewBox.textContent = "Subtotal: " + formatNgn(sub) + " · VAT: " + formatNgn(vat) + " · Total: " + formatNgn(tot);
      return { sub: sub, vat: vat, tot: tot };
    }
    invSub.input.addEventListener("input", calcInv);
    invVat.input.addEventListener("change", calcInv);
    calcInv();

    var invActions = el("div", "dir-actions");
    var copyInvBtn = el("button", "portal-btn portal-btn-light portal-btn-sm", "Copy Invoice Summary");
    copyInvBtn.type = "button";
    copyInvBtn.addEventListener("click", function () {
      var res = calcInv();
      if (!navigator.clipboard) { return; }
      var c = invClient.input.value.trim() || "Client";
      var d = invItem.input.value.trim() || "Technology Services";
      var text = "Silabs And Co Technologies Ltd Invoice\nClient: " + c + "\nItem: " + d + "\nSubtotal: NGN " + res.sub.toLocaleString() + "\nVAT: NGN " + res.vat.toLocaleString() + "\nTotal Due: NGN " + res.tot.toLocaleString();
      navigator.clipboard.writeText(text).then(function () {
        copyInvBtn.textContent = "Copied!";
        setTimeout(function () { copyInvBtn.textContent = "Copy Invoice Summary"; }, 1800);
      }).catch(function () {});
    });
    invActions.appendChild(copyInvBtn);
    if (canEdit && fType && fAmount && fTitle) {
      var fillBtn = el("button", "portal-btn portal-btn-primary portal-btn-sm", "Fill Entry Form →");
      fillBtn.type = "button";
      fillBtn.addEventListener("click", function () {
        var res = calcInv();
        fType.input.value = "income";
        fAmount.input.value = String(res.tot);
        fTitle.input.value = (invClient.input.value.trim() || "Client") + " — " + (invItem.input.value.trim() || "Invoice");
      });
      invActions.appendChild(fillBtn);
    }
    invWrap.appendChild(invClient.label);
    invWrap.appendChild(invItem.label);
    invWrap.appendChild(invGrid);
    invWrap.appendChild(previewBox);
    invWrap.appendChild(invActions);
    invPanel.appendChild(invWrap);
    topGrid.appendChild(invPanel);
    container.appendChild(topGrid);

    // Filterable Expense & Cash Flow Logs
    var ledgerCountSpan = el("span", "", finList.length + " records");
    var ledgerPanel = el("section", "portal-panel");
    var ledgerHead = el("div", "panel-head");
    ledgerHead.appendChild(el("h2", "", "Expense & Cash Flow Ledger"));
    ledgerHead.appendChild(ledgerCountSpan);
    ledgerPanel.appendChild(ledgerHead);

    var toolbar = el("div", "finance-toolbar");
    var seg = el("div", "segmented-control");
    seg.setAttribute("role", "group");
    seg.setAttribute("aria-label", "Filter ledger by entry type");
    var segButtons = [];
    [["all", "All Entries"], ["expense", "Expenses"], ["income", "Income"]].forEach(function (pair) {
      var b = el("button", "segmented-btn" + (financeFilters.type === pair[0] ? " is-active" : ""), pair[1]);
      b.type = "button";
      b.addEventListener("click", function () {
        financeFilters.type = pair[0];
        segButtons.forEach(function (sb) {
          sb.btn.classList.toggle("is-active", sb.key === financeFilters.type);
        });
        renderLedgerRows();
      });
      segButtons.push({ key: pair[0], btn: b });
      seg.appendChild(b);
    });

    var filterControls = el("div", "finance-filters");
    var searchIn = el("input", "finance-search-input");
    searchIn.type = "search";
    searchIn.placeholder = "Search description, reference, or notes...";
    searchIn.value = financeFilters.query;
    searchIn.addEventListener("input", function () {
      financeFilters.query = searchIn.value;
      renderLedgerRows();
    });

    var catSel = el("select", "inline-select");
    var allCatOpt = el("option", "", "All Categories");
    allCatOpt.value = "all";
    catSel.appendChild(allCatOpt);
    var seenCats = {};
    finList.forEach(function (r) {
      var c = r.category || "Operations";
      if (!seenCats[c]) {
        seenCats[c] = true;
        var opt = el("option", "", c);
        opt.value = c;
        if (financeFilters.category === c) { opt.selected = true; }
        catSel.appendChild(opt);
      }
    });
    catSel.addEventListener("change", function () {
      financeFilters.category = catSel.value;
      renderLedgerRows();
    });

    var statusSel = el("select", "inline-select");
    [["all", "All Statuses"], ["Pending", "Pending"], ["Approved", "Approved"], ["Paid", "Paid"]].forEach(function (pair) {
      var o = el("option", "", pair[1]);
      o.value = pair[0];
      if (financeFilters.status === pair[0]) { o.selected = true; }
      statusSel.appendChild(o);
    });
    statusSel.addEventListener("change", function () {
      financeFilters.status = statusSel.value;
      renderLedgerRows();
    });

    filterControls.appendChild(searchIn);
    filterControls.appendChild(catSel);
    filterControls.appendChild(statusSel);
    toolbar.appendChild(seg);
    toolbar.appendChild(filterControls);
    ledgerPanel.appendChild(toolbar);

    var tableHost = el("div", "");
    ledgerPanel.appendChild(tableHost);

    function renderLedgerRows() {
      tableHost.textContent = "";
      var q = financeFilters.query.trim().toLowerCase();
      var filtered = finList.filter(function (f) {
        if (financeFilters.type !== "all" && f.type !== financeFilters.type) { return false; }
        if (financeFilters.category !== "all" && (f.category || "Operations") !== financeFilters.category) { return false; }
        if (financeFilters.status !== "all" && f.status !== financeFilters.status) { return false; }
        if (q) {
          var hay = [f.title, f.reference, f.category, f.notes, f.date].join(" ").toLowerCase();
          if (hay.indexOf(q) === -1) { return false; }
        }
        return true;
      });

      ledgerCountSpan.textContent = filtered.length + " of " + finList.length + " records";
      if (!filtered.length) {
        tableHost.appendChild(el("p", "portal-empty", "No matching expense or cash flow records found. Adjust filters or log a new entry above."));
        return;
      }

      var tWrap = el("div", "table-wrap");
      var table = el("table", "portal-table");
      var thead = el("thead");
      var htr = el("tr");
      ["Date / Ref", "Description", "Category", "Amount (₦)", "Status", "Actions"].forEach(function (h, idx) {
        htr.appendChild(el("th", idx === 3 ? "text-right" : "", h));
      });
      thead.appendChild(htr);
      table.appendChild(thead);
      var tbody = el("tbody");
      filtered.forEach(function (f) {
        var isInc = f.type === "income";
        var tr = el("tr");
        var tdDate = el("td", "tabular-nums");
        tdDate.appendChild(el("div", "", f.date || ""));
        if (f.reference) {
          tdDate.appendChild(el("small", "notice-meta", f.reference));
        }
        tr.appendChild(tdDate);

        var tdDesc = el("td");
        tdDesc.appendChild(el("strong", "", f.title || ""));
        if (f.notes) {
          tdDesc.appendChild(document.createElement("br"));
          tdDesc.appendChild(el("small", "notice-meta", f.notes));
        }
        tr.appendChild(tdDesc);
        tr.appendChild(el("td", "", f.category || ""));

        var tdAmt = el("td", "text-right tabular-nums");
        var amtStrong = el("strong", "", (isInc ? "+" : "-") + formatNgn(f.amount));
        amtStrong.style.color = isInc ? "#0c6d4a" : "#9d1c1c";
        tdAmt.appendChild(amtStrong);
        tr.appendChild(tdAmt);

        var tdSt = el("td");
        var stClass = f.status === "Paid" ? "budget-ok" : (f.status === "Approved" ? "budget-warn" : "notice-meta");
        tdSt.appendChild(el("span", "budget-status-text " + stClass, f.status || ""));
        tr.appendChild(tdSt);

        var tdAct = el("td");
        if (canEdit) {
          var cell = el("div", "user-actions-cell");
          var sel = el("select", "inline-select");
          ["Pending", "Approved", "Paid"].forEach(function (st) {
            var o = el("option", "", st);
            o.value = st;
            if (f.status === st) { o.selected = true; }
            sel.appendChild(o);
          });
          var sv = el("button", "portal-btn portal-btn-light portal-btn-sm", "Save");
          sv.type = "button";
          sv.addEventListener("click", function () { workspacePatch("finance", f.id, { status: sel.value }); });
          var dl = el("button", "portal-btn portal-btn-danger portal-btn-sm", "Delete");
          dl.type = "button";
          dl.addEventListener("click", function () { workspaceDelete("finance", f.id); });
          cell.appendChild(sel);
          cell.appendChild(sv);
          cell.appendChild(dl);
          tdAct.appendChild(cell);
        } else {
          tdAct.appendChild(el("span", "notice-meta", "View only"));
        }
        tr.appendChild(tdAct);
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      tWrap.appendChild(table);
      tableHost.appendChild(tWrap);
    }

    renderLedgerRows();
    container.appendChild(ledgerPanel);

    var docsMount = el("div");
    docsMount.id = "branded-docs-mount";
    container.appendChild(docsMount);
    loadBrandedDocuments(docsMount, canEdit);
  }

  function docTypeTitle(type) {
    if (type === "invoice") { return "INVOICE"; }
    if (type === "receipt") { return "PAYMENT RECEIPT"; }
    return "QUOTATION";
  }

  function openPrintPreview(doc, settings) {
    var overlay = document.getElementById("print-doc-overlay");
    if (!overlay) { return; }
    overlay.textContent = "";
    var bs = settings || billingState.billingSettings || {};

    var toolbar = el("div", "print-toolbar");
    toolbar.appendChild(el("strong", "", docTypeTitle(doc.type) + " · " + (doc.docNumber || "")));
    var tbActions = el("div", "user-actions-cell");
    var printBtn = el("button", "portal-btn portal-btn-primary portal-btn-sm", "Print / Save as PDF");
    printBtn.type = "button";
    printBtn.addEventListener("click", function () { window.print(); });
    var closeBtn = el("button", "portal-btn portal-btn-light portal-btn-sm", "Close");
    closeBtn.type = "button";
    closeBtn.addEventListener("click", closePrintOverlay);
    tbActions.appendChild(printBtn);
    tbActions.appendChild(closeBtn);
    toolbar.appendChild(tbActions);
    overlay.appendChild(toolbar);

    var sheet = el("article", "print-sheet");

    var head = el("header", "ps-header");
    var brand = el("div", "ps-brand");
    var logo = document.createElement("img");
    logo.src = "/assets/silabs-official.webp";
    logo.alt = bs.companyName || "Silabs And Co Technologies Ltd";
    brand.appendChild(logo);
    var brandTxt = el("div");
    brandTxt.appendChild(el("h2", "", bs.companyName || "Silabs And Co Technologies Ltd"));
    brandTxt.appendChild(el("p", "", [bs.tagline || "Technology for Everyone", bs.domain || "https://silabs.com.ng"].join(" · ")));
    var contactLine = [bs.email, bs.phone, bs.tin ? ("TIN: " + bs.tin) : ""].filter(Boolean).join(" · ");
    if (contactLine) { brandTxt.appendChild(el("p", "", contactLine)); }
    brand.appendChild(brandTxt);

    var meta = el("div", "ps-doc-meta");
    meta.appendChild(el("div", "ps-doc-type", docTypeTitle(doc.type)));
    meta.appendChild(el("div", "ps-doc-num", doc.docNumber || ""));
    meta.appendChild(el("div", "ps-status", doc.status || "Draft"));
    head.appendChild(brand);
    head.appendChild(meta);
    sheet.appendChild(head);

    var parties = el("section", "ps-parties");
    var billTo = el("div", "ps-party-box");
    billTo.appendChild(el("h4", "", doc.type === "receipt" ? "Received From" : "Bill To"));
    billTo.appendChild(el("p", "", doc.customerName || ""));
    if (doc.customerContact && doc.customerContact !== doc.customerName) {
      billTo.appendChild(el("p", "", "Attn: " + doc.customerContact));
    }
    if (doc.customerEmail) { billTo.appendChild(el("p", "", doc.customerEmail)); }
    if (doc.customerPhone) { billTo.appendChild(el("p", "", doc.customerPhone)); }

    var dates = el("div", "ps-party-box");
    dates.appendChild(el("h4", "", "Document Details"));
    dates.appendChild(el("p", "", "Issue Date: " + (doc.issueDate || "")));
    dates.appendChild(el("p", "", (doc.type === "receipt" ? "Payment Date: " : "Valid / Due Date: ") + (doc.dueDate || "")));
    dates.appendChild(el("p", "", "Currency: Nigerian Naira (₦ NGN)"));
    if (bs.address) { dates.appendChild(el("p", "", "From: " + bs.address)); }
    parties.appendChild(billTo);
    parties.appendChild(dates);
    sheet.appendChild(parties);

    var table = el("table", "ps-table");
    var thead = el("thead");
    var htr = el("tr");
    ["Description", "Qty", "Unit Price (₦)", "Amount (₦)"].forEach(function (label, idx) {
      htr.appendChild(el("th", idx > 0 ? "text-right" : "", label));
    });
    thead.appendChild(htr);
    table.appendChild(thead);
    var tbody = el("tbody");
    (doc.items || []).forEach(function (it) {
      var tr = el("tr");
      var lineTotal = Math.round(Number(it.qty || 1) * Number(it.unitPrice || 0));
      tr.appendChild(el("td", "", it.description || ""));
      tr.appendChild(el("td", "text-right", String(it.qty || 1)));
      tr.appendChild(el("td", "text-right", formatNgn(it.unitPrice || 0)));
      tr.appendChild(el("td", "text-right", formatNgn(lineTotal)));
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    sheet.appendChild(table);

    var summaryGrid = el("section", "ps-summary-grid");
    var bankBox = el("div", "ps-bank-box");
    bankBox.appendChild(el("h4", "", doc.type === "receipt" ? "Payment Confirmation" : "Bank Transfer Details"));
    if (bs.bankName || bs.accountNumber) {
      if (bs.bankName) { bankBox.appendChild(el("p", "", "Bank: " + bs.bankName)); }
      if (bs.accountName) { bankBox.appendChild(el("p", "", "Account Name: " + bs.accountName)); }
      if (bs.accountNumber) { bankBox.appendChild(el("p", "", "Account Number: " + bs.accountNumber)); }
      if (bs.sortCode) { bankBox.appendChild(el("p", "", "Sort Code / Routing: " + bs.sortCode)); }
    } else {
      bankBox.appendChild(el("p", "", "Update your company bank details in Billing Settings to display transfer instructions here."));
    }
    if (bs.paymentNote) {
      bankBox.appendChild(el("p", "", bs.paymentNote));
    }

    var totals = el("div", "ps-totals");
    var subRow = el("div", "ps-total-row");
    subRow.appendChild(el("span", "", "Subtotal"));
    subRow.appendChild(el("strong", "", formatNgn(doc.subtotal || 0)));
    totals.appendChild(subRow);
    if (doc.vatEnabled) {
      var vatRow = el("div", "ps-total-row");
      vatRow.appendChild(el("span", "", "VAT (" + String(doc.vatRate !== undefined ? doc.vatRate : 7.5) + "%)"));
      vatRow.appendChild(el("strong", "", formatNgn(doc.vatAmount || 0)));
      totals.appendChild(vatRow);
    }
    var grandRow = el("div", "ps-total-row is-grand");
    grandRow.appendChild(el("span", "", doc.type === "receipt" ? "Amount Paid" : "Total Due"));
    grandRow.appendChild(el("span", "", formatNgn(doc.total || 0)));
    totals.appendChild(grandRow);

    summaryGrid.appendChild(bankBox);
    summaryGrid.appendChild(totals);
    sheet.appendChild(summaryGrid);

    if (doc.notes) {
      sheet.appendChild(el("p", "ps-notes", "Notes: " + doc.notes));
    }

    var footer = el("footer", "ps-footer");
    footer.appendChild(el("div", "", "Issued by " + (bs.companyName || "Silabs And Co Technologies Ltd") + " · " + (bs.domain || "https://silabs.com.ng")));
    var sig = el("div", "ps-sig");
    sig.appendChild(el("div", "ps-sig-line"));
    sig.appendChild(el("div", "", "Authorized Signatory"));
    footer.appendChild(sig);
    sheet.appendChild(footer);

    overlay.appendChild(sheet);
    overlay.classList.remove("hidden");
  }

  function loadBrandedDocuments(mount, canEdit) {
    if (!mount) { return Promise.resolve(); }
    return apiFetch("/api/portal/documents").then(function (res) {
      if (!res.ok) { return null; }
      return res.json();
    }).then(function (data) {
      if (!data) { return; }
      billingState = {
        documents: data.documents || [],
        billingSettings: data.billingSettings || {},
        customers: data.customers || []
      };
      renderBrandedDocuments(mount, canEdit);
    });
  }

  function renderBrandedDocuments(mount, canEdit) {
    mount.textContent = "";
    var docs = billingState.documents || [];
    var bs = billingState.billingSettings || {};
    var customers = billingState.customers || [];

    if (canEdit) {
      var builderPanel = makePanel("Quotes, Invoices & Receipts Builder", "Auto-numbered · Branded A4 PDF print · Optional " + String(bs.vatRate || 7.5) + "% VAT");
      var form = el("form", "portal-form");
      var pre = prefillQuoteCustomer;
      prefillQuoteCustomer = null;

      var topGrid = el("div", "portal-form-grid");
      var dType = makeSelectField("Document Type", "docType", [
        ["quote", "Quotation (QT)"],
        ["invoice", "Invoice (INV)"],
        ["receipt", "Payment Receipt (RCP)"]
      ], "quote");
      var custOpts = [["", "— Custom / Enter manually —"]].concat(customers.map(function (c) { return [c.id, c.name]; }));
      var dCustPick = makeSelectField("Link Customer (Optional)", "customerPick", custOpts, pre ? (pre.id || "") : "");
      var dCustName = makeInputField("Client / Organization", "customerName", "text", { required: true, maxLength: 100, value: pre ? (pre.name || "") : "", placeholder: "e.g. Royal Crest Suites" });
      var dCustEmail = makeInputField("Client Email", "customerEmail", "email", { maxLength: 100, value: pre ? (pre.email || "") : "", placeholder: "ops@client.ng" });
      var dCustPhone = makeInputField("Client Phone", "customerPhone", "text", { maxLength: 40, value: pre ? (pre.phone || "") : "", placeholder: "+234 803..." });
      var todayStr = new Date().toISOString().slice(0, 10);
      var dueStr = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
      var dIssue = makeInputField("Issue Date", "issueDate", "date", { value: todayStr });
      var dDue = makeInputField("Valid / Due Date", "dueDate", "date", { value: dueStr });
      var dNotes = makeInputField("Terms / Notes", "docNotes", "textarea", { rows: 2, maxLength: 360, placeholder: "Payment timeline, scope, or delivery milestones..." });

      [dType, dCustPick, dCustName, dCustEmail, dCustPhone, dIssue, dDue].forEach(function (f) { topGrid.appendChild(f.label); });
      form.appendChild(topGrid);

      var lineItemsData = [{
        description: pre ? ((pre.product || "Digital Solution") + " — Delivery & Setup") : "",
        qty: 1,
        unitPrice: pre ? Math.max(0, Number(pre.accountValue || 0)) : 0
      }];
      var itemsWrap = el("div", "doc-line-items");
      var vatCheck = document.createElement("input");
      vatCheck.type = "checkbox";
      vatCheck.checked = true;
      var vatLabel = el("label", "doc-vat-toggle");
      vatLabel.appendChild(vatCheck);
      vatLabel.appendChild(el("span", "", "Apply " + String(bs.vatRate !== undefined ? bs.vatRate : 7.5) + "% Nigeria VAT"));

      var totalsBar = el("div", "doc-totals-bar");
      function refreshTotals() {
        var sub = lineItemsData.reduce(function (acc, it) {
          return acc + (Math.max(0, Number(it.qty || 0)) * Math.max(0, Number(it.unitPrice || 0)));
        }, 0);
        sub = Math.round(sub);
        var rate = vatCheck.checked ? Number(bs.vatRate !== undefined ? bs.vatRate : 7.5) : 0;
        var vat = vatCheck.checked ? Math.round(sub * (rate / 100)) : 0;
        totalsBar.textContent = "";
        totalsBar.appendChild(el("span", "", "Subtotal: " + formatNgn(sub) + (vatCheck.checked ? (" · VAT (" + rate + "%): " + formatNgn(vat)) : " · VAT Exempt")));
        totalsBar.appendChild(el("strong", "", "Total: " + formatNgn(sub + vat)));
      }

      function renderLineInputs() {
        itemsWrap.textContent = "";
        lineItemsData.forEach(function (it, idx) {
          var row = el("div", "doc-line-row");
          var descIn = document.createElement("input");
          descIn.type = "text";
          descIn.placeholder = "Item / deliverable description";
          descIn.value = it.description;
          descIn.addEventListener("input", function () { it.description = descIn.value; });

          var qtyIn = document.createElement("input");
          qtyIn.type = "number";
          qtyIn.min = "0.01";
          qtyIn.step = "0.01";
          qtyIn.value = String(it.qty);
          qtyIn.addEventListener("input", function () { it.qty = Number(qtyIn.value || 1); refreshTotals(); });

          var priceIn = document.createElement("input");
          priceIn.type = "number";
          priceIn.min = "0";
          priceIn.placeholder = "Unit Price (₦)";
          priceIn.value = it.unitPrice ? String(it.unitPrice) : "";
          priceIn.addEventListener("input", function () { it.unitPrice = Number(priceIn.value || 0); refreshTotals(); });

          var rmBtn = el("button", "portal-btn portal-btn-danger portal-btn-sm", "×");
          rmBtn.type = "button";
          rmBtn.disabled = lineItemsData.length <= 1;
          rmBtn.addEventListener("click", function () {
            if (lineItemsData.length <= 1) { return; }
            lineItemsData.splice(idx, 1);
            renderLineInputs();
            refreshTotals();
          });

          row.appendChild(descIn);
          row.appendChild(qtyIn);
          row.appendChild(priceIn);
          row.appendChild(rmBtn);
          itemsWrap.appendChild(row);
        });
      }

      dCustPick.input.addEventListener("change", function () {
        var found = customers.filter(function (c) { return c.id === dCustPick.input.value; })[0];
        if (!found) { return; }
        dCustName.input.value = found.name || "";
        dCustEmail.input.value = found.email || "";
        dCustPhone.input.value = found.phone || "";
        if (!lineItemsData[0].description) {
          lineItemsData[0].description = (found.product || "Digital Solution") + " — Delivery & Setup";
          if (!lineItemsData[0].unitPrice && found.accountValue) {
            lineItemsData[0].unitPrice = Number(found.accountValue);
          }
          renderLineInputs();
          refreshTotals();
        }
      });

      vatCheck.addEventListener("change", refreshTotals);
      var addLineBtn = el("button", "portal-btn portal-btn-light portal-btn-sm", "+ Add Line Item");
      addLineBtn.type = "button";
      addLineBtn.addEventListener("click", function () {
        lineItemsData.push({ description: "", qty: 1, unitPrice: 0 });
        renderLineInputs();
      });

      form.appendChild(el("span", "notice-meta", "Line Items (Description · Qty · Unit Price in ₦ NGN)"));
      form.appendChild(itemsWrap);
      var helperRow = el("div", "dir-actions");
      helperRow.appendChild(addLineBtn);
      helperRow.appendChild(vatLabel);
      form.appendChild(helperRow);
      form.appendChild(totalsBar);
      form.appendChild(dNotes.label);

      var saveDocBtn = el("button", "portal-btn portal-btn-primary", "Save & Preview Printable PDF");
      saveDocBtn.type = "submit";
      form.appendChild(el("div")).appendChild(saveDocBtn);

      renderLineInputs();
      refreshTotals();

      form.addEventListener("submit", function (e) {
        e.preventDefault();
        showWorkspaceMessage("", "");
        var picked = customers.filter(function (c) { return c.id === dCustPick.input.value; })[0];
        apiFetch("/api/portal/documents", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: dType.input.value,
            customerId: picked ? picked.id : "",
            customerName: dCustName.input.value.trim(),
            customerContact: picked ? (picked.contactName || "") : "",
            customerEmail: dCustEmail.input.value.trim(),
            customerPhone: dCustPhone.input.value.trim(),
            issueDate: dIssue.input.value,
            dueDate: dDue.input.value,
            vatEnabled: vatCheck.checked,
            items: lineItemsData,
            notes: dNotes.input.value.trim()
          })
        }).then(function (res) {
          return res.json().then(function (json) { return { ok: res.ok, json: json }; });
        }).then(function (result) {
          if (!result.ok) {
            showWorkspaceMessage(result.json.error || "Could not create document.", "");
            return;
          }
          showWorkspaceMessage("", "Document " + result.json.document.docNumber + " saved.");
          loadBrandedDocuments(mount, canEdit).then(function () {
            openPrintPreview(result.json.document, result.json.billingSettings);
          });
        });
      });

      builderPanel.appendChild(form);
      mount.appendChild(builderPanel);

      var settingsPanel = makePanel("Company & Bank Payment Details", "Printed automatically on every Quote, Invoice & Receipt");
      var sForm = el("form", "portal-form");
      var sGrid = el("div", "portal-form-grid");
      var sBank = makeInputField("Bank Name", "bankName", "text", { value: bs.bankName || "", placeholder: "e.g. Zenith Bank / GTBank / Access Bank" });
      var sAcctName = makeInputField("Account Name", "accountName", "text", { value: bs.accountName || "Silabs And Co Technologies Ltd" });
      var sAcctNo = makeInputField("Account Number", "accountNumber", "text", { value: bs.accountNumber || "", placeholder: "10-digit NUBAN" });
      var sSort = makeInputField("Sort Code (optional)", "sortCode", "text", { value: bs.sortCode || "" });
      var sTin = makeInputField("TIN (optional)", "tin", "text", { value: bs.tin || "", placeholder: "Tax Identification Number" });
      var sVat = makeInputField("Default VAT (%)", "vatRate", "number", { value: bs.vatRate !== undefined ? bs.vatRate : 7.5, min: 0, max: 50, step: "0.5" });
      var sAddr = makeInputField("Office Address", "address", "text", { value: bs.address || "Nigeria" });
      var sNote = makeInputField("Payment Instructions", "paymentNote", "text", { value: bs.paymentNote || "", placeholder: "Please quote the document number on transfer." });
      [sBank, sAcctName, sAcctNo, sSort, sTin, sVat, sAddr, sNote].forEach(function (f) { sGrid.appendChild(f.label); });
      sForm.appendChild(sGrid);
      var sBtn = el("button", "portal-btn portal-btn-light portal-btn-sm", "Save Billing Details");
      sBtn.type = "submit";
      sForm.appendChild(el("div")).appendChild(sBtn);
      sForm.addEventListener("submit", function (e) {
        e.preventDefault();
        apiFetch("/api/portal/billing-settings", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bankName: sBank.input.value.trim(),
            accountName: sAcctName.input.value.trim(),
            accountNumber: sAcctNo.input.value.trim(),
            sortCode: sSort.input.value.trim(),
            tin: sTin.input.value.trim(),
            vatRate: Number(sVat.input.value || 7.5),
            address: sAddr.input.value.trim(),
            paymentNote: sNote.input.value.trim()
          })
        }).then(function (res) {
          return res.json().then(function (json) { return { ok: res.ok, json: json }; });
        }).then(function (result) {
          if (!result.ok) {
            showWorkspaceMessage(result.json.error || "Could not save billing settings.", "");
            return;
          }
          billingState.billingSettings = result.json.billingSettings;
          showWorkspaceMessage("", "Company bank & billing details updated.");
        });
      });
      settingsPanel.appendChild(sForm);
      mount.appendChild(settingsPanel);
    }

    var listPanel = makePanel("Saved Quotes, Invoices & Receipts", docs.length + " documents");
    if (!docs.length) {
      listPanel.appendChild(el("p", "portal-empty", "No quotes, invoices, or receipts created yet."));
    } else {
      var tw = el("div", "table-wrap");
      var tb = el("table", "portal-table");
      var thd = el("thead");
      var hrow = el("tr");
      ["Number", "Type", "Client", "Issue Date", "Total (₦)", "Status", "Actions"].forEach(function (h, idx) {
        hrow.appendChild(el("th", idx === 4 ? "text-right" : "", h));
      });
      thd.appendChild(hrow);
      tb.appendChild(thd);
      var tbd = el("tbody");
      docs.forEach(function (d) {
        var tr = el("tr");
        tr.appendChild(el("td", "", d.docNumber || ""));
        tr.appendChild(el("td", "", d.type === "invoice" ? "Invoice" : (d.type === "receipt" ? "Receipt" : "Quote")));
        tr.appendChild(el("td", "", d.customerName || ""));
        tr.appendChild(el("td", "", d.issueDate || ""));
        tr.appendChild(el("td", "text-right", formatNgn(d.total || 0)));
        var stCls = (d.status === "Paid" || d.status === "Accepted") ? "budget-ok" : (d.status === "Void" ? "budget-over" : "budget-warn");
        var tdSt = el("td");
        tdSt.appendChild(el("span", "budget-status-text " + stCls, d.status || "Draft"));
        tr.appendChild(tdSt);

        var tdAct = el("td");
        var cell = el("div", "user-actions-cell");
        var prBtn = el("button", "portal-btn portal-btn-light portal-btn-sm", "Print / PDF");
        prBtn.type = "button";
        prBtn.addEventListener("click", function () { openPrintPreview(d, bs); });
        cell.appendChild(prBtn);

        if (canEdit && d.type === "quote") {
          var invBtn = el("button", "portal-btn portal-btn-primary portal-btn-sm", "→ Invoice");
          invBtn.type = "button";
          invBtn.addEventListener("click", function () {
            apiFetch("/api/portal/documents/" + encodeURIComponent(d.id) + "/convert", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ toType: "invoice" })
            }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, json: j }; }); }).then(function (res) {
              if (!res.ok) { showWorkspaceMessage(res.json.error || "Conversion failed.", ""); return; }
              showWorkspaceMessage("", "Created invoice " + res.json.document.docNumber + " from " + d.docNumber + ".");
              loadBrandedDocuments(mount, canEdit);
            });
          });
          cell.appendChild(invBtn);
        }
        if (canEdit && d.type === "invoice" && d.status !== "Paid") {
          var rcpBtn = el("button", "portal-btn portal-btn-primary portal-btn-sm", "→ Receipt");
          rcpBtn.type = "button";
          rcpBtn.addEventListener("click", function () {
            apiFetch("/api/portal/documents/" + encodeURIComponent(d.id) + "/convert", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ toType: "receipt" })
            }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, json: j }; }); }).then(function (res) {
              if (!res.ok) { showWorkspaceMessage(res.json.error || "Conversion failed.", ""); return; }
              showWorkspaceMessage("", "Receipt " + res.json.document.docNumber + " issued & logged as Paid income in Cash Flow.");
              loadFinancialWorkspace();
            });
          });
          cell.appendChild(rcpBtn);
        }
        if (canEdit) {
          var delBtn = el("button", "portal-btn portal-btn-danger portal-btn-sm", "Delete");
          delBtn.type = "button";
          delBtn.addEventListener("click", function () {
            openConfirmDialog({
              title: "Delete branded document?",
              message: "Permanently delete " + (d.docNumber || "this document") + " (" + (d.customerName || "") + ")?",
              confirmLabel: "Delete document",
              onConfirm: function () {
                apiFetch("/api/portal/documents/" + encodeURIComponent(d.id), { method: "DELETE" }).then(function (r) {
                  if (!r.ok) { showWorkspaceMessage("Could not delete document.", ""); return; }
                  showWorkspaceMessage("", "Document deleted.");
                  loadBrandedDocuments(mount, canEdit);
                });
              }
            });
          });
          cell.appendChild(delBtn);
        }
        tdAct.appendChild(cell);
        tr.appendChild(tdAct);
        tbd.appendChild(tr);
      });
      tb.appendChild(tbd);
      tw.appendChild(tb);
      listPanel.appendChild(tw);
    }
    mount.appendChild(listPanel);
  }

  function renderCpoWorkspace(container, prjList, canEdit) {
    var active = prjList.filter(function (p) { return p.status !== "Completed"; }).length;
    var review = prjList.filter(function (p) { return p.status === "Review"; }).length;
    var avg = prjList.length ? Math.round(prjList.reduce(function (a, p) { return a + Number(p.progress || 0); }, 0) / prjList.length) : 0;

    container.appendChild(makeKpiRow([
      { title: "Total Projects", value: String(prjList.length), sub: "Tracked builds & client suites" },
      { title: "Active Delivery", value: String(active), sub: "Currently in progress" },
      { title: "In Review / QA", value: String(review), sub: "Ready for sign-off" },
      { title: "Average Progress", value: avg + "%", sub: "Across all milestones" }
    ]));

    if (canEdit) {
      var addPanel = makePanel("Add Project / Milestone", "Delivery & Sprint Tracking");
      var form = el("form", "portal-form");
      var g = el("div", "portal-form-grid");
      var pName = makeInputField("Project Name", "name", "text", { required: true, maxLength: 100, placeholder: "e.g. UniXpress Campus Rollout" });
      var pClient = makeInputField("Client / Product", "client", "text", { maxLength: 80, placeholder: "e.g. Silabs Internal Product" });
      var pOwner = makeInputField("Project Lead", "owner", "text", { maxLength: 80, value: "Miss. Abel Priscilla" });
      var pDead = makeInputField("Target Deadline", "deadline", "date", { value: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10) });
      var pPct = makeInputField("Completion (%)", "progress", "number", { min: 0, max: 100, value: 20 });
      var pSt = makeSelectField("Status", "status", ["Planning", "Active", "Review", "Completed"], "Planning");
      var pMile = makeInputField("Current Milestone / Deliverable", "milestone", "textarea", { rows: 2, maxLength: 240, placeholder: "Key deliverable, blockers, or acceptance test..." });
      g.appendChild(pName.label);
      g.appendChild(pClient.label);
      g.appendChild(pOwner.label);
      g.appendChild(pDead.label);
      g.appendChild(pPct.label);
      g.appendChild(pSt.label);
      form.appendChild(g);
      form.appendChild(pMile.label);
      var btn = el("button", "portal-btn portal-btn-primary", "Create Project");
      btn.type = "submit";
      form.appendChild(el("div")).appendChild(btn);
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        workspacePost("projects", {
          name: pName.input.value.trim(),
          client: pClient.input.value.trim(),
          owner: pOwner.input.value.trim(),
          deadline: pDead.input.value,
          progress: Number(pPct.input.value || 0),
          status: pSt.input.value,
          milestone: pMile.input.value.trim()
        }, "Project added.");
      });
      addPanel.appendChild(form);
      container.appendChild(addPanel);
    }

    var boardPanel = makePanel("Project Delivery Board", "Update completion & milestone status");
    var listWrap = el("div", "notices-list");
    prjList.forEach(function (p) {
      var pct = Math.min(100, Math.max(0, Math.round(Number(p.progress || 0))));
      var card = el("article", "notice-card");
      var head = el("div", "notice-head");
      var left = el("div");
      left.appendChild(el("span", "event-pill", (p.client || "") + " · Due " + (p.deadline || "")));
      left.appendChild(el("h3", "", p.name || ""));
      head.appendChild(left);
      head.appendChild(el("span", "status-pill-ws " + (p.status === "Completed" ? "status-active" : "event-pill"), (p.status || "") + " (" + pct + "%)"));
      card.appendChild(head);
      var track = el("div", "progress-track");
      var fill = el("div", "progress-fill");
      fill.style.width = pct + "%";
      track.appendChild(fill);
      card.appendChild(track);
      card.appendChild(el("p", "", p.milestone || ""));
      card.appendChild(el("div", "notice-meta", "Lead: " + (p.owner || "")));
      if (canEdit) {
        var actions = el("div", "dir-actions");
        var pctIn = el("input", "inline-pw-input");
        pctIn.type = "number";
        pctIn.min = "0";
        pctIn.max = "100";
        pctIn.value = String(pct);
        pctIn.style.width = "82px";
        var sel = el("select", "inline-select");
        ["Planning", "Active", "Review", "Completed"].forEach(function (st) {
          var o = el("option", "", st);
          o.value = st;
          if (p.status === st) { o.selected = true; }
          sel.appendChild(o);
        });
        var upd = el("button", "portal-btn portal-btn-light portal-btn-sm", "Update");
        upd.type = "button";
        upd.addEventListener("click", function () {
          workspacePatch("projects", p.id, { progress: Number(pctIn.value || 0), status: sel.value });
        });
        var del = el("button", "portal-btn portal-btn-danger portal-btn-sm", "Remove");
        del.type = "button";
        del.addEventListener("click", function () { workspaceDelete("projects", p.id); });
        actions.appendChild(pctIn);
        actions.appendChild(sel);
        actions.appendChild(upd);
        actions.appendChild(del);
        card.appendChild(actions);
      }
      listWrap.appendChild(card);
    });
    boardPanel.appendChild(listWrap);
    container.appendChild(boardPanel);
  }

  function renderChroWorkspace(container, hrList, canEdit) {
    var act = hrList.filter(function (h) { return h.status === "Active"; }).length;
    var onb = hrList.filter(function (h) { return h.status === "Onboarding"; }).length;
    var lv = hrList.filter(function (h) { return h.status === "On Leave"; }).length;

    container.appendChild(makeKpiRow([
      { title: "Total Personnel", value: String(hrList.length), sub: "Company staff & contractors" },
      { title: "Active Staff", value: String(act), sub: "On duty" },
      { title: "Onboarding", value: String(onb), sub: "New team integration" },
      { title: "On Leave", value: String(lv), sub: "Approved time off" }
    ]));

    if (canEdit) {
      var addPanel = makePanel("Add Team Member / Candidate", "HR Directory & Onboarding");
      var form = el("form", "portal-form");
      var g = el("div", "portal-form-grid");
      var hName = makeInputField("Full Name", "name", "text", { required: true, maxLength: 80, placeholder: "e.g. Grace Okafor" });
      var hRole = makeInputField("Role Title", "roleTitle", "text", { required: true, maxLength: 80, placeholder: "e.g. Frontend Engineer" });
      var hDept = makeInputField("Department", "department", "text", { maxLength: 60, placeholder: "e.g. Engineering" });
      var hType = makeSelectField("Employment Type", "employmentType", ["Full-time", "Contract", "Intern"], "Full-time");
      var hSt = makeSelectField("Status", "status", ["Active", "Onboarding", "Remote", "On Leave"], "Active");
      var hNotes = makeInputField("HR / Leave / Training Notes", "notes", "textarea", { rows: 2, maxLength: 240, placeholder: "Onboarding checklist, leave dates, or training focus..." });
      g.appendChild(hName.label);
      g.appendChild(hRole.label);
      g.appendChild(hDept.label);
      g.appendChild(hType.label);
      g.appendChild(hSt.label);
      form.appendChild(g);
      form.appendChild(hNotes.label);
      var btn = el("button", "portal-btn portal-btn-primary", "Add to Roster");
      btn.type = "submit";
      form.appendChild(el("div")).appendChild(btn);
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        workspacePost("hr", {
          name: hName.input.value.trim(),
          roleTitle: hRole.input.value.trim(),
          department: hDept.input.value.trim(),
          employmentType: hType.input.value,
          status: hSt.input.value,
          notes: hNotes.input.value.trim()
        }, "Added to HR roster.");
      });
      addPanel.appendChild(form);
      container.appendChild(addPanel);
    }

    var rosterPanel = makePanel("Personnel & Leave Roster", hrList.length + " records");
    var tWrap = el("div", "table-wrap");
    var table = el("table", "portal-table");
    var thead = el("thead");
    var htr = el("tr");
    ["Name", "Role & Dept", "Type", "Status", "Notes", "Actions"].forEach(function (h) { htr.appendChild(el("th", "", h)); });
    thead.appendChild(htr);
    table.appendChild(thead);
    var tbody = el("tbody");
    hrList.forEach(function (h) {
      var tr = el("tr");
      var tdN = el("td");
      tdN.appendChild(el("strong", "", h.name || ""));
      var tdR = el("td");
      tdR.appendChild(document.createTextNode(h.roleTitle || ""));
      tdR.appendChild(document.createElement("br"));
      tdR.appendChild(el("small", "notice-meta", h.department || ""));
      var tdS = el("td");
      tdS.appendChild(el("span", "status-pill-ws " + (h.status === "Active" ? "status-active" : "event-pill"), h.status || ""));
      tr.appendChild(tdN);
      tr.appendChild(tdR);
      tr.appendChild(el("td", "", h.employmentType || ""));
      tr.appendChild(tdS);
      tr.appendChild(el("td", "", h.notes || ""));
      var tdA = el("td");
      if (canEdit) {
        var cell = el("div", "user-actions-cell");
        var sel = el("select", "inline-select");
        ["Active", "Onboarding", "Remote", "On Leave"].forEach(function (st) {
          var o = el("option", "", st);
          o.value = st;
          if (h.status === st) { o.selected = true; }
          sel.appendChild(o);
        });
        var sv = el("button", "portal-btn portal-btn-light portal-btn-sm", "Save");
        sv.type = "button";
        sv.addEventListener("click", function () { workspacePatch("hr", h.id, { status: sel.value }); });
        var dl = el("button", "portal-btn portal-btn-danger portal-btn-sm", "Delete");
        dl.type = "button";
        dl.addEventListener("click", function () { workspaceDelete("hr", h.id); });
        cell.appendChild(sel);
        cell.appendChild(sv);
        cell.appendChild(dl);
        tdA.appendChild(cell);
      } else {
        tdA.appendChild(el("span", "notice-meta", "View only"));
      }
      tr.appendChild(tdA);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    tWrap.appendChild(table);
    rosterPanel.appendChild(tWrap);
    container.appendChild(rosterPanel);
  }

  function renderCooWorkspace(container, opsList, canEdit) {
    if (canEdit) {
      var addPanel = makePanel("Add Operations Task / SOP", "Enterprise Workflows & Vendor SLAs");
      var form = el("form", "portal-form");
      var g = el("div", "portal-form-grid");
      var oTitle = makeInputField("Task / SOP Title", "title", "text", { required: true, maxLength: 100, placeholder: "e.g. Monthly Vendor SLA Audit" });
      var oArea = makeInputField("Operational Area", "area", "text", { maxLength: 60, value: "SOP Execution" });
      var oPrio = makeSelectField("Priority", "priority", ["High", "Medium", "Low"], "Medium");
      var oSt = makeSelectField("Status", "status", ["Open", "In Progress", "Blocked", "Done"], "Open");
      var oNotes = makeInputField("Execution Notes", "notes", "textarea", { rows: 2, maxLength: 240, placeholder: "Checklist, vendor contact, or SLA notes..." });
      g.appendChild(oTitle.label);
      g.appendChild(oArea.label);
      g.appendChild(oPrio.label);
      g.appendChild(oSt.label);
      form.appendChild(g);
      form.appendChild(oNotes.label);
      var btn = el("button", "portal-btn portal-btn-primary", "Add Operations Item");
      btn.type = "submit";
      form.appendChild(el("div")).appendChild(btn);
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        workspacePost("operations", {
          title: oTitle.input.value.trim(),
          area: oArea.input.value.trim(),
          priority: oPrio.input.value,
          status: oSt.input.value,
          notes: oNotes.input.value.trim()
        }, "Operations item added.");
      });
      addPanel.appendChild(form);
      container.appendChild(addPanel);
    }

    var listPanel = makePanel("Operations & SOP Runbook", opsList.length + " items");
    var listWrap = el("div", "notices-list");
    opsList.forEach(function (op) {
      var card = el("article", "notice-card");
      var head = el("div", "notice-head");
      var left = el("div");
      left.appendChild(el("span", "event-pill", (op.area || "") + " · " + (op.priority || "") + " Priority"));
      left.appendChild(el("h3", "", op.title || ""));
      head.appendChild(left);
      head.appendChild(el("span", "status-pill-ws " + (op.status === "Done" ? "status-active" : "event-pill"), op.status || ""));
      card.appendChild(head);
      card.appendChild(el("p", "", op.notes || ""));
      if (canEdit) {
        var actions = el("div", "dir-actions");
        var sel = el("select", "inline-select");
        ["Open", "In Progress", "Blocked", "Done"].forEach(function (st) {
          var o = el("option", "", st);
          o.value = st;
          if (op.status === st) { o.selected = true; }
          sel.appendChild(o);
        });
        var upd = el("button", "portal-btn portal-btn-light portal-btn-sm", "Update");
        upd.type = "button";
        upd.addEventListener("click", function () { workspacePatch("operations", op.id, { status: sel.value }); });
        var del = el("button", "portal-btn portal-btn-danger portal-btn-sm", "Remove");
        del.type = "button";
        del.addEventListener("click", function () { workspaceDelete("operations", op.id); });
        actions.appendChild(sel);
        actions.appendChild(upd);
        actions.appendChild(del);
        card.appendChild(actions);
      }
      listWrap.appendChild(card);
    });
    listPanel.appendChild(listWrap);
    container.appendChild(listPanel);
  }

  function renderCisoWorkspace(container, secList, canEdit) {
    if (canEdit) {
      var addPanel = makePanel("Log Security Review or Communications Brief", "InfoSec, NDPR Compliance & Stakeholder Media");
      var form = el("form", "portal-form");
      var g = el("div", "portal-form-grid");
      var sTitle = makeInputField("Title", "title", "text", { required: true, maxLength: 100, placeholder: "e.g. Quarterly SSL & Access Audit" });
      var sKind = makeSelectField("Category", "kind", ["Security Audit", "Compliance", "Incident", "Communications"], "Security Audit");
      var sSev = makeSelectField("Severity / Priority", "severity", ["Low", "Medium", "High", "Critical"], "Medium");
      var sSt = makeSelectField("Status", "status", ["Open", "Mitigated", "Closed"], "Open");
      var sNotes = makeInputField("Findings / Communications Brief", "notes", "textarea", { rows: 2, maxLength: 240, placeholder: "Details, remediation steps, or media release notes..." });
      g.appendChild(sTitle.label);
      g.appendChild(sKind.label);
      g.appendChild(sSev.label);
      g.appendChild(sSt.label);
      form.appendChild(g);
      form.appendChild(sNotes.label);
      var btn = el("button", "portal-btn portal-btn-primary", "Save Entry");
      btn.type = "submit";
      form.appendChild(el("div")).appendChild(btn);
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        workspacePost("security", {
          title: sTitle.input.value.trim(),
          kind: sKind.input.value,
          severity: sSev.input.value,
          status: sSt.input.value,
          notes: sNotes.input.value.trim()
        }, "Security & communications entry saved.");
      });
      addPanel.appendChild(form);
      container.appendChild(addPanel);
    }

    var listPanel = makePanel("Security & Communications Register", secList.length + " records");
    var listWrap = el("div", "notices-list");
    secList.forEach(function (sc) {
      var card = el("article", "notice-card");
      var head = el("div", "notice-head");
      var left = el("div");
      left.appendChild(el("span", "event-pill", (sc.kind || "") + " · " + (sc.severity || "")));
      left.appendChild(el("h3", "", sc.title || ""));
      head.appendChild(left);
      head.appendChild(el("span", "status-pill-ws " + (sc.status === "Open" ? "status-disabled" : "status-active"), sc.status || ""));
      card.appendChild(head);
      card.appendChild(el("p", "", sc.notes || ""));
      if (canEdit) {
        var actions = el("div", "dir-actions");
        var sel = el("select", "inline-select");
        ["Open", "Mitigated", "Closed"].forEach(function (st) {
          var o = el("option", "", st);
          o.value = st;
          if (sc.status === st) { o.selected = true; }
          sel.appendChild(o);
        });
        var upd = el("button", "portal-btn portal-btn-light portal-btn-sm", "Update");
        upd.type = "button";
        upd.addEventListener("click", function () { workspacePatch("security", sc.id, { status: sel.value }); });
        var del = el("button", "portal-btn portal-btn-danger portal-btn-sm", "Remove");
        del.type = "button";
        del.addEventListener("click", function () { workspaceDelete("security", sc.id); });
        actions.appendChild(sel);
        actions.appendChild(upd);
        actions.appendChild(del);
        card.appendChild(actions);
      }
      listWrap.appendChild(card);
    });
    listPanel.appendChild(listWrap);
    container.appendChild(listPanel);
  }

  function renderCmoWorkspace(container, mktList, canEdit) {
    var pipe = mktList.filter(function (m) { return m.stage !== "Lost"; }).reduce(function (a, m) { return a + Number(m.dealValue || 0); }, 0);
    var won = mktList.filter(function (m) { return m.stage === "Won"; }).reduce(function (a, m) { return a + Number(m.dealValue || 0); }, 0);
    var openCount = mktList.filter(function (m) { return m.stage !== "Won" && m.stage !== "Lost"; }).length;

    container.appendChild(makeKpiRow([
      { title: "Active Pipeline", value: formatNgn(pipe), sub: "Open & won opportunities" },
      { title: "Closed Won Value", value: formatNgn(won), sub: "Converted partnerships" },
      { title: "Open Opportunities", value: String(openCount), sub: "In discovery / negotiation" },
      { title: "Tracked Leads", value: String(mktList.length), sub: "Commercial CRM" }
    ]));

    if (canEdit) {
      var addPanel = makePanel("Add Prospect / Partnership Lead", "Commercial Growth Pipeline");
      var form = el("form", "portal-form");
      var g = el("div", "portal-form-grid");
      var mPros = makeInputField("Prospect / Campaign Name", "prospect", "text", { required: true, maxLength: 100, placeholder: "e.g. Abuja Logistics Platform" });
      var mChan = makeSelectField("Channel", "channel", ["WhatsApp", "Email", "LinkedIn", "Direct Referral"], "WhatsApp");
      var mVal = makeInputField("Est. Deal Value (₦)", "dealValue", "number", { min: 0, value: 500000 });
      var mStg = makeSelectField("Stage", "stage", ["Discovery", "Proposal", "Negotiation", "Won", "Lost"], "Discovery");
      var mDate = makeInputField("Follow-up Date", "followUp", "date", { value: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10) });
      var mNotes = makeInputField("Pipeline Notes", "notes", "textarea", { rows: 2, maxLength: 240, placeholder: "Next outreach step, proposal feedback..." });
      g.appendChild(mPros.label);
      g.appendChild(mChan.label);
      g.appendChild(mVal.label);
      g.appendChild(mStg.label);
      g.appendChild(mDate.label);
      form.appendChild(g);
      form.appendChild(mNotes.label);
      var btn = el("button", "portal-btn portal-btn-primary", "Add Lead");
      btn.type = "submit";
      form.appendChild(el("div")).appendChild(btn);
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        workspacePost("marketing", {
          prospect: mPros.input.value.trim(),
          channel: mChan.input.value,
          dealValue: Number(mVal.input.value || 0),
          stage: mStg.input.value,
          followUp: mDate.input.value,
          notes: mNotes.input.value.trim()
        }, "Lead added to pipeline.");
      });
      addPanel.appendChild(form);
      container.appendChild(addPanel);
    }

    var pipePanel = makePanel("Sales & Partnership Pipeline", mktList.length + " opportunities");
    var tWrap = el("div", "table-wrap");
    var table = el("table", "portal-table");
    var thead = el("thead");
    var htr = el("tr");
    ["Prospect", "Channel", "Value (₦)", "Stage", "Follow-up", "Actions"].forEach(function (h) { htr.appendChild(el("th", "", h)); });
    thead.appendChild(htr);
    table.appendChild(thead);
    var tbody = el("tbody");
    mktList.forEach(function (m) {
      var tr = el("tr");
      var tdP = el("td");
      tdP.appendChild(el("strong", "", m.prospect || ""));
      if (m.notes) {
        tdP.appendChild(document.createElement("br"));
        tdP.appendChild(el("small", "notice-meta", m.notes));
      }
      tr.appendChild(tdP);
      tr.appendChild(el("td", "", m.channel || ""));
      var tdV = el("td");
      tdV.appendChild(el("strong", "", formatNgn(m.dealValue)));
      tr.appendChild(tdV);
      var tdS = el("td");
      tdS.appendChild(el("span", "status-pill-ws " + (m.stage === "Won" ? "status-active" : "event-pill"), m.stage || ""));
      tr.appendChild(tdS);
      tr.appendChild(el("td", "", m.followUp || ""));
      var tdA = el("td");
      if (canEdit) {
        var cell = el("div", "user-actions-cell");
        var sel = el("select", "inline-select");
        ["Discovery", "Proposal", "Negotiation", "Won", "Lost"].forEach(function (sg) {
          var o = el("option", "", sg);
          o.value = sg;
          if (m.stage === sg) { o.selected = true; }
          sel.appendChild(o);
        });
        var sv = el("button", "portal-btn portal-btn-light portal-btn-sm", "Save");
        sv.type = "button";
        sv.addEventListener("click", function () { workspacePatch("marketing", m.id, { stage: sel.value }); });
        var dl = el("button", "portal-btn portal-btn-danger portal-btn-sm", "Delete");
        dl.type = "button";
        dl.addEventListener("click", function () { workspaceDelete("marketing", m.id); });
        cell.appendChild(sel);
        cell.appendChild(sv);
        cell.appendChild(dl);
        tdA.appendChild(cell);
      } else {
        tdA.appendChild(el("span", "notice-meta", "View only"));
      }
      tr.appendChild(tdA);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    tWrap.appendChild(table);
    pipePanel.appendChild(tWrap);
    container.appendChild(pipePanel);
  }

  function loadUsers() {
    if (!currentUser || currentUser.role !== "admin") { return Promise.resolve(); }
    var usersWrapInit = document.getElementById("users-table-wrap");
    if (usersWrapInit && !usersWrapInit.children.length) {
      renderSkeleton(usersWrapInit, "Team Accounts", "Loading workspace accounts...");
    }
    return apiFetch("/api/portal/users").then(function (res) {
      if (!res.ok) { return null; }
      return res.json();
    }).then(function (data) {
      if (!data) { return; }
      var users = data.users || [];
      document.getElementById("users-total").textContent = String(users.length);
      document.getElementById("users-active").textContent = String(users.filter(function (u) { return u.active; }).length);
      document.getElementById("users-admins").textContent = String(users.filter(function (u) { return u.active && u.role === "admin"; }).length);
      document.getElementById("users-storage-note").textContent = envManaged ? "Plus env super-admin" : "Stored server-side";

      var wrap = document.getElementById("users-table-wrap");
      wrap.textContent = "";
      if (!users.length) {
        var empty = document.createElement("p");
        empty.className = "portal-empty";
        empty.textContent = "No accounts created yet in users storage.";
        wrap.appendChild(empty);
        return;
      }

      var holder = document.createElement("div");
      holder.className = "table-wrap";
      var table = document.createElement("table");
      table.className = "portal-table";

      var thead = document.createElement("thead");
      var headRow = document.createElement("tr");
      ["Member", "Username", "Access / Workspace", "Status", "Update Access", "Reset Password", "Remove"].forEach(function (label) {
        var th = document.createElement("th");
        th.textContent = label;
        headRow.appendChild(th);
      });
      thead.appendChild(headRow);
      table.appendChild(thead);

      var tbody = document.createElement("tbody");
      users.forEach(function (u) {
        var isSelf = currentUser && u.id === currentUser.id;
        var uWsRole = u.workspaceRole || (u.role === "admin" ? "admin" : "general");
        var tr = document.createElement("tr");

        var tdName = document.createElement("td");
        var strong = document.createElement("strong");
        strong.textContent = u.displayName || u.username;
        tdName.appendChild(strong);
        if (isSelf) {
          tdName.appendChild(document.createTextNode(" (You)"));
        }

        var tdUser = document.createElement("td");
        tdUser.textContent = u.username;

        var tdRole = document.createElement("td");
        var roleBadge = document.createElement("span");
        roleBadge.className = "role-pill role-pill-" + (u.role || "viewer");
        roleBadge.textContent = String(u.role || "viewer").toUpperCase();
        tdRole.appendChild(roleBadge);
        tdRole.appendChild(document.createTextNode(" "));
        var wsMatch = WORKSPACE_ROLE_OPTIONS.filter(function (pair) { return pair[0] === uWsRole; })[0];
        var wsBadge = document.createElement("span");
        wsBadge.className = "event-pill";
        wsBadge.textContent = wsMatch ? wsMatch[1] : "Team";
        tdRole.appendChild(wsBadge);

        var tdStatus = document.createElement("td");
        var stBadge = document.createElement("span");
        stBadge.className = "status-pill-ws " + (u.active ? "status-active" : "status-disabled");
        stBadge.textContent = u.active ? "Active" : "Disabled";
        tdStatus.appendChild(stBadge);

        var tdUpdate = document.createElement("td");
        var updateWrap = document.createElement("div");
        updateWrap.className = "user-actions-cell";

        var roleSel = document.createElement("select");
        roleSel.className = "inline-select";
        [["admin", "Admin"], ["editor", "Editor"], ["viewer", "Viewer"]].forEach(function (optPair) {
          var opt = document.createElement("option");
          opt.value = optPair[0];
          opt.textContent = optPair[1];
          if (u.role === optPair[0]) { opt.selected = true; }
          roleSel.appendChild(opt);
        });

        var wsSel = document.createElement("select");
        wsSel.className = "inline-select";
        WORKSPACE_ROLE_OPTIONS.forEach(function (optPair) {
          var opt = document.createElement("option");
          opt.value = optPair[0];
          opt.textContent = optPair[1];
          if (uWsRole === optPair[0]) { opt.selected = true; }
          wsSel.appendChild(opt);
        });

        var activeSel = document.createElement("select");
        activeSel.className = "inline-select";
        [["1", "Active"], ["0", "Disabled"]].forEach(function (optPair) {
          var opt = document.createElement("option");
          opt.value = optPair[0];
          opt.textContent = optPair[1];
          if ((u.active ? "1" : "0") === optPair[0]) { opt.selected = true; }
          activeSel.appendChild(opt);
        });

        var saveBtn = document.createElement("button");
        saveBtn.type = "button";
        saveBtn.className = "portal-btn portal-btn-light portal-btn-sm";
        saveBtn.textContent = "Save";
        saveBtn.addEventListener("click", function () {
          apiFetch("/api/portal/users/" + encodeURIComponent(u.id), {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ role: roleSel.value, workspaceRole: wsSel.value, active: activeSel.value === "1" })
          }).then(function (res) {
            return res.json().then(function (json) { return { ok: res.ok, json: json }; });
          }).then(function (result) {
            if (!result.ok) {
              showWorkspaceMessage(result.json.error || "Could not update user.", "");
              return;
            }
            showWorkspaceMessage("", "User access updated.");
            loadUsers();
          });
        });

        updateWrap.appendChild(roleSel);
        updateWrap.appendChild(wsSel);
        updateWrap.appendChild(activeSel);
        updateWrap.appendChild(saveBtn);
        tdUpdate.appendChild(updateWrap);

        var tdPw = document.createElement("td");
        var pwWrap = document.createElement("div");
        pwWrap.className = "user-actions-cell";
        var pwInput = document.createElement("input");
        pwInput.type = "password";
        pwInput.className = "inline-pw-input";
        pwInput.minLength = 8;
        pwInput.maxLength = 128;
        pwInput.placeholder = "New password";
        var pwBtn = document.createElement("button");
        pwBtn.type = "button";
        pwBtn.className = "portal-btn portal-btn-light portal-btn-sm";
        pwBtn.textContent = "Set";
        pwBtn.addEventListener("click", function () {
          if (pwInput.value.length < 8) {
            showWorkspaceMessage("New password must be 8–128 characters.", "");
            return;
          }
          apiFetch("/api/portal/users/" + encodeURIComponent(u.id), {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ password: pwInput.value })
          }).then(function (res) {
            return res.json().then(function (json) { return { ok: res.ok, json: json }; });
          }).then(function (result) {
            if (!result.ok) {
              showWorkspaceMessage(result.json.error || "Could not reset password.", "");
              return;
            }
            pwInput.value = "";
            showWorkspaceMessage("", "Password updated for " + u.username + ".");
          });
        });
        pwWrap.appendChild(pwInput);
        pwWrap.appendChild(pwBtn);
        tdPw.appendChild(pwWrap);

        var tdDel = document.createElement("td");
        if (isSelf) {
          var selfNote = document.createElement("span");
          selfNote.className = "notice-meta";
          selfNote.textContent = "Current session";
          tdDel.appendChild(selfNote);
        } else {
          var delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.className = "portal-btn portal-btn-danger portal-btn-sm";
          delBtn.textContent = "Delete";
          delBtn.addEventListener("click", function () {
            openConfirmDialog({
              title: "Delete team account?",
              message: "Delete user \"" + (u.username || "") + "\" and revoke their access to Silabs Workspace?",
              confirmLabel: "Delete user",
              onConfirm: function () {
                apiFetch("/api/portal/users/" + encodeURIComponent(u.id), {
                  method: "DELETE"
                }).then(function (res) {
                  return res.json().then(function (json) { return { ok: res.ok, json: json }; });
                }).then(function (result) {
                  if (!result.ok) {
                    showWorkspaceMessage(result.json.error || "Could not delete user.", "");
                    return;
                  }
                  showWorkspaceMessage("", "User account deleted.");
                  loadUsers();
                });
              }
            });
          });
          tdDel.appendChild(delBtn);
        }

        tr.appendChild(tdName);
        tr.appendChild(tdUser);
        tr.appendChild(tdRole);
        tr.appendChild(tdStatus);
        tr.appendChild(tdUpdate);
        tr.appendChild(tdPw);
        tr.appendChild(tdDel);
        tbody.appendChild(tr);
      });

      table.appendChild(tbody);
      holder.appendChild(table);
      wrap.appendChild(holder);
    });
  }

  function enterWorkspace(user) {
    currentUser = user;
    var wsRole = user.workspaceRole || (user.role === "admin" ? "admin" : "general");
    var wsLabelPair = WORKSPACE_ROLE_OPTIONS.filter(function (pair) { return pair[0] === wsRole; })[0];
    var wsShort = wsLabelPair ? wsLabelPair[1] : "Team";
    userBadge.textContent = (user.displayName || user.username) + " · " + wsShort + " (" + String(user.role || "").toUpperCase() + ")";
    setHidden(userBadge, false);
    setHidden(logoutBtn, false);
    setHidden(authView, true);
    setHidden(workspaceView, false);

    var isAdmin = user.role === "admin";
    var canEdit = isAdmin || user.role === "editor";
    var canViewFinance = hasFinanceAccess(user);
    var showRoleWorkspaceTab = isAdmin || (wsRole !== "general" && wsRole !== "cfo");
    if (tabFinanceBtn) {
      setHidden(tabFinanceBtn, !canViewFinance);
    }
    if (tabWorkspaceBtn) {
      tabWorkspaceBtn.textContent = (isAdmin || wsRole === "ceo") ? "Role Workspaces" : (wsShort + " Tools");
      setHidden(tabWorkspaceBtn, !showRoleWorkspaceTab);
    }
    activeRoleWs = standaloneWs || (isAdmin ? "admin" : wsRole);
    setHidden(tabUsersBtn, !isAdmin);
    setHidden(resetBtn, !isAdmin);
    setHidden(noticeComposePanel, !canEdit);
    setHidden(apkUploadPanel, !isAdmin);

    var initialTab = "overview";
    if (standaloneWs) {
      initialTab = "workspace";
      var wsTabsEl = document.getElementById("workspace-tabs");
      if (wsTabsEl) { setHidden(wsTabsEl, true); }
    } else if (!isAdmin && wsRole === "cfo") {
      initialTab = "finance";
    } else if (!isAdmin && showRoleWorkspaceTab) {
      initialTab = "workspace";
    }
    loadRequests();
    switchTab(initialTab);
  }

  fetch("/api/portal/status").then(function (res) {
    return res.json();
  }).then(function (status) {
    envManaged = Boolean(status.envManaged);
    setAuthMode(!status.configured, status.defaultUser || "admin");
    return fetch("/api/portal/session", { credentials: "same-origin" }).then(function (r) {
      return r.ok ? r.json() : null;
    });
  }).then(function (session) {
    if (session && session.authenticated && session.user) {
      enterWorkspace(session.user);
    }
  }).catch(function () {
    setAuthMode(false, "admin");
  });

  document.querySelectorAll(".workspace-tab").forEach(function (btn) {
    btn.addEventListener("click", function () {
      showWorkspaceMessage("", "");
      switchTab(btn.getAttribute("data-tab") || "overview");
    });
  });

  authForm.addEventListener("submit", function (event) {
    event.preventDefault();
    showAuthError("");

    var username = authUsername.value.trim();
    var password = authPassword.value;
    var endpoint = setupMode ? "/api/portal/setup" : "/api/portal/login";
    var body = { username: username, password: password };

    if (setupMode) {
      if (password !== authConfirm.value) {
        showAuthError("Passwords do not match.");
        return;
      }
      body.displayName = authDisplayName.value.trim();
      body.confirmPassword = authConfirm.value;
    }

    setButtonBusy(authSubmit, true, setupMode ? "Creating admin…" : "Signing in…");
    fetch(endpoint, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "SilabsWorkspace"
      },
      body: JSON.stringify(body)
    }).then(function (res) {
      return res.json().then(function (json) {
        return { ok: res.ok, json: json };
      });
    }).then(function (result) {
      if (!result.ok) {
        showAuthError(result.json.error || "Sign in failed.");
        return;
      }
      authToken = result.json.token;
      authPassword.value = "";
      authConfirm.value = "";
      updatePasswordStrength(authPassword, setupPwMeter, false);
      setAuthMode(false, username);
      enterWorkspace(result.json.user);
    }).catch(function () {
      showAuthError("Unable to reach the server. Please try again.");
    }).finally(function () {
      setButtonBusy(authSubmit, false);
    });
  });

  logoutBtn.addEventListener("click", function () {
    performLogout();
  });

  refreshBtn.addEventListener("click", function () {
    showWorkspaceMessage("", "");
    loadAnalytics();
  });

  resetBtn.addEventListener("click", function () {
    openConfirmDialog({
      title: "Reset analytics counters?",
      message: "This clears all tracked page views, card shares, enquiries, and outbound click totals back to zero.",
      confirmLabel: "Reset counters",
      onConfirm: function () {
        apiFetch("/api/portal/analytics/reset", {
          method: "POST"
        }).then(function (res) {
          if (!res.ok) {
            showWorkspaceMessage("Only administrators can reset analytics counters.", "");
            return;
          }
          showWorkspaceMessage("", "Analytics counters have been reset.");
          loadAnalytics();
        });
      }
    });
  });

  if (noticeForm) {
    noticeForm.addEventListener("submit", function (event) {
      event.preventDefault();
      var submitBtn = noticeForm.querySelector("button[type='submit']");
      var title = document.getElementById("notice-title").value.trim();
      var category = document.getElementById("notice-category").value;
      var body = document.getElementById("notice-body").value.trim();
      setButtonBusy(submitBtn, true, "Publishing…");
      apiFetch("/api/portal/notices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title, category: category, body: body })
      }).then(function (res) {
        return res.json().then(function (json) { return { ok: res.ok, json: json }; });
      }).then(function (result) {
        if (!result.ok) {
          showWorkspaceMessage(result.json.error || "Could not post notice.", "");
          return;
        }
        noticeForm.reset();
        showWorkspaceMessage("", "Workspace notice published.");
        loadNotices();
      }).finally(function () {
        setButtonBusy(submitBtn, false);
      });
    });
  }

  if (apkAppSelect) {
    apkAppSelect.addEventListener("change", syncApkCustomFields);
    syncApkCustomFields();
  }

  if (apkUploadForm) {
    apkUploadForm.addEventListener("submit", function (event) {
      event.preventDefault();
      showWorkspaceMessage("", "");
      var appId = apkAppSelect ? apkAppSelect.value : "ovaai";
      var version = document.getElementById("apk-version").value.trim() || "1.0.0";
      var notes = document.getElementById("apk-notes").value.trim();
      var customName = apkCustomName ? apkCustomName.value.trim() : "";
      var customSlug = document.getElementById("apk-custom-slug").value.trim().toLowerCase();
      var customCategory = document.getElementById("apk-custom-category").value.trim();
      var customDescription = document.getElementById("apk-custom-description").value.trim();
      var fileInput = document.getElementById("apk-file");
      var file = fileInput.files && fileInput.files[0];

      if (appId === "__custom__" && customName.length < 2) {
        showWorkspaceMessage("Provide an application name (at least 2 characters) for the custom APK.", "");
        return;
      }
      if (!file) {
        showWorkspaceMessage("Choose an Android .apk file to upload.", "");
        return;
      }
      if (!file.name.toLowerCase().endsWith(".apk")) {
        showWorkspaceMessage("Only .apk Android installer packages are permitted.", "");
        return;
      }
      if (file.size > 100 * 1024 * 1024) {
        showWorkspaceMessage("APK size must be under 100 MB.", "");
        return;
      }

      if (apkUploadBtn) {
        apkUploadBtn.disabled = true;
        apkUploadBtn.textContent = "Uploading APK...";
      }

      apiFetch("/api/portal/apks/upload", {
        method: "POST",
        headers: {
          "Content-Type": "application/vnd.android.package-archive",
          "X-App-Id": appId,
          "X-App-Slug": customSlug,
          "X-App-Name": encodeURIComponent(customName),
          "X-App-Category": encodeURIComponent(customCategory),
          "X-App-Description": encodeURIComponent(customDescription),
          "X-App-Version": version,
          "X-App-Notes": encodeURIComponent(notes),
          "X-Original-Filename": encodeURIComponent(file.name)
        },
        body: file
      }).then(function (res) {
        return res.json().then(function (json) { return { ok: res.ok, json: json }; });
      }).then(function (result) {
        if (!result.ok) {
          showWorkspaceMessage(result.json.error || "APK upload failed.", "");
          return;
        }
        var publishedName = (result.json && result.json.app && result.json.app.name) || appId;
        apkUploadForm.reset();
        document.getElementById("apk-version").value = "1.0.0";
        if (apkAppSelect) { apkAppSelect.value = "ovaai"; }
        syncApkCustomFields();
        showWorkspaceMessage("", publishedName + " APK v" + version + " published with shareable link.");
        loadApks();
      }).catch(function () {
        showWorkspaceMessage("Unable to upload APK file. Please try again.", "");
      }).finally(function () {
        if (apkUploadBtn) {
          apkUploadBtn.disabled = false;
          apkUploadBtn.textContent = "Upload & publish APK";
        }
      });
    });
  }

  if (createUserForm) {
    createUserForm.addEventListener("submit", function (event) {
      event.preventDefault();
      var displayName = document.getElementById("new-user-name").value.trim();
      var username = document.getElementById("new-user-username").value.trim();
      var role = document.getElementById("new-user-role").value;
      var wsRoleEl = document.getElementById("new-user-ws-role");
      var workspaceRole = wsRoleEl ? wsRoleEl.value : "general";
      var password = document.getElementById("new-user-password").value;

      var submitBtn = createUserForm.querySelector("button[type='submit']");
      setButtonBusy(submitBtn, true, "Creating…");
      apiFetch("/api/portal/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: displayName,
          username: username,
          role: role,
          workspaceRole: workspaceRole,
          password: password
        })
      }).then(function (res) {
        return res.json().then(function (json) { return { ok: res.ok, json: json }; });
      }).then(function (result) {
        if (!result.ok) {
          showWorkspaceMessage(result.json.error || "Could not create user.", "");
          return;
        }
        createUserForm.reset();
        updatePasswordStrength(newUserPwInput, newUserPwMeter, false);
        showWorkspaceMessage("", "User " + username + " added.");
        loadUsers();
      }).finally(function () {
        setButtonBusy(submitBtn, false);
      });
    });
  }

  if (productShareForm) {
    productShareForm.addEventListener("submit", function (event) {
      event.preventDefault();
      showWorkspaceMessage("", "");
      var name = document.getElementById("prs-name").value.trim();
      var slug = document.getElementById("prs-slug").value.trim().toLowerCase();
      var category = document.getElementById("prs-category").value.trim() || "Digital Product";
      var targetUrl = document.getElementById("prs-target-url").value.trim();
      var sharePitch = document.getElementById("prs-pitch").value.trim();

      apiFetch("/api/portal/product-shares", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name,
          slug: slug,
          category: category,
          targetUrl: targetUrl,
          sharePitch: sharePitch,
          shareEnabled: true
        })
      }).then(function (res) {
        return res.json().then(function (json) { return { ok: res.ok, json: json }; });
      }).then(function (result) {
        if (!result.ok) {
          showWorkspaceMessage(result.json.error || "Could not add product share link.", "");
          return;
        }
        productShareForm.reset();
        document.getElementById("prs-category").value = "Digital Product";
        showWorkspaceMessage("", "Shareable product link added for " + name + ".");
        loadProductShares();
      });
    });
  }
}());
