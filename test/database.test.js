import assert from 'node:assert/strict';
import {readdir,readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';

const id = value => '00000000-0000-0000-0000-'+String(value).padStart(12,'0');
const admin=id(1), operator=id(2), outsider=id(3), workspace=id(10), other=id(11);
const snapshot = bookings => ({settings:{},properties:[],guests:[],bookings,documents:[]});
const confirmed = {id:'first',property:'p1',room:'A',start:'2026-12-03',end:'2026-12-05',status:'Confirmed',payments:[{id:'payment',amount:100}]};

test('all Supabase migrations enforce operator isolation, optimistic writes, availability, refunds and audit', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create table auth.users(id uuid primary key,email text,is_sso_user boolean default false);
      create function auth.uid() returns uuid language sql stable as
        $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      grant usage on schema auth to authenticated;
    `);
    const migrations = new URL('../supabase/migrations/',import.meta.url);
    for (const file of (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort()) {
      await db.exec(await readFile(new URL(file,migrations),'utf8'));
    }
    await db.query('insert into auth.users(id,email) values ($1,$2),($3,$4),($5,$6)',[admin,'admin@example.test',operator,'operator@example.test',outsider,'other@example.test']);
    await db.query('insert into public.staydesk_admins values ($1)',[admin]);
    await db.query('insert into public.staydesk_workspaces(id,data) values ($1,$3),($2,$3)',[workspace,other,snapshot([])]);
    async function as(user) {
      await db.exec('reset role; set role authenticated;');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user]);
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
    const save = (bookings,revision) => db.query('update public.staydesk_workspaces set data=$1 where id=$2 and revision=$3 returning revision',[snapshot(bookings),workspace,revision]);
    assert.equal((await save([confirmed],0)).rows[0].revision,1);
    assert.equal((await save([confirmed],0)).rows.length,0);
    for (const status of ['Confirmed','Tentative','Enquiry']) {
      await assert.rejects(save([confirmed,{...confirmed,id:'overlap',room:'B',status,payments:[]}],1),/already has a confirmed booking/);
    }
    const refunded = {...confirmed,payments:[...confirmed.payments,{id:'refund',amount:-40}]};
    await save([refunded],1);
    await assert.rejects(save([{...refunded,payments:[...refunded.payments,{id:'too-much',amount:-61}]}],2),/Refunds cannot exceed/);
    const audit = (await db.query('select action,actor_email from public.staydesk_audit order by id desc limit 1')).rows[0];
    assert.deepEqual(audit,{action:'Refund recorded',actor_email:'operator@example.test'});
    await assert.rejects(db.query('delete from public.staydesk_audit'),/permission denied/);
    await as(outsider);
    assert.equal((await db.query('select id from public.staydesk_workspaces')).rows.length,0);
    assert.equal((await db.query('select id from public.staydesk_audit')).rows.length,0);
    await as(admin);
    await db.query('update public.staydesk_workspaces set enabled=false where id=$1',[workspace]);
    await as(operator);
    assert.equal((await db.query('select id from public.staydesk_workspaces')).rows.length,0);
    assert.equal((await db.query('select id from public.staydesk_audit')).rows.length,0);
  } finally { await db.close(); }
});
