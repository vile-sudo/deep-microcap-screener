/* ==================================================================
   News Channel — China/India/USA/Japan/South Korea/Taiwan news for the
   sectors each one dominates globally (see backend/app/news_channel.py:
   the server re-fetches every 5 minutes). A flat feed; every filter here
   runs client-side against it, and the page re-polls the server while open. */
const NEWS_COUNTRY={cn:'China', in:'India', us:'USA', jp:'Japan', kr:'South Korea', tw:'Taiwan'};
const NEWS={data:null, loading:null, built:false, seen:undefined, view:'', arch:{}, days:[]};

function newsFetch(){
  NEWS.loading = NEWS.loading || fetchJSON('/api/news-channel').catch(()=>null);
  return NEWS.loading;
}

/* The nav badge is this feature's "alert": every item newer than the last
   time News Channel was opened counts as unseen, the same "seen up to a
   timestamp" idea the Alerts bell uses (AL.seen below), just kept as its
   own cursor rather than folded into that bell -- this feed runs on its
   own schedule and isn't the per-stock price signal that bell is for. */
function newsSeen(){
  if(NEWS.seen===undefined){ try{ NEWS.seen=localStorage.getItem('dms.news.seen'); }catch(e){ NEWS.seen=null; } }
  return NEWS.seen;
}
function newsMarkSeen(){
  const items=(NEWS.data && NEWS.data.items) || []; if(!items.length) return;
  const latest=items.reduce((m,it)=>(it.published||'')>m?(it.published||''):m, '');
  if(!latest || latest===NEWS.seen) return;
  NEWS.seen=latest;
  try{ localStorage.setItem('dms.news.seen', latest); }catch(e){}
  newsBadgeUpdate();
}
function newsBadgeUpdate(){
  const badge=document.getElementById('news-badge'); if(!badge) return;
  const items=(NEWS.data && NEWS.data.items) || [];
  const seen=newsSeen();
  /* never opened before: everything counts as new, the same way a brand
     new Alerts bell would rather than silently starting caught up */
  const unseen=seen==null ? items.length : items.filter(it=>(it.published||'')>seen).length;
  badge.textContent=unseen>99?'99+':unseen||'';
  badge.hidden=!unseen;
  const secDot=document.getElementById('sec-today-dot'); if(secDot) secDot.hidden=!unseen;
}
/* Fetched once as soon as the app loads, not only when the page is opened,
   the same way gallery-count and wcount are populated before their pages
   are ever visited -- otherwise the badge could never show up unvisited. */
newsFetch().then(j=>{ if(j && j.items){ NEWS.data=j; newsBadgeUpdate(); } });

async function openNews(){
  const body=document.getElementById('news-body');
  if(!NEWS.data){
    body.innerHTML='<p class="view-hint">Loading…</p>';
    const j=await newsFetch();
    if(!j || !j.items){ body.innerHTML='<p class="view-hint">No news fetched yet. It runs automatically every 5 minutes.</p>'; return; }
    NEWS.data=j;
  }
  if(!NEWS.built) newsBuildControls();
  newsRender();
  newsMarkSeen();
}

function newsBuildControls(){
  NEWS.built=true;
  const items=NEWS.data.items||[];
  const cc=document.getElementById('news-country'), sc=document.getElementById('news-sector');
  const byCountry={}, bySector={};
  items.forEach(it=>{
    byCountry[it.country]=(byCountry[it.country]||0)+1;
    (it.sectors||[]).forEach(s=>{ bySector[s]=(bySector[s]||0)+1; });
  });
  /* The page opens on India's own news plus any story, from anywhere, tagged as price-moving -- about a
     third of the feed. "All countries" is the whole feed as before; a keyword search always looks at all of it. */
  cc.innerHTML=`<option value="">India + price-moving (${fmtI(items.filter(it=>it.country==='in'||it.price_move).length)})</option><option value="all">All countries (${fmtI(items.length)})</option>`
    + Object.entries(NEWS_COUNTRY).map(([k,l])=>`<option value="${k}">${esc(l)} (${byCountry[k]||0})</option>`).join('');
  sc.innerHTML='<option value="">All sectors</option>'
    + Object.entries(bySector).sort((a,b)=>b[1]-a[1]).map(([s,n])=>`<option value="${esc(s)}">${esc(s)} (${n})</option>`).join('');
  [cc,sc].forEach(el=>el.onchange=newsRender);
  document.getElementById('news-pm').onchange=newsRender;
  /* keyword search: filters as you type, and the Search button / Enter run it at once */
  const nq=document.getElementById('news-q');
  let nqTimer=0;
  nq.oninput=()=>{ clearTimeout(nqTimer); nqTimer=setTimeout(newsRender,140); };
  nq.onkeydown=e=>{ if(e.key==='Enter'){ clearTimeout(nqTimer); newsRender(); } if(e.key==='Escape'){ nq.value=''; newsRender(); } };
  document.getElementById('news-search').onclick=()=>{ clearTimeout(nqTimer); newsRender(); nq.focus(); };
  document.getElementById('news-clear').onclick=()=>{
    cc.value=''; sc.value=''; nq.value=''; document.getElementById('news-pm').checked=false;
    document.getElementById('news-date').value=''; newsPickView('');
  };
  document.getElementById('news-reload').onclick=newsReload;
  document.getElementById('news-date').onchange=e=>newsPickView(e.target.value);
  newsLoadDays();
}

