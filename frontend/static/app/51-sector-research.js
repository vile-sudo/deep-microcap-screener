/* ================================================================
   Sector Research: what is happening in a sector around the world and in
   India, and what it means for Indian listed companies. Every figure is
   cited to its source (official statistics, research houses, company
   disclosures, news); company numbers refresh daily from screener.in.
   ================================================================ */
const SC={index:null, loading:null, slug:null, edition:null, cache:new Map()};
const SC_BUCKET={producer:['Producers (E&P)','Find and pump oil & gas'], services:['Oilfield services & drilling','Rigs, vessels, seismic, well services'],
  equipment:['Equipment, pipes & engineering','Pipes, tubulars, engineering for upstream'], gas_chain:['Gas value chain','Gas transmission, LNG, city gas'],
  downstream:['Refiners & fuel retailers','Buy crude, sell fuels'], other:['Other','']};
const SC_KIND={primary:'Official statistics & regulators', company:'Company disclosures', research:'Research houses & analysts', news:'News & media', other:'Other sources'};
const scIcon = k => ({oil:'<path d="M12 3.5c3 4.2 5.5 7.3 5.5 10.5a5.5 5.5 0 0 1-11 0c0-3.2 2.5-6.3 5.5-10.5z"/><path d="M9.5 14.5a2.6 2.6 0 0 0 2.5 2.5"/>',
  chip:ICON_PATHS.chip, flask:ICON_PATHS.flask}[k]
  || '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.5 2.6 2.5 13.4 0 16M12 4c-2.5 2.6-2.5 13.4 0 16"/>');

function scLoadIndex(){
  if(SC.index) return Promise.resolve(SC.index);
  SC.loading = SC.loading || fetchJSON('/api/sectors').catch(()=>({sectors:[],planned:[]})).then(j=>{ SC.index=j; return j; });
  return SC.loading;
}
function scFetch(slug, edition){
  const k=slug+'|'+(edition||'');
  if(!SC.cache.has(k)) SC.cache.set(k, fetchJSON('/api/sectors/'+encodeURIComponent(slug)+(edition?'/'+encodeURIComponent(edition):'')).catch(()=>null));
  return SC.cache.get(k);
}
function openSectors(){
  scLoadIndex().then(()=>{ if(VIEW!=='sectors') return; SC.slug ? scRenderDoc() : scRenderLib(); });
}
function openSector(slug){ SC.slug=slug; SC.edition=null; setView('sectors',{nav:'sectors-link',keep:true}); window.scrollTo({top:0}); }
/* Editions are ISO year-weeks ("2026-W40") since re-verification moved from monthly to
   weekly; shown as the Monday that week starts. */
const scMonth = ed => {
  const m = /^(\d{4})-W(\d{2})$/.exec(String(ed||''));
  if(!m) return ed;
  const y=+m[1], w=+m[2];
  const jan4 = new Date(Date.UTC(y,0,4));
  const mondayOffset = (jan4.getUTCDay()+6)%7;
  const mon = new Date(jan4.getTime() - mondayOffset*864e5 + (w-1)*7*864e5);
  return `Week of ${mon.getUTCDate()} ${GMONTHS[mon.getUTCMonth()]} ${mon.getUTCFullYear()}`;
};

