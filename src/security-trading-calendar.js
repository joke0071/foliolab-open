import {validCalendarDate} from './transactions.js';

const DAY=864e5;
const iso=ms=>new Date(ms).toISOString().slice(0,10);
const stamp=(year,month,day)=>Date.UTC(year,month-1,day);
const weekday=ms=>new Date(ms).getUTCDay();
const nth=(year,month,day,n)=>{const first=stamp(year,month,1);return first+((day-weekday(first)+7)%7+7*(n-1))*DAY;};
const observed=ms=>ms+({0:1,6:-1}[weekday(ms)]??0)*DAY;
const STANDARD_START='2021-01-01', CALENDAR_END='2028-12-31';
const germanVenue=venue=>venue==='XETR'||venue==='XFRA';
const supportedVenue=venue=>germanVenue(venue)||venue==='XNYS'||venue==='XNAS';
// Settlement-only Whit Monday in the official Deutsche Börse 2021 calendar.
export const xetraWhitMonday2021='2021-05-24';

export function securityTradingVenue(position){
 const venue=String(position.mic||position.exchange||'').toUpperCase();
 return {XETRA:'XETR',FRANKFURT:'XFRA'}[venue]??venue;
}
function easterSunday(year){
 // Gregorian computus.
 const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4;
 const f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30;
 const l=(32+2*e+2*Math.floor(c/4)-h-c%4)%7,m=Math.floor((a+11*h+22*l)/451);
 const date=h+l-7*m+114;
 return stamp(year,Math.floor(date/31),date%31+1);
}
function closures(year,venue){
 const easter=easterSunday(year),newYear=stamp(year,1,1);
 if(germanVenue(venue)){
  // Deutsche Börse cash-market calendar. Settlement-only sessions are closed.
  // The official 2019 and 2020 calendars list these additional closures.
  const historical={2019:[stamp(2019,6,10),stamp(2019,10,3)],2020:[stamp(2020,6,1)]};
  return new Set([newYear,easter-2*DAY,easter+DAY,stamp(year,5,1),...[24,25,26,31].map(d=>stamp(year,12,d)),...(historical[year]??[])]);
 }
 // NYSE and Nasdaq full-day closures; early closes still have an EOD observation.
 const june=year>=2022?[observed(stamp(year,6,19))]:[];
 const special=year===2025?[stamp(year,1,9)]:[];
 const memorial=stamp(year,5,31);
 return new Set([weekday(newYear)===0?newYear+DAY:newYear,nth(year,1,1,3),nth(year,2,1,3),
  easter-2*DAY,memorial-((weekday(memorial)+6)%7)*DAY,...june,...special,observed(stamp(year,7,4)),
  nth(year,9,1,1),nth(year,11,4,4),observed(stamp(year,12,25))]);
}
function tradingDays(venue,from,to){
 const holidays=new Map(),dates=[];
 for(let time=Date.parse(from);time<=Date.parse(to);time+=DAY){
  if(weekday(time)===0||weekday(time)===6)continue;
  const year=new Date(time).getUTCFullYear();
  if(!holidays.has(year))holidays.set(year,closures(year,venue));
  if(!holidays.get(year).has(time))dates.push(iso(time));
 }
 return dates;
}
export function expectedSecurityTradingDays(position,from,to){
 const venue=securityTradingVenue(position);
 if(!supportedVenue(venue))throw Error('Für diesen Handelsplatz liegt kein bestätigter Handelskalender vor.');
 if(!validCalendarDate(from)||!validCalendarDate(to)||from>to||
    from<STANDARD_START||to>CALENDAR_END||(Date.parse(to)-Date.parse(from))/DAY>=1826)
  throw Error('Zeitraum außerhalb des unterstützten Handelskalenders (2021–2028, höchstens fünf Jahre).');
 return tradingDays(venue,from,to);
}

// Local comparisons can use longer calendar coverage. Outside the returned
// interval a missing session cannot be classified as a market closure.
export function localComparisonCalendar(position,from,to){
 const venue=securityTradingVenue(position);
 if(!supportedVenue(venue)||!validCalendarDate(from)||!validCalendarDate(to))return null;
 const start=germanVenue(venue)?'2019-01-01':STANDARD_START;
 const first=from<start?start:from,last=to>CALENDAR_END?CALENDAR_END:to;
 if(first>last)return null;
 const sessions=new Set(tradingDays(venue,first,last));
 if(germanVenue(venue))sessions.delete(xetraWhitMonday2021);
 return {first,last,sessions};
}