/* While the News page is on screen, quietly re-pull every 3 minutes so new
   items appear without a reload (only re-renders when the server's as_of
   actually moved, so an open filter or scroll position isn't disturbed for
   nothing). */
setInterval(async ()=>{
  const body=document.getElementById('news-body');
  if(!NEWS.built || document.hidden || !body || !body.offsetParent) return;
  const j=await fetchJSON('/api/news-channel').catch(()=>null);
  if(!j || !j.items || (NEWS.data && j.as_of===NEWS.data.as_of)) return;
  NEWS.loading=Promise.resolve(j); NEWS.data=j;
  newsRender(); newsMarkSeen();
}, 180000);

/* Pulls whatever the server currently has, for every reader -- not the
   admin-only "Refresh now" below, which kicks off a brand new fetch from
   Google News/newsdata.io. newsFetch() caches its promise for the life of
   the page (openNews() only ever calls it once), so with the feed now
   updating server-side every 5 minutes there was otherwise no way to see
   newer items short of a full page reload. */
async function newsReload(){
  const btn=document.getElementById('news-reload');
  if(btn && btn.disabled) return;
  if(btn){ btn.disabled=true; btn.textContent='Reloading…'; }
  const j=await fetchJSON('/api/news-channel').catch(()=>null);
  NEWS.loading=Promise.resolve(j);
  if(j && j.items){ NEWS.data=j; newsBadgeUpdate(); }
  newsRender();
  newsMarkSeen();
  if(btn){ btn.disabled=false; btn.innerHTML='&#8635; Reload'; }
}