function scRenderLib(){
  document.getElementById('sc-heading').hidden=false;
  document.getElementById('sc-lib').hidden=false;
  document.getElementById('sc-doc').hidden=true;
  const j=SC.index||{sectors:[],planned:[]};
  const card = s => `
    <article class="sc-card" data-sc="${esc(s.slug)}" tabindex="0">
      <div class="sc-card-top"><span class="sc-ic"><svg viewBox="0 0 24 24">${scIcon(s.icon)}</svg></span><span>Sector & Themes research · ${esc(scMonth(s.edition))}</span></div>
      <h3>${esc(s.name)}</h3>
      <p>${esc((s.one_line||'').replace(/\s*\(S\d+(?:;\s*S\d+)*\)/g,''))}</p>
      ${s.latest&&s.latest.items.length?`<div class="sc-card-latest"><b>Latest · ${esc(scDay(s.latest.items[0].date))}</b><span>${esc(s.latest.items[0].title)}</span></div>`:''}
      <div class="sc-kpis">${(s.kpis||[]).slice(0,3).map(k=>`<div><b>${esc(k.value)}</b><span>${esc(k.label)}</span></div>`).join('')}</div>
      <div class="sc-card-foot"><span>${s.companies} listed companies · ${s.sources} sources</span><span class="rp-read">Read the research ›</span></div>
    </article>`;
  const plannedCard = p => `<article class="sc-card planned"><div class="sc-card-top"><span class="sc-ic"><svg viewBox="0 0 24 24">${scIcon(p.icon)}</svg></span><span>Coming next</span></div><h3>${esc(p.name)}</h3><p>${esc(p.note||'')}</p></article>`;
  const byKind = k => (j.sectors||[]).filter(s=>(s.kind||'sector')===k);
  const plannedByKind = k => (j.planned||[]).filter(p=>(p.kind||'sector')===k);
  [['sector','sc-group-sectors','sc-grid-sectors','No sector research published yet.'],
   ['theme','sc-group-themes','sc-grid-themes','No theme research published yet.']].forEach(([kind,headId,gridId,emptyMsg])=>{
    const list=byKind(kind), plannedList=plannedByKind(kind);
    const html=(list.length?list.map(card).join(''):(plannedList.length?'':`<p class="view-hint">${emptyMsg}</p>`))+plannedList.map(plannedCard).join('');
    document.getElementById(gridId).innerHTML=html;
    document.getElementById(headId).hidden = !list.length && !plannedList.length;
  });
  document.querySelectorAll('[data-sc]').forEach(c=>{ c.onclick=()=>openSector(c.dataset.sc); c.onkeydown=e=>{ if(e.key==='Enter') openSector(c.dataset.sc); }; });
  syncURL();
}

