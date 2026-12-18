/* ---------- Overview: what is happening to the board ----------
   Panels under the stat tiles, built from data the scheduled jobs already write (deals, filings,
   movers, chart signals, research reports, IPO reports, the News Channel). Nothing here is typed
   by hand, so it is as current as those jobs. Picking a tile swaps the panels for that tile's
   company list, as before. */
const OV_URL={deals:'/api/deals', movers:'/api/movers',
              reports:'/api/reports', ipo:'/api/ipo-reports/calendar', rescal:'/api/results-calendar-in'};
const ovByCode = () => { const m={}; DATA.forEach(d=>{ m[d.code]=d; }); return m; };
const ovDay = iso => iso ? new Date(String(iso).slice(0,10)+'T00:00:00Z').toLocaleDateString('en-IN',{day:'2-digit',month:'short',timeZone:'UTC'}) : '';
const ovClip = (s,n) => { s=String(s||'').replace(/\s+/g,' ').trim(); return s.length>n ? s.slice(0,n-1).trimEnd()+'…' : s; };
function ovBoardDeals(){
  const rows=(OV.deals && OV.deals.deals)||[]; if(!rows.length) return [];
  const last=rows.reduce((m,x)=>x.date>m?x.date:m,'');
  const from=new Date(Date.parse(last+'T00:00:00Z')-6*86400000).toISOString().slice(0,10);
  return rows.filter(x=>x.board_code && x.date>=from);
}
function ovBoardMoves(){
  const moves=(OV.movers && OV.movers.snapshot && OV.movers.snapshot.moves)||[];
  return moves.filter(x=>x.board_code);
}
/* ---------- My watchlist today ----------
   The reader's own starred companies, first thing on the page: what happened to each in the last seven days
   (the same events as the feed below, /api/today) and when each reports next (the results calendar).
   Names with nothing on file are folded into one quiet line so the block stays short. */
