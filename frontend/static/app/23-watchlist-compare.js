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
        <button class="btn" id="wlcmp" title="Put them side by side (c)">Compare ${codes.length}</button>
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
  {l:'Composite score',    dir: 1, crossRubric:true, v:d=>nz(d.final_score), t:d=>fmt(d.final_score)+(d.rubric==='v4'?' <sup class="rub">v4</sup>':'')},
  {l:'Screen',             dir: 0, v:null,                            t:d=>`<span class="badge ${SCREENS[d.screen].cls}">${SCREENS[d.screen].lab}</span>`},
  {l:'Theme',              dir: 0, v:null,                            t:d=>esc(shortT(base(d)))},
  {l:'Market cap ₹cr',dir: 0, v:d=>nz(d.market_cap_cr),          t:d=>fmtI(d.market_cap_cr)},
  {l:'P/E',                dir:-1, v:d=>nz(d.pe),                     t:d=>fmt(d.pe)},
  {l:'ROCE %',             dir: 1, v:d=>nz(d.roce_pct),               t:d=>fmt(d.roce_pct)},
  {l:'ROE %',              dir: 1, v:d=>nz(d.roe_pct),                t:d=>fmt(d.roe_pct)},
  {l:'Promoter %',         dir: 1, v:d=>nz(d.promoter_pct),           t:d=>fmt(d.promoter_pct)},
  {l:'FII + DII %',        dir: 0, v:d=>(nz(d.fii_pct)||0)+(nz(d.dii_pct)||0), t:d=>fmt((nz(d.fii_pct)||0)+(nz(d.dii_pct)||0),2)},
  {l:'Retail holders',     dir:-1, v:d=>nz(d.num_shareholders),       t:d=>fmtI(d.num_shareholders)},
  {l:'CWIP % of net block',dir: 0, v:d=>nz(d.cwip_pct_net_block),     t:d=>nz(d.cwip_pct_net_block)===null?'—':fmt(d.cwip_pct_net_block,1)},
  {l:'Guidance %',         dir: 1, v:d=>nz(d.guidance_pct),           t:d=>nz(d.guidance_pct)===null?(d.guidance_flag?'n/q':'—'):fmt(d.guidance_pct,0)},
  {l:'Claim grade',        dir: 0, v:null,                            t:d=>d.claim_grade?`<span class="cg ${CG[d.claim_grade]||'cg-none'}">${esc(d.claim_grade)}</span>`:'<span class="nd">—</span>'},
  {l:'Signals',            dir: 0, v:null,                            t:d=>d.has_lens_data?sigBadges(d,false):'<span class="pend">pending</span>'},
];
function openCompare(){
  const byCode={}; DATA.forEach(d=>{ byCode[d.code]=d; });
  const list=[...WATCH].map(c=>byCode[c]).filter(Boolean);
  if(!list.length) return;
  const mixed = new Set(list.map(d=>d.rubric)).size>1;
  let h=`<h3>Side by side — ${list.length} pinned ${list.length===1?'company':'companies'}</h3>
    <p class="sub">The best value in a row is marked only where better has a direction. Market cap, institutional holding and CWIP are shown without a winner — on this board bigger is not better for any of them.</p>
    ${mixed?'<p class="caveat" style="margin-top:12px">Your pins mix the two rubrics. A <b>v4</b> score measures defensibility, a v3 score measures undiscovered quality — the two numbers are not comparable, and the score row is marked accordingly.</p>':''}
    <div style="overflow:auto;max-height:70vh"><table class="cmp"><thead><tr><th>Metric</th>`;
  h+=list.map(d=>`<th><a class="nm" style="display:inline;max-width:none" href="${scrURL(d)}" target="_blank" rel="noopener">${esc(d.name)} <span class="ext">↗</span></a></th>`).join('')+`</tr></thead><tbody>`;
  CMPROWS.forEach(r=>{
    let best=null;
    /* Never crown a winner on score when the pins straddle both rubrics - that is
       precisely the comparison the rest of the board refuses to make. */
    const dir = (mixed && r.crossRubric) ? 0 : r.dir;
    if(dir && r.v){
      const vals=list.map(r.v).filter(v=>v!==null&&v!==undefined&&!isNaN(v));
      if(vals.length>1) best = dir>0 ? Math.max(...vals) : Math.min(...vals);
    }
    h+=`<tr><td>${r.l}</td>`+list.map(d=>{
      const v=r.v?r.v(d):null;
      const win = best!==null && v!==null && v!==undefined && Math.abs(v-best)<1e-9;
      return `<td${win?' class="best"':''}>${r.t(d)}</td>`;
    }).join('')+`</tr>`;
  });
  h+=`</tbody></table></div>`;
  openModal(h);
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

