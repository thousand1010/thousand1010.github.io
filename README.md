# Hyperliquid ROI Calculator

手数料・Funding・スリッページを差し引いて、最低目標純利益を達成する価格を計算する日本語の静的Webアプリです。PCとiPhoneのSafariに対応する画面を用意しています。標準Perps・USDC・単一クロスポジション向けです。

公開先：<https://thousand1010.github.io/>

ソース：[thousand1010/thousand1010.github.io](https://github.com/thousand1010/thousand1010.github.io)

画面とは別にプログラムで使う場合は [計算SDK・HTTP APIの使い方](docs/API.md) を参照してください。JavaScriptのSDKと、Pythonなどから呼び出せる独立したAPIサーバーを用意しています。HTTP APIはGitHub Pagesとは別の実行環境で起動します。

## 使い方

1. 銘柄を検索・選択します。公開市場データは15秒間隔で取得します。
2. 新規取引の検討では「現在価格に自動追従」を選択します。V4と同じくMidを初期値とし、未取得時はMarkを使用します。Markへの追従も選択できます。保有中のポジションでは「固定」に切り替え、実際の平均約定価格を入力します。固定モードで指値を試算する場合は、その価格で新規約定する仮定です。
3. 数量、口座資金、レバレッジ、注文方法、最低目標純利益を入力します。3つの資金・数量関連入力は独立しており、自動で互いを書き換えません。
4. 確定済みFundingと今後の想定Funding決済回数、手数料率、想定スリッページを確認します。Fundingは支払＋・受取−で入力します。予測Fundingの受取は初期設定では利益へ含めず、任意で含められます。確定済みの受取は常に反映します。確定済みの決済を予測回数へ重複計上しないでください。通常指値は保守的にTaker料率を使います。Makerを想定する場合はPost-onlyを選択します。
5. 最低利確価格、費用前のROE、純利益率、証拠金不足などの警告を確認します。

銘柄欄の右の「▾」を押すと候補一覧が開きます。銘柄名の横の「☆」を押すとお気に入りに登録され、「★」を押すと解除されます。星を押しても選択中の銘柄や価格設定は変わりません。お気に入りは次に一覧を開いたときに上部へ表示します。銘柄欄への入力で検索でき、銘柄名を押すと選択できます。お気に入りは同じ端末・ブラウザのlocalStorageに保存します。

銘柄変更時は別の銘柄に以前の約定価格が残らないよう、価格追従へ戻します。数量は引き継ぐため、銘柄の単位に合わせて再確認してください。

「余力50%／75%／90%／理論上限」ボタンは、その時点の口座資金・Mark基準証拠金・新規手数料・新規スリッページから数量を設定します。数量は銘柄精度へ切り下げ、入力レバレッジが許容される建玉額別上限も考慮します。未確定のMakerリベートを余力に加算しません。ボタンを押した後も口座資金・数量・レバレッジは独立して変更できます。

「15秒ごとに自動更新」のチェックを外すと、背景復帰・ネットワーク復帰・ページ再読込でも勝手に取得を再開しません。「今すぐ更新」に相当する画面上部の更新ボタンは利用できます。「計算結果をコピー」で条件と結果をクリップボードへコピーできます。

API取得失敗時も手動計算できます。価格を「固定」、Fundingを「手動入力」にし、「市場データ・銘柄仕様を手動設定」を開いて必要な値を指定してください。過去の取得データが残っている場合、価格・銘柄仕様はその値を表示し、最終取得時刻と60秒超の警告で古さを示します。新鮮なAPIデータとみなさないでください。

iPhoneではSafariで公開URLを開き、共有メニューの「ホーム画面に追加」で起動できます。HTTPSで一度アプリを読み込んだ後は、Service Workerによりオフラインでも計算画面を使用できます。アプリと入力のキャッシュは同じ端末・ブラウザ内だけに保存されます。

## 開発・検証

Node.js 24以上とPython 3を使用します。ビルドは不要です。

```sh
npm ci
npm test
npm run serve
```

`http://localhost:3000/` で利用できます。HTMLをファイルとして直接開くとES Modulesが制限されるため、HTTPサーバーを使ってください。

```sh
npx playwright install --with-deps chromium webkit
CHROMIUM_EXECUTABLE="$(node --input-type=module -e 'import {chromium} from "playwright";process.stdout.write(chromium.executablePath())')" npm run test:browser
```

`CHROMIUM_EXECUTABLE` 未指定時は `/usr/bin/chromium` を使用します。WebKitテストはiPhone 13の画面サイズ・タッチ設定を使用します。実機Safariによる検証とは異なります。

## GitHub Pagesへの公開

公開するファイルは `site/` のみです。外部CDN、APIキー、バックエンドは不要です。

1. 自分のGitHubアカウントに公開リポジトリを作成し、このプロジェクトを `main` ブランチにpushします。
2. リポジトリの Settings → Pages → Source で **GitHub Actions** を選択します。
3. Actionsの **Deploy GitHub Pages** を実行します。`main` の更新時にも自動実行されます。
4. 計算テストとChrome/WebKitの操作テストに成功した場合だけ、`site/` が公開されます。

URLは通常 `https://<owner>.github.io/<repository>/` です。すべての静的ファイルとPWA設定は相対パスを使い、サブディレクトリ配信に対応しています。公開後はActionsのdeployment URLを確認してください。

## Web画面の市場APIとプライバシー

- HTTPS：`POST https://api.hyperliquid.xyz/info`
- リクエスト：`{"type":"metaAndAssetCtxs"}` のみ
- HTTPSが失敗した場合は `wss://api.hyperliquid.xyz/ws` の公開Info POSTへ切り替えます。
- 各経路のタイムアウトは8秒。両方の失敗後は15秒後に再試行します。
- タブが背景になったら定期取得を止め、自動更新が有効な場合は復帰時・ネットワーク復帰時に再取得します。明示的な停止設定は端末内に保存します。
- 上場廃止銘柄を除外する前にuniverseとassetCtxsのインデックスを対応付けます。
- 個人口座、ウォレットアドレス、取引履歴、APIキー、秘密鍵、注文APIは使用しません。
- 入力した口座資金・数量などは外部に送信しません。HTTPSではcredentialsを省略します。
- 入力とお気に入りはlocalStorageに保存します。「端末の保存データを消去」で両方を消去でき、次に入力やお気に入りを変更するまで保存を再開しません。
- Service Workerは同一オリジンのアプリだけをキャッシュし、Hyperliquid APIをキャッシュしません。

2026年12月1日の引き継ぎ時点で、クラウドのHTTPクライアントから実APIの200応答、`Access-Control-Allow-Origin: *`、POSTのCORSプリフライト成功を確認しました。WebKitの実ブラウザ通信でもHTTPSとWebSocketの両経路で179銘柄の取得に成功しました。クラウドChromiumの直接接続では環境の中継証明書による `ERR_CERT_AUTHORITY_INVALID` が発生しました。通常のiPhone回線での接続成功は、実機確認まで断定しません。アプリにTLS検証の無効化や公開プロキシは実装していません。

## 計算仕様

小数演算には同梱のdecimal.js（MIT）を使用します。以下で `d` はLONGなら1、SHORTなら−1、`q` は正の数量、`E0` は入力エントリー価格、`P` は利確の基準価格です。料率は百分率入力を100で割ります。

- 新規約定想定価格：`E = E0 × (1 + d × sEntry)`。`sEntry` は追従モードかつ新規成行のときだけ加算します。固定モードは約定価格入力なので加算しません。
- 決済約定想定価格：`X = P × (1 − d × sExit)`。決済成行以外は `sExit = 0`。
- 約定ベースの価格損益：`d × q × (X − E)`。
- エントリー手数料：`q × E × fEntry`。決済手数料：`q × X × fExit`。決済額をエントリー額で代用しません。
- 予測Funding支払額：`Fpred = d × q × Oracle × hourlyRate × count`。負は受取です。料率とOracle価格がすべての決済回で同じと仮定します。確定済みFundingを `Fsettled` とすると、計算に含む合計は `F = Fsettled + max(0,Fpred)` が初期設定、受取を含める設定では `F = Fsettled + Fpred` です。
- 純利益：`Net(P) = d × q × (X − E) − q × E × fEntry − q × X × fExit − F − otherCosts`。
- 目標純利益 `G` に対する丸め前価格：`P = [G/q + d×E + E×fEntry + (F+otherCosts)/q] / [(d−fExit)×(1−d×sExit)]`。
- 損益分岐価格は上式で `G = 0`。
- 価格差損益の表示は入力価格差 `d×q×(P−E0)`、スリッページは `q×E0×sEntry + q×P×sExit`。ここから手数料・Funding・その他コストを控除すると純利益と一致します。スリッページを二重計上しません。
- エントリー時証拠金：`q × E / leverage`。費用前ROEと純利益率の分母に使用します。
- 現在のROE：`d × q × (Mark − E) / (q × E / leverage) × 100`。Funding・手数料を含まない値です。公式APIドキュメントの `entryPx=2986.3, szi=0.0335, leverage=20, unrealizedPnl=-0.0134, returnOnEquity=-0.0026789` という例との一致をテストします。追加・減少・分離証拠金の変更などは扱わないため、実口座の表示との一致を保証しません。
- 現在の必要証拠金：公式Marginingに合わせ `q × Mark / leverage`。
- 利用可能資金概算：`account − q×Mark/leverage − entryFee − entrySlippage`。他の建玉、未実現損益、出金制限や維持証拠金は反映しません。
- 口座全体の純利益率：`Net / account × 100`。口座資金をポジション証拠金と混同しません。
- レバレッジ上限はAPIのmarginTablesと現在のMark建玉額を使って確認し、数量精度超過・上限超過・証拠金不足・Isolated専用銘柄を警告します。
- Perps価格は最大5有効数字かつ小数点以下 `6 − szDecimals` 桁。ただし整数価格は有効数字制限なし。LONGは切り上げ、SHORTは切り下げ、丸めた価格の純利益が目標以上であることを再検証します。

## 公式仕様の参照先

- [市場API・口座応答のROE例](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint/perpetuals)
- [WebSocketのPOST形式](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/websocket/post-requests)
- [価格・数量精度](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/tick-and-lot-size)
- [PnLとエントリー価格](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/entry-price-and-pnl)
- [証拠金](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margining)・[証拠金階層](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/margin-tiers)
- [Funding](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/funding)・[手数料](https://hyperliquid.gitbook.io/hyperliquid-docs/trading/fees)

## 制限

分析・試算専用で注文を実行しません。目標価格での約定や利益は保証しません。HIP-3、現物、Portfolio Margin、他の建玉、部分決済、追加エントリー、清算価格は対象外です。一定のスリッページは板の流動性を再現しません。将来のFunding・Oracle価格・手数料・取引制限は変化し得ます。手数料初期値は基本料率（Maker 0.015%、Taker 0.045%）で、個人の割引は手動設定します。

## 引き継ぎ

元の会話と今回の実装の対応は [docs/HANDOVER.md](docs/HANDOVER.md)、提供されたV4ソースのレビューと機能差の反映は [docs/V4_REVIEW.md](docs/V4_REVIEW.md) に記載しています。元のV4 HTMLとPythonローカル中継は `reference/v4/` に変更せず保管し、公開サイトには含めません。
