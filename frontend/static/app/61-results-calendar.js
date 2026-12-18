/* ---------- Results calendar ----------
   One entry per board company: its next results event, with how sure the date is -- confirmed by an NSE
   board-meeting notice, expected (the date it reported this quarter last year), or the SEBI deadline (the latest
   it can report). Written several times a day by scripts/run_results_calendar_in.py; read-only here.
   Week/Month views draw `events` instead: every NSE company with an announced results date (or only the
   board's, with their expected dates), one card per company per day, with a bell to be pushed its results. */
const RC={built:false, view:'week', anchor:0};
/* function declarations, not consts: the Overview panels call these before this block has finished running */
function rcToday(){ const n=new Date(); return Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()); }
function rcDays(iso){ return Math.round((Date.parse(iso+'T00:00:00Z')-rcToday())/86400000); }
function rcIn(iso){ const n=rcDays(iso); return n===0?'today':n===1?'tomorrow':n===-1?'yesterday':n>0?`in ${n} days`:`${-n} days ago`; }
function rcDayShort(iso){ return new Date(iso+'T00:00:00Z').toLocaleDateString('en-IN',{weekday:'short',day:'2-digit',month:'short',timeZone:'UTC'}); }
function rcDayLong(iso){ return new Date(iso+'T00:00:00Z').toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}); }
function rcStatusLabel(i){ return i.status==='confirmed' ? 'confirmed' : i.status==='expected' ? 'expected' : 'by deadline'; }
function rcItems(){ return (OV.rescal && OV.rescal.items) || []; }
function rcUpcoming(){ const rank={confirmed:0,expected:1,deadline:2}; return rcItems().filter(i=>rcDays(i.date)>=-2).sort((a,b)=>a.date.localeCompare(b.date) || rank[a.status]-rank[b.status]); }
function rcWithin(n){ return rcUpcoming().filter(i=>rcDays(i.date)<=n); }
function rcFor(d){ return rcItems().find(i=>String(i.code)===String(d.code)); }
/* the line under a company's name in its scorecard */
function rcHeadLine(d){
  const i=rcFor(d); if(!i) return '';
  const n=rcDays(i.date);
  if(i.status==='deadline' && n>75) return '';
  const cls = i.status==='confirmed' ? 'rc-conf' : i.status==='expected' ? 'rc-exp' : 'rc-dead';
  return `<div class="rc-next"><span class="rc-chip ${cls}" title="${esc(i.detail||'')}">Next results${i.status==='confirmed'?'':' (expected)'}</span> ${esc(i.result)} — <b>${esc(rcDayLong(i.date))}</b>, ${esc(rcIn(i.date))}${i.status==='deadline'?' <span class="qsrc">(latest date allowed; no date announced)</span>':''}</div>`;
}
/* how the latest reported quarter went, to set expectations for the next one */
function rcLastQuarter(code){
  const q=INTEL.res && INTEL.res.companies && INTEL.res.companies[code] && INTEL.res.companies[code].quarters;
  if(!q || !q.sales || q.sales.length<5) return null;
  const n=q.sales.length-1, a=q.sales[n], b=q.sales[n-4], p=(q.net_profit||[])[n], pb=(q.net_profit||[])[n-4];
  return {label:qLabel(q.periods[n]), sales: a!==null&&b>0 ? (a/b-1)*100 : null, profit: p!==null&&pb>0 ? (p/pb-1)*100 : null, opm:(q.opm||[])[n]};
}

