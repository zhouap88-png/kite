import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const repo = 'https://github.com/zhouap88-png/kite';
const replay = 'https://zhouap88-png.github.io/kite/';
const install = 'pnpm --filter "@relay-space/eval..." install --frozen-lockfile';
const readmes = [
  ['README.md', /personal/i, /unverified/i, /config(?:uration)? error/i, /simulat/i],
  ['README.zh-CN.md', /个人/, /未验证/, /配置错误/, /模拟/],
  ['README.ja.md', /個人/, /未検証/, /設定エラー/, /シミュレート|模擬/],
];

for (const [name, personal, unverified, invalid, simulated] of readmes) {
  test(name + ' offers a replay, the correct download and a minimal local example', () => {
    const text = read(name);
    const top = text.split('\n').slice(0, 24).join('\n');
    const chinese = name === 'README.zh-CN.md';
    const link = chinese ? replay + 'zh.html' : replay;
    const screenshot = chinese ? './docs/assets/gate-preview-zh.png' : './docs/assets/gate-preview.png';
    for (const target of [link, repo + '/releases/latest', screenshot]) {
      assert.ok(top.includes(target), 'Missing above the example: ' + target);
    }
    assert.match(top, personal);
    assert.match(top, /Apple Silicon/);
    const path = ['git clone ' + repo + '.git', 'cd kite', install, 'pnpm run demo'].join('\n');
    assert.ok(text.includes(path), 'Keep the four quick-start commands copyable in order');
    for (const target of ['node check.mjs', 'val.txt', '42', '.kite/verify.json', 'Claude Code', 'Codex']) {
      assert.ok(text.includes(target), 'Missing: ' + target);
    }
    assert.match(text, unverified);
    assert.match(text, invalid);
    assert.match(text, simulated);
    assert.ok(text.includes(repo + '/issues'));
    assert.match(text, /\]\(LICENSE\)/);
    assert.match(text, /\]\(COMMERCIAL_LICENSE\.md\)/);
  });
}

test('discovery docs avoid stale scorecards, inactive links and blanket security claims', () => {
  for (const name of [
    ...readmes.map(([file]) => file), 'llms.txt', 'CONTRIBUTING.md', 'COMMERCIAL_LICENSE.md',
    'docs/FAQ.md', 'docs/BUILD_AND_PACKAGE.md', 'docs/CAPABILITIES.md', 'docs/FEATURE_MAP.md',
  ]) {
    const text = read(name);
    const stale = text.match(/\/kite\/discussions\b|xattr\s+-|343\b|360\+|8\/8|tamper[- ]proof|不可伪造/i);
    assert.ok(!stale, name + ' contains ' + stale?.[0]);
  }
});

test('support material distinguishes the demo from CLI verification and Team Hub setup', () => {
  for (const name of ['llms.txt', 'CONTRIBUTING.md', 'docs/FAQ.md', 'docs/BUILD_AND_PACKAGE.md']) {
    assert.ok(read(name).includes('pnpm run demo'), name);
  }
  const faq = read('docs/FAQ.md');
  const roles = read('packages/desktop/src/renderer/src/components/Modals.tsx');
  for (const label of ['Claude Code CLI', 'Codex CLI', '运行引擎', '保存角色', '未检测到 CLI']) {
    assert.ok(roles.includes(label) && faq.includes(label), 'Missing runtime label ' + label);
  }
  for (const [name] of readmes) {
    const section = name === 'README.zh-CN.md' ? '接入本机-cli' : 'connect-a-cli';
    assert.ok(read(name).includes('docs/FAQ.md#' + section), name);
    assert.ok(faq.toLowerCase().includes('### ' + section.replaceAll('-', ' ')));
  }
  for (const term of ['COMMERCIAL_LICENSE.md', 'docker compose up -d postgres', 'KITE_DATABASE_URL', 'pnpm server']) {
    assert.ok(faq.includes(term), 'Hub setup missing ' + term);
  }
  const map = read('docs/FEATURE_MAP.md');
  for (const term of ['verificationStatus', 'invalid_config', 'unverified', 'passed', 'failed', 'pnpm run demo']) {
    assert.ok(map.includes(term), 'Architecture map missing ' + term);
  }
});

