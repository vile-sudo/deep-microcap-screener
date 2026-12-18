/* ==================================================================
   Chart gallery
   A daily candlestick card for every company on the board. The card list
   is DATA itself, so a company that reaches the board is in the gallery on
   the next page load; its candles come from /api/charts, which the daily
   GitHub Action refreshes from the NSE/BSE bhavcopy (and which fetches a
   company live if it arrived since that run). Candles load lazily as the
   cards scroll into view; filters and sorting use the small stats index.
   ================================================================== */
const GAL_STATUS={high:['At 52-week high','st-high'], near:['Near 52-week high','st-near'],
                  up:['Uptrend','st-up'], flat:['Sideways','st-flat'], down:['Downtrend','st-down']};
const GAL_SORTS={
  high :{l:'Sort: closest to 52-week high', s:s=>s.from_high_pct, dir:-1},
  chg  :{l:"Sort: day's change",            s:s=>s.chg_pct,       dir:-1},
  vol  :{l:'Sort: volume vs average',       s:s=>s.vol_ratio,     dir:-1},
  breakout:{l:'Sort: freshest breakout',    d:d=>{ const s=galStats(d); return -GAL_STAGE_RANK[galStage(d)||'none']*1e6+(s&&s.vol_ratio||0); }, dir:-1},
  mcap :{l:'Sort: market cap',              d:d=>nz(d.market_cap_cr), dir:-1},
  score:{l:'Sort: score',                   d:d=>nz(d.final_score),   dir:-1},
  name :{l:'Sort: name',                    d:d=>String(d.name||''),  dir:1},
};
/* Base breakouts -- the horizontal-resistance pattern Market view's stage
   screen already finds for every board company, now also for Screen any
   Chart's full NSE/BSE universe (the "stage" written by write_universe, see
   backend/scripts/update_charts.py) and picked up by the Alerts bell the
   same session a stock breaks out. Labels match Market view's exactly. */
const GAL_STAGE_RANK={fresh:0, forming:1, climbing:2, played:3, none:4};
function galStage(d){
  if(!d) return null;
  if(d.universe) return (d.stats||{}).stage || null;
  return (BP.data && BP.data.stocks && BP.data.stocks[d.code] && BP.data.stocks[d.code].stage) || null;
}
/* Weekly 9/21 EMA crossover -- Screen any Chart's own filter, deliberately
   run as a separate pipeline from compute_stats()'s 50/200-day SMA trend
   classification (see backend/app/ema_crossover.py). Its own small index,
   fetched once, keyed the same way GAL.companies/GU.rows are. */
const GAL_CROSS_LABEL={bull:['Bullish crossover','cross-bull','⤴'], bear:['Bearish crossover','cross-bear','⤵']};
/* A stock the screen catches before the cross itself -- converging, not
   crossed yet (backend/app/ema_crossover.py's forming()). One filter option
   either way (its own direction still shows on the badge/chart). */
function crossBadge(c){
  if(!c) return null;
  if(c.state==='forming') return {cls:'cross-forming', icon:c.direction==='bull'?'↗':'↘', label:'Crossover forming',
    title:`Weekly 9 and 21 EMA are ${c.gap_pct}% apart and converging -- no cross yet`};
  const l=GAL_CROSS_LABEL[c.direction]; if(!l) return null;
  return {cls:l[1], icon:l[2], label:l[0],
    title:`Weekly 9 EMA crossed the 21 EMA ${c.weeks_ago===0?'this week':c.weeks_ago+' week'+(c.weeks_ago===1?'':'s')+' ago'}`};
}
const GX={map:null, loading:null};
function gxLoad(){
  GX.loading = GX.loading || fetchJSON('/api/charts/ema-crossover').catch(()=>({crossovers:{}})).then(j=>{
    GX.map=j.crossovers||{};
    if(VIEW==='gallery') renderGallery();
    return GX.map;
  });
  return GX.loading;
}
function galCross(d){ return d && GX.map ? (GX.map[d.code] || null) : null; }
const GMONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const GSERIES=new Map(), GPROM=new Map(), GQUEUE=[];
let GAL=null, GALLOADING=null, GACTIVE=0, GOBS=null;
document.getElementById('gallery-count').textContent=DATA.length;
GALLOADING = fetchJSON('/api/charts').catch(()=>({companies:{}})).then(j=>{
  GAL=j; buildGalControls();
  const up=document.getElementById('nav-upd');
  if(j.latest_session){ up.innerHTML=`<i></i><span>Updated · ${galDay(j.latest_session)}</span>`; up.title=`Prices updated to the ${galDay(j.latest_session)} session`; up.hidden=false; }
});

/* Every actively traded NSE/BSE company, not just the board's 417: a small
   index (symbol, name, last price, stage, how many bases) loaded the first
   time this page needs it. The candles come per stock from /api/charts/u/. */
const GU={rows:null, loading:null, ready:false};
const guKey = code => /^(NSE|BSE)-/.test(String(code||''));
function guLoad(){
  GU.loading = GU.loading || fetchJSON('/api/charts/universe').catch(()=>({stocks:{}})).then(j=>{
    GU.ready=!!j.charts_ready;
    /* the build already leaves out whatever the board charted; this catches a
       company the two sides key differently, so nothing is listed twice */
    const onBoard=new Set(DATA.flatMap(d=>[d.code,d.nse_code,d.bse_code]).filter(Boolean).map(String));
    GU.rows=Object.entries(j.stocks||{}).filter(([k,s])=>
      !k.startsWith('BOARD-') && !onBoard.has(String(s.symbol)) && !onBoard.has(k.slice(4))
    ).map(([key,s])=>({
      code:key, universe:true, name:s.name, symbol:s.symbol, exchange:s.exchange, stats:s,
      _n:((s.name||'')+' '+(s.symbol||'')).toLowerCase(),
    }));
    galScopeOptions();
    if(GU.rows.length) document.getElementById('gallery-count').textContent=fmtI(GU.rows.length+DATA.length);
    if(VIEW==='gallery') renderGallery();
    return GU.rows;
  });
  return GU.loading;
}

