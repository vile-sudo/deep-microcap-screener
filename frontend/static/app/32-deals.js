/* ==================================================================
   Bulk & Block Deals — NSE's own report, rebuilt by scripts/run_deals.py
   into backend/data/deals/latest.json (a rolling 120-day history this
   dashboard accumulates itself, since NSE's own CSV only ever serves the
   latest session). Fetched once; every filter runs client-side, same
   shape as News Channel below. */
const DL={data:null, built:false, boardOnly:false, pendingQuery:null, pendingTab:null, clean:true, rows:null, churn:0, dups:0, sort:'value', asc:false};
/* Who the client is (app/deal_clients.py puts `who` on every deal): a promoter or insider of the very stock, by
   the company's own insider filings; a same-day trader, by behaviour; otherwise a reading of the name. */
const DL_WHO={promoter:['Promoter','On file as a promoter of this company in its insider-trading disclosures'],
  insider:['Company insider','On file as a director, KMP or designated person of this company in its insider-trading disclosures'],
  mf:['Mutual fund','Going by the name'], fpi:['Foreign investor','Going by the name'], insurance:['Insurance','Going by the name'],
  bank:['Bank','Going by the name'], fund:['Fund / PMS','Going by the name'],
  trader:['Same-day trader','Most of this client\'s deals are bought and sold on the same day'],
  broker:['Broker','Going by the name'], company:['Company','Going by the name'], huf:['HUF','Hindu undivided family, going by the name'],
  trust:['Trust','Going by the name'], person:['Individual','Going by the name']};
/* the eight columns: [key, label, right-aligned, first click sorts ascending, what the first click does] */
const DL_COLS=[['date','Date',0,0,'Latest first'],['company','Company',0,1,'A to Z'],['type','Type',0,1,'Block deals first'],
  ['client','Client',0,1,'A to Z'],['side','Side',0,1,'Buys first'],['qty','Quantity',1,0,'Biggest first'],
  ['price','Price',1,0,'Highest first'],['value','Value ₹cr',1,0,'Biggest first']];
const DL_PRICE={u100:[0,100], '100':[100,500], '500':[500,2000], o2000:[2000,0]};
function dlHead(){
  return DL_COLS.map(([k,label,num,asc,tip])=>{ const on=DL.sort===k;
    return `<th${num?' class="n"':''}><button type="button" class="in-th-sort${on?' on':''}" data-dls="${k}" title="${on?'Click to reverse the order':tip}">${label} ${on?(DL.asc?'&#9650;':'&#9660;'):'&#8597;'}</button></th>`; }).join('');
}
const DL_KEY={date:d=>d.date, company:d=>d.symbol, type:d=>d.kind==='bulk'?'bulk':'block', client:d=>(d.client||'').toUpperCase(), side:d=>d.side||'',
  qty:d=>d.quantity||0, price:d=>d.price||0, value:d=>d.value_cr||0};
/* Most of NSE's bulk-deal report is not a position being taken: a trading firm buys and sells the same
   stock on the same day and ends close to flat, and a deal done as a block is listed again as a bulk
   deal. dlPrepare marks the first kind (_rt: both sides on one day, net under a quarter of what was
   traded) and folds the second into one row (kind 'both'), once per load. The page opens with the
   round trips hidden; "Hide same-day round trips" turns that off, and nothing is ever dropped. */
function dlPrepare(){
  const net=new Map(), seen=new Map(), rows=[];
  DL.data.deals.forEach(d=>{
    const k=d.date+'|'+d.symbol+'|'+(d.client||''); let g=net.get(k); if(!g) net.set(k,g={BUY:0,SELL:0});
    if(d.side==='BUY'||d.side==='SELL') g[d.side]+=d.quantity||0;
  });
  DL.churn=0; DL.dups=0;
  DL.data.deals.forEach(d=>{
    const k=d.date+'|'+d.symbol+'|'+(d.client||''), g=net.get(k);
    const dk=k+'|'+d.side+'|'+d.quantity+'|'+d.price, first=seen.get(dk);
    if(first){ if(first.kind!==d.kind) first.kind='both'; DL.dups++; return; }
    const r=Object.assign({}, d, {_rt: g.BUY>0 && g.SELL>0 && Math.abs(g.BUY-g.SELL) < 0.25*(g.BUY+g.SELL)});
    if(r._rt) DL.churn++;
    seen.set(dk,r); rows.push(r);
  });
  DL.rows=rows;
}
/* jump straight to Bulk & Block Deals pre-filtered to one symbol -- used by the Alerts bell's deal-cluster
   rows ("Deals" button), so reading the cluster and seeing every underlying disclosed trade is one click */
function openDealsFor(symbol){
  DL.pendingQuery=symbol;
  setView('deals');
}

let DL_TABS_WIRED=false;
function dlWireTabs(){
  if(DL_TABS_WIRED) return; DL_TABS_WIRED=true;
  document.querySelectorAll('.dl-tab').forEach(t=>t.onclick=()=>{
    document.querySelectorAll('.dl-tab').forEach(x=>{ x.classList.toggle('on',x===t); x.setAttribute('aria-selected',String(x===t)); });
    const tab=t.dataset.dltab;
    DL.tab=tab; if(VIEW==='deals') syncURL();
    document.getElementById('dltab-deals').hidden = tab!=='deals';
    document.getElementById('dltab-ann').hidden = tab!=='ann';
    document.getElementById('dltab-ins').hidden = tab!=='ins';
    if(tab==='ann') openAnnouncements();
    else if(tab==='ins') openInsiderTrades();
    else if(DL.data) document.getElementById('dl-asof').textContent =
      `${mvDay(DL.data.from_date)} – ${mvDay(DL.data.to_date)} · ${fmtI(DL.data.count)} deals · ${fmtI(DL.data.board_count)} on the board`;
  });
}

async function openDeals(){
  dlWireTabs();
  if(DL.pendingTab){ const t=document.querySelector(`[data-dltab='${DL.pendingTab}']`); DL.pendingTab=null; if(t){ t.click(); } }
  const body=document.getElementById('dl-body');
  if(!DL.data){
    body.innerHTML='<p class="view-hint">Loading…</p>';
    let j; try{ j=await fetchJSON('/api/deals'); }catch(e){ j=null; }
    if(!j || !j.deals || !j.deals.length){ body.innerHTML='<p class="view-hint">No deals scan has run yet. It runs automatically every night.</p>'; return; }
    DL.data=j; dlPrepare();
  }
  if(!DL.built) dlBuildControls();
  document.getElementById('dl-asof').textContent =
    `${mvDay(DL.data.from_date)} – ${mvDay(DL.data.to_date)} · ${fmtI(DL.data.count)} deals · ${fmtI(DL.data.board_count)} on the board`;
  if(DL.pendingQuery!=null){
    document.getElementById('dl-q').value=DL.pendingQuery;
    DL.pendingQuery=null;
  }
  dlRenderTable();
}

function dlBuildControls(){
  DL.built=true; dhInject('deals');
  const dates=[...new Set(DL.data.deals.map(d=>d.date))].sort().reverse();
  const dateSel=document.getElementById('dl-date');
  dateSel.innerHTML='<option value="">All days</option>'+
    dates.map(d=>`<option value="${d}">${esc(mvDay(d))}${d===dates[0]?' (latest)':''}</option>`).join('');
  dateSel.onchange=dlRenderTable;
  let t=0;
  document.getElementById('dl-q').oninput=()=>{ clearTimeout(t); t=setTimeout(dlRenderTable,120); };
  ['dl-kind','dl-side','dl-who','dl-qty','dl-price','dl-val'].forEach(id=>document.getElementById(id).onchange=dlRenderTable);
  document.getElementById('dl-body').addEventListener('click',e=>{ const b=e.target.closest('[data-dls]'); if(!b) return;
    const k=b.dataset.dls, col=DL_COLS.find(c=>c[0]===k);
    if(DL.sort===k) DL.asc=!DL.asc; else { DL.sort=k; DL.asc=!!col[3]; }
    dlRenderTable(); });
  const boardBtn=document.getElementById('dl-board');
  boardBtn.onclick=()=>{ DL.boardOnly=!DL.boardOnly; boardBtn.classList.toggle('on',DL.boardOnly);
    boardBtn.setAttribute('aria-pressed',String(DL.boardOnly)); dlRenderTable(); };
  const cleanBtn=document.getElementById('dl-clean');
  cleanBtn.onclick=()=>{ DL.clean=!DL.clean; cleanBtn.classList.toggle('on',DL.clean);
    cleanBtn.setAttribute('aria-pressed',String(DL.clean)); dlRenderTable(); };
  document.getElementById('dl-clear').onclick=()=>{
    const per=document.getElementById('dl-period'); if(per && per.value){ per.value=''; per.onchange(); }
    document.getElementById('dl-q').value=''; document.getElementById('dl-date').value='';
    document.getElementById('dl-kind').value=''; document.getElementById('dl-side').value='';
    ['dl-who','dl-qty','dl-price','dl-val'].forEach(id=>document.getElementById(id).value='');
    DL.sort='value'; DL.asc=false;
    DL.boardOnly=false; boardBtn.classList.remove('on'); boardBtn.setAttribute('aria-pressed','false');
    DL.clean=true; cleanBtn.classList.add('on'); cleanBtn.setAttribute('aria-pressed','true');
    dlRenderTable();
  };
}

