/* ---------- theme folders ---------- */
const themeBox = document.getElementById('themes');
THEMES.forEach(t=>{
  const b=document.createElement('button');
  b.type='button'; b.className='chip'; b.dataset.t=t;
  const n=DATA.filter(d=>base(d)===t).length;
  b.innerHTML=`<span class="theme-ic">${themeIcon(t)}</span><span class="theme-name">${shortT(t)}</span> <span class="tc">${n}</span>`;
  b.onclick=()=>{
    activeThemes=new Set([t]);
    syncChips(); render();
    window.scrollTo({top:0,behavior:'smooth'});
  };
  themeBox.appendChild(b);
});
function syncChips(){
  const one=activeThemes.size===1;
  [...themeBox.children].forEach(c=>c.classList.toggle('on', one && activeThemes.has(c.dataset.t)));
}
function renderThemeResults(){
  const box=document.getElementById('theme-results');
  if(!box) return;
  const theme = (VIEW==='themes' && activeThemes.size===1) ? [...activeThemes][0] : null;
  /* a picked theme replaces the folder list: only that theme's companies are on screen */
  document.getElementById('theme-panel').hidden = !!theme;
  document.getElementById('theme-heading').hidden = !!theme;
  box.hidden = !theme;
  if(!theme){ box.innerHTML=''; return; }
  const names=DATA.filter(d=>base(d)===theme).sort((a,b)=>String(a.name||'').localeCompare(String(b.name||'')));
  box.innerHTML=`<div class="theme-results-head"><button class="theme-back" id="theme-back">← All themes</button><div><span class="eyebrow">COMPANIES IN THEME</span><h3>${esc(shortT(theme))}</h3><p>${names.length} screened compan${names.length===1?'y':'ies'}</p></div><span class="folder-count">${names.length} names</span></div>
    <div class="company-files">${names.map(d=>`<button class="company-file" data-theme-company="${esc(d.code)}"><span class="file-symbol">${esc((d.name||'?').slice(0,1).toUpperCase())}</span><span class="file-copy"><b>${esc(d.name||'Unnamed company')}</b><small>${esc(d.code||'')} · Score ${fmt(d.final_score,1)}</small></span><span class="file-pin${WATCH.has(d.code)?' on':''}" data-file-pin="${esc(d.code)}" role="button" title="${WATCH.has(d.code)?'Remove from':'Add to'} watchlist" aria-label="Star ${esc(d.name)}">${WATCH.has(d.code)?'★':'☆'}</span><span class="file-arrow">›</span></button>`).join('')}</div>`;
  box.querySelector('#theme-back').onclick=()=>{ activeThemes=new Set(THEMES); syncChips(); render(); };
  /* the drawer's prev/next walks CURRENT, so point it at this theme's list */
  box.querySelectorAll('[data-file-pin]').forEach(s=>s.onclick=e=>{ e.stopPropagation(); togglePin(s.dataset.filePin); });
  box.querySelectorAll('[data-theme-company]').forEach(b=>b.onclick=()=>{
    const d=names.find(row=>String(row.code)===b.dataset.themeCompany);
    if(d){ CURRENT=names; openDrawer(d); }
  });
}

/* ---------- sliders ---------- */
const slBox=document.getElementById('sliders');
SL.forEach((s,i)=>{
  const d=document.createElement('div'); d.className='sl';
  d.innerHTML=`<label>${s.lab} <b id="sv${i}"></b></label>
    <input type="range" id="si${i}" min="${s.min}" max="${s.max}" step="${s.step}" value="${s.v}">`;
  slBox.appendChild(d);
  const inp=d.querySelector('input'), out=d.querySelector('b');
  const upd=()=>{ s.v=+inp.value;
    const atEnd = s.inv ? (s.v>=s.max) : (s.v<=s.min);
    out.textContent = atEnd ? 'any' : (s.pre||'')+(s.step<1?s.v.toFixed(2):Math.round(s.v).toLocaleString('en-IN'))+s.unit;
  };
  inp.oninput=()=>{upd();render();}; upd();
});

/* Screen filters are one at a time: clicking a filter shows only its companies,
   clicking another switches to that one, clicking the same one again clears it. */
