export function initials(name) {
  return name.trim().split(/\s+/).slice(0,2).map(word => Array.from(word)[0] ?? '').join('').toUpperCase();
}

export function guestDirectory(guests, bookings, today) {
  const history = new Map();
  for (const booking of bookings) {
    if (!history.has(booking.guest)) history.set(booking.guest,[]);
    history.get(booking.guest).push(booking);
  }
  return guests.map(guest => {
    const stays = history.get(guest.id) ?? [];
    const confirmed = stays.filter(b => b.status === 'Confirmed');
    const stats = guestStayStats(stays,confirmed);
    const completed = confirmed.filter(b => b.end <= today);
    const upcoming = confirmed.filter(b => b.start >= today);
    return {
      guest,...stats,count:stays.length,completed:completed.length,upcoming:upcoming.length,
      type:completed.length ? 'Returning' : 'New',
      latest:completed.map(b => b.end).sort().at(-1),
      next:upcoming.map(b => b.start).sort()[0]
    };
  }).sort((a,b) => a.guest.name.localeCompare(b.guest.name));
}

function guestStayStats(stays, confirmed) {
  const netRevenue = new Map();
  for (const stay of stays) {
    for (const payment of stay.payments ?? []) {
      netRevenue.set(stay.currency,(netRevenue.get(stay.currency) ?? 0)+Math.round(payment.amount*100));
    }
  }

  const spaces = new Map();
  let nights = 0;
  for (const stay of confirmed) {
    const duration = (Date.parse(stay.end)-Date.parse(stay.start))/86400000;
    nights += Number.isFinite(duration) ? Math.max(0,duration) : 0;
    const room = stay.room || '';
    const key = JSON.stringify([stay.property,room]);
    const space = spaces.get(key) ?? {property:stay.property,room,count:0};
    space.count++;
    spaces.set(key,space);
  }
  const ranked = [...spaces.values()].sort((a,b) => b.count-a.count);
  return {
    confirmedCount:confirmed.length,nights,
    netRevenue:[...netRevenue].sort(([a],[b]) => a.localeCompare(b)),
    favorites:ranked.filter(space => space.count === ranked[0]?.count)
  };
}

export function formatGuestRevenue(cents, currency) {
  return new Intl.NumberFormat('en-US',{style:'currency',currency,currencyDisplay:'code'}).format(cents/100);
}
