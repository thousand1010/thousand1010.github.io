import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMarketData,fetchHttp,fetchWebSocket,loadMarket} from '../site/api.js';

const ctx = mark => ({markPx:mark,midPx:null,oraclePx:mark,funding:'0.0000125',prevDayPx:mark,dayNtlVlm:'10000',openInterest:'1'});
export const payload = [{universe:[{name:'OLD',szDecimals:1,maxLeverage:3,isDelisted:true},{name:'BTC',szDecimals:5,maxLeverage:40,marginTableId:56}],marginTables:[[56,{marginTiers:[{lowerBound:'0',maxLeverage:40},{lowerBound:'150000000',maxLeverage:20}]}]]},[ctx('1'),ctx('60000')]];
function socketClass(mode='ok') {
  return class {
    constructor(url){assert.match(url,/^wss:\/\/api.hyperliquid.xyz\/ws$/);queueMicrotask(()=>this.onopen?.());}
    send(raw){const msg=JSON.parse(raw);assert.deepEqual(msg.request,{type:'info',payload:{type:'metaAndAssetCtxs'}});
      if(mode==='timeout')return;
      if(mode==='close'){queueMicrotask(()=>this.onclose?.());return;}
      const response=mode==='error'?{type:'error',payload:'429'}:{type:'info',payload:{type:'metaAndAssetCtxs',data:payload}};
      queueMicrotask(()=>this.onmessage?.({data:JSON.stringify({channel:'post',data:{id:msg.id,response}})}));}
    close(){this.closed=true;}
  };
}
test('delisted universe indices stay aligned; nullable mid; tiers parsed',()=> {
  const [a]=parseMarketData(payload);assert.equal(a.name,'BTC');assert.equal(a.mark,'60000');assert.equal(a.mid,null);assert.equal(a.marginTiers[1].maxLeverage,20);
});
test('malformed data is rejected before calculations',()=> {
  assert.throws(()=>parseMarketData([{},[]]));
  assert.throws(()=>parseMarketData([payload[0],[ctx('1')]]));
  assert.throws(()=>parseMarketData([payload[0],[ctx('1'),ctx(null)]]));
});
test('HTTPS sends only public metadata request and omits credentials',async()=> {
  const result=await fetchHttp({fetchImpl:async(url,options)=> {
    assert.equal(url,'https://api.hyperliquid.xyz/info');assert.deepEqual(JSON.parse(options.body),{type:'metaAndAssetCtxs'});
    assert.equal(options.credentials,'omit');return {ok:true,json:async()=>payload};
  }});assert.equal(result[0].name,'BTC');
});
test('HTTPS failure falls back using official WebSocket response envelope',async()=> {
  let fallback=false;
  const result=await loadMarket({fetchImpl:async()=>({ok:false,status:403}),WebSocketImpl:socketClass(),onFallback:()=>fallback=true});
  assert.ok(fallback);assert.equal(result.transport,'WebSocket');assert.equal(result.assets[0].name,'BTC');
});
test('WebSocket errors, closed sockets and silent sockets reject, never remain connecting',async()=> {
  for(const mode of ['error','close','timeout'])await assert.rejects(fetchWebSocket({WebSocketImpl:socketClass(mode),timeout:10}));
});
test('HTTPS timeout aborts request',async()=> {
  await assert.rejects(fetchHttp({timeout:10,fetchImpl:async(url,{signal})=>new Promise((resolve,reject)=> {
    signal.addEventListener('abort',()=>reject(Object.assign(new Error(),{name:'AbortError'})));
  })}),/HTTPS応答/);
});
