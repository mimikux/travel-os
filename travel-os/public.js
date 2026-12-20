let PUBLIC_TRIP=null;
let selectedDay=0;
let map=null;
let routeLayer=null;
let markers=[];
let activeTab="itinerary", mapDays=new Set([0]), mapGeneration=0;
const routeCache=new Map();

const qs=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const typeLabel={spot:'景點',drive:'移動',stay:'住宿',food:'餐食',tour:'TOUR',flight:'航班',car:'租車',shop:'補給',plan:'備案',other:'其他'};
const driveText=mins=>{mins=Number(mins)||0;const h=Math.floor(mins/60),m=mins%60;return h?`${h}h ${String(m).padStart(2,'0')}m`:`${m}m`};

function reservationMap(){
  return new Map((PUBLIC_TRIP?.reservations||[]).map(r=>[String(r.id),r]));
}

function renderDays(){
  const host=qs('#dayStrip');
  host.innerHTML=(PUBLIC_TRIP.days||[]).map((d,i)=>`<button class="day-btn ${i===selectedDay?'active':''}" data-day="${i}"><strong>${esc(d.label)}</strong>${d.date?`<span class="day-date">${esc(d.date.replaceAll('-','/'))}</span>`:''}</button>`).join('');
  host.querySelectorAll('[data-day]').forEach(b=>b.onclick=()=>{selectedDay=Number(b.dataset.day);mapDays=new Set([selectedDay]);renderAll()});
}

function renderHero(){
  const d=PUBLIC_TRIP.days[selectedDay];
  qs('#heroDay').textContent=d.label+(d.date?' · '+d.date:'');
  qs('#heroTitle').textContent=d.name;
  qs('#heroKm').textContent=(Number(d.km)||0).toFixed(1)+' km';
  qs('#heroDrive').textContent=driveText(d.driveMinutes);
  qs('#heroSunrise').textContent=d.sunrise||'—';
  qs('#heroSunset').textContent=d.sunset||'—';
  qs('#hero').style.backgroundImage=d.heroImageUrl?`url("${String(d.heroImageUrl).replace(/"/g,'%22')}")`:'';
}

function safeMapUrl(e){
  if(e.locationMasked)return '';
  try{const u=new URL(e.mapUrl);if(u.protocol==='https:'&&((['www.google.com','google.com','maps.google.com'].includes(u.hostname)&&u.pathname.startsWith('/maps'))||u.hostname==='maps.app.goo.gl'))return u.href}catch(_){}
  return '';
}
function eventDetails(e){
  const tips=Array.isArray(e.tips)?e.tips.filter(Boolean):[];
  const hours=Array.isArray(e.openingHours)?e.openingHours.filter(x=>x&&x.day&&x.hours):[];
  if(!e.intro&&!tips.length&&!hours.length)return '';
  return `<details class="public-detail" open><summary>景點介紹與注意事項</summary>
  ${e.intro?`<div class="detail-block"><strong>景點介紹</strong><p>${esc(e.intro)}</p></div>`:''}
  ${tips.length?`<div class="detail-block"><strong>注意事項</strong><ul>${tips.map(t=>`<li>${esc(t)}</li>`).join('')}</ul></div>`:''}
  ${hours.length?`<div class="detail-block"><strong>營業時間</strong><ul>${hours.map(x=>`<li>${esc(x.day)}　${esc(x.hours)}</li>`).join('')}</ul></div>`:''}
  </details>`;
}

function renderTimeline(){
  const d=PUBLIC_TRIP.days[selectedDay],resById=reservationMap();
  const events=d.events||[];
  qs('#timeline').innerHTML=events.length?events.map(e=>{
    const r=e.reservationId?resById.get(String(e.reservationId)):null;
    const plan=r?`<div class="reservation-public">
      ${r.address?`<div class="note">${esc(r.address)}</div>`:''}${r.confirmationCode?`<div class="note">訂位代碼：${esc(r.confirmationCode)}</div>`:''}${r.pinCode?`<div class="note">PIN：${esc(r.pinCode)}</div>`:''}${r.price?`<div class="price">參考價格 · ${esc(r.price)}</div>`:''}
      ${(r.rows||[]).length?`<div class="safe-rows">${r.rows.map(x=>`<div class="safe-row"><span>${esc(x[0])}</span><strong>${esc(x[1])}</strong></div>`).join('')}</div>`:''}
      ${(r.amenities||[]).length?`<div class="amenities">${r.amenities.map(x=>`<span>${esc(x)}</span>`).join('')}</div>`:''}
    </div>`:'';
    return `<article class="timeline-card ${e.uncertain?'uncertain':''}">
      <div class="timeline-top"><div><div class="type">${esc(typeLabel[e.type]||e.type)}${e.uncertain?' · 不確定':''}</div><h3>${esc(e.title)}</h3></div><div class="time">${esc(e.time||'')}</div></div>
      ${e.address?`<div class="note">${esc(e.address)}</div>`:''}${e.subtitle?`<div class="sub">${esc(e.subtitle)}</div>`:''}
      ${e.note?`<div class="note">${esc(e.note)}</div>`:''}
      ${eventDetails(e)}
      ${safeMapUrl(e)?`<div class="public-actions"><a class="map-open" href="${esc(safeMapUrl(e))}" target="_blank" rel="noopener noreferrer">開啟景點 ↗</a></div>`:''}
      ${plan}
    </article>`;
  }).join(''):'<article class="timeline-card"><h3>這一天尚無公開行程</h3></article>';
}