function galStats(d){
  if(!d) return null;
  if(!d.universe) return (GAL && GAL.companies[d.code]) || (GSERIES.get(d.code)||{}).stats || null;
  /* the chart's own stats are fuller, but only the index row knows turnover */
  const st=(GSERIES.get(d.code)||{}).stats;
  return st ? {...d.stats, ...st} : (d.stats || null);
}
const galDay = iso => { const [y,m,dd]=String(iso).split('-').map(Number); return `${dd} ${GMONTHS[m-1]} ${y}`; };
const galPx = v => v==null ? '—' : '₹'+(+v).toLocaleString('en-IN',{maximumFractionDigits:2});
const galTicker = (d,s) => s ? s.symbol : (d.nse_code && !/^\d+$/.test(d.nse_code) ? d.nse_code : d.code);

async function openGallery(){
  if(!GAL){
    document.getElementById('ggrid').innerHTML='<p class="view-hint">Loading charts…</p>';
    GALLOADING = GALLOADING || fetchJSON('/api/charts').catch(()=>({companies:{}})).then(j=>{ GAL=j; buildGalControls(); });
    await GALLOADING;
  }
  guLoad();
  if(!GX.map) gxLoad();
  /* board companies' stage comes from Market view's own data (BP.data);
     universe stocks already carry theirs in the index (GU.rows) */
  if(!BP.data){
    BP.loading = BP.loading || fetchJSON('/api/market/setups').catch(()=>({stocks:{}})).then(j=>{ BP.data=j; if(VIEW==='gallery') renderGallery(); });
  }
  if(VIEW==='gallery') renderGallery();
}

function buildGalControls(){
  const tr=document.getElementById('gtrend'), th=document.getElementById('gtheme'), so=document.getElementById('gsort');
  const sc=document.getElementById('gscope'), sg=document.getElementById('gstage'), cr=document.getElementById('gcross');
  const byStatus={}, byTheme={};
  DATA.forEach(d=>{ const s=galStats(d), k=s?s.status:'none'; byStatus[k]=(byStatus[k]||0)+1; byTheme[base(d)]=(byTheme[base(d)]||0)+1; });
  tr.innerHTML='<option value="">Trend: all</option>'
    + Object.entries(GAL_STATUS).map(([k,[l]])=>`<option value="${k}">${l} (${byStatus[k]||0})</option>`).join('')
    + (byStatus.none?`<option value="none">No chart yet (${byStatus.none})</option>`:'');
  sg.innerHTML='<option value="">Breakout stage: any</option>'
    + BP_STAGES.map(x=>`<option value="${x.k}" title="${esc(x.hint)}">${esc(x.label)}${x.k==='fresh'?' 🚀':''}</option>`).join('');
  cr.innerHTML='<option value="">EMA crossover: any</option>'
    + Object.entries(GAL_CROSS_LABEL).map(([k,[l,,icon]])=>`<option value="${k}" title="The weekly 9 EMA crossed the 21 EMA within the last 8 weeks -- its own screen, separate from Trend">${icon} ${esc(l)}</option>`).join('')
    + `<option value="forming" title="The weekly 9 and 21 EMA are converging but haven't crossed yet">↗ Crossover forming</option>`;
  th.innerHTML='<option value="">Theme: all</option>'
    + Object.entries(byTheme).sort((a,b)=>b[1]-a[1]).map(([t,n])=>`<option value="${esc(t)}">${esc(shortT(t))} (${n})</option>`).join('');
  so.innerHTML=Object.entries(GAL_SORTS).map(([k,v])=>`<option value="${k}">${v.l}</option>`).join('');
  galScopeOptions();
  document.getElementById('gallery-asof').textContent = GAL.latest_session ? 'Last session: '+galDay(GAL.latest_session) : '';
  let t=0;
  document.getElementById('gq').oninput=()=>{ clearTimeout(t); GSHOW=GAL_PAGE; t=setTimeout(renderGallery,120); };
  const lq=document.getElementById('gliq');
  [tr,sg,cr,th,so,sc,lq].forEach(el=>el.onchange=()=>{ GSHOW=GAL_PAGE; renderGallery(); });
  document.getElementById('gclear').onclick=()=>{ document.getElementById('gq').value=''; lq.value='1e7'; tr.value=''; sg.value=''; cr.value=''; th.value=''; so.value='high'; sc.value='all'; GSHOW=GAL_PAGE; renderGallery(); };

  const grid=document.getElementById('ggrid');
  grid.onclick=e=>{
    if(e.target.closest('#gmore')){ GSHOW+=GAL_PAGE; renderGallery(); return; }
    const pin=e.target.closest('[data-gpin]');
    if(pin){ e.stopPropagation(); togglePin(pin.dataset.gpin); galPinButtons(pin.dataset.gpin); return; }
    const card=e.target.closest('[data-gcode]'); if(card) openChart(card.dataset.gcode);
  };
  grid.onkeydown=e=>{ const card=e.target.closest('[data-gcode]'); if(card && (e.key==='Enter'||e.key===' ')){ e.preventDefault(); openChart(card.dataset.gcode); } };
}

function galScopeOptions(){
  const sc=document.getElementById('gscope'); if(!sc) return;
  const keep=sc.value||'all', n=GU.rows?GU.rows.length+DATA.length:null;
  sc.innerHTML=`<option value="all">All NSE &amp; BSE${n?` (${fmtI(n)})`:''}</option>`
    +`<option value="board">Board companies only (${DATA.length})</option>`;
  sc.value=keep;
}

/* The board's own companies and the wider universe are shown side by side.
   A board company is never listed twice: the universe build skips whatever
   the board already charted, matched on ISIN. */
const GAL_PAGE=120;
let GSHOW=GAL_PAGE, GAL_THIN=0;