document.querySelectorAll('[data-tg]').forEach(b=>{
  b.onclick=()=>{
    const k=b.dataset.tg, on=!TG[k];
    if(LENSES.includes(k)) LENSES.forEach(x=>TG[x]=false);
    TG[k]=on;
    syncTgButtons(); render();
  };
});
/* ---------- search ---------- */
const qIn=document.getElementById('q'), qWrap=document.getElementById('swrap');
/* Top bar: logo goes home, the search box opens Screens with the query,
   footer links follow the same routes as the tabs. */
(function(){
  const ts=document.getElementById('top-search');
  let timer=0;
  const go=()=>{ const v=ts.value; if(VIEW!=='filters') setView('filters'); setQuery(v); ts.focus(); };
  ts.oninput=()=>{ clearTimeout(timer); timer=setTimeout(go,160); };
  ts.onkeydown=e=>{ if(e.key==='Enter'){ clearTimeout(timer); go(); } if(e.key==='Escape'){ ts.value=''; go(); } };
  document.getElementById('brand-link').onclick=()=>setView('overview');
  document.querySelectorAll('[data-foot]').forEach(b=>b.onclick=()=>{
    const id=b.dataset.foot;
    if(id==='method') setView('method',{nav:null});
    else document.getElementById(id).click();
  });
})();
function setQuery(v){
  qIn.value=v; QUERY=v.trim().toLowerCase();
  QTERMS = QUERY ? QUERY.split(/\s+/).filter(Boolean) : [];
  qWrap.classList.toggle('has', !!QUERY);
  render();
}
/* a keystroke used to rebuild all 310 rows and redraw all three charts; at that
   size the page visibly stalls mid-word, so settle briefly before re-rendering */
let qTimer=0;
qIn.oninput=()=>{ clearTimeout(qTimer); qTimer=setTimeout(()=>{ setQuery(qIn.value); document.getElementById('top-search').value=qIn.value; },110); };
document.getElementById('qclear').onclick=()=>{setQuery(''); qIn.focus();};
addEventListener('keydown',e=>{
  if(e.key==='/' && !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement||{}).tagName||'')){ e.preventDefault(); document.getElementById('top-search').focus(); }
  if(e.key==='Escape' && document.activeElement===qIn && QUERY){ setQuery(''); }
});
const SUGG=['torpedo','CRGO','NABL','DRDO','sole Indian','debunked','import substitution',
            'switchgear','forging','submarine','data centre','railway','pricing power','SME'];
document.getElementById('sugg').innerHTML =
  SUGG.map(s=>`<button data-q="${s}">${s}</button>`).join('') +
  /* the build date is derived from the data (see backend/app/seed.py), so this
     button follows it instead of carrying its own hand-typed copy of the date */
  (BUILD_NEW ? `<button data-new="${BUILD_NEW}">&#9733; new in this build (${DATA.filter(d=>d.added_on===BUILD_NEW).length})</button>` : '');
document.getElementById('sugg').onclick=e=>{
  const b=e.target.closest('button'); if(!b) return;
  if(b.dataset.new){ NEWSINCE = NEWSINCE===b.dataset.new?null:b.dataset.new; b.style.borderStyle=NEWSINCE?'solid':'dashed'; render(); }
  else setQuery(b.dataset.q===QUERY?'':b.dataset.q);
};
function hl(s){
  if(!QTERMS.length) return esc(s);
  let out=esc(s);
  QTERMS.forEach(term=>{
    const re=new RegExp('('+term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+')','ig');
    out=out.replace(re,'<mark>$1</mark>');
  });
  return out;
}

/* ---------- what changed ---------- */
document.getElementById('vhist').innerHTML = BUILD.history.map(h=>
  `<li><b>${h.v} — ${h.d}</b><div class="vd">${h.v===BUILD.version?'current build':''}</div>
   <ul>${h.items.map(i=>`<li>${esc(i)}</li>`).join('')}</ul></li>`).join('');
document.getElementById('whatsnew').onclick=()=>{
  document.getElementById('changelog').scrollIntoView({behavior:'smooth',block:'start'});
};

