// Use only a disposable local database named newsletter_database_test.
import test from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import {readFile} from 'node:fs/promises';
import {withNewsletterDatabase} from '../supabase/functions/newsletter/database.mjs';
import {createNewsletterHandler} from '../supabase/functions/newsletter/handler.mjs';
const url=process.env.NEWSLETTER_DATABASE_TEST_URL;
test('complete signup, consent confirmation, welcome, unsubscribe and worker bookkeeping recover the actual clock rejection',{skip:!url},async()=>{
 const parsed=new URL(url);assert.equal(parsed.hostname,'127.0.0.1');assert.equal(parsed.pathname,'/newsletter_database_test');
 const sql=postgres(url,{max:1,prepare:false});
 try{
  await sql.unsafe('create role anon;create role authenticated;create role service_role bypassrls;create schema extensions;create extension pgcrypto with schema extensions;grant usage on schema extensions to service_role;');
  for(const file of ['20260924210448_newsletter_double_opt_in.sql','20260924215451_membership_newsletter_opt_in.sql','20260925090425_email_subscription_topics.sql','20260925124921_membership_email_confirmation_batches.sql','20260926204423_public_email_confirmation_batches.sql'])await sql.unsafe(await readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
  await sql.unsafe('create table public.contact_captcha_challenges(id uuid primary key default gen_random_uuid(),antwort int,expires_at timestamptz default now()+interval \'1 hour\');grant select,insert,delete on public.contact_captcha_challenges to service_role;');
  const failure={data:null,error:{code:'PGRST303',message:'JWT issued at future'}};
  const query=new Proxy({},{get:(_t,key)=>key==='then'?(resolve=>resolve(failure)):(()=>query)});
  const db=withNewsletterDatabase({from:()=>query,rpc:async()=>failure},()=>sql);
  const mails=[];const config={mode:'test',testMode:true,resendApiKey:'fake',mailFrom:'fixture@example.test'};
  const handle=createNewsletterHandler({db,config,serviceKey:'test-only',sendEmail:async mail=>{mails.push(mail);return {mode:'test',id:'fake-provider-'+mails.length};},fetcher:async()=>Response.json({sponsors:[]})});
  const request=body=>new Request('https://example.test/newsletter',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  for(const topics of [['newsletter'],['club_info'],['newsletter','club_info']]){
   const [captcha]=await sql`insert into public.contact_captcha_challenges(antwort) values(4) returning id`;
   const signup=await handle(request({action:'subscribe',email:'fixture-'+topics.join('-')+'@example.test',topics,consent:true,captchaToken:captcha.id,captchaAnswer:4}));
   assert.equal(signup.status,202,await signup.text());
   const confirmation=mails.at(-1);assert.match(confirmation.html,/email-header-organic/);
   const token=confirmation.text.match(/#token=([a-f0-9]{64})/)[1];
   const confirmed=await handle(request({action:'confirm',token,batch:topics.length===2}));assert.equal(confirmed.status,200,await confirmed.text());
   const welcome=mails.at(-1),unsubscribeToken=welcome.text.match(/abmelden#token=([a-f0-9]{64})/)[1];
   const unsubscribed=await handle(request({action:'unsubscribe',token:unsubscribeToken}));assert.equal(unsubscribed.status,200,await unsubscribed.text());
  }
  assert.equal(mails.length,6);assert.equal((await sql`select count(*)::int as n from public.newsletter_jobs where status='sent'`)[0].n,9);
  assert.equal((await sql`select count(*)::int as n from public.contact_captcha_challenges`)[0].n,0);
  assert.equal((await db.rpc('newsletter_claim_job',{p_mode:'test',p_job_id:null})).data.length,0);
  assert.equal((await db.rpc('newsletter_cleanup')).error,null);
 }finally{await sql.end();}
});
