import { buildYouthPromotions } from '../supabase/functions/_shared/youth-promotions.mjs';
// Run with a disposable local Postgres database named contact_database_test:
// CONTACT_DATABASE_TEST_URL=postgres://postgres@127.0.0.1:PORT/contact_database_test node --test tests/contact-database.integration.test.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import test from 'node:test';
import postgres from 'postgres';
import { makeCampRequest } from '../src/utils/torwarttage.ts';
import {withContactDatabase} from '../supabase/functions/contact-request/database.mjs';
import {buildEventConfirmation,deliverEventConfirmation} from '../supabase/functions/_shared/event-confirmation.mjs';
import {buildYouthReceipt,shouldSendYouthReceipt} from '../supabase/functions/contact-request/youth-receipt.mjs';
import {resolveContactRecipients} from '../supabase/functions/contact-request/recipients.mjs';
import {prepareKeeperParticipant} from '../supabase/functions/contact-request/torwarttage-participant.mjs';
import {deliverKeeperRegistration} from '../supabase/functions/contact-request/torwarttage-registration.mjs';
import {applyTeamAllocation} from '../supabase/functions/contact-request/team-allocation.mjs';
import {tournamentPayment} from '../supabase/functions/_shared/tournament-payment.mjs';
import {BAMBINI_EVENT} from '../supabase/functions/_shared/bambini-event.mjs';
import {URMEL_EVENT} from '../supabase/functions/_shared/urmel-event.mjs';
import {GIRLS_CUP_EVENT} from '../supabase/functions/_shared/girls-cup-event.mjs';
import {getBambiniRouting,BAMBINI_SUCCESS_MESSAGE,prepareBambiniRegistration} from '../supabase/functions/contact-request/bambini-registration.mjs';
import {TOURNAMENT_NOTIFICATION_RECIPIENT,buildTournamentNotification,deliverTournamentNotification} from '../supabase/functions/_shared/tournament-notification.mjs';