/* ---------- filtering ---------- */
function pass(d){
  if(TG.watch && !WATCH.has(d.code)) return false;
  if(TG.nolens && d.has_lens_data) return false;
  if(QTERMS.length){ const hay=NAMEHIT?d._n:d._q; if(!QTERMS.every(w=>hay.includes(w))) return false; }
  if(NEWSINCE && d.added_on!==NEWSINCE) return false;
  if(!activeThemes.has(base(d))) return false;
  for(const s of SL){
    const v=nz(d[s.k]); if(v===null) continue;
    if(s.inv){ if(v>s.v) return false; } else { if(v<s.v) return false; }
  }
  if(TG.overhang && !d.capex_overhang) return false;
  if(TG.heavycap && !d.capex_heavy) return false;
  if(TG.guide15  && !d.guidance_over15) return false;
  if(TG.guideany && !d.guidance_flag) return false;
  if(TG.turn     && !d.pat_turnaround) return false;
  if(TG.debtfix  && !d.debt_restructuring) return false;
  if(TG.caputil  && !d.capacity_util_flag) return false;
  if(TG.pivot    && !d.product_pivot_flag) return false;
  if(TG.haslens  && !d.has_lens_data) return false;
  if(TG.ipo      && !isRecentListing(d)) return false;
  if(TG.asme     && !ASME_BY_CODE[d.code]) return false;
  if(TG.auto     && d.screen!=='auto') return false;
  if(TG.smid     && !isSmid(d)) return false;
  if(TG.ongate   && (d.gate_failures||[]).length) return false;
  if(TG.nosme && (nz(d.num_shareholders)!==null && d.num_shareholders<3000)) return false;
  if(TG.nopledge && (nz(d.promoter_pledge_pct)||0)>0.5) return false;
  if(TG.realsub){ const t=(d.import_substitution||'').toLowerCase();
    if(!t || t.startsWith('none') || t.includes('domestic demand play') || d.import_sub_verdict==='wrong') return false; }
  if(TG.cheap && (nz(d.pe)===null || d.pe>40)) return false;
  return true;
}

/* ---------- signals ---------- */
function sigBadges(d, full){
  let h='';
  if(d.capex_overhang) h+=`<span class="badge b-capex" title="P/E above 40 and CWIP at least 15% of net block">⚑ PE+CWIP</span>`;
  else if(d.capex_heavy) h+=`<span class="badge b-heavy" title="CWIP at least 25% of net block">🏗 capex</span>`;
  if(d.guidance_over15) h+=`<span class="badge b-guide" title="Management guides revenue growth above 15%">▲ ${fmt(d.guidance_pct,0)}%</span>`;
  else if(d.guidance_flag) h+=`<span class="badge nd" title="Management made a forward growth statement but did not quantify it">▲ outlook</span>`;
  if(d.pat_turnaround) h+=`<span class="badge b-turn" title="Latest reported period profitable after a loss in the prior three">↻ PAT+</span>`;
  if(d.debt_restructuring) h+=`<span class="badge b-turn" title="Borrowings down at least 20% off their peak in the last three reported periods, together with the latest period profitable after a loss">🩹 debt fix</span>`;
  if(d.capacity_util_flag) h+=`<span class="badge nd" title="${esc(d.capacity_util_note||'Management has stated capacity utilisation will rise from a named near-term period')}">⚙ util↑</span>`;
  if(d.product_pivot_flag) h+=`<span class="badge nd" title="${esc(d.product_pivot_note||'Management has described a product-mix change tied to a shift in market demand')}">⇄ pivot</span>`;
  if(full && d.source==='user') h+=`<span class="badge b-user">added on request</span>`;
  return h || '<span class="nd">—</span>';
}

