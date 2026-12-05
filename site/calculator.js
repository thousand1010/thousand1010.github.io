import Decimal from './vendor/decimal.mjs';

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
const D = value => new Decimal(value);
const pct = value => D(value).div(100);

export function priceTick(price, szDecimals) {
  const p = D(price);
  if (!p.isFinite() || p.lte(0) || !Number.isInteger(szDecimals) || szDecimals < 0 || szDecimals > 6) {
    throw new Error('価格・数量精度が不正です。');
  }
  // Integers are always valid; fractional prices have <=5 significant figures.
  const decimals = Math.max(0, Math.min(6 - szDecimals, 4 - p.e));
  return D(10).pow(-decimals);
}

export function roundPrice(price, szDecimals, direction) {
  let p = D(price);
  if (p.lte(0)) throw new Error('正の利確価格では目標利益に届きません。条件を変更してください。');
  const mode = direction === 'up' ? Decimal.ROUND_CEIL : Decimal.ROUND_FLOOR;
  // Recheck when a price crosses a power of ten and its valid tick changes.
  for (let i = 0; i < 4; i++) {
    const tick = priceTick(p, szDecimals);
    const next = p.div(tick).toDecimalPlaces(0, mode).mul(tick);
    if (next.eq(p)) return next;
    p = next;
  }
  return p;
}

export function leverageLimit(asset, notional) {
  let max = asset.maxLeverage;
  for (const tier of asset.marginTiers ?? []) {
    if (D(notional).gte(tier.lowerBound)) max = Math.min(asset.maxLeverage, tier.maxLeverage);
  }
  return max;
}

export function quantityForBudget(input, asset, fraction) {
  try {
    const entry = D(input.entry), mark = D(input.mark), account = D(input.account), leverage = D(input.leverage);
    const share = D(fraction), side = input.side === 'short' ? -1 : 1;
    const rate = pct(input.entryOrder === 'maker' ? input.makerFee : input.takerFee);
    const slip = input.priceMode === 'follow' && input.entryOrder === 'market' ? pct(input.entrySlip) : D(0);
    if (![entry,mark,account,leverage,share,rate,slip].every(v=>v.isFinite()) ||
      [entry,mark,account,leverage,share].some(v=>v.lte(0)) || share.gt(1) || !leverage.isInteger() ||
      leverage.gt(asset.maxLeverage) || slip.lt(0) || slip.gte(1) || rate.abs().gte(0.1)) throw new Error();
    const fill = entry.mul(D(1).plus(slip.mul(side)));
    // Do not spend an unearned maker rebate when computing the available budget.
    const perUnit = mark.div(leverage).plus(Decimal.max(0,fill.mul(rate))).plus(entry.mul(slip));
    let quantity = account.mul(share).div(perUnit).toDecimalPlaces(asset.szDecimals,Decimal.ROUND_FLOOR);
    const step = D(10).pow(-asset.szDecimals);
    for (const tier of asset.marginTiers ?? []) {
      if (leverage.gt(tier.maxLeverage)) {
        const cap = D(tier.lowerBound).div(mark).div(step).ceil().minus(1).mul(step);
        quantity = Decimal.min(quantity,cap);
      }
    }
    if (quantity.lte(0)) throw new Error();
    return quantity;
  } catch { throw new Error('余力から数量を算出できません。価格・口座資金・レバレッジ・銘柄仕様を確認してください。'); }
}

