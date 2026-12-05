import {calculateRoi,quantityFromBudget,InputError,INPUT_KEYS,SDK_VERSION} from '../site/sdk.js';
import {fetchHttp} from '../site/api.js';
import {openApiDocument} from './openapi.js';
import Decimal from '../site/vendor/decimal.mjs';

export const MAX_BODY_BYTES=16384;
class HttpError extends Error { constructor(status,code,message){super(message);this.status=status;this.code=code;} }
const record=value=>value && typeof value==='object' && !Array.isArray(value);
const symbol=value=>typeof value==='string' && /^[A-Za-z0-9._-]{1,64}$/.test(value);

async function jsonBody(request) {
  if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')throw new HttpError(415,'JSON_REQUIRED','Content-Type: application/json を指定してください。');
  if(Number(request.headers.get('content-length'))>MAX_BODY_BYTES)throw new HttpError(413,'BODY_TOO_LARGE','リクエストは16 KiB以下にしてください。');
  const reader=request.body?.getReader();
  if(!reader)throw new HttpError(400,'INVALID_JSON','JSON本文を指定してください。');
  let size=0;const chunks=[];
  try {
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
      if(size>MAX_BODY_BYTES){await reader.cancel();throw new HttpError(413,'BODY_TOO_LARGE','リクエストは16 KiB以下にしてください。');}
      chunks.push(value);
    }
  } finally {reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  try {const body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(!record(body))throw new Error();return body;}
  catch {throw new HttpError(400,'INVALID_JSON','JSONオブジェクトを指定してください。');}
}

async function authenticated(request,env) {
  if(env.API_PUBLIC==='true')return;
  const expected=env.ROI_API_KEY;
  if(typeof expected!=='string' || expected.length<24)throw new HttpError(503,'API_NOT_CONFIGURED','APIサーバーの認証設定が必要です。');
  const header=request.headers.get('authorization') ?? '';
  if(header.length>2048 || !header.startsWith('Bearer '))throw new HttpError(401,'UNAUTHORIZED','有効なBearerキーを指定してください。');
  const encode=new TextEncoder();
  const [a,b]=await Promise.all([expected,header.slice(7)].map(value=>crypto.subtle.digest('SHA-256',encode.encode(value))));
  const x=new Uint8Array(a),y=new Uint8Array(b);let difference=0;
  for(let i=0;i<x.length;i++)difference|=x[i]^y[i];
  if(difference)throw new HttpError(401,'UNAUTHORIZED','有効なBearerキーを指定してください。');
}

