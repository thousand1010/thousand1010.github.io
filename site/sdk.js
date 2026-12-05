import Decimal from './vendor/decimal.mjs';
import {calculate, quantityForBudget} from './calculator.js';

export const SDK_VERSION = '1.0.0';
export class InputError extends Error {}
const numericKeys = ['entry','mark','oracle','quantity','leverage','account','target','fundingRate','fundingCount',
  'confirmedFunding','makerFee','takerFee','entrySlip','exitSlip','otherCosts'];
const enums = {side:['long','short'],priceMode:['fixed','follow'],entryOrder:['market','limit','maker'],
  exitOrder:['market','limit','maker'],fundingCredit:['exclude','include']};
export const INPUT_KEYS = [...numericKeys,...Object.keys(enums)];
const defaults = {side:'long',priceMode:'fixed',entryOrder:'market',exitOrder:'market',target:'0',fundingRate:'0',
  fundingCount:'0',confirmedFunding:'0',makerFee:'0.015',takerFee:'0.045',entrySlip:'0.02',exitSlip:'0.02',otherCosts:'0',fundingCredit:'exclude'};
export function decimalInput(value, field) {
  if (!['string','number'].includes(typeof value) || String(value).length>96 ||
    !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(String(value))) throw new InputError(`${field}: 有効な数値を指定してください。`);
  let d;try{d=new Decimal(value);}catch{throw new InputError(`${field}: 有効な数値を指定してください。`);}
  if (!d.isFinite() || d.abs().gt('1e18') || (!d.isZero() && d.e < -18)) throw new InputError(`${field}: 絶対値は0、または1e-18〜1e18の範囲で指定してください。`);
  return d.toFixed();
}
export function assetInput(asset) {
  if (!asset || typeof asset!=='object' || Array.isArray(asset) || typeof asset.name!=='string' ||
    !/^[A-Za-z0-9._-]{1,64}$/.test(asset.name) || !Number.isInteger(asset.szDecimals) || asset.szDecimals<0 || asset.szDecimals>6 ||
    !Number.isInteger(asset.maxLeverage) || asset.maxLeverage<1 || asset.maxLeverage>100) throw new InputError('asset: name・szDecimals（0〜6）・maxLeverage（1〜100）を指定してください。');
  if (asset.onlyIsolated!==undefined && typeof asset.onlyIsolated!=='boolean') throw new InputError('asset.onlyIsolated: 真偽値を指定してください。');
  if (asset.isDelisted!==undefined && typeof asset.isDelisted!=='boolean') throw new InputError('asset.isDelisted: 真偽値を指定してください。');
  if (asset.marginMode!==undefined && !['cross','strictIsolated','noCross','isolatedOnly'].includes(asset.marginMode)) throw new InputError('asset.marginMode: 未対応の設定です。');
  const tiers = asset.marginTiers ?? [{lowerBound:'0',maxLeverage:asset.maxLeverage}];
  if (!Array.isArray(tiers) || !tiers.length || tiers.length>32) throw new InputError('asset.marginTiers: 1〜32件で指定してください。');
  const marginTiers=tiers.map(tier=> {
    if (!tier || !Number.isInteger(tier.maxLeverage) || tier.maxLeverage<1 || tier.maxLeverage>asset.maxLeverage) throw new InputError('asset.marginTiers: レバレッジ上限が不正です。');
    const lowerBound=decimalInput(tier.lowerBound,'asset.marginTiers.lowerBound');
    if(new Decimal(lowerBound).lt(0))throw new InputError('asset.marginTiers.lowerBound: 0以上で指定してください。');
    return {lowerBound,maxLeverage:tier.maxLeverage};
  }).sort((a,b)=>new Decimal(a.lowerBound).cmp(b.lowerBound));
  if(!new Decimal(marginTiers[0].lowerBound).eq(0) || marginTiers.some((t,i)=>i>0 &&
    (new Decimal(t.lowerBound).eq(marginTiers[i-1].lowerBound) || t.maxLeverage>marginTiers[i-1].maxLeverage))) throw new InputError('asset.marginTiers: 先頭の下限は0とし、下限を重複させず、上位階層のレバレッジは下げてください。');
  return {name:asset.name,szDecimals:asset.szDecimals,maxLeverage:asset.maxLeverage,marginTiers,
    onlyIsolated:asset.onlyIsolated === true || asset.marginMode === 'isolatedOnly',isDelisted:asset.isDelisted ?? false,marginMode:asset.marginMode ?? 'cross'};
}
function normalize(input) {
  if (!input || typeof input!=='object' || Array.isArray(input)) throw new InputError('input: 計算条件のオブジェクトを指定してください。');
  for(const key of Object.keys(input))if(!INPUT_KEYS.includes(key))throw new InputError(`input: 未対応の項目 ${key.slice(0,64)}`);
  const values={...defaults,...input};
  values.mark ??= values.entry; values.oracle ??= values.mark;
  for(const key of numericKeys)values[key]=decimalInput(values[key],`input.${key}`);
  for(const [key,choices] of Object.entries(enums))if(!choices.includes(values[key]))throw new InputError(`input.${key}: ${choices.join(' / ')}で指定してください。`);
  if(new Decimal(values.entry).mul(values.quantity).abs().gt('1e24') || new Decimal(values.mark).mul(values.quantity).abs().gt('1e24')) throw new InputError('建玉額は1e24以下で指定してください。');
  return values;
}
export function calculateRoi(input, asset) {
  const spec=assetInput(asset), values=normalize(input);
  let r;try{r=calculate(values,spec);}catch(error){throw new InputError(error.message);}
  const s=value=>value==null?null:value.toFixed();
  return {version:SDK_VERSION,symbol:spec.name,side:values.side,currency:'USDC',targetPrice:s(r.price),
    estimatedExitPrice:s(r.exitFill),breakEvenPrice:s(r.breakEven),netProfit:s(r.net),grossProfitBeforeSlippage:s(r.gross),
    grossRoePct:s(r.grossRoe),netRoePct:s(r.netRoe),accountRoiPct:s(r.accountRoi),
    costs:{entryFee:s(r.entryFee),exitFee:s(r.exitFee),fundingPaid:s(r.funding),predictedFundingPaid:s(r.predictedFunding),
      includedForecastFundingPaid:s(r.includedForecast),confirmedFundingPaid:s(r.confirmedFunding),slippage:s(r.slippage),other:s(r.otherCosts)},
    position:{quantity:values.quantity,entryFillPrice:s(r.entryFill),notional:s(r.notional),entryMargin:s(r.entryMargin),
      requiredMargin:s(r.requiredMargin),marginUsagePct:s(r.usage),availableFunds:s(r.available),maxLeverage:r.maxLeverage},
    current:{markPrice:values.mark,grossRoePct:s(r.currentRoe),unrealizedPnl:s(r.unrealized),netProfit:s(r.current.net)},warnings:r.warnings};
}
export function quantityFromBudget(input, asset, fraction='1') {
  if (!input || typeof input!=='object' || Array.isArray(input)) throw new InputError('input: 計算条件のオブジェクトを指定してください。');
  const spec=assetInput(asset),values=normalize({...input,quantity:'1',target:'0'});
  const share=decimalInput(fraction,'fraction');
  let quantity;try{quantity=quantityForBudget(values,spec,share);}catch(error){throw new InputError(error.message);}
  return {version:SDK_VERSION,symbol:spec.name,fraction:share,quantity:decimalInput(quantity.toFixed(),'quantity'),szDecimals:spec.szDecimals};
}