const databaseUrl=process.env.CONTACT_DATABASE_TEST_URL;
test('complete HTTP submission stores contact data through the real driver and prevents captcha reuse',{skip:!databaseUrl},async()=>{
 const url=new URL(databaseUrl);
 assert.ok(['127.0.0.1','localhost','[::1]'].includes(url.hostname)&&url.pathname==='/contact_database_test','Only a disposable local test database is allowed');
 const sql=postgres(databaseUrl,{prepare:false,max:1}),mails=[];
 try{
  await sql.unsafe(`
   do $$ begin if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if; end $$;
   do $$ begin if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if; if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if; end $$;
   create table if not exists public.contact_anfragen (
    id uuid primary key default gen_random_uuid(),created_at timestamptz not null default now(),thema text,routing_schluessel text,anfrageart text,
    empfaenger_email text,empfaenger_emails text[],vorname text,nachname text,email text,telefon text,
    gegner_verein text,gegner_mannschaft text,nachricht text,datenschutz_bestaetigt boolean,
    benachrichtigung_status text,mail_modus text,resend_id text,benachrichtigung_fehler text
   );
   create table if not exists public.contact_captcha_challenges(id uuid primary key default gen_random_uuid(),antwort integer,expires_at timestamptz default now()+interval '10 minutes');
   create table if not exists public.gst_anmeldungen(id uuid primary key default gen_random_uuid());
   create table if not exists public.contact_empfaenger(schluessel text primary key,email text,weitere_emails text[],bezeichnung text,aktiv boolean default true);
   grant usage on schema public to service_role;
   grant select,insert,update,delete on public.contact_anfragen,public.contact_captcha_challenges,public.contact_empfaenger to service_role;
   insert into public.contact_empfaenger values
    ('general','one@example.invalid',array[]::text[],'Kontakt',true),
    ('goalkeeping','keeper@example.invalid',array[]::text[],'Torwarttraining',true),
    ('team--jugend--u11-e3','training@example.invalid',array[]::text[],'Jugendtraining',true),
    ('team--fussball--herren','adults@example.invalid',array[]::text[],'Herren',true),
    ('youth-leadership','youth@example.invalid',array[]::text[],'Jugendleitung',true)
   on conflict (schluessel) do update set weitere_emails=excluded.weitere_emails;
  `);
  await sql.unsafe(readFileSync(new URL('../supabase/setup/torwarttage-2027.sql',import.meta.url),'utf8'));
  await sql.unsafe(readFileSync(new URL('../supabase/migrations/20261025164806_event_registration_confirmations.sql',import.meta.url),'utf8'));
  await sql.unsafe(readFileSync(new URL('../supabase/migrations/20261025182534_event_team_rosters.sql',import.meta.url),'utf8'));
  await sql.unsafe(readFileSync(new URL('../supabase/migrations/20261105100858_event_roster_time_preferences.sql',import.meta.url),'utf8'));
  await sql.unsafe(readFileSync(new URL('../supabase/migrations/20261222114047_limit_torwarttage_2027.sql',import.meta.url),'utf8'));
  await sql.unsafe(readFileSync(new URL('../supabase/migrations/20261222120229_torwarttage_2027_waitlist.sql',import.meta.url),'utf8'));
  await sql.unsafe(readFileSync(new URL('../supabase/migrations/20261222200119_torwarttage_2027_remaining.sql',import.meta.url),'utf8'));
  for (const role of ['anon', 'authenticated']) {
   const [access] = await sql`select
    has_table_privilege(${role}, 'public.torwarttage_2027_waitlist', 'select, insert, update, delete') as direct,
    has_function_privilege(${role}, 'public.get_torwarttage_2027_availability(text)', 'execute') as availability,
    has_function_privilege(${role}, 'public.submit_torwarttage_2027(jsonb,text,text)', 'execute') as submit`;
   assert.deepEqual(access,{direct:false,availability:false,submit:false});
  }
  // The earlier team registration RPC uses SELECT FOR UPDATE on the category.
  await sql.unsafe('grant update on public.event_team_categories to service_role');
  const query={};for(const method of ['insert','update','delete','select','eq','lt','single','maybeSingle'])query[method]=()=>query;
  query.then=(resolve,reject)=>Promise.resolve({data:null,error:{code:'PGRST303',message:'JWT issued at future'}}).then(resolve,reject);
  const rest={from:()=>query,rpc:()=>query};let handle;
  const source=stripTypeScriptTypes(readFileSync(new URL('../supabase/functions/contact-request/index.ts',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,''));
  runInNewContext(source,{
   Request,Response,URL,crypto,console,withContactDatabase,createClient:()=>rest,postgres:()=>sql,
   BAMBINI_EVENT,URMEL_EVENT,GIRLS_CUP_EVENT,getBambiniRouting,BAMBINI_SUCCESS_MESSAGE,prepareBambiniRegistration,
   buildEventConfirmation,deliverEventConfirmation,applyTeamAllocation,prepareKeeperParticipant,deliverKeeperRegistration,
   buildYouthReceipt,shouldSendYouthReceipt,
   resolveContactRecipients:options=>resolveContactRecipients({...options,trainerLookup:false}),
   TOURNAMENT_NOTIFICATION_RECIPIENT,buildTournamentNotification,deliverTournamentNotification,
   loadYouthSponsors:async()=>[],
   loadYouthPromotions: async options => buildYouthPromotions(options),
   tournamentPayment,
   Deno:{env:{get:key=>({SUPABASE_URL:'https://example.org',SUPABASE_SERVICE_ROLE_KEY:'test-only',SUPABASE_DB_URL:databaseUrl,ALLOWED_ORIGINS:'https://bsvnordstern.de'})[key]},serve:fn=>{handle=fn}},
   getEmailRuntimeConfig:()=>({mode:'test'}),
   sendEmail:async mail=>{
    mails.push(mail);
    return {id:Array.isArray(mail.to)&&mail.to[0]==='keeper@example.invalid'?'club-id':'provider-id',mode:'test'};
   },
  });
  const headers={Origin:'https://bsvnordstern.de','Content-Type':'application/json'};
  const challenge=await handle(new Request('https://example.org/contact-request',{headers}));assert.equal(challenge.status,200);
  const captcha=await challenge.json(),message="Grüße vom BSV – 'Anfrage' mit \"Anführungszeichen\"\nZweite Zeile; kein SQL.";
  const values={topic:'general',firstName:'Jérôme',lastName:'Test',email:'sender@example.invalid',phone:'0123456789',message,privacyAccepted:true,captchaToken:captcha.token,captchaAnswer:captcha.a+captcha.b};
  const submit=()=>handle(new Request('https://example.org/contact-request',{method:'POST',headers,body:JSON.stringify(values)}));
  const response=await submit(),result=await response.json();
  assert.equal(response.status,201,JSON.stringify(result));assert.equal(result.saved,true);assert.equal(result.notificationStatus,'versendet');
  const [stored]=await sql`select * from public.contact_anfragen where id=${result.inquiryId}`;
  assert.equal(stored.nachricht,message);assert.equal(stored.vorname,'Jérôme');assert.equal(stored.telefon,'0123456789');assert.equal(stored.datenschutz_bestaetigt,true);
  assert.deepEqual(stored.empfaenger_emails,['one@example.invalid']);assert.equal(stored.benachrichtigung_status,'versendet');assert.equal(stored.resend_id,'provider-id');
  assert.equal(mails.length,1);assert.equal(mails[0].reply_to,values.email);
  assert.equal((await submit()).status,422);assert.equal(mails.length,1);
  const db=withContactDatabase(rest,()=>sql);
  const status=await db.from('contact_anfragen').update({benachrichtigung_status:'fehler',mail_modus:'test',benachrichtigung_fehler:'Provider unavailable'}).eq('id',result.inquiryId);
  assert.equal(status.error,null);
  const [updated]=await sql`select * from public.contact_anfragen where id=${result.inquiryId}`;
  assert.equal(updated.resend_id,'provider-id');assert.equal(updated.benachrichtigung_status,'fehler');assert.equal(updated.benachrichtigung_fehler,'Provider unavailable');
  const nextCaptcha=await (await handle(new Request('https://example.org/contact-request',{headers}))).json();
  const eventResponse=await handle(new Request('https://example.org/contact-request',{method:'POST',headers,body:JSON.stringify({...values,
   topic:BAMBINI_EVENT.topic,phone:'07732 123456',clubName:'FC Integration',timeSlots:['09:00'],registrationAccepted:true,
   captchaToken:nextCaptcha.token,captchaAnswer:nextCaptcha.a+nextCaptcha.b,
  })}));
  const eventResult=await eventResponse.json();assert.equal(eventResponse.status,201,JSON.stringify(eventResult));
  const [eventStored]=await sql`select * from public.contact_anfragen where id=${eventResult.inquiryId}`;
  assert.equal(eventStored.benachrichtigung_status,'versendet');assert.equal(eventStored.bestaetigung_status,'versendet');
  assert.equal(eventStored.bestaetigung_mail_modus,'test');assert.equal(eventStored.bestaetigung_resend_id,'provider-id');
  assert.equal(eventStored.bestaetigung_fehler,null);assert.equal(mails.length,3);assert.equal(mails[2].to,'sender@example.invalid');
  const eventTeams=await sql`select preferred_time_slots from public.event_team_registrations where inquiry_id=${eventResult.inquiryId}`;
  assert.deepEqual(eventTeams.map(team=>team.preferred_time_slots),[['09:00']]);
  const confirmationError=await db.from('contact_anfragen').update({bestaetigung_status:'fehler',bestaetigung_mail_modus:'test',bestaetigung_resend_id:null,bestaetigung_fehler:'Rejected'}).eq('id',eventResult.inquiryId);
  assert.equal(confirmationError.error,null);
  const [after]=await sql`select * from public.contact_anfragen where id=${eventResult.inquiryId}`;
  assert.equal(after.benachrichtigung_status,'versendet');assert.equal(after.resend_id,'provider-id');assert.equal(after.bestaetigung_status,'fehler');
  // A published Torwarttage form, including legacy clients, uses this same service.
  const assertAvailability=async remaining=>{
   const expected={basic:remaining.basic>0,top:remaining.top>0,remaining};
   const [row]=await sql`select public.get_torwarttage_2027_availability('test') as free`;
   assert.deepEqual(row.free,expected);
   const response=await handle(new Request('https://example.org/contact-request?action=torwarttage-2027',{headers}));
   assert.equal(response.status,200);
   assert.deepEqual(await response.json(),{ok:true,...expected});
  };
  const campPayload=days=>{
   const form=new FormData();
   for(const [key,value] of Object.entries({...values,days,childName:'Test Kind',birthDate:'03.05.2017',shirtName:'BSV',shirtSize:'140',shirtNumber:'1',consent:'on'})) form.set(key,value);
   return makeCampRequest(form);
  };
  const submitCamp=async(days,adjust=()=>{})=>{
   const task=await (await handle(new Request('https://example.org/contact-request',{headers}))).json();
   const body={...campPayload(days),captchaToken:task.token,captchaAnswer:task.a+task.b};
   adjust(body);
   return handle(new Request('https://example.org/contact-request',{method:'POST',headers,body:JSON.stringify(body)}));
  };
  await assertAvailability({basic:10,top:10});
  for(const change of [
   {message:campPayload('both').message+'\nGeschenkgutschein gewünscht'},
   {message:campPayload('both').message.padEnd(4999,'x'),giftVoucher:true},
   {birthDate:'2017-02-29'},{birthDate:'2017-05-04'},{birthDate:undefined},
   {childName:'Bad\r\nBcc: bad@example.invalid'},{childName:'bad.invalid'},
  ]){
   assert.equal((await submitCamp('both',body=>Object.assign(body,change))).status,422);
  }
  assert.equal(mails.length,3);
  assert.equal((await sql`select count(*)::int as n from public.torwarttage_2027_slots`)[0].n,0);
  const register=async(days,expected,{legacy=false,giftVoucher}={})=>{
   const sent=mails.length;
   let submitted;
   const response=await submitCamp(days,body=>{
    if(legacy){
     delete body.childName;delete body.birthDate;
     body.message=body.message.replace('Geburtsdatum 03.05.2017','Jahrgang 2017');
    }
    if(giftVoucher!==undefined)body.giftVoucher=giftVoucher;
    submitted=body.message;
   });
   const result=await response.json();
   assert.equal(response.status,201,JSON.stringify(result));
   assert.equal(result.saved,true);
   assert.deepEqual(result.keeperAllocations,expected);
   assert.equal(result.notificationStatus,'versendet');
   assert.equal(result.confirmationStatus,'versendet');
   const outgoing=mails.slice(sent);
   assert.equal(outgoing.length,2);
   const notice=outgoing.find(mail=>Array.isArray(mail.to));
   const receipt=outgoing.find(mail=>mail.to===values.email);
   assert.deepEqual(notice?.to,['keeper@example.invalid','youth@example.invalid']);
   assert.equal(notice.reply_to,values.email);
   assert.equal(receipt?.reply_to,'keeper@example.invalid');
   for (const part of [receipt.text,receipt.html]) {
    const payable=Object.values(expected).includes('reserved');
    assert.equal(part.includes('DE77 6925 0035 0004 1036 77'),payable);
    assert.equal(part.includes('Verwendungszweck'),payable);
    if(payable) assert.ok(part.includes(' / '+result.inquiryId.slice(0,8).toUpperCase()));
   }
   assert.doesNotMatch(JSON.stringify(result)+notice.html+notice.text,/DE77 6925|SOLADES1SNG/);
   const requested=giftVoucher===true;
   const reserved=Object.keys(expected).filter(day=>expected[day]==='reserved');
   const pdf=requested&&reserved.length>0;
   assert.equal(Object.hasOwn(result,'voucherStatus'),requested);
   if(requested)assert.equal(result.voucherStatus,pdf?'included':'waiting');
   assert.doesNotMatch(JSON.stringify(result)+notice.html+notice.text,/dokumente\/gutscheine/);
   assert.equal(notice.text.includes('Geschenkgutschein gewünscht'),requested);
   for(const part of [receipt.text,receipt.html]){
    assert.equal(part.includes('/dokumente/gutscheine/'),pdf);
    if(pdf)assert.ok(part.includes('torwarttage-2027-'+(reserved.length===2?'beide':reserved[0])+'-'));
   }
   for(const mail of outgoing){
    assert.match(mail.subject,/Nordstern Torwarttage 2027/);
    assert.ok(mail.subject.includes(legacy?'Test Kind (Jahrgang 2017)':'Test Kind (03.05.2017)'));
    assert.equal(/Warteliste/i.test(mail.subject),Object.values(expected).includes('waiting'));
    assert.doesNotMatch([mail.subject,mail.html,mail.text].join(' '),/Kontaktanfrage|Neue Anfrage/i);
    for(const [day,date] of Object.entries({basic:'BASIC · 30. März 2027',top:'TOP · 31. März 2027'})){
     assert.equal(mail.subject.includes(day.toUpperCase()),day in expected);
     if(day in expected){
      const label=expected[day]==='waiting'?'Warteliste':'Platz reserviert';
      const line=mail.text.split('\n').find(line=>line.includes(date));
      assert.ok(line?.includes(label),date+' – '+label);
      assert.ok(mail.html.includes(date)&&mail.html.includes(label));
     }
    }
   }
   const [stored]=await sql`select * from public.contact_anfragen where id=${result.inquiryId}`;
   assert.equal(stored.nachricht,submitted+(requested?'\nGeschenkgutschein gewünscht':''));
   assert.equal(stored.benachrichtigung_status,'versendet');assert.equal(stored.resend_id,'club-id');
   assert.equal(stored.bestaetigung_status,'versendet');assert.equal(stored.bestaetigung_resend_id,'provider-id');
   return result.inquiryId;
  };
  const single=await register('basic',{basic:'reserved'});
  await assertAvailability({basic:9,top:10});
  await register('both',{basic:'reserved',top:'reserved'},{legacy:true});
  await assertAvailability({basic:8,top:9});
  await sql`delete from public.contact_anfragen where id=${single}`;
  await assertAvailability({basic:9,top:9});
  await register('both',{basic:'reserved',top:'reserved'},{giftVoucher:'true'});
  await register('both',{basic:'reserved',top:'reserved'},{giftVoucher:true});
  for(let n=0;n<6;n++) await register('both',{basic:'reserved',top:'reserved'});
  await assertAvailability({basic:1,top:1});
  const contenders=postgres(databaseUrl,{prepare:false,max:4});
  try {
   const contact={thema:'torwarttage-2027',routing_schluessel:'torwarttage-2027',nachricht:campPayload('top').message};
   const race=await Promise.all(Array.from({length:4},()=>contenders.begin(async conn=>{
    await conn`set local role service_role`;
    const [row]=await conn`select public.submit_torwarttage_2027(${conn.json(contact)}::jsonb,'top','test') as submission`;
    return row.submission.allocations.top;
   })));
   assert.deepEqual(race.sort(),['reserved','waiting','waiting','waiting']);
  } finally {await contenders.end({timeout:1})}
  await assertAvailability({basic:1,top:0});
  const mixed=await register('both',{basic:'reserved',top:'waiting'},{giftVoucher:true});
  await assertAvailability({basic:0,top:0});
  const firstBasic=await register('basic',{basic:'waiting'});
  await register('top',{top:'waiting'});
  const both=await register('both',{basic:'waiting',top:'waiting'},{giftVoucher:true});
  assert.equal((await sql`select count(*)::int as n from public.torwarttage_2027_slots`)[0].n,20);
  assert.equal((await sql`select count(*)::int as n from public.torwarttage_2027_waitlist`)[0].n,8);
  assert.deepEqual((await sql`select public.get_torwarttage_2027_availability('live') as free`)[0].free,{basic:true,top:true,remaining:{basic:10,top:10}});
  // Cancel the mixed registration. A newcomer cannot take the vacant seat ahead of the queue.
  await sql`delete from public.contact_anfragen where id=${mixed}`;
  assert.equal((await sql`select count(*)::int as n from public.torwarttage_2027_waitlist where inquiry_id=${mixed}`)[0].n,0);
  await assertAvailability({basic:0,top:0});
  const lastBasic=await register('basic',{basic:'waiting'});
  const queue=await sql`select inquiry_id from public.torwarttage_2027_waitlist where camp_day='basic' order by queue_order`;
  assert.deepEqual(queue.map(row=>row.inquiry_id),[firstBasic,both,lastBasic]);
  await sql`delete from public.torwarttage_2027_waitlist where camp_day='basic'`;
  await assertAvailability({basic:1,top:0});
  await register('basic',{basic:'reserved'});
  await assertAvailability({basic:0,top:0});
  for (const [topic,address,expectedReceipt] of [
   ['goalkeeping','keeper@example.invalid',true],
   ['youth-leadership','youth@example.invalid',true],
   ['team--jugend--u11-e3--trial','training@example.invalid',true],
   ['team--fussball--herren--trial','adults@example.invalid',false],
  ]) {
   const start=mails.length;
   const challenge=await (await handle(new Request('https://example.org/contact-request',{headers}))).json();
   const body=JSON.stringify({...values,topic,captchaToken:challenge.token,captchaAnswer:challenge.a+challenge.b});
   const submitContact=()=>handle(new Request('https://example.org/contact-request',{method:'POST',headers,body}));
   const submitted=await submitContact(),contact=await submitted.json();
   assert.equal(submitted.status,201,JSON.stringify(contact));
   assert.equal(contact.confirmationStatus,expectedReceipt?'versendet':undefined);
   const [record]=await sql`select * from public.contact_anfragen where id=${contact.inquiryId}`;
   assert.deepEqual(record.empfaenger_emails,[address]);
   assert.equal(record.benachrichtigung_status,'versendet');
   assert.equal(record.resend_id,topic==='goalkeeping'?'club-id':'provider-id');
   assert.equal(record.bestaetigung_status,expectedReceipt?'versendet':null);
   assert.equal(record.bestaetigung_mail_modus,expectedReceipt?'test':null);
   assert.equal(record.bestaetigung_resend_id,expectedReceipt?'provider-id':null);
   assert.equal(record.bestaetigung_fehler,null);
   assert.deepEqual(mails[start].to,[address]);
   assert.equal(mails[start].reply_to,values.email);
   if(expectedReceipt) {
    const receipt=mails[start+1];
    assert.equal(receipt.to,values.email);
    assert.doesNotMatch(receipt.html+receipt.text,/Anführungszeichen|Jérôme|0123456789|@example.invalid/);
   }
   assert.equal((await submitContact()).status,422);
   assert.equal(mails.length-start,expectedReceipt?2:1);
  }
 }finally{await sql.end({timeout:1})}
});
