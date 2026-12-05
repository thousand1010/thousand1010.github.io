export const API_URL = 'https://api.hyperliquid.xyz/info';
export const WS_URL = 'wss://api.hyperliquid.xyz/ws';
export const REQUEST = Object.freeze({ type: 'metaAndAssetCtxs' });

function numeric(value, name, positive = false) {
  if (value == null || value === '' || !Number.isFinite(Number(value)) || (positive && Number(value) <= 0)) {
    throw new Error(`API応答の${name}が不正です。`);
  }
  return String(value);
}

export function parseMarketData(payload) {
  if (!Array.isArray(payload) || !Array.isArray(payload[0]?.universe) || !Array.isArray(payload[1]) ||
    payload[0].universe.length !== payload[1].length) throw new Error('API応答の銘柄一覧と市場データが一致しません。');
  const tables = new Map(payload[0].marginTables ?? []);
  const assets = payload[0].universe.map((a, i) => {
    // Never filter before pairing: contexts use original universe indices.
    if (a.isDelisted || a.name?.includes(':')) return null;
    const c = payload[1][i];
    if (!a.name || !Number.isInteger(a.szDecimals) || a.szDecimals < 0 || a.szDecimals > 6 ||
      !Number.isInteger(a.maxLeverage) || a.maxLeverage < 1) throw new Error('API応答の銘柄仕様が不正です。');
    const marginTiers = (tables.get(a.marginTableId)?.marginTiers ?? [{lowerBound:'0', maxLeverage:a.maxLeverage}])
      .map(t => ({lowerBound:numeric(t.lowerBound, '証拠金階層'), maxLeverage:Number(t.maxLeverage)}))
      .sort((a,b) => Number(a.lowerBound) - Number(b.lowerBound));
    if (marginTiers.some(t => !Number.isInteger(t.maxLeverage) || t.maxLeverage < 1 || Number(t.lowerBound) < 0)) {
      throw new Error('API応答のレバレッジ制限が不正です。');
    }
    return {...a, marginTiers, mark:numeric(c.markPx,'Mark価格',true),
      mid:c.midPx == null ? null : numeric(c.midPx,'Mid価格',true), oracle:numeric(c.oraclePx,'Oracle価格',true),
      funding:numeric(c.funding,'Funding'), prevDay:numeric(c.prevDayPx,'前日価格',true),
      volume:numeric(c.dayNtlVlm,'出来高'), openInterest:numeric(c.openInterest,'建玉数量')};
  }).filter(Boolean);
  if (!assets.length) throw new Error('APIから有効な標準Perpsを取得できませんでした。');
  return assets;
}

export async function fetchHttp({fetchImpl = globalThis.fetch, timeout = 8000} = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetchImpl(API_URL, {method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify(REQUEST), signal:controller.signal, credentials:'omit', cache:'no-store'});
    if (!response.ok) throw new Error(`HTTP ${response.status}${response.status === 429 ? '（アクセス制限）' : ''}`);
    return parseMarketData(await response.json());
  } catch (error) {
    throw new Error(error.name === 'AbortError' ? 'HTTPS応答が8秒以内にありません。' : `HTTPS: ${error.message}`);
  } finally { clearTimeout(timer); }
}

let requestId = 0;
export function fetchWebSocket({WebSocketImpl = globalThis.WebSocket, timeout = 8000} = {}) {
  return new Promise((resolve, reject) => {
    let socket;
    let settled = false;
    const id = ++requestId;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (socket) { socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null; socket.close(); }
      error ? reject(error) : resolve(value);
    };
    const timer = setTimeout(() => finish(new Error('WebSocketの応答が8秒以内にありません。')), timeout);
    try {
      socket = new WebSocketImpl(WS_URL);
      socket.onopen = () => socket.send(JSON.stringify({method:'post',id,request:{type:'info',payload:REQUEST}}));
      socket.onmessage = event => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.channel !== 'post' || msg.data?.id !== id) return;
          const response = msg.data.response;
          if (response.type === 'error') throw new Error(String(response.payload));
          if (response.type !== 'info' || response.payload?.type !== REQUEST.type) throw new Error('WebSocket応答形式が不正です。');
          finish(null, parseMarketData(response.payload.data));
        } catch (error) { finish(new Error(`WebSocket: ${error.message}`)); }
      };
      socket.onerror = () => finish(new Error('WebSocket接続失敗。通信環境・アクセス制限を確認してください。'));
      socket.onclose = () => finish(new Error('WebSocketが応答前に切断されました。'));
    } catch (error) { finish(error); }
  });
}

export async function loadMarket(options = {}) {
  try { return {assets:await fetchHttp(options), transport:'HTTPS'}; }
  catch (httpError) {
    options.onFallback?.(httpError.message);
    try { return {assets:await fetchWebSocket(options), transport:'WebSocket'}; }
    catch (wsError) { throw new Error(`${httpError.message} / ${wsError.message}`); }
  }
}
