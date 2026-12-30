# <img src="./docs/assets/kite-logo.png" width="36" alt="" /> Kite

[English](README.md) · [简体中文](README.zh-CN.md) · **日本語**

**複数のモデルに対応したランタイムを内蔵する、デスクトップ AI 開発環境**

Kite は macOS と Windows で動く **Agent Harness** です。[クラウドやローカルのモデルに直接接続](docs/FAQ.md#connect-a-model-directly)し、実装やレビューなどの役割ごとに使えるツールを設定できます。Claude Code や Codex などの CLI はオプションで、特定の役割だけに割り当てることもできます。

Kite は開発タスクごとに Git ワークツリーを作成し、レビューの前にプロジェクトで指定したチェックをローカルで実行します。コマンドが失敗すると引き継ぎを止めます。レビュアーはコマンド、終了コード、変更ファイルを確認できます。macOS では Seatbelt サンドボックスで一部の内蔵コマンドの書き込み先を制限できます。

**[失敗と修正の記録を見る](https://zhouap88-png.github.io/kite/)** · **[手元で試す](#api-キーなしで試す)** · **[Windows x64 プレビュー](docs/WINDOWS.md)** · **[Mac · Apple Silicon](https://github.com/zhouap88-png/kite/releases/latest)**

[個人の Mac でのローカル利用](LICENSE)は無料です。Windows 版は未署名の技術プレビューです。チーム向けのプライベート環境への導入には[商用ライセンス](COMMERCIAL_LICENSE.md)が必要です。

[![val.txt の値が 0 のときに失敗し、スクリプトが 42 に書き換えた後に成功する例](./docs/assets/gate-preview.png)](https://zhouap88-png.github.io/kite/)

**[ローカルモデルが 0 を 124 に、次に 42 に修正した記録（英語）](https://zhouap88-png.github.io/kite/ollama.html)** · Kite から Ollama に直接接続し、同じタスクでのツール呼び出しと終了コードを比較しました。

<details>
<summary>ローカルモデルで失敗したチェックを直す · コーディング CLI は不要</summary>

Mac で[注文画面の例](docs/FAQ.md#connect-a-model-directly)を Demo で開始すると、最初のチェックは失敗しました。そこで Ollama の `qwen3:4b` に切り替え、正解の数値を伝えずに修正を依頼しました。Kite はモデルの指示で `read_file` を使って `check.mjs` と `val.txt` を読み、`edit_file` でタスクの作業ツリーにある `val.txt` の 0 だけを 42 に変更しました。

![Kite に表示された依頼文、2 回の読み取り、1 回の編集とローカルの Ollama モデル。](./docs/assets/native-edit.png)

同じ `node check.mjs` を手動で再実行すると、[終了コード 1](./docs/assets/native-before.png) から [終了コード 0](./docs/assets/native-after.png) に変わりました。別の試行ではモデルが 124 と推測し、チェックに失敗しました。テストスクリプトはどちらも変更していません。
</details>

## API キーなしで試す

**チェックだけを試す**には Git と Node.js 22.12 以上を用意し、[kite-check.mjs をダウンロード](https://github.com/zhouap88-png/kite/releases/download/v0.4.4/kite-check.mjs)します。[ソース](scripts/quick-check.mjs)と [SHA-256](https://github.com/zhouap88-png/kite/releases/download/v0.4.4/SHA256SUMS.txt) を確認してから、保存先で `node kite-check.mjs` を実行してください。一時 Git リポジトリで失敗、成功、未検証、設定エラーを確認し、終了時にリポジトリを削除します。パッケージのインストールは不要です。

**引き継ぎ全体を試す**と、レビューへの移行とテスト記録の保存も確認できます。

Git、Node.js 22.12 以上、pnpm 10 を用意してください。以下のコマンドは core、eval とその依存関係だけをインストールします。デスクトップアプリやサーバーは不要です。Windows でこのデモを実行する場合は Node.js 22.24.0 を推奨します。[Windows の検証結果](docs/WINDOWS.md#source-demo)をご覧ください。

```bash
git clone https://github.com/zhouap88-png/kite.git
cd kite
pnpm --filter "@relay-space/eval..." install --frozen-lockfile
pnpm run demo
```

[サンプル](packages/eval/src/tasks.ts)が一時的な Git リポジトリを作り、引き継ぎを 2 回試みます。毎回 **`node check.mjs`** が実際に動きます。ファイルの修正はスクリプトが行い、モデルは呼び出しません。

| タイミング | `val.txt` の値 | 終了コード | 結果 |
| --- | --- | --- | --- |
| 初回 | `0` | 1 | 開発段階にとどまる |
| 修正後 | `42` | 0 | テスト記録を添えてレビューへ進む |

[ブラウザーでの再生](https://zhouap88-png.github.io/kite/)では、記録済みの結果を閲覧できます。

デスクトップ版の **Demo モード** はエージェントのメッセージと引き継ぎを模擬します。ロールに個別に割り当てた CLI やモデルにはプロジェクトの内容が送られ、利用枠を消費することがあります。練習するときは、全ロールを内蔵ランタイムに設定し、既定のモデルで Demo を選んでください。デモ用スクリプト自体はプロジェクトのソースコードを変更せず、テスト結果も生成しません。有効な `.kite/verify.json` があれば、Kite は引き継ぎ時に指定されたコマンドを実際に実行します。失敗すると引き継ぎが止まります。信頼できるプロジェクトでのみお試しください。

**[デスクトップ版の操作手順（英語）](https://zhouap88-png.github.io/kite/#practice)**。まず、[練習用ブランチ](https://github.com/zhouap88-png/kite/tree/examples/first-handoff) をクローンして Demo モードで開きます。最初の引き継ぎは失敗します。タスクの作業ツリーで `0` を `42` に変更して再試行すると、チェックの成功を確認できます。サンプル用のパッケージは不要です。

**[36 件発送したのに、注文数が 0 件？](https://zhouap88-png.github.io/kite/#orders)** 修正前も修正後も HTTP 200 ですが、テストの終了コードは 1 から 0 に変わります。実際のスクリーンショットを見比べるか、Git、Node.js と Chrome または Edge で[注文画面の修正](https://github.com/zhouap88-png/kite/tree/examples/visual-review)を試せます。[画像の保存先（英語）](docs/FAQ.md#preview-images)

[インストールや最初の引き継ぎで困ったら](https://github.com/zhouap88-png/kite/issues/new?template=bug_report.md)、どの手順で何が起きたかをお知らせください。公開前に個人情報や機密情報を取り除いてください。

## 自分のプロジェクトで使う

[ブラウザで verify.json を作成](https://zhouap88-png.github.io/kite/#checks)できます。pnpm、npm、Python、Go、Rust、.NET の例を編集できます。JavaScript プロジェクトなら、ローカルの `package.json` から一般的なテストや型チェックのスクリプトを実行順に選べます。ファイルは送信されず、ブラウザでコマンドが実行されることもありません。

1. コミットが 1 件以上ある信頼できる Git リポジトリを開きます。**设置 → 模型管理** で[モデルに直接接続する](docs/FAQ.md#connect-a-model-directly)か、[役割ごとに CLI を設定](docs/FAQ.md#connect-a-cli)します。アプリの表示言語は中国語です。
2. リポジトリに `.kite/verify.json` を追加します。下の例は `typecheck` と `test` スクリプトがあるプロジェクト用です。コマンドの内容を確認してから実行してください。
3. Windows では **Ctrl+K**、Mac では **⌘K** で小さな変更を入力し、**极速直出** を選びます。タスク用の Git ワークツリーに必要な依存関係をインストールします。
4. **右侧面板 → 变更 → 运行宿主门禁**（右側のパネル → 変更 → 検証を実行）から手動でも検証できます。外部 CLI が引き継ぎを要求せずに終了した場合にも使えます。

```json
{
  "commands": ["pnpm typecheck", "pnpm test"],
  "timeoutMs": 120000
}
```

Kite はタスクのワークツリー、リポジトリのルートの順に設定を探します。ローカルの `build` から `verify` へ引き継ぐときに[検証処理](packages/core/src/runtime/harness-gate.ts)が実行されます。

| 状況 | 引き継ぎ |
| --- | --- |
| 設定されたすべてのコマンドの終了コードが 0 | 実行記録を添えて進める |
| コマンドが失敗 | 中断。修正後に再試行 |
| 設定がない | 未検証（未验证）と表示して進める |
| 設定エラーで代替設定もない | 設定エラー（配置错误）と表示して進める |

フックや承認の条件も適用されます。レビュー中にコードを変更した場合は、最終承認の前に手動で再検証してください。

## 次に試すこと

- 以前のメッセージから会話を分岐し、別の Git ワークツリーで 2 つの修正案を比較できます。
- 仕様書と受け入れ条件を会話の横に表示し、差分や実行履歴を確認できます。
- Qoder、Qwen Code、ACP クライアント、独自のモデル設定、MCP ツールやスキルも利用できます。
- 別途ライセンスを取得した [Team Hub](docs/FAQ.md#team-hub) では仕様やブランチの状態を共有できます。個人で使う場合は不要です。

## ソースから起動する

リポジトリのルートで全パッケージをインストールします。

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm dev
```

[ビルド手順](docs/BUILD_AND_PACKAGE.md) · [貢献ガイド](CONTRIBUTING.md) · [CI 結果](https://github.com/zhouap88-png/kite/actions/workflows/ci.yml) · [不具合の報告](https://github.com/zhouap88-png/kite/issues)

[FAQ](docs/FAQ.md) · [機能と制限](docs/CAPABILITIES.md) · [アーキテクチャ](docs/FEATURE_MAP.md) · [ロードマップ](docs/ROADMAP.md) · [Vision](VISION.md)

次のレビューでも使いたいときは、GitHub の Star で保存しておけます。