function scChart(b, sources){
  const series=b.series||[]; if(!series.length) return '';
  const labels=series[0].points.map(p=>p[0]);
  const vals=series.map((s,i)=>({name:s.name, values:labels.map(l=>{ const pt=s.points.find(p=>p[0]===l); return pt?+pt[1]:null; }), cls:['s1','s2','s3'][i]||'s1'}));
  const src=b.source?`<div class="dr-cap sc-chart-src">${drText(b.source,sources)}</div>`:'';
  return `<div class="sc-chart"><div class="sc-chart-title">${esc(b.title||'')}${b.unit?` <span>(${esc(b.unit)})</span>`:''}</div>${drBars(labels, vals, {title:b.title, h:210, values:true})}${src}</div>`;
}
function scBlocks(blocks, sources){
  return (blocks||[]).map(b=> b.type==='chart' ? scChart(b, sources) : drBlocks([b], sources)).join('');
}
const scNum=(v,d=0)=>v==null||isNaN(v)?'—':(+v).toLocaleString('en-IN',{maximumFractionDigits:d,minimumFractionDigits:d});
function scCompanies(r){
  const nums=(r.numbers&&r.numbers.companies)||{}, byCode={}; DATA.forEach(d=>byCode[d.code]=d);
  const groups={};
  (r.companies||[]).forEach(c=>{ (groups[c.bucket]||(groups[c.bucket]=[])).push(c); });
  /* Each report carries its own bucket vocabulary (a semiconductor-chemicals sector has no "gas_chain" or
     "downstream" refiner the way oil-exploration does) -- fall back to the old hardcoded map only for a
     report saved before bucket_labels existed, and never silently drop a group the report actually used. */
  const labels=r.bucket_labels||SC_BUCKET;
  const order=[...Object.keys(labels), ...Object.keys(groups).filter(k=>!labels[k])];
  const bl = k => labels[k] || [k.replace(/_/g,' ').replace(/^\w/,c=>c.toUpperCase()), ''];
  return `${r.numbers?`<p class="dr-muted">Company numbers from screener.in, refreshed ${esc((r.numbers.as_of||'').slice(0,10))}. Sorted by market cap within each group. Research text is from the ${esc(scMonth(r.edition))} edition.</p>`:''}
    ${order.filter(k=>groups[k]).map(k=>{
      const list=groups[k].slice().sort((a,b)=>((nums[b.nse||b.bse]||{}).market_cap||0)-((nums[a.nse||a.bse]||{}).market_cap||0));
      return `<h3>${esc(bl(k)[0])} <span class="dr-muted">${esc(bl(k)[1])}</span></h3>
      <div class="dr-tablewrap"><table class="dr-table sc-cos"><thead><tr><th>Company</th><th>Role in the value chain</th><th>What the sector trend means for it</th><th class="n">M-cap ₹cr</th><th class="n">P/E</th><th class="n">ROCE %</th><th class="n">Sales 3y CAGR</th><th class="n">From 52w high</th><th></th></tr></thead>
      <tbody>${list.map(c=>{ const key=c.nse||c.bse, n=nums[key]||{}, bc=n.board_code&&byCode[n.board_code];
        return `<tr><td><b>${esc(c.name)}</b><div class="dr-muted">${esc(c.nse||c.bse||'')}${bc?' · <span class="sc-onboard">on your board</span>':''}</div></td>
          <td>${drText(c.role||'',r.sources)}</td><td>${drText(c.impact||'',r.sources)}</td>
          <td class="n">${scNum(n.market_cap)}</td><td class="n">${scNum(n.pe,1)}</td><td class="n">${scNum(n.roce,0)}</td>
          <td class="n">${n.sales_cagr_3y==null?'—':scNum(n.sales_cagr_3y,0)+'%'}</td><td class="n">${n.from_52w_high==null?'—':scNum(n.from_52w_high,0)+'%'}</td>
          <td class="sc-links">${bc?`<button type="button" class="btn" data-sc-card="${esc(bc.code)}">Scorecard</button>`:''}<a class="btn" href="${esc(n.screener_url||('https://www.screener.in/company/'+encodeURIComponent(key)+'/'))}" target="_blank" rel="noopener">screener ↗</a></td></tr>`;}).join('')}</tbody></table></div>`;}).join('')}`;
}
const scDay = d => { const [y,m,dd]=String(d||'').slice(0,10).split('-').map(Number); return y?`${dd} ${GMONTHS[m-1]} ${y}`:''; };
const SC_TONE={good:'Positive',bad:'Negative',watch:'Watch',info:'Update'};
function scLatest(lt){
  const items=(lt&&lt.items)||[], figs=(lt&&lt.figures)||[];
  const upd=lt&&lt.updated?String(lt.updated).replace('T',' ').slice(0,16):'';
  const byDay=[]; items.forEach(it=>{ const g=byDay[byDay.length-1]; if(g&&g.d===it.date) g.list.push(it); else byDay.push({d:it.date,list:[it]}); });
  const item=it=>`<article class="sc-news sc-news-${esc(it.tone||'info')}">
      <div class="sc-news-head"><span class="sc-tone">${esc(SC_TONE[it.tone]||'Update')}</span><h4>${esc(it.title)}</h4></div>
      <p>${esc(it.text)}</p>
      <div class="sc-news-foot">${(it.companies||[]).map(c=>`<button type="button" class="sc-co" data-sc-go="companies">${esc(c)}</button>`).join('')}
        <span class="sc-news-src">${(it.sources||[]).map(s=>`<a href="${esc(s.url)}" target="_blank" rel="noopener" title="${esc(s.title||'')}">${esc(s.publisher||'Source')} ↗</a>`).join(' · ')}</span></div>
    </article>`;
  let shown=0, older=0;   /* whole days, until about 12 items are on show */
  const days=byDay.map(g=>{ const hide=shown>=12; shown+=g.list.length; if(hide) older+=g.list.length;
    return `<div class="sc-day"${hide?' data-sc-old hidden':''}><h3>${esc(scDay(g.d))}</h3>${g.list.map(item).join('')}</div>`; }).join('');
  return `<p class="dr-muted">Checked every morning for news since the last update; each item links to the pages it came from. ${upd?`Last checked ${esc(upd)} IST.`:''} The full report below is re-verified monthly.</p>
    ${figs.length?`<div class="sc-figs">${figs.map(f=>`<a class="sc-fig" href="${esc(f.source.url)}" target="_blank" rel="noopener"><span>${esc(f.label)}</span><b>${esc(f.value)}</b><small>${esc(f.note||'')}${f.note?' · ':''}${esc(scDay(f.as_of))} · ${esc(f.source.publisher||'source')}</small></a>`).join('')}</div>`:''}
    ${items.length?days:'<p class="view-hint">No new developments recorded yet. The daily check adds them here.</p>'}
    ${older?`<button type="button" class="btn sc-older" id="sc-older">Show ${older} older ${older===1?'development':'developments'}</button>`:''}`;
}
/* "Refresh now": admin fires the daily latest-developments check on demand,
   then this polls until the page has new content or gives up. */