function galRows(){
  const q=document.getElementById('gq').value.trim().toLowerCase();
  const tr=document.getElementById('gtrend').value, th=document.getElementById('gtheme').value;
  const stage=(document.getElementById('gstage')||{}).value||'';
  const cross=(document.getElementById('gcross')||{}).value||'';
  const so=GAL_SORTS[document.getElementById('gsort').value]||GAL_SORTS.high;
  const scope=(document.getElementById('gscope')||{}).value||'all';
  /* Liquidity floor, in rupees traded a day (the universe index's one-month average). It applies to the
     wider universe only -- a board company was put there on purpose -- and never to a search by name, so
     any listed stock can still be found. Without it the top of every sort is shells trading a lakh a day. */
  const minTurn=q ? 0 : (+((document.getElementById('gliq')||{}).value||0) || 0);
  GAL_THIN=0;
  const val=d=>{ if(so.d) return so.d(d); const s=galStats(d); return s ? so.s(s) : null; };
  /* a theme filter only means anything for board companies */
  const pool = scope==='board' || th ? DATA : DATA.concat(GU.rows || (guLoad(), []));
  return pool.filter(d=>{
    if(th && base(d)!==th) return false;
    if(stage && galStage(d)!==stage) return false;
    if(cross){
      const c=galCross(d);
      if(!c) return false;
      if(cross==='forming' ? c.state!=='forming' : !(c.state==='crossed' && c.direction===cross)) return false;
    }
    const s=galStats(d);
    if(tr==='none' ? !!s : (tr && (!s || s.status!==tr))) return false;
    if(minTurn && d.universe && !((d.stats||{}).turnover>=minTurn)){ GAL_THIN++; return false; }
    if(q && !(d._n+' '+(s?String(s.symbol).toLowerCase():'')).includes(q)) return false;
    return true;
  }).sort((a,b)=>{
    const x=val(a), y=val(b);
    if(x==null && y==null) return String(a.name).localeCompare(String(b.name));
    if(x==null) return 1; if(y==null) return -1;
    return (typeof x==='string' ? x.localeCompare(y) : x-y)*so.dir;
  });
}

function renderGallery(){
  if(!GAL) return;
  const rows=galRows(), grid=document.getElementById('ggrid');
  const total=DATA.length+(GU.rows?GU.rows.length:0);
  const shown=rows.slice(0,GSHOW);
  document.getElementById('gcount').textContent =
    `${fmtI(rows.length)} of ${fmtI(total)}${rows.length>shown.length?` · showing ${fmtI(shown.length)}`:''}`
    + (GU.rows||GU.loading ? '' : ' · board only')
    + (GAL_THIN ? ` · ${fmtI(GAL_THIN)} thinly traded hidden` : '');
  grid.innerHTML = shown.length ? shown.map(galCard).join('')
      + (rows.length>shown.length ? `<button type="button" class="btn gal-more" id="gmore">Show ${fmtI(Math.min(GAL_PAGE,rows.length-shown.length))} more</button>` : '')
    : (GU.loading && !GU.rows ? '<p class="view-hint">Loading every listed company…</p>'
       : '<p class="view-hint">No chart matches — clear the search or pick another filter.</p>');
  if(GOBS) GOBS.disconnect();
  GOBS=new IntersectionObserver(es=>es.forEach(e=>{
    if(e.isIntersecting){ GOBS.unobserve(e.target); galFetch(e.target.dataset.gchart); }
  }),{rootMargin:'500px 0px'});
  grid.querySelectorAll('[data-gchart]').forEach(el=>{ if(!GSERIES.has(el.dataset.gchart)) GOBS.observe(el); });
}

function galCard(d){
  const s=galStats(d), st=s && GAL_STATUS[s.status], on=!d.universe && WATCH.has(d.code);
  /* a fresh breakout is worth flagging even over the trend badge; other
     stages (forming/climbing/played) stay in the filter, not the card, so
     an already-busy grid doesn't get louder for names browsed by default */
  const fresh=galStage(d)==='fresh';
  /* matches exactly what the crossover filter matches (crossed or forming),
     so a filtered card is never left without its badge */
  const xb=crossBadge(galCross(d));
  const badge=fresh?`<span class="gc-badge gc-stage-fresh" title="Cleared the pivot in the last 5 sessions">🚀 Fresh breakout</span>`
    :xb?`<span class="gc-badge gc-${xb.cls}" title="${esc(xb.title)}">${xb.icon} ${esc(xb.label)}</span>`
    :(st?`<span class="gc-badge ${st[1]}">${st[0]}</span>`:'');
  const foot = d.universe
    ? `<span class="gc-theme">${esc(d.exchange||'')}${d.stats&&d.stats.rs!=null?` · RS ${d.stats.rs}`:''}</span><span class="gc-off">Not on the board</span>`
    : `<span class="gc-theme">${esc(shortT(base(d)))}</span><button type="button" class="gc-pin${on?' on':''}" data-gpin="${esc(d.code)}" title="${on?'Remove from':'Add to'} watchlist" aria-label="Star ${esc(d.name)}">${on?'★':'☆'}</button>`;
  return `<article class="gcard${d.universe?' gc-uni':''}" data-gcode="${esc(d.code)}" tabindex="0" aria-label="Open the chart for ${esc(d.name)}">
    <div class="gc-head"><span class="gc-tick">${esc(galTicker(d,s))}</span><span class="gc-name" title="${esc(d.name)}">${esc(d.name)}</span>${badge}</div>
    <div class="gc-chart" data-gchart="${esc(d.code)}">${galThumb(d.code)}</div>
    <div class="gc-stats">${galStatLine(d.code, s)}</div>
    <div class="gc-foot">${foot}</div>
  </article>`;
}
function galThumb(code){
  const ser=GSERIES.get(code);
  if(!ser) return '<span class="gc-skel"></span>';
  if(ser.missing || !ser.rows || !ser.rows.length) return '<span class="gc-empty">No price data yet — the chart appears after the next daily update</span>';
  return candleSVG(ser.rows,{w:320,h:160,sessions:125});
}
/* rupees traded on an average day -- what says whether a name can be bought */
const galTurn = t => t==null ? '' : t>=1e7 ? `₹${(t/1e7).toFixed(t<1e8?1:0)} cr/day`
  : `₹${Math.max(1,Math.round(t/1e5))} L/day`;
function galStatLine(code, s){
  if(!s) return GSERIES.get(code) ? '<span class="nd">Waiting for exchange data</span>' : '<span class="nd">Loading…</span>';
  const chg = s.chg_pct==null ? '' : `<span class="${s.chg_pct>=0?'up':'dn'}">${s.chg_pct>=0?'+':''}${s.chg_pct.toFixed(2)}%</span>`;
  const hi = s.status==='high' ? '<span class="gc-chip">52w high</span>' : `<span>${Math.abs(s.from_high_pct).toFixed(1)}% off high</span>`;
  /* browsing thousands of names, how much can actually be traded matters more
     than today's volume against its own average; the drawer still shows both */
  const liq = s.turnover!=null
    ? `<span class="${s.turnover<5e5?'gc-thin':''}" title="Average value traded a day over the last month">${galTurn(s.turnover)}</span>`
    : (s.vol_ratio==null ? '' : `<span>vol ${s.vol_ratio}×</span>`);
  return `${chg}<span>${galPx(s.last)}</span>${liq}${hi}`;
}
function galPinButtons(code){
  const on=WATCH.has(code);
  document.querySelectorAll(`[data-gpin="${CSS.escape(code)}"]`).forEach(b=>{
    b.classList.toggle('on',on); b.textContent=on?'★':'☆'; b.title=(on?'Remove from':'Add to')+' watchlist';
  });
  const mp=document.getElementById('cm-pin');
  if(mp && mp.dataset.code===code) mp.innerHTML = on ? '★ In watchlist' : '☆ Add to watchlist';
}

