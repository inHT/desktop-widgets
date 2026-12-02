/* 课表数据的纯函数：周次、节次时间、编辑、进行中状态。不碰 DOM。 */
(function (root) {
  const Ics = root.DeskIcs;

  function clonePeriods(list) {
    return (list || Ics.defaultPeriods()).map(function (p) {
      return { n: p.n, start: p.start, end: p.end };
    });
  }

  function mondayOfWeek(semester, week) {
    const start = Ics.parseISODate(semester.startMonday);
    start.setDate(start.getDate() + (week - 1) * 7);
    return start;
  }

  function dateOfDay(weekMonday, day) {
    const d = new Date(weekMonday.getFullYear(), weekMonday.getMonth(), weekMonday.getDate());
    d.setDate(d.getDate() + day - 1);
    return d;
  }

  function weekCount(semester) {
    let maxWeek = 1;
    (semester.courses || []).forEach(function (c) {
      (c.weeks || []).forEach(function (w) {
        if (w > maxWeek) maxWeek = w;
      });
    });
    const todayWeek = Ics.weekContaining(semester, new Date());
    return Math.max(20, maxWeek, todayWeek);
  }

  function coursesFor(semester, week) {
    return (semester.courses || []).filter(function (c) {
      return c.weeks && c.weeks.indexOf(week) >= 0;
    });
  }

  function toMinutes(hhmm) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || "");
    if (!m) return null;
    return +m[1] * 60 + +m[2];
  }

  function combine(day, hhmm) {
    const mins = toMinutes(hhmm);
    if (mins == null) return null;
    return new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(mins / 60), mins % 60, 0, 0);
  }

  function periodByNumber(periods, n) {
    for (let i = 0; i < periods.length; i++) {
      if (periods[i].n === n) return periods[i];
    }
    return null;
  }

  function courseBounds(course, weekMonday, periods) {
    const ps = periodByNumber(periods, course.startPeriod);
    const pe = periodByNumber(periods, course.endPeriod);
    if (!ps || !pe) return null;
    const day = dateOfDay(weekMonday, course.day);
    const start = combine(day, ps.start);
    let end = combine(day, pe.end);
    if (!start || !end) return null;
    if (end.getTime() <= start.getTime()) end.setDate(end.getDate() + 1);
    return { start: start, end: end };
  }

  function statuses(courses, weekMonday, periods, now) {
    const map = new Map();
    const items = [];
    courses.forEach(function (c) {
      const b = courseBounds(c, weekMonday, periods);
      if (!b) {
        map.set(c.id, "future");
        return;
      }
      items.push({ c: c, start: b.start, end: b.end });
    });
    const current = items.filter(function (i) {
      return now >= i.start && now < i.end;
    });
    if (current.length) {
      const ids = {};
      current.forEach(function (i) {
        ids[i.c.id] = true;
      });
      items.forEach(function (i) {
        if (ids[i.c.id]) map.set(i.c.id, "current");
        else map.set(i.c.id, i.end <= now ? "past" : "future");
      });
      return map;
    }
    const upcoming = items
      .filter(function (i) {
        return i.start > now;
      })
      .sort(function (a, b) {
        return a.start - b.start;
      });
    const nextStart = upcoming.length ? upcoming[0].start.getTime() : null;
    items.forEach(function (i) {
      if (nextStart != null && i.start.getTime() === nextStart) map.set(i.c.id, "next");
      else map.set(i.c.id, i.end <= now ? "past" : "future");
    });
    return map;
  }

  function nextBoundary(courses, weekMonday, periods, now) {
    let next = now.getTime() + 60000;
    courses.forEach(function (c) {
      const b = courseBounds(c, weekMonday, periods);
      if (!b) return;
      [b.start.getTime(), b.end.getTime()].forEach(function (t) {
        if (t > now.getTime() && t < next) next = t;
      });
    });
    const delay = next - now.getTime();
    if (delay < 1000) return 1000;
    if (delay > 30000) return 30000;
    return delay;
  }

  function editCourse(semester, courseId, week, fields) {
    const course = semester.courses.find(function (c) {
      return c.id === courseId;
    });
    if (!course) return null;
    const onlyThis = course.weeks.length === 1 && course.weeks[0] === week;
    if (onlyThis) {
      course.name = fields.name;
      course.startPeriod = fields.startPeriod;
      course.endPeriod = fields.endPeriod;
      return course;
    }
    course.weeks = course.weeks.filter(function (w) {
      return w !== week;
    });
    const created = {
      id: Ics.uid("c"),
      name: fields.name,
      day: course.day,
      startPeriod: fields.startPeriod,
      endPeriod: fields.endPeriod,
      location: course.location,
      teacher: course.teacher,
      weeks: [week],
    };
    semester.courses.push(created);
    if (!course.weeks.length) {
      const idx = semester.courses.indexOf(course);
      if (idx >= 0) semester.courses.splice(idx, 1);
    }
    return created;
  }

  function deleteOnWeek(semester, courseId, week) {
    const course = semester.courses.find(function (c) {
      return c.id === courseId;
    });
    if (!course) return;
    course.weeks = course.weeks.filter(function (w) {
      return w !== week;
    });
    if (!course.weeks.length) {
      semester.courses = semester.courses.filter(function (c) {
        return c.id !== course.id;
      });
    }
  }

  function addCourse(semester, fields) {
    const created = {
      id: Ics.uid("c"),
      name: fields.name,
      day: fields.day,
      startPeriod: fields.startPeriod,
      endPeriod: fields.endPeriod,
      location: "",
      teacher: "",
      weeks: [fields.week],
    };
    semester.courses.push(created);
    return created;
  }

  function assignColumns(courses) {
    const byDay = {};
    courses.forEach(function (c) {
      (byDay[c.day] = byDay[c.day] || []).push(c);
    });
    Object.keys(byDay).forEach(function (day) {
      const list = byDay[day].slice().sort(function (a, b) {
        return a.startPeriod - b.startPeriod || a.endPeriod - b.endPeriod;
      });
      const columns = [];
      list.forEach(function (c) {
        let placed = -1;
        for (let i = 0; i < columns.length; i++) {
          const ok = columns[i].every(function (other) {
            return other.endPeriod < c.startPeriod || other.startPeriod > c.endPeriod;
          });
          if (ok) {
            columns[i].push(c);
            placed = i;
            break;
          }
        }
        if (placed < 0) {
          placed = columns.length;
          columns.push([c]);
        }
        c._col = placed;
      });
      const count = Math.max(1, columns.length);
      list.forEach(function (c) {
        c._cols = count;
      });
    });
  }

  function sessionKey(date, name, startPeriod, endPeriod) {
    return date + "|" + startPeriod + "|" + endPeriod + "|" + name;
  }

  // 把学期里每一次上课摊平。用来找「这门课的下一次」。
  function listSessions(semester) {
    const out = [];
    if (!semester || !semester.startMonday) return out;
    const periods = semester.periods || [];
    const total = weekCount(semester);
    for (let week = 1; week <= total; week++) {
      const monday = mondayOfWeek(semester, week);
      coursesFor(semester, week).forEach(function (course) {
        const bounds = courseBounds(course, monday, periods);
        if (!bounds) return;
        const date = Ics.dateKey(dateOfDay(monday, course.day));
        out.push({
          key: sessionKey(date, course.name, course.startPeriod, course.endPeriod),
          name: course.name,
          day: course.day,
          week: week,
          startPeriod: course.startPeriod,
          endPeriod: course.endPeriod,
          date: date,
          startMs: bounds.start.getTime(),
          endMs: bounds.end.getTime(),
        });
      });
    }
    return out;
  }

  // 这门课下一次还没开始的课。正在上的不算。
  function nextMeeting(semester, courseName, now) {
    const name = String(courseName || "").trim();
    if (!name) return null;
    const nowMs = now.getTime();
    let best = null;
    listSessions(semester).forEach(function (session) {
      if (String(session.name || "").trim() !== name) return;
      if (session.startMs <= nowMs) return;
      if (!best || session.startMs < best.startMs) best = session;
    });
    return best;
  }

  function breaksAfter(periods) {
    const gaps = {};
    for (let i = 1; i < periods.length; i++) {
      const prev = toMinutes(periods[i - 1].end);
      const cur = toMinutes(periods[i].start);
      if (prev == null || cur == null) continue;
      let diff = cur - prev;
      if (diff < 0) diff += 24 * 60;
      if (diff >= 40) gaps[periods[i].n] = true;
    }
    return gaps;
  }

  root.DeskModel = {
    clonePeriods: clonePeriods,
    mondayOfWeek: mondayOfWeek,
    dateOfDay: dateOfDay,
    weekCount: weekCount,
    coursesFor: coursesFor,
    statuses: statuses,
    nextBoundary: nextBoundary,
    editCourse: editCourse,
    deleteOnWeek: deleteOnWeek,
    addCourse: addCourse,
    assignColumns: assignColumns,
    breaksAfter: breaksAfter,
    periodByNumber: periodByNumber,
    nextMeeting: nextMeeting,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
