import {SDK_VERSION} from '../site/sdk.js';

const ref=name=>({$ref:`#/components/schemas/${name}`});
const decimal={oneOf:[{type:'string',pattern:'^[+-]?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)(?:[eE][+-]?[0-9]+)?$',maxLength:96},{type:'number'}],description:'精度保持のため文字列を推奨。0または絶対値1e-18〜1e18。'};
const amount={type:'string',description:'10進数文字列。金額はUSDC、割合は百分率（%）。'};
const choice=(values,defaultValue)=>({type:'string',enum:values,default:defaultValue});
const inputs={
  entry:{...decimal,description:'エントリー価格。手動assetでは必須。symbol指定では省略すると現在価格に追従。'},
  quantity:{...decimal,description:'正のコイン数量。calculateで必須。'},
  leverage:{...decimal,description:'1〜100の整数。quantityでは銘柄の上限以下。'},
  account:{...decimal,description:'口座資金（USDC、正の値）。他の建玉は考慮しません。'},
  target:{...decimal,default:'0',description:'最低目標純利益（USDC、0以上）。'},
  mark:{...decimal,description:'手動時は省略するとentry。symbol指定時は公開値で上書き。'},
  oracle:{...decimal,description:'手動時は省略するとmark。symbol指定時は公開値で上書き。'},
  side:choice(['long','short'],'long'),priceMode:choice(['fixed','follow'],'fixed'),
  entryOrder:choice(['market','limit','maker'],'market'),exitOrder:choice(['market','limit','maker'],'market'),
  fundingRate:{...decimal,default:'0',description:'1時間Funding、百分率（0.00125は0.00125%）。±0.5%以内。'},
  fundingCount:{...decimal,default:'0',description:'将来のFunding決済回数。0〜87600の整数。'},
  confirmedFunding:{...decimal,default:'0',description:'確定済みFunding（USDC）。支払は正、受取は負。'},
  fundingCredit:choice(['exclude','include'],'exclude'),
  makerFee:{...decimal,default:'0.015'},takerFee:{...decimal,default:'0.045'},
  entrySlip:{...decimal,default:'0.02'},exitSlip:{...decimal,default:'0.02'},otherCosts:{...decimal,default:'0'},
  referencePrice:{...choice(['mid','mark'],'mid'),description:'symbol指定時のみ。follow時の参照価格。MidがなければMark。'},
  fundingSource:{...choice(['live','manual'],'live'),description:'symbol指定時のみ。liveは公開Fundingで上書き、manualは入力値（未指定0）。'}
};
export const calculationExample={symbol:'BTC',input:{side:'long',quantity:'0.01',leverage:'10',account:'1000',target:'5',fundingCount:'1'}};
export const manualExample={asset:{name:'BTC',szDecimals:5,maxLeverage:40},input:{entry:'60000',quantity:'0.01',leverage:'10',account:'1000',target:'5'}};