function dlRows(){
  if(!DL.data) return [];
  const q=(document.getElementById('dl-q')||{}).value?.trim().toLowerCase()||'';
  const dateF=(document.getElementById('dl-date')||{}).value||'';
  const kind=(document.getElementById('dl-kind')||{}).value||'';
  const side=(document.getElementById('dl-side')||{}).value||'';
  const who=dhVal('dl-who'), minQ=+dhVal('dl-qty')||0, minV=+dhVal('dl-val')||0, band=DL_PRICE[dhVal('dl-price')];
  let rows=(DL.rows||DL.data.deals).filter(d=>{
    if(DL.clean && d._rt) return false;
    if(dateF && d.date!==dateF) return false;
    if(kind && d.kind!==kind && d.kind!=='both') return false;
    if(side && d.side!==side) return false;
    if(DL.boardOnly && !d.board_code) return false;
    if(who && d.who!==who) return false;
    if(minQ && !(d.quantity>=minQ)) return false;
    if(minV && !(d.value_cr>=minV)) return false;
    if(band && !(d.price>=band[0] && (!band[1] || d.price<band[1]))) return false;
    if(q && !(d.symbol.toLowerCase()+' '+(d.name||'').toLowerCase()+' '+(d.client||'').toLowerCase()).includes(q)) return false;
    return true;
  });
  const key=DL_KEY[DL.sort]||DL_KEY.value, dir=DL.asc?1:-1;
  rows=rows.slice().sort((a,b)=>{ const x=key(a), y=key(b);
    return (x<y?-dir:x>y?dir:0) || b.date.localeCompare(a.date) || b.value_cr-a.value_cr; });
  return rows;
}

function dlRenderTable(){
  const body=document.getElementById('dl-body'); if(!body) return;
  const cleanBtn=document.getElementById('dl-clean');
  if(dhActive('deals')) return dhRender('deals',true);
  const rows=dlRows(), all=(DL.rows||DL.data.deals).length;
  document.getElementById('dl-count').textContent=`${fmtI(rows.length)} of ${fmtI(all)}`+
    (DL.clean && DL.churn ? ` · ${fmtI(DL.churn)} same-day round trips hidden` : '');
  body.innerHTML = rows.length ? `<div class="mv-tablewrap"><table class="mv-table"><thead><tr>
      ${dlHead()}
    </tr></thead><tbody>${rows.map(dlRowHtml).join('')}</tbody></table></div>`
    : `<p class="view-hint">No deal matches — clear the search or pick another filter.</p>`;
}

function dlRowHtml(d){
  return `<tr>
    <td>${esc(mvDay(d.date))}</td>
    <td><b class="mv-tick">${esc(d.symbol)}</b><span class="mv-name">${esc(d.name||d.symbol)}</span>${d.board_code?`<a href="#" class="mv-onboard" data-co="${ea(d.board_code)}" title="Open this company's page">On the board ›</a>`:''}</td>
    <td><span class="mv-badge ${d.kind==='bulk'?'mv-high':'mv-med'}">${d.kind==='both'?'Bulk + Block':d.kind==='block'?'Block':'Bulk'}</span></td>
    <td>${esc(d.client||'—')}${DL_WHO[d.who]?`<small class="dl-who dl-who-${d.who}" title="${ea(DL_WHO[d.who][1])}">${DL_WHO[d.who][0]}</small>`:''}</td>
    <td><span class="${d.side==='BUY'?'up':d.side==='SELL'?'dn':''}">${esc(d.side||'—')}</span></td>
    <td class="n">${fmtI(d.quantity)}</td>
    <td class="n">${bpInr(d.price,2)}</td>
    <td class="n">${fmt(d.value_cr,2)}</td>
  </tr>`;
}


/* ==================================================================
   Deals page history: any period in the last ~3 years, for all three tabs. "Recent" is the nightly feed
   loaded whole and filtered in the browser (as before); any other period asks the server, which keeps
   every deal, non-routine announcement and insider trade since 2023 (app/disclosures_archive.py) and
   returns them a page at a time with the same filters applied. */
const DH_TABS={
  deals:{render:()=>dlRenderTable(), p:'dl', kind:'deals', st:()=>DL, sortOk:['value','date'], row:d=>dlRowHtml(d),
    head:()=>dlHead(),
    params:()=>{ const b=DL_PRICE[dhVal('dl-price')]||[0,0];
      return {type:dhVal('dl-kind'), side:dhVal('dl-side'), sort:DL.sort, asc:DL.asc?'1':'', who:dhVal('dl-who'), minq:dhVal('dl-qty'), minv:dhVal('dl-val'),
        pmin:b[0]?String(b[0]):'', pmax:b[1]?String(b[1]):'', clean:DL.clean?'1':''}; }, noun:'deals',
    hid:'same-day round trips hidden'},
  ann:{render:()=>anRenderTable(), p:'an', kind:'ann', st:()=>AN, row:a=>anRowHtml(a),
    head:()=>anHead(),
    params:()=>({cat:dhVal('an-kind'), sort:dhVal('an-sort')==='order'?'date':dhVal('an-sort')||'date', asc:AN.asc?'1':'', material:AN.material?'1':''}), noun:'announcements',
    hid:'routine filings hidden'},
  ins:{render:()=>inRenderTable(), p:'in', kind:'ins', st:()=>IN, row:t=>inRowHtml(t),
    head:'<th>Date</th><th>Company</th><th>Person</th><th>Category</th><th>Type</th><th>How</th><th class="n">Quantity</th><th class="n">Value ₹cr</th><th class="n">Holding</th>',
    params:()=>({type:dhVal('in-type'), cat:dhVal('in-cat'), mode:dhVal('in-mode'), sort:dhVal('in-sort')||'date'}), noun:'insider trades'},
};
const DH={};   /* per tab: {rows, total, offset, seq, loading} */
const dhVal=id=>((document.getElementById(id)||{}).value||'').trim();
const dhIso=d=>d.toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
const DH_FIRST_YEAR=2023;
/* the Period box and its From/To dates, put in front of a tab's day picker */
function dhInject(tab){
  const c=DH_TABS[tab], P=c.p, day=document.getElementById(P+'-date');
  if(!day || document.getElementById(P+'-period')) return;
  const yNow=new Date().getFullYear(), years=[]; for(let y=yNow;y>=DH_FIRST_YEAR;y--) years.push(y);
  const wrap=document.createElement('span'); wrap.className='dh-period';
  wrap.innerHTML=`<select class="gal-select" id="${P}-period" aria-label="Period" title="Pick a period in the last 3 years, a calendar year, or your own dates">
      <option value="" title="The nightly feed: about the last four months">Recent</option><option value="3m">Last 3 months</option><option value="6m">Last 6 months</option>
      <option value="1y">Last 1 year</option><option value="3y">Last 3 years</option>
      <optgroup label="Calendar year">${years.map(y=>`<option value="y${y}">${y}</option>`).join('')}</optgroup>
      <option value="custom">Custom dates…</option></select>
    <span class="dh-custom" id="${P}-custom" hidden><input type="date" class="gal-select" id="${P}-from" aria-label="From">
      <span class="dh-to">to</span><input type="date" class="gal-select" id="${P}-to" aria-label="To"></span>`;
  day.parentNode.insertBefore(wrap, day);
  const per=document.getElementById(P+'-period'), cu=document.getElementById(P+'-custom');
  const today=dhIso(new Date()), min=`${DH_FIRST_YEAR}-01-01`;
  ['from','to'].forEach(k=>{ const el=document.getElementById(`${P}-${k}`); el.min=min; el.max=today; el.onchange=()=>dhRender(tab,true); });
  per.onchange=()=>{
    const v=per.value; cu.hidden=v!=='custom'; day.hidden=!!v;
    if(v==='custom'){ const f=document.getElementById(P+'-from'), t=document.getElementById(P+'-to');
      if(!t.value) t.value=today; if(!f.value){ const d=new Date(); d.setMonth(d.getMonth()-1); f.value=dhIso(d); } }
    if(!v){ DH[tab]=null; dhRestoreOpts(tab); c.render(); } else dhRender(tab,true);
  };
}
/* the period in view as [from, to], or null for "Recent" */
function dhRange(tab){
  const P=DH_TABS[tab].p, v=dhVal(P+'-period'); if(!v) return null;
  const t=new Date(), to=dhIso(t), back=n=>{ const d=new Date(); d.setDate(d.getDate()-n); return dhIso(d); };
  if(v==='3m') return [back(91),to]; if(v==='6m') return [back(182),to]; if(v==='1y') return [back(365),to]; if(v==='3y') return [back(1096),to];
  if(v[0]==='y') return [`${v.slice(1)}-01-01`, `${v.slice(1)}-12-31`<to?`${v.slice(1)}-12-31`:to];
  const f=dhVal(P+'-from'), e=dhVal(P+'-to');
  if(!f||!e) return null;
  return f<=e?[f,e]:[e,f];
}
const dhActive=tab=>!!dhVal(DH_TABS[tab].p+'-period');
/* insider types and categories differ in the older NSE report: offer the history's own while a period is on */
function dhSetOpts(tab, j){
  if(tab!=='ins' || !j.types) return;
  [['in-type',j.types,'Every type'],['in-cat',j.categories,'Every category'],['in-mode',j.modes,'Any method']].forEach(([id,list,all])=>{
    const el=document.getElementById(id); if(!el || el.dataset.dh || !list) return;
    el.dataset.recent=el.innerHTML; el.dataset.dh='1'; const cur=el.value;
    el.innerHTML=`<option value="">${all}</option>`+list.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');
    el.value=list.includes(cur)?cur:'';
  });
}
function dhRestoreOpts(tab){
  if(tab!=='ins') return;
  ['in-type','in-cat','in-mode'].forEach(id=>{ const el=document.getElementById(id); if(el && el.dataset.dh){ el.innerHTML=el.dataset.recent; delete el.dataset.dh; el.value=''; } });
}
async function dhRender(tab, reset){
  const c=DH_TABS[tab], P=c.p, body=document.getElementById(P+'-body'), cnt=document.getElementById(P+'-count');
  const r=dhRange(tab);
  if(!r){ body.innerHTML='<p class="view-hint">Pick both dates.</p>'; cnt.textContent=''; return; }
  const st=DH[tab] && !reset ? DH[tab] : (DH[tab]={rows:[], total:0, offset:0, seq:0});
  const seq=++st.seq;
  if(reset){ st.rows=[]; st.offset=0; body.innerHTML='<p class="view-hint">Searching the history…</p>'; }
  const prm=new URLSearchParams({from:r[0], to:r[1], q:dhVal(P+'-q'), board:c.st().boardOnly?'1':'0', offset:String(st.offset), limit:'200'});
  Object.entries(c.params()).forEach(([k,v])=>{ if(v) prm.set(k,v); });
  let j; try{ j=await fetchJSON(`/api/disclosures/${c.kind}?${prm}`); }catch(e){ j=null; }
  if(seq!==st.seq) return;   /* a newer request replaced this one */
  if(!j){ body.innerHTML='<p class="view-hint">The history could not be loaded just now — try again in a moment.</p>'; return; }
  if(!j.available){ body.innerHTML='<p class="view-hint">The history is being set up on the server — try again in a minute.</p>'; return; }
  dhSetOpts(tab, j);
  st.rows=st.rows.concat(j.rows); st.total=j.total; st.offset=st.rows.length;
  cnt.textContent=`${fmtI(st.total)} ${c.noun} · ${mvDay(r[0])} – ${mvDay(r[1])}${st.rows.length<st.total?` · showing ${fmtI(st.rows.length)}`:''}${j.hidden?` · ${fmtI(j.hidden)} ${c.hid}`:''}`;
  document.getElementById('dl-asof').textContent=j.first?`History on file: ${mvDay(j.first)} – ${mvDay(j.last)}`:'';
  body.innerHTML = st.rows.length ? `<div class="mv-tablewrap"><table class="mv-table"><thead><tr>${typeof c.head==='function'?c.head():c.head}</tr></thead><tbody>${st.rows.map(c.row).join('')}</tbody></table></div>
      ${st.rows.length<st.total?`<div class="dh-more"><button type="button" class="btn" id="${P}-more">Load ${fmtI(Math.min(200,st.total-st.rows.length))} more</button><span class="cp-sub">${fmtI(st.total-st.rows.length)} more in this period</span></div>`:''}`
    : `<p class="view-hint">Nothing matches in this period — widen the dates or clear a filter.</p>`;
  const more=document.getElementById(P+'-more'); if(more) more.onclick=()=>{ more.disabled=true; more.textContent='Loading…'; dhRender(tab,false); };
}

