/* ==================================================================
   Market view — stage screen
   Built from /api/market/setups, which the daily chart job writes (see
   backend/app/setups.py): every board company's stage (Forming, Fresh
   breakouts, Climbing, Played out), its measures, and what changed since
   the last close. NIFTY 50 / SENSEX sit in the bar, live through Zerodha
   when connected and delayed otherwise.
   ================================================================== */
const BP_STAGES=[
  {k:'forming',  label:'Forming',         hint:'resting before a breakout',             title:'Forming — on watch',
   desc:'Strong stocks pausing in a tight, quiet range just under a ceiling, their trading drying up as they coil. A close above the pivot on heavy volume sets one off.'},
  {k:'fresh',    label:'Fresh breakouts', hint:'cleared the pivot in the last 5 sessions', title:'Fresh breakouts',
   desc:'Closed above the pivot on at least 1.4× their usual volume within the last five sessions, and still holding above the stop.'},
  {k:'climbing', label:'Climbing',        hint:'broke out earlier, still rising',       title:'Climbing',
   desc:'Broke out more than five sessions ago and still in the trade: never 8% under the pivot, never a close under the 50-day average.'},
  {k:'played',   label:'Played out',      hint:'this year\'s breakouts, stopped or trailed out', title:'Played out',
   desc:'Broke out this year, then either fell 8% under the pivot (stopped) or closed under the 50-day average (trailed out).'},
];
/* the IPO base screen reuses the stages; only the words change */
const BP_IPO_TEXT={
  forming: {hint:'IPO base, resting under the post-listing high', title:'IPO bases — on watch',
            desc:'Companies listed in the last two years, holding a base of three weeks or more under their post-listing high. The ones within 5% of it are flagged "on the verge"; a close above it on heavy volume is the breakout.'},
  fresh:   {hint:'cleared the post-listing high in the last 5 sessions', title:'Fresh IPO base breakouts',
            desc:'Recent listings that closed above their post-listing high on at least 1.4× usual volume within the last five sessions.'},
  climbing:{hint:'broke out of the IPO base, still rising', title:'Climbing out of the IPO base',
            desc:'Broke out of the IPO base more than five sessions ago and still in the trade.'},
  played:  {hint:'IPO base breakouts this year, stopped or trailed out', title:'IPO base breakouts — played out',
            desc:'Broke out of the IPO base this year, then fell 8% under the pivot or closed under the moving average.'},
};
/* The preset screens -- one engine, four definitions of a base (backend/app/setups.py).
   A company's VCP fields sit at the top level of setups.json; every other
   screen's sit under its key (a.ipo, a.bluesky, a.multiyear). */
const BP_SCREENS=[
  {k:'vcp', label:'Volatility Contraction Pattern (VCP)', short:'VCP', icon:'coil', tag:'a tight, quiet coil under a ceiling',
   what:'the pivot', pivot:'the pivot', mw:'broke out', mwTitle:'broke out',
   hero:"Spot the board's next leaders.", sub:(n,all)=>all ? `All ${all} actively traded NSE & BSE stocks are scanned after each trading day. Here are the few actually setting up. Pick a stage.` : 'Every company on the board is scanned after each trading day. Here are the few actually setting up. Pick a stage.'},
  {k:'bluesky', label:'Blue sky', short:'Blue sky', icon:'sun', tag:'basing at its high — no sellers above',
   what:'its base at an all-time high', pivot:'the all-time high', mw:'broke out', mwTitle:'broke out to a new high',
   hero:'Stocks with no sellers above them.', sub:(n,all)=>`${all ? `All ${all} actively traded NSE & BSE stocks, scanned` : `${n} board companies with a year or more of trading, scanned`} after each trading day. Here are the ones basing at, or breaking out from, the highest price they have traded. Pick a stage.`},
  {k:'multiyear', label:'Multi-year breakouts', short:'Multi-year breakouts', icon:'climb', tag:'clearing a year-plus base',
   what:'its multi-year base', pivot:'the multi-year high', mw:'broke out', mwTitle:'cleared a multi-year base',
   hero:'Catch stocks clearing a year-plus ceiling.', sub:(n,all)=>`${all ? `All ${all} actively traded NSE & BSE stocks, scanned` : `${n} board companies with a year or more of trading, scanned`} after each trading day. Here are the ones back near, or through, a high that held them for a year or more. Pick a stage.`},
  {k:'ipo', label:'IPO base', short:'IPO base', icon:'sprout', tag:'a young listing’s first base',
   what:'the IPO base', pivot:'the post-listing high', mw:'IPO base broke out', mwTitle:'IPO base broke out',
   hero:'Catch recent listings breaking out of their IPO base.', sub:(n,all)=>`${all ? `All ${all} actively traded NSE & BSE stocks, scanned` : `${n} board companies listed in the last two years, scanned`} after each trading day. Here are the recent listings basing under, or breaking out of, their post-listing high. Pick a stage.`},
];
const bpScreen = () => BP_SCREENS.find(x=>x.k===BP.screen) || BP_SCREENS[0];
const BP_SCREEN_TEXT={
  ipo: BP_IPO_TEXT,
  bluesky:{
    forming: {hint:'basing at its all-time high', title:'Blue sky — on watch',
              desc:'Strong stocks basing right at the highest price they have traded in our exchange data (back to January 2020): no earlier buyer is sitting above, waiting to sell at break-even. The ones within 5% of the pivot are flagged "on the verge"; a close above it on heavy volume takes them into blue sky.'},
    fresh:   {hint:'broke out to a new high in the last 5 sessions', title:'Fresh blue sky breakouts',
              desc:'Closed above a base at their all-time high on at least 1.4× their usual volume within the last five sessions, and still holding above the stop.'},
    climbing:{hint:'broke out into blue sky, still rising', title:'Climbing in blue sky',
              desc:'Broke out of a base at their all-time high more than five sessions ago and still in the trade: never 8% under the pivot, never a close under the 50-day average.'},
    played:  {hint:'this year\'s blue sky breakouts, stopped or trailed out', title:'Blue sky breakouts — played out',
              desc:'Broke out to a new all-time high this year, then either fell 8% under the pivot (stopped) or closed under the 50-day average (trailed out).'},
  },
  multiyear:{
    forming: {hint:'within 15% of a year-plus ceiling', title:'Multi-year bases — on watch',
              desc:'Stocks in an uptrend and back within 15% of a high that has capped them for a year or more (looking back up to five years), never more than 50% under it since. The ones within 5% are flagged "on the verge"; a close above it on heavy volume is the breakout.'},
    fresh:   {hint:'cleared a year-plus base in the last 5 sessions', title:'Fresh multi-year breakouts',
              desc:'Closed above a high that had held for a year or more, on at least 1.4× their usual volume, within the last five sessions — and still holding above the stop.'},
    climbing:{hint:'cleared a year-plus base, still rising', title:'Climbing out of a multi-year base',
              desc:'Cleared a year-plus base more than five sessions ago and still in the trade: never 8% under the pivot, never a close under the 50-day average.'},
    played:  {hint:'this year\'s multi-year breakouts, stopped or trailed out', title:'Multi-year breakouts — played out',
              desc:'Cleared a year-plus base this year, then either fell 8% under the pivot (stopped) or closed under the 50-day average (trailed out).'},
  },
};
const BP_SORTS={
  rs:   {l:'RS rating',              k:a=>a.rs,            dir:-1},
  pivot:{l:'Now vs pivot (%)',       k:a=>a.now_vs_pivot,  dir:-1},
  atr:  {l:'Tightening (ATR ratio)', k:a=>a.atr_ratio,     dir:1},
  dry:  {l:'Volume dry-up',          k:a=>a.vol_dryup,     dir:1},
  ud:   {l:'Up/down volume, net',    k:a=>a.updown,        dir:-1},
  age:  {l:'Base age',               k:a=>bpBase(a) && bpBase(a).weeks, dir:-1},
  high: {l:'From 52-week high',      k:a=>a.from_high,     dir:1},
  mcap: {l:'Market cap',             d:d=>nz(d.market_cap_cr), dir:-1},
  listed:{l:'Listing date (newest)', k:a=>a.listed?Date.parse(a.listed):null, dir:-1, ipo:true},
  bodate:{l:'Breakout date (newest)', k:a=>a.breakouts&&a.breakouts[0]?Date.parse(a.breakouts[0].date):null, dir:-1, ipo:true},
  bogain:{l:'Gain since breakout (%)', k:a=>a.breakouts&&a.breakouts[0]?a.breakouts[0].gain_pct:null, dir:-1, ipo:true},
};
const BP_INFO={
  rs:'Relative strength, 1–99: weighted 3/6/9/12-month return ranked against every liquid NSE stock. 90 means it beat 90% of them.',
  pivot:'Last close against the pivot — the ceiling of the base. Negative means still under it.',
  atr:'10-day average true range divided by the 50-day. Under 1× means the daily swings are tightening.',
  dry:'10-day average volume divided by the 50-day. Under 1× means trading is drying up.',
  ud:'Volume on up days minus volume on down days, over total volume, last 50 sessions. Above 0 means buyers are heavier.',
  high:'How far the last close is under the 52-week high.',
  squat:'Traded above the pivot but closed back under it in the last 10 sessions.',
  poke:'Closed above the pivot without breakout volume, then fell back under it.',
};
/* IPO base screen: companies whose latest IPO base breakout falls in a window */
const BP_BWINS=[['1w','1 week',7],['1m','1 month',30],['3m','3 months',91],['6m','6 months',182],['1y','1 year',365]];
const BP={data:null, loading:null, mkt:null, mktLoading:null, scope:'all', controls:false, screen:'vcp', stage:'forming', bwin:null, view:'cards', all:false, idx:null, kite:null, timers:{}, obs:null};
/* one company as the current screen sees it: shared measures + that screen's stage fields.
   The VCP stage fields at the top level are cleared first -- base, breakout and note
   are only present when a screen has them, so a spread alone would let VCP's show
   through on a stock that has none under this screen */
