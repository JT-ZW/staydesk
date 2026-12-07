import {inventory,spacesOverlap} from './model.js';

const dayLength = 86400000;
const key = time => new Date(time).toISOString().slice(0,10);
const time = day => Date.parse(day + 'T00:00:00Z');
const format = day => new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'}).format(time(day));
const inRange = (day,start,end) => day >= start && day <= end;
const cents = amount => Math.round(amount*100);

export function reportData(bookings,properties,from,to) {
  const nights = (time(to)-time(from))/dayLength+1;
  if (!Number.isFinite(nights) || nights < 1) return null;
  const ids = new Set(properties.map(p => p.id));
  const items = bookings.filter(b => ids.has(b.property));
  const spaces = inventory(properties);
  const confirmed = items.filter(b => b.status === 'Confirmed');
  const daysPerBucket = Math.ceil(nights / 9);
  const periods = Array.from({length:Math.ceil(nights/daysPerBucket)},(_,index) => {
    const start = key(time(from)+index*daysPerBucket*dayLength);
    const end = key(time(from)+(Math.min(nights,(index+1)*daysPerBucket)-1)*dayLength);
    return {start,end,label:format(start)};
  });
  const currencies = Object.create(null);
  for (const b of items) {
    const included = b.status === 'Confirmed' && inRange(b.start,from,to);
    const transactions = b.payments.filter(p => inRange(p.date,from,to));
    if (!included && !transactions.length) continue;
    const row = currencies[b.currency] ??= {
      value:0,received:0,refunds:0,balance:0,sources:new Map(),
      trend:periods.map(period => ({...period,value:0,received:0}))
    };
    const add = (day,field,amount) => {
      const index = Math.floor((time(day)-time(from))/dayLength/daysPerBucket);
      row[field] += amount;
      row.trend[index][field] += amount;
    };
    if (included) {
      const total = cents(b.total);
      add(b.start,'value',total);
      row.balance += total - b.payments.reduce((sum,p) => sum+cents(p.amount),0);
      const source = b.source || 'Unspecified';
      row.sources.set(source,(row.sources.get(source) ?? 0)+total);
    }
    for (const payment of transactions) {
      if (payment.amount < 0) row.refunds -= cents(payment.amount);
      else add(payment.date,'received',cents(payment.amount));
    }
  }
  const end = time(to)+dayLength;
  let reserved = 0;
  for (const space of spaces) {
    const stays = confirmed.filter(b => b.property === space.property && spacesOverlap(b.room,space.room))
      .map(b => [Math.max(time(from),time(b.start)),Math.min(end,time(b.end))])
      .filter(([start,finish]) => finish > start).sort((a,b) => a[0]-b[0]);
    let previous = time(from);
    for (const [start,finish] of stays) {
      reserved += Math.max(0,finish-Math.max(previous,start))/dayLength;
      previous = Math.max(previous,finish);
    }
  }
  return {currencies,reserved,capacity:spaces.length*nights};
}