/* Announcements sub-tab of the same section -- NSE's corporate filings,
   already classified server-side (app/movers/announcements.py) into how
   likely each one is to matter; scripts/run_announcements.py drops the
   flat "routine filing" bucket before it ever reaches this JSON, but
   "investor meeting" and "other disclosure" still come through, so the
   category filter here is real signal, not decoration. */
/* The page opens on what is worth reading: board companies, and filings that can move a price (weight 3+:
   results, orders, M&A, fundraises, ratings, management, capacity, legal). Investor-meeting notices and
   "other disclosure" are two thirds of the feed; they stay one click away under "Material filings only",
   and picking either category by name always shows it. */
const AN={data:null, built:false, boardOnly:true, material:true, asc:false};
/* the four columns: [sort key, label, first click sorts ascending, what the first click does] */
const AN_COLS=[['date','Filed',0,'Latest first'],['company','Company',1,'A to Z'],['category','Category',1,'A to Z'],['summary','Summary',1,'A to Z']];
const AN_KEY={company:a=>a.symbol, category:a=>a.kind||'', summary:a=>anText(a.summary||a.category).trim().toLowerCase()};
function anHead(){
  const sort=dhVal('an-sort')||'date';
  return AN_COLS.map(([k,label,asc,tip])=>{ const on=sort===k;
    return `<th><button type="button" class="in-th-sort${on?' on':''}" data-ans="${k}" title="${on?'Click to reverse the order':tip}">${label} ${on?(AN.asc?'&#9650;':'&#9660;'):'&#8597;'}</button></th>`; }).join('');
}

async function openAnnouncements(){
  const body=document.getElementById('an-body');
  if(!AN.data){
    body.innerHTML='<p class="view-hint">Loading…</p>';
    let j; try{ j=await fetchJSON('/api/announcements'); }catch(e){ j=null; }
    if(!j || !j.announcements || !j.announcements.length){ body.innerHTML='<p class="view-hint">No announcements scan has run yet. It runs automatically every night.</p>'; return; }
    AN.data=j;
  }
  if(!AN.built) anBuildControls();
  document.getElementById('dl-asof').textContent =
    `${mvDay(AN.data.from_date)} – ${mvDay(AN.data.to_date)} · ${fmtI(AN.data.count)} announcements · ${fmtI(AN.data.board_count)} on the board`;
  anRenderTable();
}

function anBuildControls(){
  AN.built=true; dhInject('ann');
  const dates=[...new Set(AN.data.announcements.map(a=>a.date))].sort().reverse();
  const dateSel=document.getElementById('an-date');
  dateSel.innerHTML='<option value="">Every day on record</option>'+
    dates.map(d=>`<option value="${d}">${esc(mvDay(d))}${d===dates[0]?' (latest)':''}</option>`).join('');
  dateSel.onchange=anRenderTable;
  let t=0;
  document.getElementById('an-q').oninput=()=>{ clearTimeout(t); t=setTimeout(anRenderTable,120); };
  document.getElementById('an-kind').onchange=anRenderTable;
  const anAsc=k=>!!(AN_COLS.find(c=>c[0]===k)||[])[2];
  document.getElementById('an-sort').onchange=e=>{ AN.asc=anAsc(e.target.value); anRenderTable(); };
  document.getElementById('an-body').addEventListener('click',e=>{ const b=e.target.closest('[data-ans]'); if(!b) return;
    const sel=document.getElementById('an-sort'), k=b.dataset.ans;
    if(sel.value===k) AN.asc=!AN.asc; else { sel.value=k; AN.asc=anAsc(k); }
    anRenderTable(); });
  const boardBtn=document.getElementById('an-board');
  boardBtn.onclick=()=>{ AN.boardOnly=!AN.boardOnly; boardBtn.classList.toggle('on',AN.boardOnly);
    boardBtn.setAttribute('aria-pressed',String(AN.boardOnly)); anRenderTable(); };
  const matBtn=document.getElementById('an-material');
  matBtn.onclick=()=>{ AN.material=!AN.material; matBtn.classList.toggle('on',AN.material);
    matBtn.setAttribute('aria-pressed',String(AN.material)); anRenderTable(); };
  document.getElementById('an-clear').onclick=()=>{
    const per=document.getElementById('an-period'); if(per && per.value){ per.value=''; per.onchange(); }
    document.getElementById('an-q').value=''; document.getElementById('an-date').value='';
    document.getElementById('an-kind').value=''; document.getElementById('an-sort').value='date'; AN.asc=false;
    AN.boardOnly=true; boardBtn.classList.add('on'); boardBtn.setAttribute('aria-pressed','true');
    AN.material=true; matBtn.classList.add('on'); matBtn.setAttribute('aria-pressed','true');
    anRenderTable();
  };
  document.getElementById('an-notify').onclick=anNotifyOpen;
  anNotifyBtn();
}

/* "Get notified": a desktop push whenever NSE publishes a filing in one of the chosen categories, for
   any listed company -- app/filing_alerts.py checks every 3 minutes in market hours, every 30 otherwise.
   Choices live in the account's prefs (ann_notify) and save as each box is ticked. */
const AN_NT={cats:null};
function anNotifyBtn(){
  const b=document.getElementById('an-notify'); if(!b) return;
  const n=((ACCT.prefs||{}).ann_notify||[]).length;
  b.innerHTML=`&#128276; Get notified${n?` <span class="tc">${n}</span>`:''}`;
  b.classList.toggle('on', n>0);
}
async function anNotifyOpen(){
  if(!ME){ smallModal('<h3>Get notified</h3><p class="view-hint">Sign in to choose filing categories to be notified about.</p>'); return; }
  openModal('<p class="view-hint">Loading…</p>');
  try{ if(!AN_NT.cats) AN_NT.cats=(await api('/api/announcements/categories')).categories||[]; }catch(e){ AN_NT.cats=[]; }
  await wpCheckStatus();
  if(WP.subscribed && WP.serverKey) anNotifyLinkBrowser();
  anNotifyRender();
}
/* This browser may have been subscribed for Alerts before signing in: tie it to the account so the
   filing alerts (addressed by user) reach it. Upsert only; it changes no broadcast setting. */