const BP_SCREEN_FIELDS=['stage','prev_stage','pivot','now_vs_pivot','flags','verge','base','breakout','note','breakouts'];
const bpView = a => {
  if(BP.screen==='vcp') return a;
  const v=a[BP.screen]; if(!v) return null;
  const out={...a}; BP_SCREEN_FIELDS.forEach(k=>{ delete out[k]; });
  return Object.assign(out, v);
};
const bpStageText = k => { const x=BP_STAGES.find(y=>y.k===k), o=(BP_SCREEN_TEXT[BP.screen]||{})[k]; return o ? {...x, ...o} : x; };
const bpBase = a => a.base || (a.breakout && {...a.breakout.base, pivot:a.breakout.pivot});
const bpInr = (v,d=2) => v==null ? '—' : '₹'+(+v).toLocaleString('en-IN',{maximumFractionDigits:d});
const bpPct = (v,d=2) => v==null ? '—' : `${v>=0?'+':''}${(+v).toFixed(d)}%`;
const bpVol = v => v==null ? '—' : v>=1e7 ? (v/1e7).toFixed(1)+'Cr' : v>=1e5 ? (v/1e5).toFixed(1)+'L' : v>=1e3 ? (v/1e3).toFixed(1)+'K' : String(v);
const bpSym = d => d.nse_code && !/^\d+$/.test(d.nse_code) ? d.nse_code : d.code;
const bpByCode = {}; DATA.forEach(d=>{ bpByCode[d.code]=d; });
/* "All NSE & BSE": the same four screens over every actively traded stock
   outside the board (/api/market/setups-all, written with Screen any Chart's
   universe). Those stocks get a light record here -- name, symbol, exchange --
   since they have no theme, market cap or scorecard. */
const bpStock = code => (BP.data && BP.data.stocks && BP.data.stocks[code]) || (BP.mkt && BP.mkt.stocks && BP.mkt.stocks[code]) || null;
function bpMktLoad(){
  BP.mktLoading = BP.mktLoading || fetchJSON('/api/market/setups-all').catch(()=>({stocks:{},feed:[]})).then(j=>{
    Object.entries(j.stocks||{}).forEach(([k,x])=>{
      if(!bpByCode[k]) bpByCode[k]={code:k, universe:true, name:x.name||x.symbol||k, nse_code:x.symbol, exchange:x.exchange,
        _n:((x.name||'')+' '+(x.symbol||'')).toLowerCase()};
    });
    BP.mkt=j;
    return j;
  });
  return BP.mktLoading;
}