var MW={data:null, all:false};   /* var: render() can run before this line on page load */
async function mwLoad(){ const j=await fetchJSON('/api/today?days=7').catch(()=>null); MW.data=j||{companies:[]}; renderMine(); }
function renderMine(){
  const box=document.getElementById('ov-mine'); if(!box || !MW) return;
  const by=ovByCode(), mine=[...WATCH].map(c=>by[c]).filter(Boolean);
  box.hidden=false;
  if(!mine.length){
    box.className='ov-mine mw-none';
    box.innerHTML=`<p><b>My watchlist today</b> Star a company (☆) and its filings, deals, price moves and next results date show here each day.</p><button type="button" class="btn" id="mw-browse">Browse companies →</button>`;
    document.getElementById('mw-browse').onclick=()=>setView('companies');
    return;
  }
  box.className='ov-mine';
  const evs={}; ((MW.data && MW.data.companies)||[]).forEach(c=>{ evs[c.code]=c; });
  const res={}; rcItems().forEach(i=>{ const n=rcDays(i.date); if(n>=-2 && n<=45) res[i.code]=i; });
  const items=mine.map(d=>{ const c=evs[d.code];
    return {d, rank:c?c.rank:0, ev:c?c.events.filter(e=>e.type!=='results'):[], rc:res[d.code]||null}; });
  const active=items.filter(x=>x.ev.length || x.rc)
    .sort((a,b)=>(b.ev.length?1:0)-(a.ev.length?1:0) || b.rank-a.rank || String(a.rc?a.rc.date:'9').localeCompare(String(b.rc?b.rc.date:'9')));
  const quiet=items.filter(x=>!x.ev.length && !x.rc).sort((a,b)=>a.d.name.localeCompare(b.d.name));
  const withNews=items.filter(x=>x.ev.length).length, soon=items.filter(x=>x.rc && rcDays(x.rc.date)<=14).length;
  const shown=MW.all?active:active.slice(0,4);
  const ev=e=>`<li class="td-ev"><span class="td-kind">${esc(TD_KIND[e.type]||e.type)}</span>
      <span class="td-what"><b class="${e.tone==='up'?'ov-up':e.tone==='down'?'ov-dn':''}">${esc(e.title)}</b>${e.detail?` <span>${esc(ovClip(e.detail,120))}</span>`:''}${e.url && e.url!=='-'?` <a href="${ea(e.url)}" target="_blank" rel="noopener" title="Open the filing">↗</a>`:''}</span>
      <span class="td-date">${esc(ovDay(e.date))}</span></li>`;
  const rc=i=>`<li class="td-ev mw-rc"><span class="td-kind">Results</span>
      <span class="td-what"><b>${esc(i.result)}</b> <span>${esc(rcIn(i.date))} · ${esc(rcStatusLabel(i))}</span></span>
      <span class="td-date">${esc(ovDay(i.date))}</span></li>`;
  const row=x=>`<li class="mw-row"><div class="td-co"><a href="#" data-co="${ea(x.d.code)}" class="td-name">${esc(x.d.name)}</a>
        <small>${esc(shortT(base(x.d)))}${nz(x.d.price)!==null?` · ₹${fmt(x.d.price,x.d.price<100?2:0)}`:''}</small></div>
      <ul class="td-evs">${x.ev.slice(0,2).map(ev).join('')}${x.ev.length>2?`<li class="td-ev td-moreev"><span class="td-kind"></span><span class="td-what nd">+${x.ev.length-2} more on its company page</span><span></span></li>`:''}${x.rc?rc(x.rc):''}</ul></li>`;
  const sub=!MW.data ? 'Loading…'
    : `${fmtI(mine.length)} starred · ${withNews?`${fmtI(withNews)} with something new in the last 7 days`:'nothing new in the last 7 days'}${soon?` · ${fmtI(soon)} reporting within 2 weeks`:''}`;
  box.innerHTML=`<div class="td-head"><div><h3>My watchlist today</h3><p class="cp-sub">${sub}</p></div>
      <div class="td-tools"><button type="button" class="btn" id="mw-cmp">Compare</button><button type="button" class="btn" id="mw-open">Open watchlist →</button></div></div>`
    + (shown.length ? `<ul class="td-list">${shown.map(row).join('')}</ul>` : '')
    + (active.length>4 ? `<div class="td-foot"><button type="button" class="btn" id="mw-all">${MW.all?'Show fewer':`Show all ${fmtI(active.length)}`}</button></div>` : '')
    + (quiet.length && MW.data ? `<p class="mw-quiet"><span>Quiet this week</span> ${quiet.map(x=>`<a href="#" data-co="${ea(x.d.code)}">${esc(x.d.name)}</a>`).join(' · ')}</p>` : '');
  box.querySelectorAll('[data-co]').forEach(a=>a.onclick=e=>{ e.preventDefault(); openCompanyPage(a.dataset.co); });
  document.getElementById('mw-cmp').onclick=()=>openCompare();
  document.getElementById('mw-open').onclick=()=>setView('watchlist');
  const all=document.getElementById('mw-all'); if(all) all.onclick=()=>{ MW.all=!MW.all; renderMine(); };
}
/* ---------- Today: what changed, by company ----------
   The panels below are one list per source, so a company with a filing, a deal and a price move sits in
   three of them. This is the same information folded together by company and ranked on the server
   (/api/today, app/today.py): several kinds of event on one name, heavier events and the latest day come
   first. Watchlist names are lifted to the top here, since only the browser knows the watchlist. */
