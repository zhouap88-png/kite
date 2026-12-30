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
    byId('ollama-guide').href = local('./ollama.html', './ollama-zh.html');
    toggle.lang = zh ? 'en' : 'zh-CN';
    toggle.href = local('./zh.html', './');
    resetCommands();
    resetPractice();
    renderIntegrity();
    showPackage();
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
  const renderIntegrity = setupIntegrity();

  function setupIntegrity() {
    // The previous HTML may still be cached during a Pages deployment.
    if (!byId('integrity')) return () => {};
    const picker = byId('integrity-file');
    const button = byId('integrity-pick');
    const result = byId('integrity-result');
    const downloads = new Map();
    for (const anchor of document.querySelectorAll('a[data-sha256]')) {
      const name = anchor.pathname.split('/').pop();
      downloads.set(name, { bytes: Number(anchor.dataset.bytes), hash: anchor.dataset.sha256 });
    }

    let current = 0;
    let message = ['', ''];
    function render() { result.textContent = local(...message); }
    function show(state, en, cn) {
      result.dataset.state = state;
      button.disabled = state === 'reading';
      message = [en, cn];
      render();
    }
    function mismatch() {
      show('mismatch', 'File does not match. Do not open it. Download the release again.',
        '文件与发布记录不符。请勿打开，请从发布页重新下载。');
    }
    function unavailable() {
      show('error', 'Could not check this file. Use the SHA-256 checksums to compare it manually.',
        '无法在浏览器中核对。请打开「文件校验值」手动比对。');
    }
    button.addEventListener('click', () => {
      show('idle', '', '');
      picker.click();
    });
    picker.addEventListener('change', async () => {
      const file = picker.files[0];
      if (!file) return;
      picker.value = '';
      const id = ++current;
      // Browsers may number duplicate downloads. Reject unrelated files and
      // check the declared byte count before allocating a buffer for Web Crypto.
      const name = file.name.replace(/ \(\d+\)(?=\.[^.]+$)/, '');
      const asset = downloads.get(name);
      if (!asset) {
        return show('unknown', 'Choose a file from this release with its original name.',
          '请选择本次发布的文件，并保留下载时的文件名。');
      }
      if (file.size !== asset.bytes) return mismatch();
      if (!window.crypto?.subtle) return unavailable();
      show('reading', 'Checking SHA-256 on this device…', '正在本机核对 SHA-256…');
      try {
        const bytes = await file.arrayBuffer();
        if (id !== current) return;
        if (bytes.byteLength !== asset.bytes) return mismatch();
        const digest = await window.crypto.subtle.digest('SHA-256', bytes);
        if (id !== current) return;
        const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
        if (hash !== asset.hash) return mismatch();
        show('match', 'SHA-256 matches · ' + name, 'SHA-256 一致 · ' + name);
      } catch {
        if (id === current) unavailable();
      }
    });
    byId('integrity').hidden = false;
    return render;
  }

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
    ['package', ''],
    ['custom', ''],
  ]);
  // Never interpolate file contents into a command. Offer only names from these lists.
  const managers = ['npm', 'pnpm', 'yarn', 'bun'];
  const commonChecks = ['typecheck', 'type-check', 'check:types', 'lint', 'test', 'test:unit',
    'test:ci', 'test:integration', 'test:e2e', 'check'];
  const fileInput = byId('package-file');
  const manager = byId('package-manager');
  const suggestions = byId('package-options');
  const chooseButton = byId('package-pick');
  let scripts = [];
  let readId = 0;
  let message = ['Choose a local package.json.', '请选择本地的 package.json。'];

  function labelPicker() {
    chooseButton.querySelector('span').textContent = scripts.length || drafts.get('package')
      ? local('Choose a file and reset My scripts', '另选文件并重置脚本草稿')
      : local('Find scripts in package.json', '从 package.json 选脚本');
  }

  function showPackage() {
    const active = stack.value === 'package';
    byId('package-panel').hidden = !active;
    byId('package-tools').hidden = !scripts.length;
    labelPicker();
    suggestions.replaceChildren();
    if (!active) return;
    const note = byId('package-note');
    if (!scripts.length) {
      note.textContent = local(...message);
      return;
    }
    const runner = managers.find(name => name === manager.value);
    if (!runner) {
      note.textContent = local('Choose the package manager your project uses.', '请先选择项目使用的包管理器。');
      return;
    }
    note.textContent = local(
      'Add checks in order. Select a script again to remove it. Changing managers leaves added commands unchanged.',
      '按顺序选择脚本，再点一次移除。切换包管理器不会修改已添加的命令。');
    for (const name of scripts) {
      const button = document.createElement('button');
      button.type = 'button';
      button.value = runner + ' run ' + name;
      button.addEventListener('click', () => {
        if (button.getAttribute('aria-pressed') === 'true') {
          editor.value = editor.value.split('\n').filter(line => line.trim() !== button.value).join('\n');
        } else {
          editor.value += (editor.value && !editor.value.endsWith('\n') ? '\n' : '') + button.value;
        }
        editor.dispatchEvent(new Event('input'));
      });
      suggestions.append(button);
    }
    updateButtons();
  }

  function updateButtons() {
    const chosen = new Set(editor.value.split('\n').map(line => line.trim()));
    for (const button of suggestions.children) {
      const pressed = chosen.has(button.value);
      button.setAttribute('aria-pressed', String(pressed));
      button.setAttribute('aria-label', button.value);
      button.textContent = (pressed ? '− ' : '+ ') + button.value;
    }
  }

  chooseButton.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    if (!file) return;
    fileInput.value = '';
    const id = ++readId;
    scripts = [];
    manager.value = '';
    drafts.set('package', '');
    message = ['Reading the script names…', '正在读取脚本名…'];
    stack.value = 'package';
    stack.dispatchEvent(new Event('change'));
    if (file.name !== 'package.json' || file.size > 512 * 1024) {
      message = ['Choose package.json, at most 512 KiB.', '请选择不超过 512 KiB 的 package.json。'];
    } else {
      try {
        const text = await file.text();
        if (id !== readId) return;
        const pkg = JSON.parse(text.replace(/^\uFEFF/, ''));
        const values = pkg?.scripts;
        scripts = commonChecks.filter(name => {
          const value = values?.[name];
          return typeof value === 'string' && value.trim() && !/no test specified/i.test(value);
        });
        const declared = typeof pkg?.packageManager === 'string' ? pkg.packageManager.split('@')[0] : '';
        manager.value = managers.includes(declared) ? declared : '';
        message = ['No common check scripts found. Enter commands below.', '未找到常用检查脚本，可在下方手动输入命令。'];
      } catch {
        if (id !== readId) return;
        message = ['Could not read this JSON file. Review it and try again.', '无法读取此 JSON 文件，请检查后重试。'];
      }
    }
    showPackage();
  });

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
    showPackage();
    preview();
  });
  editor.addEventListener('input', () => {
    drafts.set(stack.value, editor.value);
    if (stack.value === 'package') labelPicker();
    updateButtons();
    preview();
  });
  manager.addEventListener('change', showPackage);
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
