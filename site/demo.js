(() => {
  const byId = (id) => document.getElementById(id);
  const replay = byId('replay');
  const controls = [...document.querySelectorAll('[data-attempt]')];
  const labels = [...document.querySelectorAll('[data-zh]')].map((el) => [el, el.textContent]);
  const title = document.title;
  let zh = new URL(location.href).searchParams.get('lang') === 'zh';
  let resetTimer;

  function local(en, cn) {
    return zh ? cn : en;
  }

  // The two fixed outcomes mirror eval-02-deterministic-gate. The browser runs no shell commands.
  function display(step) {
    const fixed = step === 'after';
    replay.dataset.state = step;
    for (const el of controls) el.setAttribute('aria-pressed', String(el.dataset.attempt === step));
    byId('value').textContent = fixed ? '42' : '0';
    replay.querySelector('.sign').textContent = fixed ? '+' : '−';
    byId('exit').textContent = fixed ? 'exit 0' : 'exit 1';
    byId('seal-icon').setAttribute('href', fixed ? '#check' : '#cross');
    byId('outcome').textContent = fixed ? local('Check passed', '实测通过') : local('Handoff blocked', '交接已暂停');
    byId('result').textContent = fixed ? local('1 test record saved', '已留下 1 条实测记录') : local('The value must be 42.', '文件中的值应为 42。');
    byId('advance').querySelector('span').textContent = fixed ? local('Replay', '重新回放') : local('Apply fix', '查看修复');
    byId('advance-icon').setAttribute('href', fixed ? '#restart' : '#arrow');
  }

  function language() {
    document.documentElement.lang = zh ? 'zh-CN' : 'en';
    document.title = local(title, 'Kite · 在 Windows 和 Mac 上测试 Claude Code 与 Codex 的改动');
    const alternate = document.querySelector('link[hreflang="' + document.documentElement.lang + '"]');
    const canonical = document.querySelector('link[rel="canonical"]');
    if (canonical && alternate) canonical.href = alternate.href;
    for (const [el, en] of labels) el.textContent = local(en, el.dataset.zh);
    replay.querySelector('.switch').setAttribute('aria-label', local('Handoff attempts', '切换交接记录'));
    byId('language').lang = zh ? 'en' : 'zh-CN';
    byId('copy-icon-use').setAttribute('href', '#copy-icon');
    display(replay.dataset.state);
  }

  byId('language').addEventListener('click', () => {
    zh = !zh;
    language();
    const url = new URL(location.href);
    if (zh) url.searchParams.set('lang', 'zh');
    else url.searchParams.delete('lang');
    if (url.protocol.startsWith('http')) history.replaceState(null, '', url);
  });
  for (const el of controls) el.addEventListener('click', () => display(el.dataset.attempt));
  byId('advance').addEventListener('click', () => display(replay.dataset.state === 'before' ? 'after' : 'before'));

  byId('copy').addEventListener('click', async () => {
    const text = byId('commands');
    const label = byId('copy').querySelector('span');
    const icon = byId('copy-icon-use');
    clearTimeout(resetTimer);
    try {
      await navigator.clipboard.writeText(text.textContent);
      icon.setAttribute('href', '#check');
      label.textContent = local('Copied', '已复制');
    } catch {
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.selectAllChildren(text);
      icon.setAttribute('href', '#copy-icon');
      label.textContent = local('Selected · Copy now', '已选中，请复制');
    }
    resetTimer = setTimeout(() => {
      label.textContent = local('Copy commands', '复制命令');
      icon.setAttribute('href', '#copy-icon');
    }, 2600);
  });

  language();
  document.documentElement.classList.add('js');
})();