function galFetch(code){
  if(!GPROM.has(code)) GPROM.set(code, new Promise(resolve=>{ GQUEUE.push([code,resolve]); galPump(); }));
  return GPROM.get(code);
}
function galPump(){
  while(GACTIVE<6 && GQUEUE.length){
    const [code,resolve]=GQUEUE.shift();
    GACTIVE++;
    const url=(guKey(code)?'/api/charts/u/':'/api/charts/')+encodeURIComponent(code);
    fetch(url).then(r=>r.ok?r.json():null).catch(()=>null).then(j=>{
      GACTIVE--;
      GSERIES.set(code, j || {missing:true});
      galPaint(code); resolve(); galPump();
    });
  }
}
function galPaint(code){
  const card=document.querySelector(`#ggrid [data-gcode="${CSS.escape(code)}"]`);
  if(!card) return;
  const d=galRec(code); if(!d) return;
  if(!d.universe && GAL && !GAL.companies[code]){ card.outerHTML=galCard(d); return; }  /* arrived live: badge + stats too */
  card.querySelector('.gc-chart').innerHTML=galThumb(code);
}

/* A chart can be opened for a board company (full record, score, theme) or
   for any other listed company (name and candles only). */
function galRec(code){
  if(!guKey(code)) return DATA.find(x=>x.code===code) || null;
  const row=(GU.rows||[]).find(x=>x.code===code);
  if(row) return row;
  const ser=GSERIES.get(code);
  return ser && !ser.missing ? {code, universe:true, name:ser.name||code, symbol:ser.symbol, exchange:ser.exchange} : null;
}

/* Candles, 50/200-day averages, volume and the 52-week high, as one SVG.
   The averages are computed over the whole year and then windowed, so the
   200-day line is real from its first visible point rather than warming up. */
/* The weekly 9/21 EMA overlay for a stock the "EMA crossover" filter has
   flagged -- the same weekly-close EMA backend/app/ema_crossover.py computes,
   just carried back onto every daily candle in that week (flat within the
   week, stepping up at each week's close) so it can sit on the same daily
   chart rather than needing its own weekly view. Kept out of candleSVG's own
   50/200-day SMA path entirely; only used when a stock actually has a cross. */
function weeklyEmaAlign(rows, fast, slow){
  const weekKey=iso=>{
    const d=new Date(iso+'T00:00:00Z'), dayNr=(d.getUTCDay()+6)%7;
    d.setUTCDate(d.getUTCDate()-dayNr+3);
    const firstThu=new Date(Date.UTC(d.getUTCFullYear(),0,4));
    firstThu.setUTCDate(firstThu.getUTCDate()-((firstThu.getUTCDay()+6)%7)+3);
    return d.getUTCFullYear()+'-'+(1+Math.round((d-firstThu)/6.048e8));
  };
  const keys=rows.map(r=>weekKey(r[0])), order=[], close={};
  keys.forEach((k,i)=>{ if(!(k in close)) order.push(k); close[k]=rows[i][4]; });
  const closes=order.map(k=>close[k]);
  const ema=(vals,n)=>{
    if(vals.length<n) return vals.map(()=>null);
    const k=2/(n+1); const out=new Array(vals.length).fill(null);
    let e=vals.slice(0,n).reduce((a,b)=>a+b,0)/n; out[n-1]=e;
    for(let i=n;i<vals.length;i++){ e=vals[i]*k+e*(1-k); out[i]=e; }
    return out;
  };
  const ef=ema(closes,fast), es=ema(closes,slow), idx={}; order.forEach((k,i)=>idx[k]=i);
  return [keys.map(k=>ef[idx[k]]), keys.map(k=>es[idx[k]])];
}

/* o: {w,h,sessions, axis, ma (default true), hi52 (default true), volColor,
       pivot: price for a dashed pivot line, box: {start,end,low,high,label} base box,
       weeklyEma: [fast,slow] -- draw that weekly EMA pair instead of the 50/200-day SMA} */