async function openResCal(){
  const body=document.getElementById('rc-body');
  if(!OV.rescal){
    body.innerHTML='<p class="view-hint">Loading…</p>';
    OV.rescal = await fetchJSON('/api/results-calendar-in').catch(()=>null);
  }
  if(!OV.rescal || !((OV.rescal.items||[]).length || (OV.rescal.events||[]).length)){
    body.innerHTML='<p class="view-hint">The results calendar has not been built yet. It refreshes automatically several times a day.</p>'; return;
  }
  if(!RC.built) rcBuild();
  rcRender();
}
function rcBuild(){
  RC.built=true;
  document.getElementById('rc-window').innerHTML=[['7','Next 7 days'],['10','Next 10 days'],['14','Next 14 days'],['30','Next 30 days'],['60','Next 60 days'],['','Everything on the calendar']].map(([v,l])=>`<option value="${v}">${l}</option>`).join('');
  document.getElementById('rc-window').value='10';
  try{ RC.view=localStorage.getItem('dms.rc.view')||'week'; document.getElementById('rc-scope').value=localStorage.getItem('dms.rc.scope')||'board'; }catch(e){}
  if(!['week','month','list'].includes(RC.view)) RC.view='week';
  RC.anchor=rcToday();
  document.querySelectorAll('[data-rcv]').forEach(b=>b.onclick=()=>{ RC.view=b.dataset.rcv; try{ localStorage.setItem('dms.rc.view',RC.view); }catch(e){} rcRender(); });
  document.querySelectorAll('[data-rcn]').forEach(b=>b.onclick=()=>{
    const k=+b.dataset.rcn;
    if(!k) RC.anchor=rcToday();
    else if(RC.view==='week') RC.anchor+=k*7*86400000;
    else { const d=new Date(RC.anchor); RC.anchor=Date.UTC(d.getUTCFullYear(), d.getUTCMonth()+k, 1); }
    rcRender();
  });
  document.getElementById('rc-scope').onchange=()=>{ try{ localStorage.setItem('dms.rc.scope',document.getElementById('rc-scope').value); }catch(e){} rcRender(); };
  document.getElementById('rc-theme').innerHTML='<option value="">All themes</option>'+THEMES.map(t=>`<option value="${esc(t)}">${esc(shortT(t))}</option>`).join('');
  let t=0;
  document.getElementById('rc-q').oninput=()=>{ clearTimeout(t); t=setTimeout(rcRender,140); };
  ['rc-window','rc-status','rc-theme','rc-watch'].forEach(id=>{ document.getElementById(id).onchange=rcRender; });
  document.getElementById('rc-clear').onclick=()=>{
    document.getElementById('rc-q').value=''; document.getElementById('rc-window').value='10'; document.getElementById('rc-status').value='';
    document.getElementById('rc-theme').value=''; document.getElementById('rc-watch').checked=false; rcRender();
  };
}
function rcRender(){
  document.querySelectorAll('[data-rcv]').forEach(b=>b.classList.toggle('on', b.dataset.rcv===RC.view));
  const cal=RC.view!=='list';
  document.getElementById('rc-window').hidden=cal;
  document.getElementById('rc-scope').hidden=!cal;
  document.getElementById('rc-nav').hidden=!cal;
  if(cal) rcRenderCal(); else rcRenderList();
}
function rcRenderList(){
  const by=ovByCode(), all=rcUpcoming().filter(i=>by[i.code]);
  const q=document.getElementById('rc-q').value.trim().toLowerCase(), win=document.getElementById('rc-window').value;
  const st=document.getElementById('rc-status').value, th=document.getElementById('rc-theme').value, wl=document.getElementById('rc-watch').checked;
  const rows=all.filter(i=>{
    const d=by[i.code];
    if(win && rcDays(i.date)>+win) return false;
    if(st && i.status!==st) return false;
    if(th && base(d)!==th) return false;
    if(wl && !WATCH.has(i.code)) return false;
    return !q || (d.name+' '+d.code+' '+(d.nse_code||'')).toLowerCase().includes(q);
  });
  document.getElementById('rescal-asof').textContent = OV.rescal.fetched_at ? 'Updated '+newsAgoISO(OV.rescal.fetched_at) : '';
  const c10=all.filter(i=>rcDays(i.date)<=10).length, c30=all.filter(i=>rcDays(i.date)<=30).length, conf=all.filter(i=>i.status==='confirmed').length;
  const earliest=all.find(i=>i.status!=='deadline');
  document.getElementById('rc-summary').innerHTML =
    `<div class="earn-stat"><span>Next 10 days</span><b>${c10}</b></div><div class="earn-stat"><span>Next 30 days</span><b>${c30}</b></div>`
    + `<div class="earn-stat"><span>Dates confirmed</span><b>${conf}</b></div>`
    + (earliest ? `<div class="earn-stat"><span>First expected</span><b style="font-size:15px">${esc(rcDayShort(earliest.date))}</b></div>` : '');
  document.getElementById('rc-count').textContent=`${rows.length} compan${rows.length===1?'y':'ies'}`;
  const body=document.getElementById('rc-body');
  if(!rows.length){
    body.innerHTML = `<p class="view-hint">${win && !all.some(i=>rcDays(i.date)<=+win)
      ? `Nothing on the board is due in this window${earliest?` — the first results are expected around <b>${esc(rcDayLong(earliest.date))}</b>`:''}. Try a wider window.`
      : 'No company matches — clear the search or the filters.'}</p>`;
    return;
  }
  CURRENT=rows.map(i=>by[i.code]);
  body.innerHTML=`<div class="mv-tablewrap"><table class="mv-table"><thead><tr><th>Date</th><th>Company</th><th>Theme</th><th>Results</th><th>Date is</th><th class="n">Last quarter: sales</th><th class="n">profit</th><th class="n">Score</th></tr></thead><tbody>
    ${rows.map(i=>{
      const d=by[i.code], lq=rcLastQuarter(i.code), n=rcDays(i.date);
      const chip = i.status==='confirmed' ? '<span class="rc-chip rc-conf">Confirmed</span>'
        : i.status==='expected' ? `<span class="rc-chip rc-exp" title="${esc(i.detail||'')}">Expected · ${i.last_year?'last year '+esc(rcDayShort(i.last_year)):'from history'}</span>`
        : `<span class="rc-chip rc-dead" title="${esc(i.detail||'')}">SEBI deadline</span>`;
      return `<tr data-rc-code="${esc(i.code)}" style="cursor:pointer">
        <td><b>${esc(rcDayShort(i.date))}</b> <span class="rc-in ${n<=3?'rc-soon':''}">${esc(rcIn(i.date))}</span></td>
        <td><b>${esc(d.name)}</b><small>${esc(d.code)}${d.nse_code&&d.nse_code!==d.code?' · '+esc(d.nse_code):''}</small></td>
        <td>${esc(shortT(base(d)))}</td><td>${esc(i.result)}</td><td>${chip}${i.url?` <a href="${esc(i.url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">notice ↗</a>`:''}</td>
        <td class="n">${lq?`${yoyTxt(lq.sales)} <small>${esc(lq.label)}</small>`:'—'}</td><td class="n">${lq?yoyTxt(lq.profit):'—'}</td>
        <td class="n">${fmt(d.final_score,1)}</td></tr>`; }).join('')}
    </tbody></table></div>
    <p class="caveat" style="margin-top:8px"><b>Confirmed</b> = the company has notified NSE of a board meeting to approve results. <b>Expected</b> = no notice yet; last year's date, moved to the same weekday — companies keep a steady calendar but it can move. <b>SEBI deadline</b> = no announced date and no history; the latest it can report (45 days after quarter-end). "Last quarter" is the year-on-year change in the latest reported quarter.</p>`;
  body.querySelectorAll('[data-rc-code]').forEach(tr=>tr.onclick=()=>{ const d=by[tr.dataset.rcCode]; if(d) openDrawer(d); });
}

