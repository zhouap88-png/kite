import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const { JSDOM } = createRequire(new URL('../packages/desktop/package.json', import.meta.url))('jsdom');
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

function openPage(t, file = 'index.html') {
  const dom = new JSDOM(read('site/' + file), {
    url: 'https://zhouap88-png.github.io/kite/' + file + '?package=ignored&scripts=test#checks',
    runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  w.eval(read('site/demo.js'));
  const get = id => w.document.getElementById(id);
  const picker = get('package-file');
  assert.equal(picker?.type, 'file');
  const change = (id, value, event = 'change') => {
    get(id).value = value;
    get(id).dispatchEvent(new w.Event(event));
  };
  const choose = async (text, overrides) => {
    const f = { name: 'package.json', size: 148, text: async () => text, ...overrides };
    Object.defineProperty(picker, 'files', { value: [f], configurable: true });
    picker.dispatchEvent(new w.Event('change'));
    await new Promise(resolve => setImmediate(resolve));
  };
  const buttons = () => [...get('package-options').querySelectorAll('button')];
  const commands = () => buttons().map(button => button.value);
  return { w, get, change, choose, buttons, commands };
}

test('package.json suggests only known checks and needs an explicit choice before export', async t => {
  const { get, change, choose, commands, buttons, w } = openPage(t);
  assert.equal(get('check-stack').value, 'pnpm');
  assert.deepEqual(commands(), []);
  change('check-input', 'my test --local', 'input');
  change('check-limit', '300000');
  await choose('\ufeff' + JSON.stringify({
    name: 'private-package', packageManager: 'pnpm@10.33.0+sha512.123',
    scripts: {
      'test:unit': 'node --test', test: 'echo "Error: no test specified" && exit 1', lint: '   ',
      typecheck: 'echo <private-code>SECRET</private-code>', 'test && echo hi': 'unsafe',
      'test:ci\nother': 'bad', publish: 'do not include', pretest: 'other', 'type-check': 41,
    },
  }));
  assert.equal(get('check-stack').value, 'package');
  assert.equal(get('package-manager').value, 'pnpm');
  assert.deepEqual(commands(), ['pnpm run typecheck', 'pnpm run test:unit']);
  assert.equal(get('check-output').textContent, '');
  assert.ok(get('check-save').disabled && get('check-copy').disabled);
  buttons()[1].click();
  assert.equal(buttons()[1].getAttribute('aria-pressed'), 'true');
  buttons()[1].click();
  assert.equal(get('check-output').textContent, '');
  buttons()[1].click();
  buttons()[0].click();
  const config = { commands: ['pnpm run test:unit', 'pnpm run typecheck'], timeoutMs: 300000 };
  assert.deepEqual(JSON.parse(get('check-output').textContent), config);
  assert.doesNotMatch(w.document.documentElement.outerHTML, /SECRET|private-code|private-package|echo hi/);
  assert.equal(w.localStorage.length + w.sessionStorage.length, 0);
  get('language').click();
  assert.match(get('package-note').textContent, /脚本/);
  assert.deepEqual(JSON.parse(get('check-output').textContent), config);
  assert.doesNotMatch(get('share-url').textContent, /package|scripts|typecheck|test:unit/);
  change('check-stack', 'pnpm');
  assert.equal(get('check-input').value, 'my test --local');
  change('check-stack', 'package');
  assert.deepEqual(JSON.parse(get('check-output').textContent), config);
  change('check-input', 'pnpm run typecheck', 'input');
  assert.equal(buttons()[1].getAttribute('aria-pressed'), 'false');
  assert.equal(buttons()[0].getAttribute('aria-pressed'), 'true');
});

test('manager comes from a short supported list and existing commands stay editable', async t => {
  const { get, choose, buttons, commands, change } = openPage(t, 'zh.html');
  const project = JSON.stringify({ scripts: { test: 'node --test' }, packageManager: 'npm && whoami@1' });
  await choose(project);
  assert.equal(get('package-manager').value, '');
  assert.deepEqual(commands(), []);
  assert.match(get('package-note').textContent, /包管理器/);
  for (const name of ['npm', 'pnpm', 'yarn', 'bun']) {
    change('package-manager', name);
    assert.deepEqual(commands(), [name + ' run test']);
  }
  buttons()[0].click();
  change('package-manager', 'npm');
  assert.equal(get('check-input').value, 'bun run test');
  assert.deepEqual(commands(), ['npm run test']);
  assert.deepEqual(JSON.parse(get('check-output').textContent).commands, ['bun run test']);
  get('language').click();
  assert.match(get('package-note').textContent, /script/);
});

test('reject invalid or oversized files, never export an example as a discovered check', async t => {
  const { choose, get, commands, buttons } = openPage(t);
  let reads = 0;
  const count = async () => { reads++; return '{}'; };
  await choose('ok', { size: 512 * 1024 + 1, text: count });
  assert.match(get('package-note').textContent, /512/);
  await choose('ok', { name: 'other.json', text: count });
  assert.equal(reads, 0);
  await choose('{"scripts":{"test":"x"},"packageManager":"npm@11.0.0"}');
  buttons()[0].click();
  assert.ok(!get('check-save').disabled);
  for (const data of ['{','null','[]','{}','{"scripts":[]}', '{"scripts":{"start":"run"}}', '{"scripts":{"test":"  "}}']) {
    await choose(data);
    assert.ok(get('check-save').disabled && get('check-copy').disabled);
    assert.deepEqual(commands(), []);
    assert.equal(get('check-output').textContent, '');
    assert.match(get('package-note').textContent, /JSON|common|script/);
  }
  await choose(null, { text: async () => { throw Error('private-path'); } });
  assert.doesNotMatch(get('package-note').textContent, /private-path/);
  assert.match(get('package-note').textContent, /read|JSON/);
});

test('an older file read cannot revive suggestions or switch the current project', async t => {
  const { choose, get, change, commands } = openPage(t);
  let resolve;
  const delayed = new Promise(res => { resolve = res; });
  await choose('', { text: () => delayed });
  await choose('{"packageManager":"yarn@4.0.0","scripts":{"lint":"x"}}');
  change('check-stack', 'go');
  resolve('{"packageManager":"npm@11","scripts":{"test":"x"}}');
  await new Promise(res => setImmediate(res));
  assert.equal(get('check-stack').value, 'go');
  assert.equal(get('check-input').value, 'go test ./...');
  change('check-stack', 'package');
  assert.deepEqual(commands(), ['yarn run lint']);
  assert.ok(get('check-save').disabled);
});

test('removing a suggestion preserves custom lines including longer commands', async t => {
  const { get, choose, buttons, change } = openPage(t);
  await choose('{"packageManager":"pnpm@10.33.0","scripts":{"test":"node --test"}}');
  change('check-input', 'node check.mjs\n  pnpm run test  \npnpm run test:ci', 'input');
  assert.equal(buttons()[0].getAttribute('aria-pressed'), 'true');
  buttons()[0].click();
  assert.equal(get('check-input').value, 'node check.mjs\npnpm run test:ci');
  assert.equal(buttons()[0].getAttribute('aria-pressed'), 'false');
  assert.deepEqual(JSON.parse(get('check-output').textContent).commands, ['node check.mjs', 'pnpm run test:ci']);
  assert.equal(get('package-options').querySelector('button').textContent, '+ pnpm run test');
});

test('choosing a new file warns about resetting a manual draft, cancelling keeps it', t => {
  const { get, change, w } = openPage(t);
  change('check-stack', 'package');
  change('check-input', 'pnpm run custom', 'input');
  assert.match(get('package-pick').textContent, /reset/i);
  get('package-file').dispatchEvent(new w.Event('change'));
  assert.deepEqual(JSON.parse(get('check-output').textContent).commands, ['pnpm run custom']);
  change('check-stack', 'npm');
  assert.match(get('package-pick').textContent, /reset/i);
  change('check-stack', 'package');
  change('check-input', '', 'input');
  assert.match(get('package-pick').textContent, /package\.json/);
});

test('project setup explains local file handling in the three READMEs', () => {
  for (const file of ['README.md', 'README.zh-CN.md', 'README.ja.md', 'llms.txt']) {
    const guide = read(file).split('\n').find(line => line.includes('#checks)'));
    assert.match(guide, /package\.json/, file);
    assert.match(guide, /upload|不上传|送信/, file);
  }
});
