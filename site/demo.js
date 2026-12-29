(() => {
  const byId = (id) => document.getElementById(id);
  const replay = byId('replay');
  const controls = [...document.querySelectorAll('[data-attempt]')];
  const labels = [...document.querySelectorAll('[data-zh]')].map(el => [el, el.dataset.en ?? el.textContent]);
  const metadata = [...document.querySelectorAll('meta[data-zh-content]')].map(el => [el, el.dataset.enContent ?? el.content]);
  const canonical = document.querySelector('link[rel="canonical"]');
  const shareUrl = byId('share-url');
  const toggle = byId('language');
  const requested = new URL(location.href).searchParams.get('lang');
  let zh = requested === 'zh' || (requested !== 'en' && document.documentElement.lang === 'zh-CN');

  function local(en, cn) {
    return zh ? cn : en;
  }

  // The two fixed outcomes mirror eval-02-deterministic-gate. The browser runs no shell commands.
  function display(step) {
    const fixed = step === 'after';
    replay.dataset.state = step;
    resetShare();
    // Only the public language and one fixed replay state are shareable.
    shareUrl.hidden = true;
    shareUrl.textContent = canonical.href + (fixed ? '#after' : '');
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
    const alternate = document.querySelector('link[hreflang="' + document.documentElement.lang + '"]');
    canonical.href = alternate.href;
    for (const [el, en] of metadata) el.content = local(en, el.dataset.zhContent);
    for (const [el, en] of labels) el.textContent = local(en, el.dataset.zh);
    replay.querySelector('.switch').setAttribute('aria-label', local('Handoff attempts', '切换交接记录'));
    document.querySelector('footer nav').setAttribute('aria-label', local('Project', '项目'));
    document.querySelector('.brand').href = local('./', './zh.html');
    toggle.lang = zh ? 'en' : 'zh-CN';
    toggle.href = local('./zh.html', './');
    resetCommands();
    resetPractice();
    preview();
    display(replay.dataset.state);
  }

  toggle.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    const url = new URL(location.href);
    url.pathname = toggle.pathname;
    url.searchParams.delete('lang');
    if (url.protocol.startsWith('http')) history.replaceState(null, '', url);
    zh = !zh;
    language();
  });
  for (const el of controls) el.addEventListener('click', () => display(el.dataset.attempt));
  byId('advance').addEventListener('click', () => display(replay.dataset.state === 'before' ? 'after' : 'before'));

  // Copy only on a click. If permission is unavailable, leave the visible text selected.
  function wireCopy(button, source) {
    const icon = button.querySelector('use');
    const label = button.querySelector('span');
    const english = label.dataset.en ?? label.textContent;
    let timer;
    function reset() {
      clearTimeout(timer);
      icon.setAttribute('href', '#copy-icon');
      label.textContent = local(english, label.dataset.zh);
    }
    button.addEventListener('click', async () => {
      reset();
      const text = source.textContent;
      try {
        await navigator.clipboard.writeText(text);
        if (text !== source.textContent) return;
        icon.setAttribute('href', '#check');
        label.textContent = local('Copied', '已复制');
      } catch {
        if (text !== source.textContent) return;
        source.hidden = false;
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.selectAllChildren(source);
        label.textContent = local('Selected · Copy now', '已选中，请复制');
      }
      timer = setTimeout(reset, 2600);
    });
    return reset;
  }

  const resetShare = wireCopy(byId('share'), shareUrl);
  const resetCommands = wireCopy(byId('copy'), byId('commands'));
  const resetPractice = wireCopy(byId('practice-copy'), byId('practice-clone'));
  const editor = byId('check-input');
  const stack = byId('check-stack');
  const timeout = byId('check-limit');
  const output = byId('check-output');
  const copy = byId('check-copy');
  const save = byId('check-save');
  const resetPreview = wireCopy(copy, output);

  // Only local, editable examples. Never load shell commands from a shared URL.
  const drafts = new Map([
    ['pnpm', JSON.parse(output.textContent).commands.join('\n')],
    ['npm', 'npm test'],
    ['python', 'python -m pytest -q'],
    ['go', 'go test ./...'],
    ['rust', 'cargo test'],
    ['dotnet', 'dotnet test'],
    ['custom', ''],
  ]);
  function preview() {
    resetPreview();
    const commands = editor.value.split('\n').map((line) => line.trim()).filter(Boolean);
    const valid = commands.length > 0 && !editor.value.includes('\0');
    editor.setAttribute('aria-invalid', String(!valid));
    copy.disabled = save.disabled = !valid;
    output.replaceChildren();
    const note = byId('check-note');
    if (!valid) {
      note.textContent = commands.length === 0
        ? local('Enter a command to generate JSON.', '请输入一条命令来生成 JSON。')
        : local('Remove the null character.', '请移除空字符。');
      return;
    }
    note.textContent = local('Preview only · Not run', '仅预览 · 未执行');
    const json = JSON.stringify({ commands, timeoutMs: Number(timeout.value) }, null, 2);
    // Highlight only complete lines, without parsing any user input as markup.
    for (const line of json.split('\n')) {
      const node = document.createElement(line.startsWith('    ') ? 'b' : 'span');
      node.textContent = line + '\n';
      output.append(node);
    }
  }

  stack.addEventListener('change', () => {
    editor.value = drafts.get(stack.value);
    preview();
  });
  editor.addEventListener('input', () => {
    drafts.set(stack.value, editor.value);
    preview();
  });
  timeout.addEventListener('change', preview);
  save.addEventListener('click', () => {
    const file = new Blob([output.textContent], { type: 'application/json;charset=utf-8' });
    const link = document.createElement('a');
    link.download = 'verify.json';
    link.href = URL.createObjectURL(file);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  });

  editor.value = drafts.get(stack.value);
  document.querySelector('.check-editor').hidden = false;
  document.querySelector('.check-actions').hidden = false;

  if (location.hash === '#after') replay.dataset.state = 'after';
  language();
  document.documentElement.classList.add('js');
})();
