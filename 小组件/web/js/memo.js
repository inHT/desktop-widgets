/* 备忘录。课表在非编辑状态下点一门课，会把「这门课下一次」的作业交到这里。 */
(function (root) {
  const Ics = root.DeskIcs;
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

  function sessionLabel(item) {
    if (!item || !item.date) return "";
    const parts = String(item.date).split("-");
    if (parts.length < 3) return "";
    const dow = DOW[(item.day || 1) - 1] || "";
    const start = item.startPeriod || item.endPeriod || "";
    const end = item.endPeriod || item.startPeriod || "";
    const span = start && end && start !== end ? start + "-" + end : String(start || end);
    return +parts[1] + "月" + +parts[2] + "日 周" + dow + " · 第" + span + "节";
  }

  function courseOrder(item) {
    const start = String(item.startPeriod || 0).padStart(2, "0");
    const end = String(item.endPeriod || 0).padStart(2, "0");
    return (item.date || "") + "|" + start + "|" + end;
  }

  root.DeskWidgets.register({
    id: "memo",
    title: "备忘录",
    description: "记录作业和待办，并标出今天和明天",
    defaultPlacement: { x: 960, y: 24, width: 300 },
    preferredSize: function (vp) {
      return {
        width: 300,
        height: Math.round(Math.max(280, Math.min(460, vp.height - 36))),
      };
    },
    initialData: function () {
      return { items: [] };
    },
    mount: function (body, actions, ctx) {
      return mountMemo(body, actions, ctx);
    },
  });

  function mountMemo(body, actions, ctx) {
    let showDone = false;
    let dialog = null;
    let toastTimer = 0;
    let tickTimer = 0;
    let listSig = "";

    body.classList.add("memo-body");
    actions.innerHTML =
      '<button type="button" class="head-btn" data-act="add"><span class="btn-label">添加</span></button>' +
      '<button type="button" class="head-btn" data-act="done"><span class="btn-label">已完成</span></button>';
    body.innerHTML =
      '<div class="memo-scroll"></div>' +
      '<div class="overlay" hidden></div>' +
      '<div class="toast" role="status"></div>';

    const scroll = body.querySelector(".memo-scroll");
    const overlay = body.querySelector(".overlay");
    const toastEl = body.querySelector(".toast");
    const doneBtn = actions.querySelector('[data-act="done"]');

    function dataItems() {
      const data = ctx.getData();
      if (!Array.isArray(data.items)) data.items = [];
      return data.items;
    }

    function persistItems() {
      ctx.setData({ items: dataItems() });
    }

    function toast(msg) {
      toastEl.textContent = msg;
      toastEl.classList.add("show");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () {
        toastEl.classList.remove("show");
      }, 2200);
    }

    function syncChrome() {
      doneBtn.classList.toggle("on", showDone);
      doneBtn.setAttribute("aria-pressed", showDone ? "true" : "false");
      doneBtn.title = showDone ? "返回未完成" : "查看已完成";
    }

    function nearDays(now) {
      const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      return { today: Ics.dateKey(now), tomorrow: Ics.dateKey(tomorrow) };
    }

    function nearKind(item, near) {
      if (!item || !item.date) return "";
      if (item.date === near.today) return "today";
      if (item.date === near.tomorrow) return "tomorrow";
      return "";
    }

    function compareItems(a, b, near) {
      function rank(item) {
        const kind = nearKind(item, near);
        if (kind === "today") return 0;
        if (kind === "tomorrow") return 1;
        if (item.sessionKey) return 2;
        return 3;
      }
      const ar = rank(a);
      const br = rank(b);
      if (ar !== br) return ar - br;
      if (ar < 3) {
        const ao = courseOrder(a);
        const bo = courseOrder(b);
        if (ao < bo) return -1;
        if (ao > bo) return 1;
        return (a.createdAt || 0) - (b.createdAt || 0);
      }
      return (b.createdAt || 0) - (a.createdAt || 0);
    }

    function checkHtml(done) {
      const mark = done
        ? '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M5 12.5 L10 17.5 L19 7" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
        : "";
      return (
        '<button type="button" class="memo-check' +
        (done ? " on" : "") +
        '" data-act="toggle" aria-pressed="' +
        (done ? "true" : "false") +
        '" aria-label="' +
        (done ? "标为未完成" : "标为已完成") +
        '">' +
        mark +
        "</button>"
      );
    }

    function metaHtml(item, kind) {
      const bits = [];
      if (kind === "today") bits.push('<span class="memo-flag">今天</span>');
      else if (kind === "tomorrow") bits.push('<span class="memo-flag">明天</span>');
      if (item.courseName) {
        bits.push(
          '<span class="memo-tag"><i style="background:' +
            colorFor(item.courseName) +
            '"></i>' +
            esc(item.courseName) +
            "</span>"
        );
      }
      const when = sessionLabel(item);
      if (when) bits.push("<span>" + esc(when) + "</span>");
      if (!bits.length) return "";
      return '<span class="memo-meta">' + bits.join("") + "</span>";
    }

    function noteHtml(archived, near) {
      if (showDone || !archived.length) return "";
      let todayCount = 0;
      let tomorrowCount = 0;
      archived.forEach(function (item) {
        if (nearKind(item, near) === "tomorrow") tomorrowCount += 1;
        else todayCount += 1;
      });
      let text;
      if (archived.length === 1) {
        const item = archived[0];
        const when = nearKind(item, near) === "tomorrow" ? "明天" : "今天";
        text = when + "「" + (item.courseName || "作业") + "」的作业已完成";
      } else if (todayCount && tomorrowCount) {
        text = "今天和明天有已完成的作业";
      } else if (tomorrowCount) {
        text = "明天有已完成的作业";
      } else {
        text = "今天有已完成的作业";
      }
      return (
        '<button type="button" class="memo-note" data-act="show-done"><span class="btn-label">' +
        esc(text) +
        "</span></button>"
      );
    }

    function renderList() {
      const now = new Date();
      const near = nearDays(now);
      const all = dataItems().filter(function (item) {
        return item && String(item.text || "").trim();
      });
      const archived = all.filter(function (item) {
        return item.done && nearKind(item, near);
      });
      const shown = all
        .filter(function (item) {
          return showDone ? item.done : !item.done;
        })
        .sort(function (a, b) {
          return compareItems(a, b, near);
        });
      const sig = [
        showDone ? "done" : "open",
        near.today,
        archived
          .map(function (item) {
            return item.id + ":" + nearKind(item, near);
          })
          .join(","),
        shown
          .map(function (item) {
            return [
              item.id,
              item.text,
              item.done ? 1 : 0,
              nearKind(item, near),
              item.courseName || "",
              item.date || "",
              item.startPeriod || 0,
              item.endPeriod || 0,
            ].join("\t");
          })
          .join("\n"),
      ].join("\n");
      if (sig === listSig && scroll.childElementCount) return;
      listSig = sig;
      const keepTop = scroll.scrollTop;
      let html = noteHtml(archived, near);
      if (!shown.length) {
        if (showDone || !archived.length) {
          html +=
            '<div class="empty"><p>' +
            (showDone ? "还没有已完成的事项" : "还没有待办") +
            "</p>" +
            (showDone ? "" : '<p class="hint">点课表上的课程记作业，或点右上角「添加」。</p>') +
            "</div>";
        }
      } else {
        html += '<div class="memo-list">';
        shown.forEach(function (item) {
          const kind = nearKind(item, near);
          html +=
            '<div class="memo-item' +
            (kind ? " emphasis" : "") +
            (item.done ? " done" : "") +
            '" data-id="' +
            esc(item.id) +
            '">' +
            checkHtml(!!item.done) +
            '<button type="button" class="memo-copy" data-act="edit"><span class="memo-text">' +
            esc(item.text) +
            "</span>" +
            metaHtml(item, kind) +
            "</button></div>";
        });
        html += "</div>";
      }
      scroll.innerHTML = html;
      scroll.scrollTop = keepTop;
    }

    function closeDialog() {
      dialog = null;
      overlay.hidden = true;
      overlay.innerHTML = "";
    }

    function sheet(title, inner) {
      return '<div class="sheet" role="dialog"><h3>' + title + "</h3>" + inner + "</div>";
    }

    function actionRow() {
      return (
        '<div class="sheet-actions"><button type="button" data-act="cancel">取消</button>' +
        '<button type="button" class="head-btn on" data-act="save">保存</button></div>'
      );
    }

    function paintDialog() {
      if (!dialog) {
        overlay.hidden = true;
        overlay.innerHTML = "";
        return;
      }
      overlay.hidden = false;
      if (dialog.type === "course") {
        const when = sessionLabel(dialog.session);
        const hint = dialog.id
          ? "留空再保存，会把这节课的作业清掉。"
          : "保存后出现在备忘录里，并标上课程名。";
        overlay.innerHTML = sheet(
          "下节课作业",
          '<p class="memo-course">' +
            esc(dialog.session.name || "") +
            "</p>" +
            (when ? '<p class="hint">' + esc(when) + "</p>" : "") +
            '<label>作业<textarea name="text" rows="4">' +
            esc(dialog.text || "") +
            "</textarea></label>" +
            '<p class="hint">' +
            hint +
            "</p>" +
            actionRow()
        );
      } else {
        overlay.innerHTML = sheet(
          dialog.id ? "编辑事项" : "新的事项",
          '<label>内容<textarea name="text" rows="4">' +
            esc(dialog.text || "") +
            "</textarea></label>" +
            actionRow()
        );
      }
      const field = overlay.querySelector("textarea");
      if (field) {
        field.focus();
        if (dialog.text) field.select();
      }
    }

    function raiseCard() {
      const art = body.closest(".widget");
      if (art && art.parentElement) art.parentElement.appendChild(art);
      if (ctx.reveal) ctx.reveal();
    }

    function sessionFromItem(item) {
      return {
        key: item.sessionKey,
        name: item.courseName,
        date: item.date,
        day: item.day,
        startPeriod: item.startPeriod,
        endPeriod: item.endPeriod,
        startMs: item.startAt,
        endMs: item.endAt,
      };
    }

    function applySession(item, session) {
      item.courseName = session.name || "";
      item.sessionKey = session.key;
      item.date = session.date || "";
      item.day = session.day || 0;
      item.startPeriod = session.startPeriod || 0;
      item.endPeriod = session.endPeriod || 0;
      item.startAt = session.startMs || 0;
      item.endAt = session.endMs || 0;
    }

    function newCourseItem(session, text) {
      const item = {
        id: Ics.uid("m"),
        text: text,
        done: false,
        createdAt: Date.now(),
      };
      applySession(item, session);
      return item;
    }

    function finishSave(done) {
      persistItems();
      showDone = !!done;
      syncChrome();
      closeDialog();
      listSig = "";
      renderList();
      toast("已保存");
    }

    function saveCourse(text) {
      const session = dialog.session;
      const list = dataItems();
      const idx = list.findIndex(function (item) {
        return dialog.id ? item.id === dialog.id : item.sessionKey === session.key;
      });
      if (!text) {
        if (idx >= 0) {
          list.splice(idx, 1);
          persistItems();
          closeDialog();
          listSig = "";
          renderList();
          toast("已清除这节课的作业");
        } else {
          toast("先写上作业内容");
        }
        return;
      }
      if (idx >= 0) {
        const item = list[idx];
        if (item.text !== text) item.done = false;
        item.text = text;
        applySession(item, session);
        finishSave(item.done);
        return;
      }
      list.push(newCourseItem(session, text));
      finishSave(false);
    }

    function saveManual(text) {
      if (!text) {
        toast("先写上内容");
        return;
      }
      const list = dataItems();
      if (dialog.id) {
        const item = list.find(function (row) {
          return row.id === dialog.id;
        });
        if (!item) {
          closeDialog();
          return;
        }
        if (item.text !== text) item.done = false;
        item.text = text;
        finishSave(item.done);
        return;
      }
      list.push({
        id: Ics.uid("m"),
        text: text,
        courseName: "",
        sessionKey: "",
        date: "",
        day: 0,
        startPeriod: 0,
        endPeriod: 0,
        startAt: 0,
        endAt: 0,
        done: false,
        createdAt: Date.now(),
      });
      finishSave(false);
    }

    function promptCourseTask(session) {
      if (!session || !session.key) return;
      raiseCard();
      const existing = dataItems().find(function (item) {
        return item.sessionKey === session.key;
      });
      dialog = {
        type: "course",
        id: existing ? existing.id : "",
        text: existing ? existing.text : "",
        session: session,
      };
      paintDialog();
    }

    function openManual() {
      dialog = { type: "manual", id: "", text: "" };
      paintDialog();
    }

    function openEdit(item) {
      if (item.sessionKey) {
        dialog = {
          type: "course",
          id: item.id,
          text: item.text,
          session: sessionFromItem(item),
        };
      } else {
        dialog = { type: "manual", id: item.id, text: item.text };
      }
      paintDialog();
    }

    function findItem(id) {
      return dataItems().find(function (item) {
        return item.id === id;
      });
    }

    actions.addEventListener("click", function (e) {
      const btn = e.target.closest("[data-act]");
      if (!btn) return;
      if (btn.dataset.act === "add") openManual();
      else if (btn.dataset.act === "done") {
        showDone = !showDone;
        syncChrome();
        listSig = "";
        renderList();
      }
    });

    scroll.addEventListener("click", function (e) {
      if (e.target.closest('[data-act="show-done"]')) {
        showDone = true;
        syncChrome();
        listSig = "";
        renderList();
        return;
      }
      const btn = e.target.closest("[data-act]");
      const row = e.target.closest(".memo-item");
      if (!btn || !row) return;
      const item = findItem(row.dataset.id);
      if (!item) return;
      if (btn.dataset.act === "toggle") {
        item.done = !item.done;
        persistItems();
        listSig = "";
        renderList();
        toast(item.done ? "已归档" : "已改回未完成");
        return;
      }
      if (btn.dataset.act === "edit") openEdit(item);
    });

    overlay.addEventListener("click", function (e) {
      if (e.target === overlay) {
        closeDialog();
        return;
      }
      const btn = e.target.closest("[data-act]");
      if (!btn || !dialog) return;
      if (btn.dataset.act === "cancel") closeDialog();
      else if (btn.dataset.act === "save") {
        const text = (overlay.querySelector("textarea").value || "").trim();
        if (dialog.type === "course") saveCourse(text);
        else saveManual(text);
      }
    });

    function onKey(e) {
      if (e.key === "Escape" && dialog) closeDialog();
    }
    document.addEventListener("keydown", onKey);

    function arm() {
      clearTimeout(tickTimer);
      renderList();
      const now = new Date();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
      let delay = midnight - now.getTime();
      if (delay < 1000) delay = 1000;
      if (delay > 30000) delay = 30000;
      tickTimer = setTimeout(arm, delay);
    }

    root.DeskMemo = { promptCourseTask: promptCourseTask };
    syncChrome();
    arm();
    ctx.relayout();

    return {
      destroy: function () {
        clearTimeout(tickTimer);
        clearTimeout(toastTimer);
        document.removeEventListener("keydown", onKey);
        if (root.DeskMemo && root.DeskMemo.promptCourseTask === promptCourseTask) root.DeskMemo = null;
      },
    };
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