function openMarket(){
  bpStatus(); bpIndices();
  /* BP.data may already be here from another page (Screen any Chart, Reports)
     without Market view's controls ever having been built */
  if(!BP.data || !BP.controls || (BP.scope==='all' && !BP.mkt)){
    document.getElementById('bp-results').innerHTML='<p class="bp-empty">Loading the scan…</p>';
    BP.loading = BP.loading || fetchJSON('/api/market/setups').catch(()=>({stocks:{},feed:[],counts:{},market_breakouts:[]})).then(j=>{ BP.data=j; });
    Promise.all([BP.loading, BP.scope==='all' ? bpMktLoad() : null]).then(()=>{
      if(!BP.controls) bpControls();
      if(VIEW==='market') bpRender();
    });
  } else bpRender();
}
function bpSchedule(name, fn, ms){
  clearTimeout(BP.timers[name]);
  BP.timers[name]=setTimeout(()=>{ if(VIEW!=='market') return; if(document.hidden){ bpSchedule(name,fn,ms); return; } fn(); }, ms);
}
document.addEventListener('visibilitychange',()=>{ if(!document.hidden && VIEW==='market'){ bpStatus(); bpIndices(); } });

function bpControls(){
  BP.controls=true;
  const th=document.getElementById('bp-theme'), so=document.getElementById('bp-sort'), scp=document.getElementById('bp-scope');
  scp.value=BP.scope;
  scp.onchange=()=>{
    BP.scope=scp.value; BP.all=false;
    if(BP.scope==='all' && !BP.mkt){
      document.getElementById('bp-results').innerHTML='<p class="bp-empty">Loading every NSE &amp; BSE stock…</p>';
      bpMktLoad().then(()=>{ if(VIEW==='market') bpRender(); });
    } else bpRender();
  };
  th.innerHTML='<option value="">All themes</option>'+THEMES.map(t=>`<option value="${esc(t)}">${esc(shortT(t))}</option>`).join('');
  const fillSorts=()=>{
    so.innerHTML=Object.entries(BP_SORTS).filter(([,v])=>!v.ipo||BP.screen==='ipo').map(([k,v])=>`<option value="${k}">${v.l}</option>`).join('');
    /* IPO base: closest to its breakout first */
    so.value = BP.screen==='ipo' ? 'pivot' : 'rs';
  };
  fillSorts();
  bpScreenMenu(k=>{ BP.screen=k; BP.bwin=null; BP.all=false; fillSorts(); bpMarketChip(); bpRender(); });
  let t=0;
  th.onchange=()=>{ BP.all=false; bpRender(); };
  so.onchange=()=>bpRender();
  document.getElementById('bp-find').oninput=()=>{ clearTimeout(t); t=setTimeout(()=>{ BP.all=false; bpRender(); },120); };
  document.getElementById('bp-cards-btn').onclick=()=>{ BP.view='cards'; bpRender(); };
  document.getElementById('bp-list-btn').onclick=()=>{ BP.view='list'; bpRender(); };
  document.getElementById('bp-csv').onclick=bpCsv;
  document.getElementById('bp-how').onclick=bpHow;
  const j=BP.data;
  document.getElementById('bp-upd').innerHTML = j.as_of ? `<i></i>Updated · ${galDay(j.as_of)}` : '';
  bpMarketChip();
}
/* "Screen ▾" -- the preset screens menu. onPick(key) runs when a different screen is chosen. */
function bpScreenMenu(onPick){
  const wrap=document.getElementById('bp-scr'), btn=document.getElementById('bp-scr-btn'), menu=document.getElementById('bp-scr-menu');
  const paint=()=>{
    const cur=bpScreen();
    btn.innerHTML=`<span class="bp-scr-ic">${icon(cur.icon)}</span><span>${esc(cur.short)}</span><span class="bp-scr-caret" aria-hidden="true">▾</span>`;
    menu.innerHTML=`<div class="bp-scr-head">Preset screens</div>`+BP_SCREENS.map(x=>`
      <button type="button" role="menuitemradio" aria-checked="${x.k===cur.k}" class="bp-scr-item${x.k===cur.k?' on':''}" data-bp-scr="${x.k}">
        <span class="bp-scr-ic">${icon(x.icon)}</span><span class="bp-scr-txt"><b>${esc(x.label)}</b><small>${esc(x.tag)}</small></span><span class="bp-scr-chev" aria-hidden="true">›</span>
      </button>`).join('');
  };
  const items=()=>[...menu.querySelectorAll('[data-bp-scr]')];
  const close=focusBtn=>{ if(menu.hidden) return; menu.hidden=true; btn.setAttribute('aria-expanded','false'); if(focusBtn) btn.focus(); };
  const open=()=>{
    menu.hidden=false; btn.setAttribute('aria-expanded','true');
    /* anchored under the button, but kept inside the 16px page gutter on narrow screens */
    menu.style.left='0px';
    const r=menu.getBoundingClientRect(), over=r.right-(document.documentElement.clientWidth-16);
    if(over>0) menu.style.left=`${-Math.max(0, Math.min(over, r.left-16))}px`;
    (menu.querySelector('.bp-scr-item.on')||items()[0]).focus();
  };
  paint();
  btn.onclick=()=>menu.hidden?open():close();
  menu.onclick=e=>{
    const it=e.target.closest('[data-bp-scr]'); if(!it) return;
    const k=it.dataset.bpScr, changed=k!==BP.screen;
    close(true);
    if(changed){ onPick(k); paint(); }
  };
  menu.onkeydown=e=>{
    const list=items(), i=list.indexOf(document.activeElement);
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){ e.preventDefault(); list[(i+(e.key==='ArrowDown'?1:-1)+list.length)%list.length].focus(); }
    else if(e.key==='Escape'){ e.preventDefault(); close(true); }
    else if(e.key==='Tab') close(false);
  };
  if(!wrap.dataset.wired){
    wrap.dataset.wired='1';
    document.addEventListener('click',e=>{ if(!wrap.contains(e.target)) close(false); });
  }
}

function bpMarketChip(){
  const j=BP.data, mw=document.getElementById('bp-mw');
  const n=(j[BP.screen==='vcp'?'market_breakouts':'market_breakouts_'+BP.screen]||[]).length;
  mw.hidden=!j.as_of;
  mw.innerHTML=`↗ ${n} ${bpScreen().mw} market-wide ›`;
  mw.onclick=bpMarketWide;
}

