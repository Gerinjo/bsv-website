import test from 'node:test';
import assert from 'node:assert/strict';
import {withNewsletterDatabase} from '../supabase/functions/newsletter/database.mjs';
const clockError={code:'PGRST303',message:'JWT issued at future'};
function fixture(result={data:null,error:clockError}){
 const calls=[];const native=Object.assign(async(strings,...values)=>{const text=strings.join('?');calls.push({text,values});if(text.includes('set local role'))return [];return text.includes('as data')?[{data:'job-id'}]:[{antwort:4,expires_at:'2030-01-01'}];},{json:value=>value});
 const query=new Proxy({},{get:(_t,k)=>k==='then'?(resolve=>resolve(result)):(()=>query)});
 const rest={from:()=>query,rpc:()=>Promise.resolve(result)};
 return {db:withNewsletterDatabase(rest,()=>({begin:fn=>fn(native)})),rest,calls};
}
test('clock rejection recovers captcha consumption and known signup RPCs with bound parameters and service privileges',async()=>{
 const f=fixture();const id="not-sql'); drop table subscriptions; --";
 const captcha=await f.db.from('contact_captcha_challenges').delete().eq('id',id).select('antwort, expires_at').maybeSingle();
 assert.equal(captcha.data.antwort,4);assert.equal(f.calls[0].text,'set local role service_role');assert.ok(f.calls[1].values.includes(id));assert.ok(!f.calls[1].text.includes('drop table'));
 const args={p_email:'fixture@example.test',p_mode:'test',p_token_hash:'a'.repeat(64),p_message:{html:'fixture'},p_consent_version:'fixture',p_rate_key:'fixture',p_topic:'newsletter',p_topics:['newsletter','club_info']};
 for(const name of ['newsletter_request_topic','newsletter_request_topics'])assert.equal((await f.db.rpc(name,args)).data,'job-id');
});
test('healthy responses, network failures, expired JWTs, permissions and SQL errors never replay',async()=>{
 for(const error of [null,{code:'PGRST303',message:'JWT expired'},{code:'42501'},{code:'23505'}]){
  const response={data:null,error},f=fixture(response);assert.equal(await f.db.rpc('newsletter_cleanup'),response);assert.equal(f.calls.length,0);
 }
 const f=fixture();const broken=withNewsletterDatabase({rpc:async()=>{throw new Error('network');}},()=>assert.fail('must not connect'));
 await assert.rejects(broken.rpc('newsletter_cleanup'),/network/);assert.equal(f.calls.length,0);
});
test('unknown operations and missing configuration retain the original failure',async()=>{
 const f=fixture();assert.equal((await f.db.rpc('arbitrary_function')).error,clockError);assert.equal(f.calls.length,0);
 assert.equal((await withNewsletterDatabase(f.rest).rpc('newsletter_cleanup')).error,clockError);
 const result=await f.db.from('newsletter_jobs').update({lease_id:'forged'}).eq('id','id').eq('lease_id','lease');
 assert.equal(result.error,clockError);assert.equal(f.calls.filter(c=>c.text.includes('update ')).length,0);
});
