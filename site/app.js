import { calculate, priceTick, quantityForBudget } from './calculator.js';
import { loadMarket } from './api.js';
import { createCoinPicker } from './coin-picker.js';

const $ = id => document.getElementById(id);
const form = $('calculator');
const inputNames = [...form.elements].map(e => e.name).filter(Boolean);
const storageKey = 'hyperliquid-roi-inputs-v5';
const marketKey = 'hyperliquid-roi-market-v5';
const favoriteKey = 'hyperliquid-roi-favorites-v1';
const defaults = values();
let assets = [], lastUpdate = 0, transport = '', busy = false, stopped = false, timer;
let lastError = '', cached = false;
let persistenceEnabled = true;
let lastResult = null;
let manualAsset = {name:'BTC',szDecimals:5,maxLeverage:40};
let activeCoin = 'BTC';
let favoriteCoins = new Set(), coinPicker;
const money = v => `${format(v, 4)} USDC`;
function format(value, digits = 8) {
  if (value == null) return '—';
  const text = typeof value.toFixed === 'function' && typeof value !== 'number' ? value.toFixed() : String(value);
  const number = Number(text);
  if (!Number.isFinite(number)) return '—';
  return number.toLocaleString('en-US', {maximumFractionDigits:digits});
}
const percent = (value,digits=4) => `${format(value,digits)}%`;
function setValue(name,value) {
  const field=form.elements.namedItem(name);
  if(field.type==='checkbox')field.checked=value==='on';else field.value=String(value);
}
function values() { return {...Object.fromEntries(new FormData(form)),autoUpdate:$('autoUpdate').checked?'on':'off'}; }
function selectedAsset() { return assets.find(a => a.name.toUpperCase() === $('coin').value.trim().toUpperCase()); }
function inputAsset(input = values()) { return selectedAsset() ?? {...manualAsset,szDecimals:Number(input.szDecimals),maxLeverage:Number(input.maxLeverage)}; }
function automatic() { return $('autoUpdate').checked; }
function scheduleRefresh() {
  clearTimeout(timer);
  if (automatic() && !stopped && !document.hidden) timer=setTimeout(refresh,15000);
}
function safeRead(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }
function safeWrite(key,value) {
  if (!persistenceEnabled) return;
  try { localStorage.setItem(key,JSON.stringify(value)); }
  catch { $('storage-note').textContent = '端末内保存が利用できません。計算は続けられます。'; }
}
function save() { safeWrite(storageKey,values()); }
function populateCoins() {
  coinPicker?.refresh();
  $('universe').textContent=assets.length?`${assets.length}銘柄 / 標準Perps`:'公開API未取得 / 手動仕様を使用';
}
function updateCoin() {
  const asset=selectedAsset();
  const name=asset?.name ?? $('coin').value.trim().toUpperCase();
  if(asset && name!==activeCoin){setValue('priceMode','follow');activeCoin=name;}
  if(!assets.length && name)manualAsset.name=name;
  persistenceEnabled=true;applyMarket();render();save();
  coinPicker?.refresh();
}
function applyMarket() {
  const a = selectedAsset();
  if (!a) return;
  setValue('mark',a.mark); setValue('oracle',a.oracle);
  setValue('szDecimals',a.szDecimals); setValue('maxLeverage',a.maxLeverage);
  if ($('priceMode').value === 'follow') setValue('entry',$('referencePrice').value === 'mid' ? (a.mid ?? a.mark) : a.mark);
  if ($('fundingSource').value === 'live') setValue('fundingRate',Number(a.funding) * 100);
}
function renderMarket() {
  const a = selectedAsset();
  const unit = a?.name ?? ($('coin').value.trim().toUpperCase() || manualAsset.name);
  $('quantity-unit').textContent = unit;
  $('market-mark').textContent = a ? `$${format(a.mark)}` : '—';
  const funding=a?Number(a.funding)*100:null;
  $('market-funding').textContent = funding==null?'—':`${funding>0?'+':''}${funding.toFixed(6)}%`;
  const change = a ? (Number(a.mark)/Number(a.prevDay)-1)*100 : null;
  $('market-change').textContent = change == null ? '—' : `${change>0?'+':''}${change.toFixed(2)}%`;
  $('market-mid').textContent=a?.mid==null?'—':`$${format(a.mid)}`;
  $('market-oracle').textContent=a?`$${format(a.oracle)}`:'—';
  $('market-volume').textContent=a?format(a.volume,0):'—';
  $('market-oi').textContent=a?format(a.openInterest,3):'—';
  $('market-max-leverage').textContent=a?`${a.maxLeverage}x`:'—';
  $('market-lot').textContent=a?format(10**(-a.szDecimals),10):'—';
  $('market-cross').textContent = a ? ((a.onlyIsolated || ['strictIsolated','noCross'].includes(a.marginMode)) ? 'クロス非対応' : 'クロス対応（メタ情報）') : '—';
  $('market-tiers').textContent = a ? '建玉額別の上限：' + a.marginTiers.map(t=>`${format(t.lowerBound,0)} USDC以上 → ${t.maxLeverage}倍`).join(' / ') : '建玉額別制限：未取得';
  let tick = '—';
  try { tick = format(priceTick($('entry').value,Number($('szDecimals').value))); } catch {}
  $('asset-rules').textContent = `${a ? 'API仕様' : '手動仕様'} · 数量は小数${$('szDecimals').value}桁 · 入力価格付近の価格刻み ${tick} · 銘柄上限 ${$('maxLeverage').value}倍`;
  for (const key of ['mark','oracle','szDecimals','maxLeverage']) $(key).readOnly = !!a;
  $('entry').readOnly = $('priceMode').value === 'follow';
  $('priceMode').options[0].textContent=$('referencePrice').value==='mid'
    ? '現在のMid価格（なければMark）に自動追従（新規取引の試算）'
    : '現在のMark価格に自動追従（新規取引の試算）';
  const followsMid = a?.mid != null && $('referencePrice').value === 'mid';
  $('follow-source').textContent = $('priceMode').value === 'fixed'
    ? '固定価格で新規約定したと仮定します。新規スリッページは加算しません。'
    : `${followsMid ? 'Mid' : 'Mark'}価格に追従中${a && !followsMid && $('referencePrice').value === 'mid' ? '（Mid未取得のため代用）' : ''}。現在価格は実際の約定価格とは異なります。`;
  $('fundingRate').readOnly = $('fundingSource').value === 'live' && !!a;
  $('entrySlip').readOnly = $('priceMode').value === 'fixed' || $('entryOrder').value !== 'market';
  $('exitSlip').readOnly = $('exitOrder').value !== 'market';
}
function signed(id,value,unit) {
  $(id).textContent = unit === '%' ? percent(value) : money(value);
  $(id).classList.toggle('positive',Number(value)>0);
  $(id).classList.toggle('negative',Number(value)<0);
}
function render() {
  lastResult=null;
  $('copy-status').textContent='';
  renderMarket();
  try {
    const input = values();
    if(assets.length && !selectedAsset())throw new Error('銘柄候補から有効な標準Perpsを選択してください。');
    if (!Number.isInteger(Number(input.szDecimals)) || Number(input.szDecimals)<0 || Number(input.szDecimals)>6 ||
      !Number.isInteger(Number(input.maxLeverage)) || Number(input.maxLeverage)<1 || Number(input.maxLeverage)>100) {
      throw new Error('手動仕様の数量小数桁数は0〜6、最大レバレッジは1〜100の整数で指定してください。');
    }
    const asset = inputAsset(input);
    const r = calculate(input,asset);
    lastResult={input,asset,result:r};
    $('calculation-error').hidden = true;
    $('result-content').hidden = false;
    $('target-price').textContent = format(r.price, 6);
    $('target-description').textContent = `${asset.name} · ${input.side.toUpperCase()} · ${input.side==='long'?'切り上げ':'切り下げ'}済み · 想定決済価格 ${format(r.exitFill,8)}`;
    $('target-roe').textContent = percent(r.grossRoe);
    signed('net-profit',r.net); signed('net-roe',r.netRoe,'%'); signed('account-roi',r.accountRoi,'%');
    for (const [id,key] of [['gross','gross'],['entry-fee','entryFee'],['exit-fee','exitFee'],['funding-cost','funding'],['confirmed-funding','confirmedFunding'],['predicted-funding','predictedFunding'],['slippage-cost','slippage'],['other-cost','otherCosts'],['notional','notional'],['entry-margin','entryMargin'],['required-margin','requiredMargin'],['available','available']]) $(id).textContent = money(r[key]);
    $('break-even').textContent = r.breakEven ? format(r.breakEven,6) : '正の価格範囲に分岐点なし';
    signed('current-roe',r.currentRoe,'%'); signed('current-net',r.current.net);
    $('margin-usage').textContent = percent(r.usage);
    $('usage-bar').style.width = `${Math.max(0,Math.min(100,Number(r.usage)))}%`;
    $('usage-bar').style.backgroundColor = r.available.lt(0) ? 'var(--red)' : 'var(--mint)';
    const warnings = [...r.warnings];
    if (!selectedAsset()) warnings.unshift('市場データ・銘柄仕様は手動値です。実際の取引条件を確認してください。');
    if (lastUpdate && Date.now()-lastUpdate>60000) warnings.unshift('古い市場データを使用しています。');
    $('warnings').replaceChildren(...warnings.map(text => {const li=document.createElement('li');li.textContent=text;return li;}));
  } catch (error) {
    $('calculation-error').textContent = error.message;
    $('calculation-error').hidden = false;
    $('result-content').hidden = true;
    for (const id of ['notional','entry-margin','required-margin','margin-usage','available']) $(id).textContent='—';
    $('warnings').replaceChildren(); $('usage-bar').style.width='0%';
  }
}
function renderStatus() {
  const stale = lastUpdate && Date.now()-lastUpdate>60000;
  $('stale').hidden = !stale;
  $('status').className = `status${lastUpdate && !stale && !lastError && !cached ? ' live' : ''}`;
  if (!busy) $('status').textContent = lastError ? '接続失敗 · 手動計算可能' : cached ? `保存済みデータ · ${automatic() ? '再接続中' : '自動更新停止'}` : lastUpdate ? `${stale ? 'データが古い / 更新待ち' : '公開API 接続中'}${automatic() ? '' : ' · 自動更新停止'}` : '手動計算モード';
  $('updated').textContent = lastUpdate ? `最終取得：${new Date(lastUpdate).toLocaleString('ja-JP')}` : '最終取得：未取得';
  if(!busy)$('connection-detail').textContent=lastUpdate?`${cached?'前回取得分':`取得成功: ${transport}`} / 公開データのみ`:'';
  $('connection-error').textContent = lastError ? `${lastError} ${automatic() ? '自動更新中は15秒後に再試行します。' : '今すぐ更新で再試行できます。'}固定価格・手動Fundingで計算を継続できます。` : '';
  $('connection-error').hidden = !lastError;
}
async function refresh() {
  if (busy || stopped) return;
  busy = true; $('refresh').disabled = true;
  $('status').textContent = '取得中…';
  $('connection-detail').textContent='HTTPS で取得中…';
  try {
    const result = await loadMarket({onFallback:message => { $('connection-detail').textContent='WebSocketで再試行中…'; $('connection-error').textContent=message; $('connection-error').hidden=false; }});
    assets = result.assets; transport = result.transport; lastUpdate = Date.now(); lastError = ''; cached=false;
    safeWrite(marketKey,{assets,lastUpdate,transport});
    populateCoins();
    const selected=selectedAsset();
    if(selected){setValue('coin',selected.name);activeCoin=selected.name;}
    applyMarket(); save();
  } catch (error) {
    lastError = error.message;
    $('manual-settings').open = !assets.length;
  } finally {
    busy=false; $('refresh').disabled=false; renderStatus(); render();
    scheduleRefresh();
  }
}

