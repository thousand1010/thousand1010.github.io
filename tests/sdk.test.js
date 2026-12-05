import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateRoi,quantityFromBudget,InputError,decimalInput} from '../site/sdk.js';
import {calculate,quantityForBudget} from '../site/calculator.js';
import Decimal from '../site/vendor/decimal.mjs';
import {asset,input} from './fixtures/roi.js';

test('SDK independent fee calculation returns decimal strings and a reachable target',()=> {
  const r=calculateRoi(input,asset);
  assert.equal(r.targetPrice,'2021.9');assert.equal(r.netProfit,'10.0450725');
  assert.equal(r.costs.entryFee,'0.45');assert.equal(r.costs.exitFee,'0.4549275');
  assert.equal(r.position.entryMargin,'100');assert.equal(r.accountRoiPct,'1.00450725');
  assert.equal(r.currency,'USDC');assert.equal(r.position.maxLeverage,20);
  assert.deepEqual(JSON.parse(JSON.stringify(r)),r);
});
test('SDK and browser engine agree across directions, fees, funding and entry modes',()=> {
  for(const side of ['long','short'])for(const priceMode of ['fixed','follow'])for(const entryOrder of ['market','maker']) {
    const full={...input,side,priceMode,entryOrder,exitOrder:'market',mark:'2100',oracle:'2050',fundingRate:'-0.01',fundingCount:'3',
      confirmedFunding:'-0.3',fundingCredit:'include',entrySlip:'0.1',exitSlip:'0.2',makerFee:'-0.003',takerFee:'0.045',otherCosts:'1.2'};
    const result=calculateRoi(full,asset),core=calculate(full,asset);
    assert.equal(result.targetPrice,core.price.toFixed());assert.equal(result.netProfit,core.net.toFixed());
    assert.equal(result.breakEvenPrice,core.breakEven.toFixed());assert.equal(result.costs.fundingPaid,core.funding.toFixed());
    assert.equal(result.current.grossRoePct,core.currentRoe.toFixed());assert.equal(result.position.requiredMargin,core.requiredMargin.toFixed());
    assert.ok(new Decimal(result.netProfit).gte(input.target));
  }
});
test('budget SDK preserves the browser quantity and rounds to exchange quantity precision',()=> {
  const full={...input,side:'long',priceMode:'fixed',entryOrder:'market',makerFee:'0.015',takerFee:'0.045',entrySlip:'0.02',mark:'2100'};
  const {quantity:unused,...withoutQuantity}=full;
  for(const fraction of ['0.5','1']) {
    const r=quantityFromBudget(withoutQuantity,asset,fraction);
    assert.equal(r.quantity,quantityForBudget(full,asset,fraction).toFixed());
    assert.ok(new Decimal(r.quantity).decimalPlaces()<=asset.szDecimals);
  }
  assert.throws(()=>quantityFromBudget(withoutQuantity,asset,'1.01'),InputError);
  assert.throws(()=>quantityFromBudget(null,asset),InputError);
});
test('SDK rejects hostile decimals before formatting and validates known keys and financial limits',()=> {
  for(const value of ['1e999999999','1e-999999999','NaN','Infinity','0x10',' ','9'.repeat(97),null,{},'1e-19'])
    assert.throws(()=>decimalInput(value,'test'),InputError);
  assert.equal(decimalInput('1e-18','test'),'0.000000000000000001');assert.equal(decimalInput(0,'test'),'0');
  for(const changes of [{entry:'0'},{quantity:'-1'},{leverage:'1.5'},{target:'-1'},{fundingCount:'87601'},{fundingRate:'0.51'},
    {takerFee:'10'},{exitSlip:'100'},{side:'other'},{typo:'1'},{entry:'1e18',quantity:'1e18'}])
    assert.throws(()=>calculateRoi({...input,...changes},asset),InputError);
});
test('SDK validates asset tiers and warns on quantities, isolation and leverage restrictions',()=> {
  const restricted={...asset,marginMode:'isolatedOnly',marginTiers:[{lowerBound:'1000',maxLeverage:5},{lowerBound:'0',maxLeverage:20}]};
  const result=calculateRoi({...input,quantity:'0.5001',mark:'2100',leverage:'10'},restricted);
  assert.equal(result.position.maxLeverage,5);
  assert.ok(result.warnings.some(text=>text.includes('小数3桁')));
  assert.ok(result.warnings.some(text=>text.includes('クロスマージン')));
  for(const spec of [{...asset,szDecimals:7},{...asset,maxLeverage:101},{...asset,name:'BTC:USDC'},
    {...asset,marginTiers:[{lowerBound:'1',maxLeverage:20}]},
    {...asset,marginTiers:[{lowerBound:'0',maxLeverage:10},{lowerBound:'100',maxLeverage:20}]},
    {...asset,marginTiers:[{lowerBound:'0',maxLeverage:20},{lowerBound:'0',maxLeverage:10}]}])
    assert.throws(()=>calculateRoi(input,spec),InputError);
});