/* ---------- table ---------- */
const COLS=[
  {k:'pin',   l:'★',      cls:'pincell', tip:'Pin a company to your watchlist',
     f:d=>`<button class="pin${WATCH.has(d.code)?' on':''}" data-pin="${esc(d.code)}" title="${WATCH.has(d.code)?'Remove from':'Add to'} watchlist" aria-label="Pin ${esc(d.name)}">${WATCH.has(d.code)?'★':'☆'}</button>`,
     sortf:d=>WATCH.has(d.code)?1:0},
  {k:'rank',  l:'#',        f:d=>d.rank ?? '<span class="nd" title="Auto-added: scored by the daily screen, not ranked with the researched board">auto</span>'},
  {k:'name',  l:'Company',  f:d=>`<a class="nm" href="${scrURL(d)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" title="Open on screener.in">${hl(d.name)} <span class="ext">↗</span></a><span class="tc">${hl(d.code||'')}${d.tier===2?' · Tier 2':''}${d.added_on===BUILD_NEW?' · <b class="newbadge">NEW</b>':''}${ASME_BY_CODE[d.code]?' · <b class="asme-tag" title="Holds an active ASME certificate">ASME</b>':''}${isSmid(d)?' · <b class="smid-tag" title="Small &amp; mid cap tier: too large or too widely held to count as a hidden company">SMALL &amp; MID CAP</b>':''}${d.screen==='auto'?' · <b class="auto-tag" title="Auto-added by the daily 7 AM screen; not yet researched by hand">AUTO-ADDED</b>':''}</span>`},
  {k:'theme', l:'Theme',    f:d=>`<span class="thm">${shortT(base(d))}</span>`},
  {k:'final_score',l:'Score', f:d=>{
      if(d.final_score===null||d.final_score===undefined)
        return `<span class="pend" title="Never scored — triage only">not scored</span>`;
      const isV4=d.rubric==='v4';
      const pct=Math.max(0,Math.min(100,+d.final_score));
      const bar=`<span class="sbar${isV4?' v4':''}" title="${fmt(d.final_score,1)} out of 100 on the ${isV4?'v4 moat':'v3'} rubric${isV4?' — a v4 score is not comparable with a v3 score, which is why this bar is hatched':''}"><i style="width:${pct.toFixed(1)}%"></i></span>`;
      return `<span class="sc">${fmt(d.final_score,1)}</span>${isV4?'<sup class="rub" title="scored on the v4 moat rubric — not comparable with a v3 score">v4</sup>':''}${d.risk_penalty>0?`<span class="pen">−${fmt(d.risk_penalty,0)}</span>`:''}${d.verified?`<span class="flag f-${d.verified}">${d.verified==='clean'?'✓':'!'}</span>`:''}${bar}`;}},
  {k:'signals',l:'Signals', f:d=>d.has_lens_data?sigBadges(d,true):pend, cls:'sig',
     sortf:d=>(d.capex_overhang?4:0)+(d.guidance_over15?2:0)+(d.pat_turnaround?1:0)},
  {k:'market_cap_cr',l:'M-cap ₹cr', f:d=>fmtI(d.market_cap_cr)},
  {k:'pe',    l:'P/E',      f:d=>fmt(d.pe,1)},
  {k:'cwip_cr',l:'CWIP ₹cr', f:d=>d.has_lens_data?(d.cwip_cr===null||d.cwip_cr===undefined?'—':(d.cwip_cr>=10?fmtI(d.cwip_cr):fmt(d.cwip_cr,1))):pend},
  {k:'cwip_pct_net_block',l:'CWIP %NB', f:d=>{
      if(!d.has_lens_data) return pend;
      const v=nz(d.cwip_pct_net_block); if(v===null) return '—';
      const c = v>=25 ? 'var(--crit)' : v>=15 ? 'var(--s4)' : 'var(--ink2)';
      return `<span style="color:${c}">${v>=100?fmtI(v):fmt(v,1)}</span>`;}},
  {k:'guidance_pct',l:'Guide %', f:d=>{
      if(!d.has_lens_data) return pend;
      if(d.guidance_pct!==null&&d.guidance_pct!==undefined)
        return `<span style="color:${d.guidance_over15?'var(--good-ink)':'var(--ink2)'}">${fmt(d.guidance_pct,0)}</span>`;
      return d.guidance_flag ? '<span class="nd" title="Forward statement made, no number given">n/q</span>' : '—';}},
  {k:'promoter_pct',l:'Promoter %', f:d=>fmt(d.promoter_pct)},
  {k:'fii_pct',l:'FII %',   f:d=>fmt(d.fii_pct,2)},
  {k:'dii_pct',l:'DII %',   f:d=>fmt(d.dii_pct,2)},
  {k:'num_shareholders',l:'Holders', f:d=>fmtI(d.num_shareholders)},
  {k:'roce_pct',l:'ROCE %', f:d=>fmt(d.roce_pct)},
  {k:'roe_pct',l:'ROE %',   f:d=>fmt(d.roe_pct)},
];
const thead=document.getElementById('thead');
let HIDDEN=new Set();
const VIS=()=>COLS.filter(c=>!HIDDEN.has(c.k));
function buildHead(){
  thead.innerHTML='';
  VIS().forEach(c=>{
    const th=document.createElement('th'); th.dataset.k=c.k;
    th.innerHTML=c.l+' <span class="arw"></span>';
    th.title = c.tip || ('Sort by '+String(c.l).replace(/<[^>]+>/g,''));
    th.onclick=()=>{ if(sortKey===c.k) sortDir*=-1; else {sortKey=c.k; sortDir = (c.k==='rank'||c.k==='name')?1:-1;} render(); };
    thead.appendChild(th);
  });
}
const SORTF = Object.fromEntries(COLS.filter(c=>c.sortf).map(c=>[c.k,c.sortf]));

