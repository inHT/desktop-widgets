/* 解析 WakeUp / 通用 ICS 课表。浏览器与 Node 都能加载。 */
(function (root) {
  function uid(prefix) {
    return (
      prefix +
      "-" +
      Math.random().toString(36).slice(2, 8) +
      Date.now().toString(36).slice(-4)
    );
  }

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  function dateKey(d) {
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  function parseISODate(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return new Date();
    return new Date(+m[1], +m[2] - 1, +m[3]);
  }

  function mondayOf(date) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const day = d.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    d.setDate(d.getDate() + diff);
    return d;
  }

  function daysBetween(startMonday, date) {
    const a = typeof startMonday === "string" ? parseISODate(startMonday) : startMonday;
    const b = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    return Math.round((b.getTime() - a.getTime()) / 86400000);
  }

  function defaultPeriods() {
    const rows = [
      ["08:00", "08:40"],
      ["08:50", "09:30"],
      ["09:40", "10:20"],
      ["10:30", "11:10"],
      ["11:20", "12:00"],
      ["15:00", "15:40"],
      ["15:50", "16:30"],
      ["16:40", "17:20"],
      ["18:30", "19:10"],
      ["19:20", "20:00"],
      ["20:10", "20:50"],
      ["21:00", "21:40"],
      ["21:50", "22:30"],
      ["22:40", "23:20"],
      ["23:30", "23:59"],
    ];
    return rows.map(function (pair, i) {
      return { n: i + 1, start: pair[0], end: pair[1] };
    });
  }

  function unescapeText(s) {
    return String(s || "")
      .replace(/\\n/gi, "\n")
      .replace(/\\N/g, "\n")
      .replace(/\\,/g, ",")
      .replace(/\\;/g, ";")
      .replace(/\\\\/g, "\\");
  }

  function unfold(text) {
    return String(text || "")
      .replace(/^\uFEFF/, "")
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n")
      .replace(/\n[ \t]/g, "");
  }

  function parseStamp(value, utc) {
    const m = /(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/.exec(value || "");
    if (!m) return null;
    if (utc || /Z$/.test(value)) {
      return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
    }
    return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  }

  function parseRrule(s) {
    const out = {};
    String(s || "")
      .split(";")
      .forEach(function (part) {
        const i = part.indexOf("=");
        if (i > 0) out[part.slice(0, i).toUpperCase()] = part.slice(i + 1);
      });
    return out;
  }

  function toMinutes(hhmm) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || "");
    if (!m) return 0;
    return +m[1] * 60 + +m[2];
  }

  function inferPeriods(start, end, periods) {
    const sm = start.getHours() * 60 + start.getMinutes();
    let em = end.getHours() * 60 + end.getMinutes();
    if (em <= sm) em += 24 * 60;
    let startP = null;
    let endP = null;
    let bestS = 1e9;
    let bestE = 1e9;
    periods.forEach(function (p) {
      const ps = toMinutes(p.start);
      let pe = toMinutes(p.end);
      if (pe <= ps) pe += 24 * 60;
      const ds = Math.abs(ps - sm);
      const de = Math.abs(pe - em);
      if (ds < bestS) {
        bestS = ds;
        startP = p.n;
      }
      if (de < bestE) {
        bestE = de;
        endP = p.n;
      }
    });
    if (startP == null || endP == null || endP < startP) return null;
    if (bestS > 40 || bestE > 50) return null;
    return [startP, endP];
  }

  function extractEvents(text) {
    const src = unfold(text);
    const chunks = src.split("BEGIN:VEVENT").slice(1);
    const events = [];
    chunks.forEach(function (chunk) {
      const body = chunk.split("END:VEVENT")[0];
      const fields = {};
      const extra = {};
      body.split("\n").forEach(function (line) {
        if (!line || line.indexOf("BEGIN:") === 0 || line.indexOf("END:") === 0) return;
        const idx = line.indexOf(":");
        if (idx < 1) return;
        const left = line.slice(0, idx);
        const value = line.slice(idx + 1);
        const name = left.split(";")[0].toUpperCase();
        if (fields[name] == null) fields[name] = { raw: left, value: value };
        else {
          extra[name] = extra[name] || [];
          extra[name].push(value);
        }
      });
      if (!fields.DTSTART || !fields.SUMMARY) return;
      const start = parseStamp(fields.DTSTART.value, /TZID=UTC/i.test(fields.DTSTART.raw));
      const end = fields.DTEND
        ? parseStamp(fields.DTEND.value, /TZID=UTC/i.test(fields.DTEND.raw))
        : null;
      if (!start) return;
      const desc = unescapeText(fields.DESCRIPTION ? fields.DESCRIPTION.value : "");
      const summary = unescapeText(fields.SUMMARY.value).trim();
      const periodMatch = /第\s*(\d+)\s*[-–~到至]+\s*(\d+)\s*节/.exec(desc);
      let startPeriod = null;
      let endPeriod = null;
      if (periodMatch) {
        startPeriod = +periodMatch[1];
        endPeriod = +periodMatch[2];
      } else if (end) {
        const guessed = inferPeriods(start, end, defaultPeriods());
        if (guessed) {
          startPeriod = guessed[0];
          endPeriod = guessed[1];
        }
      }
      if (!startPeriod || !endPeriod) return;
      if (endPeriod < startPeriod) {
        const swap = startPeriod;
        startPeriod = endPeriod;
        endPeriod = swap;
      }
      const parts = desc.split("\n");
      const location = (parts[1] || "").trim();
      const teacher = (parts[2] || "").trim();
      const exdates = [];
      if (fields.EXDATE) exdates.push(fields.EXDATE.value);
      (extra.EXDATE || []).forEach(function (v) {
        exdates.push(v);
      });
      const skip = {};
      exdates.join(",").split(",").forEach(function (token) {
        const d = parseStamp(token.trim(), /Z$/.test(token.trim()));
        if (d) skip[dateKey(d)] = true;
      });
      events.push({
        name: summary,
        start: start,
        end: end,
        rrule: fields.RRULE ? fields.RRULE.value : "",
        startPeriod: startPeriod,
        endPeriod: endPeriod,
        location: location,
        teacher: teacher,
        skip: skip,
      });
    });
    return events;
  }

  function expandDates(ev) {
    const rule = parseRrule(ev.rrule);
    const freq = (rule.FREQ || "").toUpperCase();
    const interval = Math.max(1, parseInt(rule.INTERVAL || "1", 10) || 1);
    let until = null;
    if (rule.UNTIL) until = parseStamp(rule.UNTIL, /Z$/.test(rule.UNTIL));
    const dates = [];
    const cur = new Date(ev.start.getTime());
    let guard = 0;
    while (guard++ < 60) {
      if (until && cur.getTime() > until.getTime()) break;
      if (!ev.skip[dateKey(cur)]) dates.push(new Date(cur.getTime()));
      if (freq !== "WEEKLY") break;
      cur.setDate(cur.getDate() + 7 * interval);
    }
    return dates;
  }

  function semesterIndexFor(monday) {
    const month = monday.getMonth() + 1;
    return month >= 2 && month <= 7 ? 2 : 1;
  }

  function parseIcs(text) {
    const events = extractEvents(text);
    const points = [];
    events.forEach(function (ev) {
      expandDates(ev).forEach(function (date) {
        points.push({ ev: ev, date: date });
      });
    });
    if (!points.length) return null;
    let earliest = points[0].date;
    points.forEach(function (p) {
      if (p.date < earliest) earliest = p.date;
    });
    const start = mondayOf(earliest);
    const startMonday = dateKey(start);
    const grouped = new Map();
    points.forEach(function (p) {
      const week = Math.floor(daysBetween(startMonday, p.date) / 7) + 1;
      if (week < 1) return;
      const jsDay = p.date.getDay();
      const day = jsDay === 0 ? 7 : jsDay;
      const ev = p.ev;
      const key = [ev.name, day, ev.startPeriod, ev.endPeriod, ev.location, ev.teacher].join("\u0001");
      let item = grouped.get(key);
      if (!item) {
        item = {
          id: uid("c"),
          name: ev.name,
          day: day,
          startPeriod: ev.startPeriod,
          endPeriod: ev.endPeriod,
          location: ev.location,
          teacher: ev.teacher,
          weeks: [],
        };
        grouped.set(key, item);
      }
      if (item.weeks.indexOf(week) < 0) item.weeks.push(week);
    });
    const courses = [];
    grouped.forEach(function (item) {
      item.weeks.sort(function (a, b) {
        return a - b;
      });
      courses.push(item);
    });
    return {
      id: uid("sem"),
      index: semesterIndexFor(start),
      startMonday: startMonday,
      periods: defaultPeriods(),
      courses: courses,
    };
  }

  function weekContaining(semester, date) {
    if (!semester) return 1;
    const diff = daysBetween(semester.startMonday, date);
    const week = Math.floor(diff / 7) + 1;
    return week < 1 ? 1 : week;
  }

  root.DeskIcs = {
    parseIcs: parseIcs,
    defaultPeriods: defaultPeriods,
    weekContaining: weekContaining,
    parseISODate: parseISODate,
    dateKey: dateKey,
    daysBetween: daysBetween,
    mondayOf: mondayOf,
    uid: uid,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
