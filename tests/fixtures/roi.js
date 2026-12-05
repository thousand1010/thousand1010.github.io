export const asset={name:'ETH',szDecimals:3,maxLeverage:20};
export const input={entry:'2000',quantity:'0.5',leverage:'10',account:'1000',target:'10',exitSlip:'0'};
export const key='test-only-not-a-production-key-123456';
export const env={ROI_API_KEY:key};
export const marketPayload=[{universe:[{name:'BTC',szDecimals:5,maxLeverage:40,marginTableId:1}],
  marginTables:[[1,{marginTiers:[{lowerBound:'0',maxLeverage:40},{lowerBound:'150000000',maxLeverage:20}]}]]},
  [{markPx:'60000',midPx:'60001',oraclePx:'59900',funding:'0.0000125',prevDayPx:'59000',dayNtlVlm:'1000000',openInterest:'100'}]];
export function upstream(onRequest=()=>{}) {
  return async(url,options)=>{onRequest(url,options);return {ok:true,json:async()=>marketPayload};};
}