/* Week (Mon-Sun) or Month grid of `events`. Dates are handled as UTC midnights of the IST calendar date. */
const RC_DAY=86400000;
function rcISO(ms){ return new Date(ms).toISOString().slice(0,10); }
function rcMonday(ms){ return ms-((new Date(ms).getUTCDay()+6)%7)*RC_DAY; }
function rcEvents(){
  const by=ovByCode(), scope=document.getElementById('rc-scope').value;
  const q=document.getElementById('rc-q').value.trim().toLowerCase(), st=document.getElementById('rc-status').value;
  const th=document.getElementById('rc-theme').value, wl=document.getElementById('rc-watch').checked;
  return ((OV.rescal && OV.rescal.events) || []).filter(e=>{
    const d=e.code ? by[e.code] : null;
    if(scope!=='all' && !d) return false;
    if(st && e.status!==st) return false;
    if(th && (!d || base(d)!==th)) return false;
    if(wl && !(e.code && WATCH.has(e.code))) return false;
    return !q || ((e.name||'')+' '+e.symbol+' '+(e.code||'')).toLowerCase().includes(q);
  });
}
function rcBellable(e){ return !!e.symbol && !/^\d+$/.test(e.symbol); }
function rcCard(e){
  const on=((ACCT.prefs||{}).rc_notify||[]).includes(e.symbol);
  const badge = e.results_url ? `<a class="rc-chip rc-out" href="${esc(e.results_url)}" target="_blank" rel="noopener" title="Results filed ${esc(e.results_at||'')}">Results out ↗</a>`
    : e.status==='confirmed' ? `<span class="rc-chip rc-conf">Confirmed</span>`
    : `<span class="rc-chip rc-exp" title="${e.last_year?'Reported on '+esc(rcDayShort(e.last_year))+' last year':'From last year'}">Expected</span>`;
  return `<div class="rc-card${e.board?' rc-onboard':''}" data-rce="${esc(e.symbol)}|${esc(e.date)}" tabindex="0">
    <div class="rc-card-top"><b>${esc(e.symbol)}</b>${rcBellable(e)?`<button type="button" class="rc-bell${on?' on':''}" data-rcb="${esc(e.symbol)}" title="${on?'Notifying you when its results are filed — click to stop':'Notify me when its results are filed'}" aria-pressed="${on}">&#128276;</button>`:''}</div>
    <div class="rc-card-name" title="${esc(e.name||'')}">${esc(e.name||'')}</div>
    <div class="rc-card-meta">${esc(e.result||'Results')}</div>${badge}</div>`;
}
function rcRenderCal(){
  const evs=rcEvents(), today=rcToday(), week=RC.view==='week';
  let start, end, label;
  if(week){ start=rcMonday(RC.anchor); end=start+6*RC_DAY;
    label=`${rcDayLong(rcISO(start)).replace(/ \d{4}$/,'')} – ${rcDayLong(rcISO(end))}`; }
  else { const d=new Date(RC.anchor), m0=Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1), m1=Date.UTC(d.getUTCFullYear(), d.getUTCMonth()+1, 0);
    start=rcMonday(m0); end=rcMonday(m1)+6*RC_DAY; RC.month=d.getUTCMonth();
    label=new Date(m0).toLocaleDateString('en-IN',{month:'long',year:'numeric',timeZone:'UTC'}); }
  document.getElementById('rc-range').textContent=label;
  const byDay={};
  evs.forEach(e=>{ (byDay[e.date]=byDay[e.date]||[]).push(e); });
  const rank=e=>e.results_url?0:e.status==='confirmed'?1:2;   /* what's certain first */
  Object.values(byDay).forEach(l=>l.sort((x,y)=>rank(x)-rank(y)));
  const lo=rcISO(start), hi=rcISO(end), inView=evs.filter(e=>e.date>=lo && e.date<=hi);
  let busy=null; Object.entries(byDay).forEach(([k,v])=>{ if(k>=lo && k<=hi && (!busy || v.length>busy[1])) busy=[k,v.length]; });
  document.getElementById('rescal-asof').textContent = OV.rescal.fetched_at ? 'Updated '+newsAgoISO(OV.rescal.fetched_at) : '';
  document.getElementById('rc-summary').innerHTML =
    `<div class="earn-stat"><span>Events in view</span><b>${inView.length}</b></div>`
    + `<div class="earn-stat"><span>Confirmed</span><b>${inView.filter(e=>e.status==='confirmed').length}</b></div>`
    + `<div class="earn-stat"><span>Today</span><b>${(byDay[rcISO(today)]||[]).length}</b></div>`
    + (busy ? `<div class="earn-stat"><span>Busiest day</span><b style="font-size:15px">${esc(rcDayShort(busy[0]))} · ${busy[1]}</b></div>` : '');
  document.getElementById('rc-count').textContent='';
  const body=document.getElementById('rc-body');
  if(document.getElementById('rc-status').value==='deadline'){
    body.innerHTML='<p class="view-hint">SEBI-deadline placeholders aren\'t announced dates, so they are only in the List view.</p>'; return;
  }
  const MAXC=week?Infinity:3, cells=[];
  for(let t=start; t<=end; t+=RC_DAY){
    const iso=rcISO(t), list=byDay[iso]||[], d=new Date(t);
    const out=!week && d.getUTCMonth()!==RC.month;
    cells.push(`<div class="rc-day${t===today?' rc-today':''}${out?' rc-out-month':''}${t<today?' rc-past':''}">
      <div class="rc-day-h"><span>${d.toLocaleDateString('en-IN',{weekday:'short',timeZone:'UTC'})}</span><b>${d.getUTCDate()}</b>${list.length?`<small>${list.length}</small>`:''}</div>
      ${list.slice(0,MAXC).map(rcCard).join('')}
      ${list.length>MAXC?`<button type="button" class="rc-more" data-rcday="${iso}">+${list.length-MAXC} more</button>`:''}</div>`);
  }
  const boardOnly=document.getElementById('rc-scope').value!=='all';
  body.innerHTML=`<div class="rc-grid ${week?'rc-week':'rc-month'}">${cells.join('')}</div>
    ${!inView.length?`<p class="view-hint" style="margin-top:10px">Nothing in this ${week?'week':'month'}${boardOnly?' for board companies — switch to <b>All listed companies</b>, or':' —'} move forward with &#8250;.</p>`:''}
    <p class="caveat" style="margin-top:8px"><b>Confirmed</b> = the company has notified NSE of a board meeting to approve results. <b>Expected</b> = a board company with no notice yet, on last year's date. <b>Results out</b> = the results filing is in (checked several times a day). &#128276; sends a desktop notification the moment that company files its results.</p>`;
  const byKey={}; evs.forEach(e=>byKey[e.symbol+'|'+e.date]=e);
  const by=ovByCode();
  body.querySelectorAll('[data-rce]').forEach(c=>c.onclick=ev=>{
    if(ev.target.closest('a,button')) return;
    const e=byKey[c.dataset.rce]; if(!e) return;
    if(e.code && by[e.code]) openDrawer(by[e.code]);
    else if(e.results_url || e.url) window.open(e.results_url || e.url, '_blank', 'noopener');
  });
  body.querySelectorAll('[data-rcb]').forEach(b=>b.onclick=()=>rcBell(b.dataset.rcb, b));
  body.querySelectorAll('[data-rcday]').forEach(b=>b.onclick=()=>{ RC.view='week'; RC.anchor=Date.parse(b.dataset.rcday+'T00:00:00Z'); rcRender(); });
}
/* The bell: adds the symbol to the account's rc_notify; app/filing_alerts.py pushes its next results filing.
   The first bell also turns on desktop notifications in this browser (the click is the needed gesture). */
