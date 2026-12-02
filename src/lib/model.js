import { get, writable } from 'svelte/store';

export const statuses = ['Enquiry', 'Tentative', 'Confirmed', 'Cancelled'];
export const dateKey = (date = new Date()) => {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
};
export function offset(days, from = new Date()) {
  const result = new Date(from);
  result.setDate(result.getDate() + days);
  return dateKey(result);
}
export function conflict(bookings, candidate) {
  return conflictingStays(bookings,candidate).length > 0;
}
export function conflictingStays(bookings, candidate) {
  if (candidate.status !== 'Confirmed' || !candidate.start || !candidate.end || candidate.end <= candidate.start) return [];
  return bookings.filter(b => b.id !== candidate.id && b.status === 'Confirmed' &&
    b.property === candidate.property && (!b.room || !candidate.room || b.room === candidate.room) &&
    b.start < candidate.end && candidate.start < b.end);
}
export function seed() {
  return {
    properties: [{id:'p1',name:'Jacaranda House',rooms:['Garden Room','Loft Suite'],mode:'Both'},{id:'p2',name:'The Courtyard',rooms:[],mode:'Whole unit'}],
    guests: [{id:'g1',name:'Amara Moyo',email:'amara@example.com',phone:''},{id:'g2',name:'Oliver Hayes',email:'oliver@example.com',phone:''},{id:'g3',name:'Tariro Dube',email:'tariro@example.com',phone:''}],
    bookings: [
      {id:'b1',guest:'g1',property:'p1',room:'Garden Room',start:offset(1),end:offset(4),status:'Confirmed',total:360,currency:'USD',source:'Direct',followup:'',payments:[{id:'payment_demo',amount:120,date:dateKey(),type:'Deposit'}]},
      {id:'b2',guest:'g2',property:'p2',room:'',start:offset(3),end:offset(6),status:'Tentative',total:480,currency:'USD',source:'Airbnb',followup:offset(1),payments:[]},
      {id:'b3',guest:'g3',property:'p1',room:'',start:offset(5),end:offset(8),status:'Enquiry',total:720,currency:'USD',source:'WhatsApp',followup:offset(2),payments:[]}
    ],
    settings:{name:'Willow Stays',currencies:'USD',color:'#21634f',terms:'Thank you for choosing to stay with us.',template:'Classic',logo:''},
    documents:[]
  };
}
const initial = {active:'demo',workspaces:{demo:{enabled:true,data:seed()}}};
export const database = writable(initial);
const storageKey = 'staydesk-v1';

export function load() {
  database.set(initial);
  const saved = localStorage.getItem(storageKey);
  if (saved) database.set(JSON.parse(saved));
}

export async function saveDatabase(update, persist) {
  const previous = get(database);
  if (persist) {
    database.set(await persist(previous,update(previous)));
    return;
  }
  const next = update(get(database));
  localStorage.setItem(storageKey, JSON.stringify(next));
  database.set(next);
}

export function inventory(properties) {
  return properties.flatMap(p => p.mode !== 'Whole unit' && p.rooms.length
    ? p.rooms.map(room => ({property:p.id,room}))
    : [{property:p.id,room:''}]);
}

export function occupancy(spaces, bookings, day) {
  const confirmed = bookings.filter(b => b.status === 'Confirmed' && b.start <= day && day < b.end);
  return spaces.filter(space => confirmed.some(b => b.property === space.property && (!b.room || b.room === space.room))).length;
}


export function bookingAlternatives(bookings, candidate, property, today = dateKey()) {
  if (!property || !conflict(bookings,candidate)) return {spaces:[],dates:[]};
  const spaces = [
    ...(property.mode !== 'Rooms' ? [''] : []),
    ...(property.mode !== 'Whole unit' ? property.rooms : [])
  ].filter(room => room !== candidate.room && !conflict(bookings,{...candidate,room}));
  const dates = [];
  for (let distance = 1; distance <= 30 && dates.length < 3; distance++) {
    for (const shift of [distance,-distance]) {
      const start = offset(shift,new Date(candidate.start+'T12:00:00'));
      const end = offset(shift,new Date(candidate.end+'T12:00:00'));
      if (start >= today && !conflict(bookings,{...candidate,start,end})) dates.push({start,end});
      if (dates.length === 3) break;
    }
  }
  return {spaces,dates};
}


export function hasPastStayChange(candidate, original, today = dateKey()) {
  return ['start','end'].some(field => candidate[field] < today && candidate[field] !== original?.[field]);
}
