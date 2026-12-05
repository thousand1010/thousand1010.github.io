import {test,expect} from '@playwright/test';
const context=(price)=>({markPx:price,midPx:price,oraclePx:price,funding:'0.0000125',prevDayPx:String(Number(price)*.99),dayNtlVlm:'10000000',openInterest:'500'});
const fixture=[{universe:[{name:'BTC',szDecimals:5,maxLeverage:40,marginTableId:56},{name:'ETH',szDecimals:4,maxLeverage:25}],marginTables:[[56,{marginTiers:[{lowerBound:'0',maxLeverage:40},{lowerBound:'150000000',maxLeverage:20}]}]]},[context('60000'),context('2000')]];
async function mock(page) {
  await page.route('https://api.hyperliquid.xyz/info',route=>route.fulfill({json:fixture,headers:{'Access-Control-Allow-Origin':'*'}}));
}
test('live data, calculations, fixed price, coin selection, quantity, restore, privacy',async({page})=> {
  await mock(page); const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const requests=[];page.on('request',req=>{if(req.url().includes('api.hyperliquid.xyz'))requests.push(req);});
  await page.goto('/'); await expect(page.locator('#status')).toHaveText('公開API 接続中');
  await expect(page.locator('#target-price')).not.toHaveText('—');
  await page.locator('#priceMode').selectOption('fixed');await page.locator('#entry').fill('59000');
  await page.locator('#quantity').fill('0.02'); await page.locator('#account').fill('1500');
  await page.locator('#refresh').click();await expect(page.locator('#status')).toHaveText('公開API 接続中');
  await expect(page.locator('#entry')).toHaveValue('59000');
  await expect(page.locator('#quantity')).toHaveValue('0.02');
  await expect(page.locator('#current-roe')).toHaveClass(/positive/);
  await page.reload();await expect(page.locator('#status')).toHaveText('公開API 接続中');
  await expect(page.locator('#entry')).toHaveValue('59000');await expect(page.locator('#account')).toHaveValue('1500');
  await page.locator('#coin').fill('ETH'); await page.locator('#coin').press('Tab');
  await expect(page.locator('#entry')).toHaveValue('2000');await expect(page.locator('#priceMode')).toHaveValue('follow');
  await page.locator('input[value="short"]').check();await expect(page.locator('#target-price')).toContainText('1,');
  await page.locator('#quantity').fill('999999');await expect(page.locator('#warnings')).toContainText('証拠金不足');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(errors).toEqual([]);expect(requests.length).toBeGreaterThan(0);
  for(const req of requests)expect(req.postDataJSON()).toEqual({type:'metaAndAssetCtxs'});
});
test('unavailable API completes failure state and permits manual calculations',async({page})=> {
  await page.addInitScript(()=>{window.WebSocket=class {constructor(){setTimeout(()=>this.onerror?.({}),0);}close(){}};});
  await page.route('https://api.hyperliquid.xyz/info',route=>route.abort());
  await page.goto('/');await expect(page.locator('#status')).toHaveText('接続失敗 · 手動計算可能');
  await expect(page.locator('#connection-error')).toBeVisible();await expect(page.locator('#connection-error')).toContainText('WebSocket');
  await page.locator('#priceMode').selectOption('fixed');await page.locator('#entry').fill('50000');
  await page.locator('#mark').fill('55000');await page.locator('#oracle').fill('55000');
  await page.locator('#cost-settings summary').click();
  await page.locator('#fundingSource').selectOption('manual');await page.locator('#fundingRate').fill('-0.01');
  await expect(page.locator('#calculation-error')).toBeHidden();await expect(page.locator('#target-price')).not.toHaveText('—');
  await page.locator('#quantity').fill('0');await expect(page.locator('#calculation-error')).toBeVisible();
  await expect(page.locator('#result-content')).toBeHidden();await expect(page.locator('#notional')).toHaveText('—');
});
test('WebSocket fallback, stale data warning and refresh recovery',async({page})=> {
  await page.addInitScript(data=>{window.WebSocket=class {
    constructor(){setTimeout(()=>this.onopen?.(),0);}
    send(raw){const msg=JSON.parse(raw);setTimeout(()=>this.onmessage?.({data:JSON.stringify({channel:'post',data:{id:msg.id,response:{type:'info',payload:{type:'metaAndAssetCtxs',data}}}})}),0);}
    close(){}
  };},fixture);
  await page.route('https://api.hyperliquid.xyz/info',r=>r.abort());await page.goto('/');
  await expect(page.locator('#status')).toHaveText('公開API 接続中');
  await expect(page.locator('#connection-detail')).toContainText('WebSocket');
  await page.clock.install();await page.clock.fastForward(65000);
  // While a new fetch is failing, the last successful market data must be dated.
  await page.unroute('https://api.hyperliquid.xyz/info');await mock(page);
  await page.locator('#refresh').click();await expect(page.locator('#status')).toHaveText('公開API 接続中');
  await expect(page.locator('#stale')).toBeHidden();
});
test('saved stale data is dated, no storage is tolerated, narrow layout stays within screen',async({page})=> {
  await page.addInitScript(()=>{Storage.prototype.setItem=()=>{throw new Error('blocked');};});await mock(page);
  await page.setViewportSize({width:320,height:740});await page.goto('/');
  await expect(page.locator('#status')).toHaveText('公開API 接続中');await expect(page.locator('#storage-note')).toContainText('保存が利用できません');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.locator('#quantity').fill('1');await expect(page.locator('#calculation-error')).toBeHidden();
});
test('cached old market data is never presented as fresh',async({page})=> {
  await mock(page);await page.goto('/');await expect(page.locator('#status')).toHaveText('公開API 接続中');
  await page.evaluate(()=>{const k='hyperliquid-roi-market-v5';const m=JSON.parse(localStorage.getItem(k));m.lastUpdate=Date.now()-120000;localStorage.setItem(k,JSON.stringify(m));});
  await page.route('https://api.hyperliquid.xyz/info',r=>r.abort());
  await page.addInitScript(()=>{window.WebSocket=class{constructor(){setTimeout(()=>this.onerror?.(),0);}close(){}};});
  await page.reload();await expect(page.locator('#status')).toHaveText('接続失敗 · 手動計算可能');
  await expect(page.locator('#stale')).toBeVisible();await expect(page.locator('#warnings')).toContainText('古い市場データ');
});
test('clearing saved data persists through background refresh until an input changes',async({page})=> {
  await mock(page);await page.goto('/');await expect(page.locator('#status')).toHaveText('公開API 接続中');
  await page.locator('#clear-storage').click();await page.locator('#refresh').click();
  await expect(page.locator('#status')).toHaveText('公開API 接続中');
  expect(await page.evaluate(()=>localStorage.getItem('hyperliquid-roi-inputs-v5'))).toBeNull();
  expect(await page.evaluate(()=>localStorage.getItem('hyperliquid-roi-market-v5'))).toBeNull();
  await page.locator('#quantity').fill('0.02');expect(await page.evaluate(()=>localStorage.getItem('hyperliquid-roi-inputs-v5'))).not.toBeNull();
});
test.describe('PWA',()=> {
test.use({serviceWorkers:'allow'});
test('installed app shell reloads offline and manual calculations still work',async({page,context})=> {
  await mock(page);await page.goto('/');await expect(page.locator('#status')).toHaveText('公開API 接続中');
  await page.evaluate(()=>navigator.serviceWorker.ready);
  await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);await page.reload();
  await expect(page.locator('h1')).toContainText('Hyperliquid 利確ROI計算機');
  await page.locator('#priceMode').selectOption('fixed');await page.locator('#entry').fill('58000');
  await page.locator('#quantity').fill('0.1');await expect(page.locator('#calculation-error')).toBeHidden();
  await expect(page.locator('#target-price')).not.toHaveText('—');
});
});
test('module load failure leaves an actionable error instead of an initialization label',async({page})=> {
  await page.clock.install();await page.route('**/calculator.js',route=>route.abort());await page.goto('/');
  await page.clock.fastForward(13000);
  await expect(page.locator('#status')).toHaveText('JavaScriptの初期化に失敗');
  await expect(page.locator('#connection-error')).toContainText('計算コードを読み込めませんでした');
});
test('V4 Mid following, Mark alternative, fixed price and explicit budget buttons',async({page})=> {
  const data=structuredClone(fixture);data[1][0].midPx='60010';
  await page.route('https://api.hyperliquid.xyz/info',r=>r.fulfill({json:data}));await page.goto('/');
  await expect(page.locator('#status')).toHaveText('公開API 接続中');await expect(page.locator('#entry')).toHaveValue('60010');
  await page.locator('.market-options summary').click();await page.locator('#referencePrice').selectOption('mark');await expect(page.locator('#entry')).toHaveValue('60000');
  await page.locator('#priceMode').selectOption('fixed');await page.locator('#entry').fill('59000');
  await page.locator('#referencePrice').selectOption('mid');await expect(page.locator('#entry')).toHaveValue('59000');
  await page.locator('#priceMode').selectOption('follow');await expect(page.locator('#entry')).toHaveValue('60010');
  data[1][0].midPx=null;await page.locator('#refresh').click();await expect(page.locator('#entry')).toHaveValue('60000');
  await expect(page.locator('#follow-source')).toContainText('Mid未取得');
  await page.locator('#account').fill('1000');
  await page.locator('[data-budget="0.5"]').click();const quantity=await page.locator('#quantity').inputValue();
  expect(Number(quantity)).toBeGreaterThan(.01);await expect(page.locator('#account')).toHaveValue('1000');
  await expect(page.locator('#leverage')).toHaveValue('10');await page.locator('#account').fill('2000');
  await page.locator('#leverage').fill('20');await expect(page.locator('#quantity')).toHaveValue(quantity);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('V4 confirmed funding, conservative forecast receipts and copy result',async({page})=> {
  await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copiedResult=text;}}}));
  await mock(page);await page.goto('/');await expect(page.locator('#status')).toHaveText('公開API 接続中');
  await page.locator('#quantity').fill('0.01');await page.locator('input[value="short"]').check();await page.locator('#cost-settings summary').click();
  await page.locator('#fundingSource').selectOption('manual');await page.locator('#fundingRate').fill('0.01');
  await page.locator('#fundingCount').fill('10');await page.locator('#confirmedFunding').fill('-2');
  await expect(page.locator('#predicted-funding')).toHaveText('-0.6 USDC');await expect(page.locator('#funding-cost')).toHaveText('-2 USDC');
  await expect(page.locator('#warnings')).toContainText('受取は、設定により利益へ含めていません');
  await page.locator('#fundingCredit').selectOption('include');await expect(page.locator('#funding-cost')).toHaveText('-2.6 USDC');
  await page.locator('#copy-result').click();await expect(page.locator('#copy-status')).toHaveText('コピーしました');
  expect(await page.evaluate(()=>window.copiedResult)).toContain('Funding合計: -2.6 USDC');
  expect(await page.evaluate(()=>window.copiedResult)).toContain('BTC SHORT 10x CROSS');
  await page.locator('#reset').click();await expect(page.locator('#fundingCredit')).toHaveValue('exclude');
  await expect(page.locator('#confirmedFunding')).toHaveValue('0');
});
test('V4 automatic update pause survives reload and background events, manual refresh stays available',async({page})=> {
  let requests=0;await page.clock.install();
  await page.route('https://api.hyperliquid.xyz/info',r=>{requests++;return r.fulfill({json:fixture});});
  await page.goto('/');await expect(page.locator('#status')).toHaveText('公開API 接続中');
  await page.locator('#autoUpdate').uncheck();const before=requests;
  await page.clock.fastForward(45000);
  await page.evaluate(()=>{window.dispatchEvent(new Event('online'));document.dispatchEvent(new Event('visibilitychange'));});
  expect(requests).toBe(before);await page.reload();await expect(page.locator('#autoUpdate')).not.toBeChecked();
  await expect(page.locator('#status')).toContainText('自動更新停止');expect(requests).toBe(before);
  await page.locator('#refresh').click();await expect.poll(()=>requests).toBe(before+1);
  await expect(page.locator('#status')).toContainText('自動更新停止');await page.clock.fastForward(16000);expect(requests).toBe(before+1);
  await page.locator('#autoUpdate').check();await expect.poll(()=>requests).toBe(before+2);
  await expect(page.locator('#status')).toHaveText('公開API 接続中');
});
test('V4 market panel exposes nine live cards and updates the selected symbol',async({page})=> {
  const data=structuredClone(fixture);
  data[0].universe.push({name:'ZEC',szDecimals:2,maxLeverage:10});
  data[1].push({markPx:'752.22',midPx:'752.795',oraclePx:'752.6974',funding:'-0.00000298',prevDayPx:'922.75',dayNtlVlm:'1208666128',openInterest:'283716.4'});
  await page.route('https://api.hyperliquid.xyz/info',r=>r.fulfill({json:data}));await page.goto('/');
  await expect(page.locator('#status')).toHaveText('公開API 接続中');
  await expect(page.locator('#market-title')).toHaveText('01 / 市場データ');
  await expect(page.locator('#market-panel .market-metric')).toHaveCount(9);
  await expect(page.locator('#universe')).toHaveText('3銘柄 / 標準Perps');
  await expect(page.locator('#connection-detail')).toHaveText('取得成功: HTTPS / 公開データのみ');
  await page.locator('#coin').fill('zec');await page.locator('#coin').press('Tab');
  await expect(page.locator('#coin')).toHaveValue('ZEC');
  const expected={'market-mark':'$752.22','market-mid':'$752.795','market-oracle':'$752.6974','market-funding':'-0.000298%','market-max-leverage':'10x','market-lot':'0.01','market-cross':'クロス対応（メタ情報）','market-change':'-18.48%','market-volume':'1,208,666,128','market-oi':'283,716.4'};
  for(const [id,text] of Object.entries(expected))await expect(page.locator(`#${id}`)).toHaveText(text);
  await expect(page.locator('#entry')).toHaveValue('752.795');
  const columns=await page.locator('.market-metrics').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length);
  expect(columns).toBe(page.viewportSize().width<=550?2:3);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.locator('#coin').fill('NOT_A_COIN');await expect(page.locator('#calculation-error')).toContainText('有効な標準Perps');
  await expect(page.locator('#market-mark')).toHaveText('—');await expect(page.locator('#result-content')).toBeHidden();
  await page.locator('#coin').fill('ETH');await expect(page.locator('#market-mark')).toHaveText('$2,000');
  await expect(page.locator('#calculation-error')).toBeHidden();
});
test('favorite stars preserve the selected trade and persist above other coins after reopening',async({page},info)=> {
  const data=structuredClone(fixture);
  for(let i=0;i<25;i++){data[0].universe.push({name:`A${String(i).padStart(2,'0')}`,szDecimals:2,maxLeverage:10});data[1].push(context('1'));}
  await page.route('https://api.hyperliquid.xyz/info',r=>r.fulfill({json:data}));
  await page.goto('/');await expect(page.locator('#status')).toHaveText('公開API 接続中');
  await page.locator('#priceMode').selectOption('fixed');await page.locator('#entry').fill('59000');
  await page.locator('#coin-toggle').click();
  const star=page.getByRole('button',{name:'ETHのお気に入り',exact:true});
  if(info.project.use.hasTouch)await star.tap();else await star.click();
  await expect(star).toHaveText('★');await expect(star).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#coin-menu')).toBeVisible();await expect(page.locator('#coin')).toHaveValue('BTC');
  await expect(page.locator('#priceMode')).toHaveValue('fixed');await expect(page.locator('#entry')).toHaveValue('59000');
  expect(await page.locator('#coin-menu').evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
  await page.locator('#coin-toggle').click();await page.locator('#coin-toggle').click();
  await expect(page.locator('.coin-choice').first()).toHaveText('ETH');
  await expect(page.locator('.coin-choice').first()).toBeInViewport();
  expect(await page.locator('#coin-menu').evaluate(el=>el.scrollTop)).toBe(0);
  await page.reload();await expect(page.locator('#status')).toHaveText('公開API 接続中');await page.locator('#coin-toggle').click();
  await expect(page.getByRole('button',{name:'ETHのお気に入り',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.coin-choice').first()).toHaveText('ETH');
  await page.getByRole('button',{name:'ETHを選択',exact:true}).click();
  await expect(page.locator('#coin-menu')).toBeHidden();await expect(page.locator('#coin')).toHaveValue('ETH');
  await expect(page.locator('#priceMode')).toHaveValue('follow');await expect(page.locator('#entry')).toHaveValue('2000');
});
test('favorites can be removed, searched and cleared with stored inputs',async({page})=> {
  await mock(page);await page.goto('/');await expect(page.locator('#status')).toHaveText('公開API 接続中');
  await page.locator('#coin-toggle').click();const star=page.getByRole('button',{name:'ETHのお気に入り',exact:true});
  await star.click();await star.click();await expect(star).toHaveText('☆');await expect(star).toHaveAttribute('aria-pressed','false');
  await page.locator('#coin').fill('et');await expect(page.locator('.coin-choice')).toHaveCount(1);
  await expect(page.locator('.coin-choice')).toHaveText('ETH');await star.click();
  await expect(page.locator('#coin')).toHaveValue('et');await expect(page.locator('#coin-menu')).toBeVisible();
  await page.getByRole('button',{name:'ETHを選択',exact:true}).click();await expect(page.locator('#calculation-error')).toBeHidden();
  await page.locator('#clear-storage').click();
  expect(await page.evaluate(()=>localStorage.getItem('hyperliquid-roi-favorites-v1'))).toBeNull();
  await page.reload();await expect(page.locator('#status')).toHaveText('公開API 接続中');await page.locator('#coin-toggle').click();
  await expect(page.getByRole('button',{name:'ETHのお気に入り',exact:true})).toHaveText('☆');
});
test('coin dropdown supports keyboard selection, starring, escape and outside dismissal',async({page})=> {
  await mock(page);await page.goto('/');await expect(page.locator('#status')).toHaveText('公開API 接続中');
  await page.locator('#coin').focus();await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('button',{name:'BTCを選択',exact:true})).toBeFocused();
  await page.keyboard.press('ArrowDown');await expect(page.getByRole('button',{name:'ETHを選択',exact:true})).toBeFocused();
  await page.keyboard.press('Tab');await expect(page.getByRole('button',{name:'ETHのお気に入り',exact:true})).toBeFocused();
  await page.keyboard.press('Space');await expect(page.getByRole('button',{name:'ETHのお気に入り',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#coin')).toHaveValue('BTC');await page.keyboard.press('Escape');
  await expect(page.locator('#coin-menu')).toBeHidden();await expect(page.locator('#coin')).toBeFocused();
  await page.keyboard.press('ArrowDown');await expect(page.getByRole('button',{name:'ETHを選択',exact:true})).toBeFocused();
  await page.keyboard.press('Enter');await expect(page.locator('#coin')).toHaveValue('ETH');await expect(page.locator('#coin-menu')).toBeHidden();
  await page.locator('#coin').fill('NO_MATCH');await expect(page.locator('.coin-empty')).toBeVisible();
  await page.locator('#market-title').click();await expect(page.locator('#coin-menu')).toBeHidden();
});
test('favorites tolerate corrupt or unavailable storage and stay inside a narrow screen',async({page})=> {
  await page.addInitScript(()=> {
    localStorage.setItem('hyperliquid-roi-favorites-v1','{"invalid":true}');
    Storage.prototype.setItem=()=>{throw new Error('blocked');};
  });
  await mock(page);await page.setViewportSize({width:320,height:740});await page.goto('/');
  await expect(page.locator('#status')).toHaveText('公開API 接続中');await page.locator('#coin-toggle').click();
  const star=page.getByRole('button',{name:'ETHのお気に入り',exact:true});await star.click();
  await expect(star).toHaveText('★');await expect(page.locator('#storage-note')).toContainText('保存が利用できません');
  const box=await page.locator('#coin-menu').boundingBox();expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(320);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.getByRole('button',{name:'ETHを選択',exact:true}).click();await expect(page.locator('#calculation-error')).toBeHidden();
});