/* the live 48-hour feed, or the archived day / last-7 / last-30 the date menu picked */
function newsItems(){
  if(NEWS.view==='') return (NEWS.data && NEWS.data.items) || [];
  return NEWS.arch[NEWS.view] || [];
}
const NEWS_IST={timeZone:'Asia/Kolkata'};
const newsTs = pub => Date.parse(String(pub||'').replace(' ','T')+'Z');
/* '25 Sep 2026, 12:01 pm' in India time, from the feed's UTC timestamp */
function newsDateFull(pub){
  const t=newsTs(pub); if(isNaN(t)) return '';
  return new Date(t).toLocaleString('en-IN',{...NEWS_IST, day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit', hour12:true});
}
function newsDayHead(pub){
  const t=newsTs(pub); if(isNaN(t)) return '';
  return new Date(t).toLocaleDateString('en-IN',{...NEWS_IST, weekday:'short', day:'2-digit', month:'short', year:'numeric'});
}
async function newsPickView(v){
  NEWS.view=v;
  const body=document.getElementById('news-body');
  if(v && !NEWS.arch[v]){
    if(body) body.innerHTML='<p class="view-hint">Loading the archive…</p>';
    const url = v==='d7' ? '/api/news-channel/archive?days=7' : v==='d30' ? '/api/news-channel/archive?days=30' : '/api/news-channel/archive/'+encodeURIComponent(v);
    const j=await fetchJSON(url).catch(()=>null);
    if(NEWS.view!==v) return;   /* the reader moved on while it loaded */
    NEWS.arch[v]=(j && j.items) || [];
  }
  newsRender();
}
async function newsLoadDays(){
  const sel=document.getElementById('news-date');
  const j=await fetchJSON('/api/news-channel/dates').catch(()=>null);
  NEWS.days=(j && j.days) || [];
  const dayLabel=d=>new Date(d.date+'T12:00:00Z').toLocaleDateString('en-IN',{timeZone:'UTC', weekday:'short', day:'2-digit', month:'short', year:'numeric'});
  sel.innerHTML='<option value="">Live — last 48 hours</option>'
    + (NEWS.days.length>1 ? '<option value="d7">Last 7 days</option><option value="d30">Last 30 days</option>' : '')
    + NEWS.days.map(d=>`<option value="${esc(d.date)}">${esc(dayLabel(d))} (${fmtI(d.count)})</option>`).join('');
  sel.value=NEWS.view;
}

function newsRows(){
  const items=newsItems();
  const country=(document.getElementById('news-country')||{}).value||'';
  const sector=(document.getElementById('news-sector')||{}).value||'';
  const pmOnly=(document.getElementById('news-pm')||{}).checked;
  /* every word typed must appear somewhere in the headline, source, sector tags or country */
  const words=(((document.getElementById('news-q')||{}).value)||'').toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter(it=>{
    if(!country && !words.length && !(it.country==='in' || it.price_move)) return false;
    if(country && country!=='all' && it.country!==country) return false;
    if(sector && !(it.sectors||[]).includes(sector)) return false;
    if(pmOnly && !it.price_move) return false;
    if(words.length){
      const hay=(it.title+' '+(it.source||'')+' '+(it.sectors||[]).join(' ')+' '+(NEWS_COUNTRY[it.country]||it.country||'')).toLowerCase();
      if(!words.every(w=>hay.includes(w))) return false;
    }
    return true;
  });
}

function newsAgoISO(iso){
  const t=Date.parse(iso);
  if(isNaN(t)) return '';
  const mins=Math.max(0,Math.round((Date.now()-t)/60000));
  if(mins<60) return mins+'m ago';
  const hrs=Math.round(mins/60);
  if(hrs<48) return hrs+'h ago';
  return Math.round(hrs/24)+'d ago';
}
const newsAgo = pub => pub ? newsAgoISO(pub.replace(' ','T')+'Z') : '';

function newsItemHtml(it){
  return `<article class="news-item">
    <a class="news-title" href="${esc(it.link)}" target="_blank" rel="noopener">${esc(it.title)}</a>
    <div class="news-meta">
      <span class="news-date" title="India time">${esc(newsDateFull(it.published))}</span>
      <span class="news-tag news-country-tag">${esc(NEWS_COUNTRY[it.country]||it.country)}</span>
      ${(it.sectors||[]).map(s=>`<span class="news-tag news-sector-tag">${esc(s)}</span>`).join('')}
      ${it.price_move?'<span class="news-tag news-move-tag">Price move</span>':''}
      <span>${esc(it.source||'')}</span><span>${esc(newsAgo(it.published))}</span>
    </div>
  </article>`;
}

function newsRender(){
  const body=document.getElementById('news-body');
  const rows=newsRows();
  const all=newsItems();
  const viewLabel = NEWS.view==='' ? '' : NEWS.view==='d7' ? ' · last 7 days' : NEWS.view==='d30' ? ' · last 30 days' : ' · archive';
  document.getElementById('news-count').textContent=`${fmtI(rows.length)} of ${fmtI(all.length)}${viewLabel}`;
  document.getElementById('news-asof').textContent = NEWS.data.as_of ? 'Last fetched: '+newsAgoISO(NEWS.data.as_of) : '';
  /* a heading each time the (India) day changes, so a long list reads as days */
  let lastDay='';
  const listHtml=rows.map(it=>{
    const day=newsDayHead(it.published), head=day && day!==lastDay ? `<div class="news-day">${esc(day)}</div>` : '';
    lastDay=day||lastDay;
    return head+newsItemHtml(it);
  }).join('');
  body.innerHTML = rows.length ? `<div class="news-list">${listHtml}</div>`
    + (ME&&ME.is_admin?`<div class="mv-admin"><button type="button" class="btn" id="news-refresh">Refresh now</button><span class="mv-refresh-msg" id="news-refresh-msg"></span></div>`:'')
    : (NEWS.view!=='' && !all.length ? '<p class="view-hint">Nothing was archived for that period. The archive started on the day this feature went live and grows by a day at a time, up to 90 days.</p>' : '<p class="view-hint">No news matches — try a different keyword, clear the filters, or wait for the next scheduled fetch.</p>');
  const btn=document.getElementById('news-refresh');
  if(btn) newsWireRefresh();
}

function newsWireRefresh(){
  const btn=document.getElementById('news-refresh'), msg=document.getElementById('news-refresh-msg');
  if(!btn) return;
  let countdown=null;
  const disable=secs=>{
    if(countdown) clearInterval(countdown);
    btn.disabled=true; let left=secs;
    const tick=()=>{ const m=Math.floor(left/60), s=left%60; btn.textContent=`Refresh now (${m}:${String(s).padStart(2,'0')})`;
      if(left<=0){ clearInterval(countdown); countdown=null; btn.disabled=false; btn.textContent='Refresh now'; } left--; };
    tick(); countdown=setInterval(tick,1000);
  };
  btn.onclick=async()=>{
    btn.disabled=true; msg.textContent='Starting…';
    try{
      const r=await fetch('/api/admin/news-channel/run-now',{method:'POST',credentials:'same-origin'});
      const j=await r.json().catch(()=>({}));
      if(!r.ok) throw new Error(j.detail||('HTTP '+r.status));
      msg.textContent='Queued — takes a minute or two. Reopen this page shortly to see it.';
      disable(j.cooldown_seconds||900);
    }catch(err){ msg.textContent=err.message; btn.disabled=false; }
  };
}

