# 検証記録

2026年12月1日。初回に再構成したV5へ、提供されたV4の不足機能を統合して検証しています。V4の実コードもブラウザで動作確認しました。

| 検証 | 結果 |
| --- | --- |
| 計算・通信のNodeテスト | 20件成功 |
| Chrome操作テスト | 11件成功 |
| iPhone 13設定のWebKit操作テスト | 11件成功 |
| 実HTTPS API | HTTP 200、235件のuniverse、上場廃止等を除いた179銘柄 |
| CORS POSTプリフライト | 成功、Allow-Origin/Methods/Headersは `*` |
| WebKitからの実HTTPS取得 | 成功、179銘柄 |
| WebKitからの実WebSocket取得 | 成功、179銘柄 |
| オフライン再読込と手動計算 | Chrome・WebKitで成功 |
| 幅320pxでの横あふれ | なし |
| クラウドChromiumからの実API直接通信 | 環境の中継証明書により `ERR_CERT_AUTHORITY_INVALID` |
| iPhone実機Safari | 未実施 |
| GitHub Pages公開先 | `thousand1010/thousand1010.github.io`（公開ワークフローの結果を参照） |

操作テストは公開APIを模擬し、実接続の確認は別途実施しました。PWAテストは実際のService Workerを使い、オフライン化後のページ再読込を確認しています。APIを模擬する操作テストではService Workerをブロックして、実APIと模擬値が混在しないようにしています。

LONG／SHORT・3種の注文方法・Fundingの正負・6つの価格スケールの計108ケースで、丸めた価格の純利益が目標以上になり、1刻み利益方向に届かない価格では目標未達になることを検証しました。公式API資料のROE例、決済額を用いた手数料、OracleベースのFunding、受取、Makerリベート、数量・レバレッジ制限、証拠金不足も確認しました。

元の「接続前」の症状は提供されたV4では再現せず、過去の利用環境での原因は断定していません。今回のコードはAPI取得中・タイムアウト・両経路の失敗・復帰・古いデータ・JSモジュール読込失敗を区別して表示します。

追加検証：確定済みFundingと予測受取の合算・除外、余力ボタンの数量切り下げと階層上限、Makerリベートの未使用、Mid未取得時のMark代用、固定価格保持、コピー、自動更新停止の保存と手動更新を確認しています。

## 公開先

初回は新規リポジトリの作成権限がなく公開を保留していました。その後、ユーザーが `thousand1010/thousand1010.github.io` を公開先として指定しました。READMEのみの初期コミット `7b0850a131b5b85efc7db12e3abdbab0d5ba3e96` を基にソースを配置し、同リポジトリへの書き込み・管理権限を確認しています。

公開URL：<https://thousand1010.github.io/>。`main` の更新時は **Deploy GitHub Pages** が計算・Chrome・WebKitのテストを実施し、成功後に `site/` だけを公開します。デプロイ結果は同リポジトリのActionsから確認できます。
