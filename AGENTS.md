# AGENTS.md

このリポジトリで作業するAIコーディングエージェント（Claude Code、GitHub Copilot など）向けの共通ガイド。`CLAUDE.md` と `.github/copilot-instructions.md` はこのファイルへのシンボリックリンクであり、実体は本ファイル一つに保つこと。特定のツール固有の記述は避け、どのエージェントが読んでも成立する内容にする。

## AIエージェントへの指示

このリポジトリでAIエージェントが生成する**すべての記述**は、原則として日本語で行ってください。

対象には、次を含みます。

- チャットでの説明文
- コードコメント
- コミットメッセージ案
- Pull Request のタイトル・本文
- レビューコメント
- Issue のタイトル・本文
- ドキュメント本文

ただし、次は変更せずそのまま利用してください。

- 既存コードの識別子（変数名・関数名・クラス名など）
- ライブラリ名・プロトコル名・設定キー
- エラーメッセージや外部サービス仕様で英語原文が必要な箇所

ユーザーが明示的に別言語を指定した場合のみ、その指定を優先してください。

## プロジェクト概要

台湾式ビリヤード（カイルン）のスコアをビンゴ形式で記録する Web アプリ（「カイルンBINGO」）。Nuxt v4 + Vue 3 + TypeScript 製の SPA で、Cloudflare Workers 上で動作し、データは API を経由して Durable Object に永続化する。ビンゴカードは全ユーザー共有の公開データであり、認証は存在しない。

## セットアップ・開発コマンド

依存パッケージのインストール:

```bash
npm install
```

開発サーバー起動（`http://localhost:8888`）。本番ビルドを Workers ランタイムで動かす。Cloudflare へのログインは不要:

```bash
npm run dev:worker
```

画面を HMR 付きで開発する場合は、上記を起動したまま別ターミナルで `npm run dev`（`http://localhost:3000`）を実行する。

**重要**: `nuxt dev` では Durable Object を動かせないため、`npm run dev` は `/api` を `http://localhost:8888` へ中継するだけである。単体では API が動作しない。`server/`・`shared/` の変更を API に反映するには `npm run dev:worker` を再起動すること。

ローカルのデータは `.wrangler/state` に保存される。初期化は `npm run dev:worker` を停止してから行う:

```bash
npm run db:reset
```

開発環境へのテストデータ投入（`npm run dev:worker` の起動中に実行する。詳細は `README.md`）:

```bash
npm run db:seed         # テストデータを投入する（投入前に開発環境のカードをすべて削除する）
npm run db:clean        # 開発環境のカードをすべて削除する
```

カードの作成は開発サーバーの API 経由で行い、バリデーションやビンゴ自動判定をアプリ本体と同じ経路に通す。ただしカードの番号と出目の記録日時（`rolledAt`）は通常の API で指定できないため、一括取り込み API（`/api/admin/import`）で書き換えている（番号は作成直後、日時は出目の記録後に複数日へ分散）。カード名は `【テストデータ】` 始まり。**削除は接続先のカードをすべて消す**ため、接続先が `localhost` / `127.0.0.1` 以外の場合はエラーで中断する。投入するカードの定義は `scripts/lib/testData.mjs`。

本番ビルド・プレビュー:

```bash
npm run build       # デプロイもこれを使う（`generate` は使わない。API を含めるため）
npm run preview
```

コード品質:

```bash
npm run lint         # ESLint
npm run lint:fix
npm run format:check # Prettier
npm run format
```

テスト（Vitest）:

```bash
npm run test                                   # 全テスト実行
npx vitest run tests/server/api/rolls.test.ts  # 単一ファイルのみ
npx vitest run -t "テスト名の一部"               # 名前で絞り込み
npx vitest                                     # watch モード
```

クリーンアップ（生成物・依存関係を削除）:

```bash
npm run cleanup
```

Node バージョンは `.node-version`（24.24.0）に従うこと。

## アーキテクチャ

### レイヤー構成と責務

