import test from 'node:test';
import assert from 'node:assert/strict';
import {suiteCalendarEvents} from '../src/utils/suite-events.mjs';
const sources=[{id:'youth-events',label:'Jugendevents'}],event={id:'cup',calendar_group:'youth-events',title:'Indoor Cup',date:'2027-02-20',end_date:'2027-02-21',all_day:true,description:'Zwei Tage',registration_url:'https://example.org/turnier',image_url:'https://example.org/cup.jpg'};
test('Suite multi-day dates map to one event and an exclusive Google end date',()=>{
 const events=suiteCalendarEvents({events:[event]},sources);assert.equal(events.length,1);assert.equal(events[0].start.toISOString(),'2027-02-20T00:00:00.000Z');assert.equal(events[0].end.toISOString(),'2027-02-22T00:00:00.000Z');assert.match(events[0].googleUrl,/20270220%2F20270222/);assert.equal(events[0].registrationUrl,event.registration_url);assert.equal(events[0].imageUrl,event.image_url);
});
test('timed Suite events use Berlin time and discard unsafe public URLs',()=>{
 const [result]=suiteCalendarEvents({events:[{...event,all_day:false,start_time:'18:00',end_time:'20:00',end_date:event.date,registration_url:'javascript:alert(1)',image_url:'data:bad'}]},sources);assert.equal(result.start.toISOString(),'2027-02-20T17:00:00.000Z');assert.equal(result.registrationUrl,'');assert.equal(result.imageUrl,'');
});
test('incomplete or malformed feeds fail explicitly instead of restoring deleted legacy dates',()=>{
 assert.throws(()=>suiteCalendarEvents({},sources));assert.throws(()=>suiteCalendarEvents({events:[{...event,calendar_group:'bad'}]},sources));assert.throws(()=>suiteCalendarEvents({events:[{...event,date:'2027-02-30'}]},sources));assert.deepEqual(suiteCalendarEvents({events:[]},sources),[]);
});
test('event details retain fees and unknown registration, and omit signup links when registration is unnecessary',()=>{
 const [unknown]=suiteCalendarEvents({events:[event]},sources);assert.equal(unknown.registrationRequired,null);assert.equal(unknown.feeText,'');
 const [no]=suiteCalendarEvents({events:[{...event,registration_required:false,fee_text:'8 Euro pro Meter'}]},sources);assert.equal(no.registrationRequired,false);assert.equal(no.feeText,'8 Euro pro Meter');assert.equal(no.registrationUrl,'');
});