let CURRENT=[], CUR=-1, DRAWERI=-1;
/* The table, its header and the count line belong to whichever page picked the
   companies; until something is picked the page shows a one-line hint instead. */
const HINT={overview:'',
            companies:'Type a company name or ticker above — only the companies it names will be shown.',
            filters:'Click a filter above to see only the companies that match it.'};
function renderResultsFrame(){
  const show=showResults();
  const asmeList = show && VIEW==='filters' && TG.asme;
  const otherTab = VIEW==='filters' && FL.tab!=='filters';
  const head=document.getElementById('results-head'), cnt=document.getElementById('count');
  const ovg=document.getElementById('ov-grid'); if(ovg) ovg.hidden = VIEW!=='overview' || show;
  const ovm=document.getElementById('ov-mine'); if(ovm && (VIEW!=='overview' || show)) ovm.hidden=true;
  const ovt=document.getElementById('ov-today'); if(ovt){ ovt.hidden = VIEW!=='overview' || show; if(!ovt.hidden) renderToday(); }   /* re-drawn so a watchlist change shows at once */
  document.getElementById('research').hidden=!show || asmeList || otherTab;
  cnt.hidden = !(show || HINT[VIEW]) || asmeList || otherTab;
  cnt.classList.toggle('view-hint', !show);
  if(!show) cnt.textContent = otherTab ? '' : (HINT[VIEW] || '');
  let label='';
  if(show && VIEW==='overview') label = TILE_LABEL[TILE] || '';
  if(show && VIEW==='filters'){
    const on=LENSES.find(k=>TG[k]);
    const b=on && document.querySelector(`.filter-panel [data-tg="${on}"]`);
    label = b ? (b.dataset.label || b.textContent.trim()) : 'Numeric filters';
  }
  head.hidden = !label;
  renderAsmeOffBoard(asmeList);
  if(label){
    const sub = asmeList
      ? `Every NSE/BSE-listed company holding an active ASME certificate${ASME.scanned_on?` (scan of ${esc(ASME.scanned_on)})`:''}, with each certificate type and when it was received. Your board's companies are marked.`
      : 'Only the companies that match are listed below';
    head.innerHTML=`<div><b>${esc(label)}</b><small>${sub}</small></div><button class="theme-back" id="results-clear" type="button">✕ Clear</button>`;
    head.querySelector('#results-clear').onclick=()=>{ clearFilters(); render(); };
  }
}
/* The ASME certified filter: one list of every NSE/BSE-listed ASME
   certificate holder, the board's own companies and the rest together, in
   one format. Each card shows every certificate type with when it was first
   received and last (re)issued; board companies also carry their theme,
   score and a way into their scorecard. The list sorts and filters by
   certification date, certificate type and whether a company is on the board. */
