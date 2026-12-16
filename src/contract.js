(function () {
  'use strict';
  const MIN = 60000;
  const DAY = 1440 * MIN;
  const DEFAULT_HABITS = { sleep: '23:00', wake: '07:30', meals: ['08:00', '12:30', '18:30'] };
  const formatters = new Map();
  function localValue(timestamp, zone) {
    if (!formatters.has(zone)) formatters.set(zone, new Intl.DateTimeFormat('sv-SE', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }));
    return formatters.get(zone).format(timestamp).replace(' ', 'T');
  }
  function wallTime(value, zone) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return NaN;
    const raw = Date.parse(value + 'Z');
    if (!Number.isFinite(raw) || new Date(raw).toISOString().slice(0, 16) !== value) return NaN;
    const matches = [-DAY, 0, DAY].map((delta) => {
      const probe = raw + delta;
      return raw - (Date.parse(localValue(probe, zone) + 'Z') - probe);
    }).filter((ts) => localValue(ts, zone) === value);
    return matches.length ? Math.min(...matches) : NaN;
  }
  function deadlineOf(contract) { return contract.start + DAY; }
  const shiftDay = (day, shift) => new Date(Date.parse(day) + shift * DAY).toISOString().slice(0, 10);
  function habitTime(day, clock, zone) {
    const raw = Date.parse(day + 'T' + clock + 'Z');
    for (let i = 0; i <= 180; i++) {
      const stamp = wallTime(new Date(raw + i * MIN).toISOString().slice(0, 16), zone);
      if (Number.isFinite(stamp)) return stamp;
    }
    throw new Error('该时区无法安排此作息，请换一个钟点。');
  }
  function protectTime(contract) {
    const { start, zone, habits, busy } = contract;
    const deadline = deadlineOf(contract);
    const toMinutes = (time) => {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('请填写完整的睡眠和用餐时间。');
      const [hours, minutes] = time.split(':').map(Number);
      return hours * 60 + minutes;
    };
    const sleepMinutes = (toMinutes(habits.wake) - toMinutes(habits.sleep) + 1440) % 1440;
    if (sleepMinutes < 420) throw new Error('请在作息中为睡眠保留至少 7 小时。');
    habits.meals.forEach(toMinutes);
    const firstDay = localValue(start, zone).slice(0, 10);
    const lastDay = localValue(deadline, zone).slice(0, 10);
    const holds = [...busy];
    for (let day = shiftDay(firstDay, -1); day <= lastDay; day = shiftDay(day, 1)) {
      const from = habitTime(day, habits.sleep, zone);
      const wakeDay = habits.wake < habits.sleep ? shiftDay(day, 1) : day;
      holds.push({ kind: 'sleep', start: from, end: Math.max(from + 420 * MIN, habitTime(wakeDay, habits.wake, zone)) });
      for (const meal of habits.meals) {
        const at = habitTime(day, meal, zone);
        holds.push({ kind: 'meal', start: at, end: at + 30 * MIN });
      }
    }
    const points = [...new Set([start, deadline, ...holds.flatMap((entry) => [entry.start, entry.end])
      .filter((at) => at > start && at < deadline)])].sort((a, b) => a - b);
    const priority = { sleep: 0, meal: 1, busy: 2 };
    const segments = [];
    for (let i = 1; i < points.length; i++) {
      const point = points[i - 1];
      const hold = holds.filter((item) => item.start <= point && item.end > point)
        .sort((a, b) => priority[a.kind] - priority[b.kind])[0];
      if (!hold) continue;
      const tail = segments.at(-1);
      if (tail?.kind === hold.kind && tail.end === point) tail.end = points[i];
      else segments.push({ kind: hold.kind, start: point, end: points[i] });
    }
    return segments;
  }

  function fillGaps(start, end, occupied) {
    let cursor = start;
    const timeline = [];
    for (const segment of [...occupied].sort((a, b) => a.start - b.start)) {
      if (segment.end <= cursor || segment.start >= end) continue;
      if (segment.start > cursor) timeline.push({ kind: 'free', start: cursor, end: segment.start });
      timeline.push({ ...segment, start: Math.max(cursor, segment.start), end: Math.min(end, segment.end) });
      cursor = Math.min(end, segment.end);
    }
    if (cursor < end) timeline.push({ kind: 'free', start: cursor, end });
    return timeline;
  }

  function planContract(contract, { now = contract.start, method = 'greedy', width = 4 } = {}) {
    const { tasks, records, holds } = contract;
    const deadline = deadlineOf(contract);
    const start = Math.max(contract.start, Math.ceil(now / MIN) * MIN);
    const pending = tasks.filter(({ id }) => !records[id]);
    const taskMap = new Map(tasks.map((entry) => [entry.id, entry]));
    const existing = fillGaps(start, deadline, holds).filter(({ kind }) => kind === 'free');
    const pinned = [];
    const reserved = new Map();
    const pinIssues = [];
    for (const task of pending) {
      const pins = Number.isFinite(task.at) ? [{ at: task.at, minutes: task.minutes }] : task.pins ?? [];
      for (const { at, minutes } of pins) {
        if (at < start && !Number.isFinite(task.at)) continue;
        const total = (reserved.get(task.id) ?? 0) + minutes;
        const end = at + minutes * MIN;
        if (total <= task.minutes && minutes > 0 &&
            existing.some((entry) => at >= entry.start && end <= entry.end)
            && !pinned.some((entry) => at < entry.end && end > entry.start)) {
          pinned.push({ kind: 'pin', id: task.id, start: at, end, minutes });
        } else {
          pinIssues.push({ id: task.id, at, reason: '指定时段冲突或超出剩余时间' });
        }
        reserved.set(task.id, total);
      }
    }
    const windows = fillGaps(start, deadline, [...holds, ...pinned]).filter(({ kind }) => kind !== 'sleep' && kind !== 'meal' && kind !== 'busy');
    const dependencyCutoff = new Map();
    function prioritizeDependencies(id, cutoff) {
      for (const required of taskMap.get(id).requires) {
        if (records[required] || (dependencyCutoff.get(required) ?? Infinity) <= cutoff) continue;
        dependencyCutoff.set(required, cutoff);
        prioritizeDependencies(required, cutoff);
      }
    }
    for (const pin of pinned) prioritizeDependencies(pin.id, pin.start);
    const initial = { index: 0, cursor: start, ready: new Set(Object.keys(records)), slots: [],
      spent: {}, auto: {}, complete: 0, key: 0, gain: 0, worked: 0 };
    function choices(state) {
      const window = windows[state.index];
      if (!window) return [];
      const at = Math.max(state.cursor, window.start);
      const ready = (task) => !state.ready.has(task.id) && task.requires.every((id) => state.ready.has(id));
      if (window.kind === 'pin') {
        const task = taskMap.get(window.id);
        return ready(task) ? [{ task, minutes: window.minutes }] : [];
      }
      const capacity = Math.floor((window.end - at) / MIN);
      return pending.filter(ready).flatMap((task) => {
        const left = task.minutes - (reserved.get(task.id) ?? 0) - (state.auto[task.id] ?? 0);
        const minutes = task.split ? Math.min(left, capacity) : left;
        return minutes > 0 && minutes <= capacity ? [{ task, minutes }] : [];
      }).sort((a, b) => (dependencyCutoff.get(a.task.id) ?? deadline) - (dependencyCutoff.get(b.task.id) ?? deadline) ||
        b.task.priority / b.task.minutes - a.task.priority / a.task.minutes);
    }
    function place(state, { task, minutes }) {
      const window = windows[state.index];
      const at = Math.max(state.cursor, window.start);
      const end = at + minutes * MIN;
      const spent = (state.spent[task.id] ?? 0) + minutes;
      const complete = spent === task.minutes;
      const manual = window.kind === 'pin';
      return {
        index: manual ? state.index + 1 : state.index, cursor: end,
        ready: complete ? new Set([...state.ready, task.id]) : state.ready,
        slots: [...state.slots, { kind: 'task', id: task.id, start: at, end }],
        spent: { ...state.spent, [task.id]: spent },
        auto: manual ? state.auto : { ...state.auto, [task.id]: (state.auto[task.id] ?? 0) + minutes },
        complete: state.complete + Number(complete), worked: state.worked + minutes,
        key: state.key + Number(complete && Boolean(task.key)), gain: state.gain + (complete ? task.priority : 0),
      };
    }
    const skip = (state) => ({ ...state, index: state.index + 1, cursor: windows[state.index].end });
    const compare = (a, b) => b.key - a.key || b.gain - a.gain || b.worked - a.worked || a.cursor - b.cursor;
    let best = initial;
    let expanded = 0;
    if (method === 'beam') {
      let beam = [initial];
      while (beam.length) {
        const candidates = [];
        const seen = new Set();
        for (const state of beam) {
          if (compare(state, best) < 0) best = state;
          if (state.index === windows.length || state.complete === pending.length) continue;
          expanded++;
          candidates.push(...choices(state).map((entry) => place(state, entry)), skip(state));
        }
        beam = candidates.sort(compare).filter((state) => {
          const signature = [state.index, state.cursor, ...pending.map(({ id }) =>
            `${state.spent[id] ?? 0}:${state.auto[id] ?? 0}`)].join('|');
          if (seen.has(signature)) return false;
          seen.add(signature);
          return true;
        }).slice(0, width);
      }
    } else {
      while (best.index < windows.length && best.complete < pending.length) {
        expanded++;
        const [next] = choices(best);
        best = next ? place(best, next) : skip(best);
      }
    }
    for (const pin of pinned) {
      if (!best.slots.some((slot) => slot.id === pin.id && slot.start === pin.start && slot.end === pin.end)) {
        pinIssues.push({ id: pin.id, at: pin.start, reason: '指定钟点前尚未排完前置任务' });
      }
    }
    return { slots: best.slots, unscheduled: pending.filter(({ id }) => !best.ready.has(id)).map(({ id }) => id),
      remaining: Object.fromEntries(pending.map((task) => [task.id, task.minutes - (best.spent[task.id] ?? 0)])), pinIssues, expanded };
  }

  function changesBetween(before, after, records) {
    const group = (plan) => {
      const byId = new Map();
      for (const slot of plan.slots) {
        if (!byId.has(slot.id)) byId.set(slot.id, []);
        byId.get(slot.id).push(slot);
      }
      return byId;
    };
    const old = group(before);
    const next = group(after);
    return [...new Set([...old.keys(), ...next.keys()])].filter((id) => !records[id] &&
      JSON.stringify(old.get(id)) !== JSON.stringify(next.get(id)))
      .map((id) => ({ id, before: old.get(id) ?? [], after: next.get(id) ?? [] }));
  }
  function contractPhase(contract, now) {
    if (now >= deadlineOf(contract) || contract.phase === 'review') return 'review';
    return contract.phase;
  }
  const api = { MIN, DAY, DEFAULT_HABITS, localValue, wallTime, deadlineOf, protectTime, fillGaps, planContract, changesBetween, contractPhase };
  if (typeof module === 'object') module.exports = api;
  else globalThis.DeadlineContract = api;
})();
