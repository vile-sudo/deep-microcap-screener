/* ---------- theme toggle ---------- */
const tbtn=document.getElementById('theme');
if(tbtn){
  tbtn.onclick=()=>{
    const dark=document.documentElement.dataset.theme==='dark';
    document.documentElement.dataset.theme=dark?'light':'dark';
    tbtn.textContent=dark?'◐ Dark':'◑ Light';
    render();
  };
  if(matchMedia('(prefers-color-scheme: dark)').matches){ document.documentElement.dataset.theme='dark'; tbtn.textContent='◑ Light'; }
}

/* ==================================================================
   Interactive layer
   Everything below turns the board from a page you read into one you
   drive: a watchlist that survives a reload, side-by-side comparison,
   a live account of what is narrowing the view, a shareable URL, CSV
   of exactly what is on screen, column control, and keyboard driving.
   ================================================================== */

/* ---------- watchlist ---------- */
function saveWatch(){
  if(WMODE==='server'){
    fetch('/api/watchlist',{method:'PUT',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({codes:[...WATCH]})})
      .then(r=>{ if(!r.ok) throw new Error(r.status); }).catch(()=>watchFailed());
    return;
  }
  try{ localStorage.setItem('dms.watch', JSON.stringify([...WATCH])); }catch(e){}
}
function togglePin(code){
  if(!code) return;
  const on=!WATCH.has(code);
  if(on) WATCH.add(code); else WATCH.delete(code);
  if(WMODE==='server'){
    fetch('/api/watchlist/'+encodeURIComponent(code),{method:on?'POST':'DELETE',credentials:'same-origin'})
      .then(r=>{ if(!r.ok) throw new Error(r.status); })
      .catch(()=>{ if(on) WATCH.delete(code); else WATCH.add(code); render(); watchFailed(); });
  } else saveWatch();
  render();
}
let WFAIL=0;
function watchFailed(){
  if(Date.now()-WFAIL<5000) return;   /* one message, not one per click */
  WFAIL=Date.now();
  openModal('<h3>Watchlist not saved</h3><p class="sub">The change could not be saved to your account — check your connection, or log in again if your session ended. Reload the page to see your saved watchlist.</p>');
}
/* Once logged in, the account's list replaces the browser one. Stars made in this
   browser before accounts existed are copied into the account once, then removed
   from the browser, so another person using the same computer never inherits them. */
async function watchSync(){
  let j;
  try{ j=await fetchJSON('/api/watchlist'); }catch(e){ return; }
  if(!j || !j.accounts) return;
  let local=[];
  try{ local=JSON.parse(localStorage.getItem('dms.watch')||'[]'); }catch(e){}
  if(Array.isArray(local) && local.length){
    try{
      const r=await fetch('/api/watchlist',{method:'PUT',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({codes:local,merge:true})});
      if(r.ok){ j=await r.json(); try{ localStorage.removeItem('dms.watch'); }catch(e){} }
    }catch(e){}
  }
  WMODE='server';
  WATCH=new Set(j.codes||[]);
  render();
}
function syncTgButtons(){
  document.querySelectorAll('[data-tg]').forEach(b=>b.classList.toggle('on', !!TG[b.dataset.tg]));
  document.querySelectorAll('[data-tile]').forEach(b=>b.classList.toggle('on', b.dataset.tile===TILE));
}
/* ---------- my watchlist ----------
   A shelf above the board for the names you pinned, so returning to them is a
   glance rather than a hunt. It replaces the floating tray the pins used to get:
   same actions, but it holds still and shows the numbers.

   Logged in, the pins belong to the account (watchSync, /api/watchlist): private
   and the same on every device. With accounts off they are localStorage, per
   browser, and the section hands you a link that carries the list elsewhere. */
let WLARM = 0;   /* Clear is two-step: a stray click must not take the whole list */

