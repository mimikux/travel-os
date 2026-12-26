const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=process.argv[2]||path.join(__dirname,'../travel-os');
const c=vm.createContext({URL,console});
vm.runInContext(fs.readFileSync(path.join(root,'readiness.js'),'utf8'),c);
const item=(title,date,due,status='auto')=>({title,date,due,status});
const entry='custom:ticket:entry:a',rail='custom:ticket:rail:b',flight='custom:ticket:flight:c',other='custom:ticket:other:d',manual='custom:ticket:entry:e',deleted='custom:ticket:rail:f';
const trip={id:'test',startDate:'2027-06-01',endDate:'2027-06-15',
 days:[{date:'2027-06-03',events:[{id:'activity',type:'tour',title:'Museum Pass'},{id:'flight1',type:'flight',title:'MS 123'}]},{date:'2027-06-05',events:[{id:'activity2',type:'tour',title:'Boat Trip'}]}],
 bookings:[{title:'Museum Pass',type:'tour',status:'confirmed',_raw:{starts_at:'2027-06-03'}},{title:'Express Train',type:'other',status:'planned',_raw:{starts_at:'2027-06-04'}},{title:'MS1230',type:'flight',status:'confirmed',_raw:{starts_at:'2027-06-03'}},{title:'Wrong Day',type:'other',status:'confirmed',_raw:{starts_at:'2027-06-05'}},{title:'Undated ticket',type:'other',status:'confirmed',_raw:{starts_at:'2027-06-01'}}],
 settings:{readiness:{remindDays:30,items:{[entry]:item('Museum Pass','2027-06-03','2027-05-15'),[rail]:item('Express Train','2027-06-04','2027-05-20'),[flight]:item('MS 123','2027-06-03','2027-05-25'),[other]:item('Wrong Day','2027-06-04','2027-05-26'),[manual]:item('Undated ticket','','2027-05-28'),[deleted]:{...item('Deleted item','2027-06-04','2027-05-20'),deleted:true},'custom:legacy':{title:'Legacy'}}}}};