export function createApiHandler({fetchImpl=globalThis.fetch,now=Date.now,marketTtlMs=15000}={}) {
  let snapshot=null,pending=null;
  async function markets() {
    if(snapshot && now()-snapshot.receivedAt<marketTtlMs)return snapshot;
    if(!pending)pending=(async()=> {
      try {const assets=await fetchHttp({fetchImpl});snapshot={assets,receivedAt:now()};return snapshot;}
      catch {throw new HttpError(502,'MARKET_DATA_UNAVAILABLE','公開市場データを取得できません。手動のasset指定でも計算できます。');}
      finally {pending=null;}
    })();
    return pending;
  }
  async function conditions(body,budget) {
    const allowed=budget?['input','asset','symbol','fraction']:['input','asset','symbol'];
    if(Object.keys(body).some(key=>!allowed.includes(key)))throw new InputError('未対応のリクエスト項目があります。');
    if(!record(body.input))throw new InputError('input: 計算条件を指定してください。');
    if(Boolean(body.asset)===Boolean(body.symbol))throw new InputError('asset または symbol のどちらか一方を指定してください。');
    const input={...body.input};
    if(body.asset)return {input,asset:body.asset,marketData:{source:'manual',receivedAt:null}};
    if(!symbol(body.symbol))throw new InputError('symbol: 標準Perpsの銘柄名を指定してください。');
    for(const key of Object.keys(input))if(![...INPUT_KEYS,'referencePrice','fundingSource'].includes(key))throw new InputError('input: 未対応の項目があります。');
    const reference=input.referencePrice ?? 'mid',fundingSource=input.fundingSource ?? 'live';
    if(!['mid','mark'].includes(reference) || !['live','manual'].includes(fundingSource))throw new InputError('referencePrice・fundingSourceの指定が不正です。');
    delete input.referencePrice;delete input.fundingSource;
    const data=await markets();
    const asset=data.assets.find(a=>a.name.toUpperCase()===body.symbol.toUpperCase());
    if(!asset)throw new HttpError(404,'SYMBOL_NOT_FOUND','標準Perpsの銘柄が見つかりません。');
    input.priceMode ??= input.entry==null?'follow':'fixed';
    input.mark=asset.mark;input.oracle=asset.oracle;
    if(input.priceMode==='follow')input.entry=reference==='mid'?(asset.mid ?? asset.mark):asset.mark;
    if(fundingSource==='live') {
      // Convert the API's fractional hourly rate to the SDK's percentage input.
      input.fundingRate=new Decimal(asset.funding).mul(100).toFixed();
    }
    return {input,asset,marketData:{source:'hyperliquid',receivedAt:new Date(data.receivedAt).toISOString()}};
  }
  return async function handleRequest(request,env={}) {
    const headers=new Headers({'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin'});
    const send=(value,status=200)=>new Response(JSON.stringify(value),{status,headers});
    try {
      const url=new URL(request.url),origin=request.headers.get('origin');
      const allowed=(env.ALLOWED_ORIGINS ?? '').split(',').map(value=>value.trim()).filter(Boolean);
      if(origin) {
        const wildcard=env.API_PUBLIC==='true' && allowed.includes('*');
        if(origin!==url.origin && !wildcard && !allowed.includes(origin))throw new HttpError(403,'ORIGIN_NOT_ALLOWED','このOriginからのブラウザ呼び出しは許可されていません。');
        headers.set('Access-Control-Allow-Origin',wildcard?'*':origin);
      }
      if(!['/','/health','/openapi.json','/v1/markets','/v1/calculate','/v1/quantity'].includes(url.pathname) && !/^\/v1\/markets\/[A-Za-z0-9._-]{1,64}$/.test(url.pathname))throw new HttpError(404,'NOT_FOUND','エンドポイントが見つかりません。');
      if(request.method==='OPTIONS') {
        headers.set('Access-Control-Allow-Methods','GET, POST, OPTIONS');headers.set('Access-Control-Allow-Headers','Authorization, Content-Type');
        headers.set('Access-Control-Max-Age','600');return new Response(null,{status:204,headers});
      }
      const method=['/v1/calculate','/v1/quantity'].includes(url.pathname)?'POST':'GET';
      if(request.method!==method){headers.set('Allow',`${method}, OPTIONS`);throw new HttpError(405,'METHOD_NOT_ALLOWED',`${method} を使用してください。`);}
      if(url.search)throw new HttpError(400,'QUERY_NOT_SUPPORTED','計算条件はURLではなくJSON本文で指定してください。');
      if(url.pathname==='/health')return send({status:'ok',service:'hyperliquid-roi-api',version:SDK_VERSION});
      if(url.pathname==='/')return send({service:'hyperliquid-roi-api',version:SDK_VERSION,openapi:'/openapi.json',endpoints:['POST /v1/calculate','POST /v1/quantity','GET /v1/markets','GET /v1/markets/{symbol}']});
      if(url.pathname==='/openapi.json')return send(openApiDocument({publicAccess:env.API_PUBLIC==='true'}));
      await authenticated(request,env);
      if(url.pathname.startsWith('/v1/markets')) {
        const data=await markets(),name=url.pathname.split('/')[3];
        const assets=name?data.assets.filter(a=>a.name.toUpperCase()===name.toUpperCase()):data.assets;
        if(!assets.length)throw new HttpError(404,'SYMBOL_NOT_FOUND','標準Perpsの銘柄が見つかりません。');
        return send({receivedAt:new Date(data.receivedAt).toISOString(),...(name?{asset:assets[0]}:{assets})});
      }
      const body=await jsonBody(request),budget=url.pathname==='/v1/quantity';
      const {input,asset,marketData}=await conditions(body,budget);
      const result=budget?quantityFromBudget(input,asset,body.fraction ?? '1'):calculateRoi(input,asset);
      return send({...result,marketData});
    } catch(error) {
      if(error instanceof HttpError){if(error.status===401)headers.set('WWW-Authenticate','Bearer');return send({error:{code:error.code,message:error.message}},error.status);}
      if(error instanceof InputError)return send({error:{code:'INVALID_INPUT',message:error.message}},400);
      return send({error:{code:'INTERNAL_ERROR',message:'計算処理でエラーが発生しました。'}},500);
    }
  };
}