async function rcBell(sym, btn){
  if(!ME){ smallModal('<h3>Results alerts</h3><p class="view-hint">Sign in to be notified when a company files its results.</p>'); return; }
  const now=new Set((ACCT.prefs||{}).rc_notify||[]);
  const adding=!now.has(sym);
  adding ? now.add(sym) : now.delete(sym);
  ACCT.prefs.rc_notify=[...now];
  document.querySelectorAll(`[data-rcb="${CSS.escape(sym)}"]`).forEach(b=>{
    b.classList.toggle('on',adding); b.setAttribute('aria-pressed',adding);
    b.title = adding ? 'Notifying you when its results are filed — click to stop' : 'Notify me when its results are filed';
  });
  if(adding){
    await wpCheckStatus();
    if(WP.supported && WP.serverKey){
      try{ if(!WP.subscribed){ await wpSubscribe('filings'); WP.subscribed=true; } else anNotifyLinkBrowser(); }
      catch(e){ smallModal(`<h3>Results alerts</h3><p class="view-hint">Saved, but desktop notifications couldn't be turned on: ${esc(e.message||'')}</p>`); }
    }
  }
  try{ const j=await api('/api/me/settings','PATCH',{prefs:{rc_notify:ACCT.prefs.rc_notify}}); ACCT.prefs.rc_notify=(j.prefs||{}).rc_notify||ACCT.prefs.rc_notify; }
  catch(e){ smallModal(`<h3>Results alerts</h3><p class="view-hint">Could not save — ${esc(e.message||'')}</p>`); }
}