/* the companies in scope (the board, or the board plus every other NSE/BSE stock in a setup) that pass the theme + find filters */
function bpPool(){
  const th=document.getElementById('bp-theme').value, q=document.getElementById('bp-find').value.trim().toLowerCase();
  const src=Object.entries(BP.data.stocks||{}).concat(BP.scope==='all' && BP.mkt ? Object.entries(BP.mkt.stocks||{}) : []);
  return src.map(([code,a])=>[code,bpView(a)]).filter(([code,v])=>{
    const d=bpByCode[code]; if(!d || !v) return false;
    if(th && base(d)!==th) return false;
    if(q && !d._n.includes(q)) return false;
    return true;
  });
}
function bpRows(){
  const so=BP_SORTS[document.getElementById('bp-sort').value]||BP_SORTS.rs;
  const val=([code,a])=>so.d ? so.d(bpByCode[code]) : so.k(a);
  const inList = BP.bwin ? (([,a])=>bpInWindow(a,BP.bwin)) : (([,a])=>a.stage===BP.stage);
  return bpPool().filter(inList).sort((x,y)=>{
    const a=val(x), b=val(y);
    if(a==null && b==null) return 0; if(a==null) return 1; if(b==null) return -1;
    return (a-b)*so.dir;
  });
}

function bpRender(){
  if(!BP.data) return;
  const pool=bpPool(), counts={};
  pool.forEach(([,a])=>{ counts[a.stage]=(counts[a.stage]||0)+1; });
  document.getElementById('bp-stages').innerHTML=BP_STAGES.map(x=>bpStageText(x.k)).map(s=>`
    <button type="button" class="bp-stage${s.k===BP.stage&&!BP.bwin?' on':''}" data-bp-stage="${s.k}">
      <span class="bp-tap">tap to view ›</span><span class="stage-ic">${icon({forming:'coil',fresh:'rocket',climbing:'mountain',played:'done'}[s.k])}</span><b>${counts[s.k]||0}</b><span>${s.label}</span><small>${s.hint}</small>
    </button>`).join('');
  document.querySelector('.bp-hero h2').textContent = BP.scope==='all' ? bpScreen().hero.replace("the board's","the market's") : bpScreen().hero;
  document.querySelector('.bp-hero .bp-sub').textContent = bpScreen().sub(pool.length, BP.scope==='all' && BP.mkt ? fmtI((BP.mkt.scanned||0)+Object.keys(BP.data.stocks||{}).length) : null);
  document.querySelectorAll('[data-bp-stage]').forEach(b=>b.onclick=()=>{
    BP.stage=b.dataset.bpStage; BP.all=false;
    if(BP.bwin){ BP.bwin=null; document.getElementById('bp-sort').value='pivot'; }
    bpRender();
  });
  bpBwinBar(pool);

  const codes=new Set(pool.map(([c])=>c));
  const feed=(BP.data.feed||[]).concat(BP.scope==='all' && BP.mkt ? BP.mkt.feed||[] : [])
    .filter(f=>codes.has(f.code) && (f.screen||'vcp')===BP.screen)
    .sort((x,y)=>x.order-y.order || Math.abs(y.chg_pct||0)-Math.abs(x.chg_pct||0));
  document.getElementById('bp-feed').innerHTML=`<h3><i>⟲</i>What changed since last close?</h3>
    ${feed.length ? feed.slice(0,3).map(bpFeedItem).join('') : '<p class="bp-empty" style="padding:14px">Nothing changed stage in the last session.</p>'}
    ${feed.length>3?`<button type="button" class="bp-link" id="bp-full-feed">Show the full feed (${feed.length}) ›</button>`:''}`;
  document.querySelectorAll('#bp-feed [data-bp-code]').forEach(b=>b.onclick=()=>openChart(b.dataset.bpCode));
  const ff=document.getElementById('bp-full-feed'); if(ff) ff.onclick=()=>bpFullFeed(feed);

  const win=BP.bwin && BP_BWINS.find(w=>w[0]===BP.bwin);
  const stage=win ? {label:`breakouts in the last ${win[1]}`, title:`IPO base breakouts — last ${win[1]}`,
    desc:`Recent listings whose latest IPO base breakout — a close above the post-listing high on at least 1.4× usual volume — came in the last ${win[1]} (to ${galDay(BP.data.as_of)}). Each card says how far it has run since and whether it is still in the trade.`} : bpStageText(BP.stage);
  const rows=bpRows();
  document.getElementById('bp-list-title').textContent=stage.title;
  document.getElementById('bp-list-n').textContent=rows.length;
  document.getElementById('bp-desc').textContent=stage.desc;
  document.getElementById('bp-cards-btn').classList.toggle('on',BP.view==='cards');
  document.getElementById('bp-list-btn').classList.toggle('on',BP.view==='list');
  const box=document.getElementById('bp-results');
  if(!rows.length){ box.innerHTML=`<p class="bp-empty">No ${BP.scope==='all'?'stock':'board company'} is in "${esc(stage.label)}" ${document.getElementById('bp-theme').value||document.getElementById('bp-find').value?'with these filters':'right now'}.</p>`; return; }

  if(BP.view==='list'){
    box.innerHTML=`<div class="bp-table-wrap"><table class="bp-table"><thead><tr>
      <th>Company</th><th>Price</th><th>Chg</th><th>RS</th><th>vs pivot</th><th>Tightening</th><th>Dry-up</th><th>Up/down</th><th>Base (wks)</th><th>From 52w high</th><th>M-cap ₹cr</th></tr></thead><tbody>
      ${rows.map(([code,a])=>{ const d=bpByCode[code], b=bpBase(a); return `<tr data-bp-code="${esc(code)}">
        <td><b>${esc(d.name)}</b> <span class="bpc-sym">${esc(bpSym(d))}</span></td>
        <td>${bpInr(a.last.c)}</td><td class="${a.last.chg_pct>=0?'up':'dn'}">${bpPct(a.last.chg_pct)}</td>
        <td>${a.rs??'—'}</td><td>${a.now_vs_pivot==null?'—':bpPct(a.now_vs_pivot,1)}</td>
        <td>${a.atr_ratio==null?'—':a.atr_ratio.toFixed(2)+'×'}</td><td>${a.vol_dryup==null?'—':a.vol_dryup.toFixed(2)+'×'}</td>
        <td>${a.updown==null?'—':a.updown.toFixed(2)}</td><td>${b?b.weeks:'—'}</td>
        <td>${a.from_high==null?'—':a.from_high+'%'}</td><td>${fmtI(d.market_cap_cr)}</td></tr>`; }).join('')}
      </tbody></table></div>`;
    box.querySelectorAll('[data-bp-code]').forEach(tr=>tr.onclick=()=>openChart(tr.dataset.bpCode));
    return;
  }

  const shown=BP.all?rows:rows.slice(0,6);
  box.innerHTML=`<div class="bp-cards">${shown.map(([code,a])=>bpCard(code,a)).join('')}</div>
    ${rows.length>6?`<button type="button" class="bp-more" id="bp-more">${BP.all?'Show fewer':`Show all ${rows.length} ${stage.label.toLowerCase()} ›`}</button>`:''}`;
  const more=document.getElementById('bp-more'); if(more) more.onclick=()=>{ BP.all=!BP.all; bpRender(); };
  box.querySelectorAll('[data-bp-tech]').forEach(b=>b.onclick=()=>openChart(b.dataset.bpTech));
  box.querySelectorAll('[data-bp-star]').forEach(b=>b.onclick=()=>{ togglePin(b.dataset.bpStar); const on=WATCH.has(b.dataset.bpStar); b.classList.toggle('on',on); b.textContent=on?'★':'☆'; });
  box.querySelectorAll('[data-bp-theme]').forEach(b=>b.onclick=()=>{ document.getElementById('bp-theme').value=b.dataset.bpTheme; BP.all=false; bpRender(); });
  box.querySelectorAll('[data-bp-share]').forEach(b=>b.onclick=()=>bpShare(b));
  if(BP.obs) BP.obs.disconnect();
  BP.obs=new IntersectionObserver(es=>es.forEach(e=>{ if(e.isIntersecting){ BP.obs.unobserve(e.target); bpDrawChart(e.target); } }),{rootMargin:'400px 0px'});
  box.querySelectorAll('[data-bp-chart]').forEach(el=>{ el.onclick=()=>openChart(el.dataset.bpChart); BP.obs.observe(el); });
}

