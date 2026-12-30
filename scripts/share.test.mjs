import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const { JSDOM } = createRequire(new URL('../packages/desktop/package.json', import.meta.url))('jsdom');
const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const base = 'https://zhouap88-png.github.io/kite/';
function open(t, suffix, run = true) {
  const dom = new JSDOM(read(suffix.startsWith('zh.html') ? 'site/zh.html' : 'site/index.html'), {
    url: base + suffix, runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  const window = dom.window;
  if (run) window.eval(read('site/demo.js'));
  return { window, find: selector => window.document.querySelector(selector) };
}

test('the header icon stays sized in browsers that reject selector lists inside :not()', t => {
  const { window, find } = open(t, '', false);
  const page = window.document;
  const style = page.createElement('style');
  // Edge 86 drops the entire rule, leaving a 300 by 150 SVG in the navigation.
  style.textContent = read('site/style.css').replace(/[^{}]*:not\([^)]*,[^)]*\)[^{}]*\{[^{}]*\}/g, '');
  page.head.append(style);
  const icon = window.getComputedStyle(find('header .star svg'));
  assert.equal(icon.width, '1.16em');
  assert.equal(icon.height, '1.16em');
  assert.notEqual(window.getComputedStyle(find('.wind')).width, icon.width);
});

test('link previews and readers without JavaScript see Chinese text, downloads and outcomes', t => {
  const { find, window } = open(t, 'zh.html', false);
  assert.equal(window.document.documentElement.lang, 'zh-CN');
  assert.match(window.document.title, /测试.*可选.*Claude Code.*Codex/);
  assert.match(find('meta[name=description]').content, /交接/);
  assert.match(find('h1').textContent, /AI 说改好了，测试跑过吗/);
  assert.match(find('#replay').textContent, /交接已暂停/);
  assert.match(find('noscript').textContent, /exit 0.*评审/);
  assert.match(find('#downloads').textContent, /未签名/);
  assert.match(find('.quick-options').textContent, /核对源码/);
  assert.equal(find('#language').href, base);
  assert.equal(find('#language').textContent, 'English');
  assert.equal(find('link[rel=canonical]').href, base + 'zh.html');
  const meta = k => find('meta[property="og:' + k + '"]').content;
  assert.equal(meta('url'), base + 'zh.html');
  assert.equal(meta('locale'), 'zh_CN');
  assert.match(meta('title'), /测试/);
  assert.match(meta('description'), /Claude Code.*Codex/);
  assert.match(meta('image:alt'), /命令|检查/);
  assert.match(meta('image:alt'), /内置运行时.*42.*exit 0/);
  const english = read('site/index.html').match(/<meta property="og:image:alt"[^>]* content="([^"]+)"/)?.[1];
  assert.match(english, /built-in runtime.*42.*exit 0/);
  assert.equal(meta('image'), base + 'assets/social-preview-zh.png');
  const image = readFileSync(new URL('../site/assets/social-preview-zh.png', import.meta.url));
  assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [1280, 640]);
  assert.ok(image.length < 300000);
  const source = open(t, '', false);
  assert.equal(source.find('#language').href, base + 'zh.html');
  assert.ok(read('llms.txt').includes(base + 'zh.html#checks)\n- [Browser replay]'));
  for (const page of [find, source.find]) {
    assert.equal(page('link[hreflang=zh-CN]').href, base + 'zh.html');
    assert.equal(page('link[hreflang=en]').href, base);
  }
});

test('static Chinese page is up to date and shares all assets, commands and release URLs', async t => {
  const { renderChinese } = await import('./render-chinese.mjs');
  assert.equal(read('site/zh.html').replaceAll('\r\n', '\n'), renderChinese(), 'Run node scripts/render-chinese.mjs');
  const zh = open(t, 'zh.html', false);
  const en = open(t, '', false);
  for (const selector of ['#commands', '#check-output']) {
    assert.equal(zh.find(selector).textContent, en.find(selector).textContent);
  }
  const sources = w => [...w.document.querySelectorAll('script[src], link[rel=stylesheet], img, a[href*="releases/"]')].map(el => el.src || el.href);
  assert.deepEqual(sources(zh.window), sources(en.window));
  const sitemap = new JSDOM(read('site/sitemap.xml'), {contentType:'text/xml'});
  t.after(() => sitemap.window.close());
  assert.deepEqual([...sitemap.window.document.querySelectorAll('loc')].map(el => el.textContent), [base, base+'zh.html', base+'ollama.html', base+'ollama-zh.html']);
});