- `app/` — Nuxt のクライアント側（SPA、`ssr: false`）。`pages/`、`components/`、`composables/`。
- `server/api/` — Nitro のサーバー API。ファイルベースルーティング（例: `server/api/cards/[id]/rolls.post.ts` → `POST /api/cards/:id/rolls`）。
- `server/durable/CardStore.ts` — 全カードを保持する Durable Object。**カードの読み書きと、読み込んで書き戻す処理はすべてこのクラスのメソッドに置く。**
- `server/utils/cardStore.ts` — API から上記へアクセスする窓口（`useCardStore(event)`）と、結果を HTTP エラーへ変換する `unwrapStoreResult()`。
- `server/worker.ts` — 本番ビルドの Worker エントリ。Nitro 標準のハンドラーに加えて `CardStore` を export する。
- `shared/` — クライアント・サーバー共通のドメインロジック（`types/bingo.ts` の型定義、`utils/bingo.ts` のビンゴ判定ロジック、`utils/date.ts` の日付整形）。Nuxt の自動インポートで `#shared/...` として参照され、`vitest.config.ts` でも同じエイリアスを解決している。
- `wrangler.jsonc` — Worker の設定。`main` と `assets` はビルド時に Nitro が補う。`migrations` は Durable Object のクラスの追加・改名・削除の履歴であり、適用済みの項目は書き換えずに追記する。
- `nuxt.config.ts` の `routeRules` — 全レスポンスのセキュリティヘッダ。`public/_headers` は Worker が返す HTML や API に効かないため使わない。検索よけの `X-Robots-Tag: noindex` もここで付ける。クローラーに `noindex` を読ませるため、`public/robots.txt` でクロールを禁止しないこと。

### データモデルとビンゴ判定の設計

- `BingoCard`（`shared/types/bingo.ts`）が正規の永続化単位。列は `B`(1-24) `I`(25-48) `N`(49-72) `G`(73-96) `O`(97-120) の `ColumnDef`（`shared/utils/bingo.ts` の `COLUMNS`）で定義され、5x5 グリッドの `N` 列中央（`FREE_ROW=2`）は固定値 `FREE_VALUE=101` を持つフリーマス。
- **カードの番号は利用者が選べず、作成時に `CardStore.createCard()` が `randomNumbers()`（`shared/utils/bingo.ts`）でランダムに決める。** 配置が最適解に収束して全員同じカードになるのを防ぐための仕様で、`POST /api/cards` は名前だけを受け取り、番号が送られてきても無視する。
- **パンチ状態（マスが開いているか）は保存されず、`rolls`（出目履歴）から都度導出される。** `buildPunched()` / `buildPunchedAt()`（`shared/utils/bingo.ts`）がその導出ロジック。`rolls` を単一の真実源とする設計である。新しい派生値が必要になっても、`rolls` に書き戻すのではなくこの導出関数群に追加すること。
- ビンゴ達成判定は `POST /api/cards/:id/rolls`（`CardStore.addRoll()`）で行う。1 ラインでも完成した瞬間にカードを自動的に `archived: true` / `bingoAchieved: true` にし、以降そのカードへの変更（出目記録・削除）は 409 で拒否する。
- ゾロ目（`isZorome`、2 桁以上の全桁同一数字）は統計上「マイナス値」として平均出目に効かせる特別ルールがある（`computeRollStatsFromRolls`）。

### 同時実行制御

- 全カードを1つの Durable Object（名前 `cards`）に置いており、メソッドは1つずつ実行される。**`CardStore` のメソッド内ではストレージの同期 API（`ctx.storage.kv`）だけを使い、`await` しないこと。** 読み込みから保存までの間に他のリクエストが割り込まなくなり、排他制御なしで lost update を防げる。
- API ハンドラー側で「読み込み → 変更 → 保存」を複数回の呼び出しに分けると競合が起きる。カードの状態を変更する新しい API は、`CardStore` に1つのメソッドとして追加すること。
- RPC 越しでは例外の型が失われるため、想定内の失敗は例外ではなく `StoreResult` で返す。

### 一括取り込み API

- `POST /api/admin/import` はカードを ID・日時ごと書き込む。シークレット `ADMIN_TOKEN` が設定されている間だけ有効で、本番では未設定（404）にしておく。ローカルでは `npm run dev:worker` が固定値を渡す。

### フロントエンド