/* latest IPO base breakout within the window, counted in calendar days to the scan date */
function bpInWindow(a, key){
  const w=BP_BWINS.find(x=>x[0]===key), bo=a.breakouts&&a.breakouts[0];
  if(!w || !bo) return false;
  return (Date.parse(BP.data.as_of)-Date.parse(bo.date))/864e5 <= w[2];
}
function bpBwinBar(pool){
  const bar=document.getElementById('bp-bwins');
  bar.hidden = BP.screen!=='ipo';
  if(bar.hidden){ bar.innerHTML=''; return; }
  bar.innerHTML=`<span class="bp-bwins-lab">IPO base breakouts in the last</span>${BP_BWINS.map(([k,l])=>{
      const n=pool.filter(([,a])=>bpInWindow(a,k)).length;
      return `<button type="button" class="bp-bwin${BP.bwin===k?' on':''}" data-bp-bwin="${k}">${l} <span>${n}</span></button>`;
    }).join('')}`;
  bar.querySelectorAll('[data-bp-bwin]').forEach(b=>b.onclick=()=>{
    BP.bwin = BP.bwin===b.dataset.bpBwin ? null : b.dataset.bpBwin;
    BP.all=false;
    document.getElementById('bp-sort').value = BP.bwin ? 'bodate' : 'pivot';
    bpRender();
    if(BP.bwin) document.getElementById('bp-list-title').scrollIntoView({behavior:'smooth',block:'start'});
  });
}

function bpFeedItem(f){
  return `<button type="button" class="bp-fi" data-bp-code="${esc(f.code)}"><span><b>${esc(f.name||f.code)}</b> ${esc(f.text)}</span>
    <span class="bp-fpx">${bpInr(f.close)} <span class="${(f.chg_pct||0)>=0?'up':'dn'}">${bpPct(f.chg_pct,1)}</span></span></button>`;
}

