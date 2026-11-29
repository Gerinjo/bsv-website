const isClockFailure = error => error?.code === 'PGRST303' && error?.message === 'JWT issued at future';
const recoverableRpcs = new Set(['newsletter_cleanup','newsletter_claim_job','newsletter_request_topic','newsletter_request_topics','newsletter_confirm','newsletter_confirm_batch','newsletter_unsubscribe']);

// Recover only a gateway rejection that proves SQL has not run. Never replay
// a network failure, timeout, expired token, denied permission or SQL error.
export function withNewsletterDatabase(rest, connect) {
  const recover = async (request, operation) => {
    const result = await request;
    if (!connect || !isClockFailure(result.error)) return result;
    try {
      const data = await connect().begin(async sql => {
        await sql`set local role service_role`;
        return operation(sql);
      });
      return {data,error:null};
    } catch (error) {
      console.error('Newsletter-Datenbankverbindung fehlgeschlagen.', {code:error?.code || 'connection-failed'});
      return result;
    }
  };
  return {
    rpc(name,args={}) {
      const request=rest.rpc(name,args);
      return recoverableRpcs.has(name)?recover(request,sql=>newsletterRpc(sql,name,args)):request;
    },
    from(table) {
      let query=rest.from(table),operation='select',columns='',values,filters={},pending,singular=false;
      const chain={
        select(value){columns=value;query=query.select(value);return chain;},
        delete(){operation='delete';query=query.delete();return chain;},
        update(value){operation='update';values=value;query=query.update(value);return chain;},
        eq(key,value){filters[key]=value;query=query.eq(key,value);return chain;},
        single(){singular=true;query=query.single();return chain;},
        maybeSingle(){singular=true;query=query.maybeSingle();return chain;},
        then(resolve,reject){
          pending??=recover(query,sql=>newsletterQuery(sql,{table,operation,columns,values,filters,singular}));
          return pending.then(resolve,reject);
        },
      };
      return chain;
    },
  };
}

async function newsletterRpc(sql,name,a) {
  let rows;
  switch(name) {
    case 'newsletter_cleanup': await sql`select public.newsletter_cleanup()`;return null;
    case 'newsletter_claim_job': return sql`select * from public.newsletter_claim_job(p_mode=>${a.p_mode},p_job_id=>${a.p_job_id ?? null}::uuid)`;
    case 'newsletter_request_topic':
      rows=await sql`select public.newsletter_request_topic(p_email=>${a.p_email},p_mode=>${a.p_mode},p_token_hash=>${a.p_token_hash},p_message=>${sql.json(a.p_message)}::jsonb,p_consent_version=>${a.p_consent_version},p_rate_key=>${a.p_rate_key},p_topic=>${a.p_topic}) as data`;break;
    case 'newsletter_request_topics':
      rows=await sql`select public.newsletter_request_topics(p_email=>${a.p_email},p_mode=>${a.p_mode},p_token_hash=>${a.p_token_hash},p_message=>${sql.json(a.p_message)}::jsonb,p_consent_version=>${a.p_consent_version},p_rate_key=>${a.p_rate_key},p_topics=>${a.p_topics}::text[]) as data`;break;
    case 'newsletter_confirm':
      rows=await sql`select public.newsletter_confirm(p_token_hash=>${a.p_token_hash},p_mode=>${a.p_mode},p_unsubscribe_hash=>${a.p_unsubscribe_hash},p_message=>${a.p_message==null?null:sql.json(a.p_message)}::jsonb) as data`;break;
    case 'newsletter_confirm_batch':
      rows=await sql`select public.newsletter_confirm_batch(p_token_hash=>${a.p_token_hash},p_mode=>${a.p_mode},p_unsubscribe_hashes=>${sql.json(a.p_unsubscribe_hashes)}::jsonb,p_message=>${a.p_message==null?null:sql.json(a.p_message)}::jsonb) as data`;break;
    case 'newsletter_unsubscribe':
      rows=await sql`select public.newsletter_unsubscribe(p_token_hash=>${a.p_token_hash},p_mode=>${a.p_mode}) as data`;break;
    default: throw new Error('Unsupported newsletter operation');
  }
  return rows[0]?.data ?? null;
}

async function newsletterQuery(sql,{table,operation,columns,values,filters,singular}) {
  const keys=Object.keys(filters).sort().join(',');
  let rows;
  if(table==='contact_captcha_challenges'&&operation==='delete'&&columns==='antwort, expires_at'&&keys==='id') {
    rows=await sql`delete from public.contact_captcha_challenges where id=${filters.id}::uuid returning antwort,expires_at`;
  } else if(table==='newsletter_confirmation_batches'&&operation==='select'&&columns==='email, topics, confirmed_at, expires_at'&&keys==='mail_mode,token_hash') {
    rows=await sql`select email,topics,confirmed_at,expires_at from public.newsletter_confirmation_batches where token_hash=${filters.token_hash} and mail_mode=${filters.mail_mode}`;
  } else if(table==='newsletter_subscriptions'&&operation==='select') {
    if(columns==='*'&&keys==='id')rows=await sql`select * from public.newsletter_subscriptions where id=${filters.id}::uuid`;
    else if(columns==='email, topic, token_consumed, confirmation_expires_at'&&keys==='confirmation_token_hash,mail_mode') {
      rows=await sql`select email,topic,token_consumed,confirmation_expires_at from public.newsletter_subscriptions where confirmation_token_hash=${filters.confirmation_token_hash} and mail_mode=${filters.mail_mode}`;
    }
  } else if(table==='newsletter_confirmation_items'&&operation==='select'&&columns==='token_hash, subscription:newsletter_subscriptions(*)'&&keys==='batch_id') {
    rows=await sql`select i.token_hash,to_jsonb(s) as subscription from public.newsletter_confirmation_items i left join public.newsletter_subscriptions s on s.id=i.subscription_id where i.batch_id=${filters.batch_id}::uuid`;
  } else if(table==='newsletter_jobs') {
    if(operation==='select'&&columns==='status, last_error'&&keys==='id')rows=await sql`select status,last_error from public.newsletter_jobs where id=${filters.id}::uuid`;
    else if(operation==='update'&&!columns&&keys==='id,lease_id'&&values&&Object.keys(values).every(k=>['status','message','last_error','locked_until','completed_at','provider_id','available_at','provider_synced'].includes(k))) {
      await sql`with input as (select ${sql.json(values)}::jsonb as payload),patch as (select payload,jsonb_populate_record(null::public.newsletter_jobs,payload) as value from input)
       update public.newsletter_jobs j set
        status=case when p.payload?'status' then (p.value).status else j.status end,
        message=case when p.payload?'message' then (p.value).message else j.message end,
        last_error=case when p.payload?'last_error' then (p.value).last_error else j.last_error end,
        locked_until=case when p.payload?'locked_until' then (p.value).locked_until else j.locked_until end,
        completed_at=case when p.payload?'completed_at' then (p.value).completed_at else j.completed_at end,
        provider_id=case when p.payload?'provider_id' then (p.value).provider_id else j.provider_id end,
        available_at=case when p.payload?'available_at' then (p.value).available_at else j.available_at end,
        provider_synced=case when p.payload?'provider_synced' then (p.value).provider_synced else j.provider_synced end
       from patch p where j.id=${filters.id}::uuid and j.lease_id=${filters.lease_id}::uuid`;
      return null;
    }
  }
  if(!rows)throw new Error('Unsupported newsletter query');
  if(singular&&rows.length>1)throw new Error('Ambiguous newsletter result');
  return singular?rows[0]??null:rows;
}