const ASME_OFF={sort:'newest', when:'', type:'', board:''};
const ASME_OFF_SORTS={
  newest:  {l:'Newest certificate first',          f:(a,b)=>String(b.latest||b.since||'').localeCompare(String(a.latest||a.since||''))},
  oldest:  {l:'Oldest certification first',        f:(a,b)=>String(a.since||'9999').localeCompare(String(b.since||'9999'))},
  recent:  {l:'Most recently certified companies', f:(a,b)=>String(b.since||'').localeCompare(String(a.since||''))},
  name:    {l:'Name A–Z',                          f:(a,b)=>String(a.name).localeCompare(String(b.name))},
};
const ASME_OFF_WHEN={
  '':    {l:'Certified: any time'},
  '1y':  {l:'Certificate issued in the last year',    test:c=>asmeYearsAgo(c.latest||c.since)<=1},
  '3y':  {l:'Certificate issued in the last 3 years', test:c=>asmeYearsAgo(c.latest||c.since)<=3},
  'old': {l:'Certified for over 10 years',            test:c=>asmeYearsAgo(c.since)>10},
};
function asmeYearsAgo(iso){
  if(!iso) return Infinity;
  return (Date.now()-Date.parse(String(iso).slice(0,10)))/(365.25*864e5);
}
function asmeDate(iso){
  if(!iso) return '—';
  const [y,m,d]=String(iso).slice(0,10).split('-').map(Number);
  return `${d} ${GMONTHS[m-1]} ${y}`;
}
function asmeCertRows(c){
  const types=window.ASME_CERT_TYPES||{};
  const details=(c.cert_details&&c.cert_details.length) ? c.cert_details : (c.certs||[]).map(code=>({code, first:c.since, latest:null}));
  return details.map(x=>`<tr>
      <td><b>${esc(types[x.code]||x.code)}</b> <span class="asme-code">${esc(x.code)}</span></td>
      <td>${asmeDate(x.first)}</td>
      <td>${x.latest&&x.latest!==x.first?asmeDate(x.latest):'—'}</td>
    </tr>`).join('');
}
function renderAsmeOffBoard(on){
  const box=document.getElementById('asme-offboard');
  const all=(ASME.companies||[]);
  box.hidden = !on || !all.length;
  if(box.hidden){ box.innerHTML=''; return; }
  const types=window.ASME_CERT_TYPES||{};
  const byCode={}; DATA.forEach(d=>{ byCode[d.code]=d; });
  const onBoard=all.filter(c=>c.board_code && byCode[c.board_code]).length;
  const typeNames=[...new Set(all.flatMap(c=>(c.certs||[]).map(x=>types[x]||x)))].sort();
  const when=ASME_OFF_WHEN[ASME_OFF.when]||ASME_OFF_WHEN[''];
  const list=all.filter(c=>(!when.test||when.test(c))
      && (!ASME_OFF.type||(c.certs||[]).some(x=>(types[x]||x)===ASME_OFF.type))
      && (ASME_OFF.board!=='on' || byCode[c.board_code]) && (ASME_OFF.board!=='off' || !byCode[c.board_code]))
    .sort((ASME_OFF_SORTS[ASME_OFF.sort]||ASME_OFF_SORTS.newest).f);
  const opt=(obj,cur)=>Object.entries(obj).map(([k,v])=>`<option value="${k}"${k===cur?' selected':''}>${v.l}</option>`).join('');
  const boards={'':{l:`All ASME certified (${all.length})`}, on:{l:`On your board (${onBoard})`}, off:{l:`Not on your board (${all.length-onBoard})`}};
  box.innerHTML=`<div class="asme-off-controls">
      <select class="gal-select" id="asme-off-board" aria-label="Board">${opt(boards,ASME_OFF.board)}</select>
      <select class="gal-select" id="asme-off-sort" aria-label="Sort">${opt(ASME_OFF_SORTS,ASME_OFF.sort)}</select>
      <select class="gal-select" id="asme-off-when" aria-label="When certified">${opt(ASME_OFF_WHEN,ASME_OFF.when)}</select>
      <select class="gal-select" id="asme-off-type" aria-label="Certificate type"><option value="">All certificate types</option>${typeNames.map(t=>`<option${t===ASME_OFF.type?' selected':''}>${esc(t)}</option>`).join('')}</select>
      <span class="asme-off-n">${list.length} of ${all.length}</span>
    </div>
    ${list.length ? `<div class="asme-off-grid">${list.map(c=>{
      const d=byCode[c.board_code], yrs=asmeYearsAgo(c.since), on=d && WATCH.has(d.code);
      const sym=String(c.symbol||'').replace(/-[A-Z]$/,'');
      return `<article class="asme-off${d?' on-board':''}">
        <div class="asme-off-top">
          <span class="gc-tick">${esc(c.symbol)}</span>
          <b class="asme-off-name">${esc(d?d.name:c.name)}</b>
          ${d?`<span class="asme-tag">On your board</span><button type="button" class="bpc-star${on?' on':''}" data-asme-star="${esc(d.code)}" title="${on?'Remove from':'Add to'} watchlist">${on?'★':'☆'}</button>`:''}
        </div>
        ${d?`<div class="asme-off-board">${esc(shortT(base(d)))} · Score <b>${fmt(d.final_score,1)}</b> · M-cap ₹${fmtI(d.market_cap_cr)} cr · P/E ${fmt(d.pe,1)} · ROCE ${fmt(d.roce_pct)}%</div>`:''}
        <div class="asme-off-meta">${esc((c.exch||[]).join(' + '))} · ASME-certified since <b>${asmeDate(c.since)}</b>${isFinite(yrs)?` (${yrs<1?'under a year':Math.floor(yrs)+' yr'+(Math.floor(yrs)===1?'':'s')})`:''}${c.latest&&c.latest!==c.since?` · latest certificate <b>${asmeDate(c.latest)}</b>`:''}</div>
        <table class="asme-certs-table"><thead><tr><th>Certificate type</th><th>First received</th><th>Latest issued</th></tr></thead><tbody>${asmeCertRows(c)}</tbody></table>
        <div class="asme-off-acts">
          ${d?`<button type="button" class="bp-btn" data-asme-card="${esc(d.code)}">Open scorecard</button>`:''}
          <a class="bp-btn" href="https://www.screener.in/company/${encodeURIComponent(sym)}/" target="_blank" rel="noopener">screener.in ↗</a>
        </div>
      </article>`; }).join('')}</div>`
    : '<p class="view-hint">No company matches these filters.</p>'}`;
  const bind=(id,key)=>{ document.getElementById(id).onchange=e=>{ ASME_OFF[key]=e.target.value; renderAsmeOffBoard(true); }; };
  bind('asme-off-board','board'); bind('asme-off-sort','sort'); bind('asme-off-when','when'); bind('asme-off-type','type');
  box.querySelectorAll('[data-asme-card]').forEach(b=>b.onclick=()=>{
    const d=byCode[b.dataset.asmeCard]; if(!d) return;
    CURRENT=list.map(c=>byCode[c.board_code]).filter(Boolean); openDrawer(d);
  });
  box.querySelectorAll('[data-asme-star]').forEach(b=>b.onclick=()=>{
    togglePin(b.dataset.asmeStar);   /* re-renders the page, which redraws this list */
  });
}
function render(){
  if(BUSY) return;                       /* batched updates render once, at the end */
  renderThemeResults();
  renderResultsFrame();
  buildHead();
  const cols=VIS();
  NAMEHIT = QTERMS.length>0 && DATA.some(d=>QTERMS.every(w=>d._n.includes(w)));
  const rows=DATA.filter(pass).sort((a,b)=>{
    const g=SORTF[sortKey];
    let x = g? g(a) : a[sortKey], y = g? g(b) : b[sortKey];
    if(typeof x==='string'||typeof y==='string') return String(x||'').localeCompare(String(y||''))*sortDir;
    x=nz(x); y=nz(y);
    if(x===null&&y===null) return 0;
    if(x===null) return 1; if(y===null) return -1;
    return (x-y)*sortDir;
  });
  CURRENT=rows;
  [...thead.children].forEach(th=>{
    th.querySelector('.arw').textContent = th.dataset.k===sortKey ? (sortDir>0?'▲':'▼') : '';
  });
  const tb=document.getElementById('tbody');
  tb.innerHTML = rows.length ? '' : `<tr><td colspan="${cols.length}" class="empty">${
      (TG.watch && !WATCH.size) ? 'Your watchlist is empty — click the ☆ beside any company to pin it.'
    : QUERY ? `Nothing matches <b>“${esc(QUERY)}”</b> with the current filters. Try a single word, or clear the filters.`
    : 'No company matches these filters — loosen one of the sliders or turn a toggle off.'}</td></tr>`;
  document.getElementById('hits').innerHTML = QUERY
    ? (NAMEHIT || !rows.length
        ? `<b>${rows.length}</b> compan${rows.length===1?'y':'ies'} named “${esc(QUERY)}”`
        : `No company named “${esc(QUERY)}” — <b>${rows.length}</b> mention${rows.length===1?'s':''} it in their research`)
    : (NEWSINCE?`<b>${rows.length}</b> added in this build`:`${DATA.length} companies · <b>/</b> to search · <b>?</b> for shortcuts`);
  if(!showResults()){ CURRENT=rows; renderWatchlist(); syncURL(); return; }
  /* one reflow for the whole table instead of one per row */
  const frag=document.createDocumentFragment();
  rows.forEach((d,i)=>{
    const tr=document.createElement('tr');
    tr.dataset.i=i;
    tr.innerHTML=cols.map(c=>`<td${c.cls?` class="${c.cls}"`:''}>${c.f(d)}</td>`).join('');
    tr.onclick=e=>{ if(e.target.closest('[data-pin]')) return; CUR=i; markCursor(); openDrawer(d); };
    const pb=tr.querySelector('[data-pin]');
    if(pb) pb.onclick=e=>{ e.stopPropagation(); togglePin(d.code); };
    frag.appendChild(tr);
  });
  tb.appendChild(frag);
  if(CUR>=rows.length) CUR=rows.length-1;
  markCursor();
  const cnt=k=>rows.filter(r=>r[k]).length;
  const pnd=rows.filter(r=>!r.has_lens_data).length;
  document.getElementById('count').textContent =
    `${rows.length} of ${DATA.length} companies shown · ${cnt('capex_overhang')} flagged high P/E + heavy CWIP · ${cnt('guidance_over15')} guiding above 15% · ${cnt('pat_turnaround')} with PAT turning positive`
    + (pnd?` · ⋯ ${pnd} still awaiting the capex/guidance pull`:'')
    + ` · click any row for the full scorecard, or the ☆ to pin it`;
  renderWatchlist(); syncURL();
}