test('desktop guides match the preview bridge and storage boundaries', () => {
  const map = read('docs/FEATURE_MAP.md');
  const main = read('packages/desktop/src/main/index.ts');
  const preload = read('packages/desktop/src/preload/index.ts');
  for (const channel of ['relay:bgSessionChanged', 'relay:getBgSessionState']) {
    for (const text of [main, preload, map]) assert.ok(text.includes(channel), channel);
  }
  for (const file of ['docs/FEATURE_MAP.md', 'docs/CAPABILITIES.md']) {
    const guide = read(file);
    assert.ok(guide.includes('恢复上次登录'), file);
    assert.ok(guide.includes('FAQ.md#截图存在哪里'), file);
    assert.doesNotMatch(guide, /存在(?:本地)?明文(?:回退|存储路径)/);
  }
});

test('architecture index links stay usable when module names change', () => {
  const map = read('docs/FEATURE_MAP.md');
  const modules = [...map.matchAll(/^### (M-\d+) /gm)];
  assert.ok(modules.length > 0);
  for (const [, id] of modules) {
    const anchor = id.toLowerCase();
    assert.ok(map.includes('](#' + anchor + ')'), 'Index missing ' + id);
    assert.ok(map.includes('<a name="' + anchor + '"></a>'), 'Missing target for ' + id);
  }
});

const demoGuidance = [
  {
    locale: 'en',
    files: ['README.md', 'llms.txt', 'docs/FAQ.md'],
    rules: [
      /simulates? agent messages and handoffs/i,
      /CLI.*role.*quota/i,
      /does not (?:edit|change).*source code or generate test results/i,
      /still runs?.*commands/i,
      /failure blocks.*handoff/i,
      /repository you trust/i,
    ],
  },
  {
    locale: 'zh-CN',
    files: ['README.zh-CN.md', 'docs/FAQ.md', 'docs/CAPABILITIES.md', 'docs/FEATURE_MAP.md'],
    rules: [
      /模拟助手消息和交接/,
      /角色.*CLI.*额度/,
      /不修改.*源码.*不生成测试结果/,
      /实际运行.*命令/,
      /失败.*阻止交接/,
      /信任的项目/,
    ],
  },
  {
    locale: 'ja',
    files: ['README.ja.md'],
    rules: [
      /メッセージと引き継ぎを模擬/,
      /CLI.*利用枠/,
      /ソースコードを変更せず.*テスト結果も生成しません/,
      /コマンドを実際に実行/,
      /失敗.*引き継ぎ.*止ま/,
      /信頼できるプロジェクト/,
    ],
  },
];

for (const { files, rules, locale } of demoGuidance) {
  for (const file of files) {
    test(file + ' distinguishes desktop Demo from configured commands (' + locale + ')', () => {
      const paragraphs = read(file).split('\n\n').filter((text) => text.includes('Demo'));
      assert.ok(paragraphs.some((text) =>
        text.includes('.kite/verify.json') && rules.every((rule) => rule.test(text))
      ), 'Explain simulated handoffs and real checks together');
    });
  }
}

const guidanceFiles = new Set(demoGuidance.flatMap(({ files }) => files));

test('desktop exercises explain the native Demo setting and separate role bindings', () => {
  for (const file of ['docs/FAQ.md', 'docs/WINDOWS.md', 'site/index.html', 'site/zh.html']) {
    const text = read(file);
    assert.match(text, /Demo[^\n]*CLI[^\n]*quota/i, file);
    assert.match(text, /Demo[^\n]*CLI[^\n]*额度/, file);
    assert.doesNotMatch(text, /Use Demo if you want to avoid model requests|只想体验交接可以保持 Demo/);
  }
});

test('the documented check runs at review handoff without promising a direct path to done', () => {
  for (const name of guidanceFiles) {
    const text = read(name);
    assert.match(text, /\bbuild\b.*\bverify\b/, name);
    assert.doesNotMatch(text, /\bbuild\b.*\bverify\b.*\bdone\b|review or completion/i, name);
  }
});

test('manual verification instructions use the actual tab and button names', () => {
  for (const name of guidanceFiles) {
    assert.match(read(name), /右侧面板 → 变更 → 运行宿主门禁/, name);
  }
});

test('every quick start links to a public issue template with safe first-run reporting guidance', () => {
  const name = 'bug_report.md';
  const target = repo + '/issues/new?template=' + name;
  for (const [file] of readmes) {
    const demo = read(file).split(/^## /m)[1];
    assert.ok(demo.includes('](' + target + ')'), file + ' should link from the example to the report');
  }
  assert.ok(read('docs/WINDOWS.md').includes('](' + target + ')'));
  const template = read('.github/ISSUE_TEMPLATE/' + name).replaceAll('\r\n', '\n');
  assert.match(template, /^---\nname: .+\nabout: .+\nlabels: bug\n---\n/);
  for (const term of ['public', '公开', 'tokens', '密钥', 'private paths', '私有路径', 'Windows', 'macOS', 'EXE', 'ZIP', 'DMG', 'exit code', '退出码', 'first handoff', '首次交接']) {
    assert.ok(template.includes(term), 'Missing issue guidance: ' + term);
  }
});

test('the introduction leads with the native runtime and distinguishes optional CLIs from scoped macOS sandboxing', () => {
  for (const [name] of readmes) {
    const intro = read(name).split(/^## /m)[0];
    const cli = intro.indexOf('Claude Code');
    assert.ok(cli > 0 && intro.indexOf('Codex') > cli, name);
    assert.match(intro.slice(0, cli), /Agent Harness/i, name);
    const modelSection = name === 'README.zh-CN.md' ? '直接接入模型' : 'connect-a-model-directly';
    assert.ok(intro.slice(0, cli).includes('](docs/FAQ.md#' + modelSection + ')'), name);
    assert.match(intro.slice(0, cli), /runtime|运行时|ランタイム/i, name);
    assert.match(intro, /optional|可选|任意|オプション/i, name);
    assert.match(intro, /macOS.*Seatbelt/, name);
    for (const evidence of ['<details>', 'Ollama', 'qwen3:4b', 'read_file', 'edit_file', '](./docs/assets/native-edit.png)', '](./docs/assets/native-before.png)', '](./docs/assets/native-after.png)', '</details>']) {
      assert.ok(intro.includes(evidence), name + ' should show the real local-model example with ' + evidence);
    }
    assert.ok(read(name).includes('设置 → 模型管理'), name);
  }
  const faq = read('docs/FAQ.md');
  const localExample = 'http://localhost:11434/v1';
  for (const section of ['Connect a model directly', '直接接入模型']) {
    const setup = faq.split('### ' + section + '\n')[1]?.split('\n### ')[0] ?? '';
    for (const term of ['API Key', localExample, '`ollama`', 'Kite 内置原生 Runtime', 'read_file', 'val.txt', 'check.mjs', '运行宿主门禁', 'read_skill', '配置 Skill', '配置 MCP 服务', 'qwen3:4b', 'edit_file', '124']) {
      assert.ok(setup.includes(term), section + ' should mention ' + term);
    }
  }
  for (const section of ['Run traces', '运行记录存在哪里？']) {
    const details = faq.split('### ' + section + '\n')[1]?.split('\n### ')[0] ?? '';
    for (const term of ['~/.relay-space/run-traces/', '.kite/traces/*.jsonl', 'git ls-files', 'git diff --cached', 'git log --all']) {
      assert.ok(details.includes(term), section + ' should explain ' + term);
    }
  }
  for (const name of ['docs/CAPABILITIES.md', 'docs/FEATURE_MAP.md']) {
    assert.ok(read(name).includes('~/.relay-space/run-traces/'), name);
    assert.ok(!read(name).includes('.kite/traces/<runId>.jsonl'), name);
  }
  for (const key of ['edit', 'before', 'after']) {
    const filename = 'native-' + key + '.png';
    const bytes = readFileSync(new URL('../docs/assets/' + filename, import.meta.url));
    assert.equal(bytes.subarray(1, 4).toString(), 'PNG');
    assert.ok(bytes.readUInt32BE(16) >= 360 && bytes.readUInt32BE(20) >= 90);
    assert.equal(faq.split('](assets/' + filename + ')').length - 1, 2);
  }
  const image = readFileSync(new URL('../docs/assets/native-runtime.png', import.meta.url));
  assert.equal(image.subarray(1, 4).toString(), 'PNG');
  assert.ok(image.readUInt32BE(16) >= 800 && image.readUInt32BE(20) >= 600);
  assert.equal(faq.split('](assets/native-runtime.png)').length - 1, 2);
  assert.match(faq, /requires a nonempty API Key/);
  assert.match(faq, /要求 API Key 非空/);
  assert.match(read('llms.txt'), /agent harness.*runtime/i);
  for (const file of ['site/zh.html', 'site/index.html']) {
    const html = read(file);
    const hero = html.slice(html.indexOf('<div class="intro">'), html.indexOf('<div id="replay"'));
    assert.match(hero, /Agent Harness/i);
    assert.match(hero, /内置.*运行时/);
    assert.match(hero, /可选.*Claude Code.*Codex/);
  }
});
