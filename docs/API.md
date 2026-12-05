# 計算SDK・HTTP API

Web画面と同じ `site/calculator.js` を使用し、利確価格・損益分岐価格・ROI・余力からの数量をプログラムで計算できます。注文、ウォレット接続、個人口座の取得は行いません。標準Perps・USDC・単一ポジション向けで、計算上の制限は [README](../README.md#制限) と同じです。

JavaScriptのSDKはサーバーなしで使えます。PythonなどからHTTPで呼ぶ場合は、別途APIサーバーを起動します。**GitHub Pagesは静的配信のため、HTTP APIの実行場所にはなりません。** 現在のWeb画面は引き続き端末内で計算し、別APIへ口座資金などを送信しません。

## SDK：外部通信なしで計算

リポジトリを取得し、Node.js 24以上で `node examples/calculate.mjs` を実行できます。npm依存のインストールは不要です。

```js
import {calculateRoi, quantityFromBudget} from './site/sdk.js';

const asset = {name:'ETH', szDecimals:3, maxLeverage:20};
const input = {
  entry:'2000', quantity:'0.5', leverage:'10', account:'1000',
  target:'10', exitSlip:'0'
};
const result = calculateRoi(input, asset);
console.log(result.targetPrice); // "2021.9"
console.log(result.netProfit);   // "10.0450725"
console.log(quantityFromBudget(input, asset, '0.5').quantity); // "2.488"
```

ブラウザのES Modulesからは公開ファイルを読み込めます。SDK自身は入力を送信せず、通信もしません。外部サイトからの読み込みは配信元のCORS設定に依存するため、利用先に同梱する方法も使えます。Node.jsでは上のローカルファイルのimportを使用します。

```js
const {calculateRoi} = await import('https://thousand1010.github.io/sdk.js');
```

SDKをコピーする場合は `sdk.js`、`calculator.js`、`vendor/decimal.mjs`、`vendor/decimal-LICENCE.md` の相対配置を保ってください。SDKの入力不正は `InputError` です。金融数値は文字列で返します。

## HTTP APIをローカルで起動

Node.js 24以上で、リポジトリのルートから実行します。ランタイム用のnpm依存はありません。

```sh
export ROI_API_KEY="$(openssl rand -hex 32)"
npm run api:serve
```

`http://127.0.0.1:3002` で起動します。キーはこの計算API専用です。Hyperliquidの取引APIキーを設定しないでください。キーを設定しない場合は起動しません。生成したキーは自分のクライアントとAPIサーバーだけに設定します。

同じシェルで手動の価格・銘柄仕様を渡す例です。市場APIへの通信は発生しません。

```sh
curl --fail-with-body http://127.0.0.1:3002/v1/calculate \
  -H "Authorization: Bearer $ROI_API_KEY" \
  -H 'Content-Type: application/json' \
  --data '{"asset":{"name":"ETH","szDecimals":3,"maxLeverage":20},"input":{"entry":"2000","quantity":"0.5","leverage":"10","account":"1000","target":"10","exitSlip":"0"}}'
```

現在の市場データを取得する場合は `asset` の代わりに `symbol` を指定します。

```sh
curl --fail-with-body http://127.0.0.1:3002/v1/calculate \
  -H "Authorization: Bearer $ROI_API_KEY" \
  -H 'Content-Type: application/json' \
  --data '{"symbol":"BTC","input":{"side":"long","quantity":"0.01","leverage":"10","account":"1000","target":"5","fundingCount":"1"}}'
```

Python標準ライブラリの例は [examples/calculate.py](../examples/calculate.py) です。同じ環境変数を使い、`python3 examples/calculate.py` で実行します。別サーバーを使う際は `ROI_API_BASE=https://<APIのホスト名>` を設定してください。

## エンドポイント

| メソッド・パス | 内容 | 認証 |
| --- | --- | --- |
| `POST /v1/calculate` | 目標価格、損益分岐、純利益、費用、証拠金、現在のROE、警告 | 必須 |
| `POST /v1/quantity` | 余力から数量を計算。`fraction` は0より大きく1以下、初期値`"1"` | 必須 |
| `GET /v1/markets` | 標準Perpsの銘柄仕様と市場データ | 必須 |
| `GET /v1/markets/BTC` | 指定銘柄の市場データ | 必須 |
| `GET /openapi.json` | OpenAPI 3.1仕様書 | 不要 |
| `GET /health` | 稼働確認 | 不要 |

計算リクエストはJSONオブジェクトで、`input` と、`asset` または `symbol` のどちらか一方を指定します。金融数値は精度を保つため10進数文字列を推奨します。レスポンスの金融数値はすべて文字列です。`maxLeverage`、`szDecimals` は整数です。

`quantity` の例：`{"symbol":"BTC","fraction":"0.5","input":{"leverage":"10","account":"1000"}}`。この経路では入力の `quantity` と `target` は使用しません。銘柄の数量精度へ切り下げ、手数料・新規スリッページ・レバレッジ階層を考慮します。

## 計算条件

| `input` の項目 | 意味・初期値 |
| --- | --- |
| `quantity`, `leverage`, `account` | コイン数量、レバレッジ、口座資金。calculateでは必須。quantity経路では数量不要 |
| `entry` | エントリー価格。手動assetでは必須 |
| `side` | `long`（初期値）または `short` |
| `target` | 最低目標純利益（USDC）。初期値`0` |
| `priceMode` | `fixed` は約定価格、`follow` は新規約定前の基準価格として扱う |
| `mark`, `oracle` | 手動asset時は `mark=entry`、`oracle=mark` が初期値 |
| `entryOrder`, `exitOrder` | `market`（初期値）、`limit`、`maker`。limitはTaker、makerはPost-onlyの仮定 |
| `makerFee`, `takerFee` | 百分率。初期値`0.015`、`0.045`。Makerリベートは負で指定 |
| `entrySlip`, `exitSlip` | 百分率。初期値`0.02`。新規スリッページはfollow＋marketのみ |
| `fundingRate`, `fundingCount` | 1時間Fundingの百分率、将来決済回数。手動時の初期値は双方`0` |
| `confirmedFunding` | 確定済みFunding（USDC）。支払＋、受取−。初期値`0` |
| `fundingCredit` | `exclude`（初期値）は予測受取を利益に含めず、`include` は含める。確定済み受取は常に含める |
| `otherCosts` | その他コスト（USDC）、初期値`0` |
| `referencePrice` | symbol時のみ。`mid`（初期値）か `mark`。Mid欠損時はMark |
| `fundingSource` | symbol時のみ。`live`（初期値）は公開Fundingを使用、`manual` は入力値を使用 |

`symbol` を指定すると、`mark` と `oracle` は公開値で上書きします。`entry` を省略すると `priceMode=follow`、指定すると `fixed` が初期値です。明示的なfollowはentryを現在の参照価格で上書きします。FundingはAPIの小数率を百分率へ変換して使用します（`0.0000125` → `0.00125%`）。予測回数の初期値は0なので、将来のFundingを含める際は `fundingCount` を指定します。

`asset` は `name`、`szDecimals`（0〜6の整数）、`maxLeverage`（1〜100の整数）が必須です。任意の `marginTiers` は `[{"lowerBound":"0","maxLeverage":40}, ...]` 形式です。省略すると一律上限となるため、正確な銘柄仕様を手動指定するかsymbol経路を使ってください。API取得時刻は `marketData.receivedAt`、手動計算ではnullです。取引所の市場時刻ではありません。市場データはプロセス内で最大15秒再利用し、取得失敗時に期限切れデータへ切り替えません。

## レスポンスの主な項目

`targetPrice` は価格精度に合わせた利確基準価格、`estimatedExitPrice` は想定スリッページ適用後の約定価格、`breakEvenPrice` は損益分岐（正の価格がなければnull）です。`netProfit`、`costs`、`position`、`current` に純利益・費用内訳・証拠金・現在価格での試算を返します。

`grossRoePct` は約定価格による損益から手数料・Fundingなどを差し引く前のROE、`netRoePct` は純利益÷新規証拠金、`accountRoiPct` は純利益÷口座資金です。`grossProfitBeforeSlippage` は入力価格差だけの損益なので、`grossRoePct` と分母・スリッページ適用の関係に注意してください。`current.grossRoePct` はMarkによる現在の費用前ROEです。

`warnings` は銘柄精度・レバレッジ上限・証拠金不足などの警告です。calculateは試算結果と警告を返すため、発注可能性を保証しません。quantityは指定レバレッジを満たす数量が算出できなければエラーです。

エラーは `{"error":{"code":"INVALID_INPUT","message":"..."}}` 形式です。入力不正400、キー不正401、Origin不許可403、銘柄未検出404、メソッド不正405、本文超過413、JSON以外415、市場取得失敗502、認証未設定503です。本文は16 KiBまで、数値は96文字まで、絶対値は0または1e-18〜1e18、入力建玉額は1e24以下です。手数料・Funding・レバレッジなどには追加の金融条件があります。

## 別サーバーへの配置

このリポジトリにはNode HTTPサーバーとCloudflare Workerの入口があります。いずれも `site/sdk.js` と同じ計算エンジンを使います。ホスト側でHTTPSを設定してください。

- Node：`npm run api:serve`。`HOST` 初期値は `127.0.0.1`、`PORT` 初期値は `3002`。外部向けコンテナでは `HOST=0.0.0.0` を設定します。
- Docker：ルートで `docker build -f api-service/Dockerfile -t hyperliquid-roi-api .`、`docker run --rm -p 127.0.0.1:3002:3002 -e ROI_API_KEY hyperliquid-roi-api`。
- Cloudflare Worker：`api-service/worker.js` と `wrangler.jsonc` を使用。Wranglerを設定した環境で `cd api-service`、`wrangler secret put ROI_API_KEY`、`wrangler deploy`。実際の外部ホストへのデプロイは別途必要です。

認証なしにする場合だけ `API_PUBLIC=true` を明示します。既定はBearerキー必須です。`ALLOWED_ORIGINS` はブラウザの呼び出し元をカンマ区切りで指定します。初期値は空で、CLI・サーバーからの呼び出しは可能です。`*` は明示的な公開モードだけで有効です。**公開ページのJavaScriptに認証キーを埋め込まないでください。** ブラウザ内で完結する利用にはSDKが適しています。

APIの利用では指定した計算条件をAPIサーバーへ送信します。このコードは入力や認証ヘッダーを保存・ログ出力せず、計算応答には `Cache-Control: no-store` を付けます。Hyperliquidへ送るのは固定の公開市場データ要求だけです。利用するホスト・リバースプロキシ側でも、本文とAuthorizationのログ保存を無効にしてください。端末のお気に入り・保存済み入力にはAPIからアクセスしません。
