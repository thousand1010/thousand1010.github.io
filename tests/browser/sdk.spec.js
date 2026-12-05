import {test,expect} from '@playwright/test';

test('standalone SDK imports in a browser and calculates without market or account requests',async({page,baseURL})=> {
  await page.route('**/sdk-check',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>SDK integration test</title>'}));
  const external=[];
  page.on('request',request=>{if(new URL(request.url()).origin!==new URL(baseURL).origin)external.push(request.url());});
  await page.goto('/sdk-check');
  const result=await page.evaluate(async()=> {
    const {calculateRoi,quantityFromBudget}=await import('./sdk.js');
    const asset={name:'ETH',szDecimals:3,maxLeverage:20};
    const input={entry:'2000',quantity:'0.5',leverage:'10',account:'1000',target:'10',exitSlip:'0'};
    return {calculation:calculateRoi(input,asset),budget:quantityFromBudget(input,asset,'0.5')};
  });
  expect(result.calculation.targetPrice).toBe('2021.9');expect(result.calculation.netProfit).toBe('10.0450725');
  expect(result.budget.quantity).toBe('2.488');expect(external).toEqual([]);
});
