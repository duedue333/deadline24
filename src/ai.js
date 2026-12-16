(() => {
  'use strict';
  const get = (id) => document.getElementById(id);
  const form = get('ai-connect');
  const modes = get('ai-modes');
  const own = modes.querySelector('[value="own"]');
  const example = modes.querySelector('[value="example"]');
  let session;
  let request;
  let loaded = false;
  const direct = location.protocol === 'file:' ||
    (location.protocol === 'https:' && location.hostname.endsWith('.github.io'));
  const messages = {
    invalid_key: 'DeepSeek 拒绝了 Key。请检查是否使用了 DeepSeek 开放平台的 API Key。',
    quota: 'DeepSeek 余额不足。请查看 DeepSeek 开放平台。',
    permission: 'DeepSeek 拒绝访问，请检查 Key 和模型权限。',
    timeout: 'DeepSeek 响应超时。可以重试或改用示例。',
    provider_rate: 'DeepSeek 当前限流，请稍后重试。',
    site_rate: '本站请求过于频繁，请稍后再试。',
    invalid_draft: '模型没有返回符合要求的交付草案。可以重试或改用示例。',
    credential_in_wish: '请从愿望或回答中移除 Key，只在设置里输入。',
    provider: '暂时无法取得 DeepSeek 响应。可以重试或改用示例。',
  };
  function update(message) {
    get('ai-status').textContent = message ?? (session ? '本次会话已启用 · DeepSeek'
      : '示例模式（无需 Key） · 示例，不是实时 AI');
    form.hidden = !own.checked || Boolean(session);
    get('ai-clear').hidden = !session && !own.checked;
  }
  function clear() {
    request?.abort();
    session = undefined;
    form.elements.credential.value = '';
    example.checked = true;
    update();
  }
  async function discover() {
    if (direct) {
      if (loaded) return;
      get('ai-disclosure').textContent = '浏览器将直接向 DeepSeek 发送你的 Key、愿望、补充回答和可用时间。调用会消耗你的额度。Key 仅保留在当前页面内存中，刷新即清除。请只在可信设备上使用。';
      form.elements.model.replaceChildren(...DeadlineDeepSeek.models.map(model => new Option(model, model)));
      modes.hidden = false;
      loaded = true;
      return;
    }
    if (loaded || (location.protocol !== 'https:' && !/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(location.origin))) return;
    try {
      const response = await fetch('./api/ai-config', { signal: AbortSignal.timeout(2500), cache: 'no-store', redirect: 'error' });
      if (!response.ok) return;
      const data = await response.json();
      if (data.provider !== 'deepseek' || !data.models?.length) return;
      form.elements.model.replaceChildren(...data.models.map((model) => new Option(model, model)));
      loaded = true;
      modes.hidden = false;
    } catch { /* 静态版本继续使用示例。 */ }
  }
  modes.addEventListener('change', () => { if (example.checked) clear(); else update(); });
  get('ai-clear').addEventListener('click', clear);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const key = form.elements.credential.value.trim();
    if (!/^[A-Za-z0-9._-]{8,192}$/.test(key)) {
      update('请在掩码输入框填写 DeepSeek API Key。');
      return;
    }
    session = { key, model: form.elements.model.value };
    form.elements.credential.value = '';
    update();
  });
  window.addEventListener('pagehide', clear);
  async function assess(context) {
    if (!session) throw new Error('请先在设置中启用 AI，或选择使用示例。');
    const { key, model } = session;
    const controller = new AbortController();
    const timeout = AbortSignal.timeout(25000);
    request = controller;
    try {
      const response = await fetch(direct ? 'https://api.deepseek.com/chat/completions' : './api/assess-wish', {
        credentials: 'omit', referrerPolicy: 'no-referrer', method: 'POST', redirect: 'error',
        signal: AbortSignal.any([controller.signal, timeout]), cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: direct ? DeadlineDeepSeek.payload({ ...context, model }) : JSON.stringify({ ...context, model }),
      }).catch((error) => {
        throw new Error(error.name === 'TimeoutError' ? messages.timeout :
          controller.signal.aborted ? 'AI 接入已断开。可以重新启用或使用示例。' : messages.provider);
      });
      const result = await response.json().catch(() => ({}));
      if (timeout.aborted) throw new Error(messages.timeout);
      if (controller.signal.aborted) throw new Error('请求已中断，请重试。');
      if (direct) {
        const codes = { 401: 'invalid_key', 402: 'quota', 403: 'permission', 429: 'provider_rate' };
        if (!response.ok) throw new Error(messages[codes[response.status]] ?? messages.provider);
        try {
          const choice = result.choices[0];
          if (choice.finish_reason !== 'stop' || choice.message.content.includes(key)) throw new Error();
          const draft = DeadlineAssessment.normalizeDraft(JSON.parse(choice.message.content), { answered: Boolean(context.answer) });
          if (JSON.stringify(draft).includes(key)) throw new Error();
          return draft;
        } catch { throw new Error(messages.invalid_draft); }
      }
      if (!response.ok || !result.draft) throw new Error(messages[result.code] ?? messages.provider);
      return result.draft;
    } finally {
      if (request === controller) request = undefined;
    }
  }
  globalThis.DeadlineAI = { discover, assess, cancel: () => request?.abort(), enabled: () => Boolean(session),
    containsCredential: (value) => (session && value.includes(session.key)) || /\bsk-[A-Za-z0-9_-]{12,}/.test(value) };
})();
