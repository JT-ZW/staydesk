import assert from 'node:assert/strict';
import {test} from 'node:test';
import {get} from 'svelte/store';
import {bookingAlternatives,changesBookingAllocation,conflict,database,hasPastStayChange,occupancy,saveDatabase} from '../src/lib/model.js';
import {guestDirectory} from '../src/lib/directory.js';
import {reportData} from '../src/lib/reports.js';
import {documentFilename} from '../src/lib/settings.js';

const occupied = {id:'existing',guest:'g1',property:'p1',room:'A',start:'2026-12-03',end:'2026-12-05',status:'Confirmed',currency:'USD',source:'Direct',total:300,payments:[{id:'p1',date:'2026-12-03',amount:120},{id:'r1',date:'2026-12-04',amount:-20}]};
const candidate = {...occupied,id:'new',room:'B'};

test('confirmed room or whole-unit bookings block all other room and unit allocations', () => {
  for (const status of ['Confirmed','Tentative','Enquiry']) {
    for (const room of ['','A','B']) {
      assert.equal(conflict([occupied],{...candidate,room,status}),true);
      assert.equal(conflict([{...occupied,room:''}],{...candidate,room,status}),true);
    }
  }
  assert.equal(conflict([{...occupied,status:'Tentative'}],candidate),false);
  assert.equal(conflict([occupied],{...candidate,status:'Cancelled'}),false);
  assert.equal(conflict([occupied],{...candidate,property:'p2'}),false);
  assert.equal(conflict([occupied],{...candidate,start:'2026-12-05',end:'2026-12-06'}),false);
  assert.equal(conflict([occupied],occupied),false);
});

test('suggested dates preserve the stay length and avoid confirmed stays', () => {
  const alternatives = bookingAlternatives([occupied],candidate,'2026-12-02');
  assert.ok(alternatives.length > 0);
  for (const option of alternatives) {
    assert.equal(conflict([occupied],{...candidate,...option}),false);
    assert.equal(Date.parse(option.end)-Date.parse(option.start),2*86400000);
    assert.ok(option.start >= '2026-12-02');
  }
  assert.equal(changesBookingAllocation({...occupied,total:400},occupied),false);
  assert.equal(changesBookingAllocation({...occupied,status:'Cancelled'},occupied),true);
  assert.equal(hasPastStayChange(occupied,null,'2026-12-04'),true);
  assert.equal(hasPastStayChange(occupied,occupied,'2026-12-04'),false);
});

test('availability reflects property-wide blocking while reports count occupied inventory', () => {
  const properties = [{id:'p1',mode:'Both',rooms:['A','B']}];
  const spaces = properties[0].rooms.map(room => ({property:'p1',room}));
  assert.equal(occupancy(spaces,[occupied],'2026-12-04',true),2);
  const result = reportData([occupied],properties,'2026-12-03','2026-12-05');
  assert.equal(result.reserved,2);
  assert.equal(result.capacity,6);
  assert.equal(result.currencies.USD.value,30000);
  assert.equal(result.currencies.USD.received,12000);
  assert.equal(result.currencies.USD.refunds,2000);
  assert.equal(result.currencies.USD.balance,20000);
  assert.equal(reportData([],properties,'2026-12-05','2026-12-03'),null);
});

test('guest lifetime totals and PDF filenames use the saved record', () => {
  const guest = {id:'g1',name:'Test / User'};
  const [summary] = guestDirectory([guest],[occupied],'2026-12-05');
  assert.equal(summary.completed,1);
  assert.equal(summary.nights,2);
  assert.deepEqual(summary.netRevenue,[['USD',10000]]);
  assert.equal(summary.favorites[0].room,'A');
  assert.equal(documentFilename({type:'Receipt',guest,issued:'2026-12-02'}),'receipt_test-user_02-12-2026');
});

test('failed persistence preserves the saved workspace state', async () => {
  const original = get(database);
  await assert.rejects(saveDatabase(db => ({...db,active:'changed'}),async () => {throw Error('Save failed');}),/Save failed/);
  assert.equal(get(database),original);
});
