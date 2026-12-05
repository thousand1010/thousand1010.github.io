import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, roundPrice, priceTick, leverageLimit, quantityForBudget } from '../site/calculator.js';

const asset = {name:'BTC',szDecimals:5,maxLeverage:40,marginTiers:[{lowerBound:'0',maxLeverage:40},{lowerBound:'150000000',maxLeverage:20}]};
const base = {entry:'60000',quantity:'0.01',leverage:'10',account:'1000',target:'5',fundingRate:'0.00125',fundingCount:'1',
  oracle:'60010',mark:'60000',makerFee:'0.015',takerFee:'0.045',entrySlip:'0.02',exitSlip:'0.02',otherCosts:'0',
  side:'long',priceMode:'follow',entryOrder:'market',exitOrder:'market',confirmedFunding:'0',fundingCredit:'include'};
const near = (a,b,tol=1e-8) => assert.ok(Math.abs(Number(a)-b)<tol,`${a} != ${b}`);

test('independent hand calculation with different entry/exit notionals',()=> {
  const r=calculate({...base,entry:'2000',quantity:'0.5',mark:'2100',oracle:'2000',fundingRate:'0.01',fundingCount:'24',entrySlip:'0',exitSlip:'0'},asset);
  const result=r.at('2100');
  near(result.gross,50);near(result.entryFee,.45);near(result.exitFee,.4725);near(result.funding,2.4);near(result.net,46.6775);
});
test('official API documentation ROE example: entry notional / leverage, excludes fees',()=> {
  const r=calculate({...base,entry:'2986.3',quantity:'0.0335',leverage:'20',mark:'2985.9',oracle:'2985.9',priceMode:'fixed'}, {...asset,szDecimals:4});
  near(r.unrealized,-.0134);near(Number(r.currentRoe)/100,-.0026789,1e-8);
  assert.notEqual(r.currentRoe.toString(),r.current.netRoe.toString());
});
test('funding paid or received uses oracle, independently of mark and entry',()=> {
  for(const side of ['long','short'])for(const rate of ['0.01','-0.01']) {
    const r=calculate({...base,side,fundingRate:rate,oracle:'50000',mark:'65000',fundingCount:'3'},asset);
    near(r.funding,(side==='long'?1:-1)*50000*.01*Number(rate)/100*3);
  }
});
test('fixed filled entry avoids double counting entry slippage',()=> {
  const r=calculate({...base,priceMode:'fixed',entrySlip:'2'},asset);
  near(r.entryFill,60000);near(r.at('60000').slippage,.12);
});
test('normal limits are taker; post-only uses maker and permits rebate',()=> {
  const limit=calculate({...base,entryOrder:'limit',exitOrder:'limit'},asset);
  near(limit.at('60000').entryFee,.27);near(limit.at('60000').exitFee,.27);near(limit.slippage,0);
  const maker=calculate({...base,entryOrder:'maker',exitOrder:'maker',makerFee:'-0.003'},asset);
  near(maker.at('60000').entryFee,-.018);near(maker.at('60000').exitFee,-.018);
});
test('slippage changes execution prices and fees without double counting PnL',()=> {
  for(const side of ['long','short']) {
    const r=calculate({...base,side,entrySlip:'1',exitSlip:'2'},asset);const at=r.at('60000');
    near(at.net,Number(at.gross)-Number(at.slippage)-Number(at.entryFee)-Number(at.exitFee)-Number(at.funding));
    near(at.exitFee,600*(side==='long'?.98:1.02)*.00045);
  }
});
test('price precision combines 5 significant figures, decimal cap, integer exception',()=> {
  const cases=[['1234.56',0,'up','1234.6'],['1234.56',0,'down','1234.5'],['123456',5,'up','123456'],['0.012345',1,'up','0.01235'],['0.0012345',0,'down','0.001234'],['9.99999',0,'up','10'],['0.0000001',0,'up','0.000001']];
  for(const [p,sz,dir,want] of cases)assert.equal(roundPrice(p,sz,dir).toString(),want);
});
test('rounded targets reach goal, and previous valid price fails it across scale/side/fees',()=> {
  for(const entry of ['0.000123','0.01234','1.23','9999','60000','123456'])
  for(const side of ['long','short'])for(const order of ['market','limit','maker'])
  for(const fundingRate of ['-0.00125','0','0.00125']) {
    const a={...asset,szDecimals:0};
    const r=calculate({...base,entry,mark:entry,oracle:entry,quantity:String(Math.ceil(1000/Number(entry))),side,
      entryOrder:order,exitOrder:order,fundingRate,target:'1'},a);
    assert.ok(r.net.gte(1),JSON.stringify({entry,side,order,fundingRate}));
    const previous=r.price.minus(priceTick(r.price,a.szDecimals).mul(side==='long'?1:-1));
    if(previous.gt(0)) assert.ok(r.at(previous).net.lt(1),'one valid tick closer must fail goal');
    assert.ok(r.at(r.breakEven).net.gte(0));
  }
});
test('account, quantity, leverage remain independent; margin uses mark',()=> {
  const a=calculate(base,asset), b=calculate({...base,account:'2000',leverage:'20',mark:'66000'},asset);
  assert.equal(a.price.toString(),b.price.toString());
  near(b.requiredMargin,33);near(b.entryMargin,30.006);
  near(Number(a.accountRoi)/Number(b.accountRoi),2);
});
test('tier boundary, invalid quantity, insufficient funds and isolated restrictions warn',()=> {
  assert.equal(leverageLimit(asset,'149999999.99'),40);assert.equal(leverageLimit(asset,'150000000'),20);
  const r=calculate({...base,quantity:'2500.000001',account:'1',leverage:'40'}, {...asset,onlyIsolated:true});
  assert.ok(r.warnings.some(x=>x.includes('小数5桁')));assert.ok(r.warnings.some(x=>x.includes('上限は20')));
  assert.ok(r.warnings.some(x=>x.includes('証拠金不足')));assert.ok(r.warnings.some(x=>x.includes('対応していません')));
});
test('reject blank, zero, NaN, fractional leverage, negative target and unreachable short goal',()=> {
  for(const change of [{quantity:'0'},{quantity:''},{entry:'NaN'},{account:'0'},{leverage:'1.5'},{target:'-1'},{fundingCount:'-1'},{side:'short',target:'1000000000'}]) {
    assert.throws(()=>calculate({...base,...change},asset));
  }
});
test('V4 confirmed funding and conservative receipt setting preserve signs without excluding settled receipts',()=> {
  const input={...base,priceMode:'fixed',side:'short',oracle:'60000',fundingRate:'0.01',fundingCount:'10',confirmedFunding:'-2'};
  const conservative=calculate({...input,fundingCredit:'exclude'},asset);
  near(conservative.predictedFunding,-.6);near(conservative.funding,-2);
  const included=calculate({...input,fundingCredit:'include'},asset);near(included.funding,-2.6);
  const payment=calculate({...input,side:'long',fundingCredit:'exclude'},asset);near(payment.funding,-1.4);
  const noForecast=calculate({...input,fundingCount:'0',fundingCredit:'exclude'},asset);near(noForecast.funding,-2);
  assert.ok(conservative.at('60000').net.lt(included.at('60000').net));
  assert.throws(()=>calculate({...input,confirmedFunding:''},asset));
});
test('budget buttons round down and reserve entry fees/slippage without changing account or leverage',()=> {
  for(const fraction of ['0.5','0.75','0.9','1'])for(const side of ['long','short']) {
    const input={...base,side,target:'0'};
    const q=quantityForBudget(input,asset,fraction);
    const r=calculate({...input,quantity:q.toFixed()},asset);
    assert.ok(q.decimalPlaces()<=5);
    assert.ok(r.requiredMargin.plus(r.entryFee).plus(q.mul(input.entry).mul('.0002')).lte(Number(input.account)*Number(fraction)));
    const next=calculate({...input,quantity:q.plus('.00001').toFixed()},asset);
    assert.ok(next.requiredMargin.plus(next.entryFee).plus(q.plus('.00001').mul(input.entry).mul('.0002')).gt(Number(input.account)*Number(fraction)));
  }
  assert.equal(base.account,'1000');assert.equal(base.leverage,'10');
});
test('quantity budget respects a lower leverage tier and does not spend maker rebates',()=> {
  const input={...base,priceMode:'fixed',account:'1000000000',leverage:'40'};
  const q=quantityForBudget(input,asset,'1');
  assert.ok(q.mul(input.mark).lt(150000000));assert.equal(leverageLimit(asset,q.mul(input.mark)),40);
  const rebateInput={...base,priceMode:'fixed',entryOrder:'maker',makerFee:'-0.003'};
  const rebateQuantity=quantityForBudget(rebateInput,asset,'1');
  assert.ok(rebateQuantity.mul(rebateInput.mark).div(rebateInput.leverage).lte(rebateInput.account));
  assert.throws(()=>quantityForBudget({...base,account:'-1'},asset,'1'));
  assert.throws(()=>quantityForBudget(base,asset,'1.1'));
});
