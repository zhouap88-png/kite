<div align="center">
  <img src="./docs/assets/kite-logo.png" width="96" height="96" alt="Kite Logo" />
  <h1>Kite</h1>
  <p><strong>要件ファースト・グループリレー型の macOS AI-Native 開発ワークスペース</strong></p>

  <p>
    <a href="./README.md">English</a> ·
    <a href="./README.zh-CN.md">简体中文</a> ·
    <a href="./README.ja.md"><strong>日本語</strong></a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/macOS-Apple%20Silicon%20%26%20Intel-1D1D1F?style=flat-square&logo=apple" alt="macOS" />
    <img src="https://img.shields.io/badge/License-Open--Core-0A70FA?style=flat-square" alt="Open-Core License" />
    <img src="https://img.shields.io/badge/PRs-Welcome-black?style=flat-square" alt="PRs Welcome" />
  </p>
</div>

<p align="center">
  <img src="./docs/assets/hero-banner.svg" alt="Kite macOS UI プレビュー" width="100%" />
</p>

---

## Kite のコンセプト

**Kite は「要件（Requirement）」をファーストクラスの中心に据えた AI-Native 開発空間です。**
- 各要件は静かで洗練された **グループリレールーム** となり、**人間のメンバー**（PM・エンジニア・レビュアー）と **カスタマイズ可能な AI ロール** がバトンを繋ぎながら開発を進めます。
- 右ペインにはバージョン管理された **Living Spec + AC チェックリスト** が常駐し、Markdown レンダリング／ソース編集／全画面分割編集および `.kite/specs/<REQ>.md` との自動同期に対応します。
- 隔離された **Git Worktree**、実行前の自動 **Git Checkpoint ロールバック**、**検証エビデンス添付**、**Lite / Full 意図別ワークフロー分岐**、**本番バグの Fix-Forward ホットフィックス** を標準搭載しています。

---

## クイックスタート（個人ローカル macOS 版）

```bash
git clone https://github.com/zhouap88-png/kite.git
cd kite
pnpm install
pnpm test    # コアエンジンとランタイムのテストを実行
pnpm dev     # Kite macOS デスクトップアプリを起動（API Key 不要の Demo モード対応）
```

---

## ライセンスと商用プライベートデプロイ（Open-Core）

Kite は **Open-Core** モデルを採用しています：
- **個人ローカル利用・OSS 共創**：無料（[LICENSE](./LICENSE) 参照）。
- **企業向けプライベート／オンプレミス導入（マルチクライアント同期サーバー `packages/server`、共有 Runner、エンタープライズ IM 連携、SSO）**：**商用ライセンスが必要（有償）** です。詳細は [COMMERCIAL_LICENSE.md](./COMMERCIAL_LICENSE.md) をご覧ください。

---

## 共創・コントリビュート & お問い合わせ

`main` ブランチは保護されています。Fork → ブランチ作成 → CI 通過 → Pull Request のフローでご参加ください（[CONTRIBUTING.md](./CONTRIBUTING.md)）。

- **GitHub**: [@zhouap88-png](https://github.com/zhouap88-png)
- **Issues / Discussions**: [github.com/zhouap88-png/kite](https://github.com/zhouap88-png/kite)
- **Email**: `zhouap88@gmail.com`