function bpCard(code,a){
  const d=bpByCode[code], l=a.last, b=bpBase(a), on=WATCH.has(code), bo=a.breakout;
  const m=(label,info,val)=>`<div><span>${label}<i class="bpc-i" title="${esc(info)}">i</i></span><b>${val}</b></div>`;
  const ipo=BP.screen==='ipo' && a.listed, what=bpScreen().what;
  let note=a.note||'';
  const wb = BP.bwin && a.breakouts && a.breakouts[0];
  if(wb){
    const st = wb.status==='active' ? 'still in the trade' : wb.status==='rolled' ? 'broke out again from a later base'
             : `${wb.status==='stopped'?'stopped out':'trailed out'} ${_bpDay(wb.exit.date)} (${bpPct(wb.exit.result_pct,1)})`;
    note=`Broke out of the IPO base ${_bpDay(wb.date)} (${wb.sessions_ago} session${wb.sessions_ago===1?'':'s'} ago) on ${wb.vol_x}× volume · ${bpPct(wb.gain_pct,1)} since, best ${bpPct(wb.best_pct,1)} · ${st}`;
  } else if(!note && bo){
    if(a.stage==='fresh') note=`Broke out of ${what} ${_bpDay(bo.date)} on ${bo.vol_x}× usual volume — ${bpPct(bo.gain_pct,1)} from the pivot`;
    else if(a.stage==='climbing') note=`Broke out of ${what} ${_bpDay(bo.date)} — ${bpPct(bo.gain_pct,1)} since, ${bo.sessions} sessions in`;
    else if(a.stage==='played' && bo.exit) note=`Broke out ${_bpDay(bo.date)} → ${bo.exit.reason==='stopped'?'stopped out':'trailed out'} ${_bpDay(bo.exit.date)} (${bpPct(bo.exit.result_pct,1)})`;
  }
  const flags=(a.verge?[`<span class="bpc-flag verge" title="Forming and within 5% of the pivot">🔥 on the verge — ${Math.abs(a.now_vs_pivot)}% under ${bpScreen().pivot}</span>`]:[])
    .concat((a.flags||[]).map(fl=>fl==='squat'
      ? `<span class="bpc-flag" title="${esc(BP_INFO.squat)}">⚑ squat</span>`
      : `<span class="bpc-flag bad" title="${esc(BP_INFO.poke)}">✕ failed poke</span>`)).join('');
  const listedLine = ipo ? `<div class="bpc-listed">Listed ${galDay(a.listed)} · ${a.sessions_listed} sessions ago · post-listing high ${bpInr(a.listing_high)} (${a.from_listing_high}% above today)</div>` : '';
  return `<article class="bpc">
    <div class="bpc-top">
      <div style="min-width:0">
        <div class="bpc-title"><span class="bpc-name">${esc(d.name)}</span><span class="bpc-sym">${esc(bpSym(d))}</span>
          ${d.universe?'':`<button type="button" class="bpc-star${on?' on':''}" data-bp-star="${esc(code)}" title="${on?'Remove from':'Add to'} watchlist">${on?'★':'☆'}</button>`}</div>
        <div class="bpc-ind">${d.universe?`${esc(d.exchange||'')} · not on the board`:`<button type="button" data-bp-theme="${esc(base(d))}">${esc(shortT(base(d)))}</button>${d.industry||d.sector?` · ${esc(d.industry||d.sector)}`:''}`}</div>
      </div>
      <div class="bpc-right"><button type="button" class="bpc-tech" data-bp-tech="${esc(code)}">📈 Tech chart ›</button>
        <div class="bpc-px">${bpInr(l.c)} <span class="${l.chg_pct>=0?'up':'dn'}">(${bpPct(l.chg_pct)})</span></div></div>
    </div>
    ${listedLine}
    <div class="bpc-ohlc"><b>${esc(a.asof)}</b><span>O ${(+l.o).toFixed(2)}</span><span>H ${(+l.h).toFixed(2)}</span><span>L ${(+l.l).toFixed(2)}</span><span>C ${(+l.c).toFixed(2)}</span><span class="${l.chg_pct>=0?'up':'dn'}">(${bpPct(l.chg_pct)})</span><span>Vol ${bpVol(l.v)}</span><span>RS ${a.rs??'—'}</span></div>
    <div class="bpc-chart" data-bp-chart="${esc(code)}" title="Open the full chart"><span class="gc-skel"></span></div>
    <div class="bpc-m">
      ${m('RS rating',BP_INFO.rs,a.rs??'—')}
      ${m('Now vs pivot (%)',BP_INFO.pivot,a.now_vs_pivot==null?'—':bpPct(a.now_vs_pivot,1))}
      ${m('Tightening (ATR ratio)',BP_INFO.atr,a.atr_ratio==null?'—':a.atr_ratio.toFixed(2)+'×')}
      ${m('Volume dry-up',BP_INFO.dry,a.vol_dryup==null?'—':a.vol_dryup.toFixed(2)+'×')}
      ${m('Up/down volume, net',BP_INFO.ud,a.updown==null?'—':a.updown.toFixed(2))}
      ${m('From 52-week high',BP_INFO.high,a.from_high==null?'—':a.from_high+'%')}
    </div>
    ${flags?`<div class="bpc-flags">${flags}</div>`:''}
    ${note?`<div class="bpc-note">${esc(note)}</div>`:''}
    <div class="bpc-foot"><button type="button" class="bp-btn" data-bp-share="${esc(code)}">⤴ Share</button>
      <span class="bpc-foot-r">${b?`<span class="bpc-stage">${b.weeks}-week base · ${esc(bpInr(b.pivot||a.pivot))} pivot</span>`:''}<span class="bpc-mood ${a.mood==='Powering up'?'up':'dn'}">${a.mood==='Powering up'?'▲':'▼'} ${esc(a.mood)}</span></span></div>
  </article>`;
}
function _bpDay(iso){ const [y,mo,dd]=String(iso).split('-').map(Number); return `${dd} ${GMONTHS[mo-1]}`; }

function bpDrawChart(el){
  const code=el.dataset.bpChart, a=bpView(bpStock(code));
  galFetch(code).then(()=>{
    const ser=GSERIES.get(code);
    if(!ser || ser.missing || !ser.rows){ el.innerHTML='<span class="gc-empty">No price data</span>'; return; }
    const wb = BP.bwin && a.breakouts && a.breakouts[0];
    const b = wb ? {...wb.base, pivot:wb.pivot} : bpBase(a);
    /* an IPO base card shows the stock's life since listing (up to ~14 months); a
       multi-year card the whole base, a year or more; blue sky the year it topped */
    const ipoCard = BP.screen==='ipo' && a.listed;
    const sessions = Math.min(ser.rows.length, ipoCard ? 300
      : BP.screen==='multiyear' ? Math.max(300, Math.round(((b&&b.weeks)||0)*5)+40)
      : BP.screen==='bluesky' ? 250 : 125);
    el.innerHTML=candleSVG(ser.rows,{w:600,h:230,sessions,axis:true,isoAxis:true,ma:false,hi52:false,volColor:true,
      pivot:wb?wb.pivot:a.pivot, box:b?{start:b.start,end:b.end,low:b.low,high:b.pivot||a.pivot,label:`${ipoCard?'IPO base ':''}${b.weeks} wks`}:null});
  });
}

async function bpShare(btn){
  const code=btn.dataset.bpShare, a=bpView(bpStock(code)), d=bpByCode[code];
  const stage=a.stage && bpStageText(a.stage);
  const text=`${d.name} (${bpSym(d)}) — ${stage?stage.label:'no setup'} · ${bpInr(a.last.c)} ${bpPct(a.last.chg_pct)} · pivot ${bpInr(a.pivot)} (${a.now_vs_pivot==null?'—':bpPct(a.now_vs_pivot,1)}) · RS ${a.rs??'—'} · ${galDay(a.asof)}`;
  try{ await navigator.clipboard.writeText(text); flash(btn,'✓ Copied'); }
  catch(e){ openModal(`<h3>Share</h3><p class="quote" style="margin-top:12px">${esc(text)}</p>`); }
}

