/* Travel OS 1.6.28 — trip readiness, ticket booking reminders and private booking import. */
function prepDate(v){return String(v||'').match(/^\d{4}-\d{2}-\d{2}/)?.[0]||''}
function prepAdd(d,n){if(!prepDate(d))return '';let x=new Date(d+'T12:00:00Z');if(!Number.isFinite(x.getTime()))return '';x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)}
// Dates are inclusive in the trip's existing local timezone; the final day is still active.
function prepTripPhase(trip,today){
  const start=prepDate(trip?.startDate),end=prepDate(trip?.endDate);
  if(end&&(!start||end>=start)&&today>end)return 'ended';
  if(start&&today>=start)return 'ongoing';
  return 'upcoming';
}
function prepBookings(trip){return (trip.bookings||[]).filter(b=>!b._raw?.deleted_at&&['confirmed','paid','booked','completed'].includes(String(b.status||'').toLowerCase()))}
const PREP_TICKET_TYPES=[['entry','門票'],['rail','車票／接駁'],['flight','國內線機票'],['other','其他票券']];
function prepTicketKind(id){return String(id||'').match(/^custom:ticket:(entry|rail|flight|other):[^:]+$/)?.[1]||''}
function prepTicketName(value){return String(value||'').normalize('NFKC').toLowerCase().replace(/[\s·・．。、，,：:／/（）()－–—-]+/g,'')}
function prepTicketFlightNos(value){return [...String(value||'').toUpperCase().matchAll(/\b([A-Z][A-Z0-9]|[0-9][A-Z])\s*\d{2,4}\b/g)].map(m=>m[0].replace(/\s/g,''))}
function prepTicketFlightNo(value){return prepTicketFlightNos(value)[0]||''}
function prepTicketMatch(id,item,bs,bstart,flightMatches){
  const kind=prepTicketKind(id),date=prepDate(item.date),name=prepTicketName(item.title);
  if(!kind||!date||!name)return [];
  if(kind==='flight'){
    const no=prepTicketFlightNo(item.title);
    if(no)return flightMatches(date,no).filter(b=>b.imported?.segments?.length||prepTicketFlightNos([b.title,b.meta,b.notice].filter(Boolean).join(' ')).includes(no));
    return bs.filter(b=>b.type==='flight'&&bstart(b)===date&&name===prepTicketName(b.title));
  }
  return bs.filter(b=>['tour','other'].includes(b.type)&&bstart(b)===date&&name===prepTicketName(b.title));
}
function prepTicketEventSame(id,item,event){
  const kind=prepTicketKind(id),date=prepDate(item.date),title=prepTicketName(item.title);
  if(!date||date!==event.day||!title)return false;
  if(kind==='flight'&&event.type==='flight'){
    const a=prepTicketFlightNo(item.title),b=prepTicketFlightNo(event.title);
    return !!a&&a===b;
  }
  return kind!=='flight'&&event.type==='tour'&&title===prepTicketName(event.title);
}
function prepBuild(trip,today){
  if(!trip?.id)return [];
  const settings=trip.settings?.readiness||{}, overrides=settings.items||{}, rows=[], bs=prepBookings(trip), start=prepDate(trip.startDate), end=prepDate(trip.endDate);
  const phase=prepTripPhase(trip,today);
  const ticketItems=Object.entries(overrides).filter(([id,o])=>prepTicketKind(id)&&o?.title&&!o.deleted);
  const dayEvents=(trip.days||[]).flatMap(d=>(d.events||[]).map(e=>({...e,day:prepDate(d.date)})));
  const bstart=b=>prepDate(b._raw?.starts_at||b.imported?.startDate||b.imported?.date);
  const bend=b=>prepDate(b._raw?.ends_at||b.imported?.endDate);
  const words=b=>[b.title,b.provider,b.meta,b.notice,b.imported?.kind].filter(Boolean).join(' ');
  const add=(id,title,date,matches=[],hint='')=>{
    const o=overrides[id]||{}, status=o.status||'auto', due=prepDate(o.due)||(prepTicketKind(id)?'':prepAdd(start,-(id==='hotel-confirm'?7:Number(settings.remindDays??30))));
    const auto=matches.length>0, done=status==='done'||status==='na'||(status==='auto'&&auto), snoozed=status==='defer'&&prepDate(o.snooze)>today;
    const past=phase==='ended'||(phase==='ongoing'&&!!prepDate(date)&&prepDate(date)<today);
    rows.push({id,title,date,due,status,done,auto,snoozed,past,waiting:!!prepTicketKind(id)&&!past&&!done&&!snoozed&&!!due&&today<due,snooze:o.snooze||'',dueNow:!past&&!done&&!snoozed&&!!due&&due<=today,matches:[...new Set(matches.map(b=>b.title))],hint});
  };
  const flightBs=bs.filter(b=>b.type==='flight');
  const segmentRows=flightBs.flatMap(b=>(b.imported?.segments||[]).map(s=>({b,date:prepDate(s.date),flightNo:String(s.flightNo||'').replace(/\s/g,'').toUpperCase(),arr:prepDate(s.arrivalDate)})));
  const flightEvents=dayEvents.filter(e=>e.type==='flight'&&!e.uncertain);
  const flightMatches=(date,no)=>flightBs.filter(b=>{
    const segs=segmentRows.filter(s=>s.b===b);
    if(no)return segs.some(s=>s.date===date&&s.flightNo===no)||((!segs.length&&bstart(b)===date)&&words(b).replace(/\s/g,'').toUpperCase().includes(no));
    return segs.some(s=>s.date===date)||(!segs.length&&bstart(b)===date);
  });
  if(start)add('flight-out','去程機票',start,flightMatches(start));
  if(end&&end!==start)add('flight-in','回程機票',end,flightBs.filter(b=>segmentRows.some(s=>s.b===b&&s.arr===end)||flightMatches(end).includes(b)));
  for(const e of flightEvents){
    const generatedId='flight:'+String(e.id||e.day+':'+e.title);
    if(!Object.keys(overrides[generatedId]||{}).length&&ticketItems.some(([id,o])=>prepTicketEventSame(id,o,e)))continue;
    const no=String(e.title||'').match(/\b[A-Z0-9]{2}\s*\d{2,4}\b/i)?.[0]?.replace(/\s/g,'').toUpperCase()||'';
    add('flight:'+String(e.id||e.day+':'+e.title),'航段 · '+(e.title||'航班'),e.day,flightMatches(e.day,no),no?'':'請確認航段是否與預訂一致');
  }
  const transfers=bs.filter(b=>/機場接送|接機|送機|airport\s*(?:transfer|pickup|shuttle)|canlead|肯驛/i.test(words(b)));
  if(start)add('transfer-out','出國送機',start,transfers.filter(b=>bstart(b)===start&&/送機|出國|departure|drop.?off/i.test(words(b))));
  if(end)add('transfer-in','回國接機',end,transfers.filter(b=>bstart(b)===end&&/接機|回國|arrival|pick.?up/i.test(words(b))));
  const cars=bs.filter(b=>b.type==='car');
  const carEvents=dayEvents.filter(e=>e.type==='car'&&!e.uncertain);
  if(carEvents.length)for(const e of carEvents)add('car:'+String(e.id||e.day+':'+e.title),'租車 · '+(e.title||'租車'),e.day,cars.filter(b=>bstart(b)&&bend(b)&&bstart(b)<=e.day&&bend(b)>=e.day));
  else add('car','租車安排','',cars.filter(b=>bstart(b)&&bend(b)&&bstart(b)<=end&&bend(b)>=start),cars.length?'請確認取還車日期及行程':'若不自駕，可設為不適用');
  const stays=bs.filter(b=>b.type==='stay');
  for(let d=start,i=0;d&&end&&d<end&&i<370;d=prepAdd(d,1),i++){
    const covered=stays.filter(b=>bstart(b)&&bend(b)&&bstart(b)<=d&&d<bend(b));
    add('night:'+d,'住宿 · '+d,d,covered,segmentRows.some(s=>s.date===d&&s.arr>d)?'可能夜宿飛機，可設為不適用':'');
  }
  if(!start||!end)add('stay','住宿安排','',[],'先設定旅程起訖日期，才能逐晚核對');
  for(const e of dayEvents.filter(e=>e.type==='tour'&&!e.uncertain&&(Object.keys(overrides['tour:'+String(e.id||e.day+':'+e.title)]||{}).length||!ticketItems.some(([id,o])=>prepTicketEventSame(id,o,e)))))add('tour:'+String(e.id||e.day+':'+e.title),'活動 · '+(e.title||'活動'),e.day,bs.filter(b=>b.type==='tour'&&bstart(b)===e.day&&String(b.title).includes(e.title||'\u0000')));
  add('visa','護照／簽證確認',start);add('insurance','旅遊保險',start);add('international-driver-license','國際駕照／日文譯本',start,[],'依目的地及租車需求準備；不自駕可設不適用');add('hotel-confirm','住宿出發前再確認',start,[], '獨立於住宿已訂晚數，建議出發前一週向飯店確認');
  for(const [id,o] of Object.entries(overrides))if(id.startsWith('custom:')&&o.title&&!o.deleted){
    const kind=prepTicketKind(id);
    add(id,o.title,o.date||'',kind?prepTicketMatch(id,o,bs,bstart,flightMatches):[],kind?'尚未預訂，可於確認後手動完成':'');
  }
  return rows;
}
function prepRows(){return typeof TRIP!=='undefined'?prepBuild(TRIP,tripTodayISO()):[]}
function prepRenderCard(){const card=qs('#prepHomeCard');if(!card)return;card.hidden=!cloudLoaded||!TRIP?.id||demoMode;if(card.hidden)return;const rs=prepRows(),n=rs.filter(r=>!r.done).length,due=rs.filter(r=>r.dueNow).length;qs('#prepHomeSummary').textContent=prepTripPhase(TRIP,tripTodayISO())==='ended'?'旅程已結束 · 提醒已停止':(rs.length-n)+'/'+rs.length+' 已完成'+(due?' · '+due+' 項到期':'');qs('#prepHomeBadge').hidden=!due;qs('#prepHomeBadge').textContent=String(due)}
const PREP_TABS=[['transport','接送／租車'],['flights','機票'],['hotels','飯店'],['tickets','票券預訂'],['documents','保險／證件']];
let prepTab='transport',prepTabTrip='';
function prepTabFor(id){
  if(id.startsWith('transfer-')||id==='car'||id.startsWith('car:'))return 'transport';
  if(id.startsWith('flight-')||id.startsWith('flight:'))return 'flights';
  if(id==='stay'||id==='hotel-confirm'||id.startsWith('night:'))return 'hotels';
  if(prepTicketKind(id)||id.startsWith('tour:'))return 'tickets';
  return 'documents';
}
function prepGroupFor(id){
  if(id.startsWith('transfer-'))return '機場接送';
  if(id==='car'||id.startsWith('car:'))return '租車';
  if(id==='insurance')return '旅遊保險';
  if(id==='visa'||id==='international-driver-license')return '護照／簽證';
  if(id==='stay'||id.startsWith('night:'))return '住宿預訂';
  if(id==='hotel-confirm')return '出發前再確認';
  const kind=prepTicketKind(id);if(kind)return PREP_TICKET_TYPES.find(x=>x[0]===kind)[1];
  if(id.startsWith('tour:'))return '行程活動';
  if(id.startsWith('custom:'))return '其他準備';
  return '';
}
function prepTabRows(rows,tab){
  const groupOrder=['機場接送','租車','旅遊保險','護照／簽證','其他準備','住宿預訂','出發前再確認',...PREP_TICKET_TYPES.map(x=>x[1]),'行程活動',''];
  return rows.filter(r=>prepTabFor(r.id)===tab).sort((a,b)=>groupOrder.indexOf(prepGroupFor(a.id))-groupOrder.indexOf(prepGroupFor(b.id))||(tab==='tickets'?(a.due||'9999').localeCompare(b.due||'9999'):0));
}
function prepTabProgress(rows,key){
  const list=prepTabRows(rows,key),counted=key==='hotels'?list.filter(r=>r.id!=='hotel-confirm'):list;
  return {done:counted.filter(r=>r.done).length,total:counted.length,due:counted.filter(r=>r.dueNow).length,extraDue:list.filter(r=>r.id==='hotel-confirm'&&r.dueNow).length};
}
function prepRenderTabs(rows){
  const root=qs('#prepTabs');root.replaceChildren();
  for(const [key,label] of PREP_TABS){
    const {done,total,due,extraDue}=prepTabProgress(rows,key);
    const btn=document.createElement('button');btn.type='button';btn.id='prepTab-'+key;btn.setAttribute('role','tab');btn.setAttribute('aria-selected',String(key===prepTab));btn.setAttribute('aria-controls','prepItems');btn.classList.toggle('active',key===prepTab);
    btn.style.cssText='min-width:0;padding:9px 2px;line-height:1.25;font-size:clamp(12px,3.5vw,14px);';
    const title=document.createElement('span');title.textContent=label;title.style.display='block';btn.append(title);
    const count=document.createElement('small');count.textContent=done+'/'+total;count.style.cssText='display:block;font-size:13px;margin-top:4px;font-weight:600;white-space:normal;font-variant-numeric:tabular-nums;';btn.append(count);
    if(due){const reminder=document.createElement('small');reminder.textContent=due+' 到期';reminder.style.cssText='display:block;font-size:10px;margin-top:2px;font-weight:500;';if(key!==prepTab)reminder.style.color='#a33';btn.append(reminder)}
    if(extraDue){const reminder=document.createElement('small');reminder.textContent='另有住宿確認提醒';reminder.style.cssText='display:block;font-size:10px;margin-top:2px;font-weight:500;';if(key!==prepTab)reminder.style.color='#a33';btn.append(reminder)}
    btn.onclick=()=>{if(prepTab!==key)prepTicketClose();prepTab=key;prepRenderSheet();qs('#prepTab-'+key)?.focus({preventScroll:true})};root.append(btn);
  }
}
let prepSaving=false;
async function prepSave(patch){
  if(prepSaving||!canEditTrip())return;prepSaving=true;
  const status=qs('#prepStatus');if(status)status.textContent='儲存中…';
  try{const v=await travelEditor('set_trip_readiness',patch);TRIP.settings={...TRIP.settings,readiness:v.readiness};TRIP.version=v.tripVersion;prepRenderCard();prepRenderSheet();updateMailBadges();return true}
  catch(e){if(status)status.textContent='儲存失敗：'+(e.code||e.message)+'；請重新整理再試。';return false}
  finally{prepSaving=false}
}
let prepTicketEditing='',prepTicketTrip='';
function prepTicketClose(){
  const form=qs('#prepTicketForm');
  if(form){form.hidden=true;form.reset();qs('#prepTicketError').textContent=''}
  prepTicketEditing='';prepTicketTrip='';
}
function prepTicketOpen(id=''){
  if(!canEditTrip()||prepSaving)return;
  const form=qs('#prepTicketForm'),o=TRIP.settings?.readiness?.items?.[id]||{};
  prepTicketEditing=id;prepTicketTrip=TRIP.id;form.hidden=false;
  qs('#prepTicketType').value=prepTicketKind(id)||'entry';qs('#prepTicketType').disabled=!!id;
  qs('#prepTicketTitle').value=o.title||'';qs('#prepTicketDate').value=o.date||'';
  qs('#prepTicketDue').value=o.due||'';qs('#prepTicketError').textContent='';
  qs('#prepTicketTitle').focus({preventScroll:true});form.scrollIntoView({block:'nearest'});
}
async function prepTicketSubmit(event){
  event.preventDefault();
  if(!canEditTrip()||prepSaving||prepTicketTrip!==TRIP?.id)return;
  const name=qs('#prepTicketTitle').value.trim(),kind=qs('#prepTicketType').value,date=qs('#prepTicketDate').value,due=qs('#prepTicketDue').value;
  const error=qs('#prepTicketError');
  if(!name||name.length>160||!PREP_TICKET_TYPES.some(x=>x[0]===kind)||!prepDate(due)){error.textContent='請填寫票券名稱及提醒日期。';return}
  if(date&&due>date){error.textContent='提醒日期不可晚於使用日期。';return}
  const editing=prepTicketEditing;
  if(Object.entries(TRIP.settings?.readiness?.items||{}).some(([id,o])=>id!==editing&&prepTicketKind(id)===kind&&o?.title&&!o.deleted&&prepTicketName(o.title)===prepTicketName(name)&&(o.date||'')===date)){error.textContent='已有相同名稱及使用日期的票券，請直接編輯原項目。';return}
  const id=editing||('custom:ticket:'+kind+':'+crypto.randomUUID());
  const item={title:name,date,due,...(!editing?{status:'auto'}:{})};
  const btn=qs('#prepTicketSubmit');btn.disabled=true;
  try{if(await prepSave({id,item}))prepTicketClose();else error.textContent='儲存失敗，請重新整理再試。'}
  finally{btn.disabled=false}
}
function prepOpen(){
  if(!TRIP?.id)return;
  if(prepTabTrip!==TRIP.id){prepTicketClose();prepTabTrip=TRIP.id;prepTab='transport'}
  let sheet=qs('#prepSheet');if(!sheet){
    const back=document.createElement('div');back.id='prepBackdrop';back.className='modal-backdrop';
    sheet=document.createElement('aside');sheet.id='prepSheet';sheet.className='edit-sheet';
    sheet.innerHTML='<div class="sheet-handle"></div><div class="sheet-title"><div><span class="section-kicker">TRIP READINESS</span><h2>旅程準備提醒</h2></div><button type="button" class="round-btn" id="prepClose">×</button></div><div class="edit-form"><p id="prepProgress"></p><div class="checklist-tab-row" id="prepTabs" role="tablist" aria-label="旅程準備分類" ></div><label><span>預設提前提醒天數（出發前）</span><input type="number" min="0" max="365" id="prepDays"></label><button type="button" class="mini-btn" id="prepAdd">＋ 自訂項目</button><form id="prepTicketForm" class="prep-ticket-form" hidden><label><span>票券種類</span><select id="prepTicketType"><option value="entry">門票</option><option value="rail">車票／接駁</option><option value="flight">國內線機票</option><option value="other">其他票券</option></select></label><label><span>票券名稱</span><input id="prepTicketTitle" required maxlength="160" placeholder="景點／列車名稱或航班編號"></label><div class="edit-form-grid"><label><span>使用日期（選填）</span><input id="prepTicketDate" type="date"></label><label><span>開賣／提醒日期</span><input id="prepTicketDue" type="date" required></label></div><p class="prep-ticket-help">填寫與預訂相同的名稱、航班編號及使用日期，確認預訂後可自動比對。提醒日由你設定，不會自動查詢開賣資訊。</p><div class="edit-form-actions"><button type="button" id="prepTicketCancel" class="mini-btn">取消</button><button type="submit" id="prepTicketSubmit" class="edit-save">儲存票券提醒</button></div><p id="prepTicketError" class="edit-status" role="status"></p></form><p class="edit-status" id="prepStatus" aria-live="polite"></p><div id="prepItems" role="tabpanel"></div></div>';
    document.body.append(back,sheet);const close=()=>{prepTicketClose();back.classList.remove('show');sheet.classList.remove('show')};back.onclick=close;qs('#prepClose').onclick=close;
    qs('#prepDays').onchange=e=>prepSave({remindDays:Number(e.target.value)});
    qs('#prepTicketForm').onsubmit=prepTicketSubmit;qs('#prepTicketCancel').onclick=prepTicketClose;
    qs('#prepAdd').onclick=()=>{if(prepTab==='tickets'){prepTicketOpen();return}const title=prompt('準備項目名稱');if(title?.trim()){prepTab='documents';prepRenderSheet();prepSave({id:'custom:'+crypto.randomUUID(),item:{title:title.trim(),status:'auto'}})}};
  }
  prepRenderSheet();qs('#prepBackdrop').classList.add('show');sheet.classList.add('show');
}
function prepRenderSheet(){
  if(!qs('#prepSheet'))return;const rs=prepRows(),editable=canEditTrip();const phase=prepTripPhase(TRIP,tripTodayISO());qs('#prepProgress').textContent=(phase==='ended'?'旅程已結束 · 提醒已停止 · ':phase==='ongoing'?'旅程進行中 · 僅提醒尚未發生的準備事項 · ':'')+rs.filter(r=>r.done).length+'/'+rs.length+' 已完成'+(phase==='ended'?'（歷史紀錄）':' · 自動比對已確認預訂，未確認不會自動打勾。');
  qs('#prepDays').value=TRIP.settings?.readiness?.remindDays??30;qs('#prepDays').disabled=!editable;qs('#prepAdd').hidden=!editable;qs('#prepAdd').textContent=prepTab==='tickets'?'＋ 新增票券預訂':'＋ 自訂項目';if(!editable)prepTicketClose();qs('#prepStatus').textContent='';
  prepRenderTabs(rs);
  const root=qs('#prepItems');root.replaceChildren();root.setAttribute('aria-labelledby','prepTab-'+prepTab);
  const visible=prepTabRows(rs,prepTab);
  if(!visible.length){const empty=document.createElement('p');empty.textContent=prepTab==='tickets'?'目前沒有票券預訂提醒。可新增門票、車票或國內線機票，設定各自開賣／提醒日期。':'目前沒有此類提醒。設定旅程日期後會自動比對。';root.append(empty)}
  let lastGroup='';
  for(const r of visible){
    const group=prepGroupFor(r.id);if(group&&group!==lastGroup){const heading=document.createElement('h3');heading.textContent=group;heading.style.cssText='font-size:.93em;margin:14px 0 3px;color:var(--muted)';root.append(heading);lastGroup=group}
    const section=document.createElement('section');section.style.cssText='border:1px solid var(--line,#ccd5d5);border-radius:16px;padding:12px;margin:8px 0;';
    const h=document.createElement('strong');h.textContent=(r.done?'✓ ':r.dueNow?'● ':'○ ')+r.title;section.append(h);
    const detail=document.createElement('p');detail.style.cssText='font-size:.86em;overflow-wrap:anywhere;margin:6px 0';detail.textContent=[r.status==='na'?'不適用':r.status==='done'?'手動完成':r.auto?'已匹配：'+r.matches.join('、'):r.past?'尚未確認（已過行程，不再提醒）':r.snoozed?'延後至 '+r.snooze:r.waiting?'等待提醒日':r.hint||'尚未確認',r.date&&!r.title.includes(r.date)?'日期 '+r.date:'',r.due?(r.past?'原提醒 ':'提醒 ')+r.due:''].filter(Boolean).join(' · ');section.append(detail);
    if(editable){
      const select=document.createElement('select');select.setAttribute('aria-label',r.title+' 狀態');for(const [v,n] of [['auto','自動比對'],['pending','待處理'],['review','待確認'],['done','手動完成'],['defer','延後提醒'],['na','不適用']])select.add(new Option(n,v));select.value=r.status;
      select.onchange=()=>{let item={status:select.value};if(select.value==='defer'){const date=prompt('延後到哪一天？YYYY-MM-DD',prepAdd(tripTodayISO(),7));if(!prepDate(date)||date<=tripTodayISO()){select.value=r.status;return}item.snooze=date}prepSave({id:r.id,item})};
      const date=document.createElement('input');date.type='date';date.value=r.due;date.setAttribute('aria-label',r.title+' 提醒日期');date.onchange=()=>{if(prepTicketKind(r.id)&&(!date.value||(r.date&&date.value>r.date))){date.value=r.due;qs('#prepStatus').textContent='請設定有效提醒日期，且不可晚於使用日期。';return}prepSave({id:r.id,item:{due:date.value}})};
      if(prepTicketKind(r.id)){date.required=true;if(r.date)date.max=r.date;}
      const controls=document.createElement('div');controls.className='edit-form-grid';controls.append(select,date);section.append(controls);
      if(prepTicketKind(r.id)){const edit=document.createElement('button');edit.type='button';edit.className='mini-btn';edit.textContent='編輯票券';edit.onclick=()=>prepTicketOpen(r.id);section.append(edit)}
      if(r.id.startsWith('custom:')){const del=document.createElement('button');del.type='button';del.className='mini-btn';del.textContent='移除';del.onclick=()=>{if(confirm('移除此自訂項目？'))prepSave({id:r.id,item:{deleted:true}})};section.append(del)}
    }root.append(section);
  }
}
function prepParseTicket(text,url='',ticketStatus=''){
  const s=String(text||'').replace(/\r/g,'').replace(/[：]/g,':');
  const grab=re=>s.match(re)?.[1]?.trim()||'';
  const field=label=>{
    const pattern=label.replace(/[.*+?^$${}()|[\]\\]/g,'\\$&');
    return grab(new RegExp('(?:^|\\n)\\s*'+pattern+'[ \\t]*:?[ \\t]*(?:\\n[ \\t]*)?([^\\n]+)','i'));
  };
  const direction=grab(/(?:機場接送[－—–-]?\s*)?(回國接機|出國送機|接機|送機)/);
  const code=grab(/(?:訂單編號|預約編號|預約)\s*:?\s*([A-Z]\d{5,15})\b/i);
  const pin=grab(/(?:票券驗證碼|驗證碼)\s*:?\s*(\d{4,8})\b/);
  const dateTime=grab(/(?:航班時間|航班起飛\/抵達時間|接送時間)\s*:?\s*(\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2})/);
  const date=dateTime.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/)?.slice(1).map((x,i)=>i?x.padStart(2,'0'):x).join('-')||'';
  const flight=grab(/(?:航班編號(?:\/航廈)?)\s*:?\s*([A-Z0-9]{2}\s*\d{2,4})/i);
  const people=grab(/服務人數\s*:?\s*(\d+)/);
  const pickup=field('上車地點'),dropoff=field('下車地點'),airport=field('航廈資訊'),vehicle=field('接送車輛');
  const customer=field('客戶姓名'),contact=grab(/客戶聯絡電話\s*:?\s*([^\n]+(?:\n\s*[\d*\-+() ]+)?)/).replace(/\s+/g,' ');
  const driver=field('司機姓名'),driverPhone=field('司機電話'),plate=field('司機車牌號碼');
  const luggage=[...s.matchAll(/^\s*((?:\d{1,2}(?:\s*[~～－-]\s*\d{1,2})?吋(?:以下|以上)?))\s*:\s*(\d+)件/gm)].map(m=>m[1]+'：'+m[2]+'件').join('、');
  const seats=[...s.matchAll(/^\s*((?:後向式|前向式|增高墊)[^:\n]*)\s*:\s*(\d+)張/gm)].map(m=>m[1]+'：'+m[2]+'張').join('、');
  const fare=field('車趟金額'),total=field('費用總計');
  const pickupTime=grab(/(?:預約接送時間|預約時間|接送時間|上車時間)\s*:?\s*(\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2})/);
  const terms=grab(/(?:^|\n)\s*注意事項\s*:?\s*([\s\S]*?)(?=\n\s*(?:FAQ|活動通知|舉牌說明|Copyright)\b|$)/i).slice(0,6000);
  const advisories=s.split('\n').map(x=>x.trim()).filter(x=>/^(?:\*\s*將於航班|如遇航班提前|依高雄小港機場航警局公告|\*\s*配合桃園機場)/.test(x)).join('\n');
  // Text-only exports may contain every inactive workflow step. Do not infer a confirmation from them.
  const confirmed=/^(?:預約已完成|司機已安排|司機已出發|司機已抵達|服務已完成)$/.test(ticketStatus);
  return {direction,code,pin,date,dateTime,flight,people,pickup,dropoff,airport,vehicle,customer,contact,driver,driverPhone,plate,luggage,seats,fare,total,pickupTime,terms,advisories,ticketStatus,provider:/星展/.test(s)?'星展銀行／肯驛':'肯驛',confirmed,url:url||s.match(/https:\/\/68666\.tw\/[\w-]+/i)?.[0]||''};
}
function prepTicketNotes(p){
  const lines=[['票券狀態',p.ticketStatus],['航班',p.flight],['航班起飛／抵達時間',p.dateTime],['預約接送時間',p.pickupTime],['航廈',p.airport],['上車地點',p.pickup],['下車地點',p.dropoff],['車型',p.vehicle],['人數',p.people],['安全座椅',p.seats],['行李件數',p.luggage],['車趟金額',p.fare],['費用總計',p.total],['客戶姓名',p.customer],['聯絡電話',p.contact],['司機姓名',p.driver],['司機電話',p.driverPhone],['車牌號碼',p.plate],['電子票券',p.url]];
  return [...lines.filter(([,v])=>v).map(([k,v])=>k+'：'+v),p.advisories].filter(Boolean).join('\n');
}
function prepLooksLikeTicket(p){return /機場接送|肯驛|SmartTicket|68666\.tw|eticket\.canlead\.com\.tw/i.test([p.title,p.text,p.url].join(' '))}
function prepImport(text='',url=''){
  if(!canEditTrip())return;let s=qs('#prepImportSheet');if(!s){
    const back=document.createElement('div');back.id='prepImportBackdrop';back.className='modal-backdrop';
    s=document.createElement('aside');s.id='prepImportSheet';s.className='edit-sheet';
    s.innerHTML='<div class="sheet-handle"></div><div class="sheet-title"><div><span class="section-kicker">BOOKING IMPORT</span><h2>快速匯入預訂</h2></div><button type="button" class="round-btn" id="prepImportClose">×</button></div><div class="edit-form"><label><span>貼上簡訊或票券文字</span><textarea id="prepImportText" rows="5"></textarea></label><label><span>票券網址（肯驛）</span><input id="prepImportUrl" type="url"></label><label><span>票券驗證碼</span><input id="prepImportPin" inputmode="numeric" autocomplete="off"></label><label><span>已存票券 HTML／MHT／文字檔</span><input id="prepImportFile" type="file" accept=".html,.htm,.mht,.mhtml,.txt"></label><button type="button" class="edit-save" id="prepImportRead">讀取肯驛票券並帶入</button><button type="button" class="mini-btn" id="prepImportDraft">僅從文字帶入草稿</button><p class="edit-status" id="prepImportStatus" aria-live="polite">不會自動儲存；請核對後按儲存。</p></div>';
    document.body.append(back,s);const close=()=>{back.classList.remove('show');s.classList.remove('show');qs('#prepImportText').value='';qs('#prepImportPin').value='';qs('#prepImportUrl').value='';qs('#prepImportFile').value=''};qs('#prepImportClose').onclick=close;back.onclick=close;
    qs('#prepImportText').addEventListener('input',()=>{qs('#prepImportText').dataset.ticketStatus=''});qs('#prepImportText').oninput=()=>{const p=prepParseTicket(qs('#prepImportText').value);if(p.pin)qs('#prepImportPin').value=p.pin;if(p.url)qs('#prepImportUrl').value=p.url};
    qs('#prepImportFile').onchange=async e=>{try{const f=e.target.files[0];if(!f)return;if(f.size>5e6)throw Error('檔案超過 5 MB');let txt=await f.text();qs('#prepImportText').dataset.ticketStatus='';if(/\.mhtml?$/i.test(f.name)){const match=txt.match(/Content-Type:\s*text\/html[^]*?\r?\n\r?\n([^]*?)(?=\r?\n--)/i);if(!match)throw Error('找不到 HTML 內容');const source=match[1].replace(/=\r?\n/g,'');const bytes=[];for(let i=0;i<source.length;i++){if(source[i]==='='&&/^[0-9A-F]{2}$/i.test(source.slice(i+1,i+3))){bytes.push(parseInt(source.slice(i+1,i+3),16));i+=2}else bytes.push(source.charCodeAt(i)&255)}txt=new TextDecoder().decode(Uint8Array.from(bytes))}
    if(/<html|<body|<div/i.test(txt)){const doc=new DOMParser().parseFromString(txt,'text/html');doc.querySelectorAll('script,style').forEach(x=>x.remove());const active=[...doc.querySelectorAll('.step-circle[active]')].at(-1);qs('#prepImportText').dataset.ticketStatus=active?.textContent.trim()||'';txt=doc.body.innerText||doc.body.textContent}qs('#prepImportText').value=txt.slice(0,40000);qs('#prepImportText').oninput();qs('#prepImportStatus').textContent='票券檔案已讀取，可帶入草稿。'}catch(err){qs('#prepImportStatus').textContent=err.message}};
    const draft=async online=>{const status=qs('#prepImportStatus'),p=prepParseTicket(qs('#prepImportText').value,qs('#prepImportUrl').value.trim(),qs('#prepImportText').dataset.ticketStatus||'');p.pin=qs('#prepImportPin').value.trim()||p.pin;
      if(online){qs('#prepImportRead').disabled=true;status.textContent='讀取票券中…';try{const r=await travelEditor('read_canlead_ticket',{url:p.url,pin:p.pin});Object.assign(p,prepParseTicket(r.text,p.url,r.ticketStatus||''));p.pin=qs('#prepImportPin').value.trim();if(!p.date||!p.code||!p.direction)throw Error('票券未能確認完整預約資訊，請使用文字或檔案草稿。')}catch(e){status.textContent='讀取失敗：'+(e.code||e.message)+'。可改用已存票券檔案。';return}finally{qs('#prepImportRead').disabled=false}}
      if(!p.code&&!p.direction&&!p.date){status.textContent='無法辨認票券資料，請貼上完整文字。';return}
      const duplicate=(TRIP.bookings||[]).findIndex(b=>p.code&&b.code===p.code);if(duplicate>=0){status.textContent='這筆預訂已存在，請到預訂查看，未重複新增。';return}
      close();openBookingEditor(null);qs('#editBookingType').value='other';qs('#editBookingStatus').value=p.confirmed?'confirmed':/取消/.test(p.ticketStatus)?'cancelled':'planned';qs('#editBookingName').value='機場接送 · '+(p.direction||'待確認');qs('#editBookingProvider').value=p.provider;qs('#editBookingCode').value=p.code;qs('#editBookingPin').value=p.pin;qs('#editBookingStartDate').value=p.date;qs('#editBookingSummary').value=[p.dateTime,p.flight].filter(Boolean).join(' · ');qs('#editBookingLocation').value=p.airport||'';qs('#editBookingNotes').value=prepTicketNotes(p);qs('#editBookingCancel').value=p.terms||'';qs('#bookingEditStatus').textContent='匯入草稿，請核對日期、接送方向和狀態，再儲存。'};
    qs('#prepImportRead').onclick=()=>draft(true);qs('#prepImportDraft').onclick=()=>draft(false);
  }
  qs('#prepImportText').dataset.ticketStatus='';qs('#prepImportText').value=text;qs('#prepImportUrl').value=url;qs('#prepImportPin').value='';qs('#prepImportText').oninput();qs('#prepImportStatus').textContent='不會自動儲存；請核對後按儲存。';qs('#prepImportBackdrop').classList.add('show');s.classList.add('show');
}