function renderWatchlist(){
  const box=document.getElementById('wl');
  const codes=[...WATCH];
  document.getElementById('wcount').textContent = codes.length || '';

  if(!codes.length){
    WLARM=0;
    box.innerHTML = `<p class="wlhint"><b>No starred companies yet.</b> `
      + `Click the ☆ beside any company — in Overview, Themes, Companies or Screen filters, or on its scorecard — and it will show up here.</p>`;
    return;
  }

  const byCode={}; DATA.forEach(d=>{ byCode[d.code]=d; });
  const head=`<div class="wlhead">
      <h2>My watchlist <span class="tc">${codes.length} ${codes.length===1?'company':'companies'}</span></h2>
      <div class="wlacts">
        <button class="btn" id="wlcmp" title="Put companies side by side (c)">Compare</button>
        ${WMODE==='server'?'<span class="wl-saved" title="Saved to your account: private to you, the same on every device you log in from">&#10003; Saved to your account</span>':'<button class="btn" id="wllink" title="Copies a link that carries this watchlist — open it on another device to get the same pins">&#128279; Copy watchlist link</button>'}
        <button class="btn" id="wlclr">${WLARM?'Click again to clear':'Clear'}</button>
      </div>
    </div>`;

  const body = `<div class="wltab"><table>
      <thead><tr><th></th><th>Company</th><th>Theme</th><th>Score</th><th>M-cap ₹cr</th><th>P/E</th><th>ROCE %</th><th class="sig">Signals</th></tr></thead>
      <tbody>` + codes.map(c=>{
        const d=byCode[c];
        if(!d) return `<tr data-wlgone="${esc(c)}"><td><button class="wlx" data-unpin="${esc(c)}" title="Unpin" aria-label="Unpin ${esc(c)}">&times;</button></td>`
          + `<td colspan="7" class="wlgone">${esc(c)} — pinned earlier, no longer on this board</td></tr>`;
        return `<tr data-wl="${esc(d.code)}">
          <td><button class="wlx" data-unpin="${esc(d.code)}" title="Remove from watchlist" aria-label="Unpin ${esc(d.name)}">&times;</button></td>
          <td><a class="nm" href="${scrURL(d)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" title="Open on screener.in">${esc(d.name)} <span class="ext">↗</span></a><span class="tc">${esc(d.code||'')}</span></td>
          <td><span class="thm">${esc(shortT(base(d)))}</span></td>
          <td><span class="sc">${fmt(d.final_score,1)}</span>${d.rubric==='v4'?'<sup class="rub" title="scored on the v4 moat rubric — not comparable with a v3 score">v4</sup>':''}</td>
          <td>${fmtI(d.market_cap_cr)}</td>
          <td>${fmt(d.pe,1)}</td>
          <td>${fmt(d.roce_pct)}</td>
          <td class="sig">${d.has_lens_data?sigBadges(d,true):pend}</td>
        </tr>`;
      }).join('')
      + `</tbody></table></div>`;
  box.innerHTML = head + body;

  document.getElementById('wlcmp').onclick=openCompare;
  if(document.getElementById('wllink')) document.getElementById('wllink').onclick=async ()=>{
    const url=location.origin+location.pathname+location.search+'#w='+codes.join(',');
    const btn=document.getElementById('wllink');
    try{
      await navigator.clipboard.writeText(url);
      flash(btn,'✓ Copied');
    }catch(e){
      openModal(`<h3>Your watchlist as a link</h3>
        <p class="sub">The browser would not write to the clipboard from here, so copy it by hand. Opening it anywhere restores these ${codes.length} pins.</p>
        <p class="quote" style="word-break:break-all;border-left-color:var(--s1);background:color-mix(in srgb,var(--s1) 9%,transparent);margin-top:14px">${esc(url)}</p>`);
    }
  };
  document.getElementById('wlclr').onclick=()=>{
    if(!WLARM){ WLARM=1; renderWatchlist(); setTimeout(()=>{ if(WLARM){ WLARM=0; renderWatchlist(); } },4000); return; }
    WLARM=0; WATCH.clear(); saveWatch();
    if(TG.watch){ TG.watch=false; syncTgButtons(); }
    render();
  };
  box.querySelectorAll('[data-unpin]').forEach(b=>{
    b.onclick=e=>{ e.stopPropagation(); togglePin(b.dataset.unpin); };
  });
  box.querySelectorAll('[data-wl]').forEach(tr=>{
    tr.style.cursor='pointer';
    /* the scorecard's prev/next walks CURRENT, so point it at the watchlist */
    tr.onclick=()=>{ const d=byCode[tr.dataset.wl]; if(d){ CURRENT=codes.map(c=>byCode[c]).filter(Boolean); openDrawer(d); } };
  });
}
/* ---------- side-by-side comparison ----------
   dir: +1 higher is better, -1 lower is better, 0 no winner is claimed.
   Market cap, FII+DII and CWIP deliberately have no winner - on this board
   bigger is not better for any of the three. */