async function anNotifyLinkBrowser(){
  try{
    const reg=await navigator.serviceWorker.getRegistration('/static/sw.js');
    const sub=reg && await reg.pushManager.getSubscription();
    if(sub) await fetch('/api/webpush/subscribe',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({subscription:sub.toJSON(), board:'filings'})});
  }catch(e){}
}
function anNotifyPushRow(){
  if(!WP.supported) return '<p class="an-nt-push warn">This browser can\'t show desktop notifications.</p>';
  if(!WP.serverKey) return '<p class="an-nt-push warn">Desktop notifications aren\'t set up on this server yet.</p>';
  if(WP.subscribed) return '<p class="an-nt-push ok">&#10003; Desktop notifications are on in this browser.</p>';
  return `<p class="an-nt-push"><button class="btn" id="an-nt-enable" type="button"${WP.busy?' disabled':''}>Turn on desktop notifications</button>
    <span class="al-note-inline">needed once in each browser you want alerts in</span></p>`;
}
function anNotifyRender(){
  const sel=new Set((ACCT.prefs||{}).ann_notify||[]);
  mbody.innerHTML=`<div class="an-nt">
    <h3>Get notified</h3>
    <p class="an-nt-sub">Pick the NSE filing categories you want a desktop notification for, for every listed company. New filings are checked every 3 minutes in market hours and every 30 minutes otherwise. Each choice saves as you tick it.</p>
    <div id="an-nt-push">${anNotifyPushRow()}</div>
    <div class="an-nt-bar"><input type="search" id="an-nt-q" placeholder="Search categories…" autocomplete="off">
      <span class="an-nt-n" id="an-nt-n">${sel.size} selected</span>
      <button class="theme-back" id="an-nt-none" type="button"${sel.size?'':' hidden'}>Clear all</button></div>
    <div class="an-nt-list">${(AN_NT.cats||[]).map(c=>`<label class="an-nt-row" data-q="${esc(c.category.toLowerCase())}">
        <input type="checkbox" data-cat="${esc(c.category)}"${sel.has(c.category)?' checked':''}>
        <span>${esc(c.category)}</span><small title="Filings seen recently in this category">${fmtI(c.count)}</small></label>`).join('')
      || '<p class="view-hint">No categories yet — they appear as the first filings are seen.</p>'}</div>
    <p class="an-nt-msg" id="an-nt-msg"></p>
  </div>`;
  document.getElementById('an-nt-q').oninput=e=>{
    const q=e.target.value.trim().toLowerCase();
    mbody.querySelectorAll('.an-nt-row').forEach(r=>{ r.hidden=!!q && !r.dataset.q.includes(q); });
  };
  mbody.querySelectorAll('.an-nt-row input').forEach(cb=>cb.onchange=()=>{
    const now=new Set((ACCT.prefs||{}).ann_notify||[]);
    cb.checked ? now.add(cb.dataset.cat) : now.delete(cb.dataset.cat);
    anNotifySave([...now]);
  });
  document.getElementById('an-nt-none').onclick=()=>{
    mbody.querySelectorAll('.an-nt-row input:checked').forEach(cb=>{ cb.checked=false; });
    anNotifySave([]);
  };
  anNotifyWireEnable();
}
function anNotifyWireEnable(){
  const b=document.getElementById('an-nt-enable'); if(!b) return;
  b.onclick=async()=>{
    WP.busy=true; b.disabled=true; b.textContent='Turning on…';
    try{ await wpSubscribe('filings'); WP.subscribed=true; }
    catch(e){ const m=document.getElementById('an-nt-msg'); if(m) m.textContent=e.message||'Could not turn on notifications.'; }
    WP.busy=false;
    document.getElementById('an-nt-push').innerHTML=anNotifyPushRow();
    anNotifyWireEnable();
  };
}
async function anNotifySave(list){
  ACCT.prefs.ann_notify=list;
  const n=document.getElementById('an-nt-n'), none=document.getElementById('an-nt-none'), msg=document.getElementById('an-nt-msg');
  if(n) n.textContent=`${list.length} selected`;
  if(none) none.hidden=!list.length;
  anNotifyBtn();
  try{
    const j=await api('/api/me/settings','PATCH',{prefs:{ann_notify:list}});
    ACCT.prefs.ann_notify=(j.prefs||{}).ann_notify||list;
    if(msg) msg.textContent=list.length && !WP.subscribed ? 'Saved. Turn on desktop notifications above to receive them in this browser.' : 'Saved.';
  }catch(e){ if(msg) msg.textContent='Could not save — '+e.message; }
}

function anRows(){
  if(!AN.data) return [];
  const q=(document.getElementById('an-q')||{}).value?.trim().toLowerCase()||'';
  const dateF=(document.getElementById('an-date')||{}).value||'';
  const kind=(document.getElementById('an-kind')||{}).value||'';
  const sort=(document.getElementById('an-sort')||{}).value||'date';
  let rows=AN.data.announcements.filter(a=>{
    if(dateF && a.date!==dateF) return false;
    if(kind && a.kind!==kind) return false;
    if(AN.material && !kind && a.weight<3) return false;
    if(AN.boardOnly && !a.board_code) return false;
    if(q && !(a.symbol.toLowerCase()+' '+(a.name||'').toLowerCase()+' '+(a.summary||'').toLowerCase()).includes(q)) return false;
    return true;
  });
  const byDate=(a,b)=>b.filed_at.localeCompare(a.filed_at);
  rows=rows.slice().sort(sort==='weight' ? (a,b)=>b.weight-a.weight||byDate(a,b)
    : sort==='order' ? (a,b)=>(anOrderYr(b)??-1)-(anOrderYr(a)??-1)||byDate(a,b)
    : AN_KEY[sort] ? (a,b)=>{ const x=AN_KEY[sort](a), y=AN_KEY[sort](b), d=AN.asc?1:-1; return (x<y?-d:x>y?d:0)||byDate(a,b); }
    : AN.asc ? (a,b)=>byDate(b,a) : byDate);
  return rows;
}

function anRenderTable(){
  const body=document.getElementById('an-body'); if(!body) return;
  const matBtn=document.getElementById('an-material');
  if(dhActive('ann')) return dhRender('ann',true);
  const rows=anRows();
  document.getElementById('an-count').textContent=`${fmtI(rows.length)} of ${fmtI(AN.data.announcements.length)}`;
  body.innerHTML = rows.length ? `<div class="mv-tablewrap"><table class="mv-table"><thead><tr>
      ${anHead()}
    </tr></thead><tbody>${rows.map(anRowHtml).join('')}</tbody></table></div>`
    : `<p class="view-hint">No announcement matches — clear the search or pick another filter.</p>`;
}

/* Order size vs last full-year sales. A 24-month check (Jul 2024-Jun 2026) found size decides how hard
   the stock moves on the filing day, not what it does after -- so this explains a move, it isn't a signal. */
const AN_SIZE_TIP='Order value from the filing, as a share of the company\'s last full-year sales; for an order that runs longer than a year, also its share per year of execution. Bigger orders move the stock more on the filing day; in a 24-month check that edge was gone by the next session, so read it as context, not a buy signal.';
const AN_CHASE_TIP='The stock rose more than 8% above the market on the filing session. In a 24-month check of NSE order wins, stocks like this gave ground afterwards: median -3.3% vs the market over the next 60 sessions, and only 36% beat it.';
const anOrderYr = a => a.order_annual_pct ?? a.order_pct ?? null;
const anPct = v => fmt(v, Math.abs(v)<10?1:0);
function anOrderSize(a){
  if(a.kind!=='order win' || a.order_cr==null) return '';
  const val=`₹${a.order_cr>=100?fmtI(a.order_cr):fmt(a.order_cr,a.order_cr<10?2:1)} cr`;
  if(a.order_pct==null) return `<span class="an-size" title="${AN_SIZE_TIP}">${val}</span>`;
  const yr=anOrderYr(a), tier=yr>=15?' big':yr>=5?' mid':'';
  const per=a.order_months>12 && a.order_annual_pct!=null
    ? ` · ~${anPct(a.order_annual_pct)}%/yr over ${fmt(a.order_months,0)} mo` : '';
  return `<span class="an-size${tier}" title="${AN_SIZE_TIP}">${val} · ${anPct(a.order_pct)}% of ${esc(a.sales_fy||'')} sales${per}</span>`;
}
function anFilingMove(a){
  if(a.kind!=='order win' || a.move_pct==null) return '';
  const sign=v=>(v>0?'+':'')+fmt(v,1)+'%';
  const chase=a.move_excess>8;
  return `<span class="an-move${chase?' chase':''}"${chase?` title="${AN_CHASE_TIP}"`:''}>${chase?'⚠ ':''}Filing day ${sign(a.move_pct)} (${sign(a.move_excess)} vs market)${chase?' — don\'t chase':''}</span>`;
}

/* NSE sends some summaries with characters as HTML codes (&#2344; for Hindi text): show the characters */
const anText=t=>String(t||'').replace(/&#(\d+);/g,(m,n)=>String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi,(m,n)=>String.fromCodePoint(parseInt(n,16))).replace(/&quot;/g,'"').replace(/&amp;/g,'&');
function anRowHtml(a){
  return `<tr>
    <td>${esc(mvDay(a.date))}</td>
    <td><b class="mv-tick">${esc(a.symbol)}</b><span class="mv-name">${esc(a.name||a.symbol)}</span>${a.board_code?`<a href="#" class="mv-onboard" data-co="${ea(a.board_code)}" title="Open this company's page">On the board ›</a>`:''}</td>
    <td><span class="an-cat">${esc(a.kind)}</span>${anOrderSize(a)}${anFilingMove(a)}</td>
    <td class="an-summary">${a.url?`<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(anText(a.summary||a.category))} ↗</a>`:esc(anText(a.summary||a.category))}</td>
  </tr>`;
}

