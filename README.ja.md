<div align="center">
  <img src="./docs/assets/kite-logo.png" width="96" height="96" alt="Kite Logo" />
  <h1>Kite</h1>
  <p><strong>要件ファースト・OS サンドボックス Harness・従業員 AI デジタルツインを備えた macOS 向け AI-Native 開発空間</strong></p>

  <p>
    <a href="./README.md">English</a> ·
    <a href="./README.zh-CN.md">简体中文</a> ·
    <a href="./README.ja.md"><strong>日本語</strong></a> ·
    <a href="https://github.com/zhouap88-png/kite/releases/latest"><strong>macOS アプリをダウンロード</strong></a>
  </p>

  <p>
    <a href="https://github.com/zhouap88-png/kite/releases/latest"><img src="https://img.shields.io/github/v/release/zhouap88-png/kite?style=flat-square&color=0A70FA&label=macOS%20Release" alt="Latest Release" /></a>
    <img src="https://img.shields.io/badge/macOS-Apple%20Silicon%20%26%20Intel-1D1D1F?style=flat-square&logo=apple" alt="macOS" />
    <img src="https://img.shields.io/badge/Runtime-Native%20%2B%20Claude%20Code%20%2B%20Codex%20%2B%20Qoder%20%2B%20MCP-10B981?style=flat-square" alt="Runtime" />
    <img src="https://img.shields.io/badge/Hub-PostgreSQL%2016%20%2B%20SSE-336791?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL Hub" />
    <img src="https://img.shields.io/badge/License-Open--Core-black?style=flat-square" alt="Open-Core License" />
  </p>
</div>

<p align="center">
  <img src="./docs/assets/hero-banner.svg" alt="Kite macOS Preview" width="100%" />
</p>

---

## 主な特徴

- **Living Spec + AC チェックリスト & クイックチャット**：各要件にバージョン管理された Living Spec（`.kite/specs/<REQ>.md` 双方向同期）を常時表示。ちょっとした相談やタスクは「クイックチャット」から開始し、ワンクリックで正式な要件へ昇格できます。
- **Kite v2.0 決定的 Harness**：macOS Seatbelt（`/usr/bin/sandbox-exec`）による OS レベルの書き込み隔離、`.kite/verify.json` ホスト強制検証ゲート、`.kite/hooks.json` ライフサイクルフック、Plan-First ロック、実行中ストリーミング介入（Streaming Steer）、JSONL Trace からのレジューム、ripgrep 検索・アトミック複数編集・バックグラウンドセッション、`@relay-space/eval` 評価スイートを標準搭載。
- **マルチランタイム + 実 MCP + プログレッシブ Skills**：内蔵マルチモデル（Anthropic / OpenAI / DeepSeek / OpenRouter / Ollama / Demo）に加え、役割ごとに **Claude Code / Codex / Qoder CN** CLI を切り替え可能。実 stdio/HTTP MCP クライアントと `.kite/skills` / `~/.kite/skills`（`SKILL.md`）に対応。
- **PostgreSQL 16 チームハブ & 従業員 AI デジタルツイン**：`docker compose up -d` で PostgreSQL 16 ベースのリアルタイム協調ハブを起動。`@メンション` された同僚の AI デジタルツインが意図を分類し（簡易回答 / 仕様・実装委任 / 本人承認へエスカレーション）、`Off / Co-pilot / Autopilot` の 3 段階で制御できます。
- **GitHub Releases ワンクリック自動アップデート**：アプリ内から最新リリースを検知し、ダウンロード・解凍・自動再起動まで完結。

---

## クイックスタート

```bash
git clone https://github.com/zhouap88-png/kite.git
cd kite
pnpm install
pnpm test     # Core + Server + Eval + Desktop の全テストを実行
pnpm eval     # Harness ベンチマーク評価スコアカードを実行
pnpm dev      # Kite macOS デスクトップアプリを起動
```

ビルド済み `.dmg` は [GitHub Releases](https://github.com/zhouap88-png/kite/releases/latest) から直接ダウンロードできます。

---

## ライセンスとエンタープライズ導入（Open-Core）

- **個人ローカル利用・オープンソース共創**：無料
- **企業向けオンプレミス / プライベート構築（PostgreSQL チームハブ・AI デジタルツイン・飛書連携・SSO/RBAC）**：**商用ライセンス（有償）**

詳細は [LICENSE](./LICENSE)・[COMMERCIAL_LICENSE.md](./COMMERCIAL_LICENSE.md)・[docs/FEATURE_MAP.md](./docs/FEATURE_MAP.md) をご覧ください。

## お問い合わせ

- **GitHub**: [@zhouap88-png](https://github.com/zhouap88-png)
- **Email / 商用ライセンス**: [zhouap88@gmail.com](mailto:zhouap88@gmail.com)