- ページは `app/pages/` にファイルベースルーティングで配置：一覧（`index.vue`）、カード作成（`card/create.vue`、入力は名前のみ）、カード詳細・出目記録（`card/[id].vue`）、アーカイブ一覧（`card/archived.vue`）、個人ごとの記録集計（`stats/[name].vue`）と全体集計（`stats/index.vue`）。統計 API のパスは `/api/records` のまま。
- `useBingoApi`（`app/composables/useBingoApi.ts`）が `server/api` への `$fetch` 呼び出しを薄くラップする唯一の窓口。新しい API エンドポイントを追加したら、対応するメソッドをここに足す。
- `useConfetti` / `useRulesModal` はページ横断で共有する UI 状態（それぞれ紙吹雪演出のトリガー、ルール説明モーダルの開閉）を `useState` で保持する。
- グラフ（`RollAverageTrendChart`）はライブラリを使わずインライン SVG で描く。表示レンジやラベル間引きの計算は `app/utils/chart.ts` に切り出してある。横の目安線はデータによらず常に 0・40・80 の3本で、表示レンジにも必ず含める。SVG の `viewBox` は `useElementWidth`（`ResizeObserver`）で測った実寸に合わせており、1 単位 = 1 CSS ピクセルになるため文字サイズは CSS の `px` 指定がそのまま効く。

### テスト

- Vitest（`environment: 'node'`）。`server/api` と `shared/utils` は Nuxt/Nitro の自動インポート（`defineEventHandler` や `#shared/...` など）を前提に、明示的な import 文なしで識別子を参照している。テストではその自動インポートが存在しないため、`tests/setup/nitroGlobals.ts` が `globalThis` に `defineEventHandler` / `getRouterParam` / `getHeader` / `readBody` / `createError` / `useState` のスタブと、`shared/utils`・`server/utils/cardStore` の実装を登録している。
- `cloudflare:workers` は `vitest.config.ts` のエイリアスでスタブに差し替えている。API のテストは、`tests/setup/cardStore.ts` の `makeStore()` が作る「ストレージだけインメモリにした本物の `CardStore`」に対して行う。
- `tests/setup/testEvent.ts` の `makeEvent(params, body, { store })` で、H3 イベント相当の最小オブジェクトを組み立ててハンドラーに渡す。

### CI（`.github/workflows/ci.yml`）

- `push`（`main`）と PR で `format-check` / `lint-check` / `test` を並列実行する。
- 同一リポジトリのブランチ（フォーク PR は対象外）で `format-check` か `lint-check` が失敗すると、`autofix` ジョブが `npm run format` / `npm run lint:fix` を実行し、差分があれば `github-actions[bot]` としてそのブランチへ直接コミット・push する。その後 `verify` ジョブが再度チェックする。`test` の失敗は自動修正されない。
- デプロイは行わない（次項の `deploy.yml` が担う）。

### リリースとデプロイ（`.github/workflows/deploy.yml`）

- GitHub のリリースを公開すると、フォーマット・lint・テストの成功後に Cloudflare Workers の本番環境へデプロイする。下書きとプレリリースは対象外で、`main` に含まれないコミットのリリースは失敗させる。
- **リリースの公開は本番デプロイになる。** ユーザーから明示的に依頼された場合だけ行う。

リリースの作成を依頼されたら、次の手順で行う:

1. `main` の最新コミットの CI が成功していることと、前回のリリース以降の変更（`git log <前回のタグ>..origin/main`）を確認する。変更がなければ、作成せずに報告する。
2. 変更のうち最も大きいものに合わせてバージョンを決める。タグ名は `v` を付けず `x.y.z` とする。
   - `x`（メジャー）: 使い方が大きく変わる、または保存済みデータや API の互換性がなくなる変更
   - `y`（マイナー）: 機能の追加や、利用者に見える仕様変更
   - `z`（パッチ）: 不具合修正、見た目の微調整、利用者に影響しない内部変更
   - 初回は `1.0.0` とする
3. 利用者に見える変更を中心に、日本語でリリースノートを書く。
4. 対象を `main`、タイトルをタグ名と同じにしてリリースを公開し、デプロイの成功を確認して報告する。
5. 実行環境の制限でリリースを作成できない場合は、別の手段で回避しない。内容を入力済みの作成画面の URL（`https://github.com/hashimotoryoh/taiwanese-carom-bingo/releases/new?target=main&tag=<タグ>&title=<タイトル>&body=<URL エンコードした本文>`）を渡し、公開はユーザーに依頼する。

### コードスタイル

- Prettier: セミコロンなし・シングルクォート・末尾カンマあり・`printWidth: 100`（`.prettierrc.json`）。
- ESLint は `@nuxt/eslint` が生成する `.nuxt/eslint.config.mjs` をベースに、`eslint.config.mjs` で void 要素の self-closing ルールのみ追加している。
