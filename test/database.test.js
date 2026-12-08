import assert from 'node:assert/strict';
import {readdir,readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';

const id = value => '00000000-0000-0000-0000-'+String(value).padStart(12,'0');
const admin=id(1), operator=id(2), outsider=id(3), workspace=id(10), other=id(11);
const snapshot = bookings => ({settings:{},properties:[
  {id:'p1',mode:'Both',rooms:['A','B']},{id:'p2',mode:'Both',rooms:['A']}
],guests:[],bookings,documents:[]});
const confirmed = {id:'first',property:'p1',room:'A',start:'2026-12-03',end:'2026-12-05',status:'Confirmed',total:100,payments:[{id:'payment',amount:100}]};

test('all Supabase migrations enforce operator isolation, optimistic writes, availability, refunds and audit', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create table auth.users(id uuid primary key,email text,is_sso_user boolean default false);
      create table auth.sessions(id uuid primary key,user_id uuid references auth.users,created_at timestamptz default now());
      create function auth.uid() returns uuid language sql stable as
        $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function auth.jwt() returns jsonb language sql stable as
        $$select jsonb_build_object('session_id',current_setting('request.jwt.claim.session_id',true))$$;
      grant usage on schema auth to authenticated;
    `);
    const migrations = new URL('../supabase/migrations/',import.meta.url);
    for (const file of (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort()) {
      await db.exec(await readFile(new URL(file,migrations),'utf8'));
    }
    await db.query('insert into auth.users(id,email) values ($1,$2),($3,$4),($5,$6)',[admin,'admin@example.test',operator,'operator@example.test',outsider,'other@example.test']);
    const sessions = {[admin]:id(101),[operator]:id(102),[outsider]:id(103)};
    for (const [user,session] of Object.entries(sessions)) {
      await db.query('insert into auth.sessions(id,user_id) values ($1,$2)',[session,user]);
    }
    await db.query('insert into public.staydesk_admins values ($1)',[admin]);
    await db.query('insert into public.staydesk_workspaces(id,data) values ($1,$3),($2,$3)',[workspace,other,snapshot([])]);
    async function as(user, touch = true) {
      await db.exec('reset role; set role authenticated;');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user]);
      await db.query("select set_config('request.jwt.claim.session_id',$1,false)",[sessions[user]]);
      if (touch) assert.ok((await db.query('select public.staydesk_touch_session() as expires')).rows[0].expires);
    }
    const assign = async target => (await db.query('select public.staydesk_assign_operator($1,$2) as result',[target,'operator@example.test'])).rows[0].result;
    await as(operator);
    await assert.rejects(assign(workspace),/Only platform administrators/);
    await as(admin);
    assert.equal(await assign(workspace),'assigned');
    assert.equal(await assign(workspace),'already_assigned');
    assert.equal(await assign(other),'other_workspace');
    await as(operator);
    assert.deepEqual((await db.query('select id from public.staydesk_workspaces')).rows,[{id:workspace}]);
    await assert.rejects(db.query('select encrypted_token from public.staydesk_calendar_connections'),/permission denied/);
    await assert.rejects(db.query('select * from public.staydesk_claim_calendar_sync()'),/permission denied/);
    await db.exec('reset role; set role service_role');
    await db.query(`insert into public.staydesk_calendar_connections
      (user_id,workspace_id,calendar_id,encrypted_token,timezone,reminder_minutes)
      values ($1,$2,'test-calendar','test-ciphertext','Africa/Harare',1440)`,[operator,workspace]);
    assert.equal((await db.query('select user_id from public.staydesk_claim_calendar_sync()')).rows[0].user_id,operator);
    assert.equal((await db.query('select user_id from public.staydesk_claim_calendar_sync()')).rows.length,0);
    await as(operator);
    const save = (bookings,revision) => db.query('update public.staydesk_workspaces set data=$1 where id=$2 and revision=$3 returning revision',[snapshot(bookings),workspace,revision]);
    assert.equal((await save([confirmed],0)).rows[0].revision,1);
    assert.equal((await save([confirmed],0)).rows.length,0);
    await assert.rejects(save([{...confirmed,room:'Unknown room'}],1),/Choose a bookable space/);
    await assert.rejects(save([{...confirmed,total:99}],1),/cover payments/);
    await assert.rejects(save([{...confirmed,checkIn:{arrivedOn:confirmed.start},
      payments:[...confirmed.payments,{id:'extra',amount:1}]}],1),/cover payments/);
    const persisted = (await db.query('select revision,data from public.staydesk_workspaces where id=$1',[workspace])).rows[0];
    assert.equal(persisted.revision,1);
    assert.deepEqual(persisted.data.bookings,[confirmed]);
    for (const status of ['Confirmed','Tentative','Enquiry']) {
      await assert.rejects(save([confirmed,{...confirmed,id:'overlap',status,payments:[]}],1),{code:'23P01'});
    }
    const whole = {...confirmed,id:'whole',room:'',payments:[]};
    const nextStay = {...confirmed,id:'next',start:confirmed.end,end:'2026-12-06',payments:[]};
    const insert = bookings => db.query('insert into public.staydesk_workspaces(id,data) values ($1,$2)',[id(12),snapshot(bookings)]);
    await assert.rejects(save([confirmed,whole],1),{code:'23P01'});
    await assert.rejects(save([confirmed,confirmed],1),{code:'23514'});
    await assert.rejects(save([confirmed,{...whole,id:'orphan',property:'missing'}],1),{code:'23514'});
    await as(admin);
    await assert.rejects(insert([whole,confirmed]),{code:'23P01'});
    await assert.rejects(insert([whole,{...confirmed,room:'B'}]),{code:'23P01'});
    const tentative = {...confirmed,id:'tentative',status:'Tentative',payments:[]};
    await insert([whole,nextStay,{...confirmed,property:'p2'}, {...tentative,start:nextStay.end,end:'2026-12-08'}]);
    await assert.rejects(
      db.query('update public.staydesk_workspaces set data=$1 where id=$2',
        [snapshot([whole,{...nextStay,start:'2026-12-04'},{...confirmed,property:'p2'}]),id(12)]),
      {code:'23P01'}
    );
    const updateSecond = bookings => db.query('update public.staydesk_workspaces set data=$1 where id=$2',[snapshot(bookings),id(12)]);
    await updateSecond([{...whole,status:'Cancelled'},tentative,{...tentative,id:'other-enquiry',status:'Enquiry'}]);
    await updateSecond([whole,tentative]);
    await assert.rejects(updateSecond([whole,{...tentative,status:'Confirmed'}]),{code:'23P01'});
    await updateSecond([{...whole,status:'Cancelled'},{...tentative,status:'Confirmed'}]);
    const roomB = {...confirmed,id:'room-b',room:'B',payments:[]};
    await updateSecond([confirmed,{...roomB,status:'Tentative'}]);
    await updateSecond([confirmed,roomB]);
    await assert.rejects(updateSecond([confirmed,{...roomB,room:'A'}]),{code:'23P01'});
    await assert.rejects(updateSecond([confirmed,{...roomB,room:''}]),{code:'23P01'});
    await updateSecond([confirmed,roomB,{...whole,start:confirmed.end,end:'2026-12-06'}]);
    await as(operator);
    const refunded = {...confirmed,payments:[...confirmed.payments,{id:'refund',amount:-40}]};
    await save([refunded],1);
    await assert.rejects(save([{...refunded,payments:[...refunded.payments,{id:'too-much',amount:-61}]}],2),/Refunds cannot exceed/);
    const audit = (await db.query('select action,actor_email from public.staydesk_audit order by id desc limit 1')).rows[0];
    assert.deepEqual(audit,{action:'Refund recorded',actor_email:'operator@example.test'});
    const bookingRows = async () => (await db.query('select id,updated_at from public.staydesk_bookings')).rows;
    assert.deepEqual(await bookingRows(),[{id:'first',updated_at:null}]);
    const edited = {...refunded,total:120};
    await save([edited],2);
    const [updated] = await bookingRows();
    assert.ok(Number.isFinite(Date.parse(updated.updated_at)));
    await save([edited],3);
    assert.deepEqual(await bookingRows(),[updated]);
    assert.equal((await db.query("select has_table_privilege('public.staydesk_bookings','DELETE') as allowed")).rows[0].allowed,false);
    await save([],4);
    assert.deepEqual(await bookingRows(),[]);
    assert.deepEqual((await db.query('select action,subject_id from public.staydesk_audit order by id desc limit 1')).rows,
      [{action:'Booking removed',subject_id:'first'}]);
    await save([{...confirmed,id:'replacement',room:''}],5);
    await assert.rejects(db.query('delete from public.staydesk_audit'),/permission denied/);
    await as(outsider);
    assert.equal((await db.query('select id from public.staydesk_workspaces')).rows.length,0);
    assert.equal((await db.query('select id from public.staydesk_audit')).rows.length,0);
    assert.deepEqual(await bookingRows(),[]);
    await as(admin);
    await db.query('update public.staydesk_workspaces set enabled=false where id=$1',[workspace]);
    await as(operator);
    assert.equal((await db.query('select id from public.staydesk_workspaces')).rows.length,0);
    assert.equal((await db.query('select id from public.staydesk_audit')).rows.length,0);
    await db.exec('reset role');
    await db.query("update public.staydesk_session_activity set last_activity = now()-interval '15 minutes' where session_id=$1",[sessions[admin]]);
    await as(admin,false);
    assert.equal((await db.query('select public.staydesk_touch_session() as expires')).rows[0].expires,null);
    assert.equal((await db.query('select id from public.staydesk_workspaces')).rows.length,0);
    assert.equal((await db.query('update public.staydesk_workspaces set enabled=true returning id')).rows.length,0);
    await assert.rejects(assign(workspace),/active sessions/);
    await as(operator);
    await db.query('select public.staydesk_end_session()');
    assert.equal((await db.query('select public.staydesk_session_expiry() as expires')).rows[0].expires,null);
    assert.equal((await db.query('select public.staydesk_touch_session() as expires')).rows[0].expires,null);
  } finally { await db.close(); }
});