function candleSVG(rows,o){
  const W=o.w, H=o.h, axis=!!o.axis, padR=axis?62:2, padT=axis?14:5, padB=axis?24:3;
  const useMA=o.ma!==false, useHi=o.hi52!==false;
  const closes=rows.map(r=>r[4]);
  const ma=n=>{ let sum=0; return closes.map((c,i)=>{ sum+=c; if(i>=n) sum-=closes[i-n]; return i>=n-1 ? sum/n : null; }); };
  const start=Math.max(0, rows.length-o.sessions);
  const vis=rows.slice(start);
  const [maFast,maSlow,maClass]=o.weeklyEma
    ? [...weeklyEmaAlign(rows,o.weeklyEma[0],o.weeklyEma[1]), ['cs-ema9','cs-ema21']]
    : [ma(50),ma(200),['cs-ma50','cs-ma200']];
  const m50=maFast.slice(start), m200=maSlow.slice(start);
  const hi52=Math.max(...rows.map(r=>r[2]));
  let lo=Math.min(...vis.map(r=>r[3])), hi=Math.max(...vis.map(r=>r[2]));
  if(useMA) m50.concat(m200).forEach(v=>{ if(v!=null){ lo=Math.min(lo,v); hi=Math.max(hi,v); } });
  if(o.pivot) hi=Math.max(hi,o.pivot);
  /* X-ray: every historical base in view (o.boxes), each with its own dashed
     box + duration label -- only those whose date range overlaps what is
     actually visible affect the axis range or get drawn */
  const visBoxes=(o.boxes||[]).map(b=>{
    const i0=vis.findIndex(r=>r[0]>=b.start), i1=(()=>{ let k=-1; vis.forEach((r,i)=>{ if(r[0]<=b.end) k=i; }); return k; })();
    return i0>=0 && i1>=i0 ? {...b,i0,i1} : null;
  }).filter(Boolean);
  visBoxes.forEach(b=>{ hi=Math.max(hi,b.high); lo=Math.min(lo,b.low); });
  const showHi = useHi && hi52<=hi*1.12;
  if(showHi) hi=Math.max(hi,hi52);
  const pad=(hi-lo)*0.05 || hi*0.02 || 1; hi+=pad; lo=Math.max(0,lo-pad);
  const inner=H-padT-padB, volH=inner*0.2, priceH=inner-volH-6;
  const plotW=W-padR, step=plotW/vis.length, cw=Math.max(0.8, Math.min(8, step*0.66));
  const y=p=>padT+(hi-p)/(hi-lo)*priceH;
  const X=i=>i*step+step/2, f=n=>n.toFixed(2);
  const vmax=Math.max(1,...vis.map(r=>r[5]));
  let s=`<svg viewBox="0 0 ${W} ${H}" class="cs${axis?' cs-full':''}" role="img" aria-label="Daily candlestick chart">`;
  if(axis){
    for(let i=0;i<=4;i++){
      const p=lo+(hi-lo)*i/4, yy=y(p);
      s+=`<line x1="0" x2="${plotW}" y1="${f(yy)}" y2="${f(yy)}" class="cs-grid"/><text x="${plotW+8}" y="${f(yy+4)}" class="cs-tx">${(+p).toLocaleString('en-IN',{maximumFractionDigits:p<100?2:0})}</text>`;
    }
  }
  vis.forEach((r,i)=>{ const vh=r[5]/vmax*volH; s+=`<rect x="${f(X(i)-cw/2)}" y="${f(H-padB-vh)}" width="${f(cw)}" height="${f(Math.max(vh,0.3))}" class="cs-vol${o.volColor?(r[4]>=r[1]?' up':' dn'):''}"/>`; });
  if(o.box){
    const i0=vis.findIndex(r=>r[0]>=o.box.start), i1=(()=>{ let k=-1; vis.forEach((r,i)=>{ if(r[0]<=o.box.end) k=i; }); return k; })();
    if(i0>=0 && i1>=i0){
      const x0=X(i0)-step/2, x1=X(i1)+step/2, yt=y(o.box.high), yb=y(o.box.low);
      s+=`<rect x="${f(x0)}" y="${f(yt)}" width="${f(x1-x0)}" height="${f(Math.max(1,yb-yt))}" class="cs-box"/>`;
      if(o.box.label){
        /* keep the label inside the plot: right-align it when the box hugs the right edge */
        const half=o.box.label.length*3.2, mid=(x0+x1)/2;
        const [lx,anchor] = mid+half>plotW-2 ? [Math.min(x1,plotW)-2,'end'] : mid-half<2 ? [Math.max(x0,0)+2,'start'] : [mid,'middle'];
        s+=`<text x="${f(lx)}" y="${f(yt-4)}" text-anchor="${anchor}" class="cs-boxlab">${esc(o.box.label)}</text>`;
      }
    }
  }
  visBoxes.forEach(b=>{
    const x0=X(b.i0)-step/2, x1=X(b.i1)+step/2, yt=y(b.high), yb=y(b.low), w=Math.max(1,x1-x0);
    s+=`<rect x="${f(x0)}" y="${f(yt)}" width="${f(w)}" height="${f(Math.max(1,yb-yt))}" class="cs-box-x${b.flags&&b.flags.length?' flagged':''}"><title>${esc(b.label)}${b.flags&&b.flags.length?' — '+b.flags.join(', '):''}</title></rect>`;
    if(w>20){
      const half=b.label.length*2.9, mid=(x0+x1)/2;
      const [lx,anchor]=mid+half>plotW-2 ? [Math.min(x1,plotW)-2,'end'] : mid-half<2 ? [Math.max(x0,0)+2,'start'] : [mid,'middle'];
      s+=`<text x="${f(lx)}" y="${f(Math.max(padT+9,yt-3))}" text-anchor="${anchor}" class="cs-boxlab-x${b.flags&&b.flags.length?' flagged':''}">${esc(b.label)}</text>`;
    }
  });
  if(showHi) s+=`<line x1="0" x2="${plotW}" y1="${f(y(hi52))}" y2="${f(y(hi52))}" class="cs-hi"/>`;
  let upW='',dnW='',upB='',dnB='';
  vis.forEach((r,i)=>{
    const x=X(i), up=r[4]>=r[1], top=y(Math.max(r[1],r[4])), bh=Math.max(0.9,Math.abs(y(r[1])-y(r[4])));
    const wick=`M${f(x)} ${f(y(r[2]))}V${f(y(r[3]))}`, body=`M${f(x-cw/2)} ${f(top)}h${f(cw)}v${f(bh)}h${f(-cw)}Z`;
    if(up){ upW+=wick; upB+=body; } else { dnW+=wick; dnB+=body; }
  });
  s+=`<path d="${upW}" class="cs-wick up"/><path d="${dnW}" class="cs-wick dn"/><path d="${upB}" class="cs-body up"/><path d="${dnB}" class="cs-body dn"/>`;
  const line=(arr,cls)=>{ let d=''; arr.forEach((v,i)=>{ if(v!=null) d+=(d?'L':'M')+f(X(i))+' '+f(y(v)); }); return d?`<path d="${d}" class="${cls}"/>`:''; };
  if(useMA) s+=line(m50,maClass[0])+line(m200,maClass[1]);
  if(o.pivot){
    const yp=y(o.pivot), lab=`pivot ₹${(+o.pivot).toLocaleString('en-IN',{maximumFractionDigits:2})}`;
    s+=`<line x1="0" x2="${plotW}" y1="${f(yp)}" y2="${f(yp)}" class="cs-pivot"/><g class="cs-pivlab"><rect x="2" y="${f(yp-15)}" width="${lab.length*6.1+10}" height="13" rx="2"/><text x="7" y="${f(yp-5)}">${lab}</text></g>`;
  }
  if(axis && o.isoAxis){
    const every=Math.max(1,Math.round(vis.length/5));
    vis.forEach((r,i)=>{ if(i%every===Math.floor(every/2)) s+=`<text x="${f(X(i))}" y="${H-6}" class="cs-tx" text-anchor="middle">${r[0]}</text>`; });
    s+=`<line id="cs-cross" x1="0" x2="0" y1="${padT}" y2="${H-padB}" class="cs-cross" style="display:none"/>`;
  } else if(axis){
    let last='';
    vis.forEach((r,i)=>{ const m=r[0].slice(0,7); if(m!==last){ if(last && i>2) s+=`<text x="${f(X(i))}" y="${H-6}" class="cs-tx" text-anchor="middle">${GMONTHS[+r[0].slice(5,7)-1]}</text>`; last=m; } });
    s+=`<line id="cs-cross" x1="0" x2="0" y1="${padT}" y2="${H-padB}" class="cs-cross" style="display:none"/>`;
  }
  return s+'</svg>';
}