test('a language change keeps the selected result, local drafts, unrelated parameters and hash', async t => {
  for (const suffix of ['zh.html?source=demo#checks', '?lang=zh&source=demo#checks']) {
    const { find, window } = open(t, suffix);
    assert.equal(find('html').lang, 'zh-CN');
    find('#advance').click();
    find('#check-input').value = 'node ./my-local-file';
    find('#check-input').dispatchEvent(new window.Event('input'));
    find('#language').click();
    assert.equal(window.location.href, base + '?source=demo#checks');
    assert.equal(find('html').lang, 'en');
    assert.match(find('h1').textContent, /Did the tests/);
    assert.equal(find('#check-copy span').textContent, 'Copy JSON');
    assert.equal(find('#copy span').textContent, 'Copy commands');
    assert.equal(find('#exit').textContent, 'exit 0');
    assert.equal(find('#language').href, base + 'zh.html');
    assert.match(window.document.title, /Agent Harness.*test.*Claude Code.*Codex optional/i);
    find('#language').click();
    assert.equal(window.location.href, base + 'zh.html?source=demo#checks');
    assert.match(find('#check-output').textContent, /my-local-file/);
    assert.equal(find('#exit').textContent, 'exit 0');
    assert.equal(find('#language').href, base);
  }
});

test('sharing copies only the canonical language and selected check, never user commands or query values', async t => {
  const { find, window } = open(t, 'zh.html?private=untouched#checks');
  const copied = [];
  Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: async value => { copied.push(value); } } });
  find('#check-input').value = 'my-private-local-command';
  find('#check-input').dispatchEvent(new window.Event('input'));
  assert.deepEqual(copied, []);
  find('#share').click();
  await new Promise(setImmediate);
  assert.deepEqual(copied, [base + 'zh.html']);
  assert.match(find('#share').textContent, /已复制/);
  find('#advance').click();
  assert.match(find('#share').textContent, /复制回放链接/);
  find('#share').click();
  await new Promise(setImmediate);
  find('#language').click();
  find('#share').click();
  await new Promise(setImmediate);
  assert.deepEqual(copied, [base + 'zh.html', base + 'zh.html#after', base + '#after']);
  for (const link of copied.slice(1)) {
    const { find: shared } = open(t, link.slice(base.length));
    assert.equal(shared('#value').textContent, '42');
    assert.equal(shared('#exit').textContent, 'exit 0');
    assert.doesNotMatch(shared('#check-output').textContent, /private/);
    shared('#advance').click();
    assert.equal(shared('#exit').textContent, 'exit 1');
  }
});

test('a denied clipboard leaves a selectable public URL and changing state hides it', async t => {
  const { find, window } = open(t, '?lang=zh&other=skip');
  find('#share').click();
  await new Promise(setImmediate);
  assert.equal(find('#share-url').hidden, false);
  assert.equal(window.getSelection().toString(), base + 'zh.html');
  find('#advance').click();
  assert.equal(find('#share-url').hidden, true);
});

test('the visual exercise pairs two actual PNGs with distinct test outcomes, even without scripts', t => {
  for (const file of ['', 'zh.html']) {
    const { find } = open(t, file + '#orders', false);
    assert.ok(find('a[href="#orders"]'));
    const section = find('#orders');
    assert.ok(section.querySelector('a[href*="/tree/examples/visual-review"]'));
    assert.match(section.querySelector('h2').textContent, file ? /订单/ : /orders/i);
    assert.match(section.textContent, /36.+6/);
    assert.match(section.textContent, /node check\.mjs/);
    assert.match(section.textContent, /HTTP 200/);
    const controls = [...section.querySelectorAll('input[type="radio"]')];
    assert.deepEqual(controls.map(input => input.checked), [true, false]);
    const panels = section.querySelectorAll('figure');
    assert.equal(panels.length, 2);
    const paths = new Set();
    for (const [i, input] of controls.entries()) {
      assert.equal(input.name, 'orders-state');
      assert.equal(input.getAttribute('aria-controls'), panels[i].id);
      assert.match(input.labels[0].textContent, i ? /After|修复后/ : /Before|修复前/);
      input.labels[0].click();
      assert.equal(input.checked, true);
      assert.equal(controls[1-i].checked, false);
      assert.match(panels[i].textContent, i ? /42.*exit 0/s : /0.*exit 1/s);
      const img = panels[i].querySelector('img');
      assert.equal(img.getAttribute('loading'), 'lazy');
      assert.equal(img.closest('a').href, img.src);
      assert.match(img.src, /\/assets\/orders-[a-z]+\.png$/);
      const bytes = readFileSync(new URL('../site/' + img.getAttribute('src'), import.meta.url));
      assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
      assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [1280, 800]);
      assert.deepEqual([img.width, img.height], [1280, 800]);
      paths.add(img.src);
    }
    assert.equal(paths.size, 2);
  }
});