/* Insider Trading / SAST sub-tab of the same section -- promoters/directors/KMPs' own buy/sell/pledge
   transactions (scripts/run_insider_trades.py), a different SEBI regulation than bulk/block deals but
   the same "who's doing what, disclosed" shape, so it lives as a third tab here rather than its own
   section. */
const IN={data:null, built:false, boardOnly:false, prom:false, minVal:0, when:0, minDay:0, minDlv:0, minDays:0, minQty:0, ppl:0, byDate:true, oldestFirst:false, pendingQuery:null};

/* jump straight to the Insider Trading tab pre-filtered to one symbol -- used by the Alerts bell's
   insider-cluster rows ("Insider trades" button), same pattern as openDealsFor() above. */
function openInsiderTradesFor(symbol){
  IN.pendingQuery=symbol;
  setView('deals');
  const tab=document.querySelector("[data-dltab='ins']");
  if(tab) tab.click();
}

async function openInsiderTrades(){
  const body=document.getElementById('in-body');
  if(!IN.data){
    body.innerHTML='<p class="view-hint">Loading…</p>';
    let j; try{ j=await fetchJSON('/api/insider-trades'); }catch(e){ j=null; }
    if(!j || !j.trades || !j.trades.length){ body.innerHTML='<p class="view-hint">No insider trading scan has run yet. It runs automatically every night.</p>'; return; }
    IN.data=j;
  }
  if(!IN.built) inBuildControls();
  if(IN.pendingQuery!=null){
    inSetProm(false);
    document.getElementById('in-q').value=IN.pendingQuery;
    IN.pendingQuery=null;
  }
  document.getElementById('dl-asof').textContent =
    `${fmtI(IN.data.count)} insider trading disclosures · ${fmtI(IN.data.board_count)} on the board`;
  inRenderTable();
}

function inBuildControls(){
  IN.built=true; dhInject('ins');
  { const dp=document.getElementById('dl-period'); if(dp){ dp.options[0].textContent='Recent'; dp.title='Recent: the nightly feed, about four months. Or pick a period in the last 3 years, a calendar year, or your own dates'; } }
  { const per=document.getElementById('in-period'); if(per){ per.options[0].textContent='Recent'; per.title='Recent: the nightly feed, about four months. Or pick a period in the last 3 years, a calendar year, or your own dates'; } }
  const dates=[...new Set(IN.data.trades.map(t=>t.date))].sort().reverse();
  const dateSel=document.getElementById('in-date');
  dateSel.innerHTML='<option value="">Every day</option>'+
    dates.map(d=>`<option value="${d}">${esc(mvDay(d))}${d===dates[0]?' (latest)':''}</option>`).join('');
  dateSel.onchange=inRenderTable;
  const types=[...new Set(IN.data.trades.map(t=>t.transaction_type).filter(Boolean))].sort();
  document.getElementById('in-type').innerHTML='<option value="">Every type</option>'+
    types.map(t=>`<option value="${esc(t)}">${esc(t)}</option>`).join('');
  const cats=[...new Set(IN.data.trades.map(t=>t.category).filter(Boolean))].sort();
  document.getElementById('in-cat').innerHTML='<option value="">Every category</option>'+
    cats.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join('');
  /* how the shares changed hands, the commonest first: a market purchase is the promoter's own money at the
     market price; a preferential offer, a warrant conversion, an ESOP or a gift is not */
  const modeN={}; IN.data.trades.forEach(t=>{ if(t.mode) modeN[t.mode]=(modeN[t.mode]||0)+1; });
  document.getElementById('in-mode').innerHTML='<option value="">Any method</option>'+
    Object.keys(modeN).sort((a,b)=>modeN[b]-modeN[a]).map(m=>`<option value="${esc(m)}">${esc(m)}</option>`).join('');
  let t=0;
  document.getElementById('in-q').oninput=()=>{ clearTimeout(t); t=setTimeout(inRenderTable,120); };
  ['in-type','in-cat','in-mode'].forEach(id=>document.getElementById(id).onchange=inRenderTable);
  /* on the promoter summary the first choice means: back to the plain date order */
  document.getElementById('in-sort').onchange=e=>{ if(IN.prom && e.target.value==='date'){ IN.byDate=true; IN.oldestFirst=false; } inRenderTable(); };
  const boardBtn=document.getElementById('in-board');
  boardBtn.onclick=()=>{ IN.boardOnly=!IN.boardOnly; boardBtn.classList.toggle('on',IN.boardOnly);
    boardBtn.setAttribute('aria-pressed',String(IN.boardOnly)); inRenderTable(); };
  document.getElementById('in-prom').onclick=()=>{ inSetProm(!IN.prom); inRenderTable(); };
  document.getElementById('in-val').onchange=e=>{ inSetMinVal(+e.target.value); inRenderTable(); };
  document.getElementById('in-when').onchange=e=>{ inSetWhen(+e.target.value); inRenderTable(); };
  document.getElementById('in-dpct').onchange=e=>{ inSetDay(+e.target.value); inRenderTable(); };
  document.getElementById('in-odlv').onchange=e=>{ inSetDlv(+e.target.value); inRenderTable(); };
  document.getElementById('in-bdays').onchange=e=>{ inSetDays(+e.target.value); inRenderTable(); };
  document.getElementById('in-qty').onchange=e=>{ inSetQty(+e.target.value); inRenderTable(); };
  document.getElementById('in-ppl').onchange=e=>{ inSetPpl(+e.target.value); inRenderTable(); };
  /* the three-year history is filtered on the server, which has no value filter: hide the buttons there */
  const perSel=document.getElementById('in-period'); if(perSel) perSel.addEventListener('change', inValShow);
  document.getElementById('in-clear').onclick=()=>{
    const per=document.getElementById('in-period'); if(per && per.value){ per.value=''; per.onchange(); }
    document.getElementById('in-q').value=''; document.getElementById('in-date').value='';
    document.getElementById('in-type').value=''; document.getElementById('in-cat').value=''; document.getElementById('in-mode').value='';
    document.getElementById('in-sort').value='date';
    IN.boardOnly=false; boardBtn.classList.remove('on'); boardBtn.setAttribute('aria-pressed','false');
    inSetProm(false); inSetMinVal(0); inSetWhen(0); inSetDay(0); inSetDlv(0); inSetDays(0); inSetQty(0); inSetPpl(0); IN.byDate=true; IN.oldestFirst=false;
    inRenderTable();
  };
}
/* smallest value to show, in ₹ cr: per trade in the list of trades, per company in the promoter summary */
function inSetMinVal(v){
  IN.minVal=v||0;
  const el=document.getElementById('in-val'); if(el) el.value=String(IN.minVal);
}
/* promoter summary only: how recently the promoters last bought. 1 = on the newest day in the filings,
   otherwise within that many days of today */
function inSetWhen(v){
  IN.when=v||0;
  const el=document.getElementById('in-when'); if(el) el.value=String(IN.when);
}
/* promoter summary only: the smallest delivery percent (delivered over traded on the buying days) */
function inSetDay(v){
  IN.minDay=v||0;
  const el=document.getElementById('in-dpct'); if(el) el.value=String(IN.minDay);
}
/* promoter summary only: the smallest share of the delivered shares that the promoters bought */
function inSetDlv(v){
  IN.minDlv=v||0;
  const el=document.getElementById('in-odlv'); if(el) el.value=String(IN.minDlv);
}
/* promoter summary only: the fewest separate buying days (0 = the summary's own minimum) */
function inSetDays(v){
  IN.minDays=v||0;
  const el=document.getElementById('in-bdays'); if(el) el.value=String(IN.minDays);
}
/* promoter summary only: the fewest shares the promoters bought in all */
function inSetQty(v){
  IN.minQty=v||0;
  const el=document.getElementById('in-qty'); if(el) el.value=String(IN.minQty);
}
/* promoter summary only: how many different promoters bought (1 = exactly one, otherwise at least that many) */
function inSetPpl(v){
  IN.ppl=v||0;
  const el=document.getElementById('in-ppl'); if(el) el.value=String(IN.ppl);
}
function inValShow(){ const el=document.getElementById('in-val'); if(el) el.style.display=(!IN.prom && dhActive('ins'))?'none':''; }

function inRows(){
  if(!IN.data) return [];
  const q=(document.getElementById('in-q')||{}).value?.trim().toLowerCase()||'';
  const dateF=(document.getElementById('in-date')||{}).value||'';
  const type=(document.getElementById('in-type')||{}).value||'';
  const cat=(document.getElementById('in-cat')||{}).value||'';
  const mode=(document.getElementById('in-mode')||{}).value||'';
  const sort=(document.getElementById('in-sort')||{}).value||'date';
  let rows=IN.data.trades.filter(t=>{
    if(dateF && t.date!==dateF) return false;
    if(type && t.transaction_type!==type) return false;
    if(cat && t.category!==cat) return false;
    if(mode && t.mode!==mode) return false;
    if(IN.boardOnly && !t.board_code) return false;
    if(IN.minVal && !(t.value_cr>=IN.minVal)) return false;
    if(q && !(t.symbol.toLowerCase()+' '+(t.name||'').toLowerCase()+' '+(t.person||'').toLowerCase()).includes(q)) return false;
    return true;
  });
  rows=rows.slice().sort(sort==='value' ? (a,b)=>b.value_cr-a.value_cr : (a,b)=>b.date.localeCompare(a.date)||b.value_cr-a.value_cr);
  return rows;
}