/* ---- Screen any Chart: the full drawer, with every base a stock ever
   built ("X-ray"), a multi-year range, base characteristics, stock
   measures and peers. CM holds the UI state for whichever company is open. ---- */
const CM_RANGES=[['1W',5],['1M',21],['3M',63],['6M',126],['12M',252],['18M',378],['3Y',756],['Max',Infinity]];
const CM={code:null, range:'6M', xray:true, ma:true, rs:true, tab:'base', year:'all'};

function openChart(code){
  const uni=guKey(code);
  if(!uni && !DATA.some(x=>x.code===code)) return;
  CM.code=code; CM.range='6M'; CM.tab='base'; CM.year='all';
  const need=[];
  if(!GSERIES.has(code)) need.push(galFetch(code));
  /* a non-board stock carries its own base analysis in its chart file */
  if(!uni && !BP.data) need.push(BP.loading = BP.loading || fetchJSON('/api/market/setups').catch(()=>({stocks:{}})).then(j=>{ BP.data=j; }));
  if(need.length){
    openModal('<p class="view-hint">Loading chart…</p>');
    Promise.all(need).then(()=>{ if(modal.classList.contains('on') && CM.code===code) cmRender(); });
    return;
  }
  cmRender();
}

function cmSetup(code){
  if(guKey(code)){ const ser=GSERIES.get(code); return (ser && ser.setups) || null; }
  return (BP.data && BP.data.stocks && BP.data.stocks[code]) || null;
}
const cmDepth = ev => ev.pivot ? Math.round((1-ev.base.low/ev.pivot)*1000)/10 : null;

function cmRender(){
  const code=CM.code, d=galRec(code); if(!d) return;
  const ser=GSERIES.get(code), s=(ser && ser.stats) || galStats(d), st=s && GAL_STATUS[s.status];
  const has=ser && !ser.missing && ser.rows && ser.rows.length;
  const a=cmSetup(code), stage=a && a.stage && BP_STAGES.find(x=>x.k===a.stage);
  const on=WATCH.has(code);
  const breakouts=(a && a.breakouts) || [];
  const years=[...new Set(breakouts.map(b=>b.date.slice(0,4)))].sort().reverse();
  if(CM.year!=='all' && !years.includes(CM.year)) CM.year='all';
  const shown=CM.year==='all' ? breakouts : breakouts.filter(b=>b.date.startsWith(CM.year));
  const range=CM_RANGES.find(r=>r[0]===CM.range) || CM_RANGES[4];
  const maxSessions=has?ser.rows.length:0;
  const sessions=range[1]===Infinity ? maxSessions : Math.min(range[1],maxSessions);
  const W=1000, H=430, padR=62;
  const cur=a && bpBase(a);
  /* the "EMA crossover" filter's own screen (backend/app/ema_crossover.py) --
     only a stock it actually flagged switches its chart to the 9/21-week EMA
     it was flagged on; every other chart keeps the 50/200-day average */
  const xc=galCross(d), xb=crossBadge(xc);
  const boxes=CM.xray && has ? shown.map(b=>({start:b.base.start,end:b.base.end,high:b.pivot,low:b.base.low,
    label:`${b.base.weeks} wks`,flags:b.flags})).filter(b=>!cur || b.start!==cur.start || b.end!==cur.end) : null;
  const vis=has?ser.rows.slice(-sessions):[];
  const read=r=>`<b>${galDay(r[0])}</b> · O ${galPx(r[1])} · H ${galPx(r[2])} · L ${galPx(r[3])} · C ${galPx(r[4])} · Vol ${fmtI(r[5])}`;
  const kv=(k,v)=>`<div><span>${k}</span><b>${v}</b></div>`;
  const CM_TABS=[['base','Base characteristics'],['measures','Stock measures']].concat(d.universe?[]:[['peers','Peers']]);
  if(d.universe && CM.tab==='peers') CM.tab='base';
  openModal(`
    <div class="cm-head">
      <span class="gc-tick">${esc(galTicker(d,s))}</span><h3>${esc(d.name)}</h3>${st?`<span class="gc-badge ${st[1]}">${st[0]}</span>`:''}
      ${xb?`<span class="gc-badge gc-${xb.cls}" title="${esc(xb.title)}">${xb.icon} ${esc(xb.label)}</span>`:''}
      <span class="tc">${s?esc(s.exchange)+' · ':''}${d.universe?'not on the board':esc(shortT(base(d)))}</span>
      <button type="button" class="btn cm-share" id="cm-share" title="Copy a summary to share">⤴ Share</button>
    </div>
    ${breakouts.length ? `<button type="button" class="cm-xray${CM.xray?' on':''}" id="cm-xray-btn">
        <b>X-ray</b> — every base it ever built (${breakouts.length}) ${CM.xray?'▾':'›'}</button>` : ''}
    ${has ? `
      <div class="cm-priceline">
        <b class="cm-px">${galPx(s?s.last:ser.rows[ser.rows.length-1][4])}</b>
        ${s && s.chg_pct!=null?`<span class="${s.chg_pct>=0?'up':'dn'}">${s.chg_pct>=0?'+':''}${s.chg_pct.toFixed(2)}%</span>`:''}
        ${d.market_cap_cr?`<span class="tc">mcap ₹${fmtI(d.market_cap_cr)} cr</span>`:''}
        ${CM.rs && a && a.rs!=null?`<span class="tc">RS ${a.rs}</span>`:''}
        ${d.universe && d.stats && d.stats.turnover!=null?`<span class="tc${d.stats.turnover<5e5?' gc-thin':''}" title="Average value traded a day over the last month">${galTurn(d.stats.turnover)}</span>`:''}
        <span class="tc">as of ${s?galDay(s.asof):''}</span>
      </div>
      <div class="cm-pills" id="cm-pills">${CM_RANGES.map(([lab,n])=>`<button type="button" class="cm-pill${CM.range===lab?' on':''}" data-cmr="${lab}" ${n!==Infinity && n>maxSessions?'disabled':''}>${lab}</button>`).join('')}</div>
      <div class="cm-read" id="cm-read">${read(vis[vis.length-1])}</div>
      <div class="cm-chart" id="cm-chart">${candleSVG(ser.rows,{w:W,h:H,sessions,axis:true,ma:CM.ma,weeklyEma:xc?[9,21]:null,
        box:cur?{start:cur.start,end:cur.end,high:cur.pivot||a.pivot,low:cur.low,label:`${cur.weeks} wks`}:null,
        pivot:a?a.pivot:null, boxes})}</div>
      <div class="cm-legend">
        <label><input type="checkbox" id="cm-ma" ${CM.ma?'checked':''}> ${xc?'9/21-week EMA':'50/200-day average'}</label>
        <label><input type="checkbox" id="cm-rs" ${CM.rs?'checked':''}> RS rating</label>
        ${breakouts.length?`<label><input type="checkbox" id="cm-xray-cb" ${CM.xray?'checked':''}> Bases</label>`:''}
        <span><i class="lg lg-hi"></i>52-week high</span><span><i class="lg lg-vol"></i>Volume</span>
      </div>`
    : '<p class="view-hint">No price data for this company yet. The chart appears automatically after the next daily update.</p>'}
    ${a && a.flags && a.flags.length ? `<p class="cm-flags">${a.flags.map(f=>`<span class="cm-flag">🚩 ${esc(f)}</span>`).join(' ')}</p>` : ''}
    ${breakouts.length ? `
      <div class="cm-tabs" role="tablist">
        ${CM_TABS.map(([k,l])=>`<button type="button" role="tab" class="${CM.tab===k?'on':''}" data-cmtab="${k}">${l}</button>`).join('')}
        ${years.length>1?`<select class="gal-select cm-year" id="cm-yearsel">${['all',...years].map(y=>`<option value="${y}"${CM.year===y?' selected':''}>${y==='all'?'All bases (all years)':`Bases in ${y}`}</option>`).join('')}</select>`:''}
      </div>
      <div id="cm-tabbody">${cmTabBody(d, a, s, shown)}</div>`
    : (a ? `<div id="cm-tabbody">${cmTabBody(d, a, s, [])}</div>` : '')}
    <div class="cm-acts">
      ${d.universe ? '' : `<button class="btn" id="cm-card" type="button">Open scorecard</button>
      <button class="btn" id="cm-report" type="button">Research report</button>
      <button class="btn" id="cm-pin" data-code="${esc(code)}" type="button">${on?'★ In watchlist':'☆ Add to watchlist'}</button>`}
      <a class="btn" href="${cmScreenerURL(d)}" target="_blank" rel="noopener">screener.in ↗</a>
    </div>
    ${d.universe ? '<p class="cm-src">This company is not on the board: it has not been through the screen, so there is no scorecard, score or research report for it — only the chart and what the candles themselves say.</p>' : ''}
    <p class="cm-src">${ser && ser.source==='live' ? 'Fetched live because this company joined the board after the last daily update; the next daily run replaces it with exchange data.' : 'Source: NSE / BSE end-of-day bhavcopy, refreshed automatically every trading day, as far back as real exchange data goes.'} Prices are not adjusted for splits or bonus issues. Base detection and RS rating are a rule-based reading of the candles, not advice.</p>`);
  cmWire(d, a, s, shown);
}