const rows=(d,t=trip)=>c.prepBuild(t,d);
const get=(d,id,t=trip)=>rows(d,t).find(x=>x.id===id);
assert.equal(c.prepTabFor(entry),'tickets');
assert.equal(c.prepTabFor('tour:activity2'),'tickets');
assert.equal(c.prepTabFor('custom:legacy'),'documents');
assert.equal(c.prepGroupFor(rail),'車票／接駁');
assert.equal(c.prepGroupFor(flight),'國內線機票');
assert.equal(get('2027-05-01',entry).done,true);
assert.equal(get('2027-05-19',rail).dueNow,false);
assert.equal(get('2027-05-19',rail).waiting,true);
assert.equal(get('2027-05-20',rail).dueNow,true);
assert.equal(get('2027-05-20',rail).waiting,false);
assert.equal(get('2027-05-25',flight).done,false); // MS1230 is not MS123
assert.equal(get('2027-05-26',other).done,false);
assert.equal(get('2027-05-28',manual).done,false);
assert.equal(get('2027-05-20',deleted),undefined);
assert.equal(get('2027-05-20','tour:activity'),undefined);
assert.equal(get('2027-05-20','flight:flight1'),undefined);
assert.ok(get('2027-05-20','tour:activity2'));
assert.equal(get('2027-06-06',rail).dueNow,false);
assert.equal(rows('2027-06-16').filter(x=>x.dueNow).length,0);
const withBookings={...trip,bookings:[...trip.bookings,{title:'Express Train',type:'other',status:'confirmed',_raw:{starts_at:'2027-06-04'}},{title:'Domestic flight',type:'flight',status:'confirmed',imported:{segments:[{date:'2027-06-03',flightNo:'MS123'}]}}]};
assert.equal(get('2027-05-20',rail,withBookings).done,true);
assert.equal(get('2027-05-25',flight,withBookings).done,true);
assert.equal(get('2027-05-25',rail,{...trip,bookings:[{title:'Express Train',type:'other',status:'cancelled',_raw:{starts_at:'2027-06-04'}},{title:'Express Train',type:'other',status:'confirmed',_raw:{starts_at:'2027-06-04',deleted_at:'2027-05-22'}}]}).done,false);
const d='2027-05-26',rs=rows(d);
const tabs=['transport','flights','hotels','tickets','documents'];
assert.equal(tabs.reduce((n,key)=>{const p=c.prepTabProgress(rs,key);return n+p.due+p.extraDue},0),rs.filter(x=>x.dueNow).length);
assert.equal(c.prepTabProgress(rs,'tickets').total,6);
assert.equal(c.prepTabProgress(rs,'tickets').done,1);
assert.equal(c.prepTabProgress(rs,'tickets').due,4);
const noOverride={...trip,settings:{readiness:{items:{...trip.settings.readiness.items,[entry]:{...trip.settings.readiness.items[entry],deleted:true}}}}};
assert.ok(get(d,'tour:activity',noOverride));
const override={...trip,settings:{readiness:{items:{...trip.settings.readiness.items,'flight:flight1':{status:'done'}}}}};
assert.equal(get(d,'flight:flight1',override).done,true);
console.log('Ticket readiness: five tabs, date-specific reminders, strict confirmed match, deduplication, preserved overrides, ended trip and counts passed');
// Exercise the actual form handler against a mock editor; never write to a real trip.
(async()=>{
 const nodes={};c.qs=k=>nodes[k]??(nodes[k]={value:'',hidden:false,reset(){},focus(){},scrollIntoView(){}});
 c.TRIP={...trip,settings:{readiness:{items:{}}}};c.canEditTrip=()=>true;
 c.crypto={randomUUID:()=>'fixture-new'};let patches=[];
 c.prepSave=async patch=>{patches.push(patch);c.TRIP.settings.readiness.items[patch.id]={...c.TRIP.settings.readiness.items[patch.id],...patch.item};return true};
 const ev={preventDefault(){}};
 c.prepTicketOpen();c.qs('#prepTicketType').value='rail';c.qs('#prepTicketTitle').value='Express Train';
 c.qs('#prepTicketDate').value='2027-06-04';c.qs('#prepTicketDue').value='2027-06-05';
 await c.prepTicketSubmit(ev);assert.equal(patches.length,0);assert.match(c.qs('#prepTicketError').textContent,/不可晚於/);
 c.qs('#prepTicketDue').value='2027-05-25';await c.prepTicketSubmit(ev);assert.equal(patches.length,1);
 const id=patches[0].id;assert.equal(id,'custom:ticket:rail:fixture-new');assert.equal(patches[0].item.due,'2027-05-25');assert.equal(patches[0].item.status,'auto');assert.equal(c.qs('#prepTicketForm').hidden,true);
 c.prepTicketOpen(id);assert.equal(c.qs('#prepTicketType').disabled,true);assert.equal(c.qs('#prepTicketDue').value,'2027-05-25');c.qs('#prepTicketDue').value='2027-05-20';await c.prepTicketSubmit(ev);assert.equal(patches.length,2);assert.equal(patches[1].item.due,'2027-05-20');assert.ok(!('status' in patches[1].item));assert.equal(patches[1].id,id);
 c.prepTicketOpen();c.qs('#prepTicketType').value='rail';c.qs('#prepTicketTitle').value='Express Train';c.qs('#prepTicketDate').value='2027-06-04';c.qs('#prepTicketDue').value='2027-05-20';await c.prepTicketSubmit(ev);assert.equal(patches.length,2);assert.match(c.qs('#prepTicketError').textContent,/已有相同/);
 console.log('Ticket form: date validation, add, edit preserving status and duplicate prevention passed with mock backend');
})().catch(e=>{console.error(e);process.exitCode=1});
