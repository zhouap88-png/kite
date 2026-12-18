<div align="center">
  <img src="./docs/assets/kite-logo.png" width="96" height="96" alt="Kite Logo" />
  <h1>Kite</h1>
  <p><strong>要件ファースト・OS サンドボックス Harness・従業員 AI デジタルツインを備えた macOS 向け AI-Native 開発空間</strong></p>

  <p>
    <a href="./README.md">English</a> ·
    <a href="./README.zh-CN.md">简体中文</a> ·
    <a href="./README.ja.md"><strong>日本語</strong></a> ·
    <a href="./VISION.md">Vision</a> ·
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

- **Living Spec + AC チェックリスト & 会話/Worktree フォーク**：各要件にバージョン管理された Living Spec（`.kite/specs/<REQ>.md` 双方向同期）を常時表示。任意のメッセージから「会話コンテキストのみフォーク」または「未コミット変更を引き継いだ新規 Git Worktree フォーク」がワンクリックで行えます。
- **Kite v2.0 決定的 Harness & コード知能**：macOS Seatbelt（`/usr/bin/sandbox-exec`）による書き込み隔離、`.kite/verify.json` ホスト強制検証ゲート、出站 PII マスキング、Prefix KV-Cache 最適化、`WorkBuddy / CodeBuddy (ACP v1)`・`Claude Code`・`Codex`・`Qoder` 対応、要対応 Inbox、Skill フォルダ/`.zip`/URL インポート、`@relay-space/eval`（8 タスク回帰 + `--live` 実モデル評価、全 **343 自動テスト**合格）を標準搭載。
- **PostgreSQL 16 チームハブ & ゼロインストール Web ワークベンチ**：`docker compose up -d` で協調ハブを起動。コード変更は担当者のローカル Git Worktree で安全に実行され、PM・レビュアーはブラウザから `http://<hub>:7878/` を開くだけで仕様編集やゲート承認に参加できます。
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