test('language switching keeps the selected dashboard result independent of the first replay', t => {
  const { find } = open(t, '#orders');
  find('label[for="orders-after"]').click();
  find('#language').click();
  assert.equal(find('#orders-after').checked, true);
  assert.match(find('#orders h2').textContent, /订单/);
  assert.match(find('#orders-fixed').textContent, /42.*exit 0/s);
  assert.equal(find('#replay').dataset.state, 'before');
});

test('desktop practice uses the same five-file branch across languages and without scripts', t => {
  const practice = 'https://github.com/zhouap88-png/kite/tree/examples/first-handoff';
  for (const entry of ['README.md', 'README.zh-CN.md', 'README.ja.md', 'llms.txt']) {
    assert.ok(read(entry).includes(practice), entry);
  }
  for (const [file, lang] of [['', /practice/i], ['zh.html', /练习/]]) {
    const { find } = open(t, file, false);
    const link = find('#downloads a[href="' + practice + '"]');
    assert.ok(link, file);
    assert.match(link.textContent, lang);
  }
});

const clone = 'git clone --depth 1 --single-branch --branch examples/first-handoff https://github.com/zhouap88-png/kite.git kite-practice';

test('the desktop walkthrough is readable in both languages before any script runs', t => {
  for (const file of ['', 'zh.html']) {
    const { find } = open(t, file + '#practice', false);
    assert.ok(find('#try a[href="#practice"]'));
    assert.equal(find('#practice-clone').textContent, clone);
    const section = find('#practice');
    assert.match(section.querySelector('h2').textContent, file ? /交接/ : /handoff/i);
    assert.ok(section.querySelector('a[href="#downloads"]'));
    assert.ok(section.querySelector('a[href$="/tree/examples/first-handoff"]'));
    for (const text of ['check.mjs', '.kite/verify.json', '极速直出', 'exit 1', 'val.txt', '42', '@研发 交接', 'exit 0']) {
      assert.ok(section.textContent.includes(text), text);
    }
    const steps = section.querySelectorAll('details');
    assert.equal(steps.length, 3);
    for (const step of steps) {
      assert.ok(step.querySelector('summary').textContent.trim().length > 5);
      const image = step.querySelector('img');
      assert.equal(image.getAttribute('loading'), 'lazy');
      assert.match(image.getAttribute('src'), /^\.\/assets\/practice-[a-z-]+\.png$/);
      const file = readFileSync(new URL('../site/' + image.getAttribute('src'), import.meta.url));
      assert.equal(file.readUInt32BE(16), image.width);
      assert.equal(file.readUInt32BE(20), image.height);
    }
  }
  for (const file of ['README.md', 'README.zh-CN.md', 'README.ja.md', 'llms.txt']) {
    assert.ok(read(file).includes(base + (file === 'README.zh-CN.md' ? 'zh.html' : '') + '#practice'), file);
  }
});

test('practice copies only the fixed branch command, including after switching language or denying access', async t => {
  const { window, find } = open(t, 'zh.html?cmd=unsafe#practice');
  const copied = [];
  const write = async text => { copied.push(text); };
  Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: write } });
  find('#check-input').value = 'private project command';
  const copy = find('#practice-copy');
  assert.ok(copy);
  copy.click();
  await new Promise(setImmediate);
  assert.deepEqual(copied, [clone]);
  assert.match(copy.textContent, /已复制/);
  find('#language').click();
  assert.equal(window.location.hash, '#practice');
  assert.match(copy.textContent, /Copy/);
  window.navigator.clipboard.writeText = async () => { throw Error('denied'); };
  copy.click();
  await new Promise(setImmediate);
  assert.equal(window.getSelection().toString(), clone);
  assert.match(copy.textContent, /Selected/);
  assert.equal(find('#check-input').value, 'private project command');
});