export function calculate(input, asset) {
  const values = {};
  for (const key of ['entry', 'quantity', 'leverage', 'account', 'target', 'fundingRate', 'fundingCount',
    'oracle', 'mark', 'makerFee', 'takerFee', 'entrySlip', 'exitSlip', 'otherCosts', 'confirmedFunding']) {
    try { values[key] = D(input[key] ?? (key === 'confirmedFunding' ? 0 : undefined)); } catch { throw new Error('すべての数値欄に有効な値を入力してください。'); }
    if (!values[key].isFinite()) throw new Error('数値が大きすぎるか、不正です。');
  }
  const { entry, quantity: q, leverage, account, target, fundingRate, fundingCount, oracle, mark,
    makerFee, takerFee, entrySlip, exitSlip, otherCosts, confirmedFunding } = values;
  if ([entry, q, account, oracle, mark].some(v => v.lte(0))) throw new Error('価格・数量・口座資金は0より大きい値にしてください。');
  if (!leverage.isInteger() || leverage.lt(1) || leverage.gt(100)) throw new Error('レバレッジは1〜100の整数にしてください。');
  if (!fundingCount.isInteger() || fundingCount.lt(0) || fundingCount.gt(87600)) throw new Error('Funding決済回数は0〜87,600の整数にしてください。');
  if (target.lt(0) || otherCosts.lt(0) || entrySlip.lt(0) || exitSlip.lt(0) || entrySlip.gte(100) || exitSlip.gte(100)) {
    throw new Error('目標利益・その他コスト・スリッページは0以上、スリッページは100%未満にしてください。');
  }
  if ([makerFee, takerFee].some(v => v.abs().gte(10))) throw new Error('手数料率は±10%未満にしてください。');
  if (fundingRate.abs().gt(0.5)) throw new Error('Fundingは1時間あたり±0.5%以内で入力してください。');
  if (!['long','short'].includes(input.side) || !['market','limit','maker'].includes(input.entryOrder) ||
    !['market','limit','maker'].includes(input.exitOrder)) throw new Error('注文方法が不正です。');

  const side = D(input.side === 'long' ? 1 : -1);
  const entryRate = pct(input.entryOrder === 'maker' ? makerFee : takerFee);
  const exitRate = pct(input.exitOrder === 'maker' ? makerFee : takerFee);
  const slipIn = input.priceMode === 'follow' && input.entryOrder === 'market' ? pct(entrySlip) : D(0);
  const slipOut = input.exitOrder === 'market' ? pct(exitSlip) : D(0);
  const entryFill = entry.mul(D(1).plus(side.mul(slipIn)));
  const exitFactor = D(1).minus(side.mul(slipOut));
  const notional = q.mul(entryFill);
  const entryFee = notional.mul(entryRate);
  const predictedFunding = side.mul(q).mul(oracle).mul(pct(fundingRate)).mul(fundingCount);
  const includedForecast = input.fundingCredit === 'include' ? predictedFunding : Decimal.max(0,predictedFunding);
  const funding = confirmedFunding.plus(includedForecast);
  const entrySlippage = q.mul(entry).mul(slipIn);
  const entryMargin = notional.div(leverage);
  const requiredMargin = q.mul(mark).div(leverage);
  const at = quote => {
    const price = D(quote);
    const exitFill = price.mul(exitFactor);
    const gross = side.mul(q).mul(price.minus(entry));
    const exitSlippage = q.mul(price).mul(slipOut);
    const slippage = entrySlippage.plus(exitSlippage);
    const fillPnl = side.mul(q).mul(exitFill.minus(entryFill));
    const exitFee = q.mul(exitFill).mul(exitRate);
    const net = fillPnl.minus(entryFee).minus(exitFee).minus(funding).minus(otherCosts);
    return { price, exitFill, gross, fillPnl, entryFee, exitFee, funding, predictedFunding, includedForecast, confirmedFunding, slippage, otherCosts, net,
      grossRoe: fillPnl.div(entryMargin).mul(100), netRoe: net.div(entryMargin).mul(100),
      accountRoi: net.div(account).mul(100) };
  };
  const solve = goal => goal.div(q).plus(side.mul(entryFill)).plus(entryFill.mul(entryRate))
    .plus(funding.plus(otherCosts).div(q)).div(side.minus(exitRate).mul(exitFactor));
  const direction = input.side === 'long' ? 'up' : 'down';
  const targetRaw = solve(target);
  let targetPrice = roundPrice(targetRaw, asset.szDecimals, direction);
  let result = at(targetPrice);
  // Decimal division can produce a final digit below an exact boundary.
  if (result.net.lt(target)) {
    targetPrice = roundPrice(targetPrice.plus(priceTick(targetPrice, asset.szDecimals).mul(side)), asset.szDecimals, direction);
    result = at(targetPrice);
  }
  if (targetPrice.lte(0) || result.net.lt(target)) throw new Error('この条件では正の価格で目標利益を達成できません。');
  const breakRaw = solve(D(0));
  const breakEven = breakRaw.gt(0) ? roundPrice(breakRaw, asset.szDecimals, direction) : null;
  const available = account.minus(requiredMargin).minus(entryFee).minus(entrySlippage);
  const maxLeverage = leverageLimit(asset, q.mul(mark));
  const warnings = [];
  if (q.decimalPlaces() > asset.szDecimals) warnings.push(`数量は小数${asset.szDecimals}桁までです。入力数量では発注できません。`);
  if (leverage.gt(maxLeverage)) warnings.push(`現在の建玉額でのレバレッジ上限は${maxLeverage}倍です。`);
  if (available.lt(0)) warnings.push('証拠金不足の概算です。数量・レバレッジ・口座資金を確認してください。');
  if (notional.lt(10)) warnings.push('建玉額が10 USDC未満です。新規注文の最低注文額に注意してください。');
  if (asset.onlyIsolated || ['strictIsolated','noCross'].includes(asset.marginMode)) warnings.push('この銘柄はクロスマージンに対応していません。');
  if (asset.isDelisted) warnings.push('この銘柄は上場廃止されています。');
  if (predictedFunding.lt(0) && input.fundingCredit !== 'include') warnings.push('予測Fundingの受取は、設定により利益へ含めていません。');
  if (!roundPrice(entry, asset.szDecimals, 'up').eq(entry) && input.entryOrder !== 'market' && input.priceMode === 'follow') {
    warnings.push('指値エントリー価格が銘柄の価格精度に合っていません。');
  }
  const unrealized = side.mul(q).mul(mark.minus(entryFill));
  return { ...result, targetRaw, breakEven, entryFill, notional, entryMargin, requiredMargin, available,
    usage: requiredMargin.div(account).mul(100), maxLeverage, warnings, current: at(mark),
    currentRoe: unrealized.div(entryMargin).mul(100), unrealized, at };
}