try {
  const storedFavorites=safeRead(favoriteKey);
  if(Array.isArray(storedFavorites))favoriteCoins=new Set(storedFavorites.slice(0,5000)
    .filter(name=>typeof name==='string' && /^[A-Z0-9._-]{1,64}$/i.test(name)).map(name=>name.toUpperCase()));
  coinPicker=createCoinPicker({root:$('coin-picker'),input:$('coin'),toggle:$('coin-toggle'),menu:$('coin-menu'),
    getCoins:()=>(assets.length?assets:[manualAsset]).map(asset=>asset.name),
    isFavorite:name=>favoriteCoins.has(name.toUpperCase()),
    onFavorite:name=> {
      const key=name.toUpperCase();
      if(favoriteCoins.has(key))favoriteCoins.delete(key);else favoriteCoins.add(key);
      persistenceEnabled=true;safeWrite(favoriteKey,[...favoriteCoins]);
    },
    onSelect:name=>{setValue('coin',name);updateCoin();}
  });
  const saved=safeRead(storageKey);
  if (saved && typeof saved==='object') {
    for (const key of inputNames) if (key in saved && typeof saved[key]==='string') setValue(key,saved[key]);
    if (saved.coin) {manualAsset.name=saved.coin;activeCoin=saved.coin;setValue('coin',saved.coin);}
  }
  const market=safeRead(marketKey);
  // Saved market data remains visibly dated; it is never labelled as live.
  if (market && Array.isArray(market.assets) && Number.isFinite(market.lastUpdate) && market.lastUpdate<=Date.now() &&
    market.assets.every(a=>a.name && a.marginTiers && Number.isInteger(a.szDecimals))) {
    assets=market.assets;lastUpdate=market.lastUpdate;transport=market.transport;cached=true;
  }
  populateCoins();applyMarket();renderStatus();render();
  form.addEventListener('input',event=> {
    if (event.target.id==='coin') {updateCoin();return;}
    persistenceEnabled=true;
    if (['priceMode','fundingSource','referencePrice'].includes(event.target.id)) applyMarket();
    if (event.target.id==='autoUpdate') {
      scheduleRefresh();
      if (automatic()) refresh();
      renderStatus();
    }
    if (event.target.id==='mark' && !selectedAsset() && $('priceMode').value==='follow') setValue('entry',$('mark').value);
    render();save();
  });
  $('coin').addEventListener('change',()=> {
    const asset=selectedAsset();if(asset)setValue('coin',asset.name);
    updateCoin();
  });
  form.addEventListener('submit',e=>e.preventDefault());
  $('refresh').addEventListener('click',()=>{clearTimeout(timer);refresh();});
  $('reset').addEventListener('click',()=> {
    persistenceEnabled=true;
    const coin=$('coin').value;
    for (const [key,val] of Object.entries(defaults)) if(key!=='coin')setValue(key,val);
    $('coin').value=coin;populateCoins();applyMarket();render();save();
    scheduleRefresh();renderStatus();
  });
  document.querySelectorAll('[data-budget]').forEach(button=>button.addEventListener('click',()=> {
    try {
      const input=values();
      setValue('quantity',quantityForBudget(input,inputAsset(input),button.dataset.budget).toFixed());
      persistenceEnabled=true;render();save();
      $('budget-note').textContent='余力から数量を設定しました。実際の発注可能数量や、他の建玉・損益は別途確認してください。';
    } catch(error) { $('budget-note').textContent=error.message; }
  }));
  $('copy-result').addEventListener('click',async()=> {
    if(!lastResult)return;
    const {input,asset,result:r}=lastResult;
    const message=`${asset.name} ${input.side.toUpperCase()} ${input.leverage}x CROSS\n数量: ${input.quantity}\nエントリー: ${input.entry}\n最低利確価格: ${r.price.toFixed()} USDC\n想定決済価格: ${r.exitFill.toFixed()} USDC\nROE（費用前）: ${percent(r.grossRoe)}\n純利益: ${money(r.net)}\nFunding合計: ${money(r.funding)}\n予測Funding受取: ${input.fundingCredit==='include' ? '利益に含める' : '利益に含めない'}\n市場データ: ${lastUpdate ? new Date(lastUpdate).toLocaleString('ja-JP') : '手動'}\n試算です。約定・利益を保証しません。`;
    try {await navigator.clipboard.writeText(message);$('copy-status').textContent='コピーしました';}
    catch {
      const text=document.createElement('textarea');text.value=message;text.readOnly=true;document.body.append(text);text.select();
      let ok=false;try {ok=document.execCommand('copy');} catch {} finally {text.remove();}
      $('copy-status').textContent=ok?'コピーしました':'コピーできませんでした';
    }
  });
  $('clear-storage').addEventListener('click',()=> {
    try {localStorage.removeItem(storageKey);localStorage.removeItem(marketKey);localStorage.removeItem(favoriteKey);favoriteCoins.clear();coinPicker.refresh(true);persistenceEnabled=false;$('storage-note').textContent='入力・お気に入りの保存データを消去しました。次の変更から保存を再開します。';}
    catch {$('storage-note').textContent='端末の保存領域にアクセスできません。';}
  });
  document.addEventListener('visibilitychange',()=> {
    clearTimeout(timer);
    if (!document.hidden) {renderStatus();render();if(automatic())refresh();}
  });
  window.addEventListener('online',()=>{if(automatic())refresh();});
  window.addEventListener('pagehide',()=>{stopped=true;clearTimeout(timer);});
  window.addEventListener('pageshow',event=>{if(event.persisted){stopped=false;renderStatus();if(automatic())refresh();}});
  setInterval(()=>{renderStatus();if(lastUpdate && Date.now()-lastUpdate>60000)render();},5000);
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('./service-worker.js').catch(()=>{});
  if(automatic())refresh();
} catch (error) {
  $('status').textContent='初期化失敗';
  $('connection-error').textContent=`初期化エラー: ${error.message}。再読み込みしてください。`;
  $('connection-error').hidden=false;
}