function cmTabBody(d, a, s, shown){
  if(CM.tab==='measures') return cmMeasures(a, s);
  if(CM.tab==='peers') return cmPeers(d);
  return cmBaseList(shown);
}

function cmBaseList(shown){
  if(!shown.length) return '<p class="view-hint">No base found for this window yet — needs a run-up, then at least three weeks of a tight pullback.</p>';
  return `<div class="dr-tablewrap"><table class="dr-table cm-basetbl"><thead><tr>
    <th>Breakout</th><th>Base</th><th class="n">Weeks</th><th class="n">Depth</th><th class="n">Pivot</th><th class="n">Volume</th><th>Result</th><th>Flags</th>
  </tr></thead><tbody>${shown.map(b=>{
    const depth=cmDepth(b);
    const result=b.status==='active' ? `<span class="up">running · ${bpPct(b.gain_pct,1)}</span>`
      : `<span class="${b.exit && b.exit.result_pct>=0?'up':'dn'}">${b.status} · ${b.exit?bpPct(b.exit.result_pct,1):''}</span>`;
    return `<tr><td>${galDay(b.date)}${b.chain>1?` <span class="tc">(base ${b.chain})</span>`:''}</td>
      <td>${galDay(b.base.start)} – ${galDay(b.base.end)}</td><td class="n">${b.base.weeks}</td>
      <td class="n">${depth==null?'—':depth+'%'}</td><td class="n">${bpInr(b.pivot,2)}</td><td class="n">${b.vol_x}×</td>
      <td>${result}</td><td>${(b.flags||[]).map(f=>`<span class="cm-flag">${esc(f)}</span>`).join(' ')||'—'}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}

function cmMeasures(a, s){
  if(!a) return '<p class="view-hint">Needs about four months of trading history to compute.</p>';
  const kv=(k,v,hint)=>`<div><span>${k}${hint?` <i class="cm-hint" title="${esc(hint)}">?</i>`:''}</span><b>${v}</b></div>`;
  return `<div class="kv cm-kv">
    ${kv('RS rating', a.rs??'—', '1-99 percentile of 3/6/9/12-month return against every liquid NSE stock')}
    ${kv('Now vs pivot', a.now_vs_pivot==null?'—':bpPct(a.now_vs_pivot,1))}
    ${kv('Tightening', a.atr_ratio??'—', '10-day average true range / 50-day — below 1 means the range is contracting')}
    ${kv('Volume dry-up', a.vol_dryup??'—', '10-day average volume / 50-day — below 1 means volume is drying up')}
    ${kv('Up/down volume', a.updown??'—', '(up-day volume − down-day volume) / total, last 50 sessions')}
    ${kv('From 52-week high', a.from_high==null?'—':a.from_high+'%')}
    ${s?kv('50-day average', galPx(s.dma50)):''}${s?kv('200-day average', galPx(s.dma200)):''}
    ${s?kv('Volume vs 50-day avg', s.vol_ratio==null?'—':s.vol_ratio+'×'):''}
  </div>`;
}