var TD={data:null, days:3, all:false, mine:false, researched:true, seq:0};   /* var: render() can run before this line on page load */
const TD_KIND={results:'Results due', filing:'Filing', insider:'Insider', deal:'Deal', move:'Price', signal:'Chart'};
async function tdLoad(){
  const seq=++TD.seq, j=await fetchJSON('/api/today?days='+TD.days).catch(()=>null);
  if(seq!==TD.seq) return;
  TD.data=j||{companies:[],count:0}; renderToday();
}
function renderToday(){
  const box=document.getElementById('ov-today'); if(!box || !TD) return;
  renderMine();
  const by=ovByCode(), j=TD.data;
  const pick=`<select class="gal-select" id="td-days" aria-label="Period">${[[1,'Latest day'],[3,'Last 3 days'],[7,'Last 7 days']].map(([v,l])=>`<option value="${v}"${TD.days===v?' selected':''}>${l}</option>`).join('')}</select>`;
  const head=(sub,tools)=>`<div class="td-head"><div><h3>What changed on the board</h3><p class="cp-sub">${sub}</p></div><div class="td-tools">${tools}</div></div>`;
  if(!j){ box.innerHTML=head('Loading…',''); return; }
  let rows=(j.companies||[]).filter(c=>by[c.code]);
  /* like the Companies page: names nobody has researched yet stay one click away (watchlist names always show) */
  const unrev=rows.filter(c=>coUnreviewed(by[c.code]) && !WATCH.has(c.code)).length;
  if(TD.researched) rows=rows.filter(c=>!coUnreviewed(by[c.code]) || WATCH.has(c.code));
  const mineN=rows.filter(c=>WATCH.has(c.code)).length;
  if(TD.mine && !mineN) TD.mine=false;
  if(TD.mine) rows=rows.filter(c=>WATCH.has(c.code));
  rows=rows.slice().sort((a,b)=>(WATCH.has(b.code)?1:0)-(WATCH.has(a.code)?1:0) || b.rank-a.rank);
  const shown=TD.all?rows:rows.slice(0,10);
  const ev=e=>`<li class="td-ev td-${esc(e.type)}"><span class="td-kind">${esc(TD_KIND[e.type]||e.type)}</span>
      <span class="td-what"><b class="${e.tone==='up'?'ov-up':e.tone==='down'?'ov-dn':''}">${esc(e.title)}</b>${e.detail?` <span>${esc(ovClip(e.detail,150))}</span>`:''}${e.url?` <a href="${ea(e.url)}" target="_blank" rel="noopener" title="Open the filing">↗</a>`:''}</span>
      <span class="td-date">${esc(ovDay(e.date))}</span></li>`;
  const row=c=>{ const d=by[c.code];
    return `<li class="td-row"><div class="td-co"><a href="#" data-co="${ea(c.code)}" class="td-name">${WATCH.has(c.code)?'<span class="td-star" title="On your watchlist">★</span>':''}${esc(d.name)}</a>
        <small>${esc(shortT(base(d)))}${nz(d.final_score)!==null?` · score ${fmt(d.final_score,0)}`:''}${coUnreviewed(d)?' · not reviewed':''}</small></div>
      <ul class="td-evs">${c.events.map(ev).join('')}${c.more?`<li class="td-ev td-moreev"><span class="td-kind"></span><span class="td-what nd">+${c.more} more on its company page</span><span></span></li>`:''}</ul></li>`; };
  const span=j.as_of ? (j.from===j.as_of ? ovDay(j.as_of) : `${ovDay(j.from)} – ${ovDay(j.as_of)}`) : '';
  box.innerHTML=head(j.as_of ? `${fmtI(rows.length)} ${TD.mine?'watchlist ':''}compan${rows.length===1?'y':'ies'} with a material filing, a deal, insider dealing, a 4%+ move, a chart signal or results due · ${esc(span)}` : 'Nothing on file yet.',
      `${mineN?`<button type="button" class="btn${TD.mine?' on':''}" id="td-mine" aria-pressed="${TD.mine}">Watchlist only (${mineN})</button>`:''}
       ${unrev?`<button type="button" class="btn${TD.researched?' on':''}" id="td-res" aria-pressed="${TD.researched}" title="Leave out auto-added names nobody has researched yet">Researched only${TD.researched?` · ${unrev} hidden`:''}</button>`:''}${pick}`)
    + (shown.length ? `<ul class="td-list">${shown.map(row).join('')}</ul>` : `<p class="ov-empty">${j.as_of?'Nothing on these companies in this period.':'The feeds have not been built yet.'}</p>`)
    + (rows.length>10 ? `<div class="td-foot"><button type="button" class="btn" id="td-all">${TD.all?'Show the top 10':`Show all ${fmtI(rows.length)}`}</button></div>` : '');
  box.querySelectorAll('[data-co]').forEach(a=>a.onclick=e=>{ e.preventDefault(); openCompanyPage(a.dataset.co); });
  const days=document.getElementById('td-days'); if(days) days.onchange=()=>{ TD.days=+days.value; TD.all=false; tdLoad(); };
  const all=document.getElementById('td-all'); if(all) all.onclick=()=>{ TD.all=!TD.all; renderToday(); };
  const mine=document.getElementById('td-mine'); if(mine) mine.onclick=()=>{ TD.mine=!TD.mine; TD.all=false; renderToday(); };
  const res=document.getElementById('td-res'); if(res) res.onclick=()=>{ TD.researched=!TD.researched; TD.all=false; renderToday(); };
}