// Manual SMS import: keep each message, link and verification code paired.
function prepSmsTicketUrl(raw){
  try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&['68666.tw','eticket.canlead.com.tw'].includes(u.hostname)?u.href:''}catch(_){return ''}
}
function prepSmsParse(text){
  const input=String(text||'').replace(/\r\n?/g,'\n').trim();
  if(!input)return [];
  const parts=input.split(/\n\s*\n|\n(?=\s*【[^】\n]{1,80}】)|(?<=。)\s*(?=【[^】\n]{1,80}】)/u).map(x=>x.trim()).filter(Boolean);
  const seen=new Set();
  return parts.map(raw=>{
    const header=raw.match(/^【([^】\n]+)】/)?.[1]||'';
    const url=(raw.match(/https:\/\/[^\s，。；、！）】<>]+/i)?.[0]||'').replace(/[.,;!]+$/,'');
    const canlead=prepSmsTicketUrl(url);
    const ticket=canlead||/肯驛|SmartTicket|機場接送/.test(header);
    const parsed=prepParseTicket(raw,canlead);
    const code=parsed.code||(raw.match(/(?:訂單編號|預約編號|預訂編號|訂位代碼|確認碼|booking\s*(?:reference|number))\s*[:：]?\s*([A-Z0-9-]{4,32})\b/i)?.[1]||'').toUpperCase();
    const pin=parsed.pin||(raw.match(/(?:PIN|驗證碼)\s*[:：]?\s*(\d{4,8})\b/i)?.[1]||'');
    const date=parsed.date||prepDate(raw.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0]);
    const type=ticket?'other':/飯店|住宿|hotel|民宿/i.test(header)?'stay':/租車|car rental/i.test(header)?'car':/航班|機票|flight/i.test(header)?'flight':/活動|tour|門票/i.test(header)?'tour':'other';
    const key=code?'code:'+code.toUpperCase():url?'url:'+url:'text:'+raw;
    const duplicate=seen.has(key);seen.add(key);
    return {raw,header,code,pin,url,canlead,ticket,type,date,parsed:{...parsed,code,pin,date,url:canlead||url},duplicate};
  });
}
function prepSmsExisting(item,bookings){
  const code=String(item.code||'').trim().toUpperCase();
  return !!code&&(bookings||[]).some(b=>!b._raw?.deleted_at&&String(b.code||b._raw?.confirmation_code||'').trim().toUpperCase()===code);
}
function prepSmsTripMismatch(date,trip){
  return !!date&&((!!prepDate(trip?.startDate)&&date<prepDate(trip.startDate))||(!!prepDate(trip?.endDate)&&date>prepDate(trip.endDate)));
}
function prepSmsMergeTicket(item,result){
  const p=prepParseTicket(result?.text||'',item.canlead,result?.ticketStatus||'');
  if(!p.code||!p.date||!p.direction)throw Error('票券缺少預約編號、日期或接送方向');
  if(item.code&&p.code.toUpperCase()!==item.code.toUpperCase())throw Error('票券預約編號與簡訊不一致');
  return {...p,pin:item.pin,provider:/星展/.test(item.header+' '+item.raw)?'星展銀行／肯驛':p.provider};
}
let prepSmsSession=null;
function prepSmsOpen(){
  if(!canEditTrip()||!TRIP?.id||demoMode)return;
  let sheet=qs('#prepSmsSheet');
  if(!sheet){
    const back=document.createElement('div');back.id='prepSmsBackdrop';back.className='modal-backdrop';
    sheet=document.createElement('aside');sheet.id='prepSmsSheet';sheet.className='edit-sheet';
    sheet.innerHTML='<div class="sheet-handle"></div><div class="sheet-title"><div><span class="section-kicker">SMS IMPORT</span><h2>貼上預訂簡訊</h2><p id="prepSmsTrip"></p></div><button type="button" class="round-btn" id="prepSmsClose" aria-label="關閉">×</button></div><div class="edit-form"><label><span>貼上簡訊文字（可一次貼多則）</span><textarea id="prepSmsText" rows="6" placeholder="請貼上完整簡訊，包含預約編號、網址與驗證碼" autocomplete="off"></textarea></label><button type="button" class="edit-save" id="prepSmsExtract">擷取預訂資訊</button><button type="button" class="mini-btn" id="prepSmsFile">單筆票券／HTML、MHT 檔匯入</button><p class="edit-status" id="prepSmsStatus" aria-live="polite"></p><div id="prepSmsResults"></div></div>';
    document.body.append(back,sheet);
    const close=()=>{prepSmsSession=null;qs('#prepSmsText').value='';qs('#prepSmsResults').replaceChildren();prepSmsShow(false)};
    qs('#prepSmsClose').onclick=close;back.onclick=close;
    qs('#prepSmsFile').onclick=()=>{close();prepImport()};
    qs('#prepSmsExtract').onclick=prepSmsExtract;
    qs('#prepSmsText').oninput=()=>{if(!prepSmsSession?.busy){prepSmsSession={tripId:TRIP.id,items:[],busy:false};qs('#prepSmsResults').replaceChildren();qs('#prepSmsStatus').textContent='按擷取預訂資訊讀取票券。'}};
  }
  prepSmsSession={tripId:TRIP.id,items:[],busy:false};
  qs('#prepSmsTrip').textContent=TRIP.title+' · '+[TRIP.startDate,TRIP.endDate].filter(Boolean).join(' ～ ');
  qs('#prepSmsText').value='';qs('#prepSmsResults').replaceChildren();
  qs('#prepSmsStatus').textContent='擷取後逐筆核對，按儲存才會建立預訂。';
  qs('#prepSmsExtract').disabled=false;qs('#prepSmsText').disabled=false;qs('#prepSmsFile').disabled=false;
  prepSmsShow(true);
}
function prepSmsShow(show){
  qs('#prepSmsSheet')?.classList.toggle('show',show);qs('#prepSmsBackdrop')?.classList.toggle('show',show);
}
function prepSmsRender(session){
  if(session!==prepSmsSession||session.tripId!==TRIP?.id)return;
  const root=qs('#prepSmsResults');root.replaceChildren();
  const add=(parent,tag,text,cls)=>{const el=document.createElement(tag);if(cls)el.className=cls;el.textContent=text;parent.append(el);return el};
  for(const item of session.items){
    const p=item.parsed,exists=item.saved||prepSmsExisting(item,TRIP.bookings);
    const card=document.createElement('article');card.className='mail-import-card';card.style.margin='8px 0';root.append(card);
    add(card,'strong',item.ticket?'機場接送 · '+(p.direction||'待確認'):(item.header||'預訂簡訊'));
    add(card,'p',[item.code?'預約 '+item.code:'',item.pin?'驗證碼 ••••':'',p.date||'日期未取得'].filter(Boolean).join(' · '));
    if(p.pickupTime||p.dateTime||p.flight||p.pickup||p.dropoff)add(card,'p',[p.pickupTime||p.dateTime,p.flight,p.pickup&&'上車：'+p.pickup,p.dropoff&&'下車：'+p.dropoff].filter(Boolean).join('\n')).style.whiteSpace='pre-line';
    const state=item.offline?'已儲存於裝置，等待同步':exists?'已存在／已儲存，不重複新增':item.duplicate?'同批簡訊重複':item.state==='reading'?'讀取票券中…':item.state==='ready'?(p.confirmed?'已取得確認票券':'已取得票券，狀態待核對'):item.state==='failed'?'線上讀取未完成，仍可帶入草稿':item.canlead&&!item.pin?'缺少驗證碼，可帶入草稿':'僅擷取簡訊文字，需手動核對';
    add(card,'p',state,'edit-status');
    if(prepSmsTripMismatch(p.date,TRIP))add(card,'p','日期不在目前旅程範圍，請核對旅程。','edit-status');
    const btn=add(card,'button','核對並帶入預訂','mini-btn');btn.type='button';btn.disabled=exists||item.duplicate||session.busy;btn.onclick=()=>prepSmsReview(session,item);
  }
  qs('#prepSmsStatus').textContent=session.busy?'正在讀取 '+session.items.length+' 筆簡訊…':session.items.length?'已拆分 '+session.items.length+' 筆簡訊；請逐筆核對後儲存。':'沒有可擷取的簡訊。';
}
async function prepSmsExtract(){
  const session=prepSmsSession;
  if(!session||session.busy||session.tripId!==TRIP?.id||!canEditTrip())return;
  const text=qs('#prepSmsText').value;
  if(text.length>40000){qs('#prepSmsStatus').textContent='文字太長，請分批貼上。';return}
  const items=prepSmsParse(text);
  if(items.length>20){qs('#prepSmsStatus').textContent='一次最多 20 則，請分批貼上。';return}
  session.items=items;session.busy=true;qs('#prepSmsExtract').disabled=true;qs('#prepSmsText').disabled=true;qs('#prepSmsFile').disabled=true;
  prepSmsRender(session);
  try{
    for(const item of items){
      if(session!==prepSmsSession||session.tripId!==TRIP?.id)break;
      if(item.duplicate||prepSmsExisting(item,TRIP.bookings)||!item.canlead||!item.pin)continue;
      item.state='reading';prepSmsRender(session);
      try{
        const result=await travelEditor('read_canlead_ticket',{url:item.canlead,pin:item.pin});
        item.parsed=prepSmsMergeTicket(item,result);item.code=item.parsed.code;item.state='ready';
      }catch(_){item.state='failed'}
      prepSmsRender(session);
    }
  }finally{
    session.busy=false;
    if(session===prepSmsSession){qs('#prepSmsExtract').disabled=false;qs('#prepSmsText').disabled=false;qs('#prepSmsFile').disabled=false;prepSmsRender(session)}
  }
}
function prepSmsReview(session,item){
  if(session!==prepSmsSession||session.tripId!==TRIP?.id||session.busy||!canEditTrip()||item.saved||item.duplicate||prepSmsExisting(item,TRIP.bookings))return;
  const p=item.parsed;
  if(prepSmsTripMismatch(p.date,TRIP)&&!confirm('日期不在目前旅程範圍，確定要繼續核對此筆預訂？'))return;
  prepSmsShow(false);
  openBookingEditor(null,({saved=false,code='',offline=false}={})=>{
    if(session!==prepSmsSession||session.tripId!==TRIP?.id)return;
    if(saved){item.saved=true;item.code=code||item.code;item.offline=offline}
    prepSmsRender(session);prepSmsShow(true);
  });
  qs('#editBookingType').value=item.type;
  qs('#editBookingStatus').value=p.confirmed?'confirmed':/取消/.test(p.ticketStatus||'')?'cancelled':'planned';
  qs('#editBookingName').value=item.ticket?'機場接送 · '+(p.direction||'待確認'):(item.header||'預訂簡訊');
  qs('#editBookingProvider').value=item.ticket?p.provider:item.header;
  qs('#editBookingCode').value=item.code;qs('#editBookingPin').value=item.pin;
  qs('#editBookingStartDate').value=p.date||'';
  qs('#editBookingSummary').value=[p.pickupTime||p.dateTime,p.flight].filter(Boolean).join(' · ');
  qs('#editBookingLocation').value=p.airport||'';
  // Keep source and details private; never write raw SMS/PIN into the public summary or notes.
  qs('#editBookingNotes').value=item.ticket?prepTicketNotes(p):[item.url?'預訂連結：'+item.url:'', '簡訊匯入；請核對完整預訂資料。'].filter(Boolean).join('\n');
  qs('#editBookingCancel').value=p.terms||'';
  qs('#bookingEditStatus').textContent='請核對日期、預訂內容與狀態，再按儲存。';
}