function cmPeers(d){
  const th=base(d);
  const peers=DATA.filter(x=>x.code!==d.code && base(x)===th)
    .sort((x,y)=>(nz(y.market_cap_cr)||0)-(nz(x.market_cap_cr)||0)).slice(0,20);
  if(!peers.length) return '<p class="view-hint">No other board company shares this theme yet.</p>';
  return `<div class="dr-tablewrap"><table class="dr-table cm-peertbl"><thead><tr>
    <th>Company</th><th class="n">M-cap ₹cr</th><th class="n">P/E</th><th class="n">ROCE</th><th class="n">RS</th><th>Stage</th><th></th>
  </tr></thead><tbody>${peers.map(p=>{
    const pa=cmSetup(p.code), pst=pa && pa.stage && BP_STAGES.find(x=>x.k===pa.stage);
    return `<tr><td><b>${esc(p.name)}</b></td><td class="n">${fmtI(p.market_cap_cr)}</td><td class="n">${fmt(p.pe)}</td>
      <td class="n">${fmt(p.roce_pct)}</td><td class="n">${pa&&pa.rs!=null?pa.rs:'—'}</td>
      <td>${pst?esc(pst.label):'—'}</td><td><button type="button" class="btn" data-cmpeer="${esc(p.code)}">Chart ›</button></td></tr>`;
  }).join('')}</tbody></table></div>`;
}

async function cmShare(d, a, s){
  const stage=a && a.stage && BP_STAGES.find(x=>x.k===a.stage);
  const text=`${d.name} (${galTicker(d,s)}) — ${stage?stage.label:'no setup'} · ${galPx(s?s.last:null)}`
    +`${s&&s.chg_pct!=null?' '+bpPct(s.chg_pct):''}${a?` · pivot ${bpInr(a.pivot,2)} · RS ${a.rs??'—'}`:''}`
    +`${a&&a.breakouts?` · ${a.breakouts.length} base${a.breakouts.length===1?'':'s'} on record`:''} · ${s?galDay(s.asof):''}`
    +`\n${location.origin}/#v=gallery&c=${encodeURIComponent(d.code)}`;
  try{ await navigator.clipboard.writeText(text); flash(document.getElementById('cm-share'),'✓ Copied'); }
  catch(e){ openModal(`<h3>Share</h3><p class="quote" style="margin-top:12px">${esc(text)}</p>`); }
}

/* screener.in keys a company by its NSE symbol, or by its BSE scrip code when
   it is BSE-only -- exactly what the board code and the universe key carry. */
const cmScreenerURL = d => d.universe
  ? `https://www.screener.in/company/${encodeURIComponent(d.exchange==='BSE' ? d.code.slice(4) : (d.symbol||d.code.slice(4)))}/`
  : scrURL(d);

function cmWire(d, a, s){
  const card=document.getElementById('cm-card');
  if(card){
    card.onclick=()=>{ closeModal(); CURRENT=GAL?galRows().filter(x=>!x.universe):[d]; openDrawer(d); };
    document.getElementById('cm-report').onclick=()=>openReport(d.code);
    document.getElementById('cm-pin').onclick=()=>{ togglePin(d.code); galPinButtons(d.code); };
  }
  const shareBtn=document.getElementById('cm-share'); if(shareBtn) shareBtn.onclick=()=>cmShare(d,a,s);
  const box=document.getElementById('cm-chart');
  if(box){
    const ser=GSERIES.get(d.code);
    const range=CM_RANGES.find(r=>r[0]===CM.range) || CM_RANGES[4];
    const sessions=Math.min(range[1]===Infinity?ser.rows.length:range[1], ser.rows.length);
    const vis=ser.rows.slice(-sessions);
    const read=r=>`<b>${galDay(r[0])}</b> · O ${galPx(r[1])} · H ${galPx(r[2])} · L ${galPx(r[3])} · C ${galPx(r[4])} · Vol ${fmtI(r[5])}`;
    const svg=box.querySelector('svg'), cross=svg&&svg.querySelector('#cs-cross'), out=document.getElementById('cm-read');
    const W=1000, padR=62, step=(W-padR)/vis.length;
    if(svg){
      svg.onmousemove=e=>{
        const rect=svg.getBoundingClientRect(), x=(e.clientX-rect.left)/rect.width*W;
        if(x>W-padR){ cross.style.display='none'; return; }
        const i=Math.max(0,Math.min(vis.length-1,Math.floor(x/step)));
        const cx=(i*step+step/2).toFixed(2);
        cross.setAttribute('x1',cx); cross.setAttribute('x2',cx); cross.style.display='';
        out.innerHTML=read(vis[i]);
      };
      svg.onmouseleave=()=>{ cross.style.display='none'; out.innerHTML=read(vis[vis.length-1]); };
    }
  }
  document.querySelectorAll('[data-cmr]').forEach(b=>b.onclick=()=>{ if(b.disabled) return; CM.range=b.dataset.cmr; cmRender(); });
  const xrayBtn=document.getElementById('cm-xray-btn'); if(xrayBtn) xrayBtn.onclick=()=>{ CM.xray=!CM.xray; cmRender(); };
  const xrayCb=document.getElementById('cm-xray-cb'); if(xrayCb) xrayCb.onchange=()=>{ CM.xray=xrayCb.checked; cmRender(); };
  const maCb=document.getElementById('cm-ma'); if(maCb) maCb.onchange=()=>{ CM.ma=maCb.checked; cmRender(); };
  const rsCb=document.getElementById('cm-rs'); if(rsCb) rsCb.onchange=()=>{ CM.rs=rsCb.checked; cmRender(); };
  const yearSel=document.getElementById('cm-yearsel'); if(yearSel) yearSel.onchange=()=>{ CM.year=yearSel.value; cmRender(); };
  document.querySelectorAll('[data-cmtab]').forEach(b=>b.onclick=()=>{ CM.tab=b.dataset.cmtab; cmRender(); });
  document.querySelectorAll('[data-cmpeer]').forEach(b=>b.onclick=()=>openChart(b.dataset.cmpeer));
}

