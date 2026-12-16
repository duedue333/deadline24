(() => {
  'use strict';
  const { normalizeDraft } = typeof module === 'object' ? require('./assessment') : DeadlineAssessment;
  const version = 1;
  const defaultClock = Date.parse('2026-12-13T19:30:00+08:00');
  const empty = () => ({ version, active: null, history: [], sound: false, notify: false, clock: defaultClock });
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const stamp = value => Number.isSafeInteger(value) && value >= 0 && value < 253402128000000;
  const minutes = value => Number.isInteger(value) && value > 0 && value <= 720;
  const interval = row => object(row) && stamp(row.start) && stamp(row.end) && row.start < row.end;
  const list = (items, valid) => Array.isArray(items) && items.every(valid);
  const text = value => typeof value === 'string';
  const outcomes = ['complete', 'partial', 'incomplete', 'cancelled'];
  function check(ok) {
    if (!ok) throw new Error('契约数据不完整或格式无效。');
  }

  // Task IDs double as record keys and DOM attributes. Reject inherited object keys.
  function checkTasks(tasks) {
    const ids = new Set();
    check(Array.isArray(tasks) && tasks.length <= 32);
    for (const task of tasks) {
      check(object(task) && text(task.id) && /^[a-zA-Z0-9_-]+$/.test(task.id) &&
        !(task.id in Object.prototype) && !ids.has(task.id) && text(task.name) && text(task.output) &&
        minutes(task.minutes) && Number.isInteger(task.priority) && list(task.requires, id => ids.has(id)) &&
        (task.at == null || stamp(task.at)) &&
        list(task.pins ?? [], pin => object(pin) && stamp(pin.at) && minutes(pin.minutes)));
      ids.add(task.id);
    }
    return ids;
  }

  function checkContract(c, historical, zones) {
    check(object(c) && stamp(c.start) && text(c.zone) && text(c.wish) && c.wish.trim() &&
      ['assess', 'draft', 'active', 'review'].includes(c.phase) &&
      c.confirmed === ['active', 'review'].includes(c.phase) && object(c.assessment));
    if (!zones.has(c.zone)) {
      new Intl.DateTimeFormat('zh-CN', { timeZone: c.zone });
      zones.add(c.zone);
    }
    if (historical || c.outcome != null) check(c.confirmed && outcomes.includes(c.outcome) && stamp(c.finishedAt));
    const h = c.habits;
    const clock = value => text(value) && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
    check(object(h) && clock(h.sleep) && clock(h.wake) && list(h.meals, clock) && h.meals.length === 3 &&
      list(c.busy, row => interval(row) && row.kind === 'busy') &&
      list(c.holds, row => interval(row) && ['sleep', 'meal', 'busy'].includes(row.kind) && !row.id && row.minutes == null));
    check(object(c.records) && (c.assessmentAnswer == null || text(c.assessmentAnswer)) &&
      (c.paused == null || typeof c.paused === 'boolean') && (c.acknowledged == null || stamp(c.acknowledged)));
    const a = c.assessment;
    if (a.pending || a.question) {
      check(c.phase === 'assess' && (a.pending === true || text(a.question)));
    } else {
      check(['possible', 'smaller', 'decline'].includes(a.kind) && text(a.reason));
      if (a.output) {
        check(text(a.output) && text(a.check) && checkTasks(a.tasks).size);
        if (a.deliverables) normalizeDraft(a);
      } else check(c.phase === 'assess' && a.kind === 'decline');
    }
    const ids = checkTasks(c.tasks);
    if (c.phase === 'assess') {
      check(!ids.size && !Object.keys(c.records).length && !c.progress?.length);
      return;
    }
    const known = id => ids.has(id);
    const slot = row => interval(row) && row.kind === 'task' && known(row.id) && row.minutes == null;
    const record = row => object(row) && stamp(row.at) && stamp(row.start) && stamp(row.end ?? row.at) &&
      (row.minutes == null || minutes(row.minutes));
    const plan = c.plan;
    check(ids.size && object(c.records) && Object.entries(c.records).every(([id, row]) =>
      known(id) && record(row)) && list(c.progress ?? [], row => record(row) && known(row.id) && minutes(row.minutes)));
    check(object(plan) && (plan.remaining == null || object(plan.remaining)) && list(plan.slots, slot) && list(plan.unscheduled, known) &&
      Object.values(plan.remaining ?? {}).every(n => Number.isInteger(n) && n >= 0) &&
      list(plan.pinIssues ?? [], row => object(row) && known(row.id) && stamp(row.at) && text(row.reason)));
    check(list(c.changes ?? [], row => object(row) && known(row.id) && list(row.before, slot) && list(row.after, slot)));
  }

  function restore(raw) { return validate(JSON.parse(raw)); }
  function validate(data) {
    check(object(data) && Array.isArray(data.history));
    // Existing v1 storage keys originally held unversioned snapshots.
    if (data.version !== undefined && data.version !== version) throw new Error('不支持此存档版本。');
    const zones = new Set();
    if (data.active != null) checkContract(data.active, false, zones);
    for (const entry of data.history) checkContract(entry, true, zones);
    return { version, active: data.active ?? null, history: data.history,
      sound: data.sound === true, notify: data.notify === true,
      clock: stamp(data.clock) ? data.clock : defaultClock };
  }

  function backup(state, demo) {
    const { active, history, clock } = state;
    return JSON.stringify({ format: 'deadline24', version, demo, active, history, clock });
  }

  function merge(current, raw, demo) {
    const data = JSON.parse(raw);
    if (data?.format !== 'deadline24' || data.version !== version) throw new Error('请选择本应用导出的有效备份。');
    if (data.demo !== demo) throw new Error('演示与正式记录互相独立，请在对应模式导入。');
    const incoming = validate(data);
    const pending = incoming.active?.outcome ? null : incoming.active;
    const conflict = pending && (current.active || current.history.some(c => c.start === pending.start));
    const seen = new Set(current.history.map(c => JSON.stringify(c)));
    const additions = incoming.history.filter(c => {
      const key = JSON.stringify(c);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return { count: additions.length, conflict: Boolean(conflict), resume: Boolean(pending && !conflict),
      state: { ...current, active: conflict ? current.active : pending ?? current.active,
        clock: demo && pending && !conflict ? incoming.clock : current.clock,
        history: [...additions, ...current.history].sort((a, b) => b.finishedAt - a.finishedAt) } };
  }
  const api = { empty, restore, backup, merge };
  if (typeof module === 'object') module.exports = api;
  else globalThis.DeadlineStorage = api;
})();
