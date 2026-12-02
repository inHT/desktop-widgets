/* 桌面宿主：控制面板、拖拽、锁定、点击区域。新组件只注册，不改这里的拖拽逻辑。 */
(function () {
  const desktop = document.getElementById("desktop");
  let state = null;
  let saveTimer = 0;
  let regionTimer = 0;
  const lockListeners = {};
  const mounted = {};

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function lockIcon(locked) {
    if (locked) {
      return '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>';
    }
    return '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8 11V8a4 4 0 0 1 7.2-2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
  }

  function defaultState() {
    return { version: 1, topmost: false, theme: null, glass: false, panel: { x: 18, y: 18, locked: false }, widgets: {} };
  }

  function normalize(raw) {
    const next = raw && raw.version === 1 ? raw : defaultState();
    next.topmost = !!next.topmost;
    if (next.theme !== "light" && next.theme !== "dark") {
      const dark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
      next.theme = dark ? "dark" : "light";
    }
    next.glass = !!next.glass;
    next.panel = Object.assign({ x: 18, y: 18, locked: false }, next.panel || {});
    next.widgets = next.widgets || {};
    delete next.metrics;
    return next;
  }

  function ensureAll() {
    DeskWidgets.all().forEach(function (def) {
      if (state.widgets[def.id]) {
        const item = state.widgets[def.id];
        item.x = Number.isFinite(item.x) ? item.x : def.defaultPlacement.x;
        item.y = Number.isFinite(item.y) ? item.y : def.defaultPlacement.y;
        item.width = item.width || def.defaultPlacement.width;
        item.locked = !!item.locked;
        if (item.visible == null) item.visible = true;
        if (!item.data || typeof item.data !== "object") item.data = def.initialData();
        if (def.id === "schedule") {
          if (!Array.isArray(item.data.semesters)) item.data.semesters = [];
          if (!item.data.week) item.data.week = 1;
        }
        return;
      }
      state.widgets[def.id] = {
        x: def.defaultPlacement.x,
        y: def.defaultPlacement.y,
        width: def.defaultPlacement.width,
        locked: false,
        visible: true,
        data: def.initialData(),
      };
    });
  }

  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      if (!window.pywebview) return;
      pywebview.api.save_state(JSON.stringify(state));
    }, 180);
  }

  function flush() {
    clearTimeout(saveTimer);
    if (!window.pywebview) return Promise.resolve();
    return pywebview.api.save_state(JSON.stringify(state));
  }

  function clamp(x, y, el) {
    const w = el.offsetWidth || 80;
    const h = el.offsetHeight || 40;
    const maxX = Math.max(0, window.innerWidth - w);
    const maxY = Math.max(0, window.innerHeight - h);
    return {
      x: Math.min(maxX, Math.max(0, x)),
      y: Math.min(maxY, Math.max(0, y)),
    };
  }

  function applyPreferredSize() {
    const vp = { width: window.innerWidth, height: window.innerHeight };
    if (vp.width < 80 || vp.height < 80) return;
    DeskWidgets.all().forEach(function (def) {
      const item = mounted[def.id];
      const placement = state.widgets[def.id];
      if (!item || !placement || typeof def.preferredSize !== "function") return;
      const size = def.preferredSize(vp) || {};
      if (size.width) {
        placement.width = Math.round(size.width);
        item.art.style.width = placement.width + "px";
      }
      if (size.height) item.art.style.height = Math.round(size.height) + "px";
    });
  }

  function fitViewport() {
    applyPreferredSize();
    desktop.querySelectorAll(".widget").forEach(function (el) {
      if (el.hidden) return;
      const placement = el.dataset.id === "panel" ? state.panel : state.widgets[el.dataset.id];
      if (!placement || el.offsetHeight < 2) return;
      const pos = clamp(placement.x, placement.y, el);
      placement.x = pos.x;
      placement.y = pos.y;
      el.style.left = pos.x + "px";
      el.style.top = pos.y + "px";
    });
    persist();
    pushRegions();
  }

  let fitTimer = 0;
  function scheduleFit() {
    clearTimeout(fitTimer);
    fitTimer = setTimeout(fitViewport, 60);
  }

  function scheduleRegions() {
    if (regionTimer) return;
    regionTimer = setTimeout(function () {
      regionTimer = 0;
      pushRegions();
    }, 40);
  }

  function pushRegions() {
    if (!window.pywebview) return;
    const rects = [];
    desktop.querySelectorAll(".widget").forEach(function (el) {
      if (el.hidden) return;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      rects.push({ x: r.left, y: r.top, w: r.width, h: r.height, radius: 22 });
    });
    pywebview.api.set_regions({
      cssWidth: document.documentElement.clientWidth || window.innerWidth,
      rects: rects,
    });
  }

  function setVisible(id, visible) {
    const item = state.widgets[id];
    if (!item) return;
    item.visible = !!visible;
    const widget = mounted[id];
    if (widget) widget.art.hidden = !item.visible;
    const sw = desktop.querySelector('[data-toggle="' + id + '"]');
    if (sw) sw.classList.toggle("on", item.visible);
    persist();
    if (item.visible) scheduleFit();
    else pushRegions();
  }

  function makeCtx(id) {
    lockListeners[id] = [];
    return {
      getData: function () {
        return state.widgets[id].data;
      },
      setData: function (next) {
        state.widgets[id].data = next;
        persist();
      },
      patchData: function (partial) {
        Object.assign(state.widgets[id].data, partial);
        persist();
      },
      isLocked: function () {
        return !!state.widgets[id].locked;
      },
      onLockChange: function (fn) {
        lockListeners[id].push(fn);
      },
      relayout: scheduleRegions,
      refit: scheduleFit,
      reveal: function () {
        if (state.widgets[id] && !state.widgets[id].visible) setVisible(id, true);
      },
      pickTextFile: function () {
        return pywebview.api.pick_ics();
      },
    };
  }

  function bindDrag(art, placement) {
    const handle = art.querySelector("[data-drag]");
    handle.addEventListener("pointerdown", function (e) {
      if (e.button !== 0 || placement.locked) return;
      if (e.target.closest("button, input, select, a")) return;
      try {
        handle.setPointerCapture(e.pointerId);
      } catch (err) {}
      const sx = e.clientX;
      const sy = e.clientY;
      const ox = placement.x;
      const oy = placement.y;
      function move(ev) {
        const pos = clamp(ox + ev.clientX - sx, oy + ev.clientY - sy, art);
        placement.x = pos.x;
        placement.y = pos.y;
        art.style.left = pos.x + "px";
        art.style.top = pos.y + "px";
        scheduleRegions();
      }
      function up(ev) {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", up);
        handle.removeEventListener("pointercancel", up);
        move(ev);
        persist();
        pushRegions();
      }
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
      handle.addEventListener("pointercancel", up);
    });
  }

  function setLockIcon(btn, locked) {
    btn.innerHTML = lockIcon(locked);
    btn.title = locked ? "已锁定，不能拖动" : "锁定位置";
    btn.setAttribute("aria-pressed", locked ? "true" : "false");
    const art = btn.closest(".widget");
    if (art) art.classList.toggle("locked", !!locked);
  }

  function applyTheme() {
    document.documentElement.dataset.theme = state.theme === "dark" ? "dark" : "light";
    if (state.glass) document.documentElement.dataset.glass = "on";
    else delete document.documentElement.dataset.glass;
  }

  function renderPanel() {
    const art = document.createElement("article");
    art.className = "widget glass panel";
    art.dataset.id = "panel";
    art.style.left = state.panel.x + "px";
    art.style.top = state.panel.y + "px";
    art.style.width = "300px";
    const rows = DeskWidgets.all()
      .map(function (def) {
        const on = state.widgets[def.id].visible ? " on" : "";
        return (
          '<div class="wrow"><div><div class="wtitle">' +
          esc(def.title) +
          '</div><div class="wdesc">' +
          esc(def.description) +
          '</div></div><button type="button" class="switch' +
          on +
          '" data-toggle="' +
          esc(def.id) +
          '" aria-label="显示' +
          esc(def.title) +
          '"><i></i></button></div>'
        );
      })
      .join("");
    art.innerHTML =
      '<header class="widget-head"><div class="drag-handle" data-drag>小组件</div>' +
      '<button type="button" class="icon-btn" data-lock style="color:var(--text)"></button></header>' +
      '<div class="panel-body"><p class="lede">拖动标题栏移动位置。锁定之后就不能再拖。</p>' +
      '<div class="wlist">' +
      rows +
      "</div>" +
      '<div class="wrow"><div><div class="wtitle">深色外观</div><div class="wdesc" data-theme-copy>' +
      (state.theme === "dark" ? "当前是深色" : "当前是浅色") +
      '</div></div><button type="button" class="switch' +
      (state.theme === "dark" ? " on" : "") +
      '" data-theme aria-label="深色外观"><i></i></button></div>' +
      '<div class="wrow"><div><div class="wtitle">毛玻璃</div><div class="wdesc" data-glass-copy>' +
      (state.glass ? "当前是毛玻璃" : "当前是实色") +
      '</div></div><button type="button" class="switch' +
      (state.glass ? " on" : "") +
      '" data-glass aria-label="毛玻璃"><i></i></button></div>' +
      '<div class="wrow"><div><div class="wtitle">窗口置顶</div><div class="wdesc">浮在其他窗口上面</div></div>' +
      '<button type="button" class="switch' +
      (state.topmost ? " on" : "") +
      '" data-topmost aria-label="窗口置顶"><i></i></button></div>' +
      '<button type="button" class="quit" data-quit>退出</button></div>';
    setLockIcon(art.querySelector("[data-lock]"), state.panel.locked);
    desktop.appendChild(art);
    bindDrag(art, state.panel);
    art.querySelector("[data-lock]").addEventListener("click", function () {
      state.panel.locked = !state.panel.locked;
      setLockIcon(art.querySelector("[data-lock]"), state.panel.locked);
      persist();
    });
    art.querySelector("[data-theme]").addEventListener("click", function (e) {
      state.theme = state.theme === "dark" ? "light" : "dark";
      e.currentTarget.classList.toggle("on", state.theme === "dark");
      art.querySelector("[data-theme-copy]").textContent = state.theme === "dark" ? "当前是深色" : "当前是浅色";
      applyTheme();
      persist();
    });
    art.querySelector("[data-glass]").addEventListener("click", function (e) {
      state.glass = !state.glass;
      e.currentTarget.classList.toggle("on", state.glass);
      art.querySelector("[data-glass-copy]").textContent = state.glass ? "当前是毛玻璃" : "当前是实色";
      applyTheme();
      persist();
    });
    art.querySelector("[data-topmost]").addEventListener("click", function (e) {
      state.topmost = !state.topmost;
      e.currentTarget.classList.toggle("on", state.topmost);
      pywebview.api.set_topmost(state.topmost);
      persist();
    });
    art.querySelector("[data-quit]").addEventListener("click", function () {
      flush().then(function () {
        return pywebview.api.quit();
      });
    });
    art.querySelectorAll("[data-toggle]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const id = btn.dataset.toggle;
        const item = state.widgets[id];
        if (!item) return;
        setVisible(id, !item.visible);
      });
    });
  }

  function renderWidgets() {
    DeskWidgets.all().forEach(function (def) {
      const placement = state.widgets[def.id];
      const art = document.createElement("article");
      art.className = "widget glass " + def.id;
      art.dataset.id = def.id;
      const vp = { width: window.innerWidth, height: window.innerHeight };
      if (vp.width >= 80 && vp.height >= 80 && typeof def.preferredSize === "function") {
        const size = def.preferredSize(vp) || {};
        if (size.width) placement.width = Math.round(size.width);
        if (size.height) art.style.height = Math.round(size.height) + "px";
      }
      art.style.left = placement.x + "px";
      art.style.top = placement.y + "px";
      art.style.width = placement.width + "px";
      art.hidden = !placement.visible;
      art.innerHTML =
        '<header class="widget-head"><div class="drag-handle" data-drag>' +
        esc(def.title) +
        '</div><div class="head-actions"></div>' +
        '<button type="button" class="icon-btn" data-lock style="color:var(--text)"></button></header>' +
        '<div class="widget-body"></div>';
      const lockBtn = art.querySelector("[data-lock]");
      setLockIcon(lockBtn, placement.locked);
      desktop.appendChild(art);
      const handle = def.mount(art.querySelector(".widget-body"), art.querySelector(".head-actions"), makeCtx(def.id));
      mounted[def.id] = { art: art, handle: handle };
      bindDrag(art, placement);
      lockBtn.addEventListener("click", function () {
        placement.locked = !placement.locked;
        setLockIcon(lockBtn, placement.locked);
        (lockListeners[def.id] || []).forEach(function (fn) {
          fn(placement.locked);
        });
        persist();
      });
      if (window.ResizeObserver) {
        const ro = new ResizeObserver(scheduleRegions);
        ro.observe(art);
      }
    });
  }

  function showFatal(err) {
    desktop.innerHTML = '<div class="fallback">启动失败：' + esc(err && err.message ? err.message : err) + "</div>";
  }

  async function boot() {
    const payload = await pywebview.api.bootstrap();
    if (payload && payload.state) {
      try {
        state = JSON.parse(payload.state);
      } catch (e) {
        state = null;
      }
    }
    state = normalize(state);
    applyTheme();
    ensureAll();
    const schedule = state.widgets.schedule;
    const empty = !schedule.data.semesters.length;
    if (empty && payload && payload.sampleIcs) {
      const sem = DeskIcs.parseIcs(payload.sampleIcs);
      if (sem && sem.courses.length) {
        schedule.data.semesters = [sem];
        schedule.data.activeSemesterId = sem.id;
        schedule.data.week = DeskIcs.weekContaining(sem, new Date());
      }
    }
    renderPanel();
    renderWidgets();
    fitViewport();
    window.__widgetSummon = function () {
      state.topmost = true;
      var sw = desktop.querySelector("[data-topmost]");
      if (sw) sw.classList.add("on");
      persist();
    };
    if (state.topmost) pywebview.api.set_topmost(true);
    window.addEventListener("resize", scheduleFit);
    setTimeout(scheduleFit, 400);
    setTimeout(scheduleFit, 1200);
  }

  window.addEventListener("pywebviewready", function () {
    boot().catch(showFatal);
  });

  setTimeout(function () {
    if (!window.pywebview) {
      desktop.innerHTML =
        '<div class="fallback">请双击文件夹里的「启动课表小组件.bat」打开，不要直接打开网页。</div>';
    }
  }, 1800);
})();