function inRenderTable(){
  const body=document.getElementById('in-body'); if(!body) return;
  inValShow();
  if(IN.prom) return inRenderProm();
  if(dhActive('ins')) return dhRender('ins',true);
  const rows=inRows();
  document.getElementById('in-count').textContent=`${fmtI(rows.length)} of ${fmtI(IN.data.trades.length)}`;
  body.innerHTML = rows.length ? `<div class="mv-tablewrap"><table class="mv-table"><thead><tr>
      <th>Date</th><th>Company</th><th>Person</th><th>Category</th><th>Type</th><th>How</th><th class="n">Quantity</th><th class="n">Value ₹cr</th><th class="n">Holding</th>
    </tr></thead><tbody>${rows.map(inRowHtml).join('')}</tbody></table></div>`
    : `<p class="view-hint">No insider trading match — clear the search or pick another filter.</p>`;
}

/* ---------- Promoters buying repeatedly ----------
   One row per company whose promoters (promoter, promoter group, promoter and director, their relatives)
   bought in the open market on IN_PROM_DAYS or more separate days in the nightly feed, and did not sell
   in the open market in the same weeks. Gifts, ESOPs, transfers between promoters and pledges are not
   counted: only money put in at the market price. Listed date-wise, the latest buying first.
   A star follows a company: every insider buy or sell on it filed since the last visit is flagged, on
   the Deals menu entry, on this button and in the panel above the list (and as a browser notification
   when "In this tab" alerts are on). The feed is refreshed every evening and again overnight. */
const IN_PROM_DAYS=3;
/* A market trade against NSE's delivered quantity for that stock that day (t.dlv = [traded, delivered], from
   scripts/run_insider_trades.py). Delivery names nobody; this only shows how much of the day's real buying
   or selling the disclosed trade could account for. NSE only: a trade done on BSE is measured against the
   wrong pool, and a disclosure can carry a date a day off -- hence 'over 100%' rather than a number. */
const inDlv=t=>t.dlv && t.dlv[1]>0 && t.quantity>0 ? t.quantity/t.dlv[1]*100 : null;
/* the stock's own delivery that day: delivered shares as a percent of traded shares */
const inDayPct=t=>t.dlv && t.dlv[0]>0 ? Math.min(100, t.dlv[1]/t.dlv[0]*100) : null;
const inDayTip=(dlv,traded)=>`${fmtI(dlv)} of the ${fmtI(traded)} shares traded on NSE were taken as delivery; the rest was squared off the same day.`;
const inDlvTxt=p=>p==null?'':p>100?'over 100%':p<0.1?'under 0.1%':p.toFixed(p<10?1:0)+'%';
function inDlvTip(qty, dlv, traded){ return `${fmtI(qty)} shares against ${fmtI(dlv)} delivered${traded?` (${fmtI(traded)} traded)`:''} on NSE. Delivery names no one: this is how much of the real buying or selling the disclosed trade could be. BSE trades are not in NSE's figure.`; }
const inIsProm=t=>/promoter/i.test(t.category||'');
const IN_MON={Jan:'01',Feb:'02',Mar:'03',Apr:'04',May:'05',Jun:'06',Jul:'07',Aug:'08',Sep:'09',Oct:'10',Nov:'11',Dec:'12'};
/* when NSE published the disclosure, as a string that sorts by time */
function inStamp(t){
  const m=/^(\d{2})-(\w{3})-(\d{4}) (\d{2}:\d{2}:\d{2})/.exec(t.broadcast_at||'');
  return m && IN_MON[m[2]] ? `${m[3]}-${IN_MON[m[2]]}-${m[1]}T${m[4]}` : `${t.date||''}T00:00:00`;
}
const inShortDay=d=>mvDay(d).replace(/\s\d{4}$/,'');

/* starred companies, by NSE symbol (most are not on the board, so the board watchlist cannot hold them).
   seen: the newest disclosure already shown; from: what `seen` was when this visit began, so "New" stays put */
const INW={syms:null, seen:null, from:undefined};
function inwLoad(){
  if(INW.syms) return;
  let p=null;
  if(ME && ACCT.prefs && ACCT.prefs.insider_watch) p=ACCT.prefs.insider_watch;
  else { try{ p=JSON.parse(localStorage.getItem('dms.inwatch')||'null'); }catch(e){} }
  INW.syms=new Set((p && p.syms)||[]); INW.seen=(p && p.seen)||null;
}
function inwSave(){
  const p={syms:[...INW.syms].sort(), seen:INW.seen};
  if(ME){ ACCT.prefs.insider_watch=p; api('/api/me/settings','PATCH',{prefs:{insider_watch:p}}).catch(()=>{}); }
  else { try{ localStorage.setItem('dms.inwatch', JSON.stringify(p)); }catch(e){} }
}
const inwLatest=()=>IN.data.trades.reduce((m,t)=>{ const s=inStamp(t); return s>m?s:m; },'');
const inwIsTrade=t=>t.side==='BUY' || t.side==='SELL';
function inwTrades(sym){ return IN.data.trades.filter(t=>t.symbol===sym && inwIsTrade(t)).sort((a,b)=>inStamp(b).localeCompare(inStamp(a))); }
function inwNew(since){
  if(!IN.data || !INW.syms || !INW.syms.size || !since) return [];
  return IN.data.trades.filter(t=>INW.syms.has(t.symbol) && inwIsTrade(t) && inStamp(t)>since);
}
function inwBadge(){
  const n=inwNew(INW.seen).length;
  ['deals-badge','in-prom-new'].forEach(id=>{ const el=document.getElementById(id); if(el){ el.textContent=n?(id==='in-prom-new'?`${n} new`:String(n)):''; el.hidden=!n; } });
}
function inwToggle(sym){
  inwLoad();
  if(INW.syms.has(sym)) INW.syms.delete(sym);
  else { INW.syms.add(sym); if(!INW.seen) INW.seen=inwLatest(); }
  inwSave();
}
function inwMarkSeen(){
  if(INW.from===undefined) INW.from=INW.seen;
  const l=inwLatest();
  if(INW.syms.size && l && l!==INW.seen){ INW.seen=l; inwSave(); }
  inwBadge();
}
/* on every page load: anything new on the starred companies since the last visit? */
async function inwInit(){
  try{ await (ACCT.loaded||Promise.resolve()); }catch(e){}
  inwLoad();
  if(!INW.syms.size) return;
  if(!IN.data){
    let j; try{ j=await fetchJSON('/api/insider-trades'); }catch(e){ return; }
    if(!j || !j.trades || !j.trades.length) return;
    if(!IN.data) IN.data=j;
  }
  inwBadge();
  const fresh=inwNew(INW.seen);
  if(fresh.length && alPrefs().notify && 'Notification' in window && Notification.permission==='granted'){
    const buys=fresh.filter(t=>t.side==='BUY').length, syms=[...new Set(fresh.map(t=>t.symbol))];
    try{ new Notification('Deep Sweep: starred companies', {body:`${buys} new insider buy${buys===1?'':'s'}, ${fresh.length-buys} sell${fresh.length-buys===1?'':'s'}: ${syms.slice(0,5).join(', ')}${syms.length>5?'…':''}`, tag:'ds-inw-'+inwLatest()}); }catch(e){}
  }
}
function inwStar(sym){
  const on=INW.syms.has(sym);
  return `<button type="button" class="al-star${on?' on':''}" data-in-star="${ea(sym)}" aria-pressed="${on}" title="${on?'Stop following this company':'Follow: flag every new insider buy or sell on this company'}">${on?'&#9733;':'&#9734;'}</button>`;
}
/* the promoter check on a starred card: have the promoters (promoter, promoter group, promoter and director)
   sold at all in the period on file? A sale can sit below the four latest trades the card lists, so it is
   called out on a line of its own -- red with the count, shares, value and latest date, else a green all-clear. */
