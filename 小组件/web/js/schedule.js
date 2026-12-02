/* 课表组件。由 DeskWidgets.register 挂到控制面板，不负责窗口拖拽。 */
(function (root) {
  const Ics = root.DeskIcs;
  const Model = root.DeskModel;
  const DOW = ["一", "二", "三", "四", "五", "六", "日"];
  const PALETTE = [
    "#C4727A",
    "#6E9E90",
    "#D09558",
    "#6A90B4",
    "#8E78AE",
    "#C17A55",
    "#5F8C88",
    "#A07870",
    "#7E9458",
    "#B56B84",
    "#5E7894",
    "#A08A52",
  ];

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  function colorFor(name) {
    let h = 0;
    const text = String(name || "");
    for (let i = 0; i < text.length; i++) h = (h * 33 + text.charCodeAt(i)) >>> 0;
    return PALETTE[h % PALETTE.length];
  }

  function glowOf(hex) {
    const n = parseInt(hex.slice(1), 16);
    return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + ",0.95)";
  }

  function chevron(dir) {
    const d = dir === "left" ? "M14 5 L8 12 L14 19" : "M10 5 L16 12 L10 19";
    return (
      '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="' +
      d +
      '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'
    );
  }

  let collapsed = true;

  // 边框 1 + 正文右内边距 8 + 滚动区内边距 2 + 滚动条 8。左右模式都有纵向滚动，列宽才对得上。
  const CARD_FRAME = 19;
  const TIME_TRACK = 56;
  const LANE = 3;

  function expandedCardWidth(vp) {
    return Math.round(Math.max(336, Math.min(600, vp.width - 36)));
  }

  function dayTrackWidth(cardWidth) {
    return (cardWidth - CARD_FRAME - TIME_TRACK - LANE * 7) / 7;
  }

  function collapsedCardWidth(vp) {
    const day = dayTrackWidth(expandedCardWidth(vp));
    return Math.round(CARD_FRAME + TIME_TRACK + LANE + day + 4);
  }

  function preferredScheduleSize(vp) {
    const height = Math.round(Math.max(280, Math.min(680, vp.height - 36)));
    return {
      width: collapsed ? collapsedCardWidth(vp) : expandedCardWidth(vp),
      height: height,
    };
  }

  root.DeskWidgets.register({
    id: "schedule",
    title: "课表",
    description: "按周查看、导入并编辑课程",
    defaultPlacement: { x: 336, y: 24, width: 600 },
    preferredSize: function (vp) {
      return preferredScheduleSize(vp);
    },
    initialData: function () {
      return { semesters: [], activeSemesterId: null, week: 1 };
    },
    mount: function (body, actions, ctx) {
      return mountSchedule(body, actions, ctx);
    },
  });

  function mountSchedule(body, actions, ctx) {
    let editing = false;
    let dialog = null;
    let pendingIcs = "";
    let tickTimer = 0;
    let toastTimer = 0;
    let boardSig = "";
    const scheduleListeners = [];

    function publishSchedule() {
      scheduleListeners.slice().forEach(function (fn) {
        try {
          fn();
        } catch (err) {
          console.error(err);
        }
      });
    }

    root.DeskSchedule = {
      getSemester: function () {
        return semester();
      },
      subscribe: function (fn) {
        scheduleListeners.push(fn);
        return function () {
          const at = scheduleListeners.indexOf(fn);
          if (at >= 0) scheduleListeners.splice(at, 1);
        };
      },
    };

    body.classList.add("schedule-body");
    function pill(act, label) {
      return (
        '<button type="button" class="head-btn" data-act="' +
        act +
        '"><span class="btn-label">' +
        label +
        "</span></button>"
      );
    }
    actions.innerHTML =
      pill("import", "导入") + pill("periods", "节次") + pill("edit", "编辑") + pill("fold", "展开");
    body.innerHTML =
      '<div class="schedule-scroll"></div>' +
      '<footer class="footer"></footer>' +
      '<div class="overlay" hidden></div>' +
      '<div class="toast" role="status"></div>';

    const scroll = body.querySelector(".schedule-scroll");
    const footer = body.querySelector(".footer");
    const overlay = body.querySelector(".overlay");
    const toastEl = body.querySelector(".toast");
    const editBtn = actions.querySelector('[data-act="edit"]');
    const editLabel = editBtn.querySelector(".btn-label");
    const importBtn = actions.querySelector('[data-act="import"]');
    const periodsBtn = actions.querySelector('[data-act="periods"]');
    const foldBtn = actions.querySelector('[data-act="fold"]');
    const foldLabel = foldBtn.querySelector(".btn-label");

    function data() {
      return ctx.getData();
    }

    function semester() {
      const d = data();
      return (d.semesters || []).find(function (s) {
        return s.id === d.activeSemesterId;
      }) || null;
    }

    function toast(msg) {
      toastEl.textContent = msg;
      toastEl.classList.add("show");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () {
        toastEl.classList.remove("show");
      }, 2200);
    }

    function todayDay(date) {
      const js = date.getDay();
      return js === 0 ? 7 : js;
    }

    function shownWeek(sem) {
      const total = Model.weekCount(sem);
      let week = collapsed ? Ics.weekContaining(sem, new Date()) : data().week || 1;
      if (week < 1) week = 1;
      if (week > total) week = total;
      return week;
    }

    function syncChrome() {
      importBtn.hidden = collapsed;
      periodsBtn.hidden = collapsed;
      foldBtn.setAttribute("aria-expanded", collapsed ? "false" : "true");
      foldLabel.textContent = collapsed ? "展开" : "折叠";
      body.classList.toggle("collapsed", collapsed);
      const art = body.closest(".widget");
      if (art) art.classList.toggle("collapsed", collapsed);
    }

    function applyCardSize() {
      const art = body.closest(".widget");
      if (!art) return;
      const size = preferredScheduleSize({ width: window.innerWidth, height: window.innerHeight });
      art.style.width = size.width + "px";
      art.style.height = size.height + "px";
      if (ctx.refit) ctx.refit();
      else ctx.relayout();
    }

    function commit() {
      ctx.setData(data());
      renderBoard();
      renderFooter();
      armTick();
      ctx.relayout();
    }

    function closeDialog() {
      dialog = null;
      pendingIcs = "";
      overlay.hidden = true;
      overlay.innerHTML = "";
    }

    function openDialog(next) {
      dialog = next;
      paintDialog();
    }

    actions.addEventListener("click", function (e) {
      const btn = e.target.closest("[data-act]");
      if (!btn) return;
      const act = btn.dataset.act;
      if (act === "edit") {
        if (!semester()) {
          toast("请先导入课表");
          return;
        }
        editing = !editing;
        editBtn.classList.toggle("on", editing);
        editLabel.textContent = editing ? "完成" : "编辑";
        body.classList.toggle("editing", editing);
        closeDialog();
        renderBoard();
        return;
      }
      if (act === "import") {
        startImport();
        return;
      }
      if (act === "periods") {
        if (!semester()) {
          toast("请先导入课表");
          return;
        }
        openDialog({ type: "periods" });
        return;
      }
      if (act === "fold") {
        collapsed = !collapsed;
        if (collapsed) closeDialog();
        syncChrome();
        renderBoard();
        renderFooter();
        applyCardSize();
      }
    });

    function openHomework(courseId) {
      const sem = semester();
      if (!sem) return;
      const course = (sem.courses || []).find(function (c) {
        return c.id === courseId;
      });
      if (!course) {
        toast("没有找到这节课");
        return;
      }
      const next = Model.nextMeeting(sem, course.name, new Date());
      if (!next) {
        toast("这门课没有更后面的课了");
        return;
      }
      const api = root.DeskMemo;
      if (!api || typeof api.promptCourseTask !== "function") {
        toast("备忘录还没准备好");
        return;
      }
      api.promptCourseTask(next);
    }

    scroll.addEventListener("click", function (e) {
      const courseEl = e.target.closest(".course");
      if (!editing) {
        if (courseEl) openHomework(courseEl.dataset.id);
        return;
      }
      if (courseEl) {
        openDialog({ type: "edit", courseId: courseEl.dataset.id });
        return;
      }
      const slot = e.target.closest(".slot");
      if (slot) {
        openDialog({
          type: "add",
          day: +slot.dataset.day,
          startPeriod: +slot.dataset.period,
        });
      }
    });

    footer.addEventListener("click", function (e) {
      const btn = e.target.closest("[data-act]");
      if (!btn || btn.disabled) return;
      const sem = semester();
      if (!sem) return;
      const d = data();
      if (btn.dataset.act === "prev") {
        d.week = Math.max(1, d.week - 1);
        commit();
      } else if (btn.dataset.act === "next") {
        d.week = Math.min(Model.weekCount(sem), d.week + 1);
        commit();
      } else if (btn.dataset.act === "semester") {
        openDialog({ type: "semester" });
      } else if (btn.dataset.act === "week") {
        openDialog({ type: "week" });
      }
    });

    overlay.addEventListener("click", function (e) {
      if (e.target === overlay) closeDialog();
    });

    overlay.addEventListener("click", function (e) {
      const btn = e.target.closest("[data-act]");
      if (!btn) return;
      const act = btn.dataset.act;
      if (act === "cancel") closeDialog();
      else if (act === "save-course") saveCourseDialog();
      else if (act === "delete-course") deleteCourseDialog();
      else if (act === "import-new") applyImport(false);
      else if (act === "import-replace") applyImport(true);
      else if (act === "pick-semester") pickSemester(btn.dataset.id);
      else if (act === "apply-index") applySemesterIndex();
      else if (act === "delete-semester") deleteSemester();
      else if (act === "pick-week") pickWeek(+btn.dataset.week);
      else if (act === "add-period") addPeriod();
      else if (act === "remove-period") removePeriod(+btn.dataset.n);
      else if (act === "reset-periods") resetPeriods();
    });

    overlay.addEventListener("change", onPeriodField);
    overlay.addEventListener("input", onPeriodField);

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && dialog) closeDialog();
    });

    function onPeriodField(e) {
      const input = e.target.closest("[data-period-field]");
      if (!input) return;
      const sem = semester();
      if (!sem) return;
      const period = Model.periodByNumber(sem.periods, +input.dataset.n);
      if (!period) return;
      period[input.dataset.periodField] = input.value;
      ctx.setData(data());
      renderBoard();
      armTick();
    }

    function renderBoard() {
      const sem = semester();
      if (!sem) {
        const emptySig = collapsed ? "empty-collapsed" : "empty";
        if (boardSig === emptySig && scroll.querySelector(".empty")) return;
        boardSig = emptySig;
        scroll.innerHTML =
          '<div class="empty">' +
          "<p>还没有课表</p>" +
          (collapsed
            ? ""
            : '<button type="button" class="head-btn on" data-empty-import><span class="btn-label">导入 ICS</span></button>') +
          "</div>";
        const emptyImport = scroll.querySelector("[data-empty-import]");
        if (emptyImport) emptyImport.addEventListener("click", startImport);
        publishSchedule();
        ctx.relayout();
        return;
      }
      const d = data();
      const total = Model.weekCount(sem);
      if (!collapsed) {
        if (d.week < 1) d.week = 1;
        if (d.week > total) d.week = total;
      }
      const week = shownWeek(sem);
      const monday = Model.mondayOfWeek(sem, week);
      const courses = Model.coursesFor(sem, week).map(function (c) {
        return Object.assign({}, c);
      });
      Model.assignColumns(courses);
      const now = new Date();
      const statusMap = Model.statuses(courses, monday, sem.periods, now);
      const periods = sem.periods.slice().sort(function (a, b) {
        return a.n - b.n;
      });
      const gaps = Model.breaksAfter(periods);
      const rows = [];
      periods.forEach(function (p) {
        if (gaps[p.n]) rows.push({ type: "gap" });
        rows.push({ type: "period", period: p });
      });
      const rowOf = {};
      rows.forEach(function (row, i) {
        if (row.type === "period") rowOf[row.period.n] = i + 2;
      });
      const template = ["52px"]
        .concat(
          rows.map(function (row) {
            return row.type === "gap" ? "10px" : "44px";
          })
        )
        .join(" ");
      const focusDay = todayDay(now);
      const days = [];
      if (collapsed) days.push(focusDay);
      else {
        for (let day = 1; day <= 7; day++) days.push(day);
      }
      const vpNow = { width: window.innerWidth, height: window.innerHeight };
      const dayTrack = Math.max(48, dayTrackWidth(expandedCardWidth(vpNow)));
      const sig = [
        editing ? "edit" : "view",
        collapsed ? "collapsed" : "full",
        collapsed ? focusDay : 0,
        Ics.dateKey(now),
        collapsed ? dayTrack.toFixed(2) : "0",
        week,
        periods.map(function (p) {
          return p.n + "@" + p.start + "-" + p.end;
        }).join(","),
        courses
          .map(function (c) {
            return (
              c.id +
              "\t" +
              c.name +
              "\t" +
              c.day +
              "\t" +
              c.startPeriod +
              "\t" +
              c.endPeriod +
              "\t" +
              (c.location || "") +
              "\t" +
              (c.teacher || "") +
              "\t" +
              (c._col || 0) +
              "\t" +
              (statusMap.get(c.id) || "")
            );
          })
          .join("|"),
      ].join(";");
      if (sig === boardSig && scroll.querySelector(".board")) return;
      boardSig = sig;
      const mid = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 2);
      const labelDate = collapsed ? now : mid;
      const todayKey = Ics.dateKey(now);
      const columns = collapsed
        ? "var(--time-track) " + dayTrack.toFixed(2) + "px"
        : "var(--time-track) repeat(7, minmax(0, 1fr))";
      let html =
        '<div class="board" style="grid-template-columns:' +
        columns +
        ";grid-template-rows:" +
        template +
        '">';
      html +=
        '<div class="month"><span class="month-num">' +
        (labelDate.getMonth() + 1) +
        '</span><span class="month-suffix">月</span></div>';
      days.forEach(function (day) {
        const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + day - 1);
        const key = Ics.dateKey(date);
        html +=
          '<div class="dayhead' +
          (key === todayKey ? " today" : "") +
          '"><span class="dow">' +
          DOW[day - 1] +
          '</span><span class="date-num">' +
          date.getDate() +
          "</span></div>";
      });
      rows.forEach(function (row, i) {
        const gridRow = i + 2;
        if (row.type === "gap") {
          html += '<div class="gap" style="grid-column:1 / -1;grid-row:' + gridRow + '"></div>';
          return;
        }
        const p = row.period;
        html +=
          '<div class="ptime" style="grid-column:1;grid-row:' +
          gridRow +
          '"><span class="pnum">' +
          p.n +
          '</span><span class="prange">' +
          esc(p.start) +
          "<br>" +
          esc(p.end) +
          "</span></div>";
        days.forEach(function (day) {
          const col = collapsed ? 2 : day + 1;
          html +=
            '<button type="button" class="slot" data-day="' +
            day +
            '" data-period="' +
            p.n +
            '" style="grid-column:' +
            col +
            ";grid-row:" +
            gridRow +
            '"></button>';
        });
      });
      courses.forEach(function (c) {
        if (collapsed && c.day !== focusDay) return;
        const r1 = rowOf[c.startPeriod];
        const r2 = rowOf[c.endPeriod];
        if (!r1 || !r2) return;
        const col = collapsed ? 2 : c.day + 1;
        const color = colorFor(c.name);
        const st = statusMap.get(c.id) || "future";
        const cls =
          "course" +
          ((c._cols || 1) > 1 ? " narrow" : "") +
          (st === "past" ? " past" : "") +
          (st === "current" || st === "next" ? " live" : "");
        const loc = c.location ? "@" + c.location : c.teacher || "";
        const title =
          c.name +
          "  第" +
          c.startPeriod +
          "-" +
          c.endPeriod +
          "节" +
          (c.location ? "\n" + c.location : "") +
          (c.teacher ? "\n" + c.teacher : "") +
          (editing ? "" : "\n点击填写下节课作业");
        html +=
          '<button type="button" class="' +
          cls +
          '" data-id="' +
          esc(c.id) +
          '" title="' +
          esc(title) +
          '" style="grid-column:' +
          col +
          ";grid-row:" +
          r1 +
          " / " +
          (r2 + 1) +
          ";--col:" +
          (c._col || 0) +
          ";--cols:" +
          (c._cols || 1) +
          ";--glow:" +
          glowOf(color) +
          ";background:" +
          color +
          '"><span class="cname">' +
          esc(c.name) +
          "</span>" +
          (loc ? '<span class="cloc">' + esc(loc) + "</span>" : "") +
          "</button>";
      });
      html += "</div>";
      const keepTop = scroll.scrollTop;
      scroll.innerHTML = html;
      scroll.scrollTop = keepTop;
      const board = scroll.querySelector(".board");
      if (board) board.style.gridTemplateRows = template;
      publishSchedule();
      ctx.relayout();
    }

    function renderFooter() {
      const sem = semester();
      if (!sem || collapsed) {
        footer.hidden = true;
        if (!sem) footer.innerHTML = "";
        return;
      }
      footer.hidden = false;
      const d = data();
      const total = Model.weekCount(sem);
      footer.innerHTML =
        '<button type="button" class="nav" data-act="prev" ' +
        (d.week <= 1 ? "disabled" : "") +
        ' aria-label="上一周">' +
        chevron("left") +
        "</button>" +
        '<div class="footer-mid">' +
        '<button type="button" data-act="semester"><span class="btn-label">第' +
        sem.index +
        "学期</span></button>" +
        '<button type="button" data-act="week"><span class="btn-label">第' +
        d.week +
        "周</span></button>" +
        "</div>" +
        '<button type="button" class="nav" data-act="next" ' +
        (d.week >= total ? "disabled" : "") +
        ' aria-label="下一周">' +
        chevron("right") +
        "</button>";
    }

    function paintDialog() {
      if (!dialog) {
        overlay.hidden = true;
        overlay.innerHTML = "";
        return;
      }
      overlay.hidden = false;
      overlay.innerHTML = dialogHtml(dialog);
      const field = overlay.querySelector('input[name="name"], input[name="index"]');
      if (field) field.focus();
    }

    function dialogHtml(spec) {
      const sem = semester();
      if (spec.type === "edit" || spec.type === "add") return courseForm(spec, sem);
      if (spec.type === "periods") return periodForm(sem);
      if (spec.type === "semester") return semesterForm(sem);
      if (spec.type === "week") return weekForm(sem);
      if (spec.type === "import") return importForm();
      return "";
    }

    function courseForm(spec, sem) {
      const periods = sem.periods;
      const maxN = periods.length ? periods[periods.length - 1].n : 1;
      let name = "";
      let start = spec.startPeriod || 1;
      let end = spec.startPeriod || 1;
      let title = "添加课程";
      let extra = "";
      if (spec.type === "edit") {
        const course = sem.courses.find(function (c) {
          return c.id === spec.courseId;
        });
        if (!course) return "";
        name = course.name;
        start = course.startPeriod;
        end = course.endPeriod;
        title = "编辑课程";
        extra = '<button type="button" class="text-danger" data-act="delete-course">删除这节课</button>';
      }
      return sheet(
        title,
        '<label>课程名<input name="name" maxlength="40" value="' +
          esc(name) +
          '"></label>' +
          '<div class="field-row">' +
          "<label>第几节开始" +
          numberSelect("start", start, maxN) +
          "</label>" +
          "<label>第几节结束" +
          numberSelect("end", end, maxN) +
          "</label></div>" +
          '<p class="hint">只改当前这一周，其他周保持原样。</p>' +
          extra +
          '<div class="sheet-actions"><button type="button" data-act="cancel">取消</button>' +
          '<button type="button" class="head-btn on" data-act="save-course">保存</button></div>'
      );
    }

    function numberSelect(name, value, maxN) {
      let html = '<select name="' + name + '">';
      for (let n = 1; n <= maxN; n++) {
        html += '<option value="' + n + '"' + (n === value ? " selected" : "") + ">第" + n + "节</option>";
      }
      html += "</select>";
      return html;
    }

    function periodForm(sem) {
      const rows = sem.periods
        .map(function (p) {
          return (
            '<div class="period-edit">' +
            "<span>第" +
            p.n +
            "节</span>" +
            '<input type="time" data-period-field="start" data-n="' +
            p.n +
            '" value="' +
            esc(p.start) +
            '">' +
            "<i>到</i>" +
            '<input type="time" data-period-field="end" data-n="' +
            p.n +
            '" value="' +
            esc(p.end) +
            '">' +
            '<button type="button" class="icon-btn tiny" data-act="remove-period" data-n="' +
            p.n +
            '" title="删除此节">×</button></div>'
          );
        })
        .join("");
      return sheet(
        "节次时间",
        rows +
          '<div class="sheet-actions">' +
          '<button type="button" data-act="add-period">添加一节</button>' +
          '<button type="button" data-act="reset-periods">恢复默认</button>' +
          '<button type="button" class="head-btn on" data-act="cancel">完成</button></div>'
      );
    }

    function semesterForm(sem) {
      const d = data();
      const list = (d.semesters || [])
        .map(function (item) {
          const on = item.id === sem.id ? " on" : "";
          return (
            '<button type="button" class="choice' +
            on +
            '" data-act="pick-semester" data-id="' +
            esc(item.id) +
            '">第' +
            item.index +
            "学期</button>"
          );
        })
        .join("");
      const del =
        d.semesters.length > 1
          ? '<button type="button" class="text-danger" data-act="delete-semester">删除当前学期</button>'
          : "";
      return sheet(
        "切换学期",
        '<div class="choice-list">' +
          list +
          "</div>" +
          '<label>显示为第几学期<input name="index" type="number" min="1" max="20" value="' +
          sem.index +
          '"></label>' +
          del +
          '<div class="sheet-actions"><button type="button" data-act="cancel">关闭</button>' +
          '<button type="button" class="head-btn on" data-act="apply-index">确定</button></div>'
      );
    }

    function weekForm(sem) {
      const d = data();
      const total = Model.weekCount(sem);
      const todayWeek = Ics.weekContaining(sem, new Date());
      let html = '<div class="week-grid">';
      for (let w = 1; w <= total; w++) {
        const cls = "choice" + (w === d.week ? " on" : "") + (w === todayWeek ? " mark" : "");
        html +=
          '<button type="button" class="' +
          cls +
          '" data-act="pick-week" data-week="' +
          w +
          '">' +
          w +
          "</button>";
      }
      html += "</div>";
      return sheet("选择周次", html + '<div class="sheet-actions"><button type="button" data-act="cancel">关闭</button></div>');
    }

    function importForm() {
      return sheet(
        "导入课表",
        "<p>这份 ICS 要放在哪里？</p>" +
          '<div class="sheet-actions column">' +
          '<button type="button" class="head-btn on" data-act="import-new">作为新学期</button>' +
          '<button type="button" data-act="import-replace">替换当前学期的课程</button>' +
          '<button type="button" data-act="cancel">取消</button></div>'
      );
    }

    function sheet(title, inner) {
      return '<div class="sheet" role="dialog"><h3>' + title + "</h3>" + inner + "</div>";
    }

    function readCourseFields() {
      const name = (overlay.querySelector('[name="name"]').value || "").trim();
      const start = +overlay.querySelector('[name="start"]').value;
      const end = +overlay.querySelector('[name="end"]').value;
      if (!name) {
        toast("请填写课程名");
        return null;
      }
      if (!start || !end) return null;
      if (end < start) {
        toast("结束节需要不早于开始节");
        return null;
      }
      return { name: name, startPeriod: start, endPeriod: end };
    }

    function saveCourseDialog() {
      const sem = semester();
      const fields = readCourseFields();
      if (!sem || !fields || !dialog) return;
      const week = shownWeek(sem);
      if (dialog.type === "edit") {
        Model.editCourse(sem, dialog.courseId, week, fields);
      } else {
        Model.addCourse(sem, {
          name: fields.name,
          day: dialog.day,
          startPeriod: fields.startPeriod,
          endPeriod: fields.endPeriod,
          week: week,
        });
      }
      closeDialog();
      commit();
    }

    function deleteCourseDialog() {
      const sem = semester();
      if (!sem || !dialog || dialog.type !== "edit") return;
      Model.deleteOnWeek(sem, dialog.courseId, shownWeek(sem));
      closeDialog();
      commit();
    }

    function pickSemester(id) {
      const d = data();
      if (!d.semesters.some(function (s) { return s.id === id; })) return;
      d.activeSemesterId = id;
      const sem = semester();
      const today = Ics.weekContaining(sem, new Date());
      const total = Model.weekCount(sem);
      if (d.week > total) d.week = total;
      if (d.week < 1) d.week = 1;
      if (!d.week) d.week = Math.min(today, total);
      closeDialog();
      commit();
    }

    function applySemesterIndex() {
      const sem = semester();
      const input = overlay.querySelector('[name="index"]');
      if (!sem || !input) return;
      let n = Math.round(+input.value);
      if (!n || n < 1) n = 1;
      if (n > 20) n = 20;
      sem.index = n;
      closeDialog();
      commit();
    }

    function deleteSemester() {
      const d = data();
      if (d.semesters.length < 2) return;
      d.semesters = d.semesters.filter(function (s) {
        return s.id !== d.activeSemesterId;
      });
      d.activeSemesterId = d.semesters[0].id;
      d.week = Math.min(d.week, Model.weekCount(d.semesters[0]));
      closeDialog();
      commit();
    }

    function pickWeek(week) {
      const sem = semester();
      if (!sem) return;
      const total = Model.weekCount(sem);
      data().week = Math.min(total, Math.max(1, week));
      closeDialog();
      commit();
    }

    function addPeriod() {
      const sem = semester();
      if (!sem) return;
      const last = sem.periods[sem.periods.length - 1];
      const n = last ? last.n + 1 : 1;
      const startMin = last ? toMin(last.end) + 10 : 8 * 60;
      const endMin = startMin + 40;
      sem.periods.push({ n: n, start: fromMin(startMin), end: fromMin(endMin) });
      ctx.setData(data());
      renderBoard();
      paintDialog();
    }

    function removePeriod(n) {
      const sem = semester();
      if (!sem) return;
      if (sem.periods.length <= 1) {
        toast("至少保留一节");
        return;
      }
      const used = sem.courses.some(function (c) {
        return c.startPeriod === n || c.endPeriod === n || (c.startPeriod < n && c.endPeriod > n);
      });
      if (used) {
        toast("还有课程占用第" + n + "节");
        return;
      }
      sem.periods = sem.periods.filter(function (p) {
        return p.n !== n;
      });
      ctx.setData(data());
      renderBoard();
      paintDialog();
    }

    function resetPeriods() {
      const sem = semester();
      if (!sem) return;
      sem.periods = Ics.defaultPeriods();
      ctx.setData(data());
      renderBoard();
      paintDialog();
    }

    function toMin(hhmm) {
      const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || "");
      if (!m) return 8 * 60;
      return +m[1] * 60 + +m[2];
    }

    function fromMin(mins) {
      const wrapped = ((mins % (24 * 60)) + 24 * 60) % (24 * 60);
      const h = Math.floor(wrapped / 60);
      const m = wrapped % 60;
      return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
    }

    async function startImport() {
      let text = "";
      try {
        text = await ctx.pickTextFile();
      } catch (err) {
        toast("没有打开文件");
        return;
      }
      if (!text) return;
      const parsed = Ics.parseIcs(text);
      if (!parsed || !parsed.courses.length) {
        toast("这个文件里没有认出课程");
        return;
      }
      pendingIcs = text;
      if (!semester()) {
        applyImport(true);
        return;
      }
      openDialog({ type: "import" });
    }

    function applyImport(replace) {
      const parsed = Ics.parseIcs(pendingIcs);
      pendingIcs = "";
      if (!parsed) {
        toast("没有认出课程");
        return;
      }
      const d = data();
      if (replace && semester()) {
        const current = semester();
        parsed.id = current.id;
        parsed.index = current.index;
        parsed.periods = current.periods;
        d.semesters = d.semesters.map(function (s) {
          return s.id === current.id ? parsed : s;
        });
      } else {
        const maxIndex = d.semesters.reduce(function (m, s) {
          return Math.max(m, s.index || 0);
        }, 0);
        if (d.semesters.length) parsed.index = maxIndex + 1;
        d.semesters.push(parsed);
        d.activeSemesterId = parsed.id;
      }
      d.week = Math.min(Model.weekCount(parsed), Math.max(1, Ics.weekContaining(parsed, new Date())));
      closeDialog();
      commit();
      toast("已导入 " + parsed.courses.length + " 组课程");
    }

    function armTick() {
      clearTimeout(tickTimer);
      const sem = semester();
      if (!sem) return;
      const week = shownWeek(sem);
      const delay = Model.nextBoundary(
        Model.coursesFor(sem, week),
        Model.mondayOfWeek(sem, week),
        sem.periods,
        new Date()
      );
      tickTimer = setTimeout(function () {
        renderBoard();
        armTick();
      }, delay);
    }

    syncChrome();
    renderBoard();
    renderFooter();
    armTick();
    window.addEventListener("resize", renderBoard);

    return {
      destroy: function () {
        clearTimeout(tickTimer);
        clearTimeout(toastTimer);
        scheduleListeners.length = 0;
        window.removeEventListener("resize", renderBoard);
      },
    };
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
