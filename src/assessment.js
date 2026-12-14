(function () {
  'use strict';
  function normalizeDraft(raw, { answered = false } = {}) {
    const invalid = () => { throw new Error('模型返回的草案格式不完整。'); };
    function text(value, max) {
      if (typeof value !== 'string' || !value.trim() || value.length > max) invalid();
      return value.trim();
    }
    const kind = raw?.kind;
    if (!['possible', 'smaller', 'decline', 'clarify'].includes(kind)) invalid();
    const reason = text(raw.reason, 240);
    if (kind === 'clarify') {
      if (answered || !Array.isArray(raw.deliverables) || raw.deliverables.length) invalid();
      const question = text(raw.question, 180);
      if ((question.match(/[?？]/g) || []).length > 1) invalid();
      return { question, reason };
    }
    if (raw.question != null && raw.question !== '') invalid();
    const goal = text(raw.goal, 140);
    if (!Array.isArray(raw.assumptions) || raw.assumptions.length > 5) invalid();
    const assumptions = raw.assumptions.map((value) => text(value, 180));
    if (!Array.isArray(raw.deliverables) || raw.deliverables.length < 1 || raw.deliverables.length > 7) invalid();
    const deliverables = raw.deliverables.map((entry, index) => {
      if (!entry || !Number.isInteger(entry.minutes) || entry.minutes < 5 || entry.minutes > 720 ||
          typeof entry.optional !== 'boolean' || !Array.isArray(entry.after) ||
          entry.after.some((i) => !Number.isInteger(i) || i < 0 || i >= index) ||
          new Set(entry.after).size !== entry.after.length ||
          !Array.isArray(entry.criteria) || !entry.criteria.length || entry.criteria.length > 5) invalid();
      return { name: text(entry.name, 100), criteria: entry.criteria.map((value) => text(value, 180)),
        minutes: entry.minutes, optional: entry.optional, after: [...entry.after] };
    });
    if (deliverables.every((entry) => entry.optional) ||
        new Set(deliverables.map(({ name }) => name)).size !== deliverables.length ||
        deliverables.some((entry) => !entry.optional && entry.after.some((i) => deliverables[i].optional))) invalid();
    return { kind, reason, goal, assumptions, deliverables };
  }

  function toAssessment(draft) {
    if (draft.question) return { question: draft.question, reason: draft.reason };
    const required = draft.deliverables.filter((entry) => !entry.optional);
    const checks = (criteria) => criteria.map((item) => item.replace(/[。；;]+$/, '')).join('；');
    return {
      ...draft,
      output: required.map(({ name }) => name).join('、'),
      check: required.map(({ name, criteria }) => name + '：' + checks(criteria)).join('。'),
      tasks: draft.deliverables.map(({ name, criteria, minutes, after, optional }, index) => ({
        id: 'deliverable-' + index, name, minutes, output: checks(criteria),
        requires: after.map((i) => 'deliverable-' + i), key: !optional, optional, priority: optional ? 2 : 5,
      })),
    };
  }

  const api = { normalizeDraft, toAssessment };
  if (typeof module === 'object') module.exports = api;
  else globalThis.DeadlineAssessment = api;
})();