function inwPromCheck(tr){
  const p=tr.filter(inIsProm), sells=p.filter(t=>t.side==='SELL'), buys=p.filter(t=>t.side==='BUY');
  const sum=(a,k)=>a.reduce((s,t)=>s+(+t[k]||0),0), n=(c,w)=>`${fmtI(c)} ${w}${c===1?'':'s'}`;
  if(sells.length){
    const mkt=sells.filter(t=>/market/i.test(t.mode||'')).length, who=[...new Set(sells.map(t=>t.person).filter(Boolean))];
    return {sell:true, html:`<p class="in-w-check sell" title="${ea(who.join(', '))}"><b>&#9888; Promoter selling</b> ${n(sells.length,'sale')} · ${fmtI(sum(sells,'quantity'))} sh · ₹${fmt(sum(sells,'value_cr'),2)} cr · latest ${esc(inShortDay(sells[0].date))}
      · ${mkt===sells.length?'all in the market':mkt?`${mkt} in the market`:'none in the market'}${buys.length?` · also bought ${fmtI(sum(buys,'quantity'))} sh`:''}</p>`};
  }
  return {sell:false, html:`<p class="in-w-check ok"><b>&#10003; No promoter selling</b> in the last four months${buys.length?` · promoters bought ${fmtI(sum(buys,'quantity'))} sh on ${n(new Set(buys.map(t=>t.date)).size,'day')}`:''}</p>`};
}
function inwPanelHtml(){
  if(!INW.syms.size) return '';
  const since=INW.from;
  const cards=[...INW.syms].map(sym=>{
    const tr=inwTrades(sym), fresh=since?tr.filter(t=>inStamp(t)>since).length:0;
    return {sym, tr, fresh, name:(tr[0]||{}).name||sym, chk:inwPromCheck(tr)};
  }).sort((a,b)=>b.fresh-a.fresh || (b.chk.sell-a.chk.sell) || a.sym.localeCompare(b.sym));
  return `<section class="in-starred" id="in-starred"><h4>&#9733; Starred companies</h4>
    <p>Every insider buy or sell on these, checked each time the data refreshes (every evening and overnight). <b>New</b> marks what was filed since your last visit. Each card also says whether the promoters have sold.</p>
    <div class="in-w-grid">${cards.map(c=>`<div class="in-w-card${c.fresh?' fresh':''}${c.chk.sell?' psell':''}" data-in-card="${ea(c.sym)}">
      <div class="in-w-head">${inwStar(c.sym)}<b class="mv-tick">${esc(c.sym)}</b><span class="in-w-name">${esc(c.name)}</span>${c.fresh?`<span class="upd-new">${c.fresh} new</span>`:''}
        <button type="button" class="btn" data-in-prom="${ea(c.sym)}">See trades</button></div>
      ${c.chk.html}
      ${c.tr.length?`<ul>${c.tr.slice(0,Math.max(4,Math.min(c.fresh,10))).map(t=>`<li><span>${esc(inShortDay(t.date))}</span><b class="${t.side==='BUY'?'up':'dn'}">${t.side==='BUY'?'Buy':'Sell'}</b>
        <i${t.side==='SELL'&&inIsProm(t)?' class="psell"':''}>${esc(t.person||'—')} · ${esc(t.category||'—')}${t.mode?` · <u>${esc(t.mode)}</u>`:''} · ${fmtI(t.quantity)} sh · ₹${fmt(t.value_cr,2)} cr${inDlv(t)!=null?` · <span title="${ea(inDlvTip(t.quantity,t.dlv[1],t.dlv[0]))}">${inDlvTxt(inDlv(t))} of delivery</span>`:''}</i>${since && inStamp(t)>since?'<span class="upd-new">New</span>':''}</li>`).join('')}</ul>
        ${c.tr.length>4?`<small>${fmtI(c.tr.length)} trades on record in this period</small>`:''}`
        :'<small>No insider buying or selling on record in the last four months.</small>'}
    </div>`).join('')}</div></section>`;
}