function scWireRefresh(slug, waitSeconds, knownUpdated){
  const btn=document.getElementById('sc-refresh'), msg=document.getElementById('sc-refresh-msg');
  if(!btn) return;
  let countdown=null, poll=null;
  const stopCountdown=()=>{ if(countdown){ clearInterval(countdown); countdown=null; } };
  const stopPoll=()=>{ if(poll){ clearInterval(poll); poll=null; } };
  const disable=secs=>{
    stopCountdown(); btn.disabled=true; let left=secs;
    const tick=()=>{ const m=Math.floor(left/60), s=left%60; btn.textContent=`Refresh now (${m}:${String(s).padStart(2,'0')})`;
      if(left<=0){ stopCountdown(); btn.disabled=false; btn.textContent='Refresh now'; } left--; };
    tick(); countdown=setInterval(tick,1000);
  };
  const startPoll=since=>{
    stopPoll(); let tries=0;
    poll=setInterval(async()=>{
      if(++tries>24 || SC.slug!==slug){ stopPoll(); if(SC.slug===slug && tries>24) msg.textContent='Still checking — check back in a few minutes.'; return; }
      SC.cache.delete(slug+'|'); const j=await fetchJSON('/api/sectors/'+encodeURIComponent(slug)).catch(()=>null);
      if(j) SC.cache.set(slug+'|', Promise.resolve(j));
      if(j && j.latest && j.latest.updated && j.latest.updated!==since){
        stopPoll();
        if(SC.slug===slug && !SC.edition){ msg.textContent='Updated.'; scRenderDoc(); }
      }
    }, 30000);
  };
  if(waitSeconds>0) disable(waitSeconds);
  btn.onclick=async()=>{
    btn.disabled=true; msg.textContent='Starting…';
    try{
      const r=await fetch('/api/sectors/'+encodeURIComponent(slug)+'/refresh',{method:'POST',credentials:'same-origin'});
      const j=await r.json().catch(()=>({}));
      if(!r.ok) throw new Error(j.detail||('HTTP '+r.status));
      msg.textContent='Queued — this usually takes 5–10 minutes. This page updates itself when it is done.';
      disable(j.cooldown_seconds||600);
      startPoll(knownUpdated);
    }catch(err){ msg.textContent=err.message; btn.disabled=false; }
  };
}
async function scRenderDoc(){
  document.getElementById('sc-heading').hidden=true;
  document.getElementById('sc-lib').hidden=true;
  const doc=document.getElementById('sc-doc'); doc.hidden=false;
  doc.innerHTML='<p class="view-hint">Loading the sector research…</p>';
  const r=await scFetch(SC.slug, SC.edition);
  if(VIEW!=='sectors') return;
  if(!r){ SC.slug=null; return scRenderLib(); }
  const src=r.sources||[], secs=r.sections||[], sm=r.summary||{};
  const parts=[];
  if(!SC.edition && r.latest) parts.push(['latest','Latest developments', scLatest(r.latest)]);
  parts.push(['summary','Key takeaways', `
      ${sm.one_line?`<p class="dr-lede">${drText(sm.one_line,src)}</p>`:''}
      <ul class="dr-ul sc-points">${(sm.key_points||[]).map(p=>`<li>${drText(p,src)}</li>`).join('')}</ul>
      ${(sm.for_investors||[]).length?`<div class="dr-sumgrid">${sm.for_investors.map(x=>`<div class="dr-sum ${x.tone==='bad'?'bad':x.tone==='watch'?'watch':'good'}"><h4>${esc(x.title)}</h4><ul>${(x.points||[]).map(p=>`<li>${drText(p,src)}</li>`).join('')}</ul></div>`).join('')}</div>`:''}`]);
  secs.forEach(s=>parts.push([s.id, s.title, (s.subsections||[]).map(sub=>`${sub.title?`<h3>${esc(sub.title)}</h3>`:''}${scBlocks(sub.blocks,src)}`).join('')]));
  if((r.companies||[]).length) parts.push(['companies','Indian listed companies', scCompanies(r)]);
  const byKind={}; src.forEach(s=>(byKind[s.kind||'other']||(byKind[s.kind||'other']=[])).push(s));
  parts.push(['sources',`Sources (${src.length})`, Object.keys(SC_KIND).filter(k=>byKind[k]).map(k=>`<h3>${SC_KIND[k]} <span class="dr-muted">${byKind[k].length}</span></h3>
      <ol class="dr-sources">${byKind[k].map(s=>`<li value="${esc(String(s.id).replace(/\D/g,''))}"><b>${esc(s.id)}</b> — ${esc(s.publisher||'')}: ${s.url?`<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title||s.url)} ↗</a>`:esc(s.title||'')}${s.date?` · ${esc(s.date)}`:''}</li>`).join('')}</ol>`).join('')
    + (r.method?`<h3>How this was put together</h3><p class="dr-muted">${esc(r.method)}</p>`:'')]);
  const eds=r.editions||[r.edition];
  doc.innerHTML=`
    <div class="rp-toolbar">
      <button type="button" class="theme-back" id="sc-back">‹ All sectors</button>
      <span class="rp-tools">
        ${eds.length>1?`<select class="gal-select dr-period" id="sc-edition">${eds.map(e=>`<option value="${e}"${e===r.edition?' selected':''}>${scMonth(e)} edition${e===eds[0]?' (latest)':''}</option>`).join('')}</select>`:''}
        ${ME&&ME.is_admin?`<button type="button" class="btn" id="sc-refresh">Refresh now</button>`:''}
        <button type="button" class="btn rp-print" id="sc-print">Print / save PDF</button>
      </span>
      ${ME&&ME.is_admin?`<span class="sc-refresh-msg" id="sc-refresh-msg"></span>`:''}
    </div>
    <header class="rp-cover sc-cover">
      <div class="rp-cover-main">
        <span class="rp-eyebrow">SECTOR RESEARCH · ${esc(scMonth(r.edition).toUpperCase())} EDITION</span>
        <h1>${esc(r.name)}</h1>
        <div class="rp-cover-sub">${esc(r.scope||'')}</div>
        <div class="rp-cover-meta"><span class="rp-dateline">Updated ${esc((r.updated||'').slice(0,10))} · ${src.length} sources · ${(r.companies||[]).length} Indian listed companies · refreshed monthly, company numbers daily</span></div>
      </div>
      <div class="sc-cover-ic" aria-hidden="true"><svg viewBox="0 0 24 24">${scIcon(r.icon)}</svg></div>
    </header>
    ${(r.kpis||[]).length?`<div class="rp-kpis sc-kpi">${r.kpis.map(k=>`<div class="rp-kpi"><span>${esc(k.label)}</span><b>${esc(k.value)}</b><small>${drText(k.sub||'',src)}</small></div>`).join('')}</div>`:''}
    <div class="dr-layout">
      <nav class="dr-toc" aria-label="Sections"><b>Contents</b><ol>${parts.map(([id,t])=>`<li><a href="#sc-${id}" data-sc-go="${id}">${esc(t)}</a></li>`).join('')}</ol></nav>
      <div class="dr-body">${parts.map(([id,t,h],n)=>`<section class="rp-block dr-sec" id="sc-${id}"><h2><span class="rp-n">${n+1}</span>${esc(t)}</h2>${h}</section>`).join('')}
        <footer class="rp-foot">For research and education only — not investment advice or a recommendation to buy or sell any security. Figures are as published by the cited sources on the dates shown; forecasts are the sources' own. Verify before acting.</footer>
      </div>
    </div>`;
  document.getElementById('sc-back').onclick=()=>{ SC.slug=null; SC.edition=null; scRenderLib(); window.scrollTo({top:0}); };
  document.getElementById('sc-print').onclick=()=>window.print();
  const sel=document.getElementById('sc-edition'); if(sel) sel.onchange=()=>{ SC.edition=sel.value===eds[0]?null:sel.value; scRenderDoc(); };
  scWireRefresh(SC.slug, r.refresh_wait_seconds||0, (r.latest&&r.latest.updated)||null);
  doc.querySelectorAll('[data-sc-go]').forEach(a=>a.onclick=e=>{ e.preventDefault(); const t=document.getElementById('sc-'+a.dataset.scGo); if(t) window.scrollTo({top:t.getBoundingClientRect().top+scrollY-80,behavior:'smooth'}); });
  const older=document.getElementById('sc-older'); if(older) older.onclick=()=>{ doc.querySelectorAll('[data-sc-old]').forEach(x=>x.hidden=false); older.remove(); };
  doc.querySelectorAll('[data-sc-card]').forEach(b=>b.onclick=()=>{ const d=DATA.find(x=>x.code===b.dataset.scCard); if(d){ CURRENT=[d]; openDrawer(d); } });
  syncURL();
}

