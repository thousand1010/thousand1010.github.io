// Offline SDK example: node examples/calculate.mjs
import {calculateRoi,quantityFromBudget} from '../site/sdk.js';

const asset={name:'ETH',szDecimals:3,maxLeverage:20};
const input={entry:'2000',quantity:'0.5',leverage:'10',account:'1000',target:'10',exitSlip:'0'};
console.log(JSON.stringify(calculateRoi(input,asset),null,2));
console.log(JSON.stringify(quantityFromBudget(input,asset,'0.5'),null,2));
