import test from 'node:test';
import assert from 'node:assert/strict';
import {createApiHandler,MAX_BODY_BYTES} from '../api-service/handler.js';
import {createRoiServer} from '../api-service/server.js';
import {calculateRoi} from '../site/sdk.js';
import {asset,input,env,key,upstream} from './fixtures/roi.js';

const manual={asset,input};
function request(path='/v1/calculate',{body=manual,token=key,headers={},method='POST'}={}) {
  return new Request('https://roi.example'+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`} : {}),...headers},
    ...(!['GET','HEAD'].includes(method)?{body:typeof body==='string'?body:JSON.stringify(body)}:{})});
}
const handler=()=>createApiHandler({fetchImpl:async()=>{throw new Error('unexpected external request');}});

test('API manual calculations use the shared engine without external requests or caching',async()=> {
  const response=await handler()(request(),env),json=await response.json();
  assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
  assert.equal(response.headers.get('x-content-type-options'),'nosniff');
  assert.deepEqual(json,{...calculateRoi(input,asset),marketData:{source:'manual',receivedAt:null}});
});
test('API fails closed if authentication is unset, missing or wrong; public mode must be explicit',async()=> {
  const run=handler();
  for(const config of [{},{API_PUBLIC:'false'},{ROI_API_KEY:'short'}]) {
    const response=await run(request(),config);assert.equal(response.status,503);
  }
  for(const token of [null,'wrong-key']) {
    const response=await run(request('/v1/calculate',{token}),env);
    assert.equal(response.status,401);assert.equal(response.headers.get('www-authenticate'),'Bearer');
  }
  assert.equal((await run(request('/v1/calculate',{token:null}),{API_PUBLIC:'true'})).status,200);
});
test('API rejects disallowed origins and supports explicit CORS preflight without exposing credentials',async()=> {
  const run=handler(),origin='https://thousand1010.github.io';
  const call=(method='POST')=>request('/v1/calculate',{method,headers:{Origin:origin}});
  assert.equal((await run(call(),env)).status,403);
  const config={...env,ALLOWED_ORIGINS:origin};
  const preflight=await run(call('OPTIONS'),config);
  assert.equal(preflight.status,204);assert.equal(preflight.headers.get('access-control-allow-origin'),origin);
  assert.match(preflight.headers.get('access-control-allow-headers'),/Authorization/);
  assert.equal(preflight.headers.get('access-control-allow-credentials'),null);
  assert.equal((await run(call(),config)).status,200);
  assert.equal((await run(call(),{...env,ALLOWED_ORIGINS:'*'})).status,403);
  assert.equal((await run(call(),{API_PUBLIC:'true',ALLOWED_ORIGINS:'*'})).headers.get('access-control-allow-origin'),'*');
});
test('API rejects URLs containing calculation inputs, unknown routes and incorrect methods',async()=> {
  const run=handler();
  assert.equal((await run(request('/v1/calculate?account=1000'),env)).status,400);
  assert.equal((await run(request('/not-found'),env)).status,404);
  const get=await run(request('/v1/calculate',{method:'GET'}),env);
  assert.equal(get.status,405);assert.match(get.headers.get('allow'),/POST/);
});
test('API bounds bodies and rejects non-JSON, malformed JSON and invalid financial data',async()=> {
  const run=handler();
  for(const [options,status] of [
    [{headers:{'Content-Type':'text/plain'}},415],[{body:'{'},400],[{body:'[]'},400],
    [{body:' '.repeat(MAX_BODY_BYTES+1)},413],[{headers:{'Content-Length':String(MAX_BODY_BYTES+1)}},413],
    [{body:{...manual,symbol:'ETH'}},400],[{body:{input}},400],
    [{body:{...manual,input:{...input,entry:'1e99999999'}}},400],
    [{body:{...manual,callbackUrl:'https://evil.example'}},400]
  ])assert.equal((await run(request('/v1/calculate',options),env)).status,status,JSON.stringify(options).slice(0,100));
});
test('API exposes machine-readable documentation and health without authentication',async()=> {
  const run=handler();
  assert.equal((await run(request('/health',{method:'GET',token:null}),{})).status,200);
  const schema=await (await run(request('/openapi.json',{method:'GET',token:null}),{})).json();
  assert.equal(schema.openapi,'3.1.0');assert.deepEqual(schema.security,[{bearerAuth:[]}]);
  assert.equal(schema.paths['/v1/calculate'].post.requestBody.required,true);
  const publicSchema=await (await run(request('/openapi.json',{method:'GET',token:null}),{API_PUBLIC:'true'})).json();
  assert.deepEqual(publicSchema.security,[]);
});
test('API live data sends only fixed public metadata and correctly converts hourly funding to percent',async()=> {
  let calls=0;
  const run=createApiHandler({now:()=>0,fetchImpl:upstream((url,options)=> {
    calls++;assert.equal(url,'https://api.hyperliquid.xyz/info');
    assert.deepEqual(JSON.parse(options.body),{type:'metaAndAssetCtxs'});assert.equal(options.credentials,'omit');
    assert.equal(options.headers.Authorization,undefined);
  })});
  const values={quantity:'0.01',leverage:'10',account:'12345.6789',target:'7',fundingCount:'2'};
  const response=await run(request('/v1/calculate',{body:{symbol:'btc',input:values}}),env);
  assert.equal(response.status,200);const result=await response.json();
  const expected=calculateRoi({...values,entry:'60001',mark:'60000',oracle:'59900',fundingRate:'0.00125',priceMode:'follow'},
    {name:'BTC',szDecimals:5,maxLeverage:40,marginTiers:[{lowerBound:'0',maxLeverage:40},{lowerBound:'150000000',maxLeverage:20}]});
  assert.deepEqual(result,{...expected,marketData:{source:'hyperliquid',receivedAt:'1970-01-01T00:00:00.000Z'}});
  assert.equal(result.costs.predictedFundingPaid,'0.014975');assert.equal(calls,1);
});
test('API live fixed entries remain fixed and manual funding does not get overwritten',async()=> {
  const run=createApiHandler({fetchImpl:upstream()});
  const response=await run(request('/v1/calculate',{body:{symbol:'BTC',input:{...input,quantity:'0.01',fundingSource:'manual',fundingRate:'0.01',fundingCount:'2'}}}),env);
  const result=await response.json();assert.equal(response.status,200);
  assert.equal(result.position.entryFillPrice,'2000');assert.equal(result.current.markPrice,'60000');
  assert.equal(result.costs.predictedFundingPaid,'0.1198');
});
test('API coalesces concurrent market requests and expires only the public snapshot after 15 seconds',async()=> {
  let calls=0,time=0;const run=createApiHandler({now:()=>time,fetchImpl:upstream(()=>calls++)});
  const get=(path='/v1/markets')=>run(request(path,{method:'GET'}),env);
  const responses=await Promise.all([get(),get('/v1/markets/BTC'),get()]);
  for(const response of responses)assert.equal(response.status,200);
  assert.equal(calls,1);time=14999;await get();assert.equal(calls,1);time=15000;await get();assert.equal(calls,2);
  assert.equal((await get('/v1/markets/UNKNOWN')).status,404);
});
test('API reports upstream failure without silently reusing an expired snapshot and retries later',async()=> {
  let time=0,fail=false;const run=createApiHandler({now:()=>time,fetchImpl:async(...args)=> {
    if(fail)throw new Error('private upstream error detail');return upstream()(...args);
  }});
  const get=()=>run(request('/v1/markets',{method:'GET'}),env);
  assert.equal((await get()).status,200);time=15000;fail=true;
  const failed=await get();assert.equal(failed.status,502);assert.doesNotMatch(await failed.text(),/private upstream/);
  fail=false;assert.equal((await get()).status,200);
});
test('API computes rounded budget quantities without a quantity input',async()=> {
  const {quantity:unused,...values}=input;
  const response=await handler()(request('/v1/quantity',{body:{asset,input:values,fraction:'0.5'}}),env);
  const result=await response.json();assert.equal(response.status,200);
  assert.equal(result.quantity,'2.488');assert.equal(result.fraction,'0.5');assert.equal(result.szDecimals,3);
});
test('Node HTTP adapter serves real authenticated requests and rejects oversized requests',async t=> {
  const server=createRoiServer({env,handler:handler()});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base=`http://127.0.0.1:${server.address().port}`;
  const headers={'Content-Type':'application/json',Authorization:`Bearer ${key}`};
  const result=await fetch(base+'/v1/calculate',{method:'POST',headers,body:JSON.stringify(manual)});
  assert.equal(result.status,200);assert.equal((await result.json()).targetPrice,'2021.9');
  assert.equal((await fetch(base+'/v1/calculate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(manual)})).status,401);
  const tooLarge=await fetch(base+'/v1/calculate',{method:'POST',headers,body:'x'.repeat(MAX_BODY_BYTES+1)});
  assert.equal(tooLarge.status,413);assert.equal((await tooLarge.json()).error.code,'BODY_TOO_LARGE');
});