function requestSchema(budget) {
  return {type:'object',additionalProperties:false,required:['input'],oneOf:[{required:['symbol']},{required:['asset']}],
    properties:{symbol:{type:'string',pattern:'^[A-Za-z0-9._-]{1,64}$',description:'標準Perps銘柄名。assetと同時指定不可。'},asset:ref('Asset'),
      input:{type:'object',additionalProperties:false,required:budget?['leverage','account']:['quantity','leverage','account'],properties:inputs},
      ...(budget?{fraction:{...decimal,default:'1',description:'口座資金を使う割合。0より大きく1以下。'}}:{})}};
}
function operation(summary,schema,result,example) {
  return {summary,requestBody:{required:true,content:{'application/json':{schema:ref(schema),example}}},responses:{
    200:{description:'計算結果。金融数値は文字列。',content:{'application/json':{schema:ref(result)}}},
    ...Object.fromEntries([400,401,403,404,405,413,415,500,502,503].map(status=>[status,{description:{400:'入力不正',401:'認証キー不正',403:'Origin不許可',404:'銘柄未検出',405:'メソッド不正',413:'16 KiB超過',415:'JSON以外',500:'内部エラー',502:'市場取得失敗',503:'認証未設定'}[status],content:{'application/json':{schema:ref('Error')}}}]))}};
}
const decimalObject=keys=>({type:'object',required:keys,properties:Object.fromEntries(keys.map(key=>[key,amount]))});
export function openApiDocument({publicAccess=false}={}) {
  return {openapi:'3.1.0',info:{title:'Hyperliquid ROI Calculation API',version:SDK_VERSION,
    description:'USDC標準Perpsの単一ポジション試算。注文・ウォレット連携なし。入力はメモリ内で処理し保存しません。symbol指定時は公開市場データを最大15秒キャッシュし使用します。手動asset指定では外部通信しません。'},
    servers:[{url:'/'}],security:publicAccess?[]:[{bearerAuth:[]}],paths:{
      '/health':{get:{summary:'稼働確認',security:[],responses:{200:{description:'稼働中'}}}},
      '/openapi.json':{get:{summary:'OpenAPI仕様書',security:[],responses:{200:{description:'この仕様書'}}}},
      '/v1/calculate':{post:operation('コスト控除後の目標価格・損益分岐・ROI','CalculateRequest','CalculationResult',calculationExample)},
      '/v1/quantity':{post:operation('余力から発注可能精度へ切り下げた数量を算出','QuantityRequest','QuantityResult',
        {symbol:'BTC',fraction:'0.5',input:{leverage:'10',account:'1000'}})},
      '/v1/markets':{get:{summary:'標準Perpsの公開市場データ',responses:{200:{description:'銘柄一覧',content:{'application/json':{schema:{type:'object',properties:{receivedAt:{type:'string',format:'date-time'},assets:{type:'array',items:ref('MarketAsset')}}}}}}}}},
      '/v1/markets/{symbol}':{get:{summary:'指定銘柄の公開市場データ',parameters:[{name:'symbol',in:'path',required:true,schema:{type:'string',example:'BTC'}}],responses:{200:{description:'銘柄データ',content:{'application/json':{schema:{type:'object',properties:{receivedAt:{type:'string',format:'date-time'},asset:ref('MarketAsset')}}}}},404:{description:'銘柄未検出'}}}}
    },components:{securitySchemes:{bearerAuth:{type:'http',scheme:'bearer',description:'この計算API独自のキー。Hyperliquidの取引APIキーは使用しません。'}},schemas:{
      Asset:{type:'object',required:['name','szDecimals','maxLeverage'],properties:{name:{type:'string',pattern:'^[A-Za-z0-9._-]{1,64}$'},szDecimals:{type:'integer',minimum:0,maximum:6},maxLeverage:{type:'integer',minimum:1,maximum:100},onlyIsolated:{type:'boolean'},isDelisted:{type:'boolean'},marginMode:{type:'string',enum:['cross','strictIsolated','noCross','isolatedOnly']},marginTiers:{type:'array',minItems:1,maxItems:32,description:'先頭下限0。下限は重複不可、レバレッジは上位階層で増加不可。省略時は一律maxLeverage。',items:{type:'object',required:['lowerBound','maxLeverage'],properties:{lowerBound:decimal,maxLeverage:{type:'integer',minimum:1,maximum:100}}}}}},
      MarketAsset:{allOf:[ref('Asset'),{type:'object',properties:{...Object.fromEntries(['mark','oracle','funding','prevDay','volume','openInterest'].map(key=>[key,amount])),mid:{type:['string','null']}}}]},
      CalculateRequest:requestSchema(false),QuantityRequest:requestSchema(true),
      MarketData:{type:'object',required:['source','receivedAt'],properties:{source:{enum:['manual','hyperliquid']},receivedAt:{type:['string','null'],description:'サーバー取得時刻。取引所の市場時刻ではありません。'}}},
      CalculationResult:{type:'object',required:['version','symbol','side','currency','targetPrice','netProfit','warnings','marketData'],properties:{version:{type:'string'},symbol:{type:'string'},side:{enum:['long','short']},currency:{const:'USDC'},...Object.fromEntries(['targetPrice','estimatedExitPrice','netProfit','grossProfitBeforeSlippage','grossRoePct','netRoePct','accountRoiPct'].map(key=>[key,amount])),breakEvenPrice:{type:['string','null']},
        costs:decimalObject(['entryFee','exitFee','fundingPaid','predictedFundingPaid','includedForecastFundingPaid','confirmedFundingPaid','slippage','other']),
        position:{...decimalObject(['quantity','entryFillPrice','notional','entryMargin','requiredMargin','marginUsagePct','availableFunds']),properties:{...decimalObject(['quantity','entryFillPrice','notional','entryMargin','requiredMargin','marginUsagePct','availableFunds']).properties,maxLeverage:{type:'integer'}}},
        current:decimalObject(['markPrice','grossRoePct','unrealizedPnl','netProfit']),warnings:{type:'array',items:{type:'string'}},marketData:ref('MarketData')}},
      QuantityResult:{type:'object',required:['version','symbol','fraction','quantity','szDecimals','marketData'],properties:{version:{type:'string'},symbol:{type:'string'},fraction:amount,quantity:amount,szDecimals:{type:'integer'},marketData:ref('MarketData')}},
      Error:{type:'object',properties:{error:{type:'object',required:['code','message'],properties:{code:{type:'string'},message:{type:'string'}}}}}
    }}};
}