function inSetProm(on){
  IN.prom=!!on;
  const b=document.getElementById('in-prom'); if(!b) return;
  b.classList.toggle('on',IN.prom); b.setAttribute('aria-pressed',String(IN.prom));
  /* the summary has more boxes than the trades list: on a narrower screen its bar takes a second line */
  const bar=document.querySelector('#dltab-ins .mv-toolbar'); if(bar) bar.classList.toggle('in-prom-bar',IN.prom);
  if(IN.prom){ const per=document.getElementById('in-period'); if(per && per.value){ per.value=''; per.onchange(); } }
  /* the day, type, category and period boxes do not apply to the summary */
  ['in-date','in-type','in-cat','in-mode'].forEach(id=>{ const el=document.getElementById(id); if(el) el.style.display=IN.prom?'none':''; });
  const per=document.querySelector('#dltab-ins .dh-period'); if(per) per.style.display=IN.prom?'none':'';
  ['in-when','in-dpct','in-odlv','in-bdays','in-qty','in-ppl'].forEach(id=>{ const el=document.getElementById(id); if(el) el.style.display=IN.prom?'':'none'; });
  /* on the summary every ordering is a click on a column heading, so the sort box makes way for the filters */
  { const el=document.getElementById('in-sort'); if(el) el.style.display=IN.prom?'none':''; }
  const so=document.getElementById('in-sort');
  if(so){
    so.options[0].textContent=IN.prom?'Latest first':'Most recent';
    let d=so.querySelector('option[value="days"]');
    if(IN.prom && !d){ d=document.createElement('option'); d.value='days'; d.textContent='Most buying days'; so.appendChild(d);
      const e=document.createElement('option'); e.value='dlv'; e.textContent='Highest of delivery'; so.appendChild(e);
      const n=document.createElement('option'); n.value='name'; n.textContent='Company A to Z'; so.appendChild(n);
      const p=document.createElement('option'); p.value='ppl'; p.textContent='Most promoters buying'; so.appendChild(p);
      const q=document.createElement('option'); q.value='qty'; q.textContent='Biggest quantity'; so.appendChild(q);
      const g=document.createElement('option'); g.value='daypct'; g.textContent='Highest delivery %'; so.appendChild(g); }
    if(!IN.prom && d){ if(['days','dlv','daypct','qty','ppl','name'].includes(so.value)) so.value='date'; d.remove(); ['dlv','daypct','qty','ppl','name'].forEach(v=>{ const e=so.querySelector(`option[value="${v}"]`); if(e) e.remove(); }); }
  }
}
function inPromRows(){
  const by={}, sold=new Set();
  IN.data.trades.forEach(t=>{
    if(!inIsProm(t)) return;
    if(t.side==='SELL' && t.mode==='Market Sale'){ sold.add(t.symbol); return; }
    if(t.side!=='BUY' || t.mode!=='Market Purchase') return;
    (by[t.symbol]=by[t.symbol]||[]).push(t);
  });
  const q=(document.getElementById('in-q')||{}).value?.trim().toLowerCase()||'';
  const out=[];
  let since='';
  if(IN.when===1) since=IN.data.trades.reduce((m,t)=>t.date>m?t.date:m,'');
  else if(IN.when){ const d=new Date(); d.setDate(d.getDate()-IN.when); since=dhIso(d); }
  Object.entries(by).forEach(([sym,list])=>{
    if(sold.has(sym)) return;
    const days=[...new Set(list.map(t=>t.date))].sort().reverse();
    if(days.length<Math.max(IN_PROM_DAYS, IN.minDays)) return;
    if(since && days[0]<since) return;
    const people={}; list.forEach(t=>{ const k=t.person||'—'; people[k]=(people[k]||0)+(t.value_cr||0); });
    const names=Object.keys(people).sort((a,b)=>people[b]-people[a]);
    const first=list[0];
    if(IN.boardOnly && !first.board_code) return;
    if(q && !(sym.toLowerCase()+' '+(first.name||'').toLowerCase()+' '+names.join(' ').toLowerCase()).includes(q)) return;
    const value=list.reduce((s,t)=>s+(t.value_cr||0),0);
    const dq={}, dd={}, dt={}; list.forEach(t=>{ if(t.dlv && t.dlv[1]>0){ dq[t.date]=(dq[t.date]||0)+(t.quantity||0); dd[t.date]=t.dlv[1]; dt[t.date]=t.dlv[0]; } });
    const dlvQty=Object.values(dq).reduce((s,v)=>s+v,0), dlvDel=Object.values(dd).reduce((s,v)=>s+v,0), dlvTr=Object.values(dt).reduce((s,v)=>s+v,0);
    if(IN.minVal && value<IN.minVal) return;
    if(IN.ppl && (IN.ppl===1 ? names.length!==1 : names.length<IN.ppl)) return;
    if(IN.minQty && list.reduce((s,t)=>s+(t.quantity||0),0)<IN.minQty) return;
    if(IN.minDlv && !(dlvDel>0 && dlvQty/dlvDel*100>=IN.minDlv)) return;
    if(IN.minDay && !(dlvTr>0 && Math.min(100,dlvDel/dlvTr*100)>=IN.minDay)) return;
    out.push({symbol:sym, name:first.name, board_code:first.board_code, days:days.length, dates:days, last:days[0],
      people:names, qty:list.reduce((s,t)=>s+(t.quantity||0),0), value, dlvQty, dlvDel, dlvDays:Object.keys(dd).length,
      dlv:dlvDel>0?dlvQty/dlvDel*100:null, dlvTr, dayPct:dlvTr>0?Math.min(100,dlvDel/dlvTr*100):null});
  });
  const sort=(document.getElementById('in-sort')||{}).value||'date';
  /* two separate choices: the Bought-on order (latest, oldest, or off) and, inside it, what to rank by.
     Picking a ranking never changes the date order. */
  const rank = sort==='value' ? (a,b)=>b.value-a.value
    : sort==='days' ? (a,b)=>b.days-a.days||b.value-a.value
    : sort==='dlv' ? (a,b)=>(b.dlv??-1)-(a.dlv??-1)||b.value-a.value
    : sort==='daypct' ? (a,b)=>(b.dayPct??-1)-(a.dayPct??-1)||b.value-a.value
    : sort==='qty' ? (a,b)=>b.qty-a.qty||b.value-a.value
    : sort==='ppl' ? (a,b)=>b.people.length-a.people.length||b.value-a.value
    : sort==='name' ? (a,b)=>a.symbol.localeCompare(b.symbol)
    : IN.byDate ? (a,b)=>b.days-a.days||b.value-a.value
    : (a,b)=>b.value-a.value;
  const date = !IN.byDate ? ()=>0 : IN.oldestFirst ? (a,b)=>a.last.localeCompare(b.last) : (a,b)=>b.last.localeCompare(a.last);
  out.sort((a,b)=>date(a,b)||rank(a,b));
  return out;
}
function inRenderProm(){
  inwLoad(); inwMarkSeen();
  const body=document.getElementById('in-body'), rows=inPromRows();
  const sort=(document.getElementById('in-sort')||{}).value||'date';
  const newest=IN.data.trades.reduce((m,t)=>t.date>m?t.date:m,'');
  document.getElementById('in-count').textContent=`${fmtI(rows.length)} compan${rows.length===1?'y':'ies'} · filings up to ${mvDay(newest)} · updated daily`;
  const perDay={}; rows.forEach(r=>{ perDay[r.last]=(perDay[r.last]||0)+1; });
  let day=null;
  const trs=rows.map(r=>{
    let head='';
    if(IN.byDate && r.last!==day){ day=r.last;
      head=`<tr class="in-prom-day"><td colspan="10">Last bought on ${esc(mvDay(day))}<span> · ${perDay[day]} compan${perDay[day]===1?'y':'ies'}</span></td></tr>`; }
    return head+`<tr class="in-prom-row">
      <td class="in-prom-star">${inwStar(r.symbol)}</td>
      <td><b class="mv-tick">${esc(r.symbol)}</b><span class="mv-name">${esc(r.name||r.symbol)}</span>${r.board_code?`<a href="#" class="mv-onboard" data-co="${ea(r.board_code)}" title="Open this company's page">On the board ›</a>`:''}</td>
      <td>${esc(r.people.slice(0,2).join(', '))}${r.people.length>2?` +${r.people.length-2} more`:''}</td>
      <td class="n"><b class="up">${r.days}</b></td>
      <td class="in-prom-dates" title="${ea(r.dates.map(d=>mvDay(d)).join(', '))}">${esc(r.dates.slice(0,4).map(inShortDay).join(', '))}${r.dates.length>4?` <span>+${r.dates.length-4} earlier</span>`:''}</td>
      <td class="n">${fmtI(r.qty)}</td><td class="n">${fmt(r.value,2)}</td>
      <td class="n in-prom-dlv"${r.dlv!=null?` title="${ea(inDlvTip(r.dlvQty,r.dlvDel)+` Over ${r.dlvDays} buying day${r.dlvDays===1?'':'s'}.`)}"`:''}>${r.dlv!=null?inDlvTxt(r.dlv):'—'}</td>
      <td class="n in-prom-day-pct"${r.dayPct!=null?` title="${ea(inDayTip(r.dlvDel,r.dlvTr)+` Over ${r.dlvDays} buying day${r.dlvDays===1?'':'s'}.`)}"`:''}>${r.dayPct!=null?r.dayPct.toFixed(0)+'%':'—'}</td>
      <td><button type="button" class="btn" data-in-prom="${ea(r.symbol)}">See trades</button></td>
    </tr>`; }).join('');
  body.innerHTML=inwPanelHtml()
    + `<p class="view-hint in-prom-note">Promoters bought in the open market on ${IN_PROM_DAYS} or more separate days and did not sell in the market in the same period. Only purchases NSE records as “Market Purchase” count: preferential allotments, warrant conversions, ESOPs, gifts, pledges and transfers between promoters do not. “Of delivery” is their buying as a share of every share delivered on NSE on those days: a high figure means the promoters were most of the real buying. “Delivery %” is how much of the stock's traded volume on those days was taken as delivery. Click the star beside a company to follow it: any new insider buy or sell on it is flagged here every day.</p>`
    + (rows.length ? `<div class="mv-tablewrap"><table class="mv-table"><thead><tr>
      <th></th><th><button type="button" class="in-th-sort${sort==='name'?' on':''}" id="in-th-name" title="${sort==='name'?'Stop sorting by company':IN.byDate?'Company A to Z, inside each date':'Company A to Z'}">Company ${sort==='name'?'&#9650;':'&#8597;'}</button></th><th><button type="button" class="in-th-sort${sort==='ppl'?' on':''}" id="in-th-ppl" title="${sort==='ppl'?'Stop sorting by the number of promoters':IN.byDate?'Most promoters buying first, inside each date':'Most promoters buying first'}">Promoters buying ${sort==='ppl'?'&#9660;':'&#8597;'}</button></th><th class="n"><button type="button" class="in-th-sort${sort==='days'?' on':''}" id="in-th-days" title="${sort==='days'?'Stop sorting by buying days':IN.byDate?'Most buying days first, inside each date':'Most buying days first'}">Buying days ${sort==='days'?'&#9660;':'&#8597;'}</button></th><th><button type="button" class="in-th-sort${IN.byDate?' on':''}" id="in-th-when" title="${!IN.byDate?'Group by the last buying date, latest first':IN.oldestFirst?'Stop grouping by date':'Oldest buying first'}">Bought on ${!IN.byDate?'&#8597;':IN.oldestFirst?'&#9650;':'&#9660;'}</button></th><th class="n"><button type="button" class="in-th-sort${sort==='qty'?' on':''}" id="in-th-qty" title="${sort==='qty'?'Stop sorting by quantity':IN.byDate?'Biggest quantity first, inside each date':'Biggest quantity first'}">Quantity ${sort==='qty'?'&#9660;':'&#8597;'}</button></th><th class="n"><button type="button" class="in-th-sort${sort==='value'?' on':''}" id="in-th-val" title="${sort==='value'?'Stop sorting by value':IN.byDate?'Biggest value first, inside each date':'Biggest value first'}">Value ₹cr ${sort==='value'?'&#9660;':'&#8597;'}</button></th><th class="n"><button type="button" class="in-th-sort${sort==='dlv'?' on':''}" id="in-th-dlv" title="The promoters' buying as a share of all shares delivered on NSE on their buying days. Click to sort${IN.byDate?' inside each date':''}.">Of delivery ${sort==='dlv'?'&#9660;':'&#8597;'}</button></th><th class="n"><button type="button" class="in-th-sort${sort==='daypct'?' on':''}" id="in-th-day" title="Shares delivered as a percent of shares traded on NSE, over the promoters' buying days. Click to sort${IN.byDate?' inside each date':''}.">Delivery % ${sort==='daypct'?'&#9660;':'&#8597;'}</button></th><th></th>
    </tr></thead><tbody>${trs}</tbody></table></div>`
    : `<p class="view-hint">No company matches — clear the search, pick a smaller value or quantity, fewer buying days, a lower delivery figure or a longer time, or turn off "Board only".</p>`);
  body.querySelectorAll('[data-in-prom]').forEach(b=>b.onclick=()=>{ inSetProm(false); document.getElementById('in-q').value=b.dataset.inProm; inRenderTable(); });
  body.querySelectorAll('[data-in-star]').forEach(b=>b.onclick=()=>{ inwToggle(b.dataset.inStar); inRenderProm(); });
  const thw=document.getElementById('in-th-when'); if(thw) thw.onclick=()=>{ /* latest first, then oldest first, then no date grouping; the ranking is left alone */
    if(!IN.byDate){ IN.byDate=true; IN.oldestFirst=false; } else if(!IN.oldestFirst) IN.oldestFirst=true; else { IN.byDate=false; IN.oldestFirst=false; }
    inRenderProm(); };
  const thp=document.getElementById('in-th-day'); if(thp) thp.onclick=()=>{ document.getElementById('in-sort').value=sort==='daypct'?'date':'daypct'; inRenderProm(); };
  const thb=document.getElementById('in-th-days'); if(thb) thb.onclick=()=>{ document.getElementById('in-sort').value=sort==='days'?'date':'days'; inRenderProm(); };
  const thq=document.getElementById('in-th-qty'); if(thq) thq.onclick=()=>{ document.getElementById('in-sort').value=sort==='qty'?'date':'qty'; inRenderProm(); };
  const thn=document.getElementById('in-th-ppl'); if(thn) thn.onclick=()=>{ document.getElementById('in-sort').value=sort==='ppl'?'date':'ppl'; inRenderProm(); };
  const thc=document.getElementById('in-th-name'); if(thc) thc.onclick=()=>{ document.getElementById('in-sort').value=sort==='name'?'date':'name'; inRenderProm(); };
  const thd=document.getElementById('in-th-dlv'); if(thd) thd.onclick=()=>{ document.getElementById('in-sort').value=sort==='dlv'?'date':'dlv'; inRenderProm(); };
  const thv=document.getElementById('in-th-val'); if(thv) thv.onclick=()=>{ document.getElementById('in-sort').value=sort==='value'?'date':'value'; inRenderProm(); };
}

function inRowHtml(t){
  const cls = t.side==='BUY' ? 'up' : t.side==='SELL' ? 'dn' : '';
  const holding = (t.pre_pct!=null && t.post_pct!=null)
    ? `${(t.pre_pct*100).toFixed(2)}% → ${(t.post_pct*100).toFixed(2)}%` : '—';
  return `<tr>
    <td>${esc(mvDay(t.date))}</td>
    <td><b class="mv-tick">${esc(t.symbol)}</b><span class="mv-name">${esc(t.name||t.symbol)}</span>${t.board_code?`<a href="#" class="mv-onboard" data-co="${ea(t.board_code)}" title="Open this company's page">On the board ›</a>`:''}</td>
    <td>${esc(t.person||'—')}</td>
    <td><span class="an-cat">${esc(t.category||'—')}</span></td>
    <td><span class="${cls}">${esc(t.transaction_type||'—')}</span></td>
    <td class="in-how">${esc(t.mode||'—')}${inDlv(t)!=null?`<small class="in-dlv" title="${ea(inDlvTip(t.quantity,t.dlv[1],t.dlv[0]))}">${inDlvTxt(inDlv(t))} of the day's delivery</small>`:''}${inDayPct(t)!=null?`<small class="in-dlv" title="${ea(inDayTip(t.dlv[1],t.dlv[0]))}">Day's delivery ${fmtI(t.dlv[1])} sh · ${inDayPct(t).toFixed(0)}% of volume</small>`:''}</td>
    <td class="n">${fmtI(t.quantity)}</td>
    <td class="n">${fmt(t.value_cr,2)}</td>
    <td class="n">${holding}</td>
  </tr>`;
}

