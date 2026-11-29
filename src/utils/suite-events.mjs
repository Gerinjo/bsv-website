export const SUITE_EVENTS_URL='https://maejihwjzxkmthjavgnx.supabase.co/functions/v1/website-events-feed';
// Calendar dates are inclusive in the Suite. Google calendar links require an exclusive end.
export function suiteEventInstant(date,time='00:00'){
 const target=`${date}T${time}:00`,format=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}),wall=Date.parse(target+'Z');let instant=wall;
 for(let i=0;i<3;i++)instant+=wall-Date.parse(format.format(new Date(instant)).replace(' ','T')+'Z');
 if(format.format(new Date(instant)).replace(' ','T')!==target)throw new Error('Ungültige Terminzeit.');return new Date(instant);
}
const dateValid=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const safeUrl=value=>{try{const url=new URL(value);return ['https:','http:'].includes(url.protocol)&&!url.username&&!url.password?url.href:'';}catch{return '';}};
export function suiteCalendarEvents(payload,sources){
 if(!payload||!Array.isArray(payload.events))throw new Error('Termine konnten nicht geladen werden.');
 return payload.events.map(event=>{
  const source=sources.find(source=>source.id===event.calendar_group);
  if(!source||!event.id||typeof event.title!=='string'||!event.title.trim()||!dateValid(event.date)||!dateValid(event.end_date)||event.end_date<event.date||typeof event.all_day!=='boolean')throw new Error('Ungültiger Vereinstermin.');
  let start,end;
  if(event.all_day){start=new Date(event.date+'T00:00:00Z');end=new Date(Date.parse(event.end_date+'T00:00:00Z')+86400000);}
  else{if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(event.start_time)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(event.end_time))throw new Error('Ungültige Terminzeit.');start=suiteEventInstant(event.date,event.start_time);end=suiteEventInstant(event.end_date,event.end_time);if(end<=start)throw new Error('Ungültige Terminzeit.');}
  const googleDate=date=>event.all_day?date.toISOString().slice(0,10).replaceAll('-',''):date.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
  const params=new URLSearchParams({action:'TEMPLATE',text:event.title,dates:`${googleDate(start)}/${googleDate(end)}`});if(event.description)params.set('details',String(event.description));if(event.location)params.set('location',String(event.location));
  return {id:event.id,eventType:String(event.event_type||''),title:event.title,description:String(event.description||''),location:String(event.location||''),start,end,allDay:event.all_day,source,googleUrl:'https://calendar.google.com/calendar/render?'+params,date:event.date,endDate:event.end_date,registrationRequired:typeof event.registration_required==='boolean'?event.registration_required:null,feeText:String(event.fee_text||''),registrationUrl:event.registration_required===false?'':safeUrl(event.registration_url),imageUrl:safeUrl(event.image_url),imageAlt:String(event.image_alt||event.title)};
 }).sort((a,b)=>a.start-b.start);
}
