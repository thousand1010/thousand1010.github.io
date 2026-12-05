// This script still runs when an ES module or one of its imports fails to load.
setTimeout(() => {
  const status = document.getElementById('status');
  if (status?.textContent !== '初期化中…') return;
  status.textContent = 'JavaScriptの初期化に失敗';
  const error = document.getElementById('connection-error');
  error.textContent = '計算コードを読み込めませんでした。ページを再読み込みしてください。HTMLファイルを直接開かず、公開サイトのURLからアクセスしてください。';
  error.hidden = false;
}, 12000);