function routeCoord(e){
  const rawLat=(e?.routeLat!==null&&e?.routeLat!==undefined&&String(e.routeLat).trim()!=='')?e.routeLat:e?.lat;
  const rawLng=(e?.routeLng!==null&&e?.routeLng!==undefined&&String(e.routeLng).trim()!=='')?e.routeLng:e?.lng;
  if(rawLat===null||rawLat===undefined||rawLng===null||rawLng===undefined)return null;
  if(String(rawLat).trim()===''||String(rawLng).trim()==='')return null;
  const lat=Number(rawLat),lng=Number(rawLng);
  if(!Number.isFinite(lat)||!Number.isFinite(lng))return null;
  if(Math.abs(lat)>90||Math.abs(lng)>180)return null;
  if(Math.abs(lat)<1e-9&&Math.abs(lng)<1e-9)return null;
  return {lat,lng};
}

function publicStops(dayIndex=selectedDay){
  const day=PUBLIC_TRIP.days[dayIndex];
  if(!day)return [];
  const stops=(day.events||[])
    .filter(e=>!e.uncertain&&routeCoord(e))
    .map(e=>({...e,...routeCoord(e)}));

  // Keep route continuity without exposing the exact accommodation position:
  // previous night's masked stay becomes today's route origin.
  if(dayIndex>0){
    const prev=PUBLIC_TRIP.days[dayIndex-1];
    const overnight=[...(prev?.events||[])].reverse().find(e=>e.type==='stay'&&!e.uncertain&&routeCoord(e));
    if(overnight){
      const p={...overnight,...routeCoord(overnight),_carryover:true};
      const first=stops[0];
      if(!first||Math.abs(first.lat-p.lat)>1e-6||Math.abs(first.lng-p.lng)>1e-6) stops.unshift(p);
    }
  }

  const out=[];
  for(const e of stops){
    const last=out[out.length-1];
    if(!last||Math.abs(last.lat-e.lat)>1e-6||Math.abs(last.lng-e.lng)>1e-6) out.push(e);
  }
  return out;
}

