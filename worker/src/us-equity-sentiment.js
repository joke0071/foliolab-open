// Average rank of ties, mapped from ranks [1, N] to [0, 100]. The current
// observation belongs to the reference window; a constant series ranks at 50.
function latestPercentile(values){
 const target=values.at(-1);
 let below=0,equal=0;
 for(const value of values){
  if(Math.abs(value-target)<=1e-12)equal++;
  else if(value<target)below++;
 }
 return 100*(below+(equal-1)/2)/(values.length-1);
}

export function sentimentLabel(score){
 if(score<25)return 'Angst';
 if(score<45)return 'Vorsichtig';
 if(score<56)return 'Neutral';
 if(score<75)return 'Optimistisch';
 return 'Euphorie';
}

const trendDays=125,volDays=30,rankDays=504;
const required=trendDays+rankDays-1;
export function usEquitySentiment(observations){
 // Input consists of valid, dated observations in chronological order.
 const rows=observations.slice(-required);
 if(rows.length<required)throw Error('Insufficient closing history');
 const returns=[];
 for(let i=1;i<rows.length;i++){
  if(Date.parse(rows[i].date)-Date.parse(rows[i-1].date)>7*86400000)throw Error('Gap in closing history');
  returns[i]=Math.log(rows[i].value/rows[i-1].value);
 }
 const momentum=[],volatility=[];
 for(let i=trendDays-1;i<rows.length;i++){
  let sum=0;
  for(let j=i-trendDays+1;j<=i;j++)sum+=rows[j].value;
  const average=sum/trendDays;
  momentum.push((rows[i].value-average)/average);
  // Welford sample variance of 30 log returns. Annualise the deviation once.
  let mean=0,squares=0;
  for(let j=1;j<=volDays;j++){
   const r=returns[i-volDays+j],delta=r-mean;
   mean+=delta/j;
   squares+=delta*(r-mean);
  }
  volatility.push(Math.sqrt(squares/(volDays-1)*252));
 }
 if(!momentum.every(Number.isFinite)||!volatility.every(Number.isFinite))throw Error('Invalid market metrics');
 const value=Math.round((latestPercentile(momentum)+100-latestPercentile(volatility))/2);
 return {value,observed:rows.at(-1).date,classification:sentimentLabel(value),range:{low:0,high:100},
  momentum:momentum.at(-1),volatility:volatility.at(-1)};
}