async function ovLoad(){
  tdLoad(); mwLoad();
  await Promise.all(Object.keys(OV_URL).map(k=>fetchJSON(OV_URL[k]).then(j=>{ OV[k]=j; }).catch(()=>{})));
  if(!NEWS.data){ const j=await newsFetch().catch(()=>null); if(j && j.items) NEWS.data=j; }
  renderTiles(); renderOverviewPanels();
}
function renderOverviewPanels(){
  const box=document.getElementById('ov-grid'); if(!box) return;
  renderToday();
  const by=ovByCode();
  /* deals, filings, moves and chart signals are not listed here: the feed above carries them, by company */
  const card=(title,go,goLabel,inner)=>`<div class="ov-card"><h3><span>${title}</span>${go?`<button type="button" data-ov-go="${go}">${goLabel} →</button>`:''}</h3>${inner}</div>`;
  const list=(rows,empty)=>rows.length?`<ul class="ov-list">${rows.join('')}</ul>`:`<p class="ov-empty">${empty}</p>`;
  const li=(attr,left,sub,right)=>`<li ${attr}><span><b>${left}</b>${sub?`<small>${sub}</small>`:''}</span><span class="r">${right||''}</span></li>`;
  const co=code=>`data-ov-code="${esc(code)}"`;

  const top=DATA.filter(d=>nz(d.final_score)!==null).sort((a,b)=>b.final_score-a.final_score).slice(0,6);
  const added=DATA.filter(d=>d.added_on).sort((a,b)=>String(b.added_on).localeCompare(String(a.added_on)) || (nz(b.final_score)||0)-(nz(a.final_score)||0)).slice(0,6);
  const news=((NEWS.data && NEWS.data.items)||[]).slice(0,6);
  const reps=Object.entries(OV.reports||{}).map(([code,r])=>({code,...r})).filter(r=>r.generated_at)
    .sort((a,b)=>String(b.generated_at).localeCompare(String(a.generated_at))).slice(0,5);
  const ipos=((OV.ipo && OV.ipo.issues)||[]).filter(i=>i.status==='Active' || String(i.open_date)>=new Date().toISOString().slice(0,10)).slice(0,5);
  const rcSoon=rcUpcoming().filter(i=>i.status!=='deadline' || rcDays(i.date)<=10).slice(0,6);

  box.innerHTML =
    card('Reporting soon','rescal','Results calendar',list(rcSoon.map(i=>li(co(i.code),esc(i.name),`${esc(i.result)} · ${rcStatusLabel(i)}`,`${esc(rcDayShort(i.date))}<small>${esc(rcIn(i.date))}</small>`)),OV.rescal?'No results due yet — the first notices arrive about a week before results season starts.':'Loading…'))
    + card('Top ranked','filters','All screens',list(top.map(d=>li(co(d.code),esc(d.name),esc(shortT(base(d))),fmt(d.final_score,1))),'No scored companies yet.'))
    + card('Latest headlines','news','News Channel',list(news.map(it=>li(`data-ov-link="${esc(it.link)}"`,esc(it.title),`${esc(NEWS_COUNTRY[it.country]||it.country||'')} · ${esc(it.source||'')}`,esc(newsAgo(it.published)))),NEWS.data?'No headlines yet.':'Loading…'))
    + card('New research reports','reports','All reports',list(reps.map(r=>li(`data-ov-report="${esc(r.code)}"`,esc(r.name||r.code),`${esc(r.period_label||'')} — ${esc(ovClip(r.one_line,80))}`,esc(ovDay(String(r.generated_at).slice(0,10))))),OV.reports?'No reports yet.':'Loading…'))
    + card('IPOs open or opening soon','ipor','IPO reports',list(ipos.map(i=>li('data-ov-go-row="ipor"',esc(i.company),`${esc(i.price_band||'')}${i.board?' · '+esc(i.board):''}`,`closes ${esc(ovDay(i.close_date))}`)),OV.ipo?'No open mainboard or SME issues right now.':'Loading…'))
    + card('Just added','filters','All screens',list(added.map(d=>li(co(d.code),esc(d.name),esc(shortT(base(d))),esc(ovDay(d.added_on)))),'Nothing added yet.'));

  box.querySelectorAll('[data-ov-code]').forEach(el=>{ el.onclick=()=>{ const d=by[el.dataset.ovCode]; if(d){ CURRENT=[d]; openDrawer(d); } }; });
  box.querySelectorAll('[data-ov-link]').forEach(el=>{ el.onclick=()=>window.open(el.dataset.ovLink,'_blank','noopener'); });
  box.querySelectorAll('[data-ov-report]').forEach(el=>{ el.onclick=()=>openReport(el.dataset.ovReport); });
  box.querySelectorAll('[data-ov-go-row]').forEach(el=>{ el.onclick=()=>setView(el.dataset.ovGoRow); });
  box.querySelectorAll('[data-ov-go]').forEach(el=>{ el.onclick=()=>setView(el.dataset.ovGo); });
}
renderOverviewPanels();
ovLoad();

