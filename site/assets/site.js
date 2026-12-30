(function () {
  var REPO = "egedursun/blackshard-engram";
  var STORE = "blackshard.site.language";
  var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var i18n = {};
  try {
    i18n = JSON.parse(document.getElementById("site-i18n").textContent);
  } catch (e) {}

  function format(template, values) {
    return String(template).replace(/\{(\w+)\}/g, function (_, k) {
      return values[k] == null ? "" : values[k];
    });
  }

  function all(selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
  }

  var topbar = document.querySelector("[data-topbar]");
  var ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () {
      ticking = false;
      if (!topbar) return;
      var y = window.scrollY;
      var max = document.documentElement.scrollHeight - window.innerHeight;
      topbar.classList.toggle("scrolled", y > 8);
      topbar.style.setProperty("--p", max > 0 ? Math.min(1, y / max).toFixed(4) : "0");
    });
  }
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);

  var menuBtn = document.querySelector("[data-menu]");
  var sheet = document.getElementById("sheet");
  function setMenu(open) {
    if (!menuBtn || !sheet) return;
    menuBtn.setAttribute("aria-expanded", String(open));
    sheet.hidden = !open;
    topbar.classList.toggle("open", open);
    onScroll();
  }
  if (menuBtn && sheet) {
    menuBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      setMenu(sheet.hidden);
    });
    all("a", sheet).forEach(function (a) {
      a.addEventListener("click", function () {
        setMenu(false);
      });
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !sheet.hidden) {
        setMenu(false);
        menuBtn.focus();
      }
    });
    document.addEventListener("click", function (e) {
      if (!sheet.hidden && !e.target.closest("#sheet")) setMenu(false);
    });
    topbar.addEventListener("topbarmode", function () {
      if (!topbar.classList.contains("compact")) setMenu(false);
    });
  }

  var reveals = all(".reveal");
  reveals.forEach(function (el) {
    var parent = el.parentElement;
    if (!parent) return;
    var siblings = Array.prototype.filter.call(parent.children, function (c) {
      return c.classList.contains("reveal");
    });
    var index = siblings.indexOf(el);
    if (index > 0) el.style.setProperty("--d", Math.min(index, 6) * 90 + "ms");
  });
  if ("IntersectionObserver" in window && !reduced) {
    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
            io.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.06 }
    );
    reveals.forEach(function (el) {
      io.observe(el);
    });
  } else {
    reveals.forEach(function (el) {
      el.classList.add("in");
    });
  }

  var navLinks = all(".nav a");
  var navTargets = navLinks
    .map(function (a) {
      return { link: a, el: document.querySelector(a.getAttribute("href")) };
    })
    .filter(function (t) {
      return t.el;
    });
  function spy() {
    var line = window.innerHeight * 0.4;
    var current = null;
    navTargets.forEach(function (t) {
      var r = t.el.getBoundingClientRect();
      if (r.top <= line && r.bottom > line) current = t.link;
    });
    navLinks.forEach(function (a) {
      a.classList.toggle("active", a === current);
    });
  }
  window.addEventListener("scroll", function () {
    requestAnimationFrame(spy);
  }, { passive: true });
  spy();

  if (window.matchMedia && window.matchMedia("(hover: hover)").matches) {
    all("[data-spot]").forEach(function (card) {
      card.addEventListener("pointermove", function (e) {
        var r = card.getBoundingClientRect();
        card.style.setProperty("--mx", e.clientX - r.left + "px");
        card.style.setProperty("--my", e.clientY - r.top + "px");
      });
    });
  }

  function closeMenus(except) {
    all("[data-lang-menu]").forEach(function (menu) {
      if (menu === except) return;
      menu.querySelector(".lang-btn").setAttribute("aria-expanded", "false");
      menu.querySelector(".lang-list").hidden = true;
    });
  }

  all("[data-lang-menu]").forEach(function (menu) {
    var btn = menu.querySelector(".lang-btn");
    var list = menu.querySelector(".lang-list");
    var items = all("a", list);
    function open(focusIndex) {
      closeMenus(menu);
      btn.setAttribute("aria-expanded", "true");
      list.hidden = false;
      var current = items.findIndex(function (a) {
        return a.getAttribute("aria-current") === "true";
      });
      var idx = focusIndex != null ? focusIndex : Math.max(0, current);
      if (items[idx]) items[idx].focus();
    }
    function close(focusButton) {
      btn.setAttribute("aria-expanded", "false");
      list.hidden = true;
      if (focusButton) btn.focus();
    }
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      if (list.hidden) open();
      else close(false);
    });
    btn.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        open(e.key === "ArrowUp" ? items.length - 1 : 0);
      }
    });
    list.addEventListener("keydown", function (e) {
      var idx = items.indexOf(document.activeElement);
      if (e.key === "Escape") {
        e.preventDefault();
        close(true);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        items[(idx + 1) % items.length].focus();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        items[(idx - 1 + items.length) % items.length].focus();
      } else if (e.key === "Home") {
        e.preventDefault();
        items[0].focus();
      } else if (e.key === "End") {
        e.preventDefault();
        items[items.length - 1].focus();
      } else if (e.key === "Tab") {
        close(false);
      }
    });
    items.forEach(function (a) {
      a.addEventListener("click", function () {
        try {
          localStorage.setItem(STORE, a.getAttribute("data-lang"));
        } catch (err) {}
        if (location.hash) a.href = a.getAttribute("href") + location.hash;
      });
    });
  });
  document.addEventListener("click", function (e) {
    if (!e.target.closest("[data-lang-menu]")) closeMenus(null);
  });

  var show = document.querySelector("[data-show]");
  if (show) {
    var tablist = show.querySelector('[role="tablist"]');
    var indicator = show.querySelector(".tab-ind");
    var tabs = all('[role="tab"]', show);
    var place = function (tab) {
      if (!indicator || !tab) return;
      indicator.style.width = tab.offsetWidth + "px";
      indicator.style.transform = "translateX(" + tab.offsetLeft + "px)";
    };
    var current = function () {
      return tabs.filter(function (t) {
        return t.getAttribute("aria-selected") === "true";
      })[0];
    };
    var select = function (tab, focus) {
      tabs.forEach(function (t) {
        var on = t === tab;
        var key = t.id.replace("tab-", "");
        var panel = document.getElementById("panel-" + key);
        var caption = show.querySelector('[data-caption="' + key + '"]');
        t.setAttribute("aria-selected", String(on));
        t.tabIndex = on ? 0 : -1;
        if (on) {
          panel.hidden = false;
          var img = panel.querySelector("img");
          if (img) img.loading = "eager";
          requestAnimationFrame(function () {
            requestAnimationFrame(function () {
              panel.classList.add("on");
            });
          });
        } else {
          panel.classList.remove("on");
          panel.hidden = true;
        }
        caption.hidden = !on;
      });
      place(tab);
      if (focus) tab.focus();
      var left = tab.offsetLeft - (tablist.clientWidth - tab.offsetWidth) / 2;
      tablist.scrollTo({ left: left, behavior: reduced ? "auto" : "smooth" });
    };
    tabs.forEach(function (tab, i) {
      tab.addEventListener("click", function () {
        select(tab, false);
      });
      tab.addEventListener("keydown", function (e) {
        var next = null;
        if (e.key === "ArrowRight") next = tabs[(i + 1) % tabs.length];
        else if (e.key === "ArrowLeft") next = tabs[(i - 1 + tabs.length) % tabs.length];
        else if (e.key === "Home") next = tabs[0];
        else if (e.key === "End") next = tabs[tabs.length - 1];
        if (next) {
          e.preventDefault();
          select(next, true);
        }
      });
    });
    var ready = function () {
      if (!indicator) return;
      indicator.style.transition = "none";
      place(current());
      tablist.classList.add("ready");
      requestAnimationFrame(function () {
        indicator.style.transition = "";
      });
    };
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(ready);
    else ready();
    window.addEventListener("resize", function () {
      place(current());
    });
    var warm = function () {
      all(".panel img", show).forEach(function (img) {
        img.loading = "eager";
      });
    };
    if ("requestIdleCallback" in window) requestIdleCallback(warm, { timeout: 4000 });
    else setTimeout(warm, 2500);
  }

  function detectOs() {
    var p = ((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "").toLowerCase();
    var ua = navigator.userAgent.toLowerCase();
    if (/iphone|ipad|ipod|android/.test(ua)) return null;
    if (p.indexOf("mac") >= 0 || ua.indexOf("mac os") >= 0) return "mac";
    if (p.indexOf("win") >= 0 || ua.indexOf("windows") >= 0) return "windows";
    if (p.indexOf("linux") >= 0 || ua.indexOf("linux") >= 0) return "linux";
    return null;
  }

  var os = detectOs();
  var primary = document.querySelector("[data-primary-download]");
  if (os && i18n.os) {
    if (primary) primary.querySelector("[data-primary-label]").textContent = format(i18n.forOs, { os: i18n.os[os] });
    all("[data-platform]").forEach(function (card) {
      var mine = card.getAttribute("data-platform") === os;
      var btn = card.querySelector(".btn");
      card.classList.toggle("detected", mine);
      card.querySelector(".detected-tag").hidden = !mine;
      if (!mine && btn) {
        btn.classList.remove("btn-primary");
        btn.classList.add("btn-ghost");
      }
    });
  }

  var PATTERNS = {
    mac: [/aarch64\.dmg$/i, /\.dmg$/i],
    windows: [/-setup\.exe$/i, /\.msi$/i, /\.exe$/i],
    linux: [/\.AppImage$/i, /\.deb$/i, /\.rpm$/i],
  };

  function pick(assets, patterns) {
    for (var i = 0; i < patterns.length; i++) {
      for (var j = 0; j < assets.length; j++) {
        if (patterns[i].test(assets[j].name)) return assets[j].browser_download_url;
      }
    }
    return null;
  }

  var releases = window.BlackShardReleases;
  var releasePages = {};
  function releasePage(page) {
    if (!releasePages[page]) {
      releasePages[page] = fetch("https://api.github.com/repos/" + REPO + "/releases?per_page=" + releases.PER_PAGE + "&page=" + page, {
        headers: { Accept: "application/vnd.github+json" },
      }).then(function (r) {
        return r.ok ? r.json() : [];
      });
    }
    return releasePages[page];
  }
  if (window.fetch && releases) {
    releases
      .latest(releasePage)
      .then(function (release) {
        if (!release || !release.assets) return;
        var urls = {};
        Object.keys(PATTERNS).forEach(function (k) {
          urls[k] = pick(release.assets, PATTERNS[k]);
          var link = document.querySelector('[data-download="' + k + '"]');
          if (link && urls[k]) link.href = urls[k];
        });
        if (os && urls[os] && primary) primary.href = urls[os];
        var version = document.querySelector("[data-version]");
        if (version && release.tag_name) {
          version.textContent = format(i18n.version, { version: String(release.tag_name).replace(/^v/, "") });
          version.hidden = false;
        }
      })
      .catch(function () {});
  }

  var worldDownload = document.querySelector("[data-world-download]");
  var worldSource = document.querySelector("[data-world-source]");
  if (window.fetch && releases && releases.latestWorld && worldDownload) {
    releases
      .latestWorld(releasePage)
      .then(function (release) {
        if (!release) return;
        var assets = release.assets || [];
        var page = release.html_url || "";
        Object.keys(PATTERNS).forEach(function (k) {
          var link = worldDownload.querySelector('[data-world-asset="' + k + '"]');
          var url = pick(assets, PATTERNS[k]) || page;
          if (!link) return;
          if (url) link.href = url;
          if (os) {
            link.classList.toggle("btn-primary", k === os);
            link.classList.toggle("btn-ghost", k !== os);
          }
        });
        var notes = worldDownload.querySelector("[data-world-notes]");
        if (notes && page) notes.href = page;
        var version = worldDownload.querySelector("[data-world-version]");
        if (version && release.tag_name && i18n.version) {
          version.textContent = format(i18n.version, { version: String(release.tag_name).replace(/^world-v/, "") });
          version.hidden = false;
        }
        worldDownload.hidden = false;
        if (worldSource) worldSource.hidden = true;
      })
      .catch(function () {});
  }
  all("[data-order]").forEach(function (orderForm) {
    var form = orderForm.getAttribute("data-order");
    var orderSent = document.querySelector('[data-order-sent="' + form + '"]');
    var order = i18n.orders && i18n.orders[form];
    if (orderSent && order) setupOrder(orderForm, orderSent, order);
  });

  function setupOrder(orderForm, orderSent, order) {
    var orderText = "";
    var orderUrl = "";
    var copyLabel = orderSent.querySelector("[data-order-copy-label]");

    function compose() {
      var lines = [order.greeting, ""];
      all("[data-field]", orderForm).forEach(function (el) {
        var value = el.value.trim();
        if (!value) return;
        var key = el.getAttribute("data-field");
        var label = order.fields[key];
        if (el.tagName === "SELECT" && order.options[key]) value = order.options[key][value] || value;
        if (el.tagName === "TEXTAREA") lines.push(label + ":", value, "");
        else lines.push(label + ": " + value);
      });
      if (lines[lines.length - 1] !== "") lines.push("");
      lines.push(order.priceLabel + ": " + order.price);
      return lines.join("\n");
    }

    function openMail() {
      window.location.href = orderUrl;
    }

    orderForm.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!orderForm.reportValidity()) return;
      orderText = compose();
      orderUrl = "mailto:" + order.email + "?subject=" + encodeURIComponent(order.subject) + "&body=" + encodeURIComponent(orderText.replace(/\n/g, "\r\n"));
      openMail();
      orderSent.hidden = false;
      orderSent.focus({ preventScroll: true });
      orderSent.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "nearest" });
    });

    orderSent.querySelector("[data-order-again]").addEventListener("click", openMail);

    orderSent.querySelector("[data-order-copy]").addEventListener("click", function () {
      var text = "To: " + order.email + "\nSubject: " + order.subject + "\n\n" + orderText;
      var done = function () {
        if (!copyLabel) return;
        copyLabel.textContent = order.copied;
        setTimeout(function () {
          copyLabel.textContent = order.copy;
        }, 2200);
      };
      var fallback = function () {
        var area = document.createElement("textarea");
        area.value = text;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        try {
          if (document.execCommand("copy")) done();
        } catch (err) {}
        document.body.removeChild(area);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback);
      else fallback();
    });
  }
})();
