# カイルンBINGO

カイルンビンゴゲームのWebアプリケーション。

## 技術スタック

- [Nuxt v4](https://nuxt.com/)
- [Vue 3](https://vuejs.org/)
- TypeScript
- [Cloudflare Workers](https://developers.cloudflare.com/workers/) / [Durable Objects](https://developers.cloudflare.com/durable-objects/)

## アーキテクチャ

- フロントエンドは SPA（`ssr: false`）
- ビンゴカードは全ユーザー共有の公開データ。サーバーAPI（`server/api/cards/*`）経由で読み書きする
- 保存先は Cloudflare の Durable Object（`server/durable/CardStore.ts`）。全カードを1つのオブジェクトに JSON のまま保存するため、DB やテーブル定義は無い
- ビンゴ判定などクライアント・サーバー共通のロジックは `shared/` に置く
- Cloudflare Workers へは `npm run build` の成果物をデプロイする（API を含めるため、`generate` による静的書き出しは使わない）

## セットアップ

依存パッケージをインストールする:

```bash
npm install
```

## 開発サーバー

APIと画面の両方を、本番と同じ Workers ランタイムで起動する（`http://localhost:8888`）。Cloudflare へのログインは不要で、データはローカル（`.wrangler/state`）に保存される:

```bash
npm run dev:worker
```

画面の変更を即時反映（HMR）しながら開発する場合は、上記を起動したまま別のターミナルで次を実行する（`http://localhost:3000`）:

```bash
npm run dev
```

> **注意**: `npm run dev` 単体では API が動作しない（`/api` を `http://localhost:8888` へ中継しているため）。また、`server/`・`shared/` の変更を API に反映するには `npm run dev:worker` の再起動が必要。

ローカルのデータを初期化する（`npm run dev:worker` を停止してから実行する）:

```bash
npm run db:reset
```

## テストデータ

開発環境の動作確認用に、ビンゴカードのテストデータを投入するシーダーを用意している。

前提として `npm run dev:worker` で開発サーバーが起動していること。

テストデータを投入する:

```bash
npm run db:seed
```

開発環境のカードをすべて削除する:

```bash
npm run db:clean
```

> **注意**: 削除コマンドは接続先のカードを**すべて**削除する（手動で作成したカードも消える）。`npm run db:seed` も投入前に同じ全削除を行うため、何度実行しても常に同じクリーンな状態になる。どちらのコマンドも接続先が `localhost` / `127.0.0.1` 以外だとエラーで中断する。

投入されるカードは名前がすべて `【テストデータ】` で始まり、本番のカードと一目で区別できる。

投入されるカードは次の 8 枚（同名 2 枚を含む 6 人分）で、一覧・カード詳細・アーカイブ一覧・記録集計の各画面を一通り確認できる。

| カード名                           | 状態                                                                          |
| ---------------------------------- | ----------------------------------------------------------------------------- |
| `【テストデータ】未記録さん`       | 出目をまだ 1 件も記録していない新品のカード                                   |
| `【テストデータ】進行中さん`       | 穴あき・空振り・ゾロ目・重複記録・センターマス・出目 100 を含む進行中のカード |
| `【テストデータ】リーチさん`       | 横 1 列がリーチ状態のカード                                                   |
| `【テストデータ】ダブルリーチさん` | 横 1 列と縦 1 列の 2 ラインがリーチ状態のカード                               |
| `【テストデータ】ビンゴ達成さん`   | 横ラインのビンゴ成立で自動アーカイブされたカード                              |
| `【テストデータ】アーカイブさん`   | ビンゴ未達成のまま手動でアーカイブしたカード                                  |
| `【テストデータ】やりこみさん`     | 同名 2 枚（斜めラインでビンゴ達成済み 1 枚＋進行中 1 枚）                     |

出目の記録日時はカードごとに 2 〜 5 日へ分散し、全体では約 2 週間にまたがる。日付ごとの履歴表示も確認できる。カードの番号（サーバーがランダムに決める）と記録日時は通常の API では指定できないため、シーダーが一括取り込み API（`/api/admin/import`）で書き換えている。

補足:

- 接続先は既定で `http://localhost:8888`。変更する場合は環境変数 `BINGO_BASE_URL` を指定する（例: `BINGO_BASE_URL=http://localhost:3000 npm run db:seed`）。
- 投入するカードの定義は `scripts/lib/testData.mjs` にある。

## ビルド

本番向けにビルドする:

```bash
npm run build
```

ローカルで本番ビルドをプレビューする（`npm run dev:worker` と同じ）:

```bash
npm run preview
```

## デプロイ

GitHub でリリースを公開すると、GitHub Actions（`.github/workflows/deploy.yml`）がチェックとテストの成功後に自動で本番へデプロイする。`main` への push だけではデプロイされない。

1. 変更を `main` へマージする
2. [リリースの作成画面](https://github.com/hashimotoryoh/taiwanese-carom-bingo/releases/new)で、対象を `main`、タグを `x.y.z` 形式のバージョン（例: `1.2.0`）にして公開する

バージョンの決め方は `AGENTS.md` の「リリース」を参照。下書きとプレリリースはデプロイされない。

事前に、リポジトリの Settings → Secrets and variables → Actions へ次を登録しておく:

- `CLOUDFLARE_API_TOKEN`: 「Edit Cloudflare Workers」テンプレートで作成した API トークン
- `CLOUDFLARE_ACCOUNT_ID`: Cloudflare のアカウント ID

## コード品質

ESLintでコードをチェックする:

```bash
npm run lint
```

ESLintで自動修正する:

```bash
npm run lint:fix
```

Prettierでフォーマットチェックする:

```bash
npm run format:check
```

Prettierでフォーマットする:

```bash
npm run format
```

## テスト

Vitestでテストを実行する:

```bash
npm run test
```

## クリーンアップ

生成ファイルと依存パッケージを削除する:

```bash
npm run cleanup
```