const routeColors=['#315e55','#a15f36','#426b9e','#80559e','#8b7334','#317f80'];
function groundGroups(dayIndex){
  const day=PUBLIC_TRIP.days[dayIndex],stops=publicStops(dayIndex);
  const groups=[];let group=[];
  const flights=(day.events||[]).filter(e=>e.type==='flight').map(e=>e.sortOrder);
  for(const stop of stops){
    const prior=group.at(-1);
    if(stop.type==='flight'||(prior&&flights.some(f=>f>(prior._carryover?-Infinity:prior.sortOrder)&&f<=stop.sortOrder))){
      if(group.length)groups.push(group);group=[];
      if(stop.type==='flight')continue;
    }
    group.push(stop);
  }
  if(group.length)groups.push(group);
  return groups;
}
function navUrl(stops){
  if(!stops.length)return '';
  const point=s=>s.lat+','+s.lng;
  if(stops.length===1)return 'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(point(stops[0]))+'&travelmode=driving';
  return 'https://www.google.com/maps/dir/?api=1&origin='+encodeURIComponent(point(stops[0]))+'&destination='+encodeURIComponent(point(stops.at(-1)))+'&travelmode=driving'+(stops.length>2?'&waypoints='+encodeURIComponent(stops.slice(1,-1).map(point).join('|')):'');
}
function renderMapControls(){
  const host=qs('#mapDays'),days=PUBLIC_TRIP.days;
  host.innerHTML=days.map((d,i)=>`<button class="day-btn ${mapDays.has(i)?'active':''}" data-map-day="${i}" aria-pressed="${mapDays.has(i)}"><strong>${esc(d.label)}</strong>${d.date?`<span class="day-date">${esc(d.date.replaceAll('-','/'))}</span>`:''}</button>`).join('');
  host.querySelectorAll('[data-map-day]').forEach(b=>b.onclick=()=>{const i=Number(b.dataset.mapDay);mapDays.has(i)?mapDays.delete(i):mapDays.add(i);renderMapControls();renderMap()});
  const chosen=[...mapDays].map(i=>days[i]);
  qs('#mapTotal').textContent=`${chosen.length} 天 · 行程表預估 ${chosen.reduce((n,d)=>n+(Number(d.km)||0),0).toFixed(1)} km · ${driveText(chosen.reduce((n,d)=>n+(Number(d.driveMinutes)||0),0))}`;
}
async function fetchRoute(stops){
  const coords=stops.map(s=>s.lng+','+s.lat).join(';');
  if(routeCache.has(coords))return routeCache.get(coords);
  const response=await fetch('https://router.project-osrm.org/route/v1/driving/'+coords+'?overview=full&geometries=geojson&steps=false',{signal:AbortSignal.timeout(10000),referrerPolicy:'strict-origin'});
  if(!response.ok)throw Error('route unavailable');
  const data=await response.json(),route=data.routes?.[0];
  if(!route?.geometry||!Number.isFinite(route.distance))throw Error('route unavailable');
  routeCache.set(coords,route);return route;
}
async function renderMap(){
  const gen=++mapGeneration;
  if(activeTab!=='map'||PUBLIC_TRIP.privacy?.itinerary===false)return;
  const status=qs('.route-status');
  if(typeof L==='undefined'){status.textContent='地圖元件載入失敗，仍可使用下方 Google Maps 導航。';}
  const indices=[...mapDays].sort((a,b)=>a-b),all=[],tasks=[],actions=[];
  if(typeof L!=='undefined'){
    if(!map){
      map=L.map('publicMap',{zoomControl:true,preferCanvas:true}).setView([0,0],2);
      const base=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',referrerPolicy:'strict-origin'});
      base.on('tileerror',()=>{qs('#tileStatus').hidden=false});base.on('tileload',()=>{qs('#tileStatus').hidden=true});base.addTo(map);
    }
    map.invalidateSize();markers.forEach(m=>m.remove());markers=[];if(routeLayer)routeLayer.remove();routeLayer=L.layerGroup().addTo(map);
  }
  for(const i of indices){
    const d=PUBLIC_TRIP.days[i],color=routeColors[i%routeColors.length],stops=publicStops(i);
    for(const [j,s] of stops.entries()){
      all.push([s.lat,s.lng]);
      if(map){const icon=L.divIcon({className:'',html:`<div class="public-marker" style="background:${color}"><span>${esc(d.label)}·${j+1}</span></div>`,iconSize:[40,40],iconAnchor:[20,32]});
        const link=s.locationMasked?'':navUrl([s]);markers.push(L.marker([s.lat,s.lng],{icon}).addTo(map).bindPopup(esc(s.locationMasked?'住宿區域（位置已模糊）':s.title)+(link?`<br><a href="${esc(link)}" target="_blank" rel="noopener noreferrer">導航 ↗</a>`:'')));}
    }
    const nav=[];
    for(const group of groundGroups(i)){
      const points=group.filter(s=>!s.locationMasked);
      if(points.length){for(let start=0;start<points.length;start+=4){const part=points.slice(start,start+5);if(part.length===1&&start>0)break;nav.push(navUrl(part));if(start+5>=points.length)break;}}
      if(group.length>1&&map){
        const fallback=L.polyline(group.map(s=>[s.lat,s.lng]),{color,weight:3,dashArray:'6 8',opacity:.7}).addTo(routeLayer);
        tasks.push({group,color,fallback});
      }
    }
    actions.push(`<article class="route-card"><strong>${esc(d.label)} · ${esc(d.name)}</strong><div class="note">${(Number(d.km)||0).toFixed(1)} km · ${driveText(d.driveMinutes)}</div><div class="public-actions">${nav.map((u,j)=>`<a class="map-open" href="${esc(u)}" target="_blank" rel="noopener noreferrer">Google Maps 導航${nav.length>1?' '+(j+1):''} ↗</a>`).join('')||'無可導航的公開位置'}</div></article>`);
  }
  qs('#routeActions').innerHTML=actions.join('');if(map){if(all.length)map.fitBounds(L.latLngBounds(all).pad(.15),{maxZoom:15});else map.setView([0,0],2);}
  status.textContent=indices.length?'路線估算中；住宿隱藏時僅顯示概略位置，不提供住宿導航。':'請選擇至少一天。';
  if(!indices.length)return;
  let distance=0,failed=0;
  for(const task of tasks){
    if(gen!==mapGeneration)return;
    try{const route=await fetchRoute(task.group);if(gen!==mapGeneration)return;task.fallback.remove();L.geoJSON(route.geometry,{style:{color:task.color,weight:5,opacity:.8}}).addTo(routeLayer);distance+=route.distance;}catch(_){failed++;}
  }
  if(gen===mapGeneration)status.textContent=tasks.length?(failed?'部分公路路線無法取得；虛線為示意，總里程以行程表預估為準。':`公路路線估算：${(distance/1000).toFixed(1)} km（住宿隱藏時為概略路線）。`):'未有可計算的公路路段。';
}
function bookingLink(r){
  if(!r.listingUrl)return '';
  try{const u=new URL(r.listingUrl);if(u.protocol==='https:'&&['www.airbnb.com','www.booking.com','www.agoda.com'].includes(u.hostname))return u.href}catch(_){}
  return '';
}
function renderReservations(){
  const rs=PUBLIC_TRIP.reservations||[];
  qs('#publicReservations').innerHTML=rs.length?rs.map(r=>`<article class="timeline-card"><div class="type">${esc(typeLabel[r.type]||r.type)}</div><h3>${esc(r.title)}</h3><div class="note">預訂平台：${esc(r.provider||'未記錄')}</div>${[r.address,r.price,r.confirmationCode&&"訂位代碼："+r.confirmationCode,r.pinCode&&"PIN："+r.pinCode,...(r.rows||[]).map(x=>x.join("：")),...(r.amenities||[])].filter(Boolean).map(x=>`<div class="note">${esc(x)}</div>`).join("")}${bookingLink(r)?`<div class="public-actions"><a class="map-open" href="${esc(bookingLink(r))}" target="_blank" rel="noopener noreferrer">開啟訂房頁面 ↗</a></div>`:''}</article>`).join(''):'<p class="map-note">沒有可公開的預訂資訊。</p>';
}
function selectTab(tab){
  const allowed=PUBLIC_TRIP.privacy?.itinerary!==false;
  if(!allowed&&tab==='map')tab='reservations';
  activeTab=tab;++mapGeneration;
  qs('#itinerarySection').hidden=tab!=='itinerary'||!allowed;
  qs('.map-section').hidden=tab!=='map'||!allowed;
  qs('#reservationSection').hidden=tab!=='reservations';
  qs('#dayStrip').hidden=tab!=='itinerary';
  qs('.hero').hidden=tab!=='itinerary';
  document.querySelectorAll('[data-tab]').forEach(b=>{b.hidden=b.dataset.tab==='map'&&!allowed;b.setAttribute('aria-pressed',String(b.dataset.tab===tab))});
  if(tab==='map'){renderMapControls();requestAnimationFrame(()=>renderMap());}
}
function renderAll(){
  if(!PUBLIC_TRIP.days?.length){qs("#publicApp").hidden=true;showError("沒有可分享的日期。");return;}
  renderDays();renderHero();renderTimeline();renderReservations();
  qs(".hero-stats").hidden=PUBLIC_TRIP.privacy?.itinerary===false;
  document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>selectTab(b.dataset.tab));
  qs('#mapToday').onclick=()=>{mapDays=new Set([selectedDay]);renderMapControls();renderMap()};
  qs('#mapAll').onclick=()=>{mapDays=new Set(PUBLIC_TRIP.days.map((_,i)=>i));renderMapControls();renderMap()};
  qs('#mapClear').onclick=()=>{mapDays.clear();renderMapControls();renderMap()};
  selectTab(activeTab);
}

async function load(){
  const token=new URLSearchParams(location.search).get('share')||'';
  if(!token){showError('缺少分享代碼。');return}
  try{
    const client=supabase.createClient(window.TRAVEL_CONFIG.supabaseUrl,window.TRAVEL_CONFIG.supabasePublishableKey,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data,error}=await client.functions.invoke('travel-public-data',{body:{shareToken:token}});
    if(error)throw error;
    if(data?.error)throw new Error(data.error);
    PUBLIC_TRIP=data;
    qs('#tripTitle').textContent=data.trip?.title||'旅程分享';
    document.title=(data.trip?.title||'Travel OS')+' · Public';
    qs('#loadingCard').hidden=true;
    qs('#publicApp').hidden=false;
    renderAll();
  }catch(err){showError(err.message||'分享連結無法使用。')}
}

function showError(msg){
  qs('#loadingCard').hidden=true;
  qs('#errorCard').hidden=false;
  qs('#errorText').textContent=msg==='share_not_found'?'這個分享連結可能已停止分享或已被重設。':msg;
}
load();