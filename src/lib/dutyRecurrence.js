export function recurrenceDates(b){
 const valid=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
 const start=b.duty_date,type=b.recurrence_type||'NONE',end=type==='NONE'?start:b.end_date;
 if(!valid(start)||!valid(end)||end<start||(Date.parse(end)-Date.parse(start))/86400000>365)throw Error('Choose a valid date range of at most 366 days');
 if(!['NONE','DAILY','WEEKDAYS','WEEKLY','CUSTOM'].includes(type))throw Error('Invalid repeat option');
 const selected=b.recurrence_days||[];
 if(!Array.isArray(selected))throw Error('Invalid repeat days');
 if(type==='WEEKLY'&&(!selected.length||selected.some(x=>!Number.isInteger(x)||x<0||x>6)))throw Error('Select weekdays');
 if(type==='CUSTOM'&&(!selected.length||selected.some(x=>!valid(x)||x<start||x>end)))throw Error('Select valid custom dates within the range');
 const dates=[];for(let t=Date.parse(start);t<=Date.parse(end);t+=86400000){const d=new Date(t),s=d.toISOString().slice(0,10),w=d.getUTCDay();if(type==='NONE'||type==='DAILY'||type==='WEEKDAYS'&&w>0&&w<6||type==='WEEKLY'&&selected.includes(w)||type==='CUSTOM'&&selected.includes(s))dates.push(s)}
 if(!dates.length)throw Error('No matching dates');return {dates,type,end,selected};
}