ACCT.loaded=initUserMenu();
watchSync();

/* Clicking a desktop notification for a single new item (webpush.alert_target() on the server) lands
   here with an al= param on the hash: al=deals:<symbol> / al=insiders:<symbol> jump straight to that
   cluster's tab pre-filtered, al=stock:<code> opens that company's own drawer, al=modal (several new
   items at once, no single one to point at) just opens the Alerts panel. Two ways this can arrive:
   - a fresh tab: boot() is about to call setView/render below, which call syncURL() and would silently
     drop this unrecognised param -- so it is read and stripped from the hash FIRST, saved, and acted on
     later once DATA/alertsInit are ready.
   - an already-open tab the service worker steers here (sw.js's client.navigate(url)) to the same
     origin+path with just the hash different -- browsers treat that as a same-document navigation, no
     reload, so boot() never runs again; only a 'hashchange' event fires, caught by the listener below,
     which reads+strips+acts in one go since there is no later syncURL() call racing it this time. */
function alAct(al){
  if(al==='modal'){ openAlerts(); return; }
  const [kind,val]=al.split(':');
  if(kind==='deals' && val) openDealsFor(val);
  else if(kind==='insiders' && val) openInsiderTradesFor(val);
  else if(kind==='stock' && val){
    const byCode={}; DATA.forEach(d=>byCode[d.code]=d);
    if(byCode[val]) openDrawer(byCode[val]); else openAlerts();
  }
}
function trStripHash(){
  const p=new URLSearchParams(location.hash.replace(/^#/,''));
  const tr=p.get('tr'); if(!tr) return null;
  p.delete('tr');
  try{ history.replaceState(null,'',location.pathname+location.search+(p.toString()?'#'+p.toString():'')); }catch(e){}
  return tr;
}
const DEEP_LINK_TR=trStripHash();
if(DEEP_LINK_TR){ const [c,ym]=DEEP_LINK_TR.split(':'); setTimeout(()=>openTranscript(c, ym), 0); }
function alStripHash(){
  const p=new URLSearchParams(location.hash.replace(/^#/,''));
  const al=p.get('al');
  if(!al) return null;
  p.delete('al');
  try{ history.replaceState(null,'',location.pathname+location.search+(p.toString()?'#'+p.toString():'')); }catch(e){}
  return al;
}
const DEEP_LINK_AL=alStripHash();
window.addEventListener('hashchange', ()=>{
  const al=alStripHash(); if(al) alAct(al);
  /* a pasted company-page link while the dashboard is already open */
  { const hp=new URLSearchParams(location.hash.replace(/^#/,''));
    if(hp.get('v')==='company' && hp.get('c') && (VIEW!=='company' || hp.get('c')!==CO.code)) openCompanyPage(hp.get('c'), CO_TABS.some(t=>t[0]===hp.get('ct')) ? hp.get('ct') : 'overview'); }
  /* a filing-alert click while the dashboard is already open only changes the hash */
  if(new URLSearchParams(location.hash.replace(/^#/,'')).get('dt')==='ann'){ DL.pendingTab='ann'; setView('deals',{nav:'deals-link'}); }
});