/* ---------- PAT sparkline ---------- */
function patChart(d){
  const p=d.pat_periods||[];
  if(!p.length) return `<p class="nd" style="font-size:12.5px;margin:0">No periodic profit data published yet.</p>`;
  const W=520,H=112,B=26,T=10;
  const vals=p.map(x=>x[1]);
  const hi=Math.max(0,...vals), lo=Math.min(0,...vals), span=(hi-lo)||1;
  const zero=T+(hi/span)*(H-T-B);
  const bw=Math.min(46,(W-8)/p.length-8);
  const step=(W-8)/p.length;
  let s=`<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto" role="img" aria-label="Profit after tax by period">`;
  s+=`<line x1="0" x2="${W}" y1="${zero}" y2="${zero}" stroke="var(--axis)" stroke-width="1"/>`;
  p.forEach((x,i)=>{
    const v=x[1], cx=4+i*step+step/2;
    const y=v>=0?zero-(v/span)*(H-T-B):zero;
    const h=Math.max(1.5,Math.abs(v)/span*(H-T-B));
    const col=v<0?'var(--crit)':(i===p.length-1?'var(--s1)':'var(--s3)');
    s+=`<rect x="${cx-bw/2}" y="${y}" width="${bw}" height="${h}" rx="2" fill="${col}" fill-opacity="${i===p.length-1?.95:.62}"><title>${esc(x[0])}: ₹${v}cr</title></rect>`;
    s+=`<text x="${cx}" y="${H-12}" text-anchor="middle" class="tk" style="font-size:9px">${esc(String(x[0]).replace(' 20',"'"))}</text>`;
    s+=`<text x="${cx}" y="${v>=0?y-3:y+h+9}" text-anchor="middle" class="tk" style="font-size:9px">${v}</text>`;
  });
  return s+'</svg>';
}

