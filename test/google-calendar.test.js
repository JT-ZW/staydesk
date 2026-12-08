import assert from 'node:assert/strict';
import {test} from 'node:test';
import {calendarEvent,desiredBookings} from '../supabase/functions/google-calendar/events.js';

const stay = {id:'stay',property:'cottage',room:'Room A',status:'Confirmed',start:'2026-12-10',end:'2026-12-12',
  guest:'private guest',total:100,currency:'USD',payments:[{amount:100}]};

test('calendar sync includes ongoing and future confirmed stays regardless of reminder timing', () => {
  const earlier = {...stay,id:'earlier',start:'2026-12-07',end:'2026-12-08'};
  const ongoing = {...stay,id:'ongoing',start:'2026-12-07'};
  const today = {...stay,id:'today',start:'2026-12-08'};
  const later = {...stay,id:'later',start:'2027-06-15',end:'2027-06-16'};
  const cancelled = {...stay,id:'cancelled',status:'Cancelled'};
  const enquiry = {...stay,id:'enquiry',status:'Enquiry'};
  const bookings = [stay,earlier,ongoing,today,later,cancelled,enquiry];
  assert.deepEqual(desiredBookings(bookings,new Set(),'2026-12-08'),[stay,ongoing,today,later]);
  assert.deepEqual(desiredBookings(bookings,new Set(['earlier','cancelled']),'2026-12-08'),[stay,earlier,ongoing,today,later]);
});

test('calendar payload uses property time and check-in reminder without exporting guest or payment data', () => {
  const workspace = {properties:[{id:'cottage',name:'Cottage'}],settings:{checkIn:'14:30',checkOut:'10:00'}};
  const event = calendarEvent(stay,workspace,{timezone:'Africa/Harare',reminder_minutes:30},'https://staydesk.example/workspace');
  assert.equal(event.summary,'Cottage · Room A');
  assert.deepEqual(event.start,{dateTime:'2026-12-10T14:30:00',timeZone:'Africa/Harare'});
  assert.deepEqual(event.end,{dateTime:'2026-12-12T10:00:00',timeZone:'Africa/Harare'});
  assert.deepEqual(event.reminders,{useDefault:false,overrides:[{method:'popup',minutes:1440}]});
  assert.doesNotMatch(JSON.stringify(event),/private guest|USD|payments|attendees/);
});
