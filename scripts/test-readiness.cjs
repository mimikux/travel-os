const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = process.argv[2] || path.join(__dirname, '../travel-os');
const calendar = {
  id: 'fixture', startDate: '2026-11-19', endDate: '2026-11-29',
  bookings: [{type:'stay',status:'confirmed',title:'Hotel',imported:{startDate:'2026-11-19',endDate:'2026-11-23'}}],
  settings: {readiness:{items:{insurance:{status:'done'},visa:{status:'na'},'custom:future':{title:'Future item',date:'2026-11-28'},'custom:snoozed':{title:'Snoozed',status:'defer',snooze:'2026-11-30'}}}}
};
const c = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(root,'readiness.js'),'utf8'),c);
const rows = (date,trip=calendar)=>c.prepBuild(trip,date);
const find = (date,id)=>rows(date).find(r=>r.id===id);
const due = rs=>rs.filter(r=>r.dueNow);
const before = JSON.stringify(calendar);
assert.equal(c.prepTripPhase(calendar,'2026-11-18'),'upcoming');
assert.equal(c.prepTripPhase(calendar,'2026-11-19'),'ongoing');
assert.equal(c.prepTripPhase(calendar,'2026-11-29'),'ongoing');
assert.equal(c.prepTripPhase(calendar,'2026-11-30'),'ended');
assert.equal(due(rows('2026-10-19')).length,0);
assert.equal(find('2026-10-20','transfer-out').dueNow,true);
assert.equal(find('2026-11-25','transfer-out').dueNow,false);
assert.equal(find('2026-11-25','transfer-in').dueNow,true);
assert.equal(find('2026-11-25','night:2026-11-24').dueNow,false);
assert.equal(find('2026-11-25','night:2026-11-25').dueNow,true);
assert.equal(find('2026-11-25','hotel-confirm').dueNow,false);
assert.equal(find('2026-11-25','custom:future').dueNow,true);
assert.equal(find('2026-11-25','custom:snoozed').dueNow,false);
assert.equal(find('2026-11-29','transfer-in').dueNow,true);
assert.equal(due(rows('2026-12-20')).length,0);
assert.equal(find('2026-12-20','transfer-out').done,false);
assert.equal(find('2026-12-20','night:2026-11-19').done,true);
assert.equal(find('2026-12-20','insurance').done,true);
assert.equal(find('2026-12-20','visa').done,true);
assert.equal(JSON.stringify(calendar),before);
const hotel = c.prepTabProgress(rows('2026-11-18'),'hotels');
assert.equal(hotel.done,4);assert.equal(hotel.total,10);assert.equal(hotel.due,6);assert.equal(hotel.extraDue,1);
const historicalHotel=c.prepTabProgress(rows('2026-12-20'),'hotels');
assert.equal(historicalHotel.done,4);assert.equal(historicalHotel.total,10);assert.equal(historicalHotel.due,0);assert.equal(historicalHotel.extraDue,0);
const postponed={...calendar,startDate:'2027-01-05',endDate:'2027-01-15'};
assert.equal(c.prepTripPhase(postponed,'2026-12-20'),'upcoming');
assert.ok(due(rows('2026-12-20',postponed)).length>0);
assert.equal(c.prepTripPhase({...calendar,endDate:''},'2026-12-20'),'ongoing');
for(const date of ['2026-11-18','2026-11-25','2026-12-20']){
  const rs=rows(date);
  let total=0;
  for(const tab of ['transport','flights','hotels','tickets','documents']){
    const p=c.prepTabProgress(rs,tab);assert.ok(p.due<=p.total-p.done);total+=p.due+p.extraDue;
  }
  assert.equal(total,due(rs).length);
}
// Verify the rendered home card and badge without touching a real trip.
const nodes=Object.fromEntries(['#prepHomeCard','#prepHomeSummary','#prepHomeBadge'].map(k=>[k,{}]));
c.TRIP=calendar;c.cloudLoaded=true;c.demoMode=false;c.qs=k=>nodes[k];c.tripTodayISO=()=> '2026-12-20';
c.prepRenderCard();
assert.equal(nodes['#prepHomeSummary'].textContent,'旅程已結束 · 提醒已停止');
assert.equal(nodes['#prepHomeBadge'].hidden,true);
c.tripTodayISO=()=> '2026-11-18';c.prepRenderCard();
assert.equal(nodes['#prepHomeBadge'].hidden,false);
assert.equal(Number(nodes['#prepHomeBadge'].textContent),due(rows('2026-11-18')).length);
console.log('Readiness lifecycle, date boundaries, preserved records, hotel counts and home badge passed');

