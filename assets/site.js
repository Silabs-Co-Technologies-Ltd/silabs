"use strict";
(function () {
  var SITE_ORIGIN = "https://silabs.com.ng";
  var nav = document.getElementById("primary-nav");
  var toggle = document.querySelector(".menu-toggle");
  if (nav && toggle) {
    function closeMenu() {
      nav.classList.remove("is-open");
      toggle.setAttribute("aria-expanded", "false");
      toggle.setAttribute("aria-label", "Open navigation");
    }
    toggle.addEventListener("click", function () {
      var open = toggle.getAttribute("aria-expanded") === "true";
      if (open) { closeMenu(); return; }
      nav.classList.add("is-open");
      toggle.setAttribute("aria-expanded", "true");
      toggle.setAttribute("aria-label", "Close navigation");
    });
    nav.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", closeMenu);
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") { closeMenu(); }
    });
    document.addEventListener("click", function (event) {
      if (!nav.contains(event.target) && !toggle.contains(event.target)) {
        closeMenu();
      }
    });
  }

  var year = document.getElementById("copyright-year");
  if (year) { year.textContent = String(new Date().getFullYear()); }

  function detectDevice() {
    var width = window.innerWidth || 1200;
    if (width <= 760) { return "Mobile"; }
    if (width <= 1100) { return "Tablet"; }
    return "Desktop";
  }

  function getReferrerHost() {
    try {
      if (!document.referrer) { return "Direct"; }
      var host = new URL(document.referrer).hostname;
      return host || "Direct";
    } catch (_err) {
      return "Direct";
    }
  }

  function trackEvent(type, label) {
    try {
      var payload = JSON.stringify({
        type: type,
        label: label || "",
        path: (window.location && window.location.pathname) || "/",
        referrer: getReferrerHost(),
        device: detectDevice()
      });
      if (window.navigator && typeof window.navigator.sendBeacon === "function") {
        var blob = new Blob([payload], { type: "application/json" });
        if (window.navigator.sendBeacon("/portal/track.php", blob)) { return; }
      }
      if (typeof window.fetch === "function") {
        window.fetch("/portal/track.php", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
          keepalive: true
        }).catch(function () {});
      }
    } catch (_err) {}
  }

  if (typeof window.fetch === "function" || (window.navigator && typeof window.navigator.sendBeacon === "function")) {
    trackEvent("page_view", (window.location && window.location.pathname) || "/");
  }

  var form = document.getElementById("enquiry-form");
  var feedback = document.getElementById("form-feedback");
  var serviceSelect = document.getElementById("service");
  document.querySelectorAll("a[data-enquiry-service]").forEach(function (link) {
    link.addEventListener("click", function () {
      if (!serviceSelect) { return; }
      var selected = link.getAttribute("data-enquiry-service");
      var exists = Array.prototype.some.call(serviceSelect.options, function (option) {
        return option.value === selected;
      });
      if (exists) { serviceSelect.value = selected; }
    });
  });

  if (form) {
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      if (!form.reportValidity()) { return; }

      var name = document.getElementById("full-name").value.trim();
      var email = document.getElementById("email").value.trim();
      var service = serviceSelect.value;
      var stage = document.getElementById("stage").value || "Not specified";
      var budget = document.getElementById("budget").value || "Not specified";
      var message = document.getElementById("message").value.trim();
      if (!name || !message || !service) { return; }

      var body = "Hello Silabs And Co Technologies Ltd,\n\n" +
        "Name: " + name + "\n" +
        "Email: " + (email || "Not provided") + "\n" +
        "Service: " + service + "\n" +
        "Project stage: " + stage + "\n" +
        "Budget range: " + budget + "\n\n" +
        "Project needs:\n" + message;

      var channel = event.submitter && event.submitter.dataset.channel === "email" ? "email" : "whatsapp";
      trackEvent(channel === "email" ? "enquiry_email" : "enquiry_whatsapp", service);
      if (typeof window.fetch === "function") {
        try {
          window.fetch("/portal/enquiry.php", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: name,
              email: email,
              service: service,
              stage: stage,
              budget: budget,
              message: message,
              channel: channel
            }),
            keepalive: true
          }).catch(function () {});
        } catch (_err) {}
      }
      if (channel === "email") {
        var subject = "Project enquiry: " + service;
        if (feedback) { feedback.textContent = "Your email app should open with a draft. Review it and press Send there. Nothing has been sent yet."; }
        window.location.href = "mailto:silabtechnologies@gmail.com?subject=" +
          encodeURIComponent(subject) + "&body=" + encodeURIComponent(body);
      } else {
        if (feedback) { feedback.textContent = "WhatsApp should open with a prepared message. Press Send in WhatsApp to complete the enquiry. Nothing has been sent yet."; }
        window.location.href = "https://wa.me/2349039930006?text=" + encodeURIComponent(body);
      }
    });
  }

  document.querySelectorAll(".product-link, .partner-body a").forEach(function (link) {
    link.addEventListener("click", function () {
      var card = link.closest("article");
      var heading = card ? card.querySelector("h3") : null;
      trackEvent("product_click", heading ? heading.textContent.trim() : link.textContent.trim());
    });
  });

  function copyShareLink(url) {
    if (window.navigator && window.navigator.clipboard && window.navigator.clipboard.writeText) {
      return window.navigator.clipboard.writeText(url);
    }
    return new Promise(function (resolve, reject) {
      try {
        var input = document.createElement("textarea");
        input.value = url;
        input.setAttribute("readonly", "");
        input.style.position = "fixed";
        input.style.opacity = "0";
        document.body.appendChild(input);
        input.select();
        var copied = document.execCommand("copy");
        document.body.removeChild(input);
        if (copied) { resolve(); } else { reject(new Error("Copy failed")); }
      } catch (err) {
        reject(err);
      }
    });
  }

  function attachShareButton(button, eventType) {
    if (!button || button.dataset.shareBound === "1") { return; }
    button.dataset.shareBound = "1";
    var label = button.querySelector("span");
    var defaultText = label ? label.textContent : "Share";
    var resetTimer;

    function markCopied() {
      button.classList.add("is-copied");
      if (label) { label.textContent = "Link copied"; }
      window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(function () {
        button.classList.remove("is-copied");
        if (label) { label.textContent = defaultText; }
      }, 2500);
    }

    button.addEventListener("click", function () {
      var targetId = button.getAttribute("data-share-id")
        || button.getAttribute("data-product-share-id")
        || "directors";
      var name = button.getAttribute("data-share-name")
        || button.getAttribute("data-product-share-name")
        || "Silabs";
      var role = button.getAttribute("data-share-role")
        || button.getAttribute("data-product-share-role")
        || "Android APK";
      var customUrl = button.getAttribute("data-share-url");
      var customPitch = button.getAttribute("data-share-pitch");
      var shareUrl = customUrl || (SITE_ORIGIN + "/#" + targetId);
      var title = name + " — " + role + " | Silabs And Co Technologies Ltd";
      var shareText = customPitch || (name + " (" + role + ") at Silabs And Co Technologies Ltd");

      trackEvent(eventType, name);

      if (window.navigator && typeof window.navigator.share === "function") {
        window.navigator.share({
          title: title,
          text: shareText,
          url: shareUrl
        }).catch(function (err) {
          if (err && err.name === "AbortError") { return; }
          copyShareLink(shareUrl).then(markCopied).catch(function () {});
        });
        return;
      }

      copyShareLink(shareUrl).then(markCopied).catch(function () {});
    });
  }

  document.querySelectorAll(".director-share-btn:not(.product-share-btn)").forEach(function (button) {
    attachShareButton(button, "director_share");
  });

  document.querySelectorAll(".product-share-btn").forEach(function (button) {
    attachShareButton(button, "product_share");
  });

  function formatApkSize(bytes) {
    var num = Number(bytes || 0);
    if (num >= 1048576) { return (num / 1048576).toFixed(2) + " MB"; }
    if (num >= 1024) { return (num / 1024).toFixed(1) + " KB"; }
    return num + " B";
  }

  function createShareSvg() {
    var ns = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    [[18, 5], [6, 12], [18, 19]].forEach(function (pt) {
      var c = document.createElementNS(ns, "circle");
      c.setAttribute("cx", String(pt[0]));
      c.setAttribute("cy", String(pt[1]));
      c.setAttribute("r", "3");
      svg.appendChild(c);
    });
    var path = document.createElementNS(ns, "path");
    path.setAttribute("d", "M8.59 13.51l6.83 3.98M15.41 6.51l-6.82 3.98");
    svg.appendChild(path);
    return svg;
  }

  function isSafeApkDownloadUrl(url) {
    return typeof url === "string" && url.indexOf("/portal/download.php?app=") === 0;
  }

  function buildCustomApkCard(app) {
    var article = document.createElement("article");
    article.className = "product-card product-custom-apk product-share-target";
    article.id = "product-" + app.id;
    article.setAttribute("data-apk-app", app.id);
    article.setAttribute("data-custom-apk-card", "1");

    var upper = document.createElement("div");
    upper.className = "product-card-upper";
    var cat = document.createElement("span");
    cat.className = "product-category";
    cat.textContent = app.category || "MOBILE APPLICATION · ANDROID";
    var statusPill = document.createElement("span");
    statusPill.className = "status-pill status-live";
    statusPill.textContent = "Android APK ready";
    upper.appendChild(cat);
    upper.appendChild(statusPill);

    var art = document.createElement("div");
    art.className = "product-art art-custom-apk";
    var phone = document.createElement("div");
    phone.className = "apk-phone-mock";
    phone.setAttribute("aria-hidden", "true");

    var phoneTop = document.createElement("div");
    phoneTop.className = "apk-phone-top";
    var phoneTitle = document.createElement("span");
    phoneTitle.textContent = app.name || app.id;
    var phoneBadge = document.createElement("i");
    phoneBadge.textContent = "APK";
    phoneTop.appendChild(phoneTitle);
    phoneTop.appendChild(phoneBadge);

    var tiles = document.createElement("div");
    tiles.className = "apk-wave-bars";
    for (var i = 0; i < 5; i += 1) {
      tiles.appendChild(document.createElement("span"));
    }

    var phoneFoot = document.createElement("div");
    phoneFoot.className = "apk-phone-foot";
    var footVer = document.createElement("span");
    footVer.textContent = "v" + (app.version || "1.0.0");
    var footPlat = document.createElement("b");
    footPlat.textContent = "Android";
    phoneFoot.appendChild(footVer);
    phoneFoot.appendChild(footPlat);

    phone.appendChild(phoneTop);
    phone.appendChild(tiles);
    phone.appendChild(phoneFoot);

    var caption = document.createElement("span");
    caption.className = "product-art-caption";
    caption.textContent = String(app.name || app.id).toUpperCase() + " · ANDROID APP";

    art.appendChild(phone);
    art.appendChild(caption);

    var textWrap = document.createElement("div");
    textWrap.className = "product-text";
    var h3 = document.createElement("h3");
    h3.textContent = app.name || app.id;
    var desc = document.createElement("p");
    desc.textContent = app.description || "Android application published by Silabs And Co Technologies Ltd. Install directly from the verified APK build.";

    var metaEl = document.createElement("small");
    metaEl.className = "product-apk-meta";
    var metaParts = ["v" + (app.version || "1.0.0"), formatApkSize(app.sizeBytes)];
    if (app.notes) { metaParts.push(app.notes); }
    metaEl.textContent = metaParts.join(" · ");

    var actions = document.createElement("div");
    actions.className = "product-actions";

    if (isSafeApkDownloadUrl(app.downloadUrl)) {
      var dlLink = document.createElement("a");
      dlLink.className = "product-link";
      dlLink.setAttribute("href", app.downloadUrl);
      if (app.downloadFilename) {
        dlLink.setAttribute("download", app.downloadFilename);
      }
      dlLink.textContent = "Download APK (v" + (app.version || "1.0.0") + ") ↓";
      dlLink.addEventListener("click", function () {
        trackEvent("product_click", app.name || app.id);
      });
      actions.appendChild(dlLink);
    }

    var shareBtn = document.createElement("button");
    shareBtn.type = "button";
    shareBtn.className = "director-share-btn product-share-btn";
    shareBtn.setAttribute("data-product-share-id", "product-" + app.id);
    shareBtn.setAttribute("data-product-share-name", app.name || app.id);
    shareBtn.setAttribute("data-product-share-role", "Android APK v" + (app.version || "1.0.0"));
    if (app.shareUrl && app.shareUrl.indexOf(SITE_ORIGIN + "/#product-") === 0) {
      shareBtn.setAttribute("data-share-url", app.shareUrl);
    }
    shareBtn.setAttribute("aria-label", "Share link for " + (app.name || app.id));
    shareBtn.appendChild(createShareSvg());
    var shareLabel = document.createElement("span");
    shareLabel.textContent = "Share link";
    shareBtn.appendChild(shareLabel);
    attachShareButton(shareBtn, "product_share");
    actions.appendChild(shareBtn);

    textWrap.appendChild(h3);
    textWrap.appendChild(desc);
    textWrap.appendChild(metaEl);
    textWrap.appendChild(actions);

    article.appendChild(upper);
    article.appendChild(art);
    article.appendChild(textWrap);
    return article;
  }

  var productsGrid = document.querySelector(".products-grid");
  function isSafeExternalProductUrl(url) {
    return typeof url === "string" && /^https?:\/\//i.test(url);
  }

  if (typeof window.fetch === "function" && productsGrid) {
    window.fetch("/portal/product-shares.php", { cache: "no-store" })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        if (!data || !Array.isArray(data.products)) { return; }
        data.products.forEach(function (item) {
          if (!item || !item.slug) { return; }
          var card = document.getElementById("product-" + item.slug)
            || productsGrid.querySelector('[data-product-slug="' + item.slug + '"]');
          if (!card) { return; }
          var shareBtn = card.querySelector(".product-share-btn");
          if (shareBtn) {
            shareBtn.hidden = item.shareEnabled === false;
            if (item.sharePitch) {
              shareBtn.setAttribute("data-share-pitch", item.sharePitch);
            }
            if (item.shareUrl && item.shareUrl.indexOf(SITE_ORIGIN + "/#product-") === 0) {
              shareBtn.setAttribute("data-share-url", item.shareUrl);
            }
          }
          if (!card.hasAttribute("data-apk-app") && isSafeExternalProductUrl(item.targetUrl)) {
            var linkEl = card.querySelector(".product-link");
            if (linkEl && linkEl.getAttribute("href") !== item.targetUrl) {
              linkEl.setAttribute("href", item.targetUrl);
            }
          }
        });
      })
      .catch(function () {});

    window.fetch("/portal/apks.php", { cache: "no-store" })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        if (!data || !data.apps) { return; }

        document.querySelectorAll("[data-apk-app]:not([data-custom-apk-card])").forEach(function (card) {
          var appId = card.getAttribute("data-apk-app");
          var info = data.apps[appId];
          if (!info || !isSafeApkDownloadUrl(info.downloadUrl)) { return; }

          var statusEl = card.querySelector("[data-apk-status]");
          if (statusEl) {
            statusEl.textContent = "Android APK ready";
            statusEl.classList.add("status-live");
          }

          var metaEl = card.querySelector("[data-apk-meta]");
          if (metaEl) {
            var metaParts = ["v" + (info.version || "1.0.0"), formatApkSize(info.sizeBytes)];
            if (info.notes) { metaParts.push(info.notes); }
            metaEl.textContent = metaParts.join(" · ");
          }

          var linkEl = card.querySelector("[data-apk-link]");
          if (linkEl) {
            linkEl.setAttribute("href", info.downloadUrl);
            if (info.downloadFilename) {
              linkEl.setAttribute("download", info.downloadFilename);
            }
            linkEl.removeAttribute("data-enquiry-service");
            linkEl.textContent = "Download APK (v" + (info.version || "1.0.0") + ") ↓";
          }

          var shareBtn = card.querySelector(".product-share-btn");
          if (shareBtn) {
            shareBtn.setAttribute("data-product-share-role", "Android APK v" + (info.version || "1.0.0"));
            if (info.shareUrl && info.shareUrl.indexOf(SITE_ORIGIN + "/#product-") === 0) {
              shareBtn.setAttribute("data-share-url", info.shareUrl);
            }
          }
        });

        productsGrid.querySelectorAll("[data-custom-apk-card]").forEach(function (stale) {
          stale.remove();
        });

        var customApps = Array.isArray(data.customApps) ? data.customApps : [];
        customApps.forEach(function (app) {
          if (!app || !app.id || !isSafeApkDownloadUrl(app.downloadUrl)) { return; }
          var customCard = buildCustomApkCard(app);
          productsGrid.appendChild(customCard);
          if (window.location && window.location.hash === "#product-" + app.id) {
            customCard.classList.add("is-hash-target");
            customCard.scrollIntoView({ behavior: "smooth", block: "center" });
          }
        });
      })
      .catch(function () {});
  }

  /* ------------------------------------------------------------------------
   * Landing Page Motion Controller
   * Scroll progress hairline, header elevation, staggered scroll reveals,
   * subtle hero parallax, and desktop lab-panel pointer tilt.
   * Disabled automatically under prefers-reduced-motion: reduce.
   * ------------------------------------------------------------------------ */
  (function initLandingMotion() {
    var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) { return; }
    if (typeof document.createElement !== "function" || !document.body || !document.documentElement) { return; }

    var header = document.querySelector(".hero-stage .site-header");
    var heroStage = document.querySelector(".hero-stage");
    var progressBar = document.createElement("div");
    progressBar.className = "scroll-progress-bar";
    progressBar.setAttribute("aria-hidden", "true");
    document.body.appendChild(progressBar);

    var scrollTicking = false;
    function updateScrollEffects() {
      scrollTicking = false;
      var scrollY = window.scrollY || window.pageYOffset || 0;
      var docHeight = Math.max(1, (document.documentElement.scrollHeight || 0) - (window.innerHeight || 0));
      var ratio = Math.min(1, Math.max(0, scrollY / docHeight));
      progressBar.style.transform = "scaleX(" + ratio.toFixed(4) + ")";

      if (header) {
        if (scrollY > 36) { header.classList.add("is-scrolled"); }
        else { header.classList.remove("is-scrolled"); }
      }

      if (heroStage && scrollY < 1050) {
        heroStage.style.setProperty("--hero-bg-shift", Math.round(scrollY * 0.14) + "px");
        heroStage.style.setProperty("--hero-art-shift", Math.round(scrollY * -0.06) + "px");
      }
    }
    if (typeof window.addEventListener === "function") {
      window.addEventListener("scroll", function () {
        if (!scrollTicking) {
          scrollTicking = true;
          if (typeof window.requestAnimationFrame === "function") {
            window.requestAnimationFrame(updateScrollEffects);
          } else {
            updateScrollEffects();
          }
        }
      }, { passive: true });
    }
    updateScrollEffects();

    /* Subtle desktop pointer tilt on the hero lab panel */
    var heroArt = document.querySelector(".hero-stage .hero-art");
    var labPanel = document.querySelector(".hero-stage .lab-panel");
    var supportsFinePointer = window.matchMedia && window.matchMedia("(pointer: fine)").matches;
    if (heroArt && labPanel && supportsFinePointer) {
      var tiltRaf = 0;
      var targetX = 0;
      var targetY = 0;
      heroArt.addEventListener("pointermove", function (event) {
        var rect = heroArt.getBoundingClientRect();
        var nx = (event.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
        var ny = (event.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
        targetY = nx * 9;
        targetX = ny * -8;
        if (!tiltRaf) {
          tiltRaf = window.requestAnimationFrame(function () {
            tiltRaf = 0;
            labPanel.style.setProperty("--tilt-x", targetX.toFixed(2) + "deg");
            labPanel.style.setProperty("--tilt-y", targetY.toFixed(2) + "deg");
          });
        }
      });
      heroArt.addEventListener("pointerleave", function () {
        labPanel.style.setProperty("--tilt-x", "0deg");
        labPanel.style.setProperty("--tilt-y", "0deg");
      });
    }

    /* Staggered scroll-triggered section & card reveals */
    if (!("IntersectionObserver" in window)) { return; }
    document.documentElement.classList.add("has-motion");

    var groups = [
      { selector: ".offer-heading, .section-top, .academy-left, .about-copy, .contact-intro, .faq-layout > div:first-child", scale: false, stagger: 0 },
      { selector: ".offer-card", scale: false, stagger: 80 },
      { selector: ".service-card", scale: false, stagger: 65 },
      { selector: ".product-card", scale: true, stagger: 75 },
      { selector: ".partner-card", scale: false, stagger: 90 },
      { selector: ".approach-steps article", scale: false, stagger: 85 },
      { selector: ".faq-list details", scale: false, stagger: 55 },
      { selector: ".learning-card, .about-graphic, .contact-form-card", scale: true, stagger: 0 },
      { selector: ".org-node", scale: true, stagger: 65 },
      { selector: ".director-mandate-card", scale: false, stagger: 65 }
    ];

    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) { return; }
        entry.target.classList.add("is-revealed");
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.1, rootMargin: "0px 0px -36px 0px" });

    var vh = window.innerHeight || 900;
    groups.forEach(function (g) {
      var nodes = document.querySelectorAll(g.selector);
      nodes.forEach(function (node, idx) {
        node.classList.add("reveal-item");
        if (g.scale) { node.classList.add("reveal-scale"); }
        if (g.stagger > 0) {
          var delay = Math.min(320, (idx % 4) * g.stagger);
          node.style.setProperty("--reveal-delay", delay + "ms");
        }
        var rect = node.getBoundingClientRect();
        if (rect.top < vh * 0.92 && rect.bottom > 0) {
          node.classList.add("is-revealed");
        } else {
          observer.observe(node);
        }
      });
    });

    /* Safety fallback: ensure nothing stays hidden after rapid scroll/jump */
    var safetyTimer = window.setTimeout(function () {
      document.querySelectorAll(".reveal-item:not(.is-revealed)").forEach(function (el) {
        var r = el.getBoundingClientRect();
        if (r.top < (window.innerHeight || 900) * 1.15) {
          el.classList.add("is-revealed");
        }
      });
    }, 2500);
    window.addEventListener("hashchange", function () {
      window.clearTimeout(safetyTimer);
      document.querySelectorAll(".reveal-item:not(.is-revealed)").forEach(function (el) {
        el.classList.add("is-revealed");
      });
    });
  }());
}());
