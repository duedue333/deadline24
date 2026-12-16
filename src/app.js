(() => {
  'use strict';
  if (!['DeadlineTasks', 'DeadlineContract', 'DeadlineWishes', 'DeadlineAssessment', 'DeadlineExamples',
    'DeadlineDeepSeek', 'DeadlineAI', 'DeadlineStorage'].every(name => globalThis[name])) {
    document.getElementById('screen').textContent = '加载失败，请检查 src 中的脚本是否齐全，然后重新打开页面。';
    return;
  }
  const { MIN, DAY, DEFAULT_HABITS, localValue, wallTime, deadlineOf, protectTime,
    fillGaps, planContract, changesBetween, contractPhase } = DeadlineContract;
  const { assessWish } = DeadlineWishes;
  const { toAssessment } = DeadlineAssessment;
  const { exampleDraft } = DeadlineExamples;
  const $ = (id) => document.getElementById(id);
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const demo = new URLSearchParams(location.search).get('demo') === '1';
  const zone = demo ? 'Asia/Shanghai' : Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const storageKey = 'deadline24.contract.v1' + (demo ? '.demo' : '');
  const labels = { sleep: '睡眠', meal: '用餐', busy: '已有安排', free: '空档', task: '任务', done: '已完成' };
  const outcomes = { complete: '完成', partial: '部分完成', incomplete: '未完成', cancelled: '已取消' };
  let state = DeadlineStorage.empty();
  let storageIssue = false;
  let snapshot = null;
  let blocked = false;
  try { snapshot = localStorage.getItem(storageKey); } catch { storageIssue = true; }
  if (snapshot !== null) {
    try { state = DeadlineStorage.restore(snapshot); }
    catch { blocked = true; }
  }
  const now = () => demo ? state.clock : Date.now();
  const active = () => state.active;
  const when = (at, c = active()) => localValue(at, c.zone).replace('T', ' ');
  const range = (entry, c = active()) => when(entry.start, c) + ' → ' + when(entry.end, c);
  const taskById = (id, c = active()) => c.tasks.find((task) => task.id === id);
  const titleOf = (entry, c = active()) => entry?.id ? taskById(entry.id, c)?.name : labels[entry?.kind];
  let audio;
  let renderKey;
  let checkpointId;
  let checkpointStart;
  let placement;
  let previousStage;
  let evaluating;
  let assessmentError = '';

  function feedback(message = '', error = false) {
    const box = $('feedback');
    box.setAttribute('role', error || storageIssue ? 'alert' : 'status');
    box.textContent = storageIssue ? '未能保存到本机。关闭前请在设置中导出备份。' : message;
    box.hidden = !box.textContent;
  }
  function persist(next) {
    const raw = JSON.stringify(next);
    localStorage.setItem(storageKey, raw);
    snapshot = raw;
    storageIssue = false;
  }
  function save(message) {
    if (blocked) return;
    try { persist(state); } catch { storageIssue = true; }
    feedback(message);
  }
  function download(raw, name) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
    link.download = 'deadline24-' + (demo ? 'demo-' : '') + name + '-' + Date.now() + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  function recovery() {
    blocked = true;
    document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
    document.querySelector('.topbar nav').hidden = true;
    $('demo').hidden = true;
    document.body.dataset.phase = 'recovery';
    $('screen').innerHTML = `<section class="sheet">
      <h1>无法打开本地契约</h1>
      <p role="alert">已暂停自动更新。请先下载原始记录，保留一份副本。原始文件可能需要修复后才能使用。</p>
      <button id="raw-backup">下载原始记录</button>
      <button class="secondary" id="recover-history" hidden>保留历史并清除当前契约</button>
      <button class="quiet" id="reset-storage">重置${demo ? '演示' : '正式'}记录</button>
    </section>`;
    const raw = snapshot ?? JSON.stringify(state);
    $('raw-backup').onclick = () => download(raw, 'raw');
    function reset(next) {
      if (!window.confirm(next ? '清除当前契约并保留历史？' : '清除本模式下全部契约和历史？此操作无法撤销。')) return;
      try {
        if (localStorage.getItem(storageKey) !== snapshot) { location.reload(); return; }
        if (next) persist(next);
        else localStorage.removeItem(storageKey);
        location.reload();
      } catch { feedback('浏览器禁止写入，请保存原始记录。', true); }
    }
    $('reset-storage').onclick = () => reset(null);
    try {
      const next = DeadlineStorage.restore(JSON.stringify({ ...JSON.parse(raw), active: null }));
      if (next.history.length) {
        $('recover-history').hidden = false;
        $('recover-history').onclick = () => reset(next);
      }
    } catch { /* An unreadable history is never silently discarded. */ }
  }
  $('storage-location').textContent = (demo ? '演示记录 · ' : '正式记录 · ') +
    (location.protocol === 'file:' ? '本地文件' : location.origin) + '。本地文件与不同网站的记录互相独立。';
  $('export-data').onclick = () => download(DeadlineStorage.backup(state, demo), 'backup');
  $('import-data').onclick = () => $('backup-file').click();
  $('backup-file').onchange = async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    const status = $('backup-status');
    status.setAttribute('role', 'alert');
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error('备份超过 20 MB。');
      const raw = await file.text();
      if (blocked || !$('preferences').open) return;
      assertNoCredential(raw);
      const result = DeadlineStorage.merge(state, raw, demo);
      const description = (result.conflict ? '本机已有契约，将跳过备份中的当前契约。' : '') +
        (result.resume ? '将恢复当前契约并保留原截止时间。' : '');
      if (!result.count && !result.resume) { status.textContent = description + '没有可新增的记录。'; return; }
      if (!window.confirm(description + '确认导入 ' + result.count + ' 条新历史？')) return;
      if (localStorage.getItem(storageKey) !== snapshot) throw new Error('其他页面已修改记录，请刷新后再导入。');
      persist(result.state);
      state = result.state;
      status.setAttribute('role', 'status');
      status.textContent = '已新增 ' + result.count + ' 条历史。' + (result.resume ? '已恢复契约。' : '');
      if (result.resume) render(true);
    } catch (error) {
      status.textContent = error instanceof SyntaxError || error instanceof RangeError ? '无法读取备份，请检查文件内容。' :
        error instanceof DOMException ? '无法读取或保存备份，请检查浏览器权限与剩余空间。' : error.message;
    }
  };
  function replan(c, initial = false) {
    const next = planContract(c, { now: now() });
    c.changes = initial ? [] : changesBetween(c.plan, next, c.records).filter(({ id }) => taskById(id, c));
    c.plan = next;
  }
  function newWish(wish) {
    assertNoCredential(wish);
    if (!wish || wish.length > 180) throw new Error('请输入 1–180 字的愿望。');
    const online = DeadlineAI.enabled();
    assessmentError = '';
    state.active = { wish, start: now(), zone, assessment: { pending: true }, phase: 'assess', tasks: [], records: {},
      holds: [], habits: structuredClone(DEFAULT_HABITS), busy: [], confirmed: false, acknowledged: 0 };
    if (!online) applyExample(active());
    save();
    render(true);
    if (online) requestDraft(active());
  }
  function assertNoCredential(value) {
    if (DeadlineAI.containsCredential(value)) throw new Error('请从文字中移除 Key，只在设置里输入。');
  }
  function applyExample(c) {
    const draft = exampleDraft(c.wish, c.assessmentAnswer ?? '', Math.floor((deadlineOf(c) - now()) / MIN), assessWish);
    c.assessment = { ...(draft.deliverables ? toAssessment(draft) : draft), source: 'example' };
  }
  async function requestDraft(c) {
    if (evaluating === c) return;
    const start = now();
    const remaining = Math.floor((deadlineOf(c) - start) / MIN);
    if (remaining < 1) { feedback('剩余不足 1 分钟，无法重新生成草案。', true); return; }
    const windows = fillGaps(start, deadlineOf(c), protectTime(c)).filter((entry) => entry.kind === 'free')
      .map((entry) => [Math.ceil((entry.start - start) / MIN), Math.floor((entry.end - start) / MIN)])
      .filter(([from, to]) => to > from);
    c.assessment = { pending: true };
    assessmentError = '';
    evaluating = c;
    save(); render(true);
    try {
      const draft = await DeadlineAI.assess({ wish: c.wish, answer: c.assessmentAnswer ?? '', remaining, windows });
      if (active() === c && !blocked) {
        c.assessment = { ...toAssessment(draft), source: 'model', provider: 'deepseek' };
        save(draft.question ? '请补充一条信息。' : 'DeepSeek 已生成草案，请核对内容。');
      }
    } catch (error) {
      if (active() === c) assessmentError = error.message;
    } finally {
      if (evaluating === c) evaluating = undefined;
      if (active() === c) render(true);
    }
  }
  function baseHeader(label, heading, supporting = '') {
    return `<p class="eyebrow">${label}</p><h1>${esc(heading)}</h1>${supporting ? `<p class="sub">${esc(supporting)}</p>` : ''}`;
  }
  const ideas = [
    ['阅读笔记', '完成一页阅读笔记', 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14'],
    ['准备汇报', '制作一份 3 页汇报 PPT', 'M3 4h18v13H3zM12 17v4m-4 0h8M7 13l4-4 3 2 3-3'],
    ['投递简历', '投递 3 个实习岗位', 'M3 7h18v13H3zM8 7V4h8v3M3 11q9 5 18 0m-9 2v2'],
  ];
  function home() {
    return `<section class="home centered">
      <div class="horizon" aria-hidden="true">24:00:00</div>
      <div class="invitation">
      <div class="duration" aria-hidden="true">24:00:00</div>
      <div class="sunrise" aria-hidden="true">
        <svg viewBox="0 0 80 48"><path fill="#ffb752" stroke="none" d="M23 32a17 17 0 0 1 34 0Z"/>
          <path d="M40 3v6M25 7l3 5M55 7l-3 5M14 18l6 3M66 18l-6 3M8 32h64M21 39h38M34 46h12"/></svg>
      </div>
      <h1>未来 <em>24</em> 小时，<br>你想实现什么愿望？</h1>
      <p class="intro">写下一个目标，拆成任务，安排进接下来的一天。</p>
      <form data-form="wish"><label class="sr-only" for="wish">愿望</label>
        <textarea id="wish" name="wish" rows="2" required maxlength="180" aria-describedby="start-hint" placeholder="写下你的愿望…"></textarea>
        <div class="compose"><span id="start-hint">提交后开始计时</span>
          <span id="length">0 / 180</span>
          <button aria-keyshortcuts="Control+Enter Meta+Enter" title="Ctrl / ⌘ + Enter">许下愿望 <svg aria-hidden="true" viewBox="0 0 24 24" class="icon"><path d="M4 12h16m-7-7 7 7-7 7"/></svg></button>
        </div>
      </form>
      <div class="ideas"><span>试试看</span>${ideas.map(([label, , path], index) =>
        `<button type="button" data-action="idea" data-index="${index}"><svg aria-hidden="true" viewBox="0 0 24 24" class="icon"><path d="${path}"/></svg>${label}</button>`).join('')}</div>
      </div>
    </section>`;
  }
  function fillWish(text) {
    const field = $('wish');
    field.value = text;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.focus();
  }
  $('screen').addEventListener('input', ({ target }) => {
    if (target.id === 'wish') $('length').textContent = target.value.length + ' / 180';
  });
  $('screen').addEventListener('keydown', (event) => {
    if (event.target.id === 'wish' && !event.isComposing && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      event.target.form.requestSubmit();
    }
  });
  function terms(c) {
    const a = c.assessment;
    return `<dl class="terms"><div><dt>交付</dt><dd>${esc(a.output)}</dd></div><div><dt>验收</dt><dd>${esc(a.check)}</dd></div></dl>`;
  }
  function assessment(c) {
    const a = c.assessment;
    const names = { possible: '可以完成', smaller: '缩小范围后可以完成', decline: '不能承诺／不适合做' };
    const busy = evaluating === c;
    const source = a.source === 'model' ? (a.provider === 'deepseek' ? 'DeepSeek' : '模型建议') : '示例，不是实时 AI';
    return `<section class="sheet">
      ${baseHeader('愿望评估', a.pending ? busy ? '正在拟定交付草案' : '还没有取得草案' : a.question ? '先说清这一步' : names[a.kind], c.wish)}
      <p class="clock-label">最晚 ${when(deadlineOf(c))} · ${esc(c.zone)}</p>
      ${a.pending ? busy ? '<div class="stack" role="status"><progress aria-label="正在等待 DeepSeek 回复"></progress><button disabled>正在等待 DeepSeek 回复…</button></div>' : `<p role="alert">${esc(assessmentError || '可重新启用 AI 后重试，或查看示例。')}</p>
        <div class="actions"><button data-action="retry-ai">重试 AI</button><button class="secondary" data-action="use-example">改用示例</button></div>`
        : `<p class="small">${source}</p>` + (a.question ? `<form class="stack" data-form="clarify"><label for="answer">${esc(a.question)}</label>
        <textarea id="answer" name="answer" maxlength="240" required rows="3"></textarea><button>查看评估</button></form>`
        : `<p class="assessment-reason">${esc(a.reason)}</p>
        ${a.output ? (a.deliverables ? draftDetails(a) : terms(c)) + `<button class="primary-wide" data-action="draft">${a.deliverables ? '就按这个' : a.kind === 'possible' ? '接受交付标准' : '同意改为这个目标'}</button>` : ''}`)}
      <button class="quiet" data-action="cancel">返回许愿</button>
    </section>`;
  }
  function draftDetails(a) {
    return `<div><strong>建议目标</strong><p>${esc(a.goal)}</p></div>
      ${a.assumptions.length ? `<div><strong>必要假设</strong><ul>${a.assumptions.map((item) => `<li>${esc(item)}</li>`).join('')}</ul></div>` : ''}
      ${a.deliverables.map((item, i) => `<section class="fold">
        <h2>${esc(item.name)}${item.optional ? '（选做）' : ''}</h2>
        <ol>${item.criteria.map((criterion, j) => `<li><span>${esc(criterion)}</span>
          <details><summary>修改这条</summary>
            <form class="stack" data-form="criterion"><input name="item" type="hidden" value="${i}">
              <input name="criterion" type="hidden" value="${j}">
              <label>验收条件 <input name="value" maxlength="180" required value="${esc(criterion)}"></label>
              <button class="secondary">保存这条</button></form>
          </details></li>`).join('')}</ol>
      </section>`).join('')}`;
  }
  function habitsForm(c) {
    const [morning, midday, evening] = c.habits.meals;
    const clock = (label, name, value) => `<label>${label}<input type="time" name="${name}" required value="${esc(value)}"></label>`;
    return `<details class="fold"><summary>调整作息和已有安排</summary>
      <form data-form="habits" class="stack">
        <div class="fields">${clock('入睡', 'sleep', c.habits.sleep)}${clock('起床', 'wake', c.habits.wake)}</div>
        <div class="fields meals">${clock('早餐', 'morning', morning)}${clock('午餐', 'midday', midday)}${clock('晚餐', 'evening', evening)}</div>
        <button class="secondary">保存作息</button>
      </form>
      <p class="small">每餐预留 30 分钟。除休息和已有安排外，其余时间可用于这个愿望。</p>
      ${c.busy.map((entry, index) => `<div class="busy-row"><span>${range(entry)}</span>
        <button class="quiet" data-action="remove-busy" data-index="${index}">移除</button></div>`).join('')}
      <form class="stack" data-form="busy"><div class="fields">
        <label>不可用开始 <input name="start" type="datetime-local" required></label>
        <label>不可用结束 <input name="end" type="datetime-local" required></label>
      </div><button class="secondary">添加安排</button></form>
    </details>`;
  }
  function risks(c) {
    if (!c.plan?.unscheduled.length) return '';
    return `<div class="risk"><strong>当前排不下</strong><p>${c.plan.unscheduled.map((id) =>
      esc(taskById(id, c).name) + (c.plan.remaining?.[id] ? '（差 ' + c.plan.remaining[id] + ' 分钟）' : '')).join('、')}</p>
      ${(c.plan.pinIssues ?? []).map(({ id, at, reason }) => `<p>${esc(taskById(id, c).name)} · ${when(at)} · ${esc(reason)}</p>`).join('')}
      <p class="small">可缩小交付范围，或检查任务时长与指定时间。截止时间和休息时段保持不变。</p></div>`;
  }
  function changes(c) {
    if (!c.changes?.length) return '';
    const changeTime = (entry) => {
      if (!entry) return '未排入';
      if (Array.isArray(entry)) return entry.length ? entry.map(changeTime).join('、') : '未排入';
      const start = when(entry.start, c);
      const end = when(entry.end, c);
      return start + '–' + (start.slice(0, 10) === end.slice(0, 10) ? end.slice(11) : end);
    };
    return `<details class="changes"${$('feedback').textContent.startsWith('已更新') ? ' open' : ''}>
      <summary>刚刚调整 · ${c.changes.length} 项</summary><ul>${c.changes.map((item) =>
      `<li>${esc(taskById(item.id, c).name)}<span>原 ${changeTime(item.before)}</span><span>现 ${changeTime(item.after)}</span></li>`).join('')}</ul></details>`;
  }
  const duration = (entry) => Math.round((entry.end - entry.start) / MIN);
  const partialMinutes = (c, id) => (c.progress ?? []).filter((entry) => entry.id === id)
    .reduce((sum, entry) => sum + entry.minutes, 0);
  const futurePins = (task) => (Number.isFinite(task.at) ? [{ at: task.at, minutes: task.minutes }] : task.pins ?? [])
    .filter((pin) => pin.at >= Math.ceil(now() / MIN) * MIN);
  function recordedSegments(c) {
    return [...(c.progress ?? []), ...Object.entries(c.records).map(([id, record]) => ({ ...record, id }))]
      .map((entry) => ({ ...entry, end: entry.end ?? entry.at, kind: 'done' }));
  }
  function timeline(c, draft = false) {
    const all = [...fullTimeline(c), ...recordedSegments(c).filter((entry) => entry.start === entry.end)]
      .sort((a, b) => a.start - b.start);
    let previousDay;
    const rows = all.flatMap((entry) => {
      const available = Math.floor((entry.end - Math.max(Math.ceil(now() / MIN) * MIN, entry.start)) / MIN);
      if (entry.kind === 'free' && available < 1) return [];
      const day = localValue(entry.start, c.zone).slice(0, 10);
      const heading = previousDay !== day ? `<li class="schedule-day"><strong>${day}</strong></li>` : '';
      previousDay = day;
      if (!entry.id) {
        const choose = entry.kind === 'free' && c.tasks.some(({ id }) => !c.records[id]);
        return [heading, `<li class="${choose ? 'schedule-gap' : 'rest'}"><div class="schedule-window">
          <span>${labels[entry.kind]}${choose ? ' · 可用 ' + available + ' 分钟' : ''}</span>
          <time>${range(entry)}</time></div>
          ${choose ? `<button class="quiet" data-action="place-gap" data-start="${entry.start}">安排到这个空档</button>` : ''}</li>`];
      }
      const task = taskById(entry.id, c);
      const dependencies = task.requires.map((id) => taskById(id, c).name).join('、');
      const mayCheck = !draft && entry.kind === 'task' && now() >= entry.start;
      const fixed = task.at === entry.start || task.pins?.some((pin) => pin.at === entry.start);
      return [heading, `<li class="${entry.kind}"><time>${range(entry)}</time>
        <strong>${esc(task.name)} <span class="schedule-tag">${entry.kind === 'done' ? '已记录' : fixed ? '固定' : '自动'}</span></strong>
        <span>${entry.minutes ?? (entry.kind === 'done' ? task.minutes : duration(entry))} 分钟${task.split || task.pins?.length ? ' · 分段任务' : ''} · 优先级 ${task.priority}${dependencies ? ' · 在「' + esc(dependencies) + '」之后' : ''}${task.optional ? ' · 选做' : ''}</span>
        <span>验收：${esc(task.output)}</span>
        ${entry.kind !== 'done' ? `<div class="schedule-actions"><button class="quiet" data-action="${mayCheck ? 'check' : 'edit'}" data-id="${task.id}" data-start="${entry.start}">${mayCheck ? '检查这一步' : '调整任务'}</button>
          ${mayCheck ? '' : `<button class="secondary" data-action="move-slot" data-id="${task.id}" data-start="${entry.start}">移动此段</button>`}</div>` : ''}
      </li>`];
    });
    for (const id of c.plan.unscheduled) {
      const task = taskById(id, c);
      rows.push(`<li class="missed"><strong>${esc(task.name)} · ${c.plan.remaining?.[id] ?? task.minutes} 分钟未排入</strong><span>验收：${esc(task.output)}</span><button class="quiet" data-action="edit" data-id="${id}">调整任务</button></li>`);
    }
    return '<ol class="timeline">' + rows.join('') + '</ol>';
  }
  function draftScreen(c) {
    return `<section class="sheet">
      ${baseHeader('确认之前', '看看这一天怎么过')}
      <p class="clock-label">${when(c.start)} → ${when(deadlineOf(c))} · ${esc(c.zone)}</p>
      ${terms(c)}
      ${habitsForm(c)}
      ${risks(c)}${changes(c)}
      <h2>一天的时间线</h2>${timeline(c, true)}
      <div class="actions"><button data-action="confirm">确认契约</button><button class="quiet" data-action="cancel">放弃</button></div>
    </section>`;
  }
  function fullTimeline(c) {
    return fillGaps(c.start, deadlineOf(c), [...c.holds, ...c.plan.slots, ...recordedSegments(c)]);
  }
  function placementWindows(c, slot) {
    const start = Math.max(c.start, Math.ceil(now() / MIN) * MIN);
    return fillGaps(start, deadlineOf(c), [...c.holds, ...c.plan.slots.filter((entry) => entry !== slot)])
      .filter((entry) => entry.kind === 'free' && duration(entry) >= 1);
  }
  function openPlacement(c, { at, slot } = {}) {
    ensureEditable(c);
    const windows = placementWindows(c, slot);
    const selected = at == null ? windows.find((entry) => slot.start >= entry.start && slot.start < entry.end)
      : windows.find((entry) => at < entry.end && entry.start <= Math.max(at, Math.ceil(now() / MIN) * MIN));
    if (!selected) throw new Error('该空档已不可用，请选择其他时段。');
    const start = slot ? slot.start : selected.start;
    const tasks = slot ? [taskById(slot.id)] : c.tasks.filter(({ id }) => !c.records[id]);
    placement = { slot, windows };
    $('checkpoint-content').innerHTML = `<h2 id="checkpoint-title">${slot ? '移动或调整此段' : '安排到空档'}</h2>
      <form class="stack" data-form="place">
        <label>任务 <select name="task">${tasks.map((task) => `<option value="${task.id}">${esc(task.name)} · 剩 ${task.minutes} 分钟</option>`).join('')}</select></label>
        <label>可用空档 <select name="window">${windows.map((entry, i) =>
          `<option value="${i}"${entry === selected ? ' selected' : ''}>${range(entry)}（${Math.floor((entry.end - entry.start) / MIN)} 分钟）</option>`).join('')}</select></label>
        <label>开始时间 <input type="datetime-local" name="at" required value="${localValue(start, c.zone)}"></label>
        <label>本段分钟 <input name="minutes" type="number" min="1" max="720" required value="${slot ? duration(slot) : Math.min(30, Math.floor((selected.end - start) / MIN), tasks[0].minutes)}"></label>
        <p class="small">此段会固定在你选的钟点，其余自动安排的时间可能重新排布。</p>
        <button>保存时段</button>
      </form><form method="dialog"><button class="quiet">关闭</button></form>`;
    if (!$('checkpoint').open) $('checkpoint').showModal();
  }
  function currentStage(c) {
    return fullTimeline(c).find((entry) => entry.start <= now() && now() < entry.end);
  }
  function ring(c, segments) {
    const R = 103;
    const perimeter = 2 * Math.PI * R;
    const lines = segments.map((entry) => {
      const size = perimeter * ((entry.end - entry.start) / DAY);
      const offset = -perimeter * (entry.start - c.start) / DAY;
      return `<circle class="arc ${entry.kind}" cx="120" cy="120" r="${R}" stroke-dasharray="${Math.max(0, size - Math.min(2, size * .25))} ${perimeter}" stroke-dashoffset="${offset}"/>`;
    });
    const angle = 2 * Math.PI * Math.min(1, Math.max(0, (now() - c.start) / DAY));
    return `<div class="timer">
      <svg viewBox="0 0 240 240" aria-hidden="true"><circle cx="120" cy="120" r="${R}" class="track"/>
        <g transform="rotate(-90 120 120)">${lines.join('')}</g>
        <circle class="hand" cx="${120 + R * Math.sin(angle)}" cy="${120 - R * Math.cos(angle)}" r="5.5"/>
      </svg>
      <div class="timer-label"><span>契约剩余</span><strong id="countdown" role="timer" aria-live="off">${countdown(c)}</strong>
        <time datetime="${new Date(deadlineOf(c)).toISOString()}">${when(deadlineOf(c))} 截止</time></div></div>`;
  }
  function countdown(c) {
    const seconds = Math.max(0, Math.ceil((deadlineOf(c) - now()) / 1000));
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
      .map((n) => String(n).padStart(2, '0')).join(':');
  }
  function eligible(c) {
    return c.plan.slots.filter((slot) => slot.end <= now() && !c.records[slot.id]);
  }
  function execute(c) {
    const segments = fullTimeline(c);
    const current = currentStage(c);
    const next = segments.find((entry) => entry.start >= (current?.end ?? now()));
    const overdue = eligible(c);
    const completed = c.tasks.filter(task => c.records[task.id]).length;
    const title = c.paused ? '提醒已暂停' : current?.kind === 'task' ? '现在开始：' + titleOf(current)
      : current?.kind === 'free' ? '现在是空档' : '现在：' + (titleOf(current) || '空档');
    const check = current?.kind === 'task' ? taskById(current.id, c).output
      : ({ sleep: '这是预留的睡眠时间。', meal: '这是预留的用餐时间。', busy: '这段时间已留给你的安排。' })[current?.kind] || '这段时间没有安排任务。';
    return `<section class="execution centered">
      <p class="eyebrow">执行中</p><p class="goal-line">${esc(c.assessment.output)}</p>
      ${ring(c, segments)}
      <ul class="legend" aria-label="圆环图例">${['task', 'done', 'meal', 'sleep', 'busy', 'free'].map((kind) =>
        `<li><i class="${kind}"></i>${labels[kind]}</li>`).join('')}</ul>
      <div class="task-progress"><span>已完成 ${completed} / ${c.tasks.length} 项</span>
        <progress aria-label="任务完成进度" value="${completed}" max="${c.tasks.length}"></progress>
      </div>
      <div class="current">
        <h1>${esc(title)}</h1>
        <p class="phase-time">${c.paused ? '24 小时倒计时继续。' : current ? '本阶段结束 · ' + when(current.end) : ''}</p>
        <p>${esc(c.paused ? '恢复提醒后，会重新核对当前阶段。' : check)}</p>
        ${!c.paused && current?.kind === 'task' ? `<div class="actions"><button data-action="check" data-id="${current.id}" data-start="${current.start}">验收这一步</button><button class="secondary" data-action="edit" data-id="${current.id}" data-start="${current.start}">没做完 / 调整</button></div>` : ''}
      </div>
      <p class="next">${next ? '接下来 · ' + when(next.start) + ' · ' + esc(titleOf(next)) : '接下来 · 契约验收'}</p>
      ${overdue.length ? `<div class="risk"><button class="quiet" data-action="check" data-id="${overdue.at(-1).id}" data-start="${overdue.at(-1).start}">${overdue.length} 步到点，待检查</button></div>` : ''}
      ${risks(c)}${changes(c)}
      <details class="fold timeline-fold"><summary>查看完整时间线</summary>${timeline(c)}</details>
      <div class="actions minor"><button class="quiet" data-action="review">提前交付</button>
        <button class="quiet" data-action="pause">${c.paused ? '恢复提醒' : '暂停提醒'}</button><button class="quiet" data-action="cancel">取消愿望</button></div>
    </section>`;
  }
  function review(c, historical = false) {
    const done = c.tasks.filter(({ id }) => c.records[id]);
    const remaining = c.tasks.filter(({ id }) => !c.records[id]);
    const allKey = c.tasks.some(({ key }) => key) && c.tasks.filter(({ key }) => key).every(({ id }) => c.records[id]);
    const finish = c.outcome ? outcomes[c.outcome] : now() >= deadlineOf(c) ? '24 小时已到' : '提前交付';
    return `<section class="sheet review">
      <div class="finish-symbol" aria-hidden="true">${allKey ? '✓' : '⌁'}</div>
      ${baseHeader('契约验收', finish, c.wish)}
      <p class="clock-label">原定截止 · ${when(deadlineOf(c), c)}</p>
      ${terms(c)}
      <h2>已记录的产出 <span>${done.length}</span></h2>
      <ul class="check-list">${done.length ? done.map((task) => `<li><strong>${esc(task.name)}</strong><span>${esc(c.records[task.id].note || '已打卡，未填写产出说明')}</span></li>`).join('') : '<li>还没有已完成记录。</li>'}</ul>
      <h2>未完成或未记录 <span>${remaining.length}</span></h2>
      <ul class="check-list muted">${remaining.length ? remaining.map((task) => `<li><strong>${esc(task.name)}</strong><span>${esc(task.output)}</span>
        ${partialMinutes(c, task.id) ? `<span>已记录 ${partialMinutes(c, task.id)} 分钟，剩余 ${task.minutes} 分钟。</span>` : ''}</li>`).join('') : '<li>没有未完成项。</li>'}</ul>
      ${historical ? '' : `<form class="stack" data-form="outcome">
        <label>这次结果 <select name="outcome">${allKey ? '<option value="complete">完成</option>' : ''}${done.length || c.progress?.length ? '<option value="partial">部分完成</option>' : ''}<option value="incomplete">未完成</option></select></label>
        <button>保存验收结果</button>
      </form><div class="actions minor">${now() < deadlineOf(c) ? '<button class="quiet" data-action="back-active">返回执行</button>' : ''}<button class="quiet" data-action="cancel">删除愿望</button></div>`}
    </section>`;
  }
  function summary(c) {
    return `<section class="home centered">
      <div class="invitation">
      <div class="duration" aria-hidden="true">24:00:00</div><div class="finish-symbol" aria-hidden="true">✓</div>
      ${baseHeader('已保存验收', outcomes[c.outcome], c.assessment.output)}
      <p class="sub">想开启下一份 24 小时契约吗？</p>
      <button data-action="new">开启下一份</button></div></section>`;
  }
  function expiredDraft() {
    return `<section class="sheet">${baseHeader('本次时间已结束', '愿望还未确认')}
      <p>未确认的愿望没有执行记录。你可以主动开启下一次许愿。</p>
      <button data-action="new">重新许愿</button></section>`;
  }
  function render(force = false) {
    if (blocked) return;
    try { renderScreen(force); }
    catch { recovery(); }
  }
  function renderScreen(force) {
    const c = active();
    const phase = c ? c.outcome ? 'saved' : !c.confirmed && now() >= deadlineOf(c) ? 'expired' : contractPhase(c, now()) : 'home';
    const stage = phase === 'active' ? currentStage(c) : null;
    const key = [phase, stage?.start, stage?.id, c?.paused, phase === 'active' ? eligible(c).length : ''].join('|');
    if (force || key !== renderKey) {
      const habitsOpen = document.querySelector('[data-form="habits"]')?.closest('details').open;
      const timelineOpen = document.querySelector('.timeline-fold')?.open;
      if (phase !== 'active' && phase !== 'draft' && $('checkpoint').open) $('checkpoint').close();
      const screens = { home, assess: assessment, draft: draftScreen, active: execute, review, saved: summary, expired: expiredDraft };
      document.body.dataset.phase = phase;
      if (renderKey && renderKey.split('|')[0] !== phase) window.scrollTo(0, 0);
      $('screen').innerHTML = screens[phase](c);
      if (habitsOpen && phase === 'draft') document.querySelector('[data-form="habits"]').closest('details').open = true;
      if (timelineOpen && phase === 'active') document.querySelector('.timeline-fold').open = true;
      renderKey = key;
    }

    if (phase === 'active') {
      $('countdown').textContent = countdown(c);
      const marker = document.querySelector('.hand');
      const angle = 2 * Math.PI * Math.max(0, (now() - c.start) / DAY);
      marker.setAttribute('cx', 120 + 103 * Math.sin(angle));
      marker.setAttribute('cy', 120 - 103 * Math.cos(angle));
      if (!c.paused) remind(c, stage);
    }
    if (demo) $('demo-clock').textContent = when(now(), { zone });
  }

  function signal(title, body) {
    if (state.sound && audio?.state === 'running') {
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      tone.frequency.value = 560;
      gain.gain.setValueAtTime(.05, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(.001, audio.currentTime + .24);
      tone.connect(gain).connect(audio.destination);
      tone.start();
      tone.stop(audio.currentTime + .25);
    }
    if (state.notify && 'Notification' in window && Notification.permission === 'granted') {
      try { new Notification(title, { body, tag: 'deadline24-stage' }); }
      catch { /* In-page reminders remain available. */ }
    }
  }
  function remind(c, stage) {
    const marker = stage?.start;
    const updated = marker !== previousStage;
    previousStage = marker;
    const ended = eligible(c).filter((entry) => entry.end > c.acknowledged);
    if (ended.length) {
      if (document.querySelector('dialog[open]')) return;
      c.acknowledged = ended.at(-1).end;
      save();
      openTask(ended.at(-1).id, false, ended.at(-1).start, ended.length);
      signal('这一步完成了吗？', titleOf(ended.at(-1)));
    } else if (updated && stage?.kind === 'task') {
      signal('现在开始：' + titleOf(stage), taskById(stage.id, c).output);
    }
  }
  function openTask(id, edit, start, count = 0) {
    const c = active();
    const task = taskById(id);
    const slot = slotFor(c, id, start);
    checkpointId = id;
    checkpointStart = slot?.start;
    const pins = futurePins(task);
    $('checkpoint-content').innerHTML = `
      <h2 id="checkpoint-title">${edit ? '调整这一步' : '这一步完成了吗？'}</h2>
      ${count > 1 ? `<p class="small">${count} 步已到点。先检查最近一步，其他步骤可在完整时间线查看。</p>` : ''}
      <p><strong>${esc(task.name)}</strong></p><p>验收：${esc(task.output)}</p>
      ${slot ? `<p class="small">${range(slot)} · 本段 ${duration(slot)} 分钟</p>` : ''}
      ${edit ? `<form class="stack" data-form="edit"><label>剩余分钟 <input type="number" name="minutes" min="1" max="720" required value="${task.minutes}"></label>
        <label><input type="checkbox" name="split"${task.split ? ' checked' : ''}> 自动分段填入空档</label>
        <label>添加指定段的开始时间 <input type="datetime-local" name="at"></label>
        <label>这段安排多少分钟 <input type="number" name="pinMinutes" min="1" max="720" placeholder="不填则安排整项"></label>
        <p class="small">开始时间留空则不新增。保存后可再添加其他固定时段。勾选自动分段后，未指定的分钟也可以拆开安排。</p>
        <button>${c.confirmed ? '重排剩余任务' : '更新草案'}</button></form>
        ${pins.map((pin) => `<div class="busy-row"><span>${when(pin.at)} · ${pin.minutes} 分钟</span><button class="quiet" data-action="remove-pin" data-at="${pin.at}">移除指定</button></div>`).join('')}
        ${task.optional ? '<button class="quiet" data-action="remove-task">删除选做项</button>' : ''}`
        : `<form class="stack" data-form="done"><label>产出记录（选填） <input name="note" maxlength="180" placeholder="例如：结果已保存"></label><button>${slot && duration(slot) < task.minutes ? '记录本段完成' : '记录完成'}</button></form>
          <button class="quiet" data-action="edit" data-id="${id}" data-start="${slot?.start ?? ''}">没做完 / 调整</button>`}
      <form method="dialog"><button class="quiet">关闭</button></form>`;
    if (!$('checkpoint').open) $('checkpoint').showModal();
  }
  function history() {
    $('history-list').innerHTML = state.history.length ? state.history.map((c, index) => `<details class="fold">
      <summary>${esc(c.wish)} · ${outcomes[c.outcome]}</summary>${review(c, true)}<button class="quiet" data-action="remove-history" data-index="${index}">删除记录</button></details>`).join('')
      : '<p class="small">这里会保存这台设备上的验收结果。</p>';
    if (!$('history').open) $('history').showModal();
  }
  function changePlan(c) {
    replan(c);
    save(c.plan.unscheduled.length ? '已更新。请查看排不下的任务。' : '已更新。截止时间没有变化。');
    render(true);
  }
  function ensureEditable(c) {
    if (now() >= deadlineOf(c) || c.phase === 'review' || c.outcome) throw new Error('契约已进入验收，不能再调整时间。');
  }
  function slotFor(c, id, start) {
    const slots = c.plan.slots.filter((entry) => entry.id === id);
    return start == null || start === '' ? slots[0] : slots.find((entry) => entry.start === Number(start));
  }
  function saveTaskSchedule(c, task, edited, at, block) {
    if (edited.pins.reduce((sum, pin) => sum + pin.minutes, 0) > edited.minutes) {
      throw new Error('指定分钟数超过此任务的剩余时间。请缩短本段或移除已有指定。');
    }
    if (at !== null) {
      const preview = planContract({ ...c, tasks: c.tasks.map((item) => item === task ? edited : item) }, { now: now() });
      const issue = preview.pinIssues.find((item) => item.id === task.id && item.at === at);
      if (issue) throw new Error(issue.reason + '。请换一个空闲钟点，或调整前置任务。');
      const otherIssue = preview.pinIssues.find((item) => !c.plan.pinIssues?.some((old) =>
        old.id === item.id && old.at === item.at && old.reason === item.reason));
      if (otherIssue) throw new Error('这个改动会影响已固定的「' + taskById(otherIssue.id, c).name + '」。请换一个空档。');
      if (!preview.slots.some((slot) => slot.id === task.id && slot.start === at && duration(slot) === block)) {
        throw new Error('这段时间未能排入。请换一个空闲钟点。');
      }
    }
    Object.assign(task, edited);
    $('checkpoint').close();
    changePlan(c);
  }
  const forms = {
    wish(form) { newWish(form.wish.value.trim()); },
    clarify(form, c) {
      ensureEditable(c);
      const answer = form.answer.value.trim();
      if (!answer) throw new Error('请先写明你的答案。');
      assertNoCredential(answer);
      c.assessmentAnswer = answer;
      if (c.assessment.source === 'model') { requestDraft(c); return; }
      applyExample(c);
      save(); render(true);
    },
    criterion(form, c) {
      ensureEditable(c);
      const value = form.value.value.trim();
      if (!value) throw new Error('请填写可核对的条件。');
      assertNoCredential(value);
      const a = c.assessment;
      a.deliverables[Number(form.namedItem('item').value)].criteria[Number(form.criterion.value)] = value;
      c.assessment = { ...toAssessment(a), source: a.source };
      save(); render(true);
    },
    habits(form, c) {
      ensureEditable(c);
      const habits = { sleep: form.sleep.value, wake: form.wake.value,
        meals: [form.morning.value, form.midday.value, form.evening.value] };
      const holds = protectTime({ ...c, habits });
      Object.assign(c, { habits, holds });
      changePlan(c);
    },
    busy(form, c) {
      ensureEditable(c);
      const start = wallTime(form.start.value, c.zone);
      const end = wallTime(form.end.value, c.zone);
      if (!(end > start && end > c.start && start < deadlineOf(c))) throw new Error('请输入和本次 24 小时有交集的一段时间。');
      c.busy.push({ kind: 'busy', start, end });
      c.holds = protectTime(c); changePlan(c);
    },
    edit(form, c) {
      ensureEditable(c);
      const task = taskById(checkpointId);
      const at = form.at.value ? wallTime(form.at.value, c.zone) : null;
      if (at !== null && (!Number.isFinite(at) || at < Math.ceil(now() / MIN) * MIN || at >= deadlineOf(c))) {
        throw new Error('请选一个可用的未来钟点，且在原截止之前。');
      }
      const minutes = form.minutes.valueAsNumber;
      const block = form.pinMinutes.value === '' ? minutes : form.pinMinutes.valueAsNumber;
      if (at === null && form.pinMinutes.value !== '') throw new Error('请为指定分钟数填写开始时间。');
      const pins = futurePins(task);
      if (at !== null) pins.push({ at, minutes: block });
      saveTaskSchedule(c, task, { ...task, minutes, at: null, split: form.split.checked, pins }, at, block);
    },
    place(form, c) {
      ensureEditable(c);
      const task = taskById(form.task.value, c);
      const slot = placement.slot;
      if (c.records[task.id] || (slot && slot.start < now())) throw new Error('这段已开始，请从当前任务调整。');
      const at = wallTime(form.at.value, c.zone);
      const minutes = form.minutes.valueAsNumber;
      const window = placement.windows[Number(form.window.value)];
      if (!(at >= Math.max(window.start, Math.ceil(now() / MIN) * MIN) && at + minutes * MIN <= window.end)) {
        throw new Error('开始时间和分钟数超出了所选空档。');
      }
      const pins = futurePins(task).filter((pin) => pin.at !== slot?.start);
      pins.push({ at, minutes });
      saveTaskSchedule(c, task, { ...task, at: null, pins }, at, minutes);
    },
    done(form, c) {
      ensureEditable(c);
      const task = taskById(checkpointId);
      const slot = slotFor(c, task.id, checkpointStart);
      if (!slot || now() < slot.start) throw new Error('这一步尚未开始。');
      if (task.requires.some((id) => !c.records[id])) throw new Error('请先检查前置步骤是否完成。');
      assertNoCredential(form.note.value);
      const record = { at: now(), start: slot.start, end: Math.min(now(), slot.end), note: form.note.value.trim() };
      const minutes = duration(slot);
      if (minutes < task.minutes) {
        (c.progress ??= []).push({ ...record, id: task.id, minutes });
        task.minutes -= minutes;
        task.pins = (task.pins ?? []).filter((pin) => pin.at !== slot.start);
      } else {
        if (partialMinutes(c, task.id)) record.minutes = minutes;
        c.records[task.id] = record;
      }
      $('checkpoint').close();
      changePlan(c);
    },
    outcome(form, c) {
      c.outcome = form.outcome.value;
      c.finishedAt = now();
      state.history.unshift(structuredClone(c));
      save(); render(true);
    },
  };
  const actions = {
    history,
    idea(button) { fillWish(ideas[button.dataset.index][1]); },
    settings() {
      $('sound').checked = state.sound;
      updateNotifications();
      $('preferences').showModal();
      DeadlineAI.discover();
    },
    'retry-ai'(button, c) {
      ensureEditable(c);
      if (!DeadlineAI.enabled()) throw new Error('请先在设置启用 AI，或选择改用示例。');
      requestDraft(c);
    },
    'use-example'(button, c) {
      ensureEditable(c);
      applyExample(c); save(); render(true);
    },
    draft(button, c) {
      ensureEditable(c);
      c.tasks = structuredClone(c.assessment.tasks);
      c.holds = protectTime(c);
      c.phase = 'draft';
      replan(c, true); save(); render(true);
    },
    confirm(button, c) {
      ensureEditable(c);
      replan(c, true);
      if (c.plan.unscheduled.some((id) => taskById(id).key) &&
          !window.confirm('有关键产出排不下。仍要确认这份有风险的契约吗？')) { render(true); return; }
      c.phase = 'active'; c.confirmed = true;
      save(); render(true); window.scrollTo(0, 0);
    },
    'remove-busy'(button, c) {
      ensureEditable(c);
      c.busy.splice(Number(button.dataset.index), 1);
      c.holds = protectTime(c); changePlan(c);
    },
    edit(button) { openTask(button.dataset.id, true, button.dataset.start); },
    'place-gap'(button, c) { openPlacement(c, { at: Number(button.dataset.start) }); },
    'move-slot'(button, c) { openPlacement(c, { slot: slotFor(c, button.dataset.id, button.dataset.start) }); },
    check(button) { openTask(button.dataset.id, false, button.dataset.start); },
    'remove-pin'(button, c) {
      ensureEditable(c);
      const task = taskById(checkpointId);
      task.pins = futurePins(task).filter((pin) => pin.at !== Number(button.dataset.at));
      task.at = null;
      $('checkpoint').close(); changePlan(c);
    },
    'remove-task'(button, c) {
      ensureEditable(c);
      const task = taskById(checkpointId);
      if (!task.optional || c.tasks.some((entry) => entry.requires.includes(task.id))) return;
      if (partialMinutes(c, task.id)) throw new Error('此任务已有分段记录，暂不能删除。');
      c.tasks = c.tasks.filter(({ id }) => id !== task.id);
      $('checkpoint').close(); changePlan(c);
    },
    pause(button, c) { c.paused = !c.paused; save(); render(true); },
    review(button, c) { c.phase = 'review'; save(); render(true); window.scrollTo(0, 0); },
    'back-active'(button, c) {
      if (now() < deadlineOf(c)) c.phase = 'active';
      save(); render(true);
    },
    new() { state.active = null; save(); render(true); window.scrollTo(0, 0); },
    cancel(button, c) {
      if (!window.confirm(c.confirmed ? '确认取消或删除这份愿望？' : '确认放弃这次许愿？')) return;
      if (c.confirmed && now() < deadlineOf(c) && c.phase !== 'review') {
        state.history.unshift({ ...c, outcome: 'cancelled', finishedAt: now() });
      }
      if (evaluating === c) DeadlineAI.cancel();
      actions.new();
      if (!c.confirmed) fillWish(c.wish);
    },
    'remove-history'(button) {
      if (!window.confirm('确认删除这条本机历史？')) return;
      const [removed] = state.history.splice(Number(button.dataset.index), 1);
      if (active()?.outcome && JSON.stringify(active()) === JSON.stringify(removed)) state.active = null;
      save(); history(); render(true);
    },
  };
  function safely(action) {
    try { action(); }
    catch (error) {
      const modal = document.querySelector('dialog[open]');
      if (modal) {
        let warning = modal.querySelector('.inline-error');
        if (!warning) {
          warning = document.createElement('p');
          warning.className = 'inline-error';
          warning.setAttribute('role', 'alert');
          modal.prepend(warning);
        }
        warning.textContent = error.message;
      } else feedback(error.message, true);
    }
  }
  $('checkpoint').addEventListener('close', () => $('checkpoint').querySelector('.inline-error')?.remove());
  $('checkpoint').addEventListener('change', (event) => {
    const form = event.target.form;
    if (form?.dataset.form !== 'place' || !['window', 'task'].includes(event.target.name)) return;
    const fields = form.elements;
    const window = placement.windows[Number(fields.window.value)];
    if (event.target.name === 'window') fields.at.value = localValue(window.start, active().zone);
    if (!placement.slot) {
      const task = taskById(fields.task.value);
      const reserved = futurePins(task).reduce((sum, pin) => sum + pin.minutes, 0);
      fields.minutes.value = Math.max(1, Math.min(30, task.minutes - reserved, Math.floor((window.end - window.start) / MIN)));
    }
  });
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (button && !blocked) safely(() => {
      if (!Object.hasOwn(actions, button.dataset.action)) throw new Error('未知操作，请刷新页面。');
      actions[button.dataset.action](button, active());
    });
  });
  document.addEventListener('submit', (event) => {
    const form = event.target;
    if (!form.dataset.form) return;
    event.preventDefault();
    if (!blocked) safely(() => {
      if (!Object.hasOwn(forms, form.dataset.form)) throw new Error('未知表单，请刷新页面。');
      forms[form.dataset.form](form.elements, active());
    });
  });
  $('sound').addEventListener('change', async (event) => {
    state.sound = event.target.checked;
    if (state.sound && 'AudioContext' in window) {
      try { audio ??= new AudioContext(); await audio.resume(); } catch { /* Optional sound. */ }
    }
    save();
  });
  document.addEventListener('pointerdown', () => {
    if (state.sound && !audio && 'AudioContext' in window) {
      try { audio = new AudioContext(); audio.resume().catch(() => {}); } catch { /* Optional sound. */ }
    }
  });
  function updateNotifications() {
    const button = $('notifications');
    const supported = 'Notification' in window && typeof Notification.requestPermission === 'function';
    const permission = supported ? Notification.permission : 'unavailable';
    button.disabled = !supported || permission === 'denied';
    button.textContent = !supported ? '此浏览器不支持通知' :
      permission === 'denied' ? '通知已被浏览器阻止' :
      permission === 'granted' ? (state.notify ? '关闭浏览器通知' : '开启浏览器通知（已授权）') : '允许浏览器通知';
    $('notification-help').textContent = (permission === 'denied' ? '如需开启，请先在浏览器的网站权限中允许通知。' : '') +
      '提醒依赖页面运行。关闭页面后不会继续发送提醒。';
  }
  $('notifications').addEventListener('click', async () => {
    $('notifications').disabled = true;
    try {
      state.notify = Notification.permission === 'granted' ? !state.notify :
        await Notification.requestPermission() === 'granted';
    } catch { state.notify = false; }
    save();
    updateNotifications();
  });
  if (demo) {
    $('demo').hidden = false;
    $('demo').innerHTML = '<span>演示时钟 <time id="demo-clock"></time></span><button id="demo-jump" class="quiet">下一节点</button><button id="demo-end" class="quiet">到期</button>';
    $('demo-jump').addEventListener('click', () => {
      const c = active();
      if (c?.confirmed) state.clock = currentStage(c)?.end ?? deadlineOf(c);
      else state.clock += 30 * MIN;
      save(); render(true);
    });
    $('demo-end').addEventListener('click', () => {
      if (active()) { state.clock = deadlineOf(active()); save(); render(true); }
    });
    window.deadlineDemo = { setClock(at) {
      if (!Number.isFinite(at) || at < now()) throw new Error('演示时间只能向前。');
      state.clock = at; save(); render(true);
    } };
  }
  feedback();
  if (blocked) { recovery(); return; }
  render();
  setInterval(() => render(), 500);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
})();