function bpCsv(){
  const rows=bpRows(); if(!rows.length) return;
  const head=['Company','Symbol','Theme','Screen','Stage','On the verge','Listed','Latest breakout','Breakout status','Gain since breakout %','Close','Change %','RS','Pivot','Now vs pivot %','ATR ratio','Volume dry-up','Up/down net','Base weeks','From 52w high %','Market cap cr','As of'];
  const lines=[head.join(',')].concat(rows.map(([code,a])=>{ const d=bpByCode[code], b=bpBase(a);
    return [d.name,bpSym(d),shortT(base(d)),bpScreen().short,a.stage,a.verge?'yes':'',a.listed||'',(a.breakouts&&a.breakouts[0]||{}).date||'',(a.breakouts&&a.breakouts[0]||{}).status||'',(a.breakouts&&a.breakouts[0]||{}).gain_pct??'',a.last.c,a.last.chg_pct,a.rs,a.pivot,a.now_vs_pivot,a.atr_ratio,a.vol_dryup,a.updown,b&&b.weeks,a.from_high,d.market_cap_cr,a.asof].map(csvCell).join(','); }));
  const url=URL.createObjectURL(new Blob(['﻿'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a'); link.href=url; link.download=`market-view-${BP.screen}-${BP.bwin?'breakouts-'+BP.bwin:BP.stage}-${BP.data.as_of}.csv`;
  document.body.appendChild(link); link.click(); link.remove(); setTimeout(()=>URL.revokeObjectURL(url),4000);
}

function bpFullFeed(feed){
  openModal(`<h3>What changed since last close — ${galDay(BP.data.as_of)}</h3>
    <p class="mp">Stage changes in the latest session, then new 52-week highs and lows on the board.</p>
    <div style="margin-top:14px">${feed.map(bpFeedItem).join('')}</div>`);
  mbody.querySelectorAll('[data-bp-code]').forEach(b=>b.onclick=()=>openChart(b.dataset.bpCode));
}

function bpMarketWide(){
  const sc=BP.screen, list=BP.data[sc==='vcp'?'market_breakouts':'market_breakouts_'+sc]||[];
  const liquid=`Every liquid NSE stock (${fmtI(BP.data.universe)} with over ₹1 crore traded a day)`;
  const why={
    vcp:`${liquid} that closed above its base's pivot on at least 1.4× its usual volume in the latest session, while in an uptrend.`,
    ipo:`${liquid} listed in the last two years that closed above its post-listing high, after a base of three weeks or more, on at least 1.4× its usual volume in the latest session.`,
    bluesky:`${liquid} with a year or more of trading that closed above a base at the highest price it has traded (back to January 2020), on at least 1.4× its usual volume in the latest session, while in an uptrend.`,
    multiyear:`${liquid} that closed above a high which had held it for a year or more, on at least 1.4× its usual volume in the latest session, while in an uptrend.`,
  }[sc];
  openModal(`<h3>↗ ${list.length} ${bpScreen().mwTitle} market-wide — ${galDay(BP.data.as_of)}</h3>
    <p class="mp">${why} Stocks also on your board are marked.</p>
    ${list.length?`<div class="bp-table-wrap" style="margin-top:14px"><table class="bp-table"><thead><tr><th>Company</th><th>Close</th><th>Chg</th><th>Pivot</th><th>Above pivot</th><th>Volume</th></tr></thead><tbody>
      ${list.map(x=>`<tr${x.on_board?' data-bp-mw="1"':''}><td><b>${esc(x.name)}</b> <span class="bpc-sym">${esc(x.symbol)}</span>${x.on_board?' <span class="asme-tag">On board</span>':''}</td>
        <td>${bpInr(x.close)}</td><td class="${x.chg_pct>=0?'up':'dn'}">${bpPct(x.chg_pct)}</td><td>${bpInr(x.pivot)}</td><td>${bpPct(x.above_pct,1)}</td><td>${x.vol_x}×</td></tr>`).join('')}
      </tbody></table></div>`:'<p class="bp-empty" style="margin-top:14px">No breakouts market-wide in the latest session.</p>'}`);
}

function bpHow(){
  openModal(`<h3>How these are found</h3>
    <p class="mp">After every trading day the chart job rebuilds each board company's split-adjusted daily candles from the NSE/BSE closing files and runs the same fixed rules over them. Nothing is picked by hand.</p>
    <table class="cmp" style="margin-top:12px"><tbody>
      <tr><td><b>Base &amp; pivot</b></td><td>The highest high of the last ~6 months is the pivot. It is a base when that high is at least 3 weeks old, the pullback from it is at most 35%, and the stock ran up at least 25% into it.</td></tr>
      <tr><td><b>Breakout</b></td><td>The first close above the pivot on at least 1.4× the 50-day average volume.</td></tr>
      <tr><td><b>Exit</b></td><td>Stopped when the price trades 8% under the pivot; trailed out on a close under the 50-day average.</td></tr>
      <tr><td><b>Forming</b></td><td>In a base, within 15% under the pivot, above the 200-day average with the 50-day above the 200-day — or building a new base after an earlier breakout.</td></tr>
      <tr><td><b>Fresh / Climbing</b></td><td>Broke out and not exited: within the last 5 sessions, or earlier.</td></tr>
      <tr><td><b>Played out</b></td><td>Broke out this year and has since been stopped or trailed out.</td></tr>
      <tr><td><b>Blue sky screen</b></td><td>A base as above whose pivot is also the highest price the stock has traded in our exchange data (back to January 2020), so no earlier buyer sits above it waiting to sell at break-even. Needs a year or more of trading. A company that listed before 2020 may have traded higher before then.</td></tr>
      <tr><td><b>Multi-year breakouts screen</b></td><td>The pivot is the highest high of up to five years, set at least a year ago and never cleared since; a base needs the stock held no more than 50% under it. Forming, as above, also needs the uptrend.</td></tr>
      <tr><td><b>IPO base screen</b></td><td>Companies listed in the last two years, dated by the first session any of their identifiers (ISIN, NSE or BSE ticker) appears in the exchange files, so renames, splits and a later second listing are not counted as an IPO. The pivot is the highest price since listing; a base needs at least 3 weeks under it and at most a 50% pullback. Usual volume ignores the first 5 sessions after listing.</td></tr>
      <tr><td><b>On the verge</b></td><td>Forming and within 5% of the pivot.</td></tr>
      <tr><td><b>RS rating</b></td><td>${esc(BP_INFO.rs)}</td></tr>
      <tr><td><b>Powering up / Cooling off</b></td><td>Last close above / below the close five sessions earlier.</td></tr>
    </tbody></table>`);
}

/* ---- NIFTY 50 / SENSEX chips and the Zerodha connection ---- */
async function bpStatus(){
  try{ BP.kite=await fetchJSON('/api/kite/status'); }catch(e){ BP.kite={configured:false,connected:false}; }
  const k=BP.kite, box=document.getElementById('bp-conn');
  if(k.connected) box.innerHTML=`<span class="bp-upd"><i></i>NIFTY &amp; SENSEX live via Zerodha${k.user?' · '+esc(k.user):''}</span>`;
  else if(k.configured) box.innerHTML=`<span>Index prices delayed · </span><button class="bp-link" id="bp-connect" type="button">Connect Zerodha</button>`;
  else box.innerHTML='<span title="Set KITE_API_KEY, KITE_API_SECRET and KITE_ADMIN_KEY on the server">Index prices delayed (Zerodha not set up)</span>';
  const c=document.getElementById('bp-connect'); if(c) c.onclick=bpConnect;
  bpSchedule('status', bpStatus, 5*60*1000);
}
function bpConnect(){
  const admin=!!(ME&&ME.is_admin), cb=location.origin+'/api/kite/callback';
  const keyInput=id=>admin?'':`<input id="${id}" type="password" autocomplete="current-password" placeholder="Admin key (KITE_ADMIN_KEY)" class="bp-find" required>`;
  openModal(`<h3>Connect Zerodha</h3>
    <p class="mp">Zerodha asks for a login once a day; the session lasts until 6 a.m. the next morning.</p>
    <h4 class="bp-kh">1. Log in with Zerodha</h4>
    <p class="mp">Needs your Kite app's Redirect URL set to <code class="bp-cb">${esc(cb)}</code></p>
    <form id="bp-key-form" class="bp-key">${keyInput('bp-key')}<button class="bp-mw" type="submit">Continue to Zerodha</button></form>
    <h4 class="bp-kh">2. Or paste a request token</h4>
    <p class="mp">If Zerodha sends you somewhere else after logging in, copy the <b>request_token</b> from that page's address (or the whole address) and paste it here. A token works once, within a few minutes.</p>
    <form id="bp-tok-form" class="bp-key">${keyInput('bp-key2')}<input id="bp-tok" type="text" autocomplete="off" spellcheck="false" placeholder="request_token or the full redirected address" class="bp-find" required>
    <button class="bp-mw" type="submit">Connect</button></form>
    <p class="mp bp-tok-msg" id="bp-tok-msg" role="status"></p>`);
  const f=document.getElementById('bp-key-form'), inp=document.getElementById('bp-key');
  (inp||document.getElementById('bp-tok')).focus();
  const nxt=VIEW==='sstrength'?'next=sstrength':'';
  f.onsubmit=e=>{ e.preventDefault(); const q=[nxt, inp?'key='+encodeURIComponent(inp.value):''].filter(Boolean).join('&'); location.href='/api/kite/login'+(q?'?'+q:''); };
  const tf=document.getElementById('bp-tok-form'), msg=document.getElementById('bp-tok-msg');
  tf.onsubmit=async e=>{
    e.preventDefault();
    const btn=tf.querySelector('button'), k2=document.getElementById('bp-key2');
    btn.disabled=true; msg.className='mp bp-tok-msg'; msg.textContent='Connecting…';
    try{
      const r=await fetch('/api/kite/token',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({request_token:document.getElementById('bp-tok').value, key:k2?k2.value:''})});
      const j=await r.json().catch(()=>({}));
      if(!r.ok) throw new Error(j.detail||('HTTP '+r.status));
      msg.classList.add('ok'); msg.textContent='Connected'+(j.user?' as '+j.user:'')+'. Live prices are on.';
      setTimeout(()=>{ closeModal(); bpStatus(); bpIndices(); if(VIEW==='sstrength') ssLiveLoad().then(()=>{ if(VIEW==='sstrength') ssRender(); }); }, 900);
    }catch(err){ msg.classList.add('bad'); msg.textContent=err.message; btn.disabled=false; }
  };
}
async function bpIndices(){
  let j; try{ j=await fetchJSON('/api/market/indices'); }catch(e){ j=null; }
  const box=document.getElementById('bp-idx');
  if(j){
    const prev=BP.idx; BP.idx=j;
    const live=j.source==='zerodha';
    box.innerHTML=j.items.map(it=>{
      const p=prev && prev.items.find(x=>x.key===it.key);
      const tick=p && p.last!=null && it.last!=null && it.last!==p.last ? (it.last>p.last?' tick-up':' tick-dn') : '';
      const tip=`${it.name} · ${live?(j.market_open?'live':'Zerodha, market closed'):'delayed'} · O ${it.open==null?'—':mvNum(it.open)} H ${it.high==null?'—':mvNum(it.high)} L ${it.low==null?'—':mvNum(it.low)} · prev close ${it.prev_close==null?'—':mvNum(it.prev_close)}`;
      return `<span class="bp-ix${tick}" title="${esc(tip)}"><i class="${live&&j.market_open?'live':''}"></i><b>${esc(it.name)}</b><span>${it.last==null?'—':mvNum(it.last)}</span><small class="${(it.change||0)>=0?'up':'dn'}">${it.change_pct==null?'':bpPct(it.change_pct)}</small></span>`;
    }).join('') + bpFiiDiiChips();
  }
  bpSchedule('indices', bpIndices, j && j.source==='zerodha' && j.market_open ? 3000 : 60000);
}
/* FII/DII net cash-market flow (app/movers/fii_dii.py, /api/fii-dii) shown as two more chips at the end
   of the same index bar -- fetched once (this updates once a day, not worth the indices' own live-poll
   schedule) and cached in BP.fiidii, so every re-render of the bar above (every 3-60s while Market is
   open) reuses it rather than re-fetching. */
function bpFiiDiiChips(){
  if(BP.fiidii===undefined){
    BP.fiidii=null;   /* fetching: render nothing this pass, not a stale/empty state */
    fetchJSON('/api/fii-dii').then(j=>{ BP.fiidii=(j.rows&&j.rows[0])||null; bpIndices(); }).catch(()=>{ BP.fiidii=null; });
    return '';
  }
  const r=BP.fiidii; if(!r) return '';
  const chip=(label,v)=>`<span class="bp-ix" title="${label==='FII'?'Foreign':'Domestic'} institutional net cash-market flow, ${esc(mvDay(r.date))} (NSE, BSE &amp; MSEI combined)"><b>${label}</b><span class="${v>=0?'up':'dn'}">${v>=0?'+':''}${fmt(v,0)} cr</span></span>`;
  return chip('FII', r.fii_net_cr) + chip('DII', r.dii_net_cr);
}
const mvNum=(v,d=2)=>v==null?'—':(+v).toLocaleString('en-IN',{minimumFractionDigits:d,maximumFractionDigits:d});