const CMPROWS=[
  {h:'Score'},
  {l:'Composite score',    dir: 1, crossRubric:true, v:d=>nz(d.final_score), t:d=>fmt(d.final_score)+(d.rubric==='v4'?' <sup class="rub">v4</sup>':'')},
  {l:'Screen',             dir: 0, v:null,                            t:d=>SCREENS[d.screen]?`<span class="badge ${SCREENS[d.screen].cls}">${SCREENS[d.screen].lab}</span>`:'<span class="nd">—</span>'},
  {l:'Claim grade',        dir: 0, v:null,                            t:d=>d.claim_grade?`<span class="cg ${CG[d.claim_grade]||'cg-none'}">${esc(d.claim_grade)}</span>`:'<span class="nd">—</span>'},
  {h:'Valuation'},
  {l:'Price ₹',            dir: 0, v:d=>nz(d.price),                  t:d=>nz(d.price)===null?'—':fmt(d.price,d.price<100?2:0)},
  {l:'Market cap ₹cr',     dir: 0, v:d=>nz(d.market_cap_cr),          t:d=>fmtI(d.market_cap_cr)},
  {l:'P/E',                dir:-1, v:d=>nz(d.pe),                     t:d=>fmt(d.pe)},
  {h:'Business'},
  {l:'ROCE %',             dir: 1, v:d=>nz(d.roce_pct),               t:d=>fmt(d.roce_pct)},
  {l:'ROE %',              dir: 1, v:d=>nz(d.roe_pct),                t:d=>fmt(d.roe_pct)},
  {l:'Operating margin %', dir: 1, v:d=>nz(d.opm_pct),                t:d=>fmt(d.opm_pct,0)},
  {l:'Sales growth, 3 yr %',  dir: 1, v:d=>nz(d.sales_growth_3y_pct),  t:d=>fmt(d.sales_growth_3y_pct,0)},
  {l:'Profit growth, 3 yr %', dir: 1, v:d=>nz(d.profit_growth_3y_pct), t:d=>fmt(d.profit_growth_3y_pct,0)},
  {l:'Debt / equity',      dir:-1, v:d=>nz(d.debt_equity),            t:d=>fmt(d.debt_equity,2)},
  {h:'Ownership'},
  {l:'Promoter %',         dir: 1, v:d=>nz(d.promoter_pct),           t:d=>fmt(d.promoter_pct)},
  {l:'FII + DII %',        dir: 0, v:d=>cmpInst(d),                   t:d=>fmt(cmpInst(d),2)},
  {l:'Retail holders',     dir:-1, v:d=>nz(d.num_shareholders),       t:d=>fmtI(d.num_shareholders)},
  {h:'Outlook'},
  {l:'Guidance %',         dir: 1, v:d=>nz(d.guidance_pct),           t:d=>nz(d.guidance_pct)===null?(d.guidance_flag?'n/q':'—'):fmt(d.guidance_pct,0)},
  {l:'CWIP % of net block',dir: 0, v:d=>nz(d.cwip_pct_net_block),     t:d=>nz(d.cwip_pct_net_block)===null?'—':fmt(d.cwip_pct_net_block,1)},
  {l:'Signals',            dir: 0, v:null,                            t:d=>d.has_lens_data?sigBadges(d,false):'<span class="pend">pending</span>'},
  {h:'Now'},
  {l:'Latest results',     dir: 0, v:null,                            t:d=>d.latest_results?esc(d.latest_results):'<span class="nd">—</span>'},
  {l:'Next results',       dir: 0, v:null,                            t:d=>cmpNextResults(d)},
  {l:'Last 7 days',        dir: 0, v:null, wrap:true,                 t:d=>cmpEvents(d)},
];
const CMP_MAX=4;
/* link: the companies named by a #cmp=A,B,C link, read before anything rewrites the address */
var CMP={codes:[], q:'', link:(new URLSearchParams(location.hash.replace(/^#/,'')).get('cmp')||'').split(',').filter(c=>/^[A-Za-z0-9&_.-]{1,40}$/.test(c))};
function cmpInst(d){ const f=nz(d.fii_pct), i=nz(d.dii_pct); return f===null && i===null ? null : (f||0)+(i||0); }
function cmpNextResults(d){
  const i=rcItems().find(x=>x.code===d.code && rcDays(x.date)>=-2);
  return i ? `${esc(ovDay(i.date))} <small>${esc(rcIn(i.date))} · ${esc(rcStatusLabel(i))}</small>` : '<span class="nd">—</span>';
}
function cmpEvents(d){
  if(!MW.data) return '<span class="nd">Loading…</span>';
  const c=(MW.data.companies||[]).find(x=>x.code===d.code), ev=c?c.events.filter(e=>e.type!=='results'):[];
  if(!ev.length) return '<span class="nd">Nothing new</span>';
  return ev.slice(0,2).map(e=>`<div><small>${esc(TD_KIND[e.type]||e.type)}</small> <b class="${e.tone==='up'?'ov-up':e.tone==='down'?'ov-dn':''}">${esc(ovClip(e.title,40))}</b></div>`).join('')
    + (ev.length>2?`<div><small>+${ev.length-2} more</small></div>`:'');
}
/* seed: a company code (from its page) joins what was last compared; a list (from a shared link) is taken as it is;
   anything else starts from the watchlist */
function openCompare(seed){
  const by={}; DATA.forEach(d=>{ by[d.code]=d; });
  let codes = Array.isArray(seed) ? seed : typeof seed==='string' ? [seed, ...CMP.codes.filter(c=>c!==seed)] : [...WATCH];
  if(typeof seed!=='string' && !codes.filter(c=>by[c]).length) codes=CMP.codes;
  CMP.codes=codes.filter(c=>by[c]).slice(0,CMP_MAX); CMP.q='';
  openModal('<div id="cmp-box"></div>'); cmpRender();
}
function cmpMatches(){
  const q=CMP.q.trim().toLowerCase(); if(q.length<2) return [];
  const hit=d=>String(d.name).toLowerCase().includes(q) || String(d.code).toLowerCase().startsWith(q);
  const lead=d=>String(d.name).toLowerCase().startsWith(q) || String(d.code).toLowerCase().startsWith(q) ? 0 : 1;
  return DATA.filter(d=>!CMP.codes.includes(d.code) && hit(d)).sort((a,b)=>lead(a)-lead(b) || a.name.localeCompare(b.name)).slice(0,8);
}
function cmpAdd(code){ if(CMP.codes.length<CMP_MAX && !CMP.codes.includes(code)) CMP.codes.push(code); CMP.q=''; cmpRender(true); }
function cmpHits(){
  const box=document.getElementById('cmp-hits'); if(!box) return;
  const hits=cmpMatches();
  box.innerHTML=hits.map(d=>`<button type="button" data-cmp-add="${ea(d.code)}"><span>${esc(d.name)}</span><small>${esc(shortT(base(d)))}</small></button>`).join('')
    || (CMP.q.trim().length>=2 ? '<p>No company on the board matches.</p>' : '');
  box.querySelectorAll('[data-cmp-add]').forEach(b=>b.onclick=()=>cmpAdd(b.dataset.cmpAdd));
}
function cmpRender(focus){
  const box=document.getElementById('cmp-box'); if(!box) return;
  const by={}; DATA.forEach(d=>{ by[d.code]=d; });
  const list=CMP.codes.map(c=>by[c]).filter(Boolean), full=list.length>=CMP_MAX;
  const stars=[...WATCH].filter(c=>by[c] && !CMP.codes.includes(c));
  const mixed = new Set(list.map(d=>d.rubric)).size>1;
  let h=`<h3>Compare companies</h3>
    <p class="sub">Up to ${CMP_MAX} companies side by side. A ✓ marks the best value in a row, only where better has a direction — market cap, institutional holding and CWIP are shown without a winner.</p>
    <div class="cmp-pick">
      <div class="cmp-add"><input type="search" id="cmp-q" autocomplete="off" placeholder="${full?`${CMP_MAX} is the most — remove one to add another`:'Add a company by name or code'}"${full?' disabled':''} aria-label="Add a company to compare"><div class="cmp-hits" id="cmp-hits"></div></div>
      ${list.length>1?'<button type="button" class="btn cmp-link" id="cmp-link" title="Copy a link that reopens this comparison">Copy link</button>':''}
      ${stars.length && !full?`<div class="cmp-stars"><span>From your watchlist</span>${stars.slice(0,8).map(c=>`<button type="button" data-cmp-add="${ea(c)}">+ ${esc(by[c].name)}</button>`).join('')}</div>`:''}
    </div>
    ${mixed?'<p class="caveat" style="margin-top:12px">These companies are scored on different rubrics, so their scores are not comparable and the score row has no winner.</p>':''}`;
  if(!list.length) h+=`<p class="cmp-empty">Search for a company above to start. Starred companies are offered here too.</p>`;
  else{
    h+=`${list.length===1?'<p class="cmp-empty">Add at least one more company to compare.</p>':''}
      <div class="cmp-wrap"><table class="cmp"><thead><tr><th>Metric</th>`
      + list.map(d=>`<th><button type="button" class="cmp-x" data-cmp-del="${ea(d.code)}" title="Remove from the comparison" aria-label="Remove ${ea(d.name)}">&times;</button><a href="#" data-co="${ea(d.code)}" title="Open its company page">${esc(d.name)}</a><small>${esc(shortT(base(d)))}</small></th>`).join('')
      + `</tr></thead><tbody>`;
    CMPROWS.forEach(r=>{
      if(r.h){ h+=`<tr class="cmp-grp"><td colspan="${list.length+1}">${r.h}</td></tr>`; return; }
      let best=null;
      /* never crown a winner on score when the companies straddle rubrics */
      const dir = (mixed && r.crossRubric) ? 0 : r.dir;
      if(dir && r.v){
        const vals=list.map(r.v).filter(v=>v!==null&&v!==undefined&&!isNaN(v));
        if(vals.length>1 && Math.max(...vals)!==Math.min(...vals)) best = dir>0 ? Math.max(...vals) : Math.min(...vals);
      }
      h+=`<tr><td>${r.l}</td>`+list.map(d=>{
        const v=r.v?r.v(d):null;
        const win = best!==null && v!==null && v!==undefined && Math.abs(v-best)<1e-9;
        return `<td class="${win?'best':''}${r.wrap?' cmp-ev':''}">${r.t(d)}</td>`;
      }).join('')+`</tr>`;
    });
    h+=`</tbody></table></div>`;
  }
  box.innerHTML=h;
  box.querySelectorAll('[data-cmp-add]').forEach(b=>b.onclick=()=>cmpAdd(b.dataset.cmpAdd));
  box.querySelectorAll('[data-cmp-del]').forEach(b=>b.onclick=()=>{ CMP.codes=CMP.codes.filter(c=>c!==b.dataset.cmpDel); cmpRender(); });
  box.querySelectorAll('[data-co]').forEach(a=>a.onclick=e=>{ e.preventDefault(); const c=a.dataset.co; closeModal(); openCompanyPage(c); });
  const lk=document.getElementById('cmp-link');
  if(lk) lk.onclick=async ()=>{ const url=location.origin+location.pathname+'#cmp='+CMP.codes.map(encodeURIComponent).join(',');
    try{ await navigator.clipboard.writeText(url); flash(lk,'✓ Copied'); }catch(e){ prompt('Copy this link', url); } };
  const q=document.getElementById('cmp-q');
  q.oninput=()=>{ CMP.q=q.value; cmpHits(); };
  q.onkeydown=e=>{ if(e.key==='Enter'){ const m=cmpMatches(); if(m.length){ e.preventDefault(); cmpAdd(m[0].code); } } };
  if(focus && !full) q.focus();
}

/* ---------- modal ---------- */
const modal=document.getElementById('modal'), mbody=document.getElementById('mbody');
function openModal(html){ modal.querySelector('.mbox').classList.remove('narrow','tr-box'); mbody.innerHTML=html; modal.classList.add('on'); modal.scrollTop=0;
  NavOverlay.open('modal', ()=>closeModal('hist')); }
/* how: 'ui' = the reader closed it (×, Esc, outside click) -- steps its history entry back off;
   'hist' = closed by the browser's Back; nothing = closed by code */
function closeModal(how){
  const was=modal.classList.contains('on');
  modal.classList.remove('on');
  if(!was || how==='hist') return;
  if(how==='ui') NavOverlay.uiClose('modal'); else NavOverlay.dropped('modal');
}
document.getElementById('mclose').onclick=()=>closeModal('ui');
modal.onclick=e=>{ if(e.target===modal) closeModal('ui'); };

/* The version history is no longer a section on the page, so the button opens it. */
document.getElementById('whatsnew').onclick=()=>{
  openModal(`<h3>Version history — what changed, and when</h3>
    <p class="sub">This file is a snapshot, not a live page. Current build <b>${esc(BUILD.version)}</b>, built ${esc(BUILD.built)}.</p>
    <ul class="vhist" style="margin-top:20px">`
    + BUILD.history.map(h=>`<li><b>${esc(h.v)} — ${esc(h.d)}</b><div class="vd">${h.v===BUILD.version?'current build':''}</div>
        <ul>${h.items.map(i=>`<li>${esc(i)}</li>`).join('')}</ul></li>`).join('')
    + `</ul>`);
};

/* ---------- reset: clears the search, tiles, filters, sliders and the NEW pill ---------- */
function clearFilters(){
  const wasBusy=BUSY; BUSY=true;
  SL.forEach((s,i)=>{ s.v = s.inv? s.max : s.min; const el=document.getElementById('si'+i); el.value=s.v; el.dispatchEvent(new Event('input')); });
  Object.keys(TG).forEach(k=>TG[k]=false);
  TILE=null;
  activeThemes=new Set(THEMES); syncChips();
  NEWSINCE=null; const nb=document.querySelector('[data-new]'); if(nb) nb.style.borderStyle='dashed';
  sortKey='final_score'; sortDir=-1;
  qIn.value=''; QUERY=''; QTERMS=[]; qWrap.classList.remove('has');
  CUR=-1;
  syncTgButtons();
  BUSY=wasBusy;
}
document.getElementById('reset').onclick=()=>{ clearFilters(); render(); };

