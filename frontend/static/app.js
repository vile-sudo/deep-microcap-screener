"use strict";

/* ================================================================
   Deep Microcap Screener — frontend
   Loads the full research dataset and board metadata from the API,
   then drives the same interactive board as the original single-file
   version: filters, sliders, full-text search, a sortable table, a
   company detail drawer, watchlist, side-by-side compare, CSV export,
   shareable URL state, and keyboard navigation.
   ================================================================ */

async function fetchJSON(url) {
  const r = await fetch(url, {credentials: "same-origin"});
  if (r.status === 401) {
    /* session ended (logged out elsewhere, expired, or access removed) */
    location.href = "/login?next=" + encodeURIComponent(location.pathname + location.hash);
    throw new Error("Login required");
  }
  if (!r.ok) throw new Error(url + " -> HTTP " + r.status);
  return r.json();
}

async function boot() {
  const [DATA, META, ASME] = await Promise.all([
    fetchJSON("/api/companies"),
    fetchJSON("/api/meta"),
    /* the board still loads if the ASME list can't */
    fetchJSON("/api/asme").catch(function(){ return {scanned_on: null, companies: []}; }),
  ]);

  const BUILD = META.build || {version: "\u2014", built: "\u2014", history: []};
  const SCREENS = META.screens || {};
  const SHORT = META.short || {};
  const BUILD_STAMP = META.build_stamp;
  const CANDIDATES = META.candidates || [];
  const BUILD_NEW = META.build_new;

  /* Keep the header build stamp and page chrome sourced from the API
     instead of hand-edited on every publish. */
  document.title = "Deep Sweep — " + DATA.length + " companies";
  const qElBoot = document.getElementById("q");
  if (qElBoot) qElBoot.placeholder = qElBoot.placeholder.replace("Search companies", "Search " + DATA.length + " companies");
  const verElBoot = document.querySelector(".vver"), dateElBoot = document.querySelector(".vdate");
  if (verElBoot) verElBoot.textContent = BUILD.version || "\u2014";
  if (dateElBoot) dateElBoot.textContent = BUILD.built ? ("Updated " + BUILD.built) : "";

  /* Per-screen counts on the methodology card, computed from the live data
     rather than hand-typed, so the write-up can never drift out of sync
     with what is actually on the board. */
  (function fillScreenCounts(){
    const counts = {};
    DATA.forEach(function(d){ counts[d.screen] = (counts[d.screen]||0) + 1; });
    function set(id, key){ const el=document.getElementById(id); if(el) el.textContent = counts[key]!==undefined ? counts[key] : "0"; }
    set("n-v3-deep","v3-deep"); set("n-v7-new","v7-new"); set("n-v3-screen","v3-screen");
    set("n-v4-moat","v4-moat"); set("n-v4-triage","v4-triage"); set("n-v5-new","v5-new");
    set("n-v6-new","v6-new"); set("n-v8-moat","v8-moat"); set("n-v8-weekly","v8-weekly"); set("n-user","user");
    set("n-deep-sweep","deep-sweep");
  })();

const THEMES = [...new Set(DATA.map(d=>(d.theme||'').split(' / ')[0]))];
/* search index is built here rather than shipped in the data — same result, ~400KB smaller file */
const QFIELDS=['name','code','nse_code','bse_code','theme','sector','industry','business','moat_note',
  'import_substitution','why_obscure','risk_note','pricing_power_note','guidance_quote','cwip_note',
  'claim_grade','triage_verdict','liquidity_note','verify_comment','theme_detail'];
DATA.forEach(d=>{
  d._q = (QFIELDS.map(k=>d[k]||'').join(' ') + ' ' + (d.warnings||[]).join(' ')
          + ' ' + SCREENS_LABEL(d.screen)).toLowerCase();
  /* name and tickers only: a company search should land on that company, not on
     every write-up that happens to mention it */
  d._n = [d.name,d.code,d.nse_code,d.bse_code].filter(Boolean).join(' ').toLowerCase();
});
/* true when the search matches a company name or ticker; only when nothing does
   is the search widened to the research text, and the hit line says so */
let NAMEHIT = false;
function SCREENS_LABEL(s){return {'v3-deep':'v3 deep','v3-screen':'v3 screen','v4-moat':'v4 moat monopoly',
  'v4-triage':'triage','v5-new':'v5 new sweep','v6-new':'v6 new sectors','v7-new':'v7 depth expansion','user':'requested added on request','deep-sweep':'Deep Sweep','auto':'auto-added'}[s]||'';}
const SERIES = ['--s1','--s2','--s3','--s4','--s5','--s6'];
/* Nine themes cannot be given nine safe categorical hues, and cycling six would make
   two themes share a colour - a key that lies. So no chart encodes theme by colour:
   the theme is always spelled out in text, and the marks use a single hue. */

/* Candidates from the exchange listing scan. Deliberately a separate array from DATA:
   these are unscored, unverified names that a script noticed, and mixing them into the
   board would put things carrying no research beside 310 things that do. Promotion out
   of here is a human act. scan-listings.mjs rewrites everything between the markers. */
/* When the weekly pass last finished. The board has no clock it can trust and no way to
   fetch one, so this is written in by update-weekly.mjs. If it is missing, the freshness
   chip says the scan has never run rather than inventing a date. */

/* ASME certificate holders from the weekly scan, keyed by the board company
   each one is (the API does the matching). Drives the Screen filter, the
   ASME line on scorecards and the ASME Certified list. */
const ASME_BY_CODE = {};
(ASME.companies||[]).forEach(c=>{ if(c.board_code) ASME_BY_CODE[c.board_code]=c; });
{ const n=document.getElementById('asme-filter-n'); if(n) n.textContent=Object.keys(ASME_BY_CODE).length; }
{ const n=document.getElementById('auto-filter-n'); if(n) n.textContent=DATA.filter(d=>d.screen==='auto').length; }
const CG={'verified':'cg-verified','company-stated':'cg-company','none claimed':'cg-none','DEBUNKED':'cg-debunked'};
const pend = '<span class="pend" title="Not pulled yet for this name">&#8943;</span>';
const shortT = t => SHORT[t] || t;
const base = d => (d.theme||'').split(' / ')[0];
const scrURL = d => `https://www.screener.in/company/${d.code}/`;
const exURL = d => d.nse_code && !/^\d+$/.test(d.nse_code)
  ? `https://www.nseindia.com/get-quotes/equity?symbol=${encodeURIComponent(d.nse_code)}`
  : (d.bse_code ? `https://www.bseindia.com/stock-share-price/a/a/${d.bse_code}/` : null);
const nz = v => (v===null||v===undefined||v==='')?null:+v;
const fmt = (v,d=1)=> v===null||v===undefined||isNaN(v) ? '—' : (+v).toFixed(d);
const fmtI = v => v===null||v===undefined||isNaN(v) ? '—' : Math.round(v).toLocaleString('en-IN');
const esc = s => String(s==null?'':s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));

/* ---------- icons ----------
   One small line-icon set for tiles, theme folders and Market view stages.
   Paths are drawn on a 24px grid and stroked with currentColor. */
const ICON_PATHS={calendar:'<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  building:'<path d="M5 20V6.5L12 3l7 3.5V20"/><path d="M9 20v-4h6v4"/><path d="M9 9.5h.01M15 9.5h.01M9 13h.01M15 13h.01"/>',
  folder:'<path d="M3.5 7h6l2 2.2h9V19h-17z"/>',
  flag:'<path d="M5.5 21V4"/><path d="M5.5 4.5h11l-2.2 3.8 2.2 3.8h-11"/>',
  trend:'<path d="M3.5 17.5l6-6 4 4 7-7.5"/><path d="M15 8h5.5v5.5"/>',
  cycle:'<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4.2h-4.2"/>',
  hourglass:'<path d="M7 3.5h10M7 20.5h10"/><path d="M8 3.5c0 5 8 5 8 8.5s-8 3.5-8 8.5M16 3.5c0 5-8 5-8 8.5s8 3.5 8 8.5"/>',
  shield:'<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.3-7.5 9.5-4.3-1.2-7.5-4.9-7.5-9.5V6z"/><path d="M9 12l2.2 2.2L15.5 10"/>',
  plus:'<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M12 8v8M8 12h8"/>',
  bolt:'<path d="M13 3L5.5 13.5H12L11 21l7.5-10.5H12z"/>',
  gear:'<circle cx="12" cy="12" r="3"/><path d="M12 3.5v2.2M12 18.3v2.2M20.5 12h-2.2M5.7 12H3.5M18 6l-1.6 1.6M7.6 16.4L6 18M18 18l-1.6-1.6M7.6 7.6L6 6"/>',
  chip:'<rect x="6.5" y="6.5" width="11" height="11" rx="2"/><path d="M9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3"/>',
  flask:'<path d="M9.5 3.5h5M10.5 3.5v5.5L5 19a1.5 1.5 0 0 0 1.3 2h11.4a1.5 1.5 0 0 0 1.3-2l-5.5-10V3.5"/><path d="M7.5 15h9"/>',
  cube:'<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
  pulse:'<path d="M3 12h4l2.5-5.5 4 11 2.5-5.5H21"/>',
  car:'<path d="M4 16.5V12l2-5h12l2 5v4.5"/><path d="M3.5 12h17"/><circle cx="7.5" cy="16.5" r="1.8"/><circle cx="16.5" cy="16.5" r="1.8"/>',
  thread:'<path d="M5 20L19 4"/><circle cx="17.5" cy="5.5" r="2.5"/><path d="M4 8c4 0 6 2 8 4s4 4 8 4"/>',
  bricks:'<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M3.5 9.7h17M3.5 14.3h17M9 5v4.7M15 9.7v4.6M9 14.3V19"/>',
  bag:'<path d="M5 8.5h14l-1 12H6z"/><path d="M9 8.5V7a3 3 0 0 1 6 0v1.5"/>',
  leaf:'<path d="M5 19c0-8.5 5.5-14 15-14 0 9.5-5.5 15-14 15"/><path d="M5 19l7.5-7.5"/>',
  box:'<path d="M3.5 8L12 4l8.5 4v8L12 20l-8.5-4z"/><path d="M3.5 8L12 12l8.5-4M12 12v8M7.8 6l8.4 4"/>',
  truck:'<path d="M3 6.5h11v9H3zM14 10h4l3 3v2.5h-7"/><circle cx="7" cy="17" r="1.8"/><circle cx="17.5" cy="17" r="1.8"/>',
  drop:'<path d="M12 3.5c3.5 4.2 6 7.5 6 10.5a6 6 0 0 1-12 0c0-3 2.5-6.3 6-10.5z"/>',
  factory:'<path d="M3.5 20V10l5 3V10l5 3V5h3v15z"/><path d="M3.5 20h17"/>',
  coil:'<path d="M4 12c2-4 4-4 6 0s4 4 6 0 3-3 4-2"/><path d="M4 17h16"/>',
  rocket:'<path d="M12 3c3.5 2 5 5.5 5 9l-2 3H9l-2-3c0-3.5 1.5-7 5-9z"/><circle cx="12" cy="9.5" r="1.6"/><path d="M9.5 18L8 21M14.5 18L16 21"/>',
  mountain:'<path d="M3 19.5l6-9 3.5 5 2.5-3.5 6 7.5z"/><path d="M14.5 5.5h4v4"/>',
  done:'<path d="M5.5 21V4"/><path d="M5.5 4.5h11l-2.2 3.8 2.2 3.8h-11"/><path d="M13 17.5l1.8 1.8 3.7-3.7"/>',
  sun:'<circle cx="12" cy="12" r="3.8"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6"/>',
  climb:'<path d="M5 19L19 5"/><path d="M9.5 5H19v9.5"/>',
  sprout:'<path d="M12 21v-9"/><path d="M12 12c0-4-2.5-6.5-7-6.5 0 4 2.5 6.5 7 6.5z"/><path d="M12 14.5c0-3.5 2.2-5.5 6.5-5.5 0 3.5-2.2 5.5-6.5 5.5z"/>',
};
const icon = name => `<svg class="ic-svg" viewBox="0 0 24 24" aria-hidden="true">${ICON_PATHS[name]||ICON_PATHS.folder}</svg>`;
const THEME_ICON=[[/defen|aero/i,'shield'],[/pharma/i,'flask'],[/medical|diagnos/i,'plus'],[/health|testing/i,'pulse'],[/electric|energy|power/i,'bolt'],
  [/machin|engineer|capital/i,'gear'],[/electron|semi/i,'chip'],[/chem|pharma/i,'flask'],[/material|mineral|metal/i,'cube'],
  [/auto|mobility/i,'car'],[/textile/i,'thread'],[/building|construct/i,'bricks'],[/consumer|appliance/i,'bag'],
  [/agri|food/i,'leaf'],[/packag|plastic/i,'box'],[/transport|logist|rail|marine/i,'truck'],[/water|environ/i,'drop'],[/process/i,'factory']];
const themeIcon = t => icon((THEME_ICON.find(([re])=>re.test(t))||[0,'folder'])[1]);
const TILE_ICON={all:'building', themes:'folder', overhang:'flag', guide15:'trend', turn:'cycle', debtfix:'shield', nolens:'hourglass', deals:'bolt', movers:'pulse', rescal:'calendar'};

/* data for the two data-driven tiles and the Overview panels (filled in by ovLoad, further down) */
const OV={deals:null, ann:null, movers:null, setups:null, reports:null, ipo:null, rescal:null};
/* ---------- stat tiles ---------- */
function renderTiles(){
  const n = k => DATA.filter(d=>d[k]).length;
  const pending = DATA.filter(d=>!d.has_lens_data).length;
  const t = [
    [String(DATA.length),'Companies on the board','89 v3 · 58 v4 · 11 triage · 144 from three 2026 sweeps · 8 requested',null,'all'],
    [String(THEMES.length),'Themes covered','Every one now has real depth — the thinnest holds 5 names, the largest 64',"var(--s6)",'themes'],
    [String(n('capex_overhang')),'High P/E + heavy CWIP','P/E &gt; 40 and CWIP &#8805; 15% of net block',"var(--crit)",'overhang'],
    [String(n('guidance_over15')),'Management guides &gt; 15%','A further '+(n('guidance_flag')-n('guidance_over15'))+' made an unquantified forward statement',"var(--good-ink)",'guide15'],
    [String(n('pat_turnaround')),'PAT turned positive','Latest period profitable after a loss in the prior three',"var(--s1)",'turn'],
    [String(n('debt_restructuring')),'Debt restructuring + turning profitable','Borrowings down 20%+ off their peak alongside a PAT turnaround',"var(--s1)",'debtfix'],
    [String(pending),'Awaiting the capex pass','CWIP, guidance and quarterly PAT not yet pulled for these',"var(--muted)",'nolens'],
    [OV.deals ? String(ovBoardDeals().length) : '—','Bulk & block deals, board names','Disclosed deals in the last 7 days in companies on your board',"var(--s4)",'deals'],
    [OV.movers && OV.movers.snapshot ? String(ovBoardMoves().length) : '—','Board names moving 4%+','On the latest scanned session',"var(--s3)",'movers'],
    [OV.rescal ? String(rcWithin(10).length) : '—','Reporting in 10 days','Confirmed, expected or at the SEBI deadline — see the Results Calendar',"var(--s6)",'rescal'],
  ];
  /* Every tile that maps onto a filter is a button - the number you just read is the
     quickest route to the names behind it. */
  document.getElementById('tiles').innerHTML = t.map(([v,k,nn,c,tg])=>{
    const tag = tg ? 'button' : 'div';
    const tip = tg==='all' ? 'Show every company on the board' : tg==='themes' ? 'Open the theme folders' : tg==='deals' ? 'Open Bulk & Block Deals' : tg==='movers' ? 'Open the Movers screen' : tg==='rescal' ? 'Open the Results Calendar' : 'Show only these companies';
    const at  = tg ? ` type="button" class="tile" data-tile="${tg}" title="${tip}"` : ' class="tile"';
    /* A bare count leaves the reader doing arithmetic against 310. The share bar puts
       the denominator back without spending a second number on it. The first tile IS
       the denominator, and the themes tile counts themes rather than companies, so
       neither gets one. */
    const num = Number(String(v).replace(/[^0-9.]/g,''));
    const share = (tg && tg!=='all' && tg!=='themes' && tg!=='deals' && tg!=='movers' && tg!=='rescal' && isFinite(num) && DATA.length) ? (num/DATA.length)*100 : null;
    const bar = share===null ? '' : `<div class="tbar" title="${num} of ${DATA.length} companies — ${share.toFixed(share<1?1:0)}%"><i style="width:${Math.max(share,1.2).toFixed(1)}%;background:${c||'var(--ink2)'}"></i></div>`;
    return `<${tag}${at} style="--tile:${c||'#0a73a8'}"><span class="tile-ic">${icon(TILE_ICON[tg]||'building')}</span><div class="v"${c?` style="color:${c}"`:''}>${v}</div><div class="k">${k}</div>${bar}<div class="n">${nn}</div></${tag}>`;
  }).join('');
}
renderTiles();

/* ---------- state ---------- */
const SL = [
  {k:'promoter_pct',      lab:'Min promoter holding',      step:1,    unit:'%'},
  {k:'fii_pct',           lab:'Min FII holding',           step:0.25, unit:'%'},
  {k:'dii_pct',           lab:'Min DII holding',           step:0.25, unit:'%'},
  {k:'public_pct',        lab:'Max public / retail float', step:1,    unit:'%', inv:true},
  {k:'market_cap_cr',     lab:'Max market cap',            step:100,  unit:' cr', inv:true, pre:'₹'},
  {k:'num_shareholders',  lab:'Max retail shareholders',   step:500,  unit:'',  inv:true},
  {k:'roce_pct',          lab:'Min ROCE',                  step:1,    unit:'%'},
  {k:'cwip_pct_net_block',lab:'Min CWIP % of net block',   step:1,    unit:'%'},
  {k:'final_score',       lab:'Min composite score',       step:1,    unit:''},
];
/* Ranges are derived from the data so that the default position of every slider
   excludes nothing. Hard-coded bounds silently dropped the larger v4 names. */
SL.forEach(s=>{
  const vals = DATA.map(d=>nz(d[s.k])).filter(v=>v!==null);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  lo = Math.floor(lo/s.step)*s.step;
  hi = Math.ceil(hi/s.step)*s.step;
  if(hi<=lo) hi = lo + s.step;
  s.min = lo; s.max = hi; s.v = s.inv ? hi : lo;
});

/* Recent listings. There is no listing_date on these records, so this reads the
   research notes rather than a field — which is why the chip says "flagged in the
   notes" and not "listed since". It finds the 81 names whose own write-up calls them
   an SME IPO or a recent listing; a recent listing whose note never mentions it will
   be missed. A real listing-date index has to come from the exchanges, not from prose. */
const IPO_RE = /\b(IPO|SME (?:IPO|listing|platform)|listed in 20\d\d|recently listed|newly listed|freshly listed|lock-?in|anchor investor)\b/i;
const ipoText = d => [d.liquidity_note,d.why_obscure,d.data_note,d.business,d.risk_note,d.watch_note,d.moat_note]
  .filter(Boolean).join(' ');
const RECENT_LISTING = new WeakMap();
function isRecentListing(d){
  if(!RECENT_LISTING.has(d)){
    /* when the note does name a year, honour it — a 2021 listing is not a recent one.
       When it does not, keep the name: SME-platform listings skew recent anyway. */
    const y = listingYear(d);
    RECENT_LISTING.set(d, IPO_RE.test(ipoText(d)) && !(y && +y < 2023));
  }
  return RECENT_LISTING.get(d);
}
/* the year, when the note happens to give one — shown in the chip's tooltip */
function listingYear(d){
  const m = ipoText(d).match(/(?:listed|listing|IPO)\D{0,24}?(20[12]\d)|(20[12]\d)\D{0,24}?(?:listed|listing|IPO)/i);
  return m ? (m[1]||m[2]) : null;
}

const TG = {overhang:false, heavycap:false, guide15:false, guideany:false, turn:false, debtfix:false, caputil:false, pivot:false,
            haslens:false, ipo:false, asme:false, auto:false,
            nolens:false, watch:false,
            nosme:false, nopledge:false, realsub:false, cheap:false, ongate:false};
/* The watchlist is the one piece of state that belongs to the reader rather than to the
   data, so it is kept in localStorage and survives a reload. */
let WATCH = new Set();
try{ WATCH = new Set(JSON.parse(localStorage.getItem('dms.watch')||'[]')); }catch(e){}
/* 'server' once logged in: the list lives in the user's account (/api/watchlist),
   private to them and the same on every device. 'local' with accounts off. */
var WMODE = 'local';
let BUSY = false;
let QUERY = '', QTERMS = [], NEWSINCE = null;
let activeThemes = new Set(THEMES);
let sortKey='final_score', sortDir=-1;

/* ---------- pages ----------
   The board is one page at a time, following the sidebar:
     overview  - the stat tiles; a tile shows only the companies behind it
     themes    - the theme folders; a folder shows only that theme's companies
     filters   - Screens: the search box and the filter lenses together, in one
                 place -- a search, a lens, or both at once shows only the
                 companies that match (used to be two separate pages)
     method    - how the scores work
   Moving to another page clears whatever was picked on the last one, so a theme
   chosen on Themes never quietly narrows what Screens shows. */
const VIEWS=['overview','companies','company','themes','market','filters','gallery','reports','rescal','rpreview','ipor','sectors','sstrength','mpulse','deals','news','method'];
const NAV={'overview-link':'overview','companies-link':'companies','market-link':'market',
           'filters-link':'filters','gallery-link':'gallery','reports-link':'reports','rescal-link':'rescal','rpv-link':'rpreview','ipor-link':'ipor','sectors-link':'sectors','sstrength-link':'sstrength','mpulse-link':'mpulse','deals-link':'deals','news-link':'news','watchlist-link':'watchlist'};
const LENSES=['overhang','heavycap','guide15','guideany','turn','debtfix','caputil','pivot','haslens','ipo','asme','auto'];
const TILE_LABEL={all:'Companies on the board',overhang:'High P/E + heavy CWIP',guide15:'Management guides > 15%',
                  turn:'PAT turned positive',debtfix:'Debt restructuring + turning profitable',
                  caputil:'Capacity utilisation ramping up',pivot:'Product-mix pivot',
                  nolens:'Awaiting the capex pass'};
let VIEW='overview', NAVID='overview-link', TILE=null;
/* Movers and Watchlist live as tabs inside Screens now, not their own
   top-level nav entries -- two fewer tabs competing for room in the top
   nav row. */
const FL={tab:'filters'};

function setView(v, opts){
  opts=opts||{};
  /* 'movers'/'watchlist' are old top-level views, now tabs inside Screens
     -- accept either name as an alias so any caller still asking for them
     by name (a stale "what's new" log entry, old code) lands correctly. */
  if(v==='movers' || v==='watchlist'){ VIEW='filters'; FL.tab=v; }
  else VIEW = VIEWS.includes(v) ? v : 'overview';
  /* Screens holds the watchlist as one of its tabs, but the menu lists it
     under Track -- so which button lights up follows the open tab. */
  NAVID = VIEW==='filters' ? (FL.tab==='watchlist' ? 'watchlist-link' : 'filters-link')
        : opts.nav || (VIEW==='company' ? 'companies-link' : VIEW+'-link');
  if(!opts.keep) clearFilters();
  if(!opts.keep && VIEW==='sstrength') SS.slug=null;
  if(!opts.keep && VIEW==='ipor') IPR.symbol=null;
  document.body.dataset.view=VIEW;
  document.querySelectorAll('[data-views]').forEach(el=>{ el.hidden=!el.dataset.views.split(' ').includes(VIEW); });
  navSync();
  const activeLink=document.getElementById(NAVID);
  if(activeLink) activeLink.scrollIntoView({block:'nearest', inline:'nearest'});
  if(!opts.keep) window.scrollTo({top:0,behavior:'smooth'});
  render();
  if(VIEW==='gallery') openGallery();
  if(VIEW==='market') openMarket();
  if(VIEW==='reports'){ if(!opts.keep) RP.code=null; openReports(); }
  if(VIEW==='sectors'){ if(!opts.keep){ SC.slug=null; SC.edition=null; } openSectors(); }
  if(VIEW==='filters'){ flWireTabs(); if(FL.tab==='movers') openMovers(); }
  if(VIEW==='deals') openDeals();
  if(VIEW==='rescal') openResCal();
  if(VIEW==='rpreview'){ const pt=new URLSearchParams(location.hash.slice(1)).get('pt'); if(pt) RPV.tab=pt; openRPreview(); }
  if(VIEW==='companies') openCompanies();
  if(VIEW==='sstrength') openSStrength();
  if(VIEW==='mpulse') openMarginPulse();
  if(VIEW==='company') coPageRender();
  if(VIEW==='ipor') openIpoReports();
  if(VIEW==='news') openNews();
  const ts=document.getElementById('top-search');
  if(ts && VIEW!=='filters') ts.value='';
}
Object.keys(NAV).forEach(id=>{
  const link=document.getElementById(id);
  if(link) link.onclick=e=>{
    e.preventDefault();
    if(id==='filters-link' && FL.tab==='watchlist') FL.tab='filters';
    setView(NAV[id],{nav:id});
  };
});
/* The menu is two levels: four sections, and under them only the pages of
   the section you are in. The open page decides the section, so every
   existing way of landing on a page (a link, the URL, the back button)
   opens the right one without knowing sections exist. */
function navSync(){
  const act=document.getElementById(NAVID);
  const sec=(act && act.dataset.sec) || 'today';
  document.querySelectorAll('.nav-tabs .side-link').forEach(l=>{
    l.classList.toggle('active', l.id===NAVID);
    l.hidden = l.dataset.sec!==sec;
  });
  document.querySelectorAll('.nav-sec').forEach(b=>{
    const on=b.dataset.sec===sec;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', on?'true':'false');
  });
  const nt=document.querySelector('.nav-tabs');
  if(nt) nt.dispatchEvent(new Event('scroll'));
}
document.querySelectorAll('.nav-sec').forEach(b=>b.onclick=()=>{
  if(b.classList.contains('active')) return;
  const first=document.querySelector('.nav-tabs .side-link[data-sec="'+b.dataset.sec+'"]');
  if(first) first.click();
});

/* Enough tabs have piled up that the row can silently overflow on ordinary
   window widths (style.css has fought this same problem a few times as tabs
   were added). A hidden-scrollbar overflow means whichever tab is right-most
   -- newest first, so News Channel today -- can end up scrolled out of view
   with nothing on screen suggesting it exists. Fade the clipped edge and
   let a plain mouse wheel move the row, on top of the now-visible scrollbar
   in the CSS. */
(function(){
  const nt=document.querySelector('.nav-tabs');
  if(!nt) return;
  const update=()=>{
    const max=nt.scrollWidth-nt.clientWidth;
    nt.classList.toggle('ov-l', nt.scrollLeft>4);
    nt.classList.toggle('ov-r', nt.scrollLeft<max-4);
  };
  update();
  nt.addEventListener('scroll', update, {passive:true});
  window.addEventListener('resize', update);
  if(window.ResizeObserver) new ResizeObserver(update).observe(nt);
  nt.addEventListener('wheel', e=>{
    if(!e.deltaY || e.shiftKey) return;
    nt.scrollLeft+=e.deltaY;
    e.preventDefault();
  }, {passive:false});
})();

/* Does the current page have a picked set of companies to list? */
function sliderMoved(){ return SL.some(s=>s.inv ? s.v<s.max : s.v>s.min); }
function showResults(){
  if(VIEW==='overview')  return TILE!==null;
  if(VIEW==='filters')   return FL.tab==='filters' && (QTERMS.length>0 || !!NEWSINCE || LENSES.some(k=>TG[k]) || sliderMoved());
  return false;
}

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
  {k:'name',  l:'Company',  f:d=>`<a class="nm" href="${scrURL(d)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" title="Open on screener.in">${hl(d.name)} <span class="ext">↗</span></a><span class="tc">${hl(d.code||'')}${d.tier===2?' · Tier 2':''}${d.added_on===BUILD_NEW?' · <b class="newbadge">NEW</b>':''}${ASME_BY_CODE[d.code]?' · <b class="asme-tag" title="Holds an active ASME certificate">ASME</b>':''}${d.screen==='auto'?' · <b class="auto-tag" title="Auto-added by the daily 7 AM screen; not yet researched by hand">AUTO-ADDED</b>':''}</span>`},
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

/* ---------- drawer ---------- */
const drawer=document.getElementById('drawer'), scrim=document.getElementById('scrim');

/* ---------- Quarterly results trend and the guidance tracker (scorecard) ----------
   results_in: eight quarters of sales / margin / profit per company, from screener.in, refreshed daily
   (scripts/run_results_in.py). guidance_in: numeric targets management stated on earnings calls, the
   exact sentence, and whether each came true once the year was reported (scripts/run_guidance_in.py).
   Both are written by the daily India job and only read here. */
const INTEL={res:null, gd:null, tr:null};
let DRAWER_D=null;
INTEL.loading=Promise.all([fetchJSON('/api/results-in').catch(()=>null), fetchJSON('/api/guidance-in').catch(()=>null),
             fetchJSON('/api/transcripts-in').catch(()=>null)]).then(([r,g,t])=>{
  INTEL.res=r; INTEL.gd=g; INTEL.tr=t;
  if(drawer.classList.contains('on') && DRAWER_D) openDrawer(DRAWER_D);   /* the scorecard was opened before the data arrived */
});
const MON_S={jan:'Jan',feb:'Feb',mar:'Mar',apr:'Apr',may:'May',jun:'Jun',jul:'Jul',aug:'Aug',sep:'Sep',oct:'Oct',nov:'Nov',dec:'Dec'};
const qLabel = p => { const m=/([A-Za-z]{3})\w*\s+(\d{4})/.exec(p||''); return m ? m[1].slice(0,3)+" '"+m[2].slice(2) : (p||''); };
const cr = v => v===null||v===undefined ? '—' : Math.abs(v)>=100000 ? fmt(v/100000,2)+' L cr' : Math.abs(v)>=10000 ? fmt(v/1000,1)+'k' : fmtI(v);
const yoyTxt = v => v===null||v===undefined ? '—' : `<span class="${v>0?'ov-up':v<0?'ov-dn':''}">${v>0?'+':''}${fmt(v,0)}%</span>`;

/* bars for one series: pts = [[label, value], ...]; negative values red, the latest quarter solid */
function qBars(pts, title){
  const vals=pts.map(p=>p[1]).filter(v=>v!==null && v!==undefined);
  if(vals.length<2) return '';
  const W=300,H=96,B=22,T=12;
  const hi=Math.max(0,...vals), lo=Math.min(0,...vals), span=(hi-lo)||1;
  const zero=T+(hi/span)*(H-T-B), step=W/pts.length, bw=Math.min(24,step-6);
  let s=`<div style="flex:1 1 280px;min-width:250px"><div class="qsrc" style="margin-bottom:2px">${esc(title)}</div><svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto" role="img" aria-label="${esc(title)}">`;
  s+=`<line x1="0" x2="${W}" y1="${zero}" y2="${zero}" stroke="var(--axis)" stroke-width="1"/>`;
  pts.forEach(([lab,v],i)=>{
    if(v===null||v===undefined) return;
    const cx=i*step+step/2, h=Math.max(1.5,Math.abs(v)/span*(H-T-B)), y=v>=0?zero-h:zero;
    s+=`<rect x="${cx-bw/2}" y="${y}" width="${bw}" height="${h}" rx="2" fill="${v<0?'var(--crit)':i===pts.length-1?'var(--s1)':'var(--s3)'}" fill-opacity="${i===pts.length-1?.95:.62}"><title>${esc(lab)}: ₹${cr(v)} cr</title></rect>`;
    s+=`<text x="${cx}" y="${H-8}" text-anchor="middle" class="tk" style="font-size:8.5px">${esc(lab)}</text>`;
    s+=`<text x="${cx}" y="${v>=0?y-3:y+h+9}" text-anchor="middle" class="tk" style="font-size:8.5px">${cr(v)}</text>`;
  });
  return s+'</svg></div>';
}
/* the operating margin as a line with its values */
function qLine(pts, title){
  const vals=pts.map(p=>p[1]).filter(v=>v!==null&&v!==undefined);
  if(vals.length<2) return '';
  const W=300,H=96,B=22,T=14, lo=Math.min(...vals), hi=Math.max(...vals), span=(hi-lo)||1, step=W/pts.length;
  const xy=pts.map(([l,v],i)=>v===null||v===undefined?null:[i*step+step/2, T+(1-(v-lo)/span)*(H-T-B)]);
  const path=xy.filter(Boolean).map(p=>p[0].toFixed(1)+','+p[1].toFixed(1)).join(' ');
  let s=`<div style="flex:1 1 280px;min-width:250px"><div class="qsrc" style="margin-bottom:2px">${esc(title)}</div><svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto" role="img" aria-label="${esc(title)}">`;
  s+=`<polyline points="${path}" fill="none" stroke="var(--s2)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  pts.forEach(([lab,v],i)=>{ const p=xy[i]; if(!p) return;
    s+=`<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="var(--s2)"><title>${esc(lab)}: ${fmt(v,1)}%</title></circle>`;
    s+=`<text x="${p[0]}" y="${p[1]-6}" text-anchor="middle" class="tk" style="font-size:8.5px">${fmt(v,0)}%</text>`;
    s+=`<text x="${p[0]}" y="${H-8}" text-anchor="middle" class="tk" style="font-size:8.5px">${esc(lab)}</text>`; });
  return s+'</svg></div>';
}

function quarterlyHtml(d){
  const e=INTEL.res && INTEL.res.companies && INTEL.res.companies[d.code];
  if(!e || !e.quarters || !e.quarters.periods) return '';
  const q=e.quarters, n=q.periods.length, from=Math.max(0,n-8);
  const idx=[]; for(let i=from;i<n;i++) idx.push(i);
  const g=(k,i)=>{ const a=q[k]; return a && i>=0 && i<a.length ? a[i] : null; };
  const yoy=(k,i)=>{ const a=g(k,i), b=g(k,i-4); return a!==null && b!==null && b>0 ? (a/b-1)*100 : null; };
  const lab=i=>qLabel(q.periods[i]);
  const last=n-1, sy=yoy('sales',last), py=yoy('net_profit',last);
  const rows=(name,f)=>`<tr><td>${name}</td>${idx.map(i=>`<td class="n">${f(i)}</td>`).join('')}</tr>`;
  return `<div class="sec"><h4>Quarterly results — last ${idx.length} quarters (₹ crore${e.basis?', '+esc(e.basis):''})</h4>
    <div style="display:flex;gap:14px;flex-wrap:wrap">
      ${qBars(idx.map(i=>[lab(i),g('sales',i)]),'Sales')}${qBars(idx.map(i=>[lab(i),g('net_profit',i)]),'Net profit')}${qLine(idx.map(i=>[lab(i),g('opm',i)]),'Operating margin')}
    </div>
    <p style="margin-top:6px">${esc(qLabel(q.periods[last]))}: sales <b>₹${cr(g('sales',last))} cr</b> (${yoyTxt(sy)} YoY), operating margin <b>${g('opm',last)===null?'—':fmt(g('opm',last),0)+'%'}</b>, net profit <b>₹${cr(g('net_profit',last))} cr</b> (${yoyTxt(py)} YoY).</p>
    <div class="mv-tablewrap" style="margin-top:8px"><table class="mv-table"><thead><tr><th></th>${idx.map(i=>`<th class="n">${esc(lab(i))}</th>`).join('')}</tr></thead><tbody>
      ${rows('Sales',i=>cr(g('sales',i)))}${rows('YoY %',i=>yoyTxt(yoy('sales',i)))}${rows('Operating margin',i=>g('opm',i)===null?'—':fmt(g('opm',i),0)+'%')}
      ${rows('Net profit',i=>cr(g('net_profit',i)))}${rows('YoY %',i=>yoyTxt(yoy('net_profit',i)))}${rows('EPS (₹)',i=>g('eps',i)===null?'—':fmt(g('eps',i),2))}
    </tbody></table></div>
    <p class="caveat" style="margin-top:8px">Figures as published on screener.in, refreshed daily; year-on-year compares with the same quarter a year earlier.</p></div>`;
}

const GT_METRIC={revenue_growth:'Revenue growth', profit_growth:'Profit growth', ebitda_margin:'EBITDA margin', pat_margin:'PAT margin',
                 revenue_amount:'Revenue', capex:'Capex', order_inflow:'Order inflow', gross_margin:'Gross margin'};
const GT_CMP={min:'more than ', max:'up to ', approx:'around ', about:''};
function gtTarget(s){
  const cmp=GT_CMP[s.cmp]||'';
  const v = s.unit==='%' ? (s.low===s.high ? fmt(s.low,1)+'%' : fmt(s.low,1)+'–'+fmt(s.high,1)+'%')
                         : (s.low===s.high ? '₹'+fmtI(s.low)+' cr' : '₹'+fmtI(s.low)+'–'+fmtI(s.high)+' cr');
  const h=s.horizon||{};
  const when = h.fy ? 'FY'+String(h.fy).slice(2) : h.multi ? 'multi-year' : h.quarter ? 'a quarter' : 'no period stated';
  return `<b>${GT_METRIC[s.metric]||esc(s.metric)}</b> ${cmp}${v}<small>${when}</small>`;
}
const GT_STATUS={met:['Met','gt-met'], narrow_miss:['Narrowly missed','gt-near'], missed:['Missed','gt-miss'], pending:['Not yet reported','gt-pend'],
                 long_term:['Multi-year','gt-pend'], quarter:['Quarterly','gt-pend'], no_horizon:['No period stated','gt-pend'], not_checkable:['Not checkable from results','gt-pend']};
function gtRow(s){
  const st=s.verify||{}, m=GT_STATUS[st.status]||['—','gt-pend'];
  const actual = st.actual!==undefined && st.actual!==null ? `<small>actual ${s.unit==='%'?fmt(st.actual,1)+'%':'₹'+fmtI(st.actual)+' cr'} (FY${String(st.fy).slice(2)})</small>` : '';
  const q=s.quote.length>230 ? s.quote.slice(0,229)+'…' : s.quote;
  return `<tr><td>${['','Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][+s.call.slice(5,7)]+' '+s.call.slice(0,4)}</td>
    <td class="gt-q">“${esc(q)}” ${trOnFile(s.source)
      ? `<a href="#" data-tr-src="${esc(s.source)}" data-tr-q="${esc(s.quote.split(/\s+/).slice(0,7).join(' '))}">read in transcript</a> · <a href="${esc(s.source)}" target="_blank" rel="noopener">PDF ↗</a>`
      : `<a href="${esc(s.source)}" target="_blank" rel="noopener">transcript ↗</a>`}</td>
    <td>${gtTarget(s)}</td><td><span class="gt-badge ${m[1]}">${m[0]}</span>${actual}</td></tr>`;
}
/* ---------- Earnings-call transcript reader ----------
   Each board company's newest four calls, laid out from the transcript PDF by scripts/run_transcripts_in.py:
   speakers with their title (management) or firm (analysts), numbered turns, where the Q&A starts.
   Opens in the modal from the scorecard, from a guidance quote, or from a #tr=CODE:YYYY-MM link. */
const TR={cache:{}, doc:null, call:null, q:'', who:'', part:'', hit:0};
function trCalls(code){ return (INTEL.tr && INTEL.tr.companies && INTEL.tr.companies[code]) || []; }
function trOnFile(src){ const c=INTEL.tr && INTEL.tr.companies; if(!c||!src) return null;
  for(const [code,calls] of Object.entries(c)){ const k=calls.find(x=>x.source===src); if(k) return {code, ym:k.ym}; } return null; }
function trDate(c){ return c.call_date ? rcDayLong(c.call_date) : c.date; }
function transcriptsHtml(d){
  const calls=trCalls(d.code);
  if(!calls.length) return '';
  return `<div class="sec"><h4>Earnings-call transcripts</h4><div class="tr-calls">${calls.map(c=>
    `<button type="button" class="tr-call" data-tr-code="${esc(d.code)}" data-tr-ym="${esc(c.ym)}"><b>${esc(c.label)}</b><small>${esc(trDate(c))}</small></button>`).join('')}</div>
    <p class="caveat" style="margin-top:6px">Read the full call here: who said what, the Q&amp;A by analyst, and search.</p></div>`;
}
document.addEventListener('click', e=>{
  const b=e.target.closest('[data-tr-code],[data-tr-src]'); if(!b) return;
  e.preventDefault();
  if(b.dataset.trSrc){ const f=trOnFile(b.dataset.trSrc); if(f) openTranscript(f.code, f.ym, b.dataset.trQ||''); }
  else openTranscript(b.dataset.trCode, b.dataset.trYm);
});
async function openTranscript(code, ym, q){
  openModal('<p class="view-hint">Loading the transcript…</p>');
  modal.querySelector('.mbox').classList.add('tr-box');
  let data=TR.cache[code];
  if(!data){
    try{ data=TR.cache[code]=await fetchJSON('/api/transcripts-in/'+encodeURIComponent(code)); }
    catch(e){ mbody.innerHTML='<p class="view-hint">This transcript is not on file yet — it is added by the daily job.</p>'; return; }
  }
  TR.doc=data; TR.call=data.calls.find(c=>c.ym===ym) || data.calls[0];
  TR.q=q||''; TR.who=''; TR.part=''; TR.hit=0;
  trRender();
  if(TR.q) trJump(0);
}
const TR_ROLE={management:'Management', analyst:'Analyst', moderator:'Moderator', host:'Host'};
function trMark(text){
  const t=esc(text);
  if(!TR.q || TR.q.length<2) return t;
  const re=new RegExp(esc(TR.q).replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\s+/g,'\\s+'),'gi');
  return t.replace(re, m=>`<mark class="tr-hit">${m}</mark>`);
}
/* which turns to show: a person's own turns; for an analyst, each of their exchanges (their questions and
   the answers, up to the moderator's next turn) */
function trVisible(c){
  const sp=c.speakers||{}, turns=c.turns, qa=c.qa_start;
  const keep=new Array(turns.length).fill(true);
  if(TR.part==='open' && qa!=null) turns.forEach((t,i)=>{ if(i>=qa) keep[i]=false; });
  if(TR.part==='qa' && qa!=null) turns.forEach((t,i)=>{ if(i<qa) keep[i]=false; });
  if(TR.who){
    const role=(sp[TR.who]||{}).role;
    let on=false;
    turns.forEach((t,i)=>{
      if(role==='analyst'){
        if(t.s===TR.who) on=true;
        else if(['moderator','host'].includes((sp[t.s]||{}).role) || (sp[t.s]||{}).role==='analyst') on=false;
        if(!on) keep[i]=false;
      } else if(t.s!==TR.who) keep[i]=false;
    });
  }
  return keep;
}
function trRender(){
  const c=TR.call, d=TR.doc, sp=c.speakers||{};
  const people=Object.entries(sp).filter(([n,v])=>!['moderator'].includes(v.role));
  const group=role=>people.filter(([n,v])=>v.role===role).sort((a,b)=>b[1].turns-a[1].turns);
  const who=([n,v])=>`<button type="button" class="tr-who${TR.who===n?' on':''}" data-who="${esc(n)}"><b>${esc(n)}</b><small>${esc(v.title||v.firm||'')}</small></button>`;
  const keep=trVisible(c);
  let html='', lastPart=null;
  c.turns.forEach((t,i)=>{
    const part = c.qa_start!=null && i>=c.qa_start ? 'qa' : 'open';
    if(part!==lastPart && c.structured){ html+=`<h4 class="tr-part">${part==='qa'?'Questions &amp; answers':'Opening remarks'}</h4>`; lastPart=part; }
    if(!keep[i]) return;
    const v=sp[t.s]||{}, role=v.role||'';
    html+=`<div class="tr-turn tr-${esc(role||'plain')}" id="tr-t${i}">
      ${t.s?`<div class="tr-sp"><span class="tr-n">#${i+1}</span><b>${esc(t.s)}</b>${v.title||v.firm?`<small>${esc(v.title||v.firm)}</small>`:''}${role&&role!=='management'?`<span class="tr-role">${TR_ROLE[role]||''}</span>`:''}</div>`:''}
      ${t.p.map(p=>`<p>${trMark(p)}</p>`).join('')}</div>`;
  });
  const others=d.calls.map(x=>`<option value="${esc(x.ym)}"${x.ym===c.ym?' selected':''}>${esc(x.label)} · ${esc(trDate(x))}</option>`).join('');
  mbody.innerHTML=`<div class="tr">
    <div class="tr-head"><div><h3>${esc(d.name||d.code)} — ${esc(c.label)} earnings call</h3>
      <p class="sub">Call held ${esc(trDate(c))}${c.structured?` · ${c.turns.length} turns · ${group('analyst').length} analyst${group('analyst').length===1?'':'s'}`:''}</p></div>
      <div class="tr-links"><select class="gal-select" id="tr-call" aria-label="Call">${others}</select>
        <a class="theme-back" href="${esc(c.source)}" target="_blank" rel="noopener">Original PDF ↗</a>${c.ppt?`<a class="theme-back" href="${esc(c.ppt)}" target="_blank" rel="noopener">Slides ↗</a>`:''}</div></div>
    <div class="tr-bar"><input type="search" id="tr-q" class="gal-search" placeholder="Search this call…" value="${esc(TR.q)}" autocomplete="off">
      <span class="tr-count" id="tr-count"></span><button type="button" class="rc-navb" id="tr-prev" aria-label="Previous match">&#8249;</button><button type="button" class="rc-navb" id="tr-next" aria-label="Next match">&#8250;</button>
      ${c.structured&&c.qa_start!=null?`<div class="rc-seg"><button type="button" data-part=""${!TR.part?' class="on"':''}>Whole call</button><button type="button" data-part="open"${TR.part==='open'?' class="on"':''}>Opening remarks</button><button type="button" data-part="qa"${TR.part==='qa'?' class="on"':''}>Q&amp;A</button></div>`:''}
      ${TR.who?`<button type="button" class="theme-back" id="tr-allp">Showing ${esc(TR.who)} — show everyone ✕</button>`:''}</div>
    <div class="tr-cols">
      ${c.structured?`<aside class="tr-side"><h5>Management</h5>${group('management').map(who).join('')||'<p class="nd">—</p>'}
        ${group('host').length?`<h5>Host</h5>${group('host').map(who).join('')}`:''}
        <h5>Analysts</h5>${group('analyst').map(who).join('')||'<p class="nd">—</p>'}
        <p class="caveat">Click a person to see only their part — for an analyst, their questions and the answers.</p></aside>`:''}
      <div class="tr-body" id="tr-body">${html}</div></div>
    <p class="caveat" style="margin-top:10px">Laid out automatically from the company's transcript filing: speakers, titles and firms are read from the document and can occasionally be wrong — the original PDF is the record.${c.structured?'':' This transcript is not in the usual "Name: text" layout, so it is shown as plain text.'}</p>
  </div>`;
  const qi=document.getElementById('tr-q'); let t=0;
  qi.oninput=()=>{ clearTimeout(t); t=setTimeout(()=>{ TR.q=qi.value.trim(); TR.hit=0; trRender(); const n=document.getElementById('tr-q'); n.focus(); n.setSelectionRange(n.value.length,n.value.length); if(TR.q) trJump(0); },220); };
  qi.onkeydown=e=>{ if(e.key==='Enter'){ e.preventDefault(); trJump(TR.hit+(e.shiftKey?-1:1)); } };
  document.getElementById('tr-prev').onclick=()=>trJump(TR.hit-1);
  document.getElementById('tr-next').onclick=()=>trJump(TR.hit+1);
  document.getElementById('tr-call').onchange=e=>{ TR.call=d.calls.find(x=>x.ym===e.target.value)||c; TR.who=''; TR.part=''; TR.hit=0; trRender(); modal.scrollTop=0; };
  mbody.querySelectorAll('[data-part]').forEach(b=>b.onclick=()=>{ TR.part=b.dataset.part; trRender(); });
  mbody.querySelectorAll('[data-who]').forEach(b=>b.onclick=()=>{ TR.who = TR.who===b.dataset.who ? '' : b.dataset.who; trRender(); });
  const all=document.getElementById('tr-allp'); if(all) all.onclick=()=>{ TR.who=''; trRender(); };
  trCount();
}
function trCount(){
  const n=mbody.querySelectorAll('.tr-hit').length, el=document.getElementById('tr-count');
  if(el) el.textContent = TR.q && TR.q.length>=2 ? (n ? `${Math.min(TR.hit+1,n)} of ${n}` : 'no match') : '';
}
function trJump(i){
  const hits=[...mbody.querySelectorAll('.tr-hit')];
  if(!hits.length){ trCount(); return; }
  TR.hit=(i+hits.length)%hits.length;
  hits.forEach((h,k)=>h.classList.toggle('cur',k===TR.hit));
  hits[TR.hit].scrollIntoView({block:'center'});
  trCount();
}

function guidanceHtml(d){
  const e=INTEL.gd && INTEL.gd.companies && INTEL.gd.companies[d.code];
  const calls=(INTEL.res && INTEL.res.companies && INTEL.res.companies[d.code] || {}).concalls || [];
  if(!e || !e.statements || !e.statements.length){
    if(!e || !Object.keys(e.calls||{}).length) return calls.length && INTEL.gd ? `<div class="sec"><h4>Management guidance tracker</h4><p class="nd">${calls.length} earnings-call transcript${calls.length===1?'':'s'} on file; not read yet — the tracker fills in over the next few daily runs.</p></div>` : '';
    return `<div class="sec"><h4>Management guidance tracker</h4><p class="nd">${Object.keys(e.calls).length} transcript${Object.keys(e.calls).length===1?'':'s'} read; no numeric target (a growth %, margin %, revenue or capex figure) was stated in a form the reader could pick up.</p></div>`;
  }
  const sts=e.statements;
  const checked=sts.filter(s=>['met','narrow_miss','missed'].includes((s.verify||{}).status));
  const cnt=k=>checked.filter(s=>s.verify.status===k).length;
  const main=sts.filter(s=>['met','narrow_miss','missed','pending','long_term'].includes((s.verify||{}).status));
  const rest=sts.filter(s=>!main.includes(s));
  const head=a=>`<table class="mv-table gt-table"><thead><tr><th>Call</th><th>What management said</th><th>Target</th><th>Outcome</th></tr></thead><tbody>${a.map(gtRow).join('')}</tbody></table>`;
  const summary = checked.length
    ? `Of <b>${checked.length}</b> target${checked.length===1?'':'s'} that can be checked against reported results: <span class="ov-up"><b>${cnt('met')} met</b></span> · <b>${cnt('narrow_miss')}</b> narrowly missed · <span class="ov-dn"><b>${cnt('missed')} missed</b></span>.`
    : 'No target has been reported on yet — the ones below are waiting for the year they cover to close.';
  return `<div class="sec"><h4>Management guidance tracker — what was said on earnings calls, and what happened</h4>
    <p>${summary}</p>
    ${main.length?`<div class="mv-tablewrap" style="margin-top:8px">${head(main)}</div>`:''}
    ${rest.length?`<details style="margin-top:8px"><summary class="qsrc" style="cursor:pointer">${rest.length} other numeric statement${rest.length===1?'':'s'} (no period stated, quarterly, or not checkable from results) — not held against management</summary><div class="mv-tablewrap" style="margin-top:6px">${head(rest)}</div></details>`:''}
    <p class="caveat" style="margin-top:8px">Read by rule from each earnings-call transcript: the exact sentence is shown so you can judge it, and some targets will be missed by the reader or, rarely, misread. A target is checked only when it names a fiscal year and compares to a figure in the reported annual results (revenue growth, profit growth, operating or net margin, total revenue). Capex, order inflow and multi-year ambitions are shown but never counted for or against.</p></div>`;
}

const PILL_BASE=[['Moat','s_moat',25],['Import substitution','s_import_sub',20],['Promoter','s_promoter',15],
            ['Institutional','s_institutional',15]];
const PILL_TAIL=[['Financials','s_financials',10]];
/* v5-rubric records (the v8-moat wave) score a "strategic" pillar instead of
   "under-covered" -- show whichever one the record actually carries rather
   than silently rendering the missing one as zero. */
function pillarsFor(d){
  const mid = (d.s_strategic!==undefined && d.s_strategic!==null)
    ? ['Strategic','s_strategic',15] : ['Under-covered','s_undercovered',15];
  return [...PILL_BASE, mid, ...PILL_TAIL];
}
function openDrawer(d){
  DRAWER_D=d;
  const inst=(nz(d.fii_pct)||0)+(nz(d.dii_pct)||0);
  const warns=(d.warnings||[]).filter(Boolean);
  const gates=(d.gate_failures||[]).filter(Boolean);
  const pen=(d.penalty_detail||[]).filter(Boolean);
  drawer.innerHTML=`
   <div class="dhead">
     <button class="close" onclick="closeDrawer('ui')">×</button>
     <div class="dnav">
       <span class="dpos" id="dpos"></span>
       <button class="dpin${WATCH.has(d.code)?' on':''}" id="dpin" title="${WATCH.has(d.code)?'Remove from':'Add to'} watchlist (w)">${WATCH.has(d.code)?'★':'☆'}</button>
       <button id="dprev" title="Previous company (←)">‹</button>
       <button id="dnext" title="Next company (→)">›</button>
     </div>
     <div class="thm" style="margin-bottom:6px">${base(d)} · ${d.screen==='auto'?'auto-added '+esc(d.added_on||''):d.final_score===null?'unranked':'rank '+d.rank}<span class="tierbadge">${d.tier===1?'Tier 1 · institutions present':'Tier 2 · no institutions yet'}</span></div>
     <h2 style="margin:0 0 3px;font-size:19px">${hl(d.name)}</h2>
     <div class="tc">${d.code||''}${d.industry?' · '+esc(d.industry):''}</div>
     ${rcHeadLine(d)}
     <div style="margin-top:9px">
       <span class="badge ${SCREENS[d.screen].cls}" title="${SCREENS[d.screen].full}">${SCREENS[d.screen].lab}</span>
       ${d.claim_grade?`<span class="cg ${CG[d.claim_grade]||'cg-none'}" style="margin-right:4px">claim: ${esc(d.claim_grade)}</span>`:''}
       ${d.has_lens_data?sigBadges(d,false):'<span class="pend" style="font-size:11px">capex / guidance pass pending</span>'}
     </div>
     <div class="links">
       <a class="lnk" href="${scrURL(d)}" target="_blank" rel="noopener">screener.in ↗</a>
       <button type="button" class="lnk lnk-report" id="dreport">Research report ›</button>
       <a class="lnk" href="${scrURL(d)}#documents" target="_blank" rel="noopener">Filings &amp; annual reports ↗</a>
       ${exURL(d)?`<a class="lnk" href="${exURL(d)}" target="_blank" rel="noopener">${d.nse_code&&!/^\d+$/.test(d.nse_code)?'NSE':'BSE'} quote ↗</a>`:''}
       <a class="lnk" href="https://www.google.com/search?q=${encodeURIComponent(d.name+' India company news')}" target="_blank" rel="noopener">News ↗</a>
     </div>
   </div>
   <div class="dbody">
     <div class="kv">
       <div><span>${d.rubric==='v4'?'Score (v4 rubric)':'Composite score'}</span><b style="color:var(--s1)">${d.final_score===null||d.final_score===undefined?'—':fmt(d.final_score)}</b></div>
       <div><span>Market cap</span><b>₹${fmtI(d.market_cap_cr)} cr</b></div>
       <div><span>Price</span><b>${d.price?'₹'+fmtI(d.price):'—'}</b></div>
       <div><span>P/E</span><b>${fmt(d.pe)}</b></div>
       <div><span>CWIP</span><b>${d.cwip_cr===null||d.cwip_cr===undefined?'—':'₹'+fmtI(d.cwip_cr)+' cr'}</b></div>
       <div><span>CWIP / net block</span><b${d.capex_overhang?' style="color:var(--crit)"':''}>${nz(d.cwip_pct_net_block)===null?'—':fmt(d.cwip_pct_net_block,1)+'%'}</b></div>
       <div><span>Promoter</span><b>${nz(d.promoter_pct)===null?'—':fmt(d.promoter_pct)+'%'}</b></div>
       <div><span>FII + DII</span><b>${(nz(d.fii_pct)===null&&nz(d.dii_pct)===null)?'—':fmt(inst,2)+'%'}</b></div>
       <div><span>Public float</span><b>${nz(d.public_pct)===null?'—':fmt(d.public_pct)+'%'}</b></div>
       <div><span>ROCE</span><b>${nz(d.roce_pct)===null?'—':fmt(d.roce_pct)+'%'}</b></div>
       <div><span>ROE</span><b>${nz(d.roe_pct)===null?'—':fmt(d.roe_pct)+'%'}</b></div>
       <div><span>Retail holders</span><b>${fmtI(d.num_shareholders)}</b></div>
     </div>

     ${d.screen==='auto'?`<div class="sec auto-sec"><h4>Auto-added by the daily screen</h4>
       <p>Added on ${esc(d.added_on||'')} because it passes the board's gates (market cap, promoter, public float, ROCE, ROE, shareholders)
       and the company itself states a moat. The numbers are screener.in's and the moat is the company's own wording, matched by rules —
       nobody has researched it yet, so read it as a lead, not a verdict.</p>
       ${(d.evidence_sources||[]).length?`<p class="auto-src">Evidence: ${(d.evidence_sources||[]).map(u=>`<a class="lnk" href="${esc(u)}" target="_blank" rel="noopener">${/\.pdf/i.test(u)?'annual report':'screener.in profile'} ↗</a>`).join(' ')}</p>`:''}
       ${ME&&ME.is_admin?`<button type="button" class="btn auto-hide" id="d-hide">Remove from board</button>`:''}</div>`:''}

     ${gates.length?`<div class="sec"><h4>Added on request — gates it does not clear</h4>
       <ul class="gates">${gates.map(g=>`<li>✕ ${esc(g)}</li>`).join('')}</ul>
       <p style="margin-top:8px;font-size:12px">It is on the board because you asked for it, and its score carries an explicit penalty for sitting outside the screen. The research is real; the ranking is not comparable like-for-like with names the screen surfaced on its own.</p></div>`:''}

     ${d.has_lens_data ? `
     <div class="sec"><h4>Capex &amp; CWIP — capacity that is not earning yet</h4>
       <p style="margin-bottom:8px"><b>${d.cwip_cr===null||d.cwip_cr===undefined?'—':'₹'+fmtI(d.cwip_cr)+' cr'}</b> in capital work-in-progress${nz(d.cwip_prev_cr)!==null?` (from ₹${fmtI(d.cwip_prev_cr)} cr a year earlier)`:''} against a net block of <b>${d.net_block_cr===null||d.net_block_cr===undefined?'—':'₹'+fmtI(d.net_block_cr)+' cr'}</b>${nz(d.cwip_pct_net_block)!==null?` — <b>${fmt(d.cwip_pct_net_block,1)}%</b>`:''}.</p>
       <p>${hl(d.cwip_note)||'—'}</p>
       ${d.capex_overhang?`<p style="margin-top:9px;color:var(--crit);font-size:12.5px"><b>⚑ Flagged.</b> A P/E of ${fmt(d.pe,1)} is being paid while ${fmt(d.cwip_pct_net_block,0)}% of the asset base is still under construction — the multiple assumes the new capacity works.</p>`:''}
     </div>

     <div class="sec"><h4>Management's own growth outlook</h4>
       ${d.guidance_quote?`<p class="quote">${esc(d.guidance_quote)}</p><p class="qsrc">${esc(d.guidance_source)}${d.guidance_pct!==null&&d.guidance_pct!==undefined?` · implies <b style="color:${d.guidance_over15?'var(--good-ink)':'var(--ink2)'}">${fmt(d.guidance_pct,0)}% revenue growth</b>`:' · no percentage given'}</p>`
        :`<p class="nd">No forward revenue-growth statement from management was found in filings, earnings calls or investor presentations. Order-book announcements and capacity expansions were checked and deliberately not counted as guidance.</p>`}
     </div>

     <div class="sec"><h4>Profit trajectory${d.period_type?` · ${d.period_type} reporting`:''}</h4>
       ${patChart(d)}
       ${d.pat_turn_note?`<p style="margin-top:8px;color:var(--s1);font-size:12.5px"><b>↻ ${esc(d.pat_turn_note)}</b></p>`:''}
     </div>` : `
     <div class="sec"><h4>Capex, guidance &amp; profit trajectory</h4>
       <p class="caveat">Not pulled for this name yet. The CWIP, management-guidance and quarterly-PAT pass has been completed for the v3 deep-dive names, the fresh v5 sweep and the names you added by hand. It is still outstanding for the v4 moat cohort, the v3 screening-pass names and the triage list.</p>
     </div>`}

     ${quarterlyHtml(d)}
     ${transcriptsHtml(d)}
     ${guidanceHtml(d)}

     ${d.pricing_power_note?`<div class="sec"><h4>Pricing power — the five-year margin record</h4><p>${hl(d.pricing_power_note)}</p></div>`:''}
     ${d.v3_gates?`<div class="sec"><h4>How it fares against the v3 gates</h4><p>${hl(d.v3_gates)}</p></div>`:''}
     ${d.watch_note?`<div class="sec"><h4>Watch</h4><p>${hl(d.watch_note)}</p></div>`:''}
     ${d.triage_verdict?`<div class="sec"><h4>Triage verdict</h4><p><b>${esc(d.triage_verdict)}</b></p></div>`:''}

     ${ASME_BY_CODE[d.code]?(a=>`<div class="sec"><h4>ASME certification</h4>
       <p><b class="asme-tag">ASME</b> Active certificate holder since <b>${asmeDate(a.since)}</b>${a.latest&&a.latest!==a.since?`, latest certificate issued <b>${asmeDate(a.latest)}</b>`:''}.</p>
       <table class="asme-certs-table"><thead><tr><th>Certificate type</th><th>First received</th><th>Latest issued</th></tr></thead><tbody>${asmeCertRows(a)}</tbody></table>
       <p class="caveat" style="margin-top:6px">From ASME's own CA Connect directory, matched to this listing by the weekly scan${ASME.scanned_on?' of '+esc(ASME.scanned_on):''}.</p></div>`)(ASME_BY_CODE[d.code]):''}
     ${d.data_note?`<div class="sec"><h4>Data caveats on this name</h4><p class="caveat">${esc(d.data_note)}</p></div>`:''}

     ${nz(d.s_moat)!==null?`<div class="sec"><h4>Score breakdown</h4>
       ${pillarsFor(d).map(([l,k,mx],i)=>{
         const v=nz(d[k])||0, pct=Math.max(2,(v/mx)*100);
         return `<div class="bar"><i>${l}</i>
           <span class="track"><span class="fill" style="width:${pct}%;background:var(${SERIES[i]})"></span></span>
           <b>${v.toFixed(1)}<span style="color:var(--muted);font-weight:400">/${mx}</span></b></div>`;
       }).join('')}
       ${pen.length?`<p style="margin-top:10px;font-size:12px;color:var(--ink2)"><b style="color:var(--crit)">Risk penalty −${fmt(d.risk_penalty,0)}:</b> ${pen.map(esc).join(' · ')}</p>`:''}
     </div>` : (pen.length?`<div class="sec"><h4>Itemised penalties</h4><p><b style="color:var(--crit)">−${fmt(d.risk_penalty,0)}:</b> ${pen.map(esc).join(' · ')}</p></div>`:'')}

     ${d.business?`<div class="sec"><h4>What the business actually does</h4><p>${hl(d.business)}</p></div>`:''}
     ${d.import_substitution?`<div class="sec"><h4>Import-substitution angle${d.import_sub_verdict?` · independently rated <b style="color:${d.import_sub_verdict==='solid'?'var(--good-ink)':'var(--serious)'}">${d.import_sub_verdict}</b>`:''}</h4><p>${hl(d.import_substitution)}</p></div>`:''}
     ${d.moat_note?`<div class="sec"><h4>${d.screen==='v4-moat'||d.screen==='v4-triage'?'The exclusivity claim, and the evidence for it':'The moat'}</h4><p>${hl(d.moat_note)}</p></div>`:''}
     ${d.why_obscure?`<div class="sec"><h4>Why the market ignores it</h4><p>${hl(d.why_obscure)}</p></div>`:''}
     ${d.risk_note?`<div class="sec"><h4>The biggest risk</h4><p>${hl(d.risk_note)}</p></div>`:''}
     ${d.liquidity_note?`<div class="sec"><h4>Liquidity reality check</h4><p>${hl(d.liquidity_note)}</p></div>`:''}
     ${d.verify_comment?`<div class="sec"><h4>Independent verification</h4><p>${hl(d.verify_comment)}</p></div>`:''}
     ${warns.length?`<div class="sec"><h4>Flags &amp; risks</h4><ul class="warns">${warns.map(w=>`<li>⚠ ${esc(w)}</li>`).join('')}</ul></div>`:''}
     ${d.completeness!==null&&d.completeness!==undefined?`<div class="sec"><h4>Data completeness</h4><p>${d.completeness}% of tracked fields populated. Raw score ${fmt(d.score)}; confidence-adjusted score ${fmt(d.adj_score)}; after risk penalty ${fmt(d.final_score)}.</p></div>`:''}
   </div>`;
  drawer.classList.add('on'); scrim.classList.add('on');
  NavOverlay.open('drawer', ()=>closeDrawer('hist'));
  drawer.scrollTop=0;
  /* wire the header nav so the drawer walks the filtered list without ever closing */
  DRAWERI = CURRENT.indexOf(d);
  const dp=drawer.querySelector('#dprev'), dn=drawer.querySelector('#dnext'), dpos=drawer.querySelector('#dpos');
  if(dpos) dpos.textContent = DRAWERI>=0 ? `${DRAWERI+1} of ${CURRENT.length}` : '';
  if(dp){ dp.disabled = DRAWERI<=0;                             dp.onclick=()=>stepDrawer(-1); }
  if(dn){ dn.disabled = DRAWERI<0 || DRAWERI>=CURRENT.length-1; dn.onclick=()=>stepDrawer(1);  }
  const dpin=drawer.querySelector('#dpin');
  if(dpin) dpin.onclick=()=>{ togglePin(d.code); openDrawer(d); };
  const drep=drawer.querySelector('#dreport');
  if(drep) drep.onclick=()=>openReport(d.code);
  const dhide=drawer.querySelector('#d-hide');
  if(dhide) dhide.onclick=async ()=>{
    if(!confirm(`Remove ${d.name} from the board? It won't be auto-added again. (Admins can restore it via the API.)`)) return;
    dhide.disabled=true;
    try{
      const r=await fetch(`/api/companies/${encodeURIComponent(d.code)}/remove`,{method:'POST',credentials:'same-origin'});
      if(!r.ok) throw new Error((await r.json().catch(()=>({}))).detail||('HTTP '+r.status));
      const i=DATA.indexOf(d); if(i>=0) DATA.splice(i,1);
      closeDrawer(); render();
    }catch(e){ dhide.disabled=false; alert('Could not remove: '+e.message); }
  };
}
function closeDrawer(how){
  const was=drawer.classList.contains('on');
  drawer.classList.remove('on'); scrim.classList.remove('on');
  if(!was || how==='hist') return;
  if(how==='ui') NavOverlay.uiClose('drawer'); else NavOverlay.dropped('drawer');
}
  window.closeDrawer = closeDrawer;
scrim.onclick=()=>closeDrawer('ui');
addEventListener('keydown',e=>{ if(e.key==='Escape' && drawer.classList.contains('on') && !modal.classList.contains('on')) closeDrawer('ui'); });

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

/* ---------- shareable view state ----------
   Every choice a reader makes goes into the URL fragment, so a filtered view can
   be sent to someone else (or bookmarked) and reopened exactly as it was. */
function syncURL(){
  const p=new URLSearchParams();
  /* 'movers'/'watchlist' are kept as URL view tokens even though they're
     tabs inside Screens now, not their own VIEW -- old copied/bookmarked
     links still land on the right place (see applyState below). */
  if(VIEW==='filters' && FL.tab!=='filters') p.set('v',FL.tab);
  else if(VIEW!=='overview') p.set('v',VIEW);
  if(VIEW==='sectors' && SC.slug){ p.set('s',SC.slug); if(SC.edition) p.set('se',SC.edition); }
  if(VIEW==='sstrength'){ if(SS.slug) p.set('ss',SS.slug); if(SS.sel!=='r3') p.set('sw',SS.sel); }
  if(VIEW==='ipor' && IPR.symbol) p.set('ip',IPR.symbol);
  if(VIEW==='mpulse' && MPU.tab!=='swing') p.set('mp',MPU.tab);
  if(VIEW==='rpreview' && RPV.tab!=='upcoming') p.set('pt',RPV.tab);
  if(VIEW==='deals' && DL.tab && DL.tab!=='deals') p.set('dt',DL.tab);
  if(VIEW==='company' && CO.code){ p.set('c',CO.code); if(CO.tab!=='overview') p.set('ct',CO.tab); }
  if(VIEW==='reports' && RP.code){ p.set('r',RP.code); if(DR.period) p.set('rp',DR.period); if(DR.tab==='board') p.set('rt','board'); }
  if(TILE) p.set('tile',TILE);
  if(QUERY) p.set('q',QUERY);
  if(NEWSINCE) p.set('new',NEWSINCE);
  if(activeThemes.size<THEMES.length) p.set('t',[...activeThemes].map(t=>THEMES.indexOf(t)).join(','));
  const tg=Object.keys(TG).filter(k=>TG[k]); if(tg.length) p.set('tg',tg.join(','));
  const sl=SL.map((s,i)=>[s,i]).filter(([s])=> s.inv ? s.v<s.max : s.v>s.min).map(([s,i])=>i+':'+s.v);
  if(sl.length) p.set('sl',sl.join(','));
  if(sortKey!=='final_score'||sortDir!==-1) p.set('sort',sortKey+':'+sortDir);
  if(HIDDEN.size) p.set('hide',[...HIDDEN].join(','));
  if(WATCH.size && WMODE!=='server') p.set('w',[...WATCH].join(','));   /* an account's list stays private */
  const h=p.toString(), url=location.pathname+location.search+(h?'#'+h:'');
  /* Moving to another page (a different view, sector, company, tab, report...) adds a browser-history entry,
     so the browser's Back button returns to where you were; a filter or sort change only updates the link. */
  const page=q=>['v','s','se','ss','c','ct','r','ip','dt','mp'].map(k=>q.get(k)||'').join('|');
  const was=new URLSearchParams(location.hash.replace(/^#/,''));
  try{
    if(!window.__navRestoring && !BUSY && page(p)!==page(was)) history.pushState(null,'',url);
    else history.replaceState(history.state,'',url);
  }catch(e){}
}
/* Back / Forward: rebuild the page the history entry describes */
window.addEventListener('popstate', e=>{
  if(NavOverlay.pop(e)) return;
  window.__navRestoring=true;
  try{
    closeModal('hist'); closeDrawer('hist');
    SS.slug=null; CO.tab='overview'; RP.code=null; SC.slug=null; SC.edition=null; FL.tab='filters'; IPR.symbol=null; DL.pendingTab='deals'; MPU.tab='swing';
    BUSY=true; clearFilters(); VIEW='overview'; applyState(); BUSY=false;
    setView(VIEW,{keep:true, nav: VIEW==='company' ? 'companies-link' : undefined});
  }finally{ window.__navRestoring=false; }
});
function applyState(){
  const raw=location.hash.replace(/^#/,''); if(!raw) return;
  const p=new URLSearchParams(raw);
  const get=k=>p.get(k);
  if(get('v')==='movers' || get('v')==='watchlist'){ VIEW='filters'; FL.tab=get('v'); }
  else if(VIEWS.includes(get('v'))) VIEW=get('v');
  if(get('r')) RP.code=get('r');
  if(get('ss') && /^[a-z0-9-]+$/.test(get('ss'))) SS.slug=get('ss');
  if(get('ip') && /^[A-Za-z0-9&_.-]{1,40}$/.test(get('ip'))) IPR.symbol=get('ip');
  if(MPU_TABS.includes(get('mp'))) MPU.tab=get('mp');
  if(/^(r[1235]|d[0-4]|live)$/.test(get('sw')||'')){ SS.sel=get('sw'); if(SS.sel!=='live') SS.mode=SS.sel[0]==='d'?'day':'cum'; }
  if(get('c')){ CO.code=get('c'); if(CO_TABS.some(t=>t[0]===get('ct'))) CO.tab=get('ct'); }
  if(['ann','ins','deals'].includes(get('dt'))) DL.pendingTab=get('dt');   /* a filing-alert notification opens the Announcements tab */
  if(get('s') && /^[a-z0-9-]+$/.test(get('s'))) SC.slug=get('s');
  if(get('se') && /^\d{4}-\d{2}$/.test(get('se'))) SC.edition=get('se');
  if(get('rp') && /^FY\d\d-Q[1-4]$/.test(get('rp'))) DR.period=get('rp');
  if(get('rt')==='board') DR.tab='board';
  if(get('tile') && (get('tile') in TILE_LABEL)) TILE=get('tile');
  if(get('w')) get('w').split(',').filter(Boolean).forEach(c=>WATCH.add(c));
  if(get('t')){ const v=get('t').split(',').map(n=>THEMES[+n]).filter(Boolean); if(v.length) activeThemes=new Set(v); }
  if(get('tg')) get('tg').split(',').forEach(k=>{ if(k in TG) TG[k]=true; });
  if(get('sl')) get('sl').split(',').forEach(x=>{
    const bits=x.split(':'), s=SL[+bits[0]], v=+bits[1];
    if(s && !isNaN(v)){ s.v=Math.min(s.max,Math.max(s.min,v)); const el=document.getElementById('si'+bits[0]); if(el) el.value=s.v; }
  });
  if(get('sort')){ const bits=get('sort').split(':'); if(COLS.some(c=>c.k===bits[0])){ sortKey=bits[0]; sortDir=+bits[1]===1?1:-1; } }
  if(get('hide')) HIDDEN=new Set(get('hide').split(',').filter(Boolean));
  if(get('new')) NEWSINCE=get('new');
  if(get('q')){ qIn.value=get('q'); QUERY=get('q').trim().toLowerCase(); QTERMS=QUERY?QUERY.split(/\s+/).filter(Boolean):[]; qWrap.classList.toggle('has',!!QUERY); }
  syncChips(); syncTgButtons(); buildColPop();
  SL.forEach((s,i)=>{ const el=document.getElementById('si'+i); if(el) el.dispatchEvent(new Event('input')); });
}
function flash(btn,msg){
  const old=btn.innerHTML; btn.innerHTML=msg; btn.disabled=true;
  setTimeout(()=>{ btn.innerHTML=old; btn.disabled=false; },1500);
}
document.getElementById('copylink').onclick=async ()=>{
  syncURL();
  const url=location.href;
  try{
    await navigator.clipboard.writeText(url);
    flash(document.getElementById('copylink'),'✓ Link copied');
  }catch(e){
    openModal(`<h3>Link to this view</h3>
      <p class="sub">The browser would not write to the clipboard from here, so copy it by hand. Everything you have set — search, filters, sort, columns and pins — is in it.</p>
      <p class="quote" style="word-break:break-all;border-left-color:var(--s1);background:color-mix(in srgb,var(--s1) 9%,transparent);margin-top:14px">${esc(url)}</p>`);
  }
};

/* ---------- column control ---------- */
const COLPRESETS={
  'everything'      : COLS.map(c=>c.k),
  'compact'         : ['pin','rank','name','final_score','signals','market_cap_cr','pe','roce_pct'],
  'ownership'       : ['pin','rank','name','final_score','promoter_pct','fii_pct','dii_pct','num_shareholders'],
  'capex & guidance': ['pin','rank','name','final_score','pe','cwip_cr','cwip_pct_net_block','guidance_pct','signals'],
};
function buildColPop(){
  const pop=document.getElementById('colpop');
  pop.innerHTML='<div class="prow">'+Object.keys(COLPRESETS).map(k=>`<button data-preset="${k}">${k}</button>`).join('')+'</div>'
    + COLS.filter(c=>c.k!=='name').map(c=>{
        const lab = c.k==='rank' ? 'Rank' : c.k==='pin' ? '★ Watchlist' : String(c.l);
        return `<label><input type="checkbox" data-col="${c.k}"${HIDDEN.has(c.k)?'':' checked'}> ${lab}</label>`;
      }).join('');
  pop.querySelectorAll('[data-col]').forEach(cb=>{
    cb.onchange=()=>{ if(cb.checked) HIDDEN.delete(cb.dataset.col); else HIDDEN.add(cb.dataset.col); render(); };
  });
  pop.querySelectorAll('[data-preset]').forEach(b=>{
    b.onclick=()=>{ const keep=new Set(COLPRESETS[b.dataset.preset]);
      HIDDEN=new Set(COLS.map(c=>c.k).filter(k=>!keep.has(k))); buildColPop(); render(); };
  });
}
document.getElementById('colbtn').onclick=e=>{
  e.stopPropagation(); document.getElementById('colpop').classList.toggle('on');
};
document.addEventListener('click',e=>{
  if(!e.target.closest('.popwrap')) document.getElementById('colpop').classList.remove('on');
});

/* ---------- CSV of exactly what is on screen ---------- */
const CSVCOLS=[
  ['Rank','rank'],['Company','name'],['Ticker','code'],
  ['Screen', d=>SCREENS[d.screen].lab],['Theme', d=>base(d)],['Sector','sector'],
  ['Score','final_score'],['Rubric','rubric'],['Claim grade','claim_grade'],
  ['Market cap cr','market_cap_cr'],['P/E','pe'],
  ['CWIP cr','cwip_cr'],['CWIP % net block','cwip_pct_net_block'],['Guidance %','guidance_pct'],
  ['Promoter %','promoter_pct'],['FII %','fii_pct'],['DII %','dii_pct'],['Retail holders','num_shareholders'],
  ['ROCE %','roce_pct'],['ROE %','roe_pct'],
  ['High P/E + heavy CWIP', d=>d.capex_overhang?'yes':''],
  ['Guides above 15%', d=>d.guidance_over15?'yes':''],
  ['PAT turned positive', d=>d.pat_turnaround?'yes':''],
  ['Debt restructuring', d=>d.debt_restructuring?'yes':''],
  ['Capacity utilisation ramping up', d=>d.capacity_util_flag?'yes':''],
  ['Product-mix pivot', d=>d.product_pivot_flag?'yes':''],
  ['Watchlisted', d=>WATCH.has(d.code)?'yes':''],
  ['Screener.in', d=>scrURL(d)],
];
function csvCell(v){
  if(v===null||v===undefined) return '';
  const t=String(v);
  return /[",\r\n]/.test(t) ? '"'+t.replace(/"/g,'""')+'"' : t;
}
/* Freshness. A file cannot refresh itself — it has no server behind it and, once locked,
   it is encrypted and offline. It also must not carry a token that would trigger a rebuild,
   because the shipped copy is the copy other people hold, and a secret inside it is a
   secret you have given away. So the honest thing is for the board to know how old it is,
   say so plainly when that starts to matter, and hand over the one command that fixes it. */
(function(){
  const btn=document.getElementById('fresh'), out=document.getElementById('freshtxt');
  if(!btn) return;
  const CMD='python scripts/refresh_data.py && python -m app.seed';
  const stamp=(typeof BUILD_STAMP!=='undefined')?BUILD_STAMP:null;
  let age=null;
  if(stamp&&stamp.scanned_on){
    const d=new Date(stamp.scanned_on+'T00:00:00Z');
    if(!isNaN(d)) age=Math.floor((Date.now()-d.getTime())/864e5);
  }
  /* weekly means a scan inside 7 days is current; 8-13 is a missed run; 14+ is unattended */
  const state = age===null ? 'never' : age<=7 ? 'ok' : age<=13 ? 'due' : 'stale';
  out.textContent = age===null ? 'never scanned' : age===0 ? 'scanned today' : `scanned ${age}d ago`;
  if(state==='due')   btn.classList.add('due');
  if(state==='stale'||state==='never') btn.classList.add('stale');

  btn.onclick=()=>{
    const said = state==='never'
      ? 'The weekly scan has not run against this build yet, so nothing here has been checked for new listings.'
      : state==='ok'
        ? `Last scan finished ${age===0?'today':age+' day'+(age===1?'':'s')+' ago'}. That is inside the weekly cycle, so nothing is overdue.`
        : `Last scan finished ${age} days ago. The weekly job either did not run or could not finish.`;
    const q=(typeof CANDIDATES!=='undefined')?CANDIDATES.filter(c=>!c.verdict).length:0;
    openModal(`<h3>Data freshness</h3>
      <p class="mp">${said}${stamp?` At that point the queue held <b>${stamp.queue_open}</b> name${stamp.queue_open===1?'':'s'} and <b>${stamp.profiles}</b> prospectus profile${stamp.profiles===1?'':'s'} had been written.${q!==stamp.queue_open?` It now shows <b>${q}</b>.`:''}`:''}</p>
      <p class="mp">Run the pass yourself from the project folder:</p>
      <p><code id="freshcmd">${CMD}</code>
         <button class="btn" id="freshcopy" style="margin-left:8px">Copy</button></p>
      <p class="mp" style="color:var(--muted)">It re-pulls each company's figures from screener.in / Trendlyne, re-scores, and re-seeds the
      database the API reads from. It does not add anything to the board on its own — promotion
      of a new candidate stays a decision you make.</p>`);
    const c=document.getElementById('freshcopy');
    if(c) c.onclick=()=>{ navigator.clipboard?.writeText(CMD).then(()=>flash(c,'✓ copied'),()=>flash(c,'copy failed')); };
  };
})();

/* The listings queue. Kept out of the table on purpose: these names have no score, no
   rubric and no verified claim, and the board's whole value is that everything on it
   has been looked at. So the queue is a basket you open, not rows you scroll past. */
(function(){
  const btn=document.getElementById('ipoq'), n=document.getElementById('ipoqn');
  if(!btn) return;
  const open=(CANDIDATES||[]).filter(c=>!c.verdict);
  n.textContent = open.length ? open.length : '';
  if(!open.length) btn.classList.add('quiet');
  btn.onclick=()=>{
    if(!open.length){
      openModal(`<h3>Candidates queue</h3>
        <p class="mp">Nothing waiting. The weekly discovery pipeline compares exchange symbol lists
        against the last snapshot for new listings, and sweeps the SME/small-cap/mid-cap
        universe for names not yet on this board — but a name only reaches this queue once
        there's sourced evidence of a real moat: import substitution, a stated India
        market-share or leading-manufacturer claim, being the only (or one of very few)
        Indian makers of something, or a genuinely niche, non-commodity segment. Sector
        plausibility alone never clears that bar. An empty queue means nothing cleared it
        this week — not that the pipeline failed.</p>`);
      return;
    }
    /* count(o) -> "moat 2, import_substitution 1" from a scan() bucket like
       {moat:{count:2,...}, import_substitution:{count:1,...}}; profile-company.mjs
       writes exactly this shape into c.profile.claims / .risk_factors. */
    const line=o=>o?Object.entries(o).map(([k,v])=>`${k.replace(/_/g,' ')} ${v.count}`).join(', '):'';
    const rows=open.map((c,i)=>{
      const p=c.profile;
      const boardTag=c.board&&c.board!=='NSE'?` · ${esc(c.board)}`:'';
      const claimsLine=p?line(p.claims):'';
      const riskLine=p?line(p.risk_factors):'';
      const profileBit=p
        ? `<button class="btn" data-cand="${i}" style="padding:2px 8px;font-size:.85em">profile ↗</button>`
        : '<span class="nd">not yet profiled</span>';
      return `<tr>
        <td><b>${esc(c.name)}</b><span class="tc" style="margin-left:8px">${esc(c.sym)}${boardTag}</span></td>
        <td>${esc(c.listed||c.seen_on||'—')}</td>
        <td>${c.hint?esc(c.hint):'<span class="nd">—</span>'}</td>
        <td>${p?`<span class="tc">${esc(claimsLine||'no claims found')}${riskLine?' · risk: '+esc(riskLine):''}</span>`:'<span class="nd">—</span>'}</td>
        <td>${profileBit} <a class="nm" href="https://www.screener.in/company/${encodeURIComponent(c.sym)}/" target="_blank" rel="noopener">screener ↗</a></td>
      </tr>`;
    }).join('');
    openModal(`<h3>Candidates queue — ${open.length} awaiting a verdict</h3>
      <p class="mp">New listings and already-listed SME/small-cap/mid-cap names with <b>sourced
      moat evidence</b> — an import-substitution story, a stated India market-share or
      leading-manufacturer claim, being the only (or one of very few) Indian makers of
      something, or a genuinely niche segment — found either in the company's own prospectus
      or in that week's Screener/Trendlyne research pass. The sector shown is still a
      <b>guess from the company's name</b>, not a finding. Where a prospectus has been read, the
      claims/risk columns are <b>company-stated</b> — extracted from the filing's own words, not
      verified against any outside source. Nothing here is scored or on the board.</p>
      <div style="overflow:auto;max-height:60vh"><table class="cmp">
        <thead><tr><th>Company</th><th>Listed</th><th>Sector guess</th><th>Prospectus (company-stated)</th><th>Links</th></tr></thead>
        <tbody>${rows}</tbody></table></div>`);
    mbody.querySelectorAll('[data-cand]').forEach(b=>{
      b.onclick=()=>{
        const c=open[+b.dataset.cand], p=c.profile;
        const bucket=(title,o,note)=>{
          const entries=Object.entries(o||{});
          if(!entries.length) return '';
          const items=entries.map(([k,v])=>`<li><b>${esc(k.replace(/_/g,' '))}</b> (${v.count})<ul>${
            (v.evidence||[]).map(e=>`<li class="tc">"${esc(e.sentence)}"</li>`).join('')
          }</ul></li>`).join('');
          return `<h4 style="margin:14px 0 4px">${title}</h4><p class="mp" style="color:var(--muted)">${note}</p><ul>${items}</ul>`;
        };
        openModal(`<h3>${esc(c.name)} <span class="tc">${esc(c.sym)}</span></h3>
          <p class="mp">Source: <a class="nm" href="${esc(p.source.url)}" target="_blank" rel="noopener">${esc(p.source.document)}${p.source.filed?' ('+esc(p.source.filed)+')':''} ↗</a>
          · graded <b>${esc(p.grade)}</b> — the company's own words, not verified.</p>
          ${bucket('Claims', p.claims, 'What the company says about itself — moat, accreditation, import substitution, IP.')}
          ${bucket('Risk factors', p.risk_factors, 'Disclosed because it legally must be — usually worth more than the strengths section.')}
          ${bucket('Objects of the issue', p.objects_of_the_issue, 'What the raised capital is actually for.')}
          <p class="mp" style="margin-top:14px"><button class="btn" id="backtoqueue">← back to queue</button></p>`);
        const back=document.getElementById('backtoqueue');
        if(back) back.onclick=()=>btn.onclick();
      };
    });
  };
})();

/* ASME Certified — a standalone reference list, unrelated to everything
   else on this page. Names and certificate types come from ASME's own CA
   Connect directory (caconnect.asme.org/directory); each was then matched
   by name against NSE's and BSE's own listed-equity feeds, so only names
   an exchange confirms are actually listed survive here. None of this was
   run through this board's gates or scored on any rubric — the button
   just hands back the names, tickers, exchange(s) and how long each has
   held an ASME certificate. */
(function(){
  const btn=document.getElementById('asmeBtn'), n=document.getElementById('asmeCount');
  /* the pipeline's list (via /api/asme) when it loaded, else the bundled snapshot */
  const list=(ASME.companies&&ASME.companies.length)?ASME.companies:(window.ASME_CERTIFIED||[]);
  if(!btn) return;
  if(n) n.textContent = list.length;
  const exBadge = ex => `<span class="badge b-${ex==='NSE-SME'?'sme':ex.toLowerCase()}">${ex==='NSE-SME'?'NSE SME':ex}</span>`;
  const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const fmtDate = iso => { const [y,m,d]=iso.split('-').map(Number); return `${d} ${MONTHS[m-1]} ${y}`; };

  /* "U, U2, U3" all mean "Pressure Vessels" at different classes — grouping
     by what a code actually certifies (rather than just listing codes) is
     what makes this readable instead of alphabet soup. Falls back to the
     bare code if ASME ever issues one window.ASME_CERT_TYPES doesn't have
     yet, rather than hiding it. */
  const CERT_TYPES=window.ASME_CERT_TYPES||{};
  function certsLine(certs){
    const byDesc=new Map();
    certs.forEach(code=>{
      const desc=CERT_TYPES[code]||code;
      if(!byDesc.has(desc)) byDesc.set(desc, []);
      byDesc.get(desc).push(code);
    });
    return [...byDesc.entries()].map(([desc,codes])=>`${desc} (${codes.join(', ')})`).join(' &middot; ');
  }

  const SORTS = {
    name:  {label:'Name',           fn:(a,b)=>a.name.localeCompare(b.name)},
    newest:{label:'Newest certificate first',   fn:(a,b)=>String(b.latest||b.since).localeCompare(String(a.latest||a.since))},
    oldest:{label:'Oldest certification first', fn:(a,b)=>String(a.since).localeCompare(String(b.since))},
  };

  function cardHtml(c){
    const screenerSym = (c.symbol||'').replace(/-[A-Z]$/,''); // drop a trailing series letter (e.g. "-B") for the link only
    return `<div class="asme-card">
      <div class="asme-name">${esc(c.name)}${c.board_code?' <b class="asme-tag">On board</b>':''}</div>
      <div class="asme-meta">
        ${c.exch.map(exBadge).join('')}
        <span class="tc asme-sym">${esc(c.symbol)}</span>
        <a class="asme-link" href="https://www.screener.in/company/${encodeURIComponent(screenerSym)}/" target="_blank" rel="noopener">screener &#8599;</a>
      </div>
      <div class="asme-since" title="Earliest ASME certificate on file, ${esc(c.since)}">&#9878; ASME-certified since ${fmtDate(c.since)}${c.latest&&c.latest!==c.since?` · latest ${fmtDate(String(c.latest).slice(0,10))}`:''}</div>
      ${c.cert_details ? `<table class="asme-certs-table"><thead><tr><th>Certificate type</th><th>First received</th><th>Latest issued</th></tr></thead><tbody>${asmeCertRows(c)}</tbody></table>`
                       : `<div class="asme-certs" title="ASME certificate type(s) on file, by code">&#128220; ${certsLine(c.certs)}</div>`}
    </div>`;
  }

  function render(sort){
    const rows=[...list].sort(SORTS[sort].fn).map(cardHtml).join('');
    const grid=document.querySelector('#mbody .asme-grid');
    if(grid) grid.innerHTML=rows;
    document.querySelectorAll('#mbody .asme-sort .btn').forEach(b=>b.classList.toggle('on', b.dataset.sort===sort));
  }

  btn.onclick=()=>{
    const sortBtns=Object.entries(SORTS).map(([k,v])=>
      `<button class="btn" data-sort="${k}">${v.label}</button>`).join('');
    openModal(`<h3>&#9878; ASME Certified — ${list.length} companies</h3>
      <p class="mp">Active ASME certificate holders in India, per ASME's own
      <a class="nm" href="https://caconnect.asme.org/directory/" target="_blank" rel="noopener">CA Connect directory</a>,
      matched by name against NSE's and BSE's own listed-equity feeds — only
      names an exchange confirms are listed made this cut. Refreshed by the
      weekly scan${ASME.scanned_on?` (last run ${esc(ASME.scanned_on)})`:''}. Companies that are
      also on your board are marked <b class="asme-tag">On board</b>; the rest are not scored.</p>
      <div class="asme-sort">Sort by ${sortBtns}</div>
      <div class="asme-grid"></div>`);
    document.querySelectorAll('#mbody .asme-sort .btn').forEach(b=>{
      b.onclick=()=>render(b.dataset.sort);
    });
    render('newest');
  };
})();

document.getElementById('csv').onclick=()=>{
  const rows=CURRENT;
  if(!rows.length){ flash(document.getElementById('csv'),'nothing to export'); return; }
  const lines=[CSVCOLS.map(c=>csvCell(c[0])).join(',')];
  rows.forEach(d=>lines.push(CSVCOLS.map(c=>csvCell(typeof c[1]==='function'?c[1](d):d[c[1]])).join(',')));
  const blob=new Blob(['\ufeff'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url; a.download='microcap-screener-'+rows.length+'-companies.csv';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),4000);
  flash(document.getElementById('csv'),'✓ '+rows.length+' rows');
};

/* ---------- keyboard driving ---------- */
function markCursor(){
  const tb=document.getElementById('tbody');
  [...tb.children].forEach(tr=>tr.classList.toggle('cursor', +tr.dataset.i===CUR));
}
function moveCur(delta){
  if(!CURRENT.length) return;
  CUR = CUR<0 ? (delta>0?0:CURRENT.length-1) : Math.min(CURRENT.length-1, Math.max(0, CUR+delta));
  markCursor();
  const tr=document.querySelector('tbody tr.cursor');
  if(tr) tr.scrollIntoView({block:'nearest'});
}
function stepDrawer(delta){
  const n=DRAWERI+delta;
  if(DRAWERI<0 || n<0 || n>=CURRENT.length) return;
  CUR=n; markCursor();
  const tr=document.querySelector('tbody tr.cursor');
  if(tr) tr.scrollIntoView({block:'nearest'});
  openDrawer(CURRENT[n]);
}
function showKeys(){
  const k=(...keys)=>keys.map(x=>`<span class="kbd">${x}</span>`).join('');
  openModal(`<h3>Driving the board from the keyboard</h3>
    <p class="sub">Nothing here needs the mouse.</p>
    <div class="klist">
      <div>${k('/')}<i>Jump into the search box</i></div>
      <div>${k('Esc')}<i>Clear the search, or close what is open</i></div>
      <div>${k('j','↓')}<i>Move down a row</i></div>
      <div>${k('k','↑')}<i>Move up a row</i></div>
      <div>${k('Enter')}<i>Open the scorecard for that row</i></div>
      <div>${k('←','→')}<i>Previous / next company, scorecard open</i></div>
      <div>${k('w')}<i>Pin or unpin the highlighted row</i></div>
      <div>${k('c')}<i>Compare everything pinned</i></div>
      <div>${k('?')}<i>This list</i></div>
    </div>
    <p class="sub" style="margin-top:20px">Elsewhere on the page: the stat tiles at the top are buttons — clicking one filters the board to the names behind that number. So are the bars in <b>Score distribution by theme</b>. Every point on both scatter plots opens its company.</p>`);
}
document.getElementById('keys').onclick=showKeys;
/* A tile shows only the companies behind its number, right under the tiles.
   The themes tile opens the Themes page; clicking the open tile again closes it. */
document.getElementById('tiles').onclick=e=>{
  const b=e.target.closest('[data-tile]'); if(!b) return;
  const t=b.dataset.tile;
  if(t==='themes'){ setView('themes'); return; }
  if(t==='deals'){ setView('deals'); return; }
  if(t==='movers'){ setView('movers'); return; }
  if(t==='rescal'){ setView('rescal'); return; }
  const same = TILE===t;
  clearFilters();
  if(!same){ TILE=t; if(t!=='all') TG[t]=true; }
  syncTgButtons(); render();
  if(!same) document.getElementById('results-head').scrollIntoView({behavior:'smooth',block:'start'});
};
addEventListener('keydown',e=>{
  if(e.key==='Escape' && modal.classList.contains('on')){ closeModal('ui'); return; }
  const ae=document.activeElement||{};
  if(/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName||'')) return;
  if(e.ctrlKey||e.metaKey||e.altKey) return;
  if(drawer.classList.contains('on') && (e.key==='ArrowRight'||e.key==='ArrowLeft')){
    e.preventDefault(); stepDrawer(e.key==='ArrowRight'?1:-1); return;
  }
  if(modal.classList.contains('on')) return;
  if(e.key==='j'||e.key==='ArrowDown'){ e.preventDefault(); moveCur(1); }
  else if(e.key==='k'||e.key==='ArrowUp'){ e.preventDefault(); moveCur(-1); }
  else if(e.key==='Enter' && CUR>=0 && CURRENT[CUR]){ e.preventDefault(); openDrawer(CURRENT[CUR]); }
  else if(e.key==='w' && CUR>=0 && CURRENT[CUR]){ e.preventDefault(); togglePin(CURRENT[CUR].code); }
  else if(e.key==='c' && WATCH.size){ e.preventDefault(); openCompare(); }
  else if(e.key==='?'){ e.preventDefault(); showKeys(); }
});

/* ---------- remember the theme the reader chose ---------- */
(function(){
  if(!tbtn) return;
  let stored=null; try{ stored=localStorage.getItem('dms.theme'); }catch(e){}
  if(stored==='dark'||stored==='light'){
    document.documentElement.dataset.theme=stored;
    tbtn.textContent = stored==='dark' ? '◑ Light' : '◐ Dark';
  }
  const flip=tbtn.onclick;
  tbtn.onclick=()=>{ flip(); try{ localStorage.setItem('dms.theme',document.documentElement.dataset.theme); }catch(e){} };
})();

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

/* ==================================================================
   Movers -- every NSE stock that closed 4%+ up or down, with why.
   Built from /api/movers, one JSON snapshot per trading day written by
   backend/scripts/run_movers.py (see backend/app/movers/ for the scan,
   corporate-action adjustment and filing/news/deal attribution). A stock
   also on the board carries board_code and links to its scorecard.
   ================================================================== */
const MV_WHY={high:['High','mv-high'], medium:['Medium','mv-med'], low:['Low','mv-low'],
              mechanical:['Mechanical','mv-mech'], none:['No reason found','mv-none']};
const MV={dates:null, cache:new Map(), date:null, built:false};

function mvFetch(trade_date){
  const key=trade_date||'';
  if(!MV.cache.has(key)) MV.cache.set(key, fetchJSON(trade_date?('/api/movers/'+encodeURIComponent(trade_date)):'/api/movers').catch(()=>null));
  return MV.cache.get(key);
}

function flSyncTabs(){
  document.querySelectorAll('#research-filters .dl-tab').forEach(x=>{
    const on=x.dataset.fltab===FL.tab; x.classList.toggle('on',on); x.setAttribute('aria-selected',String(on));
  });
  document.getElementById('fltab-filters').hidden = FL.tab!=='filters';
  document.getElementById('fltab-movers').hidden = FL.tab!=='movers';
  document.getElementById('fltab-watchlist').hidden = FL.tab!=='watchlist';
}
let FL_TABS_WIRED=false;
function flWireTabs(){
  flSyncTabs();
  if(FL_TABS_WIRED) return; FL_TABS_WIRED=true;
  document.querySelectorAll('#research-filters .dl-tab').forEach(t=>t.onclick=()=>{
    FL.tab=t.dataset.fltab;
    NAVID = FL.tab==='watchlist' ? 'watchlist-link' : 'filters-link'; navSync();
    flSyncTabs();
    if(FL.tab==='movers') openMovers();
    render();
  });
}

async function openMovers(){
  const body=document.getElementById('mv-body');
  if(!MV.dates){
    body.innerHTML='<p class="view-hint">Loading…</p>';
    const j=await mvFetch('');
    if(!j || !j.dates || !j.dates.length){ body.innerHTML='<p class="view-hint">No movers scan has run yet. It runs automatically every trading night.</p>'; return; }
    MV.dates=j.dates;
    MV.cache.set(j.dates[0], Promise.resolve(j.snapshot));
    MV.date=MV.date && MV.dates.includes(MV.date) ? MV.date : MV.dates[0];
  }
  if(!MV.built) mvBuildControls();
  await mvRender();
}

function mvBuildControls(){
  MV.built=true;
  const dateSel=document.getElementById('mv-date');
  dateSel.innerHTML=MV.dates.map(d=>`<option value="${d}"${d===MV.date?' selected':''}>${esc(mvDay(d))}${d===MV.dates[0]?' (latest)':''}</option>`).join('');
  dateSel.onchange=()=>{ MV.date=dateSel.value; mvRender(); };
  let t=0;
  document.getElementById('mv-q').oninput=()=>{ clearTimeout(t); t=setTimeout(mvRenderTable,120); };
  ['mv-dir','mv-why','mv-board','mv-sort'].forEach(id=>document.getElementById(id).onchange=mvRenderTable);
  document.getElementById('mv-clear').onclick=()=>{
    document.getElementById('mv-q').value='';
    ['mv-dir','mv-why','mv-board'].forEach(id=>document.getElementById(id).value='');
    document.getElementById('mv-sort').value='size';
    mvRenderTable();
  };
}

function mvDay(iso){
  const [y,m,d]=String(iso).split('-').map(Number);
  return `${d} ${GMONTHS[m-1]} ${y}`;
}

let MV_SNAP=null;
async function mvRender(){
  const body=document.getElementById('mv-body');
  body.innerHTML='<p class="view-hint">Loading…</p>';
  const snap=await mvFetch(MV.date);
  if(VIEW!=='filters' || FL.tab!=='movers') return;
  MV_SNAP=snap;
  document.getElementById('mv-date').value=MV.date;
  const upd=document.getElementById('mv-asof');
  upd.textContent = snap ? `Last session: ${mvDay(snap.trade_date)}` : '';
  if(!snap){ body.innerHTML='<p class="view-hint">Could not load this session.</p>'; return; }
  body.innerHTML=`
    <div class="mv-tablewrap"><table class="mv-table"><thead><tr>
      <th>Company</th><th class="n">Change</th><th class="n">Close</th><th class="n">Prev close</th><th class="n">Delivery</th><th>Why</th>
    </tr></thead><tbody id="mv-rows"></tbody></table></div>
    ${ME&&ME.is_admin?`<div class="mv-admin"><button type="button" class="btn" id="mv-refresh">Run tonight's scan now</button><span class="mv-refresh-msg" id="mv-refresh-msg"></span></div>`:''}
    <p class="mv-src">Source: NSE's own end-of-day bhavcopy (every EQ / BE / BZ / SM / ST series it carries -- main board, trade-for-trade and the SME platform), corporate actions, corporate announcements, bulk/block deals and allowlisted news coverage.
    ${snap.stats&&snap.stats.mechanical_only?` ${snap.stats.mechanical_only} move(s) fell under ${snap.threshold_percent}% once a corporate action was adjusted out, and are not listed.`:''}
    Every flagged move is checked for news; on an extraordinarily busy day the board's own companies and the largest moves are checked first, and a row marked "not checked" simply hasn't been reached yet, which is different from turning up nothing. Not investment advice.</p>`;
  document.getElementById('mv-rows').onclick=e=>{
    const row=e.target.closest('[data-mvrow]'); if(row) mvOpenRow(row.dataset.mvrow);
  };
  document.getElementById('mv-rows').onkeydown=e=>{
    const row=e.target.closest('[data-mvrow]'); if(row && (e.key==='Enter'||e.key===' ')){ e.preventDefault(); mvOpenRow(row.dataset.mvrow); }
  };
  const refreshBtn=document.getElementById('mv-refresh');
  if(refreshBtn) mvWireRefresh();
  mvRenderTable();
}

/* Not a move worth reading: a rights entitlement (-RE) trading on its own line, or a jump past the
   20% circuit limit with no filing, news or corporate action behind it -- a listing day measured from
   the issue price, a relisting, a bad previous close. Left out of the default view, flagged in "Any reason". */
const mvSuspect=m=>/-RE\d*$/.test(m.symbol||'') || (Math.abs(m.pct_change||0)>20.5 && !m.corporate_action && (!m.why || m.why.confidence==='none'));
function mvRows(){
  if(!MV_SNAP) return [];
  const q=(document.getElementById('mv-q')||{}).value?.trim().toLowerCase()||'';
  const dir=(document.getElementById('mv-dir')||{}).value||'';
  const why=(document.getElementById('mv-why')||{}).value||'';
  const boardOnly=(document.getElementById('mv-board')||{}).value==='board';
  const sort=(document.getElementById('mv-sort')||{}).value||'size';
  let rows=(MV_SNAP.moves||[]).filter(m=>{
    if(dir && m.direction!==dir) return false;
    if(boardOnly && !m.board_code) return false;
    /* default: the board's own names, and anything with a reason found; a search looks at every move */
    if(!why && !q && (mvSuspect(m) || !(m.board_code || (m.why && m.why.confidence!=='none')))) return false;
    if(why && why!=='any' && (!m.why || m.why.confidence!==why)) return false;
    if(q && !(m.symbol.toLowerCase()+' '+(m.name||'').toLowerCase()).includes(q)) return false;
    return true;
  });
  const cmp={
    size:(a,b)=>Math.abs(b.pct_change)-Math.abs(a.pct_change),
    up:(a,b)=>b.pct_change-a.pct_change,
    down:(a,b)=>a.pct_change-b.pct_change,
    deliv:(a,b)=>(b.delivery_percent??-1)-(a.delivery_percent??-1),
    name:(a,b)=>String(a.name||a.symbol).localeCompare(String(b.name||b.symbol)),
  }[sort] || null;
  if(cmp) rows=rows.slice().sort(cmp);
  return rows;
}

function mvRenderTable(){
  const tbody=document.getElementById('mv-rows'); if(!tbody) return;
  const rows=mvRows();
  const mvAll=(MV_SNAP.moves||[]).length, mvDef=!(document.getElementById('mv-why')||{}).value && !(document.getElementById('mv-q')||{}).value?.trim();
  document.getElementById('mv-count').textContent=`${fmtI(rows.length)} of ${fmtI(mvAll)}`+(mvDef?' · moves with no known reason hidden — pick "Any reason" to see every move':'');
  tbody.innerHTML = rows.length ? rows.map(mvRowHtml).join('')
    : `<tr><td colspan="6"><p class="view-hint">No move matches -- clear the search or pick another filter.</p></td></tr>`;
}

function mvRowHtml(m){
  const why=m.why||{headline:'No disclosed reason',confidence:'none'};
  const badge=MV_WHY[why.confidence]||MV_WHY.none;
  const notChecked = !m.news_checked && why.confidence==='none';
  return `<tr data-mvrow="${esc(m.symbol)}" tabindex="0">
    <td><b class="mv-tick">${esc(m.symbol)}</b><span class="mv-name">${esc(m.name||m.symbol)}</span>${m.board_code?`<a href="#" class="mv-onboard" data-co="${ea(m.board_code)}" title="Open this company's page">On the board ›</a>`:''}</td>
    <td class="n"><span class="${m.direction==='UP'?'up':'dn'}">${bpPct(m.pct_change)}</span>${m.corporate_action?` <i class="mv-hint" title="${esc(m.corporate_action)}">⚙</i>`:''}${mvSuspect(m)?' <i class="mv-hint" title="Check the price: past the 20% circuit limit with no reason found (a listing day, relisting or rights line), not an ordinary move">?</i>':''}</td>
    <td class="n">${bpInr(m.close,2)}</td>
    <td class="n">${bpInr(m.prev_close,2)}</td>
    <td class="n">${m.delivery_percent==null?'—':m.delivery_percent.toFixed(1)+'%'}</td>
    <td><span class="mv-badge ${badge[1]}">${badge[0]}</span> ${esc(notChecked?'Not checked yet':why.headline)}</td>
  </tr>`;
}

function mvOpenRow(symbol){
  const m=(MV_SNAP.moves||[]).find(x=>x.symbol===symbol); if(!m) return;
  const why=m.why||{headline:'No disclosed reason',confidence:'none',evidence:[]};
  const badge=MV_WHY[why.confidence]||MV_WHY.none;
  const notChecked = !m.news_checked && why.confidence==='none';
  const ev=(why.evidence||[]).map(e=>`
    <div class="mv-ev"><span class="mv-ev-tier">${esc(e.tier)}${e.kind?' · '+esc(e.kind):''}</span>
      <p>${e.url?`<a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.detail)} ↗</a>`:esc(e.detail)}</p>
      ${e.source?`<small>${esc(e.source)}</small>`:''}
    </div>`).join('');
  smallModal(`
    <div class="mv-mhead"><b class="mv-tick">${esc(m.symbol)}</b><h3>${esc(m.name||m.symbol)}</h3>${m.board_code?`<a href="#" class="mv-onboard" data-co="${ea(m.board_code)}" title="Open this company's page">On the board ›</a>`:''}</div>
    <div class="mv-mstats">
      <div><span>Change</span><b class="${m.direction==='UP'?'up':'dn'}">${bpPct(m.pct_change)}</b>${m.raw_pct_change!=null && m.raw_pct_change!==m.pct_change?` <small>(${bpPct(m.raw_pct_change)} before the corporate action)</small>`:''}</div>
      <div><span>Close</span><b>${bpInr(m.close,2)}</b></div>
      <div><span>Previous close</span><b>${bpInr(m.prev_close,2)}${m.corporate_action?' <small>(adjusted)</small>':''}</b></div>
      <div><span>Delivery</span><b>${m.delivery_percent==null?'—':m.delivery_percent.toFixed(1)+'%'}</b></div>
    </div>
    ${m.corporate_action?`<p class="mv-ca">⚙ ${esc(m.corporate_action)}</p>`:''}
    <div class="mv-verdict"><span class="mv-badge ${badge[1]}">${badge[0]}</span> <b>${esc(notChecked?'News not checked yet':why.headline)}</b></div>
    ${notChecked?'<p class="view-hint">This move ran outside today\'s news-search budget (board companies and the largest moves are checked first). Filings and corporate actions were still checked in full.</p>':''}
    ${ev||'<p class="view-hint">No filing, news coverage or large deal found for this move.</p>'}
    ${m.board_code?`<div class="mv-acts"><button class="btn" id="mv-card" type="button">Open scorecard</button><button class="btn" id="mv-report" type="button">Research report</button></div>`:''}
  `);
  const card=document.getElementById('mv-card');
  if(card){
    const d=DATA.find(x=>x.code===m.board_code);
    card.onclick=()=>{ closeModal(); if(d) openDrawer(d); };
    const rp=document.getElementById('mv-report'); if(rp) rp.onclick=()=>openReport(m.board_code);
  }
}

function mvWireRefresh(){
  const btn=document.getElementById('mv-refresh'), msg=document.getElementById('mv-refresh-msg');
  if(!btn) return;
  let countdown=null;
  const disable=secs=>{
    if(countdown) clearInterval(countdown);
    btn.disabled=true; let left=secs;
    const tick=()=>{ const m=Math.floor(left/60), s=left%60; btn.textContent=`Run tonight's scan now (${m}:${String(s).padStart(2,'0')})`;
      if(left<=0){ clearInterval(countdown); countdown=null; btn.disabled=false; btn.textContent="Run tonight's scan now"; } left--; };
    tick(); countdown=setInterval(tick,1000);
  };
  btn.onclick=async()=>{
    btn.disabled=true; msg.textContent='Starting…';
    try{
      const r=await fetch('/api/admin/movers/run-now',{method:'POST',credentials:'same-origin'});
      const j=await r.json().catch(()=>({}));
      if(!r.ok) throw new Error(j.detail||('HTTP '+r.status));
      msg.textContent='Queued -- this takes several minutes. Reopen this page later to see it.';
      disable(j.cooldown_seconds||1800);
    }catch(err){ msg.textContent=err.message; btn.disabled=false; }
  };
}

/* ==================================================================
   Bulk & Block Deals — NSE's own report, rebuilt by scripts/run_deals.py
   into backend/data/deals/latest.json (a rolling 120-day history this
   dashboard accumulates itself, since NSE's own CSV only ever serves the
   latest session). Fetched once; every filter runs client-side, same
   shape as News Channel below. */
const DL={data:null, built:false, boardOnly:false, pendingQuery:null, pendingTab:null, clean:true, rows:null, churn:0, dups:0};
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
  dateSel.innerHTML='<option value="">Every day on record</option>'+
    dates.map(d=>`<option value="${d}">${esc(mvDay(d))}${d===dates[0]?' (latest)':''}</option>`).join('');
  dateSel.onchange=dlRenderTable;
  let t=0;
  document.getElementById('dl-q').oninput=()=>{ clearTimeout(t); t=setTimeout(dlRenderTable,120); };
  ['dl-kind','dl-side','dl-sort'].forEach(id=>document.getElementById(id).onchange=dlRenderTable);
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
    document.getElementById('dl-sort').value='value';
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
  const sort=(document.getElementById('dl-sort')||{}).value||'value';
  let rows=(DL.rows||DL.data.deals).filter(d=>{
    if(DL.clean && d._rt) return false;
    if(dateF && d.date!==dateF) return false;
    if(kind && d.kind!==kind && d.kind!=='both') return false;
    if(side && d.side!==side) return false;
    if(DL.boardOnly && !d.board_code) return false;
    if(q && !(d.symbol.toLowerCase()+' '+(d.name||'').toLowerCase()+' '+(d.client||'').toLowerCase()).includes(q)) return false;
    return true;
  });
  rows=rows.slice().sort(sort==='date' ? (a,b)=>b.date.localeCompare(a.date)||b.value_cr-a.value_cr : (a,b)=>b.value_cr-a.value_cr);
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
      <th>Date</th><th>Company</th><th>Type</th><th>Client</th><th>Side</th><th class="n">Quantity</th><th class="n">Price</th><th class="n">Value ₹cr</th>
    </tr></thead><tbody>${rows.map(dlRowHtml).join('')}</tbody></table></div>`
    : `<p class="view-hint">No deal matches — clear the search or pick another filter.</p>`;
}

function dlRowHtml(d){
  return `<tr>
    <td>${esc(mvDay(d.date))}</td>
    <td><b class="mv-tick">${esc(d.symbol)}</b><span class="mv-name">${esc(d.name||d.symbol)}</span>${d.board_code?`<a href="#" class="mv-onboard" data-co="${ea(d.board_code)}" title="Open this company's page">On the board ›</a>`:''}</td>
    <td><span class="mv-badge ${d.kind==='bulk'?'mv-high':'mv-med'}">${d.kind==='both'?'Bulk + Block':d.kind==='block'?'Block':'Bulk'}</span></td>
    <td>${esc(d.client||'—')}</td>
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
    head:'<th>Date</th><th>Company</th><th>Type</th><th>Client</th><th>Side</th><th class="n">Quantity</th><th class="n">Price</th><th class="n">Value ₹cr</th>',
    params:()=>({type:dhVal('dl-kind'), side:dhVal('dl-side'), sort:dhVal('dl-sort')||'value', clean:DL.clean?'1':''}), noun:'deals',
    hid:'same-day round trips hidden'},
  ann:{render:()=>anRenderTable(), p:'an', kind:'ann', st:()=>AN, row:a=>anRowHtml(a),
    head:'<th>Filed</th><th>Company</th><th>Category</th><th>Summary</th>',
    params:()=>({cat:dhVal('an-kind'), sort:dhVal('an-sort')==='weight'?'weight':'date', material:AN.material?'1':''}), noun:'announcements',
    hid:'routine filings hidden'},
  ins:{render:()=>inRenderTable(), p:'in', kind:'ins', st:()=>IN, row:t=>inRowHtml(t),
    head:'<th>Date</th><th>Company</th><th>Person</th><th>Category</th><th>Type</th><th class="n">Quantity</th><th class="n">Value ₹cr</th><th class="n">Holding</th>',
    params:()=>({type:dhVal('in-type'), cat:dhVal('in-cat'), sort:dhVal('in-sort')||'date'}), noun:'insider trades'},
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
      <option value="">Recent (nightly feed)</option><option value="3m">Last 3 months</option><option value="6m">Last 6 months</option>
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
  [['in-type',j.types,'Every transaction type'],['in-cat',j.categories,'Every category']].forEach(([id,list,all])=>{
    const el=document.getElementById(id); if(!el || el.dataset.dh) return;
    el.dataset.recent=el.innerHTML; el.dataset.dh='1'; const cur=el.value;
    el.innerHTML=`<option value="">${all}</option>`+list.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');
    el.value=list.includes(cur)?cur:'';
  });
}
function dhRestoreOpts(tab){
  if(tab!=='ins') return;
  ['in-type','in-cat'].forEach(id=>{ const el=document.getElementById(id); if(el && el.dataset.dh){ el.innerHTML=el.dataset.recent; delete el.dataset.dh; el.value=''; } });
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
  body.innerHTML = st.rows.length ? `<div class="mv-tablewrap"><table class="mv-table"><thead><tr>${c.head}</tr></thead><tbody>${st.rows.map(c.row).join('')}</tbody></table></div>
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
const AN={data:null, built:false, boardOnly:true, material:true};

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
  ['an-kind','an-sort'].forEach(id=>document.getElementById(id).onchange=anRenderTable);
  const boardBtn=document.getElementById('an-board');
  boardBtn.onclick=()=>{ AN.boardOnly=!AN.boardOnly; boardBtn.classList.toggle('on',AN.boardOnly);
    boardBtn.setAttribute('aria-pressed',String(AN.boardOnly)); anRenderTable(); };
  const matBtn=document.getElementById('an-material');
  matBtn.onclick=()=>{ AN.material=!AN.material; matBtn.classList.toggle('on',AN.material);
    matBtn.setAttribute('aria-pressed',String(AN.material)); anRenderTable(); };
  document.getElementById('an-clear').onclick=()=>{
    const per=document.getElementById('an-period'); if(per && per.value){ per.value=''; per.onchange(); }
    document.getElementById('an-q').value=''; document.getElementById('an-date').value='';
    document.getElementById('an-kind').value=''; document.getElementById('an-sort').value='date';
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
    : byDate);
  return rows;
}

function anRenderTable(){
  const body=document.getElementById('an-body'); if(!body) return;
  const matBtn=document.getElementById('an-material');
  if(dhActive('ann')) return dhRender('ann',true);
  const rows=anRows();
  document.getElementById('an-count').textContent=`${fmtI(rows.length)} of ${fmtI(AN.data.announcements.length)}`;
  body.innerHTML = rows.length ? `<div class="mv-tablewrap"><table class="mv-table"><thead><tr>
      <th>Filed</th><th>Company</th><th>Category</th><th>Summary</th>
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
const IN={data:null, built:false, boardOnly:false, pendingQuery:null};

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
    document.getElementById('in-q').value=IN.pendingQuery;
    IN.pendingQuery=null;
  }
  document.getElementById('dl-asof').textContent =
    `${fmtI(IN.data.count)} insider trading disclosures · ${fmtI(IN.data.board_count)} on the board`;
  inRenderTable();
}

function inBuildControls(){
  IN.built=true; dhInject('ins');
  const dates=[...new Set(IN.data.trades.map(t=>t.date))].sort().reverse();
  const dateSel=document.getElementById('in-date');
  dateSel.innerHTML='<option value="">Every day on record</option>'+
    dates.map(d=>`<option value="${d}">${esc(mvDay(d))}${d===dates[0]?' (latest)':''}</option>`).join('');
  dateSel.onchange=inRenderTable;
  const types=[...new Set(IN.data.trades.map(t=>t.transaction_type).filter(Boolean))].sort();
  document.getElementById('in-type').innerHTML='<option value="">Every transaction type</option>'+
    types.map(t=>`<option value="${esc(t)}">${esc(t)}</option>`).join('');
  const cats=[...new Set(IN.data.trades.map(t=>t.category).filter(Boolean))].sort();
  document.getElementById('in-cat').innerHTML='<option value="">Every category</option>'+
    cats.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join('');
  let t=0;
  document.getElementById('in-q').oninput=()=>{ clearTimeout(t); t=setTimeout(inRenderTable,120); };
  ['in-type','in-cat','in-sort'].forEach(id=>document.getElementById(id).onchange=inRenderTable);
  const boardBtn=document.getElementById('in-board');
  boardBtn.onclick=()=>{ IN.boardOnly=!IN.boardOnly; boardBtn.classList.toggle('on',IN.boardOnly);
    boardBtn.setAttribute('aria-pressed',String(IN.boardOnly)); inRenderTable(); };
  document.getElementById('in-clear').onclick=()=>{
    const per=document.getElementById('in-period'); if(per && per.value){ per.value=''; per.onchange(); }
    document.getElementById('in-q').value=''; document.getElementById('in-date').value='';
    document.getElementById('in-type').value=''; document.getElementById('in-cat').value='';
    document.getElementById('in-sort').value='date';
    IN.boardOnly=false; boardBtn.classList.remove('on'); boardBtn.setAttribute('aria-pressed','false');
    inRenderTable();
  };
}

function inRows(){
  if(!IN.data) return [];
  const q=(document.getElementById('in-q')||{}).value?.trim().toLowerCase()||'';
  const dateF=(document.getElementById('in-date')||{}).value||'';
  const type=(document.getElementById('in-type')||{}).value||'';
  const cat=(document.getElementById('in-cat')||{}).value||'';
  const sort=(document.getElementById('in-sort')||{}).value||'date';
  let rows=IN.data.trades.filter(t=>{
    if(dateF && t.date!==dateF) return false;
    if(type && t.transaction_type!==type) return false;
    if(cat && t.category!==cat) return false;
    if(IN.boardOnly && !t.board_code) return false;
    if(q && !(t.symbol.toLowerCase()+' '+(t.name||'').toLowerCase()+' '+(t.person||'').toLowerCase()).includes(q)) return false;
    return true;
  });
  rows=rows.slice().sort(sort==='value' ? (a,b)=>b.value_cr-a.value_cr : (a,b)=>b.date.localeCompare(a.date)||b.value_cr-a.value_cr);
  return rows;
}

function inRenderTable(){
  const body=document.getElementById('in-body'); if(!body) return;
  if(dhActive('ins')) return dhRender('ins',true);
  const rows=inRows();
  document.getElementById('in-count').textContent=`${fmtI(rows.length)} of ${fmtI(IN.data.trades.length)}`;
  body.innerHTML = rows.length ? `<div class="mv-tablewrap"><table class="mv-table"><thead><tr>
      <th>Date</th><th>Company</th><th>Person</th><th>Category</th><th>Type</th><th class="n">Quantity</th><th class="n">Value ₹cr</th><th class="n">Holding</th>
    </tr></thead><tbody>${rows.map(inRowHtml).join('')}</tbody></table></div>`
    : `<p class="view-hint">No insider trading match — clear the search or pick another filter.</p>`;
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
    <td class="n">${fmtI(t.quantity)}</td>
    <td class="n">${fmt(t.value_cr,2)}</td>
    <td class="n">${holding}</td>
  </tr>`;
}

/* ==================================================================
   Upcoming IPO Reports -- scripts/ipo_reports.py's one-shot, per-issue
   reports (not a recurring series like the quarterly deep-dives, so no
   period picker: one report per symbol). Library grid reuses Sector
   Research's .sc-card look; the document itself reuses drSectionHTML/
   drBlocks/drText from the deep-dive renderer above, since both share the
   same {sections:[{id,title,subsections:[{title,blocks}]}]} shape.
   ================================================================== */
const IPR={index:null, calendar:null, built:false, symbol:null, q:'', board:'', verdict:''};
const IPR_VERDICT={invest:['Invest','good'], avoid:['Avoid','bad'], track:['Track','warn']};

async function openIpoReports(){
  if(!IPR.index){
    document.getElementById('iporgrid').innerHTML='<p class="view-hint">Loading…</p>';
    let j; try{ j=await fetchJSON('/api/ipo-reports'); }catch(e){ j=null; }
    IPR.index=(j&&j.reports)||[];
  }
  if(!IPR.calendar){
    document.getElementById('iporcal-body').innerHTML='<p class="view-hint">Loading…</p>';
    let c; try{ c=await fetchJSON('/api/ipo-reports/calendar'); }catch(e){ c=null; }
    IPR.calendar=(c&&c.issues)||[];
    iporRenderCalendar();
  }
  if(!IPR.built) iporBuildControls();
  if(IPR.symbol) iporRenderDoc(IPR.symbol);
  else iporRenderLib();
}

/* Calendar day-diff in whole days, ignoring time of day -- "today" and an
   issue's own open/close dates are all plain calendar dates, never times. */
function iporDayDiff(iso){
  const [y,m,d]=iso.split('-').map(Number);
  const target=new Date(y,m-1,d), today=new Date(); today.setHours(0,0,0,0);
  return Math.round((target-today)/86400000);
}

function iporRenderCalendar(){
  const body=document.getElementById('iporcal-body');
  const rows=IPR.calendar.slice().sort((a,b)=>a.close_date.localeCompare(b.close_date)||a.open_date.localeCompare(b.open_date));
  document.getElementById('iporcal-count').textContent=`${fmtI(rows.length)} currently open`;
  body.innerHTML = rows.length ? `<div class="ipor-cal-grid">${rows.map(iporCalCard).join('')}</div>`
    : `<p class="view-hint">No mainboard or SME issue is currently open for subscription.</p>`;
  body.querySelectorAll('[data-iporcalgo]').forEach(b=>b.onclick=()=>openIpoReport(b.dataset.iporcalgo));
}

function iporCalCard(i){
  const openD=iporDayDiff(i.open_date), closeD=iporDayDiff(i.close_date);
  const span=Math.max(1, closeD+Math.abs(openD)); // total days the window covers, floor of 1 to avoid /0
  const elapsed=Math.min(1, Math.max(0, (span-closeD)/span));
  const urgency = closeD<=0 ? 'urgent' : closeD<=1 ? 'soon' : 'ok';
  const days = closeD<=0 ? (closeD===0?'Closes today':`Closed ${Math.abs(closeD)}d ago`) : `Closes in ${closeD}d`;
  return `<article class="ipor-cal-card ipor-cal-${urgency}">
    <div class="ipor-cal-top">
      <span class="rp-tag ${i.board==='sme'?'rp-tag':'rp-deep'}">${i.board==='sme'?'SME':'Mainboard'}</span>
      <span class="ipor-cal-days ipor-cal-${urgency}">${esc(days)}</span>
    </div>
    <h3 class="ipor-cal-name">${esc(i.company||i.symbol)}</h3>
    <div class="ipor-cal-meta">${esc(i.symbol)} · ${esc(i.price_band||'price band not yet known')}</div>
    <div class="ipor-cal-progress" title="${esc(mvDay(i.open_date))} to ${esc(mvDay(i.close_date))}">
      <div class="ipor-cal-track"><div class="ipor-cal-fill ipor-cal-${urgency}" style="width:${(elapsed*100).toFixed(0)}%"></div></div>
      <div class="ipor-cal-dates"><span>${esc(mvDay(i.open_date))}</span><span>${esc(mvDay(i.close_date))}</span></div>
    </div>
    <div class="ipor-cal-action">${i.has_report?`<button type="button" class="btn on" data-iporcalgo="${esc(i.symbol)}">Read report ›</button>`
      :'<span class="ipor-cal-pending">⏳ Report writing soon</span>'}</div>
  </article>`;
}

function iporBuildControls(){
  IPR.built=true;
  let t=0;
  document.getElementById('iporq').oninput=()=>{ clearTimeout(t); t=setTimeout(()=>{ IPR.q=document.getElementById('iporq').value.trim().toLowerCase(); iporRenderLib(); },140); };
  document.getElementById('iporboard').onchange=e=>{ IPR.board=e.target.value; iporRenderLib(); };
  document.getElementById('iporverdict').onchange=e=>{ IPR.verdict=e.target.value; iporRenderLib(); };
  document.getElementById('iporclear').onclick=()=>{
    document.getElementById('iporq').value=''; document.getElementById('iporboard').value=''; document.getElementById('iporverdict').value='';
    IPR.q=''; IPR.board=''; IPR.verdict=''; iporRenderLib();
  };
  document.getElementById('iporgrid').onclick=e=>{
    const card=e.target.closest('[data-ipor]'); if(card) openIpoReport(card.dataset.ipor);
  };
  document.getElementById('iporgrid').onkeydown=e=>{
    const card=e.target.closest('[data-ipor]'); if(card && (e.key==='Enter'||e.key===' ')){ e.preventDefault(); openIpoReport(card.dataset.ipor); }
  };
}

function iporFiltered(){
  return IPR.index.filter(r=>{
    if(IPR.board && r.board!==IPR.board) return false;
    if(IPR.verdict && r.verdict!==IPR.verdict) return false;
    if(IPR.q && !((r.company||'').toLowerCase()+' '+(r.symbol||'').toLowerCase()).includes(IPR.q)) return false;
    return true;
  });
}

function iporCard(r){
  const v=IPR_VERDICT[r.verdict]||['—','info'];
  return `<article class="sc-card" data-ipor="${esc(r.symbol)}" tabindex="0" aria-label="IPO report: ${esc(r.company)}">
    <div class="rp-card-top"><span class="rp-tag ${r.board==='sme'?'rp-tag':'rp-deep'}">${r.board==='sme'?'SME':'Mainboard'}</span>
      <span class="rp-tag dr-${v[1]}">${esc(v[0])}</span></div>
    <h3>${esc(r.company)}</h3>
    <div class="rp-card-sub">${esc(r.symbol)} · ${esc(r.price_band||'—')}</div>
    <p class="view-hint">${esc(r.one_line||'')}</p>
    <div class="rp-card-sub">Closes ${esc(mvDay(r.close_date))}</div>
  </article>`;
}

function iporRenderLib(){
  document.getElementById('ipor-doc').hidden=true;
  document.getElementById('ipor-lib').hidden=false;
  const rows=iporFiltered();
  document.getElementById('iporcount').textContent=`${fmtI(rows.length)} of ${fmtI(IPR.index.length)}`;
  document.getElementById('iporgrid').innerHTML = rows.length ? rows.map(iporCard).join('')
    : `<p class="view-hint">${IPR.index.length?'No report matches — clear the search or pick another filter.':'No IPO reports yet — one is written automatically once an issue is within 2 days of its subscription closing.'}</p>`;
}

async function openIpoReport(symbol){
  IPR.symbol=symbol;
  syncURL();
  window.scrollTo({top:0});
  await iporRenderDoc(symbol);
}

async function iporRenderDoc(symbol){
  const doc=document.getElementById('ipor-doc');
  document.getElementById('ipor-lib').hidden=true;
  doc.hidden=false;
  doc.innerHTML='<p class="view-hint">Loading…</p>';
  let rep; try{ rep=await fetchJSON('/api/ipo-reports/'+encodeURIComponent(symbol)); }catch(e){ rep=null; }
  if(!rep){ doc.innerHTML='<p class="view-hint">Could not load this report.</p>'; return; }
  const src=rep.sources||[], sm=rep.summary||{}, ver=rep.verdict||{}, v=IPR_VERDICT[ver.call]||['—','info'];
  const secs=(rep.sections||[]).map((s,n)=>`<section class="rp-block dr-sec" id="dr-${esc(s.id)}"><h2><span class="rp-n">${n+2}</span>${esc(s.title)}</h2>${drSectionHTML(s,src)}</section>`).join('');
  doc.innerHTML=`
  <div class="rp-toolbar">
    <button type="button" class="theme-back" id="ipor-back">‹ All IPO reports</button>
    <span class="rp-tools"><button type="button" class="btn rp-print" id="ipor-print">Print / save PDF</button></span>
  </div>
  <header class="rp-cover dr-cover">
    <div class="rp-cover-main">
      <span class="rp-eyebrow">${esc((rep.board||'').toUpperCase())} IPO REPORT</span>
      <h1>${esc(rep.company)}</h1>
      <div class="rp-cover-sub">${esc(rep.symbol)} · ${esc(rep.price_band||'price band not yet known')} · opens ${esc(mvDay(rep.open_date))} · closes ${esc(mvDay(rep.close_date))}</div>
      <div class="rp-cover-meta"><span class="rp-dateline">Written ${esc((rep.generated_at||'').slice(0,10))} · ${src.length} sources</span></div>
    </div>
    <div class="dr-cover-fv">
      <span>Verdict</span>
      <div class="dr-cover-trio"><div><b class="dr-${v[1]}" style="font-size:22px">${esc(v[0])}</b></div></div>
      <small>Not investment advice — see the reasoning below</small>
    </div>
  </header>
  <div class="dr-layout">
    <nav class="dr-toc" aria-label="Report sections"><b>Contents</b><ol>
      <li><a href="#dr-summary" data-dr="summary">Summary &amp; verdict</a></li>
      ${(rep.sections||[]).map(s=>`<li><a href="#dr-${esc(s.id)}" data-dr="${esc(s.id)}">${esc(s.title)}</a></li>`).join('')}
      <li><a href="#dr-sources" data-dr="sources">Sources</a></li>
    </ol></nav>
    <div class="dr-body">
      <section class="rp-block dr-sec" id="dr-summary">
        <h2><span class="rp-n">1</span>Summary &amp; verdict</h2>
        ${sm.one_line?`<p class="dr-lede">${drText(sm.one_line,src)}</p>`:''}
        <div class="dr-callout dr-${v[1]}"><b>${esc(v[0])}</b>${ver.reasoning&&ver.reasoning.length?`<ul>${ver.reasoning.map(x=>`<li>${drText(x,src)}</li>`).join('')}</ul>`:''}</div>
        <div class="dr-sumgrid">
          <div class="dr-sum good"><h4>The bull case</h4><ul>${(sm.bull_points||[]).map(x=>`<li>${drText(x,src)}</li>`).join('')}</ul></div>
          <div class="dr-sum bad"><h4>The bear case</h4><ul>${(sm.bear_points||[]).map(x=>`<li>${drText(x,src)}</li>`).join('')}</ul></div>
          <div class="dr-sum watch"><h4>What to watch</h4><ul>${(sm.watch_points||[]).map(x=>`<li>${drText(x,src)}</li>`).join('')}</ul></div>
        </div>
      </section>
      ${secs}
      <section class="rp-block dr-sec" id="dr-sources">
        <h2><span class="rp-n">${(rep.sections||[]).length+2}</span>Sources</h2>
        <ol class="dr-sources">${src.map(s=>`<li><b>${esc(s.id)}</b> — ${s.url?`<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title||s.id)} ↗</a>`:esc(s.title||'')}${s.date?` · ${esc(s.date)}`:''}</li>`).join('')}</ol>
        ${rep.method?`<p class="dr-muted">${esc(rep.method)}</p>`:''}
        <p class="dr-muted">Machine-written from public sources by Claude; not investment advice — verify anything you act on against the DRHP/RHP itself.</p>
      </section>
    </div>
  </div>`;
  document.getElementById('ipor-back').onclick=()=>{ IPR.symbol=null; iporRenderLib(); syncURL(); window.scrollTo({top:0}); };
  document.getElementById('ipor-print').onclick=()=>window.print();
}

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

/* ==================================================================
   Account menu: who is logged in, log out, and (for admins) approving
   the people who asked for access.
   ================================================================== */
var ME=null;   /* the signed-in user, once /api/auth/me answers */
/* ---------- account menu: dark mode, profile, updates, saved filters, write to us ----------
   Everything here belongs to the logged-in person and is saved to their account
   (routers/account.py). Dark mode is also remembered in this browser so the page
   paints dark straight away, before the account answers. */
const MI={
  moon:'<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c1.3-3.8 4.2-5.5 7.5-5.5s6.2 1.7 7.5 5.5"/>',
  bell:'<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>',
  filter:'<path d="M4 5h16l-6.2 7.4V19l-3.6-1.8v-4.8z"/>',
  mail:'<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M4 7l8 6 8-6"/>',
  out:'<path d="M10 4.5H6a1.5 1.5 0 0 0-1.5 1.5v12A1.5 1.5 0 0 0 6 19.5h4"/><path d="M15 8l4 4-4 4"/><path d="M9.5 12H19"/>',
  users:'<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c1-3 3.1-4.4 5.5-4.4s4.5 1.4 5.5 4.4"/><path d="M15.5 5.6a3.2 3.2 0 0 1 0 6"/><path d="M17.5 14.9c1.6.6 2.6 1.9 3.2 4.1"/>',
  inbox:'<path d="M3.5 13.5 6 5.5h12l2.5 8V19h-17z"/><path d="M3.5 13.5H9l1 2h4l1-2h5.5"/>',
  report:'<path d="M7 3.5h7.5L19 8v12.5H7z"/><path d="M14.5 3.5V8H19"/><path d="M10 12h6M10 15.5h6"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  star:'<path d="M12 4.5l2.3 4.7 5.2.8-3.8 3.6.9 5.2L12 16.4l-4.6 2.4.9-5.2-3.8-3.6 5.2-.8z"/>',
  building:'<path d="M5 20V6.5L12 3l7 3.5V20"/><path d="M9 20v-4h6v4"/><path d="M9 9.5h.01M15 9.5h.01M9 13h.01M15 13h.01"/>',
};
const mi = n => `<svg class="mi" viewBox="0 0 24 24" aria-hidden="true">${MI[n]}</svg>`;
const ACCT={prefs:{}, unread:0, msgs:0};
async function api(url, method, body){
  const r=await fetch(url,{method:method||'GET',credentials:'same-origin',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
  let j={}; try{ j=await r.json(); }catch(e){}
  if(!r.ok) throw new Error(j.detail||('Something went wrong ('+r.status+')'));
  return j;
}
function smallModal(html){ openModal(html); modal.querySelector('.mbox').classList.add('narrow'); }
const whenIN = iso => iso ? new Date(iso).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'}) : '—';
const dayIN = d => { const [y,m,dd]=String(d).split('-').map(Number); return y?`${dd} ${GMONTHS[m-1]} ${y}`:d; };

function setDark(on, save){
  document.documentElement.dataset.mode = on ? 'dark' : 'light';
  try{ localStorage.setItem('dms.mode', on ? 'dark' : 'light'); }catch(e){}
  const sw=document.getElementById('nav-dark'); if(sw) sw.setAttribute('aria-checked', String(on));
  if(save && ME) api('/api/me/settings','PATCH',{prefs:{dark:on}}).catch(()=>{});
  if(VIEW==='gallery' || VIEW==='market') render();
}

/* ---------- mobile/ app push notifications ----------------------------
   No-ops in a plain browser: window.Capacitor only exists when this same
   page is loaded inside the mobile/ Android/iOS shell (Capacitor injects
   its runtime into the WebView regardless of local or remote content --
   see mobile/capacitor.config.json's server.url). Uses the Firebase
   Messaging plugin (@capacitor-firebase/messaging), not the plain
   @capacitor/push-notifications one -- it converts the iOS APNs token
   into a real FCM token on-device, so app/push.py can send one Firebase
   call that reaches both platforms. Server side: routers/push.py stores
   the token, app/push.py sends to it (News Channel for now). */
let MOBILE_PUSH_TOKEN=null;
async function mobilePushRegister(){
  const cap=window.Capacitor;
  if(!cap || !cap.isNativePlatform || !cap.isNativePlatform()) return;
  try{
    const {FirebaseMessaging}=cap.Plugins;
    let perm=await FirebaseMessaging.checkPermissions();
    if(perm.receive!=='granted') perm=await FirebaseMessaging.requestPermissions();
    if(perm.receive!=='granted') return;
    const {token}=await FirebaseMessaging.getToken();
    MOBILE_PUSH_TOKEN=token;
    await api('/api/push/register','POST',{token, platform: cap.getPlatform()});
    FirebaseMessaging.addListener('tokenReceived', async e=>{   // Firebase can rotate the token later
      MOBILE_PUSH_TOKEN=e.token;
      try{ await api('/api/push/register','POST',{token: e.token, platform: cap.getPlatform()}); }catch(err){}
    });
  }catch(e){ console.warn('push setup failed', e); }
}
async function mobilePushUnregister(){
  if(!MOBILE_PUSH_TOKEN) return;
  try{ await api('/api/push/register','DELETE',{token: MOBILE_PUSH_TOKEN}); }catch(e){}
  MOBILE_PUSH_TOKEN=null;
}

async function initUserMenu(){
  let me=null;
  try{ me=await fetchJSON('/api/auth/me'); }catch(e){ return; }
  if(!me || !me.user) return;                 /* accounts off (local development) */
  const u=me.user, box=document.getElementById('nav-user');
  ME=u;
  drawUserMenu();
  mobilePushRegister();
  try{ const j=await api('/api/me/settings'); ACCT.prefs=j.prefs||{}; if(typeof ACCT.prefs.dark==='boolean') setDark(ACCT.prefs.dark,false); }catch(e){}
  refreshUpdatesBadge();
  setInterval(refreshUpdatesBadge, 15*60*1000);
  if(u.is_admin){
    refreshPending(); refreshMessages();
    setInterval(()=>{ refreshPending(); refreshMessages(); }, 5*60*1000);
  }
  const sf=document.getElementById('save-filter'); if(sf){ sf.hidden=false; sf.onclick=()=>openSavedFilters(true); }
  document.addEventListener('click',e=>{ const menu=document.getElementById('nav-menu'); if(menu && !box.contains(e.target)){ menu.hidden=true; document.getElementById('nav-user-btn').setAttribute('aria-expanded','false'); } });
}
function drawUserMenu(){
  const u=ME, box=document.getElementById('nav-user');
  const initial=(u.name||u.email||'?').trim().charAt(0).toUpperCase();
  const dark=document.documentElement.dataset.mode==='dark';
  box.hidden=false;
  box.innerHTML=`<button type="button" class="nav-user-btn" id="nav-user-btn" aria-haspopup="menu" aria-expanded="false">
      <span class="nav-avatar">${esc(initial)}</span><span class="nav-user-name">${esc(u.name||u.email)}</span><span class="nav-pending" id="nav-pending" hidden></span>
    </button>
    <div class="nav-menu" id="nav-menu" role="menu" hidden>
      <div class="nav-menu-head"><span class="nav-avatar lg">${esc(initial)}</span><div><b>${esc(u.name||'Signed in')}</b><small>${esc(u.email)}${u.is_admin?' · Admin':''}</small></div></div>
      <div class="nav-menu-row" role="menuitemcheckbox" aria-checked="${dark}" id="nav-dark-row">${mi('moon')}<span>Dark mode</span>
        <button type="button" class="switch" id="nav-dark" role="switch" aria-checked="${dark}" aria-label="Dark mode"><i></i></button></div>
      <button type="button" role="menuitem" data-acct="profile">${mi('user')}Profile</button>
      <button type="button" role="menuitem" data-acct="updates">${mi('bell')}Updates <span class="nav-pending" id="nav-updates" hidden></span></button>
      <button type="button" role="menuitem" data-acct="filters">${mi('filter')}My saved filters</button>
      <button type="button" role="menuitem" data-acct="write">${mi('mail')}Write to us</button>
      ${u.is_admin?`<div class="nav-menu-sep">Admin</div>
      <button type="button" role="menuitem" data-acct="users">${mi('users')}Manage users <span class="nav-pending" id="nav-pending-2" hidden></span></button>
      <button type="button" role="menuitem" data-acct="messages">${mi('inbox')}Messages <span class="nav-pending" id="nav-msgs" hidden></span></button>
      <button type="button" role="menuitem" data-acct="logicgates">${mi('filter')}Logic Gates</button>`:''}
      <div class="nav-menu-sep"></div>
      <button type="button" role="menuitem" data-acct="logout">${mi('out')}Log out</button>
    </div>`;
  const btn=document.getElementById('nav-user-btn'), menu=document.getElementById('nav-menu');
  btn.onclick=e=>{ e.stopPropagation(); menu.hidden=!menu.hidden; btn.setAttribute('aria-expanded', String(!menu.hidden)); };
  document.getElementById('nav-dark-row').onclick=e=>{ e.stopPropagation(); setDark(document.documentElement.dataset.mode!=='dark', true); };
  menu.querySelectorAll('[data-acct]').forEach(b=>b.onclick=async ()=>{
    menu.hidden=true;
    const a=b.dataset.acct;
    if(a==='profile') openProfile();
    else if(a==='updates') openUpdates();
    else if(a==='filters') openSavedFilters(false);
    else if(a==='write') openWriteToUs();
    else if(a==='users') openUsers();
    else if(a==='messages') openMessages();
    else if(a==='logicgates') openLogicGates();
    else if(a==='logout'){ await mobilePushUnregister(); try{ await fetch('/api/auth/logout',{method:'POST',credentials:'same-origin'}); }catch(e){} location.href='/login'; }
  });
  badges();
}
function badges(){
  const set=(id,n)=>{ const el=document.getElementById(id); if(el){ el.textContent=n; el.hidden=!n; } };
  set('nav-updates', ACCT.unread); set('nav-msgs', ACCT.msgs);
  const dot=document.getElementById('nav-pending');   /* the avatar badge sums what needs attention */
  if(dot){ const n=(ACCT.pendingUsers||0)+(ACCT.msgs||0)+(ACCT.unread||0); dot.textContent=n; dot.hidden=!n; }
  set('nav-pending-2', ACCT.pendingUsers||0);
}
async function refreshUpdatesBadge(){ try{ const j=await api('/api/me/updates'); ACCT.unread=j.unread; badges(); return j; }catch(e){} }
async function refreshMessages(){ try{ const j=await api('/api/admin/feedback'); ACCT.msgs=j.new; badges(); return j; }catch(e){} }

/* ---------- profile ---------- */
function openProfile(){
  const u=ME;
  smallModal(`<h3>Profile</h3>
    <form class="acct-form" id="pf-name">
      <label for="pf-n">Name</label>
      <div class="acct-inline"><input id="pf-n" maxlength="120" value="${esc(u.name||'')}" autocomplete="name"><button class="btn on" type="submit">Save</button></div>
      <div class="acct-msg" id="pf-name-msg" role="status"></div>
    </form>
    <dl class="acct-dl">
      <div><dt>Email</dt><dd>${esc(u.email)}</dd></div>
      <div><dt>Role</dt><dd>${u.is_admin?'Admin':'Member'}</dd></div>
      <div><dt>Member since</dt><dd>${whenIN(u.approved_at||u.created_at)}</dd></div>
      <div><dt>Last login</dt><dd>${whenIN(u.last_login)}</dd></div>
    </dl>
    <form class="acct-form" id="pf-pass">
      <h4>Change password</h4>
      <label for="pf-cur">Current password</label><input id="pf-cur" type="password" autocomplete="current-password" required>
      <label for="pf-new">New password</label><input id="pf-new" type="password" autocomplete="new-password" minlength="8" required>
      <label for="pf-new2">Repeat new password</label><input id="pf-new2" type="password" autocomplete="new-password" minlength="8" required>
      <button class="btn on" type="submit">Change password</button>
      <div class="acct-msg" id="pf-pass-msg" role="status"></div>
    </form>`);
  const msg=(id,t,ok)=>{ const el=document.getElementById(id); el.textContent=t; el.className='acct-msg '+(ok?'ok':'err'); };
  document.getElementById('pf-name').onsubmit=async e=>{
    e.preventDefault();
    try{ const j=await api('/api/me/profile','PATCH',{name:document.getElementById('pf-n').value}); ME=j.user; drawUserMenu(); msg('pf-name-msg','Saved.',true); }
    catch(err){ msg('pf-name-msg',err.message,false); }
  };
  document.getElementById('pf-pass').onsubmit=async e=>{
    e.preventDefault();
    const cur=document.getElementById('pf-cur').value, nw=document.getElementById('pf-new').value, nw2=document.getElementById('pf-new2').value;
    if(nw!==nw2) return msg('pf-pass-msg','The two new passwords do not match.',false);
    if(nw.length<8) return msg('pf-pass-msg','Use at least 8 characters.',false);
    try{ const j=await api('/api/me/password','POST',{current:cur,new:nw}); e.target.reset(); msg('pf-pass-msg',j.message,true); }
    catch(err){ msg('pf-pass-msg',err.message,false); }
  };
}

/* ---------- updates ---------- */
async function openUpdates(){
  smallModal('<h3>Updates</h3><p class="view-hint">Loading…</p>');
  const j=await refreshUpdatesBadge();
  if(!j){ mbody.innerHTML='<h3>Updates</h3><p class="view-hint">Could not load updates.</p>'; return; }
  const kindIcon={feature:'star',companies:'building',report:'report'};
  const byCode={}; DATA.forEach(d=>byCode[d.code]=d);
  mbody.innerHTML=`<h3>Updates</h3><p class="mp">What's new on the board over the last few weeks${j.seen?`; anything since ${dayIN(j.seen)} is marked new`:''}.</p>
    <ol class="upd-list">${j.items.length?j.items.map(i=>{
      const watch=(i.watch||[]).filter(c=>byCode[c]);
      const action = i.kind==='report' && byCode[i.code] ? `<button class="btn" data-upd-report="${esc(i.code)}">Read report</button>`
        : i.kind==='companies' ? `<button class="btn" data-upd-new="${esc(i.new_since)}">See them</button>`
        : i.view ? `<button class="btn" data-upd-view="${esc(i.view)}">Open</button>` : '';
      return `<li class="upd-item${i.unread?' unread':''}">
        <span class="upd-ic k-${esc(i.kind)}">${mi(kindIcon[i.kind]||'bell')}</span>
        <div class="upd-main"><div class="upd-top"><b>${esc(i.title)}</b>${i.unread?'<span class="upd-new">New</span>':''}</div>
          ${i.body?`<p>${esc(i.body.length>320?i.body.slice(0,320)+'…':i.body)}</p>`:''}
          ${watch.length?`<div class="upd-watch">${mi('star')} On your watchlist: ${watch.map(c=>esc(byCode[c].name)).join(', ')}</div>`:''}
          <div class="upd-foot"><span>${dayIN(i.date)}</span>${action}</div></div>
      </li>`;}).join(''):'<li class="view-hint">Nothing new yet.</li>'}</ol>`;
  mbody.querySelectorAll('[data-upd-report]').forEach(b=>b.onclick=()=>{ closeModal(); openReport(b.dataset.updReport); });
  mbody.querySelectorAll('[data-upd-new]').forEach(b=>b.onclick=()=>{ closeModal(); setView('filters',{nav:'filters-link'}); NEWSINCE=b.dataset.updNew; render(); });
  mbody.querySelectorAll('[data-upd-view]').forEach(b=>b.onclick=()=>{ closeModal(); setView(b.dataset.updView); });
  if(j.unread){ api('/api/me/updates/seen','POST').then(()=>{ ACCT.unread=0; badges(); }).catch(()=>{}); }
}

/* ---------- saved filters ---------- */
const VIEW_NAME={rescal:'Results calendar',overview:'Overview',themes:'Themes',market:'Market',watchlist:'Watchlist',filters:'Screens',gallery:'Screen any Chart',reports:'Reports',method:'How it works'};
function describeState(state){
  const p=new URLSearchParams(state), bits=[];
  bits.push(VIEW_NAME[p.get('v')||'overview']||'Overview');
  if(p.get('tile')) bits.push(TILE_LABEL[p.get('tile')]||p.get('tile'));
  if(p.get('t')){ const ts=p.get('t').split(',').map(n=>THEMES[+n]).filter(Boolean); if(ts.length) bits.push(ts.length<=2?ts.map(shortT).join(', '):ts.length+' themes'); }
  if(p.get('tg')) p.get('tg').split(',').forEach(k=>{ const b=document.querySelector(`.filter-panel [data-tg="${CSS.escape(k)}"], [data-tg="${CSS.escape(k)}"]`); bits.push(b?(b.dataset.label||b.textContent.replace(/\d+\s*$/,'').replace(/^[^\w₹]+/,'').trim()):k); });
  if(p.get('sl')) bits.push(p.get('sl').split(',').length+' slider'+(p.get('sl').split(',').length>1?'s':''));
  if(p.get('q')) bits.push('search "'+p.get('q')+'"');
  if(p.get('new')) bits.push('added '+dayIN(p.get('new')));
  if(p.get('r')) bits.push('report '+p.get('r'));
  if(p.get('sort')){ const k=p.get('sort').split(':')[0]; bits.push('sorted by '+((COLS.find(c=>c.k===k)||{}).l||k)); }
  return bits.join(' · ');
}
function currentState(){ syncURL(); return location.hash.replace(/^#/,''); }
function applySavedFilter(state){
  closeModal();
  try{ history.replaceState(null,'',location.pathname+location.search+'#'+state); }catch(e){}
  BUSY=true; clearFilters(); VIEW='overview'; RP.code=null; applyState(); BUSY=false;
  setView(VIEW,{keep:true});
}
async function openSavedFilters(focusSave){
  const state=currentState();
  smallModal(`<h3>My saved filters</h3>
    <p class="mp">Save the view you're looking at — page, themes, screens, sliders, search and sort — and come back to it in one click. Saved to your account.</p>
    <form class="acct-form sf-save" id="sf-form">
      <label for="sf-name">Save the current view</label>
      <div class="sf-now">${state?esc(describeState(state)):'Nothing picked yet — choose some filters first'}</div>
      <div class="acct-inline"><input id="sf-name" maxlength="80" placeholder="Name, e.g. Defence under ₹1,000 cr" ${state?'':'disabled'}><button class="btn on" type="submit" ${state?'':'disabled'}>${mi('plus')}Save</button></div>
      <div class="acct-msg" id="sf-msg" role="status"></div>
    </form>
    <div id="sf-list"><p class="view-hint">Loading…</p></div>`);
  const list=document.getElementById('sf-list');
  const draw=async()=>{
    let j; try{ j=await api('/api/me/filters'); }catch(e){ list.innerHTML='<p class="view-hint">Could not load your saved filters.</p>'; return; }
    list.innerHTML = j.filters.length ? `<ul class="sf-list">${j.filters.map(f=>`<li data-sf="${f.id}">
        <div class="sf-main"><b>${esc(f.name)}</b><small>${esc(describeState(f.state))}</small></div>
        <div class="sf-acts"><button class="btn on" data-sf-apply="${f.id}">Apply</button><button class="btn" data-sf-rename="${f.id}">Rename</button><button class="btn" data-sf-update="${f.id}" title="Replace it with the view you're looking at now" ${state?'':'disabled'}>Update</button><button class="btn danger" data-sf-del="${f.id}">Delete</button></div>
      </li>`).join('')}</ul>` : '<p class="view-hint">No saved filters yet.</p>';
    const find=id=>j.filters.find(f=>String(f.id)===String(id));
    list.querySelectorAll('[data-sf-apply]').forEach(b=>b.onclick=()=>applySavedFilter(find(b.dataset.sfApply).state));
    list.querySelectorAll('[data-sf-rename]').forEach(b=>b.onclick=async()=>{ const f=find(b.dataset.sfRename); const n=prompt('Rename saved filter', f.name); if(n&&n.trim()){ try{ await api('/api/me/filters/'+f.id,'PATCH',{name:n}); draw(); }catch(e){ alert(e.message); } } });
    list.querySelectorAll('[data-sf-update]').forEach(b=>b.onclick=async()=>{ const f=find(b.dataset.sfUpdate); if(confirm(`Replace "${f.name}" with the view you're looking at now?`)){ try{ await api('/api/me/filters/'+f.id,'PATCH',{state}); draw(); }catch(e){ alert(e.message); } } });
    list.querySelectorAll('[data-sf-del]').forEach(b=>b.onclick=async()=>{ const f=find(b.dataset.sfDel); if(confirm(`Delete "${f.name}"?`)){ try{ await api('/api/me/filters/'+f.id,'DELETE'); draw(); }catch(e){ alert(e.message); } } });
  };
  document.getElementById('sf-form').onsubmit=async e=>{
    e.preventDefault();
    const el=document.getElementById('sf-msg');
    try{ await api('/api/me/filters','POST',{name:document.getElementById('sf-name').value,state}); document.getElementById('sf-name').value=''; el.textContent='Saved.'; el.className='acct-msg ok'; draw(); }
    catch(err){ el.textContent=err.message; el.className='acct-msg err'; }
  };
  if(focusSave && state) document.getElementById('sf-name').focus();
  draw();
}

/* ---------- write to us ---------- */
function openWriteToUs(){
  smallModal(`<h3>Write to us</h3>
    <p class="mp">Spotted a wrong number, want a feature, or have a question? It goes straight to the team.</p>
    <form class="acct-form" id="wt-form">
      <label for="wt-cat">What is it about?</label>
      <select id="wt-cat" class="gal-select"><option value="feedback">Feedback</option><option value="data-error">A data error</option><option value="feature">A feature request</option><option value="question">A question</option><option value="other">Something else</option></select>
      <label for="wt-msg">Message</label>
      <textarea id="wt-msg" rows="6" maxlength="5000" required placeholder="Tell us what you noticed — the company, the number and where you saw it help a lot."></textarea>
      <label class="acct-check"><input type="checkbox" id="wt-page" checked> Include a link to the page I'm on</label>
      <button class="btn on" type="submit">Send</button>
      <div class="acct-msg" id="wt-msg-out" role="status"></div>
    </form>`);
  document.getElementById('wt-msg').focus();
  document.getElementById('wt-form').onsubmit=async e=>{
    e.preventDefault();
    const out=document.getElementById('wt-msg-out'), btn=e.target.querySelector('button[type=submit]');
    btn.disabled=true;
    try{
      syncURL();
      const j=await api('/api/feedback','POST',{category:document.getElementById('wt-cat').value,message:document.getElementById('wt-msg').value,
        page:document.getElementById('wt-page').checked?(location.pathname+location.hash):''});
      e.target.querySelector('textarea').value=''; out.textContent=j.message; out.className='acct-msg ok';
    }catch(err){ out.textContent=err.message; out.className='acct-msg err'; }
    btn.disabled=false;
  };
}
async function openMessages(){
  smallModal('<h3>Messages</h3><p class="view-hint">Loading…</p>');
  const j=await refreshMessages();
  if(!j){ mbody.innerHTML='<h3>Messages</h3><p class="view-hint">Could not load messages.</p>'; return; }
  const draw=()=>{
    mbody.innerHTML=`<h3>Messages</h3><p class="mp">${j.new?`<b>${j.new}</b> new. `:'No new messages. '}Sent from "Write to us" by signed-in users.</p>
      <ul class="msg-list">${j.messages.length?j.messages.map(m=>`<li class="msg-item st-${m.status}">
        <div class="msg-top"><b>${esc(m.name||m.email)}</b><span class="msg-cat">${esc(j.categories[m.category]||m.category)}</span>${m.status==='new'?'<span class="upd-new">New</span>':''}<small>${whenIN(m.created_at)}</small></div>
        <div class="msg-from"><a href="mailto:${esc(m.email)}">${esc(m.email)}</a>${m.page?` · <a href="${esc(m.page)}" target="_blank" rel="noopener">page they were on</a>`:''}</div>
        <p>${esc(m.message)}</p>
        <div class="sf-acts">${m.status!=='done'?`<button class="btn" data-msg="${m.id}" data-st="done">Mark done</button>`:`<button class="btn" data-msg="${m.id}" data-st="new">Reopen</button>`}${m.status==='new'?`<button class="btn" data-msg="${m.id}" data-st="read">Mark read</button>`:''}<button class="btn danger" data-msg-del="${m.id}">Delete</button></div>
      </li>`).join(''):'<li class="view-hint">No messages yet.</li>'}</ul>`;
    mbody.querySelectorAll('[data-msg]').forEach(b=>b.onclick=async()=>{ try{ await api(`/api/admin/feedback/${b.dataset.msg}/${b.dataset.st}`,'POST'); const m=j.messages.find(x=>String(x.id)===b.dataset.msg); m.status=b.dataset.st; j.new=j.messages.filter(x=>x.status==='new').length; ACCT.msgs=j.new; badges(); draw(); }catch(e){ alert(e.message); } });
    mbody.querySelectorAll('[data-msg-del]').forEach(b=>b.onclick=async()=>{ if(!confirm('Delete this message?')) return; try{ await api('/api/admin/feedback/'+b.dataset.msgDel,'DELETE'); j.messages=j.messages.filter(x=>String(x.id)!==b.dataset.msgDel); j.new=j.messages.filter(x=>x.status==='new').length; ACCT.msgs=j.new; badges(); draw(); }catch(e){ alert(e.message); } });
  };
  draw();
}

/* ---------- Alerts: new highs / lows (1D-1Y), IPO-base and base breakouts ----------
   Built after each session by scripts/update_charts.py (rules: app/alerts.py) and
   filtered server-side (/api/alerts) by what each person chose to follow. Choices
   and "seen up to" are saved to the account, or to this browser with accounts off. */
const AL_WINDOWS=['1D','1W','1M','6M','1Y'];
const AL_WLABEL={'1D':'1-day','1W':'1-week','1M':'1-month','6M':'6-month','1Y':'1-year'};
const AL_DEFAULT={highs:['1W','1M','6M','1Y'], lows:['1W','1M','6M','1Y'], ipo:true, vcp:true, deals:true, insiders:true, previews:true, scope:'board', notify:false};
const AL={prefs:null, seen:null, data:null, type:'all'};

function alPrefs(){
  if(AL.prefs) return AL.prefs;
  let p=null;
  if(ME && ACCT.prefs && ACCT.prefs.alerts) p=ACCT.prefs.alerts;
  else { try{ p=JSON.parse(localStorage.getItem('dms.alerts')||'null'); }catch(e){} }
  AL.prefs=Object.assign({}, AL_DEFAULT, p||{});
  AL.seen = (ME && ACCT.prefs) ? (ACCT.prefs.alerts_seen||null) : (()=>{ try{ return localStorage.getItem('dms.alerts.seen'); }catch(e){ return null; } })();
  return AL.prefs;
}
function alSave(){
  const p=AL.prefs;
  if(ME){ ACCT.prefs.alerts=p; api('/api/me/settings','PATCH',{prefs:{alerts:p}}).catch(()=>{}); }
  else { try{ localStorage.setItem('dms.alerts', JSON.stringify(p)); }catch(e){} }
}
function alMarkSeen(date){
  if(!date || AL.seen===date) return;
  AL.seen=date;
  if(ME){ ACCT.prefs.alerts_seen=date; api('/api/me/settings','PATCH',{prefs:{alerts_seen:date}}).catch(()=>{}); }
  else { try{ localStorage.setItem('dms.alerts.seen', date); }catch(e){} }
}
function alQuery(p, sessions){
  const q=new URLSearchParams({highs:p.highs.join(','), lows:p.lows.join(','), ipo:p.ipo?'1':'0', vcp:p.vcp?'1':'0', deals:p.deals?'1':'0', insiders:p.insiders?'1':'0', previews:p.previews===false?'0':'1', scope:p.scope, sessions:String(sessions||5)});
  if(AL.seen) q.set('seen', AL.seen);
  if(p.scope==='watchlist' && WMODE!=='server') q.set('codes',[...WATCH].join(','));
  return '/api/alerts?'+q.toString();
}
async function alRefresh(){
  const p=alPrefs();
  let j; try{ j=await fetchJSON(alQuery(p, 15)); }catch(e){ return null; }
  AL.data=j;
  const badge=document.getElementById('alerts-count');
  if(badge){ badge.textContent=j.new>99?'99+':j.new; badge.hidden=!j.new; }
  return j;
}
async function alertsInit(){
  const btn=document.getElementById('alerts-btn'); if(!btn) return;
  btn.hidden=false;
  btn.onclick=()=>openAlerts();
  wpCheckStatus();   /* kicked off early, not awaited -- usually resolved well before anyone opens the panel */
  try{ await (ACCT.loaded||Promise.resolve()); }catch(e){}
  AL.prefs=null; alPrefs();
  const j=await alRefresh();
  if(j && j.new && AL.prefs.notify && 'Notification' in window && Notification.permission==='granted'){
    const latest=j.sessions[0]; const items=latest?latest.items:[];
    const hi=items.filter(i=>i.type==='high').length, lo=items.filter(i=>i.type==='low').length, bo=items.filter(i=>i.type.endsWith('breakout')).length;
    try{ new Notification('Deep Sweep alerts', {body:`${j.new} new: ${hi} new highs · ${lo} new lows · ${bo} breakouts (close of ${galDay(j.latest)})`, tag:'ds-alerts-'+j.latest}); }catch(e){}
  }
  setInterval(alRefresh, 30*60*1000);
}

const AL_TYPES=[['all','All'],['high','New highs'],['low','New lows'],['ipo_breakout','IPO base breakouts'],['vcp_breakout','Base breakouts'],
  ['deal_buy','Buying clusters'],['deal_sell','Selling clusters'],['insider_buy','Insider buying'],['insider_sell','Insider selling'],
  ['rp_soon','Results due'],['rp_post','Overnight result read'],['rp_out','Results vs preview'],['rp_pead','Earnings drift buy']];
function alLabel(it){
  if(it.type==='ipo_breakout') return `<span class="al-chip al-ipo">&#9650; IPO base breakout</span>`;
  if(it.type==='vcp_breakout') return `<span class="al-chip al-vcp">&#9650; Base breakout</span>`;
  if(it.type==='deal_buy' || it.type==='deal_sell'){
    const buySide=it.type==='deal_buy';
    const cls=buySide?'al-dbuy':'al-dsell', arrow=buySide?'&#9650;':'&#9660;', label=buySide?'Buying cluster':'Selling cluster';
    const wins = it.basis==='clients'
      ? `${buySide?it.buy_clients:it.sell_clients} of ${it.buy_clients+it.sell_clients} institutions · ₹${fmt(it.total_value_cr,1)} cr`
      : `${fmt(it.dominance_pct,0)}% of ₹${fmt(it.total_value_cr,1)} cr`;
    return `<span class="al-chip ${cls}">${arrow} ${label}</span><span class="al-wins">${wins}</span>`;
  }
  if(it.type==='insider_buy' || it.type==='insider_sell'){
    const buySide=it.type==='insider_buy';
    const cls=buySide?'al-dbuy':'al-dsell', arrow=buySide?'&#9650;':'&#9660;', label=buySide?'Insider buying':'Insider selling';
    return `<span class="al-chip ${cls}">${arrow} ${label}</span><span class="al-wins">${it.insiders} insiders in ${it.window_days}d · ₹${fmt(it.total_value_cr,1)} cr</span>`;
  }
  const hi=it.type==='high', top=AL_WLABEL[it.top]||it.top;
  return `<span class="al-chip ${hi?'al-hi':'al-lo'}">${hi?'&#9650;':'&#9660;'} New ${it.since_listing?'since-listing':top} ${hi?'high':'low'}</span>`
    + `<span class="al-wins">${(it.windows||[]).map(w=>`<i>${w}</i>`).join('')}</span>`;
}
/* Institutional deal clusters (app/deal_clusters.py): who is on the dominant side, and a same-day
   filing that might explain it -- offered as a lead, never asserted as the actual reason. */
function alDealRow(it, byCode){
  const d=it.code && byCode[it.code], on=d && WATCH.has(d.code);
  const buySide=it.type==='deal_buy';
  const names=(list)=>(list||[]).slice(0,3).map(x=>`${esc(x.client)} (₹${fmt(x.value_cr,1)} cr)`).join(', ')+((list||[]).length>3?` +${list.length-3} more`:'');
  const ctx=it.context ? `<div class="al-ctx" title="A same-day filing that MIGHT explain this -- not confirmed, check it yourself">Possible context: <b>${esc(it.context.category||'filing')}</b> — ${esc(it.context.summary||'')}${it.context.url?` <a href="${esc(it.context.url)}" target="_blank" rel="noopener">read ↗</a>`:''}</div>` : '';
  return `<li class="al-row">
    <div class="al-main">
      <div class="al-name">${d?`<button type="button" class="al-link" data-al-open="${esc(d.code)}">${esc(d.name)}</button>`:`<b>${esc(it.name)}</b>`}
        <span class="al-sym">${esc(it.symbol||'')}</span>${it.scope==='market'?'<span class="al-mkt" title="Not on your board">market</span>':''}</div>
      <div class="al-what">${alLabel(it)}</div>
      <div class="al-detail">${it.deals} disclosed deal${it.deals===1?'':'s'} · bought ₹${fmt(it.buy_value_cr,1)} cr (${it.buy_clients}) vs sold ₹${fmt(it.sell_value_cr,1)} cr (${it.sell_clients})</div>
      <div class="al-detail">${buySide?'Buyers':'Sellers'}: ${names(buySide?it.top_buyers:it.top_sellers)}</div>
      ${ctx}
    </div>
    <div class="al-side">${it.close!=null?`<b>${galPx(it.close)}</b>${it.chg_pct!=null?`<span class="${it.chg_pct>=0?'up':'dn'}">${it.chg_pct>=0?'+':''}${it.chg_pct.toFixed(2)}%</span>`:''}`:''}
      <div class="al-acts">
        <button type="button" class="btn" data-al-deals="${esc(it.symbol)}">Deals</button>
        ${d?`<button type="button" class="al-star${on?' on':''}" data-al-star="${esc(d.code)}" title="${on?'Remove from':'Add to'} watchlist">${on?'&#9733;':'&#9734;'}</button>`
          :`<a class="btn" href="https://www.screener.in/company/${encodeURIComponent(it.symbol)}/" target="_blank" rel="noopener">screener &#8599;</a>`}
      </div>
    </div>
  </li>`;
}
/* Insider clusters (app/insider_clusters.py): several different insiders on the same side within a
   rolling week, and a same-day filing that might explain it -- same "possible context" framing as
   deal clusters above. */
function alInsiderRow(it, byCode){
  const d=it.code && byCode[it.code], on=d && WATCH.has(d.code);
  const people=(it.people||[]).slice(0,3).map(p=>`${esc(p.name)} (${esc(p.category)}, ₹${fmt(p.value_cr,1)} cr)`).join(', ')
    +((it.people||[]).length>3?` +${it.people.length-3} more`:'');
  const ctx=it.context ? `<div class="al-ctx" title="A same-day filing that MIGHT explain this -- not confirmed, check it yourself">Possible context: <b>${esc(it.context.category||'filing')}</b> — ${esc(it.context.summary||'')}${it.context.url?` <a href="${esc(it.context.url)}" target="_blank" rel="noopener">read ↗</a>`:''}</div>` : '';
  return `<li class="al-row">
    <div class="al-main">
      <div class="al-name">${d?`<button type="button" class="al-link" data-al-open="${esc(d.code)}">${esc(d.name)}</button>`:`<b>${esc(it.name)}</b>`}
        <span class="al-sym">${esc(it.symbol||'')}</span>${it.scope==='market'?'<span class="al-mkt" title="Not on your board">market</span>':''}</div>
      <div class="al-what">${alLabel(it)}</div>
      <div class="al-detail">${people}</div>
      ${ctx}
    </div>
    <div class="al-side">${it.close!=null?`<b>${galPx(it.close)}</b>${it.chg_pct!=null?`<span class="${it.chg_pct>=0?'up':'dn'}">${it.chg_pct>=0?'+':''}${it.chg_pct.toFixed(2)}%</span>`:''}`:''}
      <div class="al-acts">
        <button type="button" class="btn" data-al-insiders="${esc(it.symbol)}">Insider trades</button>
        ${d?`<button type="button" class="al-star${on?' on':''}" data-al-star="${esc(d.code)}" title="${on?'Remove from':'Add to'} watchlist">${on?'&#9733;':'&#9734;'}</button>`
          :`<a class="btn" href="https://www.screener.in/company/${encodeURIComponent(it.symbol)}/" target="_blank" rel="noopener">screener &#8599;</a>`}
      </div>
    </div>
  </li>`;
}
/* Results Preview (app/results_preview.py): a confident call reporting within two days, and how it turned out */
function alPreviewRow(it, byCode){
  const d=it.code && byCode[it.code];
  const pc=v=>v==null?'—':Math.round(v*100)+'%';
  if(it.type==='rp_pead' && it.early) return `<li class="al-row"><div class="al-main">
      <div class="al-name">${d?`<button type="button" class="al-link" data-al-open="${esc(d.code)}">${esc(d.name)}</button>`:`<b>${esc(it.name)}</b>`}<span class="al-sym">${esc(it.symbol||'')}</span></div>
      <div class="al-what"><span class="al-chip al-dbuy">Earnings drift: buy at the open</span><span class="al-wins">${esc(it.quarter)} · profit surprise SUE +${fmt(it.sue,2)} (top fifth)</span></div>
      <div class="al-detail">Filed after the close; the early version buys at the ${esc(rcDayShort(it.session||''))} open and holds 60 sessions.</div></div><div class="al-side"><div class="al-acts"><button type="button" class="btn" data-al-rpv="pead">Strategy</button></div></div></li>`;
  if(it.type==='rp_pead') return `<li class="al-row"><div class="al-main">
      <div class="al-name">${d?`<button type="button" class="al-link" data-al-open="${esc(d.code)}">${esc(d.name)}</button>`:`<b>${esc(it.name)}</b>`}<span class="al-sym">${esc(it.symbol||'')}</span></div>
      <div class="al-what"><span class="al-chip al-dbuy">Earnings drift: buy next open</span><span class="al-wins">${esc(it.quarter)} · profit surprise SUE +${fmt(it.sue,2)} · 3-day move ${it.ear>0?'+':''}${fmt(it.ear,2)}% vs Nifty 500</span></div>
      <div class="al-detail">Top fifth on both: the strategy buys at the next open and holds 60 sessions.</div></div><div class="al-side"><div class="al-acts"><button type="button" class="btn" data-al-rpv="pead">Strategy</button></div></div></li>`;
  if(it.type==='rp_post') return `<li class="al-row"><div class="al-main">
      <div class="al-name">${d?`<button type="button" class="al-link" data-al-open="${esc(d.code)}">${esc(d.name)}</button>`:`<b>${esc(it.name)}</b>`}<span class="al-sym">${esc(it.symbol||'')}</span></div>
      <div class="al-what"><span class="al-chip ${it.tone==='up'?'al-dbuy':'al-dsell'}">${esc(it.verdict)}</span><span class="al-wins">${esc(it.quarter)}: sales ${it.sales_g==null?'—':(it.sales_g>0?'+':'')+fmt(it.sales_g,1)+'%'}, profit ${it.profit_g==null?'—':(it.profit_g>0?'+':'')+fmt(it.profit_g,1)+'%'} YoY</span></div>
      <div class="al-detail">${esc(it.action||'')}</div></div><div class="al-side"><div class="al-acts"><button type="button" class="btn" data-al-rpv="1">Results Preview</button></div></div></li>`;
  const what = it.type==='rp_soon'
    ? `<span class="al-chip al-vcp">Results ${esc(rcDayShort(it.date))}</span><span class="al-wins">profit up ${pc(it.p_profit)} · growth faster ${pc(it.p_accel)}</span>`
    : `<span class="al-chip ${it.hit?'al-dbuy':'al-dsell'}">${it.hit?'✓ Preview right':'✗ Preview wrong'}</span><span class="al-wins">${esc(it.quarter)}: sales ${it.actual_g!=null?(it.actual_g>0?'+':'')+fmt(it.actual_g,1)+'%':'—'} YoY, profit ${it.profit_up?'up':'down'} · called ${pc(it.p_profit)} profit up</span>`;
  return `<li class="al-row"><div class="al-main">
      <div class="al-name">${d?`<button type="button" class="al-link" data-al-open="${esc(d.code)}">${esc(d.name)}</button>`:`<b>${esc(it.name)}</b>`}<span class="al-sym">${esc(it.symbol||'')}</span></div>
      <div class="al-what">${what}</div>
      ${(it.why||[]).length?`<div class="al-detail">${it.why.map(esc).join(' · ')}</div>`:''}
      ${it.react!=null?`<div class="al-detail">Result day: stock ${it.react>0?'up':'down'} ${it.react>0?'+':''}${fmt(it.react,2)}%</div>`:''}
    </div><div class="al-side"><div class="al-acts"><button type="button" class="btn" data-al-rpv="1">Results Preview</button></div></div></li>`;
}
function alRow(it, byCode){
  if(it.type==='rp_soon' || it.type==='rp_out' || it.type==='rp_post' || it.type==='rp_pead') return alPreviewRow(it, byCode);
  if(it.type==='deal_buy' || it.type==='deal_sell') return alDealRow(it, byCode);
  if(it.type==='insider_buy' || it.type==='insider_sell') return alInsiderRow(it, byCode);
  const d=it.code && byCode[it.code], on=d && WATCH.has(d.code);
  const chg=it.chg_pct==null?'':`<span class="${it.chg_pct>=0?'up':'dn'}">${it.chg_pct>=0?'+':''}${it.chg_pct.toFixed(2)}%</span>`;
  const detail = it.type.endsWith('breakout')
    ? `pivot ${galPx(it.pivot)}${it.vol_x?` · ${it.vol_x}× volume`:''}${it.listed?` · listed ${galDay(it.listed)}`:''}`
    : `${it.closed_beyond?'closed':'traded'} ${it.type==='high'?'above':'below'} ${galPx(it.level)}${it.vol_x?` · ${it.vol_x}× volume`:''}`;
  return `<li class="al-row">
    <div class="al-main">
      <div class="al-name">${d?`<button type="button" class="al-link" data-al-open="${esc(d.code)}">${esc(d.name)}</button>`:`<b>${esc(it.name)}</b>`}
        <span class="al-sym">${esc(it.symbol||it.code||'')}</span>${it.scope==='market'?'<span class="al-mkt" title="Not on your board">market</span>':''}</div>
      <div class="al-what">${alLabel(it)}</div>
      <div class="al-detail">${detail}</div>
    </div>
    <div class="al-side"><b>${galPx(it.close)}</b>${chg}
      <div class="al-acts">${d?`<button type="button" class="btn" data-al-chart="${esc(d.code)}">Chart</button><button type="button" class="al-star${on?' on':''}" data-al-star="${esc(d.code)}" title="${on?'Remove from':'Add to'} watchlist">${on?'&#9733;':'&#9734;'}</button>`
        :it.key?`<button type="button" class="btn" data-al-chart="${esc(it.key)}">Chart</button>`
        :`<a class="btn" href="https://www.screener.in/company/${encodeURIComponent(it.symbol)}/" target="_blank" rel="noopener">screener &#8599;</a>`}</div>
    </div>
  </li>`;
}
/* ---------- Desktop notifications (Web Push) ----------
   Standard browser push: works even when Deep Sweep is not the open tab, unlike the "in this tab" browser
   Notification above. One opt-in checkbox in the Alerts settings panel; app/webpush.py delivers, a service
   worker (static/sw.js) shows the OS notification and focuses/opens the dashboard on click. Subscribing
   needs no account -- the subscription belongs to the browser. */
const WP={ready:null, supported:'serviceWorker' in navigator && 'PushManager' in window, serverKey:null, subscribed:false, busy:false};
function wpCheckStatus(){
  if(WP.ready) return WP.ready;
  WP.ready=(async()=>{
    if(!WP.supported) return;
    try{
      const [keyRes, reg] = await Promise.all([
        fetchJSON('/api/webpush/public-key').catch(()=>({key:''})),
        navigator.serviceWorker.getRegistration('/static/sw.js').catch(()=>null),
      ]);
      WP.serverKey=keyRes.key||'';
      const sub = reg ? await reg.pushManager.getSubscription().catch(()=>null) : null;
      WP.subscribed=!!sub;
    }catch(e){ /* leave WP.subscribed as-is; the row explains what it can */ }
  })();
  return WP.ready;
}
function urlB64ToUint8Array(b64){
  const pad='='.repeat((4-b64.length%4)%4);
  const raw=atob((b64+pad).replace(/-/g,'+').replace(/_/g,'/'));
  const out=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++) out[i]=raw.charCodeAt(i);
  return out;
}
function wpRow(){
  if(!WP.supported) return `<label class="al-tg" style="opacity:.55"><input type="checkbox" id="al-desktop-push" disabled>Desktop notifications <span class="al-note-inline">— not supported in this browser</span></label>`;
  if(WP.serverKey===null) return `<label class="al-tg" style="opacity:.55"><input type="checkbox" id="al-desktop-push" disabled>Desktop notifications <span class="al-note-inline">— checking…</span></label>`;
  if(!WP.serverKey) return `<label class="al-tg" style="opacity:.55"><input type="checkbox" id="al-desktop-push" disabled>Desktop notifications <span class="al-note-inline">— not set up on this server yet</span></label>`;
  return `<label class="al-tg${WP.subscribed?' on':''}"><input type="checkbox" id="al-desktop-push" ${WP.subscribed?'checked':''} ${WP.busy?'disabled':''}>Desktop notifications</label>`;
}
/* A timeout so the settings checkbox can never get stuck disabled forever -- a slow/ignored permission
   prompt, a slow network, or (seen in one headless-browser test rig) a service worker that never reports
   itself "ready" should surface as a plain error the visitor can retry, not a frozen control. subscribe()
   itself waits out its service worker's activation per spec, so registration alone is enough here -- no
   explicit `navigator.serviceWorker.ready` wait, which is one more thing that can hang. */
const WP_TIMEOUT_MS=20000;
function wpTimeout(){ return new Promise((_,reject)=>setTimeout(()=>reject(new Error('That took too long — try again.')), WP_TIMEOUT_MS)); }
/* board: 'in' (default) opts this browser into the India Alerts broadcast; 'filings' registers it for the
   signed-in user's filing alerts only (Announcements -> Get notified), without the broadcast. */
async function wpSubscribe(board){
  const work=(async()=>{
    const reg = await navigator.serviceWorker.register('/static/sw.js');
    if(Notification.permission!=='granted'){
      const r=await Notification.requestPermission();
      if(r!=='granted') throw new Error('Notifications are blocked for this site in your browser settings.');
    }
    const sub = await reg.pushManager.subscribe({userVisibleOnly:true, applicationServerKey:urlB64ToUint8Array(WP.serverKey)});
    const r=await fetch('/api/webpush/subscribe',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({subscription:sub.toJSON(), board:board||'in'})});
    if(!r.ok) throw new Error('The server did not accept the subscription.');
  })();
  await Promise.race([work, wpTimeout()]);
}
async function wpUnsubscribe(){
  const work=(async()=>{
    const reg = await navigator.serviceWorker.getRegistration('/static/sw.js');
    const sub = reg && await reg.pushManager.getSubscription();
    if(sub){
      const endpoint=sub.endpoint;
      await sub.unsubscribe().catch(()=>{});
      await fetch('/api/webpush/subscribe',{method:'DELETE',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({endpoint})}).catch(()=>{});
    }
  })();
  await Promise.race([work, wpTimeout()]);
}
/* Binds the desktop-push checkbox each time the settings panel is (re)drawn -- called right after the
   generic `#al-settings input onchange=changed` wiring, whose assignment it deliberately overrides for
   this one control, since subscribing/unsubscribing is async and needs its own error handling. */
function wpWire(afterChange){
  const cb=document.getElementById('al-desktop-push');
  if(!cb || cb.disabled) return;
  cb.onchange=async()=>{
    WP.busy=true; const want=cb.checked; cb.disabled=true;
    try{
      if(want) await wpSubscribe(); else await wpUnsubscribe();
      WP.subscribed=want;
    }catch(e){
      cb.checked=!want;
      alert(e.message||'That did not work — try again, or check the notification permission for this site in your browser settings.');
    }
    WP.busy=false;
    await afterChange();
  };
}

async function openAlerts(showSettings){
  const p=alPrefs();
  openModal('<h3>Alerts</h3><p class="view-hint">Loading…</p>');
  await wpCheckStatus();
  const j=await alRefresh();
  if(!j){ mbody.innerHTML='<h3>Alerts</h3><p class="view-hint">Could not load alerts.</p>'; return; }
  const byCode={}; DATA.forEach(d=>byCode[d.code]=d);
  const seenBefore=AL.seen;
  const draw=()=>{
    const sessions=(AL.data.sessions||[]).map(s=>({date:s.date, items:s.items.filter(i=>AL.type==='all'||i.type===AL.type)}));
    const count=t=>(AL.data.sessions[0]||{items:[]}).items.filter(i=>t==='all'||i.type===t).length;
    const scopeTxt={watchlist:'your watchlist',board:'companies on the board',market:'the board and the whole NSE market'}[p.scope];
    mbody.innerHTML=`<div class="al-head"><h3>Alerts</h3>
        <span class="al-asof">${AL.data.latest?`From the ${galDay(AL.data.latest)} close · ${scopeTxt}`:'No alert data yet'}</span>
        <button type="button" class="btn" id="al-gear" aria-expanded="${!!showSettings}">&#9881; Alert settings</button></div>
      <div class="al-settings" id="al-settings" ${showSettings?'':'hidden'}>
        <div class="al-set-row"><b>New highs</b><div class="al-toggles">${AL_WINDOWS.map(w=>`<label class="al-tg${p.highs.includes(w)?' on':''}"><input type="checkbox" data-al-hi="${w}" ${p.highs.includes(w)?'checked':''}>${w}</label>`).join('')}</div></div>
        <div class="al-set-row"><b>New lows</b><div class="al-toggles">${AL_WINDOWS.map(w=>`<label class="al-tg lo${p.lows.includes(w)?' on':''}"><input type="checkbox" data-al-lo="${w}" ${p.lows.includes(w)?'checked':''}>${w}</label>`).join('')}</div></div>
        <div class="al-set-row"><b>Breakouts</b><div class="al-toggles">
          <label class="al-tg${p.ipo?' on':''}"><input type="checkbox" id="al-ipo" ${p.ipo?'checked':''}>IPO base</label>
          <label class="al-tg${p.vcp?' on':''}"><input type="checkbox" id="al-vcp" ${p.vcp?'checked':''}>Base (VCP)</label></div></div>
        <div class="al-set-row"><b>Institutional deals</b><div class="al-toggles">
          <label class="al-tg${p.deals?' on':''}" title="A stock where several institutions were on the same side (buying or selling) of NSE's disclosed bulk/block deals"><input type="checkbox" id="al-deals" ${p.deals?'checked':''}>Deal clusters</label></div></div>
        <div class="al-set-row"><b>Insider trading</b><div class="al-toggles">
          <label class="al-tg${p.insiders?' on':''}" title="A stock where several different insiders (promoters/directors/KMPs) were on the same side (buying or selling) within a rolling week"><input type="checkbox" id="al-insiders" ${p.insiders?'checked':''}>Insider clusters</label></div></div>
        <div class="al-set-row"><b>Results Preview</b><div class="al-toggles">
          <label class="al-tg${p.previews!==false?' on':''}" title="A confident Results Preview call reporting within two days, and how it turned out once the result is in"><input type="checkbox" id="al-previews" ${p.previews!==false?'checked':''}>Results due / vs preview</label></div></div>
        <div class="al-set-row"><b>Which stocks</b><div class="al-toggles">
          ${[['watchlist','My watchlist'],['board','Board companies'],['market','Whole market']].map(([v,l])=>`<label class="al-tg${p.scope===v?' on':''}"><input type="radio" name="al-scope" value="${v}" ${p.scope===v?'checked':''}>${l}</label>`).join('')}</div></div>
        <p class="al-note">Whole market adds every actively traded NSE/BSE company that is not on the board — the same universe as Screen any Chart. For those: base and IPO base breakouts across all of it, plus 6-month and 1-year highs and lows for the liquid NSE subset. 1D = above yesterday's high / below yesterday's low. Deal clusters and insider clusters always cover the whole NSE market (most flagged names are not on the board), whichever of these three you pick.</p>
        <div class="al-set-row"><b>In this tab</b><div class="al-toggles"><label class="al-tg${p.notify?' on':''}"><input type="checkbox" id="al-notify" ${p.notify?'checked':''}>Browser notification when I open the dashboard and there are new alerts</label></div></div>
        <div class="al-set-row"><b>Desktop</b><div class="al-toggles">${wpRow()}</div></div>
        <p class="al-note">Desktop notifications work even when Deep Sweep isn't the open tab — they arrive as an OS notification, once a day when the alert data refreshes (about 2 AM IST). "In this tab" above only ever fires while you have the dashboard open.</p>
      </div>
      <div class="al-types">${AL_TYPES.map(([k,l])=>`<button type="button" class="al-type${AL.type===k?' on':''}" data-al-type="${k}">${l} <span>${count(k)}</span></button>`).join('')}</div>
      ${sessions.map((s,n)=>`<section class="al-session${n?' earlier':''}">
        <h4>${n===0?'Latest session':'Earlier'} · ${galDay(s.date)} <span>${s.items.length} alert${s.items.length===1?'':'s'}</span>${seenBefore&&s.date>seenBefore?'<span class="upd-new">New</span>':''}</h4>
        ${s.items.length?`<ul class="al-list">${s.items.slice(0, n===0?300:60).map(it=>alRow(it,byCode)).join('')}</ul>${s.items.length>(n===0?300:60)?`<p class="al-note">Showing the first ${n===0?300:60} — narrow the settings to see fewer.</p>`:''}`:'<p class="al-note">Nothing matched your alert settings in this session.</p>'}
      </section>`).join('')}`;
    document.getElementById('al-gear').onclick=()=>{ const el=document.getElementById('al-settings'); el.hidden=!el.hidden; };
    mbody.querySelectorAll('[data-al-type]').forEach(b=>b.onclick=()=>{ AL.type=b.dataset.alType; const open=!document.getElementById('al-settings').hidden; draw(); if(open) document.getElementById('al-settings').hidden=false; });
    const changed=async()=>{
      p.highs=AL_WINDOWS.filter(w=>mbody.querySelector(`[data-al-hi="${w}"]`).checked);
      p.lows=AL_WINDOWS.filter(w=>mbody.querySelector(`[data-al-lo="${w}"]`).checked);
      p.ipo=document.getElementById('al-ipo').checked; p.vcp=document.getElementById('al-vcp').checked;
      p.deals=document.getElementById('al-deals').checked;
      p.insiders=document.getElementById('al-insiders').checked;
      p.previews=document.getElementById('al-previews').checked;
      p.scope=(mbody.querySelector('input[name="al-scope"]:checked')||{}).value||'board';
      const wantNotify=document.getElementById('al-notify').checked;
      if(wantNotify && 'Notification' in window && Notification.permission!=='granted'){
        try{ const r=await Notification.requestPermission(); if(r!=='granted'){ alert('Notifications are blocked for this site in your browser settings.'); } }catch(e){}
      }
      p.notify=wantNotify;
      alSave();
      await alRefresh(); draw(); document.getElementById('al-settings').hidden=false;
    };
    mbody.querySelectorAll('#al-settings input').forEach(i=>i.onchange=changed);
    wpWire(async ()=>{ await alRefresh(); draw(); document.getElementById('al-settings').hidden=false; });   /* overrides the generic wiring above for the desktop-push control(s) specifically */
    mbody.querySelectorAll('[data-al-open]').forEach(b=>b.onclick=()=>{ closeModal(); CURRENT=[byCode[b.dataset.alOpen]]; openDrawer(byCode[b.dataset.alOpen]); });
    mbody.querySelectorAll('[data-al-chart]').forEach(b=>b.onclick=()=>openChart(b.dataset.alChart));
    mbody.querySelectorAll('[data-al-deals]').forEach(b=>b.onclick=()=>{ closeModal(); openDealsFor(b.dataset.alDeals); });
    mbody.querySelectorAll('[data-al-rpv]').forEach(b=>b.onclick=()=>{ closeModal(); if(b.dataset.alRpv==='pead') RPV.tab='pead'; setView('rpreview'); });
    mbody.querySelectorAll('[data-al-insiders]').forEach(b=>b.onclick=()=>{ closeModal(); openInsiderTradesFor(b.dataset.alInsiders); });
    mbody.querySelectorAll('[data-al-star]').forEach(b=>b.onclick=()=>{ togglePin(b.dataset.alStar); const on=WATCH.has(b.dataset.alStar); b.classList.toggle('on',on); b.innerHTML=on?'&#9733;':'&#9734;'; });
  };
  draw();
  if(AL.data.latest){ alMarkSeen(AL.data.latest); const badge=document.getElementById('alerts-count'); if(badge) badge.hidden=true; }
}

async function refreshPending(){
  let j; try{ j=await fetchJSON('/api/admin/users'); }catch(e){ return; }
  ACCT.pendingUsers=j.pending; badges();
  return j;
}
const USER_STATUS={pending:['Waiting for approval','st-pending'], approved:['Approved','st-approved'], rejected:['Rejected','st-rejected'], disabled:['Disabled','st-disabled']};
async function openUsers(){
  openModal('<p class="view-hint">Loading accounts…</p>');
  const j=await refreshPending(); if(!j) return;
  const when=iso=>iso?new Date(iso).toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'}):'—';
  const acts=u=>{
    if(u.is_owner) return '<span class="user-owner" title="Set by ADMIN_EMAIL / AUTH_USERNAME on the server">Main admin · managed in server settings</span>';
    if(u.status==='pending') return `<button class="btn on" data-uact="approve" data-uid="${u.id}">Approve</button><button class="btn" data-uact="reject" data-uid="${u.id}">Reject</button>`;
    if(u.status==='approved') return `${u.is_admin?`<button class="btn" data-uact="remove-admin" data-uid="${u.id}">Remove admin</button>`:`<button class="btn" data-uact="make-admin" data-uid="${u.id}">Make admin</button>`}<button class="btn" data-uact="disable" data-uid="${u.id}">Disable</button>`;
    return `<button class="btn" data-uact="enable" data-uid="${u.id}">${u.status==='rejected'?'Approve':'Enable'}</button><button class="btn danger" data-udel="${u.id}">Delete</button>`;
  };
  mbody.innerHTML=`<h3>Manage users</h3>
    <p class="mp">${j.pending?`<b>${j.pending}</b> ${j.pending===1?'person is':'people are'} waiting for approval. `:'No one is waiting for approval. '}New sign-ups can't log in until you approve them; disabling or rejecting someone logs them out straight away.</p>
    <div class="users-list">${j.users.map(u=>{ const st=USER_STATUS[u.status]||[u.status,'']; return `
      <div class="user-row">
        <span class="nav-avatar lg">${esc((u.name||u.email).charAt(0).toUpperCase())}</span>
        <div class="user-info"><b>${esc(u.name||'—')}${u.is_admin?' <span class="user-admin">Admin</span>':''}</b><small>${esc(u.email)}</small>
          <small>Signed up ${when(u.created_at)}${u.last_login?` · last login ${when(u.last_login)}`:''}</small></div>
        <span class="user-status ${st[1]}">${st[0]}</span>
        <div class="user-acts">${acts(u)}</div>
      </div>`; }).join('')}</div>`;
  mbody.querySelectorAll('[data-uact]').forEach(b=>b.onclick=async ()=>{
    b.disabled=true;
    const r=await fetch(`/api/admin/users/${b.dataset.uid}/${b.dataset.uact}`,{method:'POST',credentials:'same-origin'});
    if(!r.ok){ const d=await r.json().catch(()=>({})); alert(d.detail||'That did not work.'); }
    openUsers();
  });
  mbody.querySelectorAll('[data-udel]').forEach(b=>b.onclick=async ()=>{
    if(!confirm('Delete this account permanently?')) return;
    const r=await fetch(`/api/admin/users/${b.dataset.udel}`,{method:'DELETE',credentials:'same-origin'});
    if(!r.ok){ const d=await r.json().catch(()=>({})); alert(d.detail||'That did not work.'); }
    openUsers();
  });
}
/* ================================================================
   Logic Gates (admin): the numeric thresholds and keyword lists the daily
   auto-screen applies to new companies. Editable here, read by the script
   over /api/meta/logic-gates -- no code change, no deploy, takes effect on
   the next auto-screen run (2 AM, or Run auto-screen now below).
   ================================================================ */
const LG_NUM = [
  ['Quality floor', [['hard_gates','roce_min_pct','ROCE at least','%'], ['hard_gates','roe_min_pct','ROE above','%']]],
  ['Shareholding pattern', [['hard_gates','promoter_min_pct','Promoter holding at least','%'], ['hard_gates','public_max_pct','Public holding at most','%'],
    ['hard_gates','institutional_tier1_min_pct','Tier 1: FII+DII at least','%'], ['hard_gates','shareholders_max_tier1','Shareholders under (Tier 1)',''],
    ['hard_gates','shareholders_max_tier2','Shareholders under (Tier 2)','']]],
  ['Size & obscurity', [['hard_gates','market_cap_min_cr','Market cap at least','₹cr'], ['hard_gates','market_cap_max_tier1_cr','Market cap under (Tier 1)','₹cr'],
    ['hard_gates','market_cap_max_tier2_cr','Market cap under (Tier 2)','₹cr']]],
  ['PE & CWIP (capex)', [['flags','pe_overhang_min','P/E above','x'], ['flags','cwip_overhang_min_pct','+ CWIP at least (overhang)','%'],
    ['flags','cwip_heavy_min_pct','CWIP at least, any P/E (heavy)','%'], ['flags','pe_penalty_min','Score penalty when P/E above','x']]],
  ['Management guidance', [['flags','guidance_over_pct','Flag "guides above"','%']]],
  ['PAT turnaround', [['flags','pat_turnaround_lookback_periods','Loss in any of the last N periods','periods']]],
];
const LG_KEYWORDS = [['import_substitution','Import substitution'], ['leading_maker',"India's leading/largest maker"],
  ['market_share','A stated India market share'], ['sole_maker','Only / one of few Indian makers'], ['first_mover','First / pioneer in India']];

async function openLogicGates(){
  openModal('<p class="view-hint">Loading Logic Gates…</p>');
  let j; try{ j=await fetchJSON('/api/meta/logic-gates'); }catch(e){ mbody.innerHTML='<h3>Logic Gates</h3><p class="view-hint">Could not load the current gates.</p>'; return; }
  const num=(section,key)=>{ const v=(j[section]||{})[key]; return v==null?'':v; };
  const kw=cat=>((j.moat_keywords||{})[cat]||[]).join('\n');
  mbody.innerHTML=`<h3>Logic Gates</h3>
    <p class="mp">What the daily auto-screen requires before a new company is added, and the extra keywords it looks for.
      Read live from here -- no deploy needed. Applied on the next auto-screen run (2 AM IST daily, or <b>Run auto-screen now</b> below).
      ${j.customized?'':'<br><i>Showing the built-in defaults -- nothing has been customised yet.</i>'}</p>
    <form id="lg-form">
      ${LG_NUM.map(([group,fields])=>`<fieldset class="lg-group"><legend>${esc(group)}</legend><div class="lg-grid">
        ${fields.map(([section,key,label,unit])=>`<label class="lg-field"><span>${esc(label)}</span>
          <div class="lg-inline"><input type="number" step="any" min="0" data-lg="${section}.${key}" value="${esc(String(num(section,key)))}">${unit?`<small>${esc(unit)}</small>`:''}</div></label>`).join('')}
      </div></fieldset>`).join('')}
      <fieldset class="lg-group"><legend>Moat -- extra keywords</legend>
        <p class="mp">One phrase per line. Added <i>alongside</i> the board's existing rules for each category (a company only needs to match one).</p>
        <div class="lg-grid">${LG_KEYWORDS.map(([cat,label])=>`<label class="lg-field lg-wide"><span>${esc(label)}</span>
          <textarea data-lgkw="${cat}" rows="3" placeholder="one phrase per line">${esc(kw(cat))}</textarea></label>`).join('')}</div>
      </fieldset>
      <fieldset class="lg-group"><legend>Import substitution -- materials</legend>
        <p class="mp">Named materials India imports heavily. If a company says it makes or supplies one of these, that counts as import-substitution evidence too. One per line.</p>
        <textarea data-lgmat rows="5" placeholder="e.g. specialty chemicals&#10;solar cells&#10;active pharmaceutical ingredients">${esc((j.import_substitution_materials||[]).join('\n'))}</textarea>
      </fieldset>
      <fieldset class="lg-group"><legend>Legacy / PSU brand denylist</legend>
        <p class="mp">Famous old PSU/legacy names, dropped by name before any page is even fetched -- even if they'd otherwise clear a moat, guidance or PAT-turnaround gate. Real company names only (not generic words like "Hindustan" or "Bharat" alone). One per line. Replaces the built-in list entirely, same as materials above.</p>
        <textarea data-lgbrand rows="5" placeholder="e.g. HMT&#10;Scooters India&#10;Andrew Yule">${esc((j.legacy_brand_names||[]).join('\n'))}</textarea>
      </fieldset>
      <div class="lg-actions">
        <button type="submit" class="btn on">Save</button>
        <button type="button" class="btn" id="lg-reset">Reset to defaults</button>
        <button type="button" class="btn" id="lg-run">Run auto-screen now</button>
      </div>
      <div class="acct-msg" id="lg-msg" role="status"></div>
    </form>`;
  document.getElementById('lg-form').onsubmit=async e=>{
    e.preventDefault();
    const body={hard_gates:{}, flags:{}, moat_keywords:{}, import_substitution_materials:[], legacy_brand_names:[]};
    mbody.querySelectorAll('[data-lg]').forEach(inp=>{ const [section,key]=inp.dataset.lg.split('.'); if(inp.value!=='') body[section][key]=+inp.value; });
    mbody.querySelectorAll('[data-lgkw]').forEach(t=>{ body.moat_keywords[t.dataset.lgkw]=t.value.split('\n').map(s=>s.trim()).filter(Boolean); });
    body.import_substitution_materials=mbody.querySelector('[data-lgmat]').value.split('\n').map(s=>s.trim()).filter(Boolean);
    body.legacy_brand_names=mbody.querySelector('[data-lgbrand]').value.split('\n').map(s=>s.trim()).filter(Boolean);
    const msg=document.getElementById('lg-msg'); msg.className='acct-msg'; msg.textContent='Saving…';
    try{ await api('/api/admin/logic-gates','PUT',body); msg.classList.add('ok'); msg.textContent='Saved. Takes effect on the next auto-screen run.'; }
    catch(err){ msg.classList.add('err'); msg.textContent=err.message; }
  };
  document.getElementById('lg-reset').onclick=async()=>{
    if(!confirm('Reset every Logic Gate to its built-in default? This cannot be undone.')) return;
    try{ await api('/api/admin/logic-gates/reset','POST'); openLogicGates(); }catch(err){ alert(err.message); }
  };
  document.getElementById('lg-run').onclick=async()=>{
    const btn=document.getElementById('lg-run'), msg=document.getElementById('lg-msg');
    btn.disabled=true; msg.className='acct-msg'; msg.textContent='Starting the auto-screen run…';
    try{ await api('/api/admin/logic-gates/run-now','POST'); msg.classList.add('ok'); msg.textContent='Queued -- usually takes 15-30 minutes; screens with whatever is saved above.'; }
    catch(err){ msg.classList.add('err'); msg.textContent=err.message; btn.disabled=false; }
  };
}

/* ================================================================
   Research Reports
   One report for every company on the board, composed from its research
   record (business, moat, import substitution, ownership, financials,
   capex and guidance, score, risks, verification), its chart and its
   Market view stage. Nothing is typed up per report, so a company that
   joins the board -- including the daily auto-screen's -- has a report the
   moment it arrives, and every report moves with the daily data refresh.
   ================================================================ */
const RP={code:null, q:'', theme:'', kind:'', sort:'score', list:[], built:false};
const RP_KIND={deep:'Deep dive', research:'Research note', screen:'Screening note', triage:'Triage note', auto:'Auto-screened'};
const rpKind = d => d.screen==='auto' ? 'auto' : /deep/i.test(d.depth||'') ? 'deep'
  : /triage/i.test(d.depth||'')||d.screen==='v4-triage' ? 'triage' : /screening/i.test(d.depth||'')||d.screen==='v3-screen' ? 'screen' : 'research';
const RP_SORTS={
  score:{l:'Sort: highest score', f:(a,b)=>(nz(b.final_score)??-1)-(nz(a.final_score)??-1)},
  newest:{l:'Sort: newest on the board', f:(a,b)=>String(b.added_on||'').localeCompare(String(a.added_on||''))||(nz(b.final_score)??-1)-(nz(a.final_score)??-1)},
  name:{l:'Sort: company name', f:(a,b)=>String(a.name).localeCompare(String(b.name))},
  mcap:{l:'Sort: smallest market cap', f:(a,b)=>(nz(a.market_cap_cr)??1e12)-(nz(b.market_cap_cr)??1e12)},
};
const rpDate = iso => iso && /^\d{4}-\d\d-\d\d/.test(iso) ? galDay(iso.slice(0,10)) : (iso||'—');
/* the first sentence or two of a research note, for summaries */
function rpLead(s, max){
  s=String(s||'').trim(); if(!s) return '';
  /* no lookbehind: it is a SyntaxError on Safari < 16.4, which kills the whole script */
  const parts=s.replace(/([.!?])\s+(?=[A-Z₹(“"])/g,'$1\u0001').split('\u0001');
  let out=parts[0];
  if(out.length<90 && parts[1]) out+=' '+parts[1];
  max=max||260;
  return out.length>max ? out.slice(0,max).replace(/\s+\S*$/,'')+'…' : out;
}
const rpPct = v => nz(v)===null ? '—' : fmt(v)+'%';
const rpChg = v => nz(v)===null ? '' : ` <span class="${v>0?'up':v<0?'dn':'nd'}">(${v>0?'+':''}${fmt(v,2)} pts, 1y)</span>`;
const rpSearchText = d => d._rp || (d._rp=[d.name,d.code,d.nse_code,d.bse_code,d.theme,d.sector,d.industry,d.business,d.moat_note,
  d.import_substitution,d.risk_note,d.why_obscure].filter(Boolean).join(' ').toLowerCase());

function openReports(){
  if(!DR.index){
    if(!RP.code) document.getElementById('rpgrid').innerHTML='<p class="view-hint">Loading reports…</p>';
    drLoadIndex().then(()=>{ if(VIEW==='reports') openReports(); });
    return;
  }
  if(!RP.built) rpBuildControls();
  if(RP.code && DATA.some(d=>d.code===RP.code)) rpRenderDoc(RP.code);
  else { RP.code=null; rpRenderLib(); }
}
function openReport(code){
  if(RP.code!==code){ DR.period=null; DR.tab='deep'; }
  RP.code=code;
  closeDrawer(); closeModal();
  setView('reports',{nav:'reports-link', keep:true});
  window.scrollTo({top:0});
}
function rpBuildControls(){
  RP.built=true;
  const th=document.getElementById('rptheme'), kd=document.getElementById('rpkind'), so=document.getElementById('rpsort'), q=document.getElementById('rpq');
  th.innerHTML='<option value="">All themes</option>'+THEMES.map(t=>`<option value="${esc(t)}">${esc(shortT(t))} (${DATA.filter(d=>base(d)===t).length})</option>`).join('');
  const kinds=Object.keys(RP_KIND).filter(k=>DATA.some(d=>rpKind(d)===k));
  const nDeep=DATA.filter(d=>DR.index&&DR.index[d.code]).length;
  kd.innerHTML='<option value="">All report types</option>'+(nDeep?`<option value="deep">Deep-dive available (${nDeep})</option>`:'')+kinds.map(k=>`<option value="${k}">${RP_KIND[k]} (${DATA.filter(d=>rpKind(d)===k).length})</option>`).join('');
  so.innerHTML=Object.entries(RP_SORTS).map(([k,v])=>`<option value="${k}">${v.l}</option>`).join('');
  let timer=null;
  q.oninput=()=>{ clearTimeout(timer); timer=setTimeout(()=>{ RP.q=q.value.trim().toLowerCase(); rpRenderLib(); },140); };
  th.onchange=()=>{ RP.theme=th.value; rpRenderLib(); };
  kd.onchange=()=>{ RP.kind=kd.value; rpRenderLib(); };
  so.onchange=()=>{ RP.sort=so.value; rpRenderLib(); };
  document.getElementById('rpclear').onclick=()=>{ q.value=''; th.value=''; kd.value=''; so.value='score'; RP.q=''; RP.theme=''; RP.kind=''; RP.sort='score'; rpRenderLib(); };
  document.getElementById('rpgrid').onclick=e=>{
    const pin=e.target.closest('[data-rppin]');
    if(pin){ e.stopPropagation(); togglePin(pin.dataset.rppin); rpRenderLib(); return; }
    const card=e.target.closest('[data-rp]'); if(card) openReport(card.dataset.rp);
  };
  document.getElementById('rpgrid').onkeydown=e=>{
    const card=e.target.closest('[data-rp]'); if(card && (e.key==='Enter'||e.key===' ')){ e.preventDefault(); openReport(card.dataset.rp); }
  };
}
function rpFiltered(){
  const terms=RP.q ? RP.q.split(/\s+/).filter(Boolean) : [];
  return DATA.filter(d=>(!RP.theme||base(d)===RP.theme) && (!RP.kind||(RP.kind==='deep'?!!(DR.index&&DR.index[d.code]):rpKind(d)===RP.kind)) && terms.every(t=>rpSearchText(d).includes(t)))
             .sort(RP_SORTS[RP.sort].f);
}
function rpCard(d){
  const k=rpKind(d), on=WATCH.has(d.code);
  const tags=[`<span class="rp-tag rp-k-${k}">${RP_KIND[k]}</span>`];
  const deep=DR.index&&DR.index[d.code];
  if(deep) tags.unshift(`<span class="rp-tag rp-deep" title="Quarterly deep-dive report, updated ${esc((deep.generated_at||'').slice(0,10))}">Deep dive · ${esc(deep.period_label)}</span>`);
  if(d.import_sub_verdict) tags.push(`<span class="rp-tag rp-v-${esc(d.import_sub_verdict)}">Import sub: ${esc(d.import_sub_verdict)}</span>`);
  if(d.claim_grade) tags.push(`<span class="rp-tag ${CG[d.claim_grade]||'cg-none'}">Claim: ${esc(d.claim_grade)}</span>`);
  if(ASME_BY_CODE[d.code]) tags.push('<span class="rp-tag rp-asme">ASME</span>');
  return `<article class="rp-card" data-rp="${esc(d.code)}" tabindex="0" aria-label="Research report: ${esc(d.name)}">
    <div class="rp-card-top"><span class="theme-ic">${themeIcon(base(d))}</span><span class="rp-card-theme">${esc(shortT(base(d)))}</span>
      <button type="button" class="rp-pin${on?' on':''}" data-rppin="${esc(d.code)}" title="${on?'Remove from':'Add to'} watchlist">${on?'★':'☆'}</button></div>
    <h3>${esc(d.name)}</h3>
    <div class="rp-card-sub">${esc(d.code)}${d.industry?' · '+esc(d.industry):''} · ₹${fmtI(d.market_cap_cr)} cr</div>
    <p class="rp-card-thesis">${esc(rpLead(d.moat_note||d.business,170))}</p>
    <div class="rp-tags">${tags.join('')}</div>
    <div class="rp-card-foot"><span class="rp-card-score"><b>${d.final_score==null?'—':fmt(d.final_score)}</b>/100</span><span class="rp-read">Read report ›</span></div>
  </article>`;
}
function rpRenderLib(){
  document.getElementById('rp-lib').hidden=false;
  document.getElementById('rp-doc').hidden=true;
  document.getElementById('reports-heading').hidden=false;
  const rows=rpFiltered(); RP.list=rows;
  document.getElementById('rpcount').textContent = rows.length===DATA.length
    ? `${DATA.length} research reports — one for every company on the board`
    : `${rows.length} of ${DATA.length} reports`;
  const note=document.getElementById('rp-note');
  if(note){ const n=DATA.filter(d=>d.added_on && d.added_on===META.build_new).length; note.textContent = n ? `${n} new report${n>1?'s':''} ${galDay(META.build_new)}` : ''; }
  document.getElementById('rpgrid').innerHTML = rows.length ? rows.map(rpCard).join('')
    : '<p class="view-hint">No report matches. Clear the search or pick another theme.</p>';
  syncURL();
}

/* ---------- one report ---------- */
function rpScoreRing(v){
  const pct=nz(v)===null?0:Math.max(0,Math.min(100,v)), r=34, c=2*Math.PI*r;
  return `<svg class="rp-ring" viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="${r}" class="rp-ring-bg"/>
    <circle cx="42" cy="42" r="${r}" class="rp-ring-fg" stroke-dasharray="${(c*pct/100).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 42 42)"/>
    <text x="42" y="46" text-anchor="middle" class="rp-ring-tx">${nz(v)===null?'—':fmt(v)}</text></svg>`;
}
function rpPatChart(d){
  const p=(d.pat_periods||[]).filter(x=>Array.isArray(x)&&nz(x[1])!==null);
  if(p.length<2) return '';
  const W=560,H=190,padB=34,padT=18, vals=p.map(x=>+x[1]), mx=Math.max(0,...vals), mn=Math.min(0,...vals), span=(mx-mn)||1;
  const y=v=>padT+(mx-v)/span*(H-padT-padB), step=W/p.length, bw=Math.min(46,step*0.6);
  let s=`<svg viewBox="0 0 ${W} ${H}" class="rp-pat" role="img" aria-label="Net profit by period"><line x1="0" x2="${W}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" class="rp-pat-zero"/>`;
  p.forEach(([lab,v],i)=>{
    const x=i*step+step/2, y0=y(0), yv=y(v), top=Math.min(y0,yv), h=Math.max(1,Math.abs(yv-y0));
    s+=`<rect x="${(x-bw/2).toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="3" class="rp-pat-bar ${v<0?'neg':''}"/>`
     +`<text x="${x.toFixed(1)}" y="${(v<0?yv+12:yv-5).toFixed(1)}" text-anchor="middle" class="rp-pat-v">${(+v).toLocaleString('en-IN',{maximumFractionDigits:1})}</text>`
     +`<text x="${x.toFixed(1)}" y="${H-10}" text-anchor="middle" class="rp-pat-l">${esc(String(lab))}</text>`;
  });
  return s+'</svg>';
}
function rpOwnership(d){
  const parts=[['Promoter',d.promoter_pct,'o-pro'],['FII',d.fii_pct,'o-fii'],['DII',d.dii_pct,'o-dii'],['Public',d.public_pct,'o-pub']].filter(x=>nz(x[1])!==null&&x[1]>0);
  const total=parts.reduce((a,x)=>a+(+x[1]),0)||1;
  return `<div class="rp-own-bar">${parts.map(([l,v,c])=>`<span class="${c}" style="width:${(v/total*100).toFixed(2)}%" title="${l} ${fmt(v,2)}%"></span>`).join('')}</div>
    <ul class="rp-own-list">${parts.map(([l,v,c])=>`<li><i class="${c}"></i>${l}<b>${fmt(v,2)}%</b></li>`).join('')}</ul>`;
}
function rpRow(k,v){ return v===''||v==null ? '' : `<tr><th>${k}</th><td>${v}</td></tr>`; }
function rpBlock(n,title,body,cls){ return body ? `<section class="rp-block ${cls||''}"><h2><span class="rp-n">${n}</span>${title}</h2>${body}</section>` : ''; }
function rpPara(s){ return s ? `<p>${esc(s)}</p>` : ''; }

function rpTakeaways(d){
  const out=[];
  if(d.moat_note) out.push(['Moat', rpLead(d.moat_note,230)]);
  if(d.import_substitution && !/^none found/i.test(d.import_substitution))
    out.push(['Import substitution', (d.import_sub_verdict?`${d.import_sub_verdict[0].toUpperCase()+d.import_sub_verdict.slice(1)} — `:'')+rpLead(d.import_substitution,200)]);
  const fin=[nz(d.roce_pct)!==null?`ROCE ${fmt(d.roce_pct)}%`:'', nz(d.roe_pct)!==null?`ROE ${fmt(d.roe_pct)}%`:'', nz(d.opm_pct)!==null?`operating margin ${fmt(d.opm_pct)}%`:'',
    nz(d.sales_growth_3y_pct)!==null?`3-year sales growth ${fmt(d.sales_growth_3y_pct,0)}%`:'', nz(d.pe)!==null?`P/E ${fmt(d.pe)}`:''].filter(Boolean);
  if(fin.length) out.push(['Numbers', fin.join(' · ')]);
  const inst=(nz(d.fii_pct)||0)+(nz(d.dii_pct)||0);
  out.push(['Ownership', `Promoter ${rpPct(d.promoter_pct)}, institutions ${fmt(inst,2)}%, ${fmtI(d.num_shareholders)} shareholders — Tier ${d.tier||'—'}`]);
  if(d.risk_note) out.push(['Main risk', rpLead(d.risk_note,220)]);
  const st=BP.data && BP.data.stocks && BP.data.stocks[d.code];
  if(st && st.stage){ const x=BP_STAGES.find(s=>s.k===st.stage); if(x) out.push(['Chart', `Market view stage: ${x.label}${st.rs!=null?` · RS rating ${st.rs}`:''}${st.mood?` · ${st.mood}`:''}`]); }
  return `<ul class="rp-take">${out.map(([k,v])=>`<li><b>${k}</b><span>${esc(v)}</span></li>`).join('')}</ul>`;
}

function rpRenderDoc(code){
  const d=DATA.find(x=>x.code===code); if(!d){ RP.code=null; return rpRenderLib(); }
  if(DR.tab!=='board' && DR.index && DR.index[code]) return drOpen(d);
  document.getElementById('rp-lib').hidden=true;
  document.getElementById('reports-heading').hidden=true;
  const doc=document.getElementById('rp-doc'); doc.hidden=false;
  const list=RP.list.length && RP.list.includes(d) ? RP.list : [...DATA].sort(RP_SORTS.score.f);
  const i=list.indexOf(d), prev=list[i-1], next=list[i+1];
  const k=rpKind(d), scr=SCREENS[d.screen]||{lab:d.screen||'',full:''}, on=WATCH.has(d.code);
  const inst=(nz(d.fii_pct)||0)+(nz(d.dii_pct)||0);
  const asme=ASME_BY_CODE[d.code];
  const warns=(d.warnings||[]).filter(Boolean), pen=(d.penalty_detail||[]).filter(Boolean), gates=(d.gate_failures||[]).filter(Boolean);
  const exch=[d.nse_code&&!/^\d+$/.test(d.nse_code)?`NSE: ${esc(d.nse_code)}`:'', d.bse_code?`BSE: ${esc(d.bse_code)}`:''].filter(Boolean).join(' · ') || esc(d.code);
  const kpi=(l,v,sub)=>`<div class="rp-kpi"><span>${l}</span><b>${v}</b>${sub?`<small>${sub}</small>`:''}</div>`;
  const quals=(d.qualifies_as||[]).filter(Boolean);

  const fins = [
    rpRow('ROCE', rpPct(d.roce_pct)), rpRow('ROE', rpPct(d.roe_pct)), rpRow('Operating margin', nz(d.opm_pct)===null?'':rpPct(d.opm_pct)),
    rpRow('Sales growth, 3 years', nz(d.sales_growth_3y_pct)===null?'':fmt(d.sales_growth_3y_pct,0)+'% a year'),
    rpRow('Profit growth, 3 years', nz(d.profit_growth_3y_pct)===null?'':fmt(d.profit_growth_3y_pct,0)+'% a year'),
    rpRow('Debt / equity', nz(d.debt_equity)===null?'':fmt(d.debt_equity,2)), rpRow('P/E', fmt(d.pe)),
  ].join('');
  const pat=rpPatChart(d);
  const capex = [
    rpRow('Capital work in progress', nz(d.cwip_cr)===null?'':`₹${fmtI(d.cwip_cr)} cr${nz(d.cwip_prev_cr)!==null?` (a year earlier ₹${fmtI(d.cwip_prev_cr)} cr)`:''}`),
    rpRow('Net block', nz(d.net_block_cr)===null?'':`₹${fmtI(d.net_block_cr)} cr`),
    rpRow('CWIP / net block', nz(d.cwip_pct_net_block)===null?'':fmt(d.cwip_pct_net_block,1)+'%'),
    rpRow('Guided growth', nz(d.guidance_pct)===null?'':fmt(d.guidance_pct,0)+'%'),
  ].join('');
  const flags=[d.capex_overhang&&'High P/E with heavy CWIP', d.capex_heavy&&'CWIP ≥ 25% of net block', d.guidance_over15&&'Management guides above 15%', d.pat_turnaround&&'Profit turned positive', d.capacity_util_flag&&'Capacity utilisation ramping up', d.product_pivot_flag&&'Product-mix pivot'].filter(Boolean);

  doc.innerHTML=`
  <div class="rp-toolbar">
    <button type="button" class="theme-back" id="rp-back">‹ All reports</button>
    <span class="rp-pos">${i>=0?`${i+1} of ${list.length}`:''}</span>
    <span class="rp-tools">
      <button type="button" class="btn" id="rp-prev" ${prev?'':'disabled'} title="${prev?esc(prev.name):''}">‹ Previous</button>
      <button type="button" class="btn" id="rp-next" ${next?'':'disabled'} title="${next?esc(next.name):''}">Next ›</button>
      <button type="button" class="btn" id="rp-pin">${on?'★ In watchlist':'☆ Watchlist'}</button>
      <button type="button" class="btn" id="rp-card">Scorecard</button>
      <button type="button" class="btn rp-print" id="rp-print">Print / save PDF</button>
    </span>
  </div>

  ${DR.index&&DR.index[d.code]?`<div class="dr-tabs" role="tablist"><button type="button" role="tab" id="dr-deep" aria-selected="false">Deep-dive report · ${esc(DR.index[d.code].period_label)}</button><button type="button" role="tab" class="on" aria-selected="true">Board research summary</button></div>`:''}
  <header class="rp-cover">
    <div class="rp-cover-main">
      <span class="rp-eyebrow">RESEARCH REPORT · ${esc(shortT(base(d)).toUpperCase())}</span>
      <h1>${esc(d.name)}</h1>
      <div class="rp-cover-sub">${exch}${d.industry?' · '+esc(d.industry):d.sector?' · '+esc(d.sector):''}${d.cap_tier?' · '+esc(d.cap_tier)+'-cap':''}</div>
      <div class="rp-cover-meta">
        <span class="rp-tag rp-k-${k}">${RP_KIND[k]}</span>
        <span class="badge ${scr.cls||''}" title="${esc(scr.full||'')}">${esc(scr.lab||'')}</span>
        ${d.claim_grade?`<span class="cg ${CG[d.claim_grade]||'cg-none'}">claim: ${esc(d.claim_grade)}</span>`:''}
        ${d.verified?`<span class="rp-tag rp-ver-${esc(d.verified)}">verification: ${esc(d.verified)}</span>`:''}
        ${asme?'<span class="rp-tag rp-asme">ASME certified</span>':''}
        <span class="rp-dateline">On the board since ${rpDate(d.added_on)}</span>
      </div>
    </div>
    <div class="rp-cover-score">${rpScoreRing(d.final_score)}<span>${d.rubric==='v4'?'Score (v4 rubric)':'Composite score'}</span>
      <small>${d.rank?`Rank ${d.rank} of ${DATA.filter(x=>x.rank).length}`:d.screen==='auto'?'Auto-screen score':'Unranked'} · Tier ${d.tier||'—'}</small></div>
  </header>

  <div class="rp-kpis">
    ${kpi('Price', d.price?'₹'+fmtI(d.price):'—')}
    ${kpi('Market cap', '₹'+fmtI(d.market_cap_cr)+' cr')}
    ${kpi('P/E', fmt(d.pe))}
    ${kpi('ROCE', rpPct(d.roce_pct))}
    ${kpi('ROE', rpPct(d.roe_pct))}
    ${kpi('Promoter', rpPct(d.promoter_pct))}
    ${kpi('FII + DII', (nz(d.fii_pct)===null&&nz(d.dii_pct)===null)?'—':fmt(inst,2)+'%')}
    ${kpi('Shareholders', fmtI(d.num_shareholders))}
  </div>

  ${d.screen==='auto'?`<div class="rp-callout">This company was added by the daily auto-screen: it passes the board's gates and states a moat in its own words. The numbers are screener.in's and nobody has researched it by hand yet — read this report as a lead, not a verdict.</div>`:''}
  ${d.triage_verdict?`<div class="rp-callout warn"><b>Triage verdict:</b> ${esc(d.triage_verdict)}</div>`:''}

  <section class="rp-block rp-summary"><h2>Key takeaways</h2>${rpTakeaways(d)}</section>

  <div class="rp-cols">
    <div class="rp-main">
      ${rpBlock(1,'Business', rpPara(d.business) + (d.theme_detail&&d.theme_detail!==d.theme?`<p class="rp-muted">${esc(d.theme_detail)}</p>`:''))}
      ${rpBlock(2,'Moat and competitive position',
        rpPara(d.moat_note)
        + (d.pricing_power_note?`<h3>Pricing power</h3>${rpPara(d.pricing_power_note)}`:'')
        + (quals.length?`<div class="rp-quals">${quals.map(q=>`<span>${esc(q)}</span>`).join('')}</div>`:''))}
      ${rpBlock(3,'Import substitution',
        (d.import_sub_verdict?`<p class="rp-verdict rp-v-${esc(d.import_sub_verdict)}">Verdict: <b>${esc(d.import_sub_verdict)}</b></p>`:'') + rpPara(d.import_substitution))}
      ${rpBlock(4,'Why the market overlooks it', rpPara(d.why_obscure) + (d.liquidity_note?`<h3>Liquidity</h3>${rpPara(d.liquidity_note)}`:''))}
      ${rpBlock(5,'Financials and earnings trend',
        `<table class="rp-table">${fins}</table>`
        + (pat?`<h3>Net profit by period (₹ cr)</h3><div class="rp-pat-wrap">${pat}</div>${d.period_type?`<p class="rp-muted">${esc(d.period_type)}</p>`:''}`:'')
        + (d.pat_turn_note?rpPara(d.pat_turn_note):''))}
      ${rpBlock(6,'Capex and guidance',
        (capex?`<table class="rp-table">${capex}</table>`:'')
        + (flags.length?`<div class="rp-quals">${flags.map(f=>`<span>${f}</span>`).join('')}</div>`:'')
        + (d.cwip_note?rpPara(d.cwip_note):'')
        + (d.guidance_quote?`<blockquote class="rp-quote">“${esc(d.guidance_quote)}”${d.guidance_source?`<cite>${esc(d.guidance_source)}</cite>`:''}</blockquote>`:'')
        + (!capex&&!d.cwip_note&&!d.guidance_quote?'<p class="rp-muted">The capex and guidance pass has not been run for this company yet.</p>':''))}
      <section class="rp-block"><h2><span class="rp-n">7</span>Price action</h2>
        <div class="rp-chart" id="rp-chart"><p class="view-hint">Loading chart…</p></div>
        <div class="rp-stage" id="rp-stage"></div>
      </section>
      ${rpBlock(8,'Risks and red flags',
        rpPara(d.risk_note)
        + (warns.length?`<ul class="rp-warns">${warns.map(w=>`<li>${esc(w)}</li>`).join('')}</ul>`:'')
        + (gates.length?`<h3>Board gates it does not clear</h3><ul class="rp-warns">${gates.map(g=>`<li>${esc(g)}</li>`).join('')}</ul>`:''), 'rp-risk')}
      ${rpBlock(9,'Verification and sources',
        (d.verified?`<p class="rp-verdict rp-ver-${esc(d.verified)}">Verification: <b>${esc(d.verified)}</b></p>`:'')
        + rpPara(d.verify_comment) + (d.data_note?`<p class="rp-muted">${esc(d.data_note)}</p>`:'')
        + ((d.evidence_sources||[]).length?`<p>Evidence: ${(d.evidence_sources||[]).map(u=>`<a class="lnk" href="${esc(u)}" target="_blank" rel="noopener">${/\.pdf/i.test(u)?'annual report':'screener.in profile'} ↗</a>`).join(' ')}</p>`:'')
        + (!d.verified&&!d.verify_comment&&!d.data_note&&!(d.evidence_sources||[]).length?'<p class="rp-muted">No separate verification pass is recorded for this company.</p>':''))}
    </div>

    <aside class="rp-side">
      <section class="rp-block"><h2>Scorecard</h2>
        ${pillarsFor(d).map(([l,key,mx])=>{ const v=nz(d[key]); return `<div class="rp-pill"><span>${l}</span><b>${v===null?'—':fmt(v)}<small>/${mx}</small></b><i><em style="width:${v===null?0:Math.max(0,Math.min(100,v/mx*100)).toFixed(1)}%"></em></i></div>`; }).join('')}
        <table class="rp-table rp-mini">
          ${rpRow('Raw score', fmt(d.score))}${rpRow('Confidence-adjusted', nz(d.adj_score)===null?'':fmt(d.adj_score))}
          ${rpRow('Risk penalty', nz(d.risk_penalty)===null?'':'−'+fmt(d.risk_penalty))}${rpRow('Final', `<b>${fmt(d.final_score)}</b>`)}
          ${rpRow('Data completeness', nz(d.completeness)===null?'':d.completeness+'%')}
        </table>
        ${pen.length?`<ul class="rp-pen">${pen.map(p=>`<li>${esc(p)}</li>`).join('')}</ul>`:''}
        ${d.score_rationale?`<p class="rp-muted">${esc(d.score_rationale)}</p>`:''}
      </section>
      <section class="rp-block"><h2>Ownership</h2>
        ${rpOwnership(d)}
        <table class="rp-table rp-mini">
          ${rpRow('Promoter', rpPct(d.promoter_pct)+rpChg(d.promoter_chg_1y_pct))}
          ${rpRow('FII', rpPct(d.fii_pct)+rpChg(d.fii_chg_1y_pct))}
          ${rpRow('DII', rpPct(d.dii_pct))}
          ${rpRow('Promoter pledge', nz(d.promoter_pledge_pct)===null?'':fmt(d.promoter_pledge_pct,2)+'%')}
          ${rpRow('Shareholders', fmtI(d.num_shareholders))}
        </table>
      </section>
      ${asme?`<section class="rp-block"><h2>ASME certificates</h2><table class="asme-certs-table rp-table rp-mini"><thead><tr><th>Type</th><th>First</th><th>Latest</th></tr></thead><tbody>${asmeCertRows(asme)}</tbody></table></section>`:''}
      <section class="rp-block rp-links"><h2>Go deeper</h2>
        <a class="lnk" href="${scrURL(d)}" target="_blank" rel="noopener">screener.in ↗</a>
        <a class="lnk" href="${scrURL(d)}#documents" target="_blank" rel="noopener">Annual reports &amp; filings ↗</a>
        ${exURL(d)?`<a class="lnk" href="${exURL(d)}" target="_blank" rel="noopener">${d.nse_code&&!/^\d+$/.test(d.nse_code)?'NSE':'BSE'} quote ↗</a>`:''}
        <a class="lnk" href="https://www.google.com/search?q=${encodeURIComponent(d.name+' India company news')}" target="_blank" rel="noopener">News ↗</a>
        <button type="button" class="lnk" id="rp-chart-open">Full chart</button>
      </section>
    </aside>
  </div>

  <footer class="rp-foot">
    Compiled automatically from this dashboard's research record for ${esc(d.name)} (numbers refreshed daily from screener.in; prices from the NSE / BSE end-of-day files).
    Report generated ${galDay(new Date().toISOString().slice(0,10))}. For research only — not investment advice.
  </footer>`;

  document.getElementById('rp-back').onclick=()=>{ RP.code=null; rpRenderLib(); window.scrollTo({top:0}); };
  const ddeep=document.getElementById('dr-deep');
  if(ddeep) ddeep.onclick=()=>{ DR.tab='deep'; rpRenderDoc(d.code); window.scrollTo({top:0}); };
  if(prev) document.getElementById('rp-prev').onclick=()=>openReport(prev.code);
  if(next) document.getElementById('rp-next').onclick=()=>openReport(next.code);
  document.getElementById('rp-pin').onclick=()=>{ togglePin(d.code); const b=document.getElementById('rp-pin'); b.textContent=WATCH.has(d.code)?'★ In watchlist':'☆ Watchlist'; };
  document.getElementById('rp-card').onclick=()=>{ CURRENT=list; openDrawer(d); };
  document.getElementById('rp-print').onclick=()=>window.print();
  document.getElementById('rp-chart-open').onclick=()=>openChart(d.code);
  syncURL();
  rpPaintChart(d);
  rpPaintStage(d);
}
function rpPaintChart(d){
  const box=document.getElementById('rp-chart'); if(!box) return;
  if(!GSERIES.has(d.code)){ galFetch(d.code).then(()=>{ if(RP.code===d.code && VIEW==='reports') rpPaintChart(d); }); return; }
  const ser=GSERIES.get(d.code), s=(ser&&ser.stats)||(GAL&&GAL.companies[d.code])||null;
  if(!ser || ser.missing || !ser.rows || !ser.rows.length){ box.innerHTML='<p class="view-hint">No price data for this company yet. It appears after the next daily update.</p>'; return; }
  const st=s && GAL_STATUS[s.status];
  box.innerHTML = candleSVG(ser.rows,{w:900,h:320,sessions:250,axis:true})
    + `<div class="rp-chart-stats">${[
        ['Last close', galPx(s&&s.last)], ['52-week high', galPx(s&&s.high52)], ['52-week low', galPx(s&&s.low52)],
        ['From 52-week high', s&&s.from_high_pct!=null?s.from_high_pct.toFixed(1)+'%':'—'], ['50-day avg', galPx(s&&s.dma50)], ['200-day avg', galPx(s&&s.dma200)],
        ['Trend', st?st[0]:'—'], ['As of', s&&s.asof?galDay(s.asof):'—']
      ].map(([k,v])=>`<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>`;
}
function rpPaintStage(d){
  const box=document.getElementById('rp-stage'); if(!box) return;
  if(!BP.data){
    BP.loading = BP.loading || fetchJSON('/api/market/setups').catch(()=>({stocks:{},feed:[],counts:{},market_breakouts:[]})).then(j=>{ BP.data=j; bpControls(); });
    BP.loading.then(()=>{ if(RP.code===d.code && VIEW==='reports'){ rpPaintStage(d); const t=document.querySelector('.rp-summary'); if(t) t.innerHTML='<h2>Key takeaways</h2>'+rpTakeaways(d); } });
    return;
  }
  const st=BP.data.stocks && BP.data.stocks[d.code];
  if(!st){ box.innerHTML=''; return; }
  const lab=k=>{ const x=BP_STAGES.find(s=>s.k===k); return x?x.label:null; };
  const bits=[];
  if(lab(st.stage)) bits.push(`<span class="rp-tag rp-k-deep">Stage: ${lab(st.stage)}</span>`);
  if(st.ipo && lab(st.ipo.stage)) bits.push(`<span class="rp-tag rp-k-auto">IPO base: ${lab(st.ipo.stage)}</span>`);
  if(st.verge) bits.push('<span class="rp-tag rp-asme">On the verge of a breakout</span>');
  const kv=[['RS rating', st.rs!=null?st.rs:'—'], ['Momentum', st.mood||'—'], ['Pivot', st.pivot?galPx(st.pivot):'—'],
            ['Now vs pivot', st.now_vs_pivot!=null?(st.now_vs_pivot>0?'+':'')+fmt(st.now_vs_pivot)+'%':'—']];
  box.innerHTML=`<h3>Market view</h3><div class="rp-quals">${bits.join('')||'<span>No active setup</span>'}</div>
    <div class="rp-chart-stats">${kv.map(([k,v])=>`<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>`;
}


/* ================================================================
   Deep-dive reports (scripts/deep_reports.py): quarterly forensic
   research reports. Numbers and valuation are computed by code from
   screener.in statements; the analysis is written from the company's
   annual report, earnings calls, presentation and rating rationale, with
   every claim labelled [F] fact / [MC] management claim / [AI] inference /
   [E] estimate and cited to its document.
   ================================================================ */
const DR={index:null, loading:null, cache:new Map(), tab:'deep', period:null};
/* mirrors backend/scripts/deep_report/sections.py; 'statements' and 'sources' are built here,
   'summary' holds the summary plus changes_since_last */
const DR_ORDER=[
  ['summary','Summary'],['executive_summary','Executive investment summary'],['company_history','Company history'],
  ['business_model','Understanding the business model'],['products','Product-level analysis'],['segments','Segment-wise revenue analysis'],
  ['revenue_bridge','Revenue bridge'],['export_domestic','Export vs domestic'],['customer_forensics','Customer forensics'],
  ['client_analysis','Global client analysis'],['order_book','Order book forensics'],['business_line_deep_dives','Business-line deep dives'],
  ['capacity','Capacity analysis'],['capex_forensics','Capex forensics'],['raw_materials','Raw material economics'],
  ['margin_analysis','Margin analysis'],['unit_economics','Unit economics'],['financial_forensics','Financial forensics'],
  ['statements','Financial statements'],['working_capital','Working capital forensics'],['balance_sheet_quality','Balance sheet quality'],
  ['accounting_quality','Accounting quality'],['group_structure_rpt','Subsidiaries, group structure and related parties'],
  ['management','Management and promoter analysis'],['competitive_landscape','Competitive landscape'],['moat','Competitive moat'],
  ['industry_structure','Industry structure'],['structural_themes','Structural themes'],['guidance_tracker','Management guidance tracker'],
  ['earnings_quality','Earnings quality'],['forecast','Forecast model'],['scenarios','Bull / base / bear scenarios'],
  ['valuation','Valuation'],['priced_in','What is already priced in'],['catalysts','Catalysts'],['risks_matrix','Risks matrix'],
  ['thesis_breakers','Thesis breakers'],['monitoring_dashboard','Quarterly monitoring dashboard'],['red_flag_checklist','Red-flag checklist'],
  ['management_questions','Twenty-five management questions'],['investment_scorecard','Investment scorecard'],
  ['final_thesis','Final investment thesis'],['final_conclusion','Final conclusion'],['quality_control','Quality control — second-pass review'],
  ['sources','Source appendix'],
];
const DR_LABEL={F:['F','Fact — directly evidenced by a document or the statements'],MC:['MC','Management claim — not independently verified'],
  AI:['AI','Analyst inference — the report\'s own interpretation'],E:['E','Estimate — the report\'s own calculation or projection']};

function drLoadIndex(){
  if(DR.index) return Promise.resolve(DR.index);
  DR.loading = DR.loading || fetchJSON('/api/reports').catch(()=>({})).then(j=>{ DR.index=j||{}; return DR.index; });
  return DR.loading;
}
function drFetch(code, period){
  const key=code+'|'+(period||'');
  if(!DR.cache.has(key)) DR.cache.set(key, fetchJSON('/api/reports/'+encodeURIComponent(code)+(period?'/'+encodeURIComponent(period):'')).catch(()=>null));
  return DR.cache.get(key);
}

/* text with [F]/[MC]/[AI]/[E] chips and "(AR2026 p.45)" citations linked to the document */
function drText(s, sources){
  let h=esc(s||'');
  h=h.replace(/\*\*(.+?)\*\*/g,'<b>$1</b>');
  h=h.replace(/\[(F|MC|AI|E)\]/g,(m,k)=>`<abbr class="dr-lab dr-lab-${k.toLowerCase()}" title="${DR_LABEL[k][1]}">${k}</abbr>`);
  const ids=(sources||[]).map(x=>x.id).sort((a,b)=>b.length-a.length);
  if(ids.length){
    h=h.replace(/\(([^()]{2,80})\)/g,(m,inner)=>{
      const parts=inner.split(/\s*;\s*/);
      let linked=false;
      const out=parts.map(part=>{
        const id=ids.find(i=>part.startsWith(esc(i)));
        if(!id) return part;
        const src=sources.find(x=>x.id===id);
        const pg=(part.match(/p\.?\s*(\d+)/)||[])[1];
        const url=src && src.url ? src.url+(pg && /\.pdf/i.test(src.url)?'#page='+pg:'') : null;
        linked=true;
        return url?`<a class="dr-cite" href="${esc(url)}" target="_blank" rel="noopener" title="${esc(src.title||id)}">${part}</a>`:`<span class="dr-cite">${part}</span>`;
      });
      return linked?`<span class="dr-cites">(${out.join('; ')})</span>`:m;
    });
  }
  return h;
}
function drBlocks(blocks, sources){
  return (blocks||[]).map(b=>{
    if(b.type==='bullets') return `<ul class="dr-ul">${(b.items||[]).map(i=>`<li>${drText(i,sources)}</li>`).join('')}</ul>`;
    if(b.type==='table') return `<div class="dr-tablewrap">${b.caption?`<div class="dr-cap">${drText(b.caption,sources)}</div>`:''}<table class="dr-table">
        <thead><tr>${(b.columns||[]).map(c=>`<th>${esc(c)}</th>`).join('')}</tr></thead>
        <tbody>${(b.rows||[]).map(r=>`<tr>${r.map(c=>`<td>${drText(String(c==null?'':c),sources)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    if(b.type==='callout') return `<div class="dr-callout dr-${esc(b.tone||'info')}">${drText(b.text,sources)}</div>`;
    return `<p>${drText(b.text,sources)}</p>`;
  }).join('');
}
function drSectionHTML(sec, sources){
  return (sec.subsections||[]).map(s=>`<h3>${esc(s.title)}</h3>${drBlocks(s.blocks,sources)}`).join('');
}

/* ---------- numbers: tables and charts built from the quant pack ---------- */
const drN=(v,d=0)=>v==null||isNaN(v)?'—':(v<0?'−':'')+Math.abs(+v).toLocaleString('en-IN',{maximumFractionDigits:d,minimumFractionDigits:d});
const drP=(v,d=1)=>v==null||isNaN(v)?'—':(+v).toFixed(d)+'%';
function drGrid(cols, rows, opts){
  opts=opts||{};
  return `<div class="dr-tablewrap">${opts.caption?`<div class="dr-cap">${opts.caption}</div>`:''}<table class="dr-table dr-num">
    <thead><tr><th>${opts.first||''}</th>${cols.map(c=>`<th>${esc(c)}</th>`).join('')}</tr></thead>
    <tbody>${rows.filter(r=>r && (r[1]||[]).some(v=>v!=null)).map(([lab,vals,f,cls])=>`<tr class="${cls||''}"><th>${lab}</th>${vals.map(v=>`<td>${(f||drN)(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function drBars(labels, series, opts){
  /* series: [{name, values, cls}] grouped bars, negatives below the axis */
  opts=opts||{};
  const W=720, H=opts.h||220, padB=30, padT=16, padL=6;
  const all=series.flatMap(s=>s.values).filter(v=>v!=null);
  if(all.length<2) return '';
  const mx=Math.max(0,...all), mn=Math.min(0,...all), span=(mx-mn)||1;
  const y=v=>padT+(mx-v)/span*(H-padT-padB), step=(W-padL)/labels.length, gw=step*0.72, bw=gw/series.length;
  let s=`<svg viewBox="0 0 ${W} ${H}" class="dr-chart" role="img" aria-label="${esc(opts.title||'chart')}"><line x1="0" x2="${W}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" class="dr-axis"/>`;
  labels.forEach((lab,i)=>{
    const x0=padL+i*step+(step-gw)/2;
    series.forEach((se,k)=>{
      const v=se.values[i]; if(v==null) return;
      const top=Math.min(y(0),y(v)), h=Math.max(1,Math.abs(y(v)-y(0)));
      s+=`<rect x="${(x0+k*bw+1).toFixed(1)}" y="${top.toFixed(1)}" width="${Math.max(1,bw-2).toFixed(1)}" height="${h.toFixed(1)}" rx="2" class="dr-bar ${se.cls}${v<0?' neg':''}"><title>${esc(se.name)} ${esc(lab)}: ${drN(v, Math.abs(v)<1000 && v%1 ? 2 : 0)}</title></rect>`;
      if(opts.values && labels.length*series.length<=28) s+=`<text x="${(x0+k*bw+bw/2).toFixed(1)}" y="${(v<0?y(v)+11:y(v)-4).toFixed(1)}" text-anchor="middle" class="dr-val">${drN(v, Math.abs(v)<10 && v%1 ? 2 : Math.abs(v)<100 && v%1 ? 1 : 0)}</text>`;
    });
    if(labels.length<=14 || i%2===0) s+=`<text x="${(padL+i*step+step/2).toFixed(1)}" y="${H-10}" text-anchor="middle" class="dr-tick">${esc(String(lab).replace(/^([A-Z][a-z]{2}) 20(\d\d)$/,'$1 $2'))}</text>`;
  });
  return `<div class="dr-chartwrap">${s}</svg><div class="dr-legend">${series.map(se=>`<span><i class="dr-bar ${se.cls}"></i>${esc(se.name)}</span>`).join('')}</div></div>`;
}
function drStatements(q){
  const a=q.annual, d=q.derived, c=a.columns, qq=q.quarterly;
  const ttm=a.ttm;
  const plCols=ttm?[...c,'TTM']:c, withTTM=(arr,k)=>ttm?[...arr,ttm[k]]:arr;
  return `
    <h3>Profit & loss <span class="dr-muted">Rs crore · ${esc(q.basis)} · [F] screener.in</span></h3>
    ${drGrid(plCols,[
      ['Sales',withTTM(a.sales,'sales'),null,'b'],['EBITDA',withTTM(a.ebitda,'ebitda')],['EBITDA margin',withTTM(a.opm,'opm'),v=>drP(v,0)],
      ['Other income',withTTM(a.other_income,'other_income')],['Interest',withTTM(a.interest,'interest')],['Depreciation',withTTM(a.depreciation,'depreciation')],
      ['Profit before tax',withTTM(a.pbt,'pbt')],['Tax rate',ttm?[...a.tax_rate,null]:a.tax_rate,v=>drP(v,0)],['Net profit',withTTM(a.pat,'pat'),null,'b'],
      ['EPS (Rs)',withTTM(a.eps,'eps'),v=>drN(v,1)]])}
    ${drBars(c,[{name:'Sales',values:a.sales,cls:'s1'},{name:'Net profit',values:a.pat,cls:'s2'}],{title:'Sales and net profit'})}
    <h3>Balance sheet <span class="dr-muted">[F]</span></h3>
    ${drGrid(c,[['Equity (capital + reserves)',a.equity,null,'b'],['Borrowings',a.borrowings],['Other liabilities',a.other_liabilities],['Total assets',a.total_assets,null,'b'],
      ['Fixed assets',a.fixed_assets],['Capital work in progress',a.cwip],['Investments',a.investments],['Other assets',a.other_assets]])}
    <h3>Cash flow and earnings quality <span class="dr-muted">[F] / [E]</span></h3>
    ${drGrid(c,[['Cash from operations',a.cfo,null,'b'],['Cash from investing',a.cfi],['Cash from financing',a.cff],['Free cash flow',a.fcf,null,'b'],
      ['Capex (CFO − FCF) [E]',a.capex],['CFO / net profit [E]',d.cfo_pat,v=>v==null?'—':(+v).toFixed(2)+'x'],['Capex / sales [E]',d.capex_sales,v=>drP(v,0)]])}
    ${drBars(c,[{name:'Cash from operations',values:a.cfo,cls:'s1'},{name:'Net profit',values:a.pat,cls:'s2'}],{title:'Operating cash flow vs profit'})}
    <h3>Returns, leverage and working capital <span class="dr-muted">[F] / [E]</span></h3>
    ${drGrid(c,[['ROCE',a.roce,v=>drP(v,0),'b'],['ROE [E]',d.roe,v=>drP(v,0)],['Debt / equity [E]',d.debt_equity,v=>v==null?'—':(+v).toFixed(2)+'x'],
      ['Interest cover [E]',d.interest_cover,v=>v==null?'—':(+v).toFixed(1)+'x'],['Debtor days',a.debtor_days],['Inventory days',a.inventory_days],
      ['Days payable',a.payable_days],['Cash conversion cycle',a.ccc],['Working capital days',a.wc_days],['Fixed-asset turnover [E]',d.fixed_asset_turnover,v=>v==null?'—':(+v).toFixed(2)+'x']])}
    <p class="dr-muted">Growth [E]: ${Object.entries(d.growth||{}).map(([k,v])=>`${esc(k.replace(/_/g,' '))} ${drP(v,0)}`).join(' · ')||'—'} · 3-year CFO/profit ${d.cumulative&&d.cumulative.cfo_pat_3y!=null?d.cumulative.cfo_pat_3y+'x':'—'} · 5-year ${d.cumulative&&d.cumulative.cfo_pat_5y!=null?d.cumulative.cfo_pat_5y+'x':'—'}</p>
    ${qq&&qq.columns&&qq.columns.length?`<h3>Last ${qq.columns.length} results periods <span class="dr-muted">[F]</span></h3>
    ${drGrid(qq.columns,[['Sales',qq.sales,null,'b'],['Sales YoY',qq.sales_yoy,v=>drP(v,0)],['EBITDA',qq.ebitda],['EBITDA margin',qq.opm,v=>drP(v,0)],
      ['Other income',qq.other_income],['Net profit',qq.pat,null,'b'],['Profit YoY',qq.pat_yoy,v=>drP(v,0)],['EPS (Rs)',qq.eps,v=>drN(v,2)]])}
    ${drBars(qq.columns,[{name:'Sales',values:qq.sales,cls:'s1'},{name:'Net profit',values:qq.pat,cls:'s2'}],{title:'Quarterly sales and profit',h:190})}`:''}`;
}
function drShareholding(q){
  const sh=q.shareholding; if(!sh||!sh.columns||!sh.columns.length) return '';
  const cols=sh.columns.slice(-8), n=sh.columns.length;
  const row=(k,f)=>[k,(sh.rows[k]||[]).slice(n-cols.length),f];
  return `<h3>Shareholding pattern <span class="dr-muted">[F] screener.in</span></h3>${drGrid(cols,[row('Promoters',v=>drP(v,2)),row('FIIs',v=>drP(v,2)),row('DIIs',v=>drP(v,2)),row('Public',v=>drP(v,2)),row('No. of Shareholders')])}`;
}
function drValuation(q, price){
  const v=q.valuation||{}, dcf=v.dcf||{};
  let h=`<h3>Where the price sits today <span class="dr-muted">[F] / [E]</span></h3>
    <div class="dr-kpis">${[['Price',v.price?'₹'+drN(v.price,0):'—'],['Market cap',v.market_cap?'₹'+drN(v.market_cap)+' cr':'—'],[`P/E (${esc(v.earnings_basis||'TTM')})`,v.pe_ttm!=null?v.pe_ttm+'x':'—'],
      ['EV / EBITDA',v.ev_ebitda_ttm!=null?v.ev_ebitda_ttm+'x':'—'],['EV / sales',v.ev_sales_ttm!=null?v.ev_sales_ttm+'x':'—'],['Price / book',v.pb!=null?v.pb+'x':'—'],
      ['52-week range',v.low_52w&&v.high_52w?`₹${drN(v.low_52w)}–${drN(v.high_52w)}`:'—'],['From 52-week high',drP(v.from_high_pct,0)]].map(([k,x])=>`<div><span>${k}</span><b>${x}</b></div>`).join('')}</div>
    <p class="dr-muted">${esc(v.net_debt_note||'')}</p>`;
  if(!dcf.available){ return h+`<div class="dr-callout dr-warn">DCF not shown: ${esc(dcf.reason||'not enough data')}</div>`; }
  const sc=dcf.scenarios, inp=dcf.inputs;
  const bar=['bear','base','bull'].map(k=>({k,v:sc[k].per_share}));
  const maxv=Math.max(price||0,...bar.map(b=>b.v||0))*1.08||1;
  h+=`<h3>DCF fair value — bear / base / bull <span class="dr-muted">[E] computed, not a price target</span></h3>
    <div class="dr-fv">${bar.map(b=>`<div class="dr-fv-row"><span>${b.k[0].toUpperCase()+b.k.slice(1)}</span><i><em class="fv-${b.k}" style="width:${Math.max(0,(b.v||0)/maxv*100).toFixed(1)}%"></em></i><b>${b.v!=null?'₹'+drN(b.v,0):'—'}</b><small>${dcf.upside_pct[b.k]!=null?(dcf.upside_pct[b.k]>0?'+':'')+dcf.upside_pct[b.k]+'% vs price':''}</small></div>`).join('')}
      <div class="dr-fv-row dr-fv-price"><span>Price</span><i><em style="width:${((price||0)/maxv*100).toFixed(1)}%"></em></i><b>₹${drN(price,0)}</b><small>today</small></div></div>
    ${drGrid(['Bear','Base','Bull'],[
      ['Starting sales growth',['bear','base','bull'].map(k=>sc[k].assumptions.start_growth),v=>drP(v,1)],
      ['Growth by year 5',['bear','base','bull'].map(k=>sc[k].assumptions.growth_by_year5),v=>drP(v,1)],
      ['EBITDA margin',['bear','base','bull'].map(k=>sc[k].assumptions.ebitda_margin),v=>drP(v,1)],
      ['Enterprise value (Rs cr)',['bear','base','bull'].map(k=>sc[k].ev)],['Equity value (Rs cr)',['bear','base','bull'].map(k=>sc[k].equity_value)],
      ['Per share (Rs)',['bear','base','bull'].map(k=>sc[k].per_share),v=>drN(v,0),'b']],{first:'Scenario'})}
    ${drGrid(sc.base.projection.map(p=>'Year '+p.year),[['Sales growth',sc.base.projection.map(p=>p.growth),v=>drP(v,1)],['Sales',sc.base.projection.map(p=>p.sales)],
      ['EBITDA',sc.base.projection.map(p=>p.ebitda)],['Free cash flow to firm',sc.base.projection.map(p=>p.fcff),null,'b'],['Present value',sc.base.projection.map(p=>p.pv)]],{first:'Base case',caption:'Base-case projection (Rs crore)'})}
    <p class="dr-muted">Method: ${esc(dcf.method)} Inputs: WACC ${inp.wacc}% (risk-free ${inp.rf}% + beta ${inp.beta} × ERP ${inp.erp}% = cost of equity ${inp.cost_of_equity}%; debt ${inp.debt_weight}% at ${inp.cost_of_debt_post_tax}% post-tax), terminal growth ${inp.terminal_growth}%, tax ${inp.tax_rate}%, base margin ${inp.ebitda_margin_base}% (median of three years), starting growth ${inp.starting_growth_base}% (${esc(inp.growth_basis)}), D&A ${inp.da_pct_sales}% of sales, capex = ${esc(inp.capex_rule||'')} (${inp.fixed_asset_turnover}x), working capital ${inp.wc_days} days.</p>
    <h3>Sensitivity — base-case value per share <span class="dr-muted">[E]</span></h3>
    ${drGrid(dcf.sensitivity.g.map(g=>'Terminal g '+g+'%'),dcf.sensitivity.wacc.map((w,i)=>['WACC '+w+'%',dcf.sensitivity.values[i],v=>v==null?'—':'₹'+drN(v,0)]))}
    <h3>What the price already assumes — reverse DCF <span class="dr-muted">[E]</span></h3>
    <div class="dr-callout ${dcf.reverse_dcf.implied_5y_sales_cagr!=null&&dcf.reverse_dcf.implied_5y_sales_cagr>dcf.reverse_dcf.base_case_5y_cagr_equivalent+10?'dr-bad':'dr-info'}">
      ${dcf.reverse_dcf.implied_5y_sales_cagr!=null?`Today's price needs about <b>${dcf.reverse_dcf.implied_5y_sales_cagr}% a year</b> sales growth for five years (at the base margin), against <b>${dcf.reverse_dcf.base_case_5y_cagr_equivalent}%</b> in the base case.`:''} ${esc(dcf.reverse_dcf.note)}</div>`;
  return h;
}
function drFlags(q){
  const fl=q.red_flags||[]; if(!fl.length) return '';
  return `<h3>Rule-based checks from the statements</h3><ul class="dr-flags">${fl.map(f=>`<li class="fl-${f.level}"><b>${esc(f.title)}</b> ${esc(f.detail)} <abbr class="dr-lab dr-lab-${f.label.replace(/\W/g,'').toLowerCase()}">${f.label.replace(/\W/g,'')}</abbr></li>`).join('')}</ul>`;
}

function drRender(d, rep, entry){
  const doc=document.getElementById('rp-doc');
  const src=rep.sources||[], q=rep.quant, v=q.valuation||{};
  const secs=Object.fromEntries((rep.sections||[]).map(s=>[s.id,s]));
  const list=RP.list.length && RP.list.includes(d) ? RP.list : [...DATA].sort(RP_SORTS.score.f);
  const i=list.indexOf(d), prev=list[i-1], next=list[i+1], on=WATCH.has(d.code);
  const periods=rep.periods||[rep.period];
  const fv=entry&&entry.fair_value;
  const sm=rep.summary||{};
  const parts=[];
  const add=(id,title,html)=>{ if(html && html.trim()) parts.push([id,title,html]); };
  add('summary','Summary',`
    ${sm.one_line?`<p class="dr-lede">${drText(sm.one_line,src)}</p>`:''}
    <div class="dr-sumgrid">
      <div class="dr-sum good"><h4>The bull case</h4><ul>${(sm.bull_points||[]).map(x=>`<li>${drText(x,src)}</li>`).join('')}</ul></div>
      <div class="dr-sum bad"><h4>The bear case</h4><ul>${(sm.bear_points||[]).map(x=>`<li>${drText(x,src)}</li>`).join('')}</ul></div>
      <div class="dr-sum watch"><h4>Watch next quarter</h4><ul>${(sm.watch_points||[]).map(x=>`<li>${drText(x,src)}</li>`).join('')}</ul></div>
    </div>
    ${secs.changes_since_last?`<h3>What changed since the last report</h3>${drSectionHTML(secs.changes_since_last,src)}`:''}`);
  DR_ORDER.forEach(([id,title])=>{
    if(id==='summary'||id==='sources') return;
    if(id==='statements') return add(id,title,drStatements(q));
    if(id==='valuation') return add(id,(secs.valuation&&secs.valuation.title)||title,drValuation(q,v.price)+(secs.valuation?`<h3 class="dr-sep">Interpretation</h3>${drSectionHTML(secs.valuation,src)}`:''));
    const s=secs[id]; let html=s?drSectionHTML(s,src):'';
    if(id==='management') html+=drShareholding(q);
    if(id==='red_flag_checklist') html=drFlags(q)+html;
    add(id,(s&&s.title)||title,html);
  });
  add('sources','Sources',`<ol class="dr-sources">${src.map(s=>`<li><b>${esc(s.id)}</b> — ${s.url?`<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title||s.id)} ↗</a>`:esc(s.title||'')}${s.date?` · ${esc(s.date)}`:''}</li>`).join('')}</ol>
    <p class="dr-muted">Labels: <abbr class="dr-lab dr-lab-f">F</abbr> fact · <abbr class="dr-lab dr-lab-mc">MC</abbr> management claim, not verified · <abbr class="dr-lab dr-lab-ai">AI</abbr> analyst inference · <abbr class="dr-lab dr-lab-e">E</abbr> estimate. Numbers from screener.in (${esc(rep.basis)}); analysis generated ${esc((rep.generated_at||'').slice(0,10))}${rep.model_id?` with ${esc(rep.model_id)}`:''} from the documents listed, checked by rules against invented figures — but it is machine-written: verify anything you act on against the source.</p>`);

  doc.innerHTML=`
  <div class="rp-toolbar">
    <button type="button" class="theme-back" id="rp-back">‹ All reports</button>
    <span class="rp-pos">${i>=0?`${i+1} of ${list.length}`:''}</span>
    <span class="rp-tools">
      <button type="button" class="btn" id="rp-prev" ${prev?'':'disabled'} title="${prev?esc(prev.name):''}">‹ Previous</button>
      <button type="button" class="btn" id="rp-next" ${next?'':'disabled'} title="${next?esc(next.name):''}">Next ›</button>
      <button type="button" class="btn" id="rp-pin">${on?'★ In watchlist':'☆ Watchlist'}</button>
      ${periods.length>1?`<select class="gal-select dr-period" id="dr-period" aria-label="Report quarter">${periods.map(p=>`<option value="${esc(p)}"${p===rep.period?' selected':''}>${esc(p.replace(/^FY(\d\d)-(Q\d)$/,'$2 FY$1'))}${p===periods[0]?' (latest)':''}</option>`).join('')}</select>`:''}
      ${entry&&entry.pdf&&rep.period===entry.period?`<a class="btn" href="${esc(entry.pdf)}" target="_blank" rel="noopener">Download PDF</a>`:''}
      <button type="button" class="btn rp-print" id="rp-print">Print / save PDF</button>
    </span>
  </div>
  <div class="dr-tabs" role="tablist"><button type="button" role="tab" class="on" aria-selected="true">Deep-dive report · ${esc(rep.period_label)}</button><button type="button" role="tab" id="dr-board" aria-selected="false">Board research summary</button></div>
  <header class="rp-cover dr-cover">
    <div class="rp-cover-main">
      <span class="rp-eyebrow">DEEP-DIVE RESEARCH REPORT · ${esc(rep.period_label)} · ${esc(shortT(base(d)).toUpperCase())}</span>
      <h1>${esc(rep.name||d.name)}</h1>
      <div class="rp-cover-sub">${[d.nse_code&&!/^\d+$/.test(d.nse_code)?'NSE: '+esc(d.nse_code):'',d.bse_code?'BSE: '+esc(d.bse_code):''].filter(Boolean).join(' · ')||esc(d.code)} · results to ${esc(rep.results_quarter)} · ${esc(rep.basis)}</div>
      <div class="rp-cover-meta"><span class="rp-dateline">Updated ${esc((rep.generated_at||'').slice(0,10))} · ${src.length} sources · refreshed automatically after each quarter's results</span></div>
    </div>
    <div class="dr-cover-fv">
      <span>DCF fair value [E]</span>
      ${fv&&rep.period===entry.period?`<div class="dr-cover-trio">${['bear','base','bull'].map(k=>`<div><small>${k}</small><b>${fv[k]!=null?'₹'+drN(fv[k],0):'—'}</b></div>`).join('')}</div>`:(v.dcf&&v.dcf.available?`<div class="dr-cover-trio">${['bear','base','bull'].map(k=>`<div><small>${k}</small><b>₹${drN(v.dcf.scenarios[k].per_share,0)}</b></div>`).join('')}</div>`:'<b>—</b>')}
      <small>Price ₹${drN(v.price,0)} · not a price target, no rating</small>
    </div>
  </header>
  <div class="dr-layout">
    <nav class="dr-toc" aria-label="Report sections"><b>Contents</b><ol>${parts.map(([id,t])=>`<li><a href="#dr-${id}" data-dr="${id}">${esc(t)}</a></li>`).join('')}</ol></nav>
    <div class="dr-body">${parts.map(([id,t,h],n)=>`<section class="rp-block dr-sec" id="dr-${id}"><h2><span class="rp-n">${n+1}</span>${esc(t)}</h2>${h}</section>`).join('')}
      <footer class="rp-foot">For research only — not investment advice, not a recommendation to buy or sell, and not from a SEBI-registered research analyst. Fair values are mechanical DCF outputs under the stated assumptions, not price targets.</footer>
    </div>
  </div>`;
  document.getElementById('rp-back').onclick=()=>{ RP.code=null; DR.period=null; rpRenderLib(); window.scrollTo({top:0}); };
  if(prev) document.getElementById('rp-prev').onclick=()=>{ DR.period=null; openReport(prev.code); };
  if(next) document.getElementById('rp-next').onclick=()=>{ DR.period=null; openReport(next.code); };
  document.getElementById('rp-pin').onclick=()=>{ togglePin(d.code); document.getElementById('rp-pin').textContent=WATCH.has(d.code)?'★ In watchlist':'☆ Watchlist'; };
  document.getElementById('rp-print').onclick=()=>window.print();
  document.getElementById('dr-board').onclick=()=>{ DR.tab='board'; rpRenderDoc(d.code); window.scrollTo({top:0}); };
  const sel=document.getElementById('dr-period');
  if(sel) sel.onchange=()=>{ DR.period=sel.value===periods[0]?null:sel.value; rpRenderDoc(d.code); };
  doc.querySelectorAll('[data-dr]').forEach(a=>a.onclick=e=>{ e.preventDefault(); const t=document.getElementById('dr-'+a.dataset.dr); if(t) window.scrollTo({top:t.getBoundingClientRect().top+scrollY-80,behavior:'smooth'}); });
  syncURL();
}
function drOpen(d){
  const doc=document.getElementById('rp-doc');
  document.getElementById('rp-lib').hidden=true;
  document.getElementById('reports-heading').hidden=true;
  doc.hidden=false;
  const entry=DR.index&&DR.index[d.code];
  doc.innerHTML='<p class="view-hint">Loading the deep-dive report…</p>';
  drFetch(d.code, DR.period).then(rep=>{
    if(RP.code!==d.code || VIEW!=='reports') return;
    if(!rep){ DR.tab='board'; rpRenderDoc(d.code); return; }
    drRender(d, rep, entry);
    document.body.dataset.drReady='1';
  });
}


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
  tdLoad();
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
  const mine=[...WATCH].map(c=>by[c]).filter(Boolean).sort((a,b)=>(nz(b.final_score)||0)-(nz(a.final_score)||0)).slice(0,6);

  box.innerHTML =
    (mine.length ? card('Your watchlist',null,'',list(mine.map(d=>li(co(d.code),esc(d.name),esc(shortT(base(d))),fmt(d.final_score,1))),'')) : '')
    + card('Reporting soon','rescal','Results calendar',list(rcSoon.map(i=>li(co(i.code),esc(i.name),`${esc(i.result)} · ${rcStatusLabel(i)}`,`${esc(rcDayShort(i.date))}<small>${esc(rcIn(i.date))}</small>`)),OV.rescal?'No results due yet — the first notices arrive about a week before results season starts.':'Loading…'))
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

/* ---------- Companies: every board company in one sortable table, and a page per company ----------
   The list mixes the board record (price, P/E, ROE, ownership), the latest results (scripts/run_results_in.py:
   TTM revenue and profit, growth, margins), the day's close (/api/charts) and screener.in's headline
   ratios (book value, dividend yield). A row opens the company page: Overview, Concall summary,
   Transcripts & filings, Financials, Ownership, Peers and Documents, all from data the daily jobs
   already write -- profile.json for the balance sheet / cash flow / shareholding, the transcripts, the
   guidance tracker and the company's own NSE filings. */
const CO={code:null, tab:'overview', profile:null, profLoading:null, act:{}, chart:{}, range:'1Y',
          sort:'mcap', dir:-1, q:'', ind:'', cap:'', cols:null, built:false, call:null, trp:{}, rcp:null, more:{}};
const ea = s => esc(s).replace(/"/g,'&quot;');
const sgn = (v,d=1) => v===null||v===undefined||!isFinite(v) ? '—' : `<span class="${v>0?'ov-up':v<0?'ov-dn':''}">${v>0?'+':''}${fmt(v,d)}</span>`;
const coLakh = v => v===null||v===undefined||!isFinite(v) ? '—' : Math.abs(v)>=100000 ? '₹'+fmt(v/100000,2)+' L Cr' : '₹'+fmtI(v)+' Cr';
function coRes(code){ return (INTEL.res && INTEL.res.companies && INTEL.res.companies[code]) || null; }
function coProf(code){ return (CO.profile && CO.profile.companies && CO.profile.companies[code]) || null; }
function coSum(a, i, n){ if(!a || i-n+1<0) return null; let s=0; for(let k=i-n+1;k<=i;k++){ if(a[k]===null||a[k]===undefined) return null; s+=a[k]; } return s; }
function coCagr(a, yrs){ if(!a || a.length<yrs+1) return null; const x=a[a.length-1], y=a[a.length-1-yrs]; return x>0&&y>0 ? (Math.pow(x/y,1/yrs)-1)*100 : null; }
function coRow(p, label){ const r=p && p.rows && p.rows.find(r=>r[0].toLowerCase().startsWith(label)); return r ? r[1] : null; }
const coLast = a => a && a.length ? a[a.length-1] : null;
/* 'Jun 2026' -> 'Q1 FY27' */
function coQ(p){ const m=/([A-Za-z]{3})\w*\s+(\d{4})/.exec(p||''); if(!m) return p||''; const mo=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(m[1].toLowerCase())+1, y=+m[2];
  return mo<=3 ? `Q4 FY${String(y%100).padStart(2,'0')}` : mo<=6 ? `Q1 FY${String((y+1)%100).padStart(2,'0')}` : mo<=9 ? `Q2 FY${String((y+1)%100).padStart(2,'0')}` : `Q3 FY${String((y+1)%100).padStart(2,'0')}`; }
function coStats(code){ return (GAL && GAL.companies && GAL.companies[code]) || null; }

/* every number the list and the overview show, computed once per company */
function coMetrics(d){
  const r=coRes(d.code), q=r&&r.quarters, a=r&&r.annual, top=(r&&r.top)||{}, st=coStats(d.code), pr=coProf(d.code);
  const n=q&&q.sales ? q.sales.length-1 : -1;
  const rev=q?coSum(q.sales,n,4):null, pat=q?coSum(q.net_profit,n,4):null;
  const rev0=q?coSum(q.sales,n-4,4):null, pat0=q?coSum(q.net_profit,n-4,4):null;
  const price = st&&st.last ? st.last : nz(d.price);
  const eq=pr ? (coLast(coRow(pr.balance,'equity capital'))||0)+(coLast(coRow(pr.balance,'reserves'))||0) : null;
  const debt=pr ? coLast(coRow(pr.balance,'borrowings')) : null;
  return {
    price, chg: st?st.chg_pct:null, asof: st?st.asof:null, mcap:nz(d.market_cap_cr), pe:nz(d.pe),
    pb: price && top.book_value>0 ? price/top.book_value : null, dy: top.div_yield ?? null,
    rev, pat, rev_yoy: rev!==null&&rev0>0 ? (rev/rev0-1)*100 : null, pat_yoy: pat!==null&&pat0>0 ? (pat/pat0-1)*100 : null,
    mgn: rev>0&&pat!==null ? pat/rev*100 : null, roe: nz(d.roe_pct) ?? (top.roe ?? null), roce: nz(d.roce_pct) ?? (top.roce ?? null),
    s3: a?coCagr(a.sales,3):null, s5: a?coCagr(a.sales,5):null, p3: a?coCagr(a.net_profit,3):null, p5: a?coCagr(a.net_profit,5):null,
    de: eq>0 && debt!==null ? debt/eq : null, prom: nz(d.promoter_pct), score: nz(d.final_score),
    hi: st?st.high52:(top.high52??null), lo: st?st.low52:(top.low52??null), from_hi: st?st.from_high_pct:null,
  };
}
/* the industry P/E: median P/E of the board companies in the same theme */
let CO_INDPE=null;
function coIndPE(d){
  if(!CO_INDPE){ CO_INDPE={}; const by={}; DATA.forEach(x=>{ const p=nz(x.pe); if(p>0&&p<500) (by[base(x)]=by[base(x)]||[]).push(p); });
    Object.entries(by).forEach(([t,a])=>{ a.sort((x,y)=>x-y); CO_INDPE[t]=a.length>=3 ? a[Math.floor(a.length/2)] : null; }); }
  return CO_INDPE[base(d)] ?? null;
}
const CO_COLS=[
  {k:'price', l:'Price', u:'₹', f:v=>v==null?'—':v.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}), on:1},
  {k:'chg', l:'Day', u:'%', f:v=>sgn(v,2), on:0},
  {k:'mcap', l:'Mkt Cap', u:'₹ Cr', f:fmtI, on:1},
  {k:'pe', l:'P/E', f:v=>fmt(v,1), on:1},
  {k:'ind_pe', l:'Ind P/E', f:v=>fmt(v,1), on:1, t:'Median P/E of board companies in the same industry'},
  {k:'pb', l:'P/B', f:v=>fmt(v,1), on:1},
  {k:'rev', l:'Rev TTM', u:'₹ Cr', f:fmtI, on:1},
  {k:'pat', l:'PAT TTM', u:'₹ Cr', f:fmtI, on:1},
  {k:'rev_yoy', l:'Rev YoY', u:'%', f:v=>sgn(v), on:1, t:'Last four quarters vs the four before'},
  {k:'pat_yoy', l:'PAT YoY', u:'%', f:v=>sgn(v), on:1, t:'Last four quarters vs the four before'},
  {k:'roe', l:'ROE', u:'%', f:v=>fmt(v,1), on:1},
  {k:'mgn', l:'Net Mgn', u:'%', f:v=>fmt(v,1), on:1},
  {k:'roce', l:'ROCE', u:'%', f:v=>fmt(v,1), on:0},
  {k:'dy', l:'Div Yld', u:'%', f:v=>fmt(v,2), on:0},
  {k:'s3', l:'Sales CAGR 3Y', u:'%', f:v=>sgn(v), on:0},
  {k:'p3', l:'PAT CAGR 3Y', u:'%', f:v=>sgn(v), on:0},
  {k:'prom', l:'Promoter', u:'%', f:v=>fmt(v,1), on:0},
  {k:'from_hi', l:'From 52W high', u:'%', f:v=>sgn(v), on:0},
  {k:'score', l:'Score', f:v=>fmt(v,0), on:0},
];
const CO_CAPS=[['','All market caps'],['large','Large cap · ₹20,000 Cr+'],['mid','Mid cap · ₹5,000–20,000 Cr'],['small','Small cap · ₹500–5,000 Cr'],['micro','Micro cap · under ₹500 Cr']];
function coCapOf(m){ return m>=20000?'large':m>=5000?'mid':m>=500?'small':m>0?'micro':''; }
function coColsOn(){
  if(!CO.cols){ let s=null; try{ s=JSON.parse(localStorage.getItem('dms.co.cols')||'null'); }catch(e){}
    CO.cols=new Set(Array.isArray(s)&&s.length ? s.filter(k=>CO_COLS.some(c=>c.k===k)) : CO_COLS.filter(c=>c.on).map(c=>c.k)); }
  return CO_COLS.filter(c=>CO.cols.has(c.k));
}
function coAvatar(d, big){
  const name=(d.name||d.code||'?').replace(/^(the)\s+/i,'');
  let h=0; for(const ch of d.code||name) h=(h*31+ch.charCodeAt(0))>>>0;
  const lg=CO.logos && CO.logos[d.code];
  /* the logo sits over the coloured initial; if it fails to load it removes itself and the initial shows */
  return `<span class="co-av${big?' big':''}${lg?' has-logo':''}" style="--h:${h%360}">${esc(name.slice(0,1).toUpperCase())}${lg?`<img src="/api/logo-in/${encodeURIComponent(d.code)}?v=${encodeURIComponent((lg.at||'').slice(0,10))}" alt="" loading="lazy" onerror="this.parentNode.classList.remove('has-logo');this.remove()">`:''}</span>`;
}

function coLoadLogos(){
  if(!CO.logoP) CO.logoP=fetchJSON('/api/logos-in').then(j=>{ CO.logos=j.logos||{}; }).catch(()=>{ CO.logos={}; });
  return CO.logoP;
}
function openCompanies(){
  const body=document.getElementById('co-body');
  if(!CO.logos) coLoadLogos().then(()=>{ if(VIEW==='companies') coListRender(); });
  if(!INTEL.res || !GAL){
    body.innerHTML='<p class="view-hint">Loading companies…</p>';
    const wait=[GALLOADING, INTEL.loading].filter(Boolean);
    Promise.all(wait).then(()=>{ if(VIEW==='companies') coListRender(); });
    if(!INTEL.loading) setTimeout(()=>{ if(VIEW==='companies') coListRender(); }, 1500);
  }
  if(!CO.built) coBuild();
  coListRender();
}
function coBuild(){
  CO.built=true;
  const ind=document.getElementById('co-ind'), cap=document.getElementById('co-cap');
  const themes=[...new Set(DATA.map(base))].filter(Boolean).sort();
  ind.innerHTML='<option value="">All industries</option>'+themes.map(t=>`<option value="${ea(t)}">${esc(shortT(t))}</option>`).join('');
  cap.innerHTML=CO_CAPS.map(([v,l])=>`<option value="${v}">${l}</option>`).join('');
  let t=0;
  document.getElementById('co-q').oninput=e=>{ clearTimeout(t); t=setTimeout(()=>{ CO.q=e.target.value.trim().toLowerCase(); coListRender(); },120); };
  ind.onchange=()=>{ CO.ind=ind.value; coListRender(); };
  cap.onchange=()=>{ CO.cap=cap.value; coListRender(); };
  /* Researched names and the ones the daily screen added on its own are different things: the first were
     read and scored by hand, the second only pass the gates. The list opens on the researched board;
     the rest sit under "Unreviewed", and a search by name looks at both. */
  const rev=document.getElementById('co-rev'), nUn=DATA.filter(coUnreviewed).length;
  rev.innerHTML=`<option value="researched">Researched (${fmtI(DATA.length-nUn)})</option><option value="unreviewed">Unreviewed — auto-added (${fmtI(nUn)})</option><option value="all">All companies (${fmtI(DATA.length)})</option>`;
  rev.value=CO.rev||'researched';
  rev.onchange=()=>{ CO.rev=rev.value; coListRender(); };
  const pop=document.getElementById('co-colpop');
  document.getElementById('co-colbtn').onclick=e=>{ e.stopPropagation(); pop.hidden=!pop.hidden; if(!pop.hidden) coColPop(); };
  document.addEventListener('click', e=>{ if(!pop.hidden && !e.target.closest('#co-colpop')) pop.hidden=true; });
}
const coUnreviewed=d=>d.screen==='auto' || d.screen==='candidates-queue';
function coColPop(){
  const pop=document.getElementById('co-colpop'); coColsOn();
  pop.innerHTML=`<div class="co-colpop-h">Columns <button type="button" class="bp-link" id="co-colreset">Reset</button></div>`+CO_COLS.map(c=>
    `<label><input type="checkbox" data-cc="${c.k}"${CO.cols.has(c.k)?' checked':''}> ${esc(c.l)}</label>`).join('');
  pop.querySelectorAll('[data-cc]').forEach(cb=>cb.onchange=()=>{ cb.checked?CO.cols.add(cb.dataset.cc):CO.cols.delete(cb.dataset.cc);
    try{ localStorage.setItem('dms.co.cols',JSON.stringify([...CO.cols])); }catch(e){} coListRender(); });
  document.getElementById('co-colreset').onclick=()=>{ CO.cols=null; try{ localStorage.removeItem('dms.co.cols'); }catch(e){} coColPop(); coListRender(); };
}
function coListRender(){
  const cols=coColsOn();
  document.getElementById('co-colbtn').innerHTML=`<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M10 5v14M16 5v14"/></svg> Columns <span class="tc">${cols.length}</span>`;
  let rows=DATA.map(d=>({d, m:Object.assign(coMetrics(d), {ind_pe:coIndPE(d)})}));
  const total=rows.length;
  const rev=CO.q ? 'all' : (CO.rev||'researched');
  rows=rows.filter(({d,m})=>(!CO.q || (d._n||(d.name+' '+d.code).toLowerCase()).includes(CO.q))
    && (rev==='all' || coUnreviewed(d)===(rev==='unreviewed'))
    && (!CO.ind || base(d)===CO.ind) && (!CO.cap || coCapOf(m.mcap)===CO.cap));
  const k=CO.sort, dir=CO.dir;
  rows.sort((a,b)=>{ if(k==='name') return dir*(a.d.name||'').localeCompare(b.d.name||'');
    const x=a.m[k], y=b.m[k]; if(x==null&&y==null) return 0; if(x==null) return 1; if(y==null) return -1; return dir*(x-y); });
  document.getElementById('co-count').textContent=`${rows.length.toLocaleString('en-IN')} of ${total.toLocaleString('en-IN')} companies`;
  const arrow=c=>CO.sort===c ? `<i class="co-arr">${CO.dir<0?'↓':'↑'}</i>` : '';
  document.getElementById('co-body').innerHTML = rows.length ? `<div class="co-tablewrap"><table class="co-table"><thead><tr>
    <th class="co-name-h" data-cs="name">Company ${arrow('name')}</th>
    ${cols.map(c=>`<th data-cs="${c.k}"${c.t?` title="${ea(c.t)}"`:''}><span>${arrow(c.k)}${esc(c.l)}</span>${c.u?`<small>${esc(c.u)}</small>`:''}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(({d,m})=>`<tr data-co="${ea(d.code)}"><td class="co-name">${coAvatar(d)}<span>${esc(d.name)}</span>${WATCH.has(d.code)?'<i class="co-star" title="On your watchlist">★</i>':''}</td>
      ${cols.map(c=>`<td>${c.f(m[c.k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
    : '<p class="view-hint">No company matches — clear the search or the filters.</p>';
  document.querySelectorAll('#co-body [data-cs]').forEach(th=>th.onclick=()=>{ const c=th.dataset.cs;
    if(CO.sort===c) CO.dir=-CO.dir; else { CO.sort=c; CO.dir = c==='name' ? 1 : -1; } coListRender(); });
  document.querySelectorAll('#co-body [data-co]').forEach(tr=>tr.onclick=()=>openCompanyPage(tr.dataset.co));
}

/* ---------- one company's page ---------- */
const CO_TABS=[['overview','Overview'],['concall','Concall Summary'],['filings','Transcripts & Filings'],['financials','Financials'],
               ['ownership','Ownership'],['peers','Peers'],['documents','Documents']];
/* "On the board" beside a name -- in Movers, Deals, Announcements, Insider Trading and the mover pop-up --
   opens that company's page. Caught on the way down so the row's own click (a pop-up, a sort) does not also fire. */
document.addEventListener('click', e=>{
  const a=e.target.closest && e.target.closest('a.mv-onboard[data-co]'); if(!a) return;
  e.preventDefault(); e.stopPropagation();
  try{ closeModal(); }catch(x){}
  openCompanyPage(a.dataset.co);
}, true);
function openCompanyPage(code, tab){
  CO.code=code; CO.tab=tab||'overview'; CO.call=null; CO.more={};
  if(VIEW!=='company') setView('company',{nav:'companies-link'}); else { coPageRender(); syncURL(); }
  window.scrollTo({top:0});
}
function coNeed(code){
  const d=DATA.find(x=>x.code===code), need=[];
  if(!CO.profile){ CO.profLoading = CO.profLoading || fetchJSON('/api/company-profile-in').catch(()=>({companies:{}})).then(j=>{ CO.profile=j; }); need.push(CO.profLoading); }
  if(!GAL) need.push(GALLOADING);
  if(!CO.logos) need.push(coLoadLogos());
  const sym=d && d.nse_code && !/^\d+$/.test(d.nse_code) ? d.nse_code : null;
  if(sym && !CO.act[sym]) need.push(CO.act[sym]=fetchJSON('/api/company-activity-in/'+encodeURIComponent(sym)).catch(()=>({announcements:[],deals:[],insider:[]})).then(j=>{ CO.act[sym]=j; }));
  if(!CO.chart[code]) need.push(CO.chart[code]=fetchJSON('/api/charts/'+encodeURIComponent(code)).catch(()=>null).then(j=>{ CO.chart[code]=j||{rows:[]}; }));
  if(trCalls(code).length && !TR.cache[code]) need.push(CO.trp[code] = CO.trp[code] || fetchJSON('/api/transcripts-in/'+encodeURIComponent(code)).then(j=>{ TR.cache[code]=j; }).catch(()=>{ TR.cache[code]={calls:[]}; }));
  if(!OV.rescal) need.push(CO.rcp = CO.rcp || fetchJSON('/api/results-calendar-in').then(j=>{ OV.rescal=j; }).catch(()=>{ OV.rescal={items:[]}; }));
  return need.filter(p=>p && typeof p.then==='function');
}
function coAct(d){ const sym=d.nse_code && !/^\d+$/.test(d.nse_code) ? d.nse_code : null; const a=sym && CO.act[sym];
  return a && !a.then ? {announcements:a.announcements||[], deals:a.deals||[], insider:a.insider||[], news:a.news||[], since:a.since||null} : {announcements:[],deals:[],insider:[],news:[],since:null}; }
/* Long lists on the company page open short: the first `n` rows and a button for the rest. */
function coMore(key, rows, n){ const all=!!CO.more[key] || rows.length<=n;
  return {rows: all?rows:rows.slice(0,n), btn: rows.length>n ? `<p class="cp-morerow"><button type="button" class="cp-more" data-cp-more="${key}">${CO.more[key]?`Show the latest ${n}`:`Show all ${fmtI(rows.length)}`}</button></p>` : ''}; }
const coSince = a => a.since ? `since ${new Date(a.since+'T00:00:00Z').toLocaleDateString('en-IN',{month:'short',year:'numeric',timeZone:'UTC'})}` : 'in the current feed';
function coNews(d){
  const news=coAct(d).news; if(!news.length) return '';
  const m=coMore('news', news, 6);
  return `<div class="cp-card"><div class="cp-card-h"><h3>In the news</h3><span class="cp-sub">${fmtI(news.length)} headline${news.length===1?'':'s'} that name the company, or were found when the stock moved 4%+</span></div>
    <ul class="cp-news">${m.rows.map(n=>`<li><span>${esc(rcDayShort(n.date))}</span><div>${n.url?`<a href="${ea(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a>`:esc(n.title)}
      <small>${esc(n.source||'')}${n.move!=null?`${n.source?' · ':''}stock <b class="${n.move>=0?'ov-up':'ov-dn'}">${n.move>0?'+':''}${fmt(n.move,1)}%</b> that day`:''}</small></div></li>`).join('')}</ul>${m.btn}</div>`;
}
function coPageRender(){
  const el=document.getElementById('cp-body');
  const d=DATA.find(x=>x.code===CO.code);
  if(!d){ el.innerHTML='<p class="view-hint">This company is not on the board. <a href="#" id="cp-back2">Back to Companies</a></p>';
    const b=document.getElementById('cp-back2'); if(b) b.onclick=e=>{ e.preventDefault(); setView('companies'); }; return; }
  const need=coNeed(d.code);
  if(need.length){ if(!el.dataset.code || el.dataset.code!==d.code) el.innerHTML='<p class="view-hint">Loading '+esc(d.name)+'…</p>';
    Promise.all(need).then(()=>{ if(VIEW==='company' && CO.code===d.code) coPageRender(); }); if(el.dataset.code!==d.code) return; }
  el.dataset.code=d.code;
  const m=coMetrics(d);
  const tabHtml={overview:coOverview, concall:coConcall, filings:coFilings, financials:coFinancials, ownership:coOwnership, peers:coPeers, documents:coDocuments}[CO.tab] || coOverview;
  const bse=/^\d+$/.test(String(d.code)) ? d.code : d.bse_code;
  el.innerHTML=`<nav class="cp-crumb"><a href="#" data-cp-nav="list">Companies</a> / <a href="#" data-cp-ind="${ea(base(d))}">${esc(shortT(base(d)))}</a> / <span>${esc(d.name)}</span></nav>
    <header class="cp-head">${coAvatar(d,true)}<div class="cp-title"><h2>${esc(d.name)}
        <button type="button" class="cp-ico${WATCH.has(d.code)?' on':''}" id="cp-watch" title="${WATCH.has(d.code)?'On your watchlist — click to remove':'Add to watchlist'}">${WATCH.has(d.code)?'★':'☆'}</button>
        <button type="button" class="cp-ico" id="cp-share" title="Copy link to this page">⤴</button></h2>
      <p>${d.nse_code&&!/^\d+$/.test(d.nse_code)?`NSE: <b>${esc(d.nse_code)}</b>`:''}${bse?`${d.nse_code&&!/^\d+$/.test(d.nse_code)?' · ':''}BSE: <b>${esc(bse)}</b>`:''}</p></div>
      <div class="cp-price"><b>₹${m.price!=null?m.price.toLocaleString('en-IN',{maximumFractionDigits:2}):'—'}</b>${m.chg!=null?`<span class="cp-chg ${m.chg>=0?'up':'dn'}">${m.chg>0?'+':''}${fmt(m.chg,2)}%</span>`:''}
        <small>${m.asof?`(${rcDayLong(m.asof)} close price)`:''}</small></div></header>
    <div class="cp-tabs" role="tablist">${CO_TABS.map(([k,l])=>`<button type="button" role="tab" data-cpt="${k}" class="${CO.tab===k?'on':''}">${l}</button>`).join('')}</div>
    <div class="cp-pane">${tabHtml(d,m)}</div>`;
  el.querySelectorAll('[data-cpt]').forEach(b=>b.onclick=()=>{ CO.tab=b.dataset.cpt; coPageRender(); syncURL(); });
  el.querySelectorAll('[data-cp-nav]').forEach(a=>a.onclick=e=>{ e.preventDefault(); setView('companies'); });
  el.querySelectorAll('[data-cp-ind]').forEach(a=>a.onclick=e=>{ e.preventDefault(); CO.ind=a.dataset.cpInd; setView('companies'); const s=document.getElementById('co-ind'); if(s) s.value=CO.ind; coListRender(); });
  el.querySelectorAll('[data-cp-go]').forEach(a=>a.onclick=e=>{ e.preventDefault(); CO.tab=a.dataset.cpGo; coPageRender(); syncURL(); window.scrollTo({top:0}); });
  el.querySelectorAll('[data-co]').forEach(tr=>tr.onclick=()=>openCompanyPage(tr.dataset.co));
  document.getElementById('cp-watch').onclick=()=>{ togglePin(d.code); coPageRender(); };
  document.getElementById('cp-share').onclick=async e=>{ syncURL(); try{ await navigator.clipboard.writeText(location.href); flash(e.currentTarget,'✓'); }catch(x){} };
  el.querySelectorAll('[data-cp-scorecard]').forEach(b=>b.onclick=e=>{ e.preventDefault(); openDrawer(d); });
  el.querySelectorAll('[data-cp-chart]').forEach(b=>b.onclick=()=>openChart(d.code));
  el.querySelectorAll('[data-cp-call]').forEach(s=>s.onchange=()=>{ CO.call=s.value; coPageRender(); });
  el.querySelectorAll('[data-cp-range]').forEach(b=>b.onclick=()=>{ CO.range=b.dataset.cpRange; coPageRender(); });
  el.querySelectorAll('[data-cp-ft]').forEach(b=>b.onclick=()=>{ CO.ft=b.dataset.cpFt; coPageRender(); });
  el.querySelectorAll('[data-cp-more]').forEach(b=>b.onclick=()=>{ CO.more[b.dataset.cpMore]=!CO.more[b.dataset.cpMore]; coPageRender(); });
}

function coTile(l, v, t){ return `<div class="cp-m"${t?` title="${ea(t)}"`:''}><span>${esc(l)}</span><b>${v}</b></div>`; }
const pctS = (v,d=1) => v==null||!isFinite(v) ? '—' : `${v>0?'+':''}${fmt(v,d)}%`;
function coPriceChart(d){
  const c=CO.chart[d.code]; const rows=(c&&c.rows)||[];
  if(rows.length<5) return '';
  const days={'1M':22,'6M':126,'1Y':252,'3Y':756,'5Y':1260,'Max':1e9}[CO.range]||252;
  const r=rows.slice(-days), cl=r.map(x=>x[4]), W=760, H=200, P=6;
  const lo=Math.min(...cl), hi=Math.max(...cl), sx=i=>P+i*(W-2*P)/Math.max(1,cl.length-1), sy=v=>H-P-(v-lo)/((hi-lo)||1)*(H-2*P);
  const pts=cl.map((v,i)=>`${sx(i).toFixed(1)},${sy(v).toFixed(1)}`).join(' ');
  const up=cl[cl.length-1]>=cl[0], ch=(cl[cl.length-1]/cl[0]-1)*100;
  return `<div class="cp-card cp-chart"><div class="cp-card-h"><h3>Price</h3><span class="cp-range">${['1M','6M','1Y','3Y','5Y','Max'].map(k=>`<button type="button" data-cp-range="${k}" class="${CO.range===k?'on':''}">${k}</button>`).join('')}</span></div>
    <p class="cp-sub">${sgn(ch)}% over ${CO.range==='Max'?'all data':CO.range} · ₹${fmt(lo,1)} – ₹${fmt(hi,1)} · <button type="button" class="bp-link" data-cp-chart>full chart with bases →</button></p>
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="cp-svg"><polygon points="${P},${H-P} ${pts} ${W-P},${H-P}" class="${up?'up':'dn'}" opacity=".12"/><polyline points="${pts}" class="${up?'up':'dn'}" fill="none"/></svg>
    <div class="cp-axis"><span>${esc(r[0][0])}</span><span>${esc(r[r.length-1][0])}</span></div></div>`;
}

/* what the latest call spent its time on: each paragraph goes to the topic its words match most */
const CO_TOPICS=[
  ['Margins & profitability', /\b(margins?|ebitda|profitab\w*|gross margin|operating leverage|bps|basis points|realisation|realization|pricing)\b/gi],
  ['Demand & revenue growth', /\b(demand|volumes?|growth|revenue|top ?line|sales|market share|offtake)\b/gi],
  ['Order book & execution', /\b(order ?book|order inflows?|orders?|tenders?|l1|execution|pipeline|bids?)\b/gi],
  ['Capex & capacity', /\b(capex|capacity|plant|expansion|utili[sz]ation|brownfield|greenfield|commission\w*|facility)\b/gi],
  ['New products & markets', /\b(new products?|launch\w*|exports?|international|geograph\w*|customers?|segments?|diversif\w*)\b/gi],
  ['Costs & raw materials', /\b(raw materials?|input costs?|commodit\w*|steel|copper|aluminium|freight|power cost|inflation)\b/gi],
  ['Working capital & debt', /\b(working capital|receivables?|debtors?|inventory|cash flow|debt|borrowings?|interest cost|liquidity)\b/gi],
  ['Guidance & outlook', /\b(guidance|outlook|target|next year|fy2\d|going forward|visibility|expect\w*)\b/gi],
];
function coTopics(call){
  if(!call || !call.structured) return null;
  const sp=call.speakers||{}, tot={}; let all=0;
  call.turns.forEach(t=>{ const role=(sp[t.s]||{}).role; if(role==='moderator'||role==='host') return;
    t.p.forEach(p=>{ const words=p.split(/\s+/).length; if(words<12) return;
      let best=null, bn=0; CO_TOPICS.forEach(([n,re])=>{ const c=(p.match(re)||[]).length; if(c>bn){ bn=c; best=n; } });
      if(best && bn>=2){ tot[best]=(tot[best]||0)+words; all+=words; } }); });
  if(!all) return null;
  return Object.entries(tot).map(([n,w])=>[n, w/all*100]).sort((a,b)=>b[1]-a[1]);
}
function coTopicsHtml(top){
  if(!top) return '';
  const colors=['#2563eb','#0891b2','#7c3aed','#db2777','#ea580c','#16a34a','#ca8a04','#64748b'];
  return `<div class="cp-topics"><p class="cp-lab">Discussed topics (% of call)</p>
    <div class="cp-tbar">${top.map(([n,p],i)=>`<i style="width:${p}%;background:${colors[i%8]}" title="${ea(n)} ${fmt(p,1)}%"></i>`).join('')}</div>
    <div class="cp-tleg">${top.map(([n,p],i)=>`<span><i style="background:${colors[i%8]}"></i>${esc(n)} <b>(${fmt(p,1)}%)</b></span>`).join('')}</div></div>`;
}
function coLatestCall(d){ const t=TR.cache[d.code]; return t && t.calls && t.calls.length ? t.calls[0] : null; }

/* The board's own read of the company -- why it is here and what could break it -- ahead of the numbers.
   Each note is cut to a few lines; the scorecard has all of it. */
function coClip(t, n){ t=String(t||'').trim(); if(t.length<=n) return esc(t); const c=t.slice(0,n), i=Math.max(c.lastIndexOf('. '), c.lastIndexOf('; ')); return esc(i>n*0.55?c.slice(0,i+1):c.replace(/\s+\S*$/,'')+'…'); }
function coResearch(d){
  const full='<button type="button" class="cp-more" data-cp-scorecard>Full scorecard →</button>';
  if(coUnreviewed(d)){
    return `<div class="cp-card cp-research cp-unrev"><div class="cp-card-h"><h3>Our research <span class="cp-pill">Not reviewed yet</span></h3>${full}</div>
      <p class="cp-sub">${d.screen==='auto'?`Added by the daily screen${d.added_on?' on '+esc(d.added_on):''}`:'Waiting in the candidates queue'}: it passes the board's number gates and states a moat in its own words. Nobody has checked that claim, so read it as a lead.</p>
      ${d.moat_note?`<div class="cp-notes"><div><p class="cp-lab">The moat, as the company states it</p><p>${coClip(d.moat_note,420)}</p></div></div>`:''}</div>`;
  }
  const warns=(d.warnings||[]).filter(Boolean), score=d.final_score;
  const notes=[
    [d.screen==='v4-moat'||d.screen==='v4-triage'?'The exclusivity claim':'The moat', d.moat_note, ''],
    ['Pricing power', d.pricing_power_note, ''],
    ['Why the market ignores it', d.why_obscure, ''],
    ['The biggest risk', d.risk_note, 'cp-risk'],
  ].filter(n=>n[1]);
  if(!notes.length && score==null) return '';
  return `<div class="cp-card cp-research"><div class="cp-card-h"><h3>Our research
        ${score!=null?`<span class="cp-pill cp-scorepill" title="The board's score after confidence and risk adjustments">${fmt(score,0)} / 100</span>`:''}
        ${d.rank?`<span class="cp-pill">Rank ${esc(d.rank)}</span>`:''}
        ${d.claim_grade?`<span class="cg ${CG[d.claim_grade]||'cg-none'}" title="How well the moat claim held up when checked">claim: ${esc(d.claim_grade)}</span>`:''}</h3>${full}</div>
    ${notes.length?`<div class="cp-notes">${notes.map(([l,t,c])=>`<div class="${c}"><p class="cp-lab">${esc(l)}</p><p>${coClip(t,420)}</p></div>`).join('')}</div>`:''}
    ${warns.length?`<ul class="cp-flags">${warns.slice(0,3).map(w=>`<li>${esc(w)}</li>`).join('')}${warns.length>3?`<li class="nd">+${warns.length-3} more in the scorecard</li>`:''}</ul>`:''}</div>`;
}

function coOverview(d,m){
  const r=coRes(d.code), q=r&&r.quarters, pr=coProf(d.code), act=coAct(d);
  const tiles=[
    ['Market Cap', coLakh(m.mcap)], ['Sales (TTM)', coLakh(m.rev)], ['PAT (TTM)', coLakh(m.pat)], ['P/E Ratio', fmt(m.pe,2)],
    ['P/B', m.pb!=null?fmt(m.pb,2)+'x':'—'], ['Industry P/E', fmt(coIndPE(d),1), 'Median P/E of board companies in the same industry'],
    ['Dividend Yield', m.dy!=null?fmt(m.dy,2)+'%':'—'], ['ROCE', m.roce!=null?fmt(m.roce,1)+'%':'—'], ['ROE', m.roe!=null?fmt(m.roe,1)+'%':'—'],
    ['Net Margin (TTM)', m.mgn!=null?fmt(m.mgn,1)+'%':'—'], ['Sales CAGR (3Y)', pctS(m.s3)], ['Sales CAGR (5Y)', pctS(m.s5)],
    ['PAT CAGR (3Y)', pctS(m.p3)], ['PAT CAGR (5Y)', pctS(m.p5)], ['Debt / Equity', m.de!=null?fmt(m.de,2)+'x':'—'],
    ['Promoter Holding', m.prom!=null?fmt(m.prom,2)+'%':'—'], ['52W High / Low', m.hi!=null?`₹${fmtI(m.hi)} / ₹${fmtI(m.lo)}`:'—'], ['Board score', m.score!=null?fmt(m.score,0)+' / 100':'—'],
  ];
  let latest='';
  if(q && q.sales && q.sales.length){
    const n=q.sales.length-1, y=n-4, p=q.periods[n];
    const ch=(a)=> a&&a[y] ? ((a[n]-a[y])/Math.abs(a[y]))*100 : null;
    const mg=q.net_profit[n]!=null&&q.sales[n]>0 ? q.net_profit[n]/q.sales[n]*100 : null;
    const mg0=y>=0&&q.net_profit[y]!=null&&q.sales[y]>0 ? q.net_profit[y]/q.sales[y]*100 : null;
    const call=coLatestCall(d), calls=trCalls(d.code);
    const ppt=(r.concalls||[]).find(c=>c.ppt);
    const yo=(v,u)=>v==null?'':`<small class="${v>=0?'ov-up':'ov-dn'}">${v>0?'+':''}${fmt(v,1)}${u} YoY</small>`;
    latest=`<div class="cp-card"><div class="cp-card-h"><h3>Latest Results <span class="cp-pill">${esc(coQ(p))}</span></h3><span class="cp-sub">Quarter ended ${esc(p)}</span></div>
      <div class="cp-lr">
        <div><span>Revenue</span><b>₹${fmtI(q.sales[n])} Cr</b>${yo(ch(q.sales),'%')}</div>
        <div><span>Net profit</span><b>₹${fmtI(q.net_profit[n])} Cr</b>${yo(ch(q.net_profit),'%')}</div>
        <div><span>Net margin</span><b>${mg!=null?fmt(mg,1)+'%':'—'}</b>${mg!=null&&mg0!=null?(b=>`<small class="${b>=0?'ov-up':'ov-dn'}">${b>0?'+':''}${fmtI(b)} bps YoY</small>`)((mg-mg0)*100):''}</div>
        <div><span>EPS</span><b>₹${fmt(q.eps&&q.eps[n],2)}</b>${yo(ch(q.eps),'%')}</div></div>
      <p class="cp-links">${call?`<a href="#" data-cp-go="concall">Summary</a><a href="#" data-tr-code="${ea(d.code)}" data-tr-ym="${ea(calls[0].ym)}">Transcript</a>`:''}
        ${ppt?`<a href="${ea(ppt.ppt)}" target="_blank" rel="noopener">Slides ↗</a>`:''}<a href="#" data-cp-go="financials">Financials</a></p>
      ${call?`<p class="cp-sub">From the ${esc(call.label)} earnings call${call.call_date?' ('+esc(rcDayLong(call.call_date))+')':''}:</p>${coTopicsHtml(coTopics(call))}`:''}</div>`;
  }
  const rc=OV.rescal ? rcFor(d) : null;
  const next = rc && rcDays(rc.date)>=-1 ? `<div class="cp-card cp-next"><span class="cp-lab">Next results</span><b>${esc(rcDayLong(rc.date))}</b> <span class="cp-sub">${esc(rc.result)} · ${rc.status==='confirmed'?'confirmed board meeting':rc.status==='expected'?'expected (last year\'s date)':'SEBI deadline'} · ${esc(rcIn(rc.date))}</span></div>` : '';
  const anns=act.announcements.slice(0,6);
  return `<div class="cp-metrics">${tiles.map(t=>coTile(...t)).join('')}</div>
    <div class="cp-grid"><div class="cp-main">${coResearch(d)}${latest}${coPriceChart(d)}
      ${pr && (pr.pros.length||pr.cons.length) ? `<div class="cp-card"><div class="cp-card-h"><h3>Strengths &amp; concerns</h3><span class="cp-sub">screener.in's automatic checks</span></div><div class="cp-pc">
        <div><p class="cp-lab ov-up">Strengths</p><ul>${pr.pros.map(x=>`<li>${esc(x)}</li>`).join('')||'<li class="nd">None flagged</li>'}</ul></div>
        <div><p class="cp-lab ov-dn">Concerns</p><ul>${pr.cons.map(x=>`<li>${esc(x)}</li>`).join('')||'<li class="nd">None flagged</li>'}</ul></div></div></div>`:''}${coNews(d)}</div>
    <aside class="cp-side">${next}
      <div class="cp-card"><h3>Company Overview</h3>${pr&&pr.about?`<p class="cp-about">${esc(pr.about)}</p>`:d.business?`<p class="cp-about">${esc(d.business)}</p>`:''}
        <dl class="cp-dl"><dt>Industry</dt><dd>${esc(shortT(base(d)))}</dd>${d.sector?`<dt>Sector</dt><dd>${esc(d.sector)}</dd>`:''}<dt>Market cap</dt><dd>${esc((coCapOf(m.mcap)||'—').replace(/^./,c=>c.toUpperCase()))} cap</dd>
          <dt>Links</dt><dd><a href="${ea(scrURL(d))}" target="_blank" rel="noopener">screener.in ↗</a>${exURL(d)?` · <a href="${ea(exURL(d))}" target="_blank" rel="noopener">exchange ↗</a>`:''}</dd></dl>
        <button type="button" class="btn cp-score" data-cp-scorecard>Open our research scorecard →</button></div>
      <div class="cp-card"><div class="cp-card-h"><h3>Filings &amp; announcements</h3><a href="#" data-cp-go="filings">All →</a></div>
        ${anns.length?`<ul class="cp-ann">${anns.map(a=>`<li><span>${esc(rcDayShort(a.date))}</span><a href="${ea(a.url)}" target="_blank" rel="noopener">${esc(a.category)}</a><small>${esc((a.summary||'').slice(0,140))}</small></li>`).join('')}</ul>`
          : '<p class="nd">No filings in the feed for this company in the last few months.</p>'}</div></aside></div>`;
}

function coConcall(d){
  const t=TR.cache[d.code], calls=(t&&t.calls)||[];
  if(!calls.length) return `<div class="cp-card"><p class="nd">No earnings-call transcript is on file for ${esc(d.name)}${((coRes(d.code)||{}).concalls||[]).length?' yet — the daily job adds it':' — the company has not filed one'}.</p></div>`;
  const call=calls.find(c=>c.ym===CO.call) || calls[0], sp=call.speakers||{};
  const top=coTopics(call);
  const g=((INTEL.gd&&INTEL.gd.companies&&INTEL.gd.companies[d.code])||{}).statements||[];
  const said=g.filter(s=>s.source===call.source);
  /* each analyst's first question of each exchange */
  const asks=[]; let prevChair=false;
  call.turns.forEach((tu,i)=>{ const role=(sp[tu.s]||{}).role;
    if(role==='analyst' && (prevChair || !asks.length || asks[asks.length-1].s!==tu.s)){ const txt=tu.p.join(' ');
      if(txt.split(/\s+/).length>=12) asks.push({s:tu.s, firm:(sp[tu.s]||{}).firm, i, txt:txt.length>420?txt.slice(0,419)+'…':txt}); }
    prevChair = role==='moderator'||role==='host'; });
  const mg=Object.entries(sp).filter(([n,v])=>v.role==='management');
  return `<div class="cp-card"><div class="cp-card-h"><h3>${esc(call.label)} earnings call</h3>
      <span><select class="gal-select" data-cp-call aria-label="Call">${calls.map(c=>`<option value="${ea(c.ym)}"${c===call?' selected':''}>${esc(c.label)} · ${esc(trDate(c))}</option>`).join('')}</select></span></div>
    <p class="cp-sub">Held ${esc(trDate(call))}${call.structured?` · ${call.turns.length} turns · ${asks.length} analyst questions`:''} · <a href="#" data-tr-code="${ea(d.code)}" data-tr-ym="${ea(call.ym)}">Read the full transcript →</a> · <a href="${ea(call.source)}" target="_blank" rel="noopener">PDF ↗</a></p>
    ${mg.length?`<p class="cp-who"><b>Management on the call:</b> ${mg.map(([n,v])=>`${esc(n)}${v.title?` <small>(${esc(v.title)})</small>`:''}`).join(', ')}</p>`:''}
    ${coTopicsHtml(top)}</div>
    ${said.length?`<div class="cp-card"><h3>Numbers management put on the table</h3><ul class="cp-quotes">${said.map(s=>`<li>“${esc(s.quote)}”${s.verify&&s.verify.status&&GT_STATUS[s.verify.status]?` <span class="gt-badge ${GT_STATUS[s.verify.status][1]}">${GT_STATUS[s.verify.status][0]}</span>`:''}</li>`).join('')}</ul>
      <p class="caveat">Forward-looking targets read from this call by the guidance tracker, with whether each came true once reported.</p></div>`:''}
    ${asks.length?`<div class="cp-card"><h3>What analysts asked</h3><ol class="cp-asks">${asks.map(a=>`<li><p class="cp-askby"><b>${esc(a.s)}</b>${a.firm?` · ${esc(a.firm)}`:''}</p><p>${esc(a.txt)}</p></li>`).join('')}</ol>
      <p class="caveat">Each analyst's opening question, as transcribed. Open the full transcript and click a name for the answers.</p></div>`:''}
    <p class="caveat">This summary is assembled from the transcript by rule — topics by keyword, questions as asked, targets from the guidance tracker — not written by a person or an AI.</p>`;
}

function coFilings(d){
  const calls=trCalls(d.code), res=coRes(d.code), act=coAct(d);
  const allCalls=(res&&res.concalls)||[];
  const callRows=allCalls.map(c=>{ const on=calls.find(x=>x.source===c.transcript);
    return `<tr><td>${esc(on?on.label:coQ(c.date))}</td><td>${esc(on?trDate(on):c.date)}</td>
      <td>${on?`<a href="#" data-tr-code="${ea(d.code)}" data-tr-ym="${ea(on.ym)}">Read transcript</a>`:'—'}</td>
      <td><a href="${ea(c.transcript)}" target="_blank" rel="noopener">PDF ↗</a></td><td>${c.ppt?`<a href="${ea(c.ppt)}" target="_blank" rel="noopener">Slides ↗</a>`:'—'}</td></tr>`; }).join('');
  const ann=act.announcements, deals=act.deals, ins=act.insider, since=coSince(act);
  const A=coMore('ann', ann, 25), D=coMore('deals', deals, 15), I=coMore('ins', ins, 15);
  const rt=deals.filter(x=>x.rt).length;
  return `<div class="cp-card"><h3>Earnings calls</h3>${callRows?`<div class="mv-tablewrap"><table class="mv-table"><thead><tr><th>Quarter</th><th>Call</th><th>Transcript</th><th>Original</th><th>Presentation</th></tr></thead><tbody>${callRows}</tbody></table></div>`:'<p class="nd">No earnings calls on file.</p>'}</div>
    <div class="cp-card"><h3>Filings &amp; announcements <span class="cp-sub">${fmtI(ann.length)} ${since}</span></h3>${ann.length?`<div class="mv-tablewrap"><table class="mv-table"><thead><tr><th>Date</th><th>Category</th><th>What it says</th><th></th></tr></thead><tbody>
      ${A.rows.map(a=>`<tr><td>${esc(rcDayShort(a.date))}</td><td>${esc(a.category)}</td><td class="cp-wrap">${esc(a.summary||'')}</td><td>${a.url?`<a href="${ea(a.url)}" target="_blank" rel="noopener">PDF ↗</a>`:''}</td></tr>`).join('')}</tbody></table></div>${A.btn}`:'<p class="nd">No filings on file for this company.</p>'}</div>
    <div class="cp-card"><h3>Bulk &amp; block deals <span class="cp-sub">${fmtI(deals.length)} ${since}${rt?` · ${rt} are same-day round trips, shown faded`:''}</span></h3>${deals.length?`<div class="mv-tablewrap"><table class="mv-table"><thead><tr><th>Date</th><th>Client</th><th>Side</th><th class="n">Qty</th><th class="n">Price</th><th class="n">₹ Cr</th></tr></thead><tbody>
      ${D.rows.map(x=>`<tr${x.rt?' class="cp-rt" title="Bought and sold the same day, ending flat"':''}><td>${esc(rcDayShort(x.date))}</td><td>${esc(x.client)}</td><td class="${x.side==='BUY'?'ov-up':'ov-dn'}">${esc(x.side)}</td><td class="n">${fmtI(+x.quantity)}</td><td class="n">${fmt(+x.price,2)}</td><td class="n">${fmt(+x.value_cr,2)}</td></tr>`).join('')}</tbody></table></div>${D.btn}`:'<p class="nd">No bulk or block deals on file for this company.</p>'}</div>
    <div class="cp-card"><h3>Insider trades <span class="cp-sub">${fmtI(ins.length)} ${since}</span></h3>${ins.length?`<div class="mv-tablewrap"><table class="mv-table"><thead><tr><th>Date</th><th>Person</th><th>Category</th><th>Type</th><th class="n">Qty</th><th class="n">₹ Cr</th><th>Mode</th></tr></thead><tbody>
      ${I.rows.map(x=>`<tr><td>${esc(rcDayShort(x.date))}</td><td>${esc(x.person)}</td><td>${esc(x.category)}</td><td class="${x.side==='BUY'?'ov-up':x.side==='SELL'?'ov-dn':''}">${esc(x.transaction_type)}</td><td class="n">${fmtI(+x.quantity)}</td><td class="n">${fmt(+x.value_cr,2)}</td><td>${esc(x.mode||'')}</td></tr>`).join('')}</tbody></table></div>${I.btn}`:'<p class="nd">No insider trades on file for this company.</p>'}</div>`;
}

function coTable(title, periods, rows, opts){
  opts=opts||{};
  if(!periods || !periods.length || !rows.length) return '';
  return `<div class="cp-card"><h3>${title}${opts.sub?` <span class="cp-sub">${opts.sub}</span>`:''}</h3><div class="mv-tablewrap"><table class="mv-table cp-fin"><thead><tr><th></th>${periods.map(p=>`<th class="n">${esc(p)}</th>`).join('')}</tr></thead><tbody>
    ${rows.map(([l,a,pct,bold])=>`<tr class="${bold?'cp-b':''}"><td>${esc(l)}</td>${periods.map((_,i)=>`<td class="n">${a&&a[i]!=null?(pct===2?fmt(a[i],2):pct?fmt(a[i],pct===3?2:0)+'%':fmtI(a[i])):'—'}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`;
}
function coFinancials(d){
  const r=coRes(d.code), pr=coProf(d.code);
  if(!r) return '<div class="cp-card"><p class="nd">No results on file for this company yet.</p></div>';
  const q=r.quarters, a=r.annual||{}, ft=CO.ft||'quarterly';
  const yoy=(arr)=>arr?arr.map((v,i)=>i>=4&&arr[i-4]>0&&v!=null?(v/arr[i-4]-1)*100:null):null;
  const plRows=x=>[['Sales',x.sales,0,1],['Expenses',x.expenses],['Operating profit',x.operating_profit,0,1],['OPM %',x.opm,1],['Other income',x.other_income],
    ['Interest',x.interest],['Depreciation',x.depreciation],['Profit before tax',x.pbt],['Tax %',x.tax_pct,1],['Net profit',x.net_profit,0,1],['EPS (₹)',x.eps,2]];
  const seg=`<div class="rc-seg cp-seg">${[['quarterly','Quarterly'],['annual','Annual P&L'],['balance','Balance sheet'],['cashflow','Cash flow'],['ratios','Ratios']].map(([k,l])=>`<button type="button" data-cp-ft="${k}" class="${ft===k?'on':''}">${l}</button>`).join('')}</div>`;
  let body='';
  if(ft==='quarterly') body=coTable('Quarterly results', q.periods, [...plRows(q), ['Sales YoY %', yoy(q.sales), 1], ['Profit YoY %', yoy(q.net_profit), 1]], {sub:`₹ Cr · ${r.basis||''}`})
    + `<div class="cp-card">${quarterlyHtml(d)}</div>`;
  else if(ft==='annual') body=coTable('Profit & loss', a.periods, [...plRows(a), ['Dividend payout %', a.payout_pct, 1]], {sub:`₹ Cr · fiscal years · ${r.basis||''}`});
  else { const t=pr&&pr[ft]; body = t ? coTable({balance:'Balance sheet',cashflow:'Cash flow',ratios:'Efficiency ratios'}[ft], t.periods, t.rows.map(([l,v])=>[l,v,ft==='ratios'?(/%/.test(l)?1:2):0,/^(total|net cash|free cash)/i.test(l)]), {sub: ft==='ratios'?'days, unless marked %':'₹ Cr'})
      : '<div class="cp-card"><p class="nd">Not on file yet — added with the next daily results refresh.</p></div>'; }
  return seg+body+`<p class="caveat">Figures from screener.in (${esc(r.basis||'consolidated')} where available), refreshed daily.</p>`;
}

function coOwnership(d){
  const pr=coProf(d.code), sh=pr&&pr.shareholding, m=coMetrics(d);
  const cur=[['Promoters',d.promoter_pct,'#2563eb'],['FIIs',d.fii_pct,'#7c3aed'],['DIIs',d.dii_pct,'#0891b2'],['Public',d.public_pct,'#94a3b8']].filter(x=>nz(x[1])!=null);
  const bar=cur.length?`<div class="cp-tbar big">${cur.map(([n,v,c])=>`<i style="width:${v}%;background:${c}" title="${n} ${fmt(v,2)}%"></i>`).join('')}</div>
    <div class="cp-tleg">${cur.map(([n,v,c])=>`<span><i style="background:${c}"></i>${n} <b>${fmt(v,2)}%</b></span>`).join('')}</div>`:'';
  let trend='';
  if(sh){ const rows=sh.rows.filter(r=>!/shareholders/i.test(r[0])).map(r=>[r[0],r[1],3]); const holders=sh.rows.find(r=>/shareholders/i.test(r[0]));
    trend=coTable('Shareholding pattern by quarter', sh.periods, holders?[...rows,[holders[0],holders[1],0]]:rows, {sub:'% of shares'});
    const p=coRow(sh,'promoters'); if(p&&p.length>=5){ const ch=p[p.length-1]-p[p.length-5]; trend=`<p class="cp-sub">Promoter holding ${ch>0?'up':ch<0?'down':'unchanged'} ${fmt(Math.abs(ch),2)} points over the last four quarters.</p>`+trend; } }
  return `<div class="cp-card"><h3>Who owns ${esc(d.name)}</h3>${bar}<p class="cp-sub">${d.num_shareholders?fmtI(d.num_shareholders)+' shareholders · ':''}Promoter holding ${m.prom!=null?fmt(m.prom,2)+'%':'—'}</p></div>${trend}
    ${coAct(d).insider.length||coAct(d).deals.length?`<p class="cp-sub">Insider trades and bulk/block deals are on the <a href="#" data-cp-go="filings">Transcripts &amp; Filings</a> tab.</p>`:''}`;
}

function coPeers(d){
  const peers=DATA.filter(x=>base(x)===base(d)).map(x=>({d:x,m:Object.assign(coMetrics(x),{ind_pe:coIndPE(x)})})).sort((a,b)=>(b.m.mcap||0)-(a.m.mcap||0));
  const cols=CO_COLS.filter(c=>['price','mcap','pe','pb','rev','pat','rev_yoy','pat_yoy','roe','mgn','score'].includes(c.k));
  return `<div class="cp-card"><h3>${esc(shortT(base(d)))} — ${peers.length} companies on the board</h3><div class="co-tablewrap"><table class="co-table"><thead><tr><th class="co-name-h">Company</th>${cols.map(c=>`<th><span>${esc(c.l)}</span>${c.u?`<small>${esc(c.u)}</small>`:''}</th>`).join('')}</tr></thead>
    <tbody>${peers.map(({d:x,m})=>`<tr data-co="${ea(x.code)}" class="${x.code===d.code?'cp-self':''}"><td class="co-name">${coAvatar(x)}<span>${esc(x.name)}</span></td>${cols.map(c=>`<td>${c.f(m[c.k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <p class="caveat">Peers are the board companies in the same industry, largest first. Click one to open its page.</p></div>`;
}

function coDocuments(d){
  const r=coRes(d.code), act=coAct(d), calls=(r&&r.concalls)||[];
  const docs=[];
  calls.forEach(c=>{ docs.push([c.date, 'Earnings call transcript', c.transcript]); if(c.ppt) docs.push([c.date, 'Investor presentation', c.ppt]); });
  const pdfs=act.announcements.filter(a=>a.url && /result|presentation|annual report|outcome|investor|analyst|credit rating/i.test(a.category)).slice(0,40);
  return `<div class="cp-card"><h3>Earnings calls &amp; presentations</h3>${docs.length?`<ul class="cp-docs">${docs.map(([dt,k,u])=>`<li><span>${esc(dt)}</span><a href="${ea(u)}" target="_blank" rel="noopener">${esc(k)} ↗</a></li>`).join('')}</ul>`:'<p class="nd">None on file.</p>'}</div>
    <div class="cp-card"><h3>Results, presentations &amp; other key filings</h3>${pdfs.length?`<ul class="cp-docs">${pdfs.map(a=>`<li><span>${esc(rcDayShort(a.date))}</span><a href="${ea(a.url)}" target="_blank" rel="noopener">${esc(a.category)} ↗</a></li>`).join('')}</ul>`:'<p class="nd">None in the NSE feed for the last few months.</p>'}</div>
    <div class="cp-card"><h3>Elsewhere</h3><ul class="cp-docs"><li><span>Financials</span><a href="${ea(scrURL(d))}" target="_blank" rel="noopener">screener.in ↗</a></li>${exURL(d)?`<li><span>Exchange</span><a href="${ea(exURL(d))}" target="_blank" rel="noopener">Quote &amp; filings on the exchange ↗</a></li>`:''}</ul></div>`;
}

/* ---------- Sector Strength: performance comparison chart ----------
   Each sector's own index (built from its members by app/sector_strength.py: equal weight or market-cap
   weight) against the Nifty 500, rebased to 0% at the start of the chosen range -- the TradingView
   "compare" view. Hover for every line's value on a day. */
const SSC={ind:null, range:'1Y', weight:'ew', hidden:new Set()};
const SSC_COLORS={nifty500:'var(--ink)', defence:'#2563eb', chemicals:'#db2777', healthcare:'#16a34a', 'capital-markets':'#ea580c', 'electrical-equipment':'#7c3aed', jewellery:'#ca8a04', 'specialty-chemicals':'#0891b2', machinery:'#be123c'};
const SSC_RANGES=[['1W',5],['1M',21],['3M',63],['6M',126],['YTD',0],['1Y',252],['2Y',504],['3Y',99999]];
async function sscLoad(){
  if(!SSC.ind){
    SSC.ind = await fetchJSON('/api/sector-strength/indices').catch(()=>({dates:[]}));
    Object.entries(SSC.ind.groups||{}).forEach(([k,g])=>{ if(g==='nse') SSC.hidden.add(k); });   /* 22 more lines on request */
  }
  return SSC.ind;
}
const SSC_PALETTE=['#0ea5e9','#f43f5e','#22c55e','#f59e0b','#8b5cf6','#14b8a6','#ef4444','#84cc16','#d946ef','#06b6d4','#a16207','#475569','#e11d48','#15803d','#9333ea','#c2410c','#0369a1','#65a30d','#be185d','#0f766e','#7c2d12','#4338ca'];
function sscColor(slug){
  if(SSC_COLORS[slug]) return SSC_COLORS[slug];
  const keys=Object.keys((SSC.ind&&SSC.ind.sectors)||{}).filter(k=>!SSC_COLORS[k]);
  return SSC_PALETTE[Math.max(0,keys.indexOf(slug))%SSC_PALETTE.length];
}
function sscStart(dates){
  const r=SSC_RANGES.find(x=>x[0]===SSC.range)||SSC_RANGES[4];
  if(r[0]==='YTD'){ const y=dates[dates.length-1].slice(0,4); const i=dates.findIndex(d=>d.slice(0,4)===y); return Math.max(0,i-1); }
  return Math.max(0, dates.length-1-r[1]);
}
/* series to draw: [{key,label,color,dash,vals}] -- vals as % change from the range start */
function sscSeries(only){
  const ind=SSC.ind, dates=ind.dates||[];
  const s0=sscStart(dates), out=[];
  const rebase=(arr)=>{ const a=arr.slice(s0); let last=null; const f=a.map(v=>{ if(v!=null) last=v; return last; });
    const b=f.find(v=>v!=null); return f.map(v=>v==null||b==null?null:(v/b-1)*100); };
  if(ind.nifty500 && ind.nifty500.length) out.push({key:'nifty500', label:'Nifty 500', color:SSC_COLORS.nifty500, dash:true, vals:rebase(ind.nifty500)});
  Object.entries(ind.sectors||{}).forEach(([slug,v])=>{
    if(only && slug!==only) return;
    out.push({key:slug, label:(ind.names||{})[slug]||slug, group:(ind.groups||{})[slug]||'theme', color:sscColor(slug), vals:rebase(v[SSC.weight]||v.ew)});
    if(only) out.push({key:slug+'-alt', label:((ind.names||{})[slug]||slug)+(SSC.weight==='ew'?' (market-cap weight)':' (equal weight)'), color:sscColor(slug), thin:true, vals:rebase(v[SSC.weight==='ew'?'cw':'ew'])});
  });
  return {dates:dates.slice(s0), series:out};
}
function sscHtml(only){
  if(!SSC.ind || !(SSC.ind.dates||[]).length) return '';
  return `<div class="cp-card ssc"><div class="cp-card-h"><h3>${only?'Performance vs Nifty 500':'Sector performance vs Nifty 500'}</h3>
      <span class="ssc-ctl"><span class="cp-range">${SSC_RANGES.map(([k])=>`<button type="button" data-sscr="${k}" class="${SSC.range===k?'on':''}">${k}</button>`).join('')}</span>
      <span class="cp-range"><button type="button" data-sscw="ew" class="${SSC.weight==='ew'?'on':''}" title="Each liquid stock counts the same">Equal weight</button><button type="button" data-sscw="cw" class="${SSC.weight==='cw'?'on':''}" title="Bigger companies count more">Market-cap weight</button></span></span></div>
    <div class="ssc-legend" id="ssc-legend"></div>
    <div class="ssc-box" id="ssc-box" data-only="${ea(only||'')}"></div>
    <p class="caveat">Each sector line is an index built from the sector's own listed stocks — every liquid member's daily move (₹1 Cr+ average daily turnover), equal-weighted or weighted by market cap — set to 0% at the start of the range, beside the Nifty 500 index. Splits and bonuses are taken out of the prices. Members are today's list for the whole period, so a company that has since left the sector isn't in its past.</p></div>`;
}
function sscWire(root){
  root.querySelectorAll('[data-sscr]').forEach(b=>b.onclick=()=>{ SSC.range=b.dataset.sscr; root.querySelectorAll('[data-sscr]').forEach(x=>x.classList.toggle('on',x===b)); sscDraw(); });
  root.querySelectorAll('[data-sscw]').forEach(b=>b.onclick=()=>{ SSC.weight=b.dataset.sscw; root.querySelectorAll('[data-sscw]').forEach(x=>x.classList.toggle('on',x===b)); sscDraw(); });
  sscDraw();
}
function sscDraw(){
  const box=document.getElementById('ssc-box'); if(!box) return;
  const only=box.dataset.only||null, {dates, series}=sscSeries(only);
  const vis=series.filter(s=>only || !SSC.hidden.has(s.key));
  const W=Math.max(320, box.clientWidth||900), H=Math.max(240, Math.min(420, Math.round(W*0.42))), L=8, R=64, T=12, B=26;
  const all=vis.flatMap(s=>s.vals.filter(v=>v!=null));
  let lo=Math.min(0,...all), hi=Math.max(0,...all); if(hi-lo<1){ hi+=1; lo-=1; }
  const pad=(hi-lo)*0.06; lo-=pad; hi+=pad;
  const n=dates.length, x=i=>L+(W-L-R)*(n>1?i/(n-1):0), y=v=>T+(H-T-B)*(1-(v-lo)/(hi-lo));
  const step=[1,2,5,10,20,25,50,100,200,500].find(s=>(hi-lo)/s<=7)||1000;
  let grid='';
  for(let v=Math.ceil(lo/step)*step; v<=hi; v+=step){ grid+=`<line x1="${L}" x2="${W-R}" y1="${y(v)}" y2="${y(v)}" class="${v===0?'zero':''}"/><text x="${W-R+6}" y="${y(v)+4}">${v>0?'+':''}${v}%</text>`; }
  const ticks=Math.max(1,Math.min(6, n-1, Math.floor((W-L-R)/95))); let xl='';
  for(let k=0;k<=ticks;k++){ const i=Math.round(k*(n-1)/Math.max(1,ticks)); const d=new Date(dates[i]+'T00:00:00Z');
    xl+=`<text x="${x(i)}" y="${H-6}" text-anchor="${k===0?'start':k===ticks?'end':'middle'}">${d.toLocaleDateString('en-IN',{month:'short',year:n>300?'2-digit':undefined,day:n<=70?'numeric':undefined,timeZone:'UTC'})}</text>`; }
  const path=s=>{ let d='', pen=false; s.vals.forEach((v,i)=>{ if(v==null){ pen=false; return; } d+=(pen?'L':'M')+x(i).toFixed(1)+','+y(v).toFixed(1); pen=true; }); return d; };
  const lines=vis.map(s=>`<path d="${path(s)}" style="stroke:${s.color}" class="${s.dash?'dash':''}${s.thin?' thin':''}"/>`).join('');
  /* end labels, nudged apart so they don't overlap */
  const ends=vis.map(s=>{ const v=[...s.vals].reverse().find(t=>t!=null); return {s, v, yy:v==null?null:y(v)}; }).filter(e=>e.v!=null).sort((a,b)=>a.yy-b.yy);
  for(let i=1;i<ends.length;i++) if(ends[i].yy-ends[i-1].yy<15) ends[i].yy=ends[i-1].yy+15;
  const tags=ends.map(e=>`<g class="ssc-tag" transform="translate(${W-R+2},${e.yy-9})"><rect width="${R-4}" height="18" rx="4" style="fill:${e.s.color}"/><text x="${(R-4)/2}" y="13" text-anchor="middle">${e.v>0?'+':''}${fmt(e.v,1)}%</text></g>`).join('');
  box.innerHTML=`<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" class="ssc-svg"><g class="ssc-grid">${grid}</g><g class="ssc-x">${xl}</g><g class="ssc-lines">${lines}</g>${tags}
    <line class="ssc-cross" id="ssc-cross" y1="${T}" y2="${H-B}" x1="0" x2="0" visibility="hidden"/><rect class="ssc-hit" x="${L}" y="${T}" width="${W-L-R}" height="${H-T-B}"/></svg><div class="ssc-tip" id="ssc-tip" hidden></div>`;
  const chip=s=>`<button type="button" class="ssc-chip${!only&&SSC.hidden.has(s.key)?' off':''}" data-sscl="${ea(s.key)}"><i style="background:${s.color}" class="${s.dash?'dash':''}${s.thin?' thin':''}"></i>${esc(s.label)}</button>`;
  const nse=series.filter(s=>s.group==='nse');
  document.getElementById('ssc-legend').innerHTML = only ? series.map(chip).join('')
    : series.filter(s=>s.group!=='nse').map(chip).join('')
      + (nse.length?`<div class="ssc-legrow"><span class="cp-lab">NSE sectors</span><button type="button" class="bp-link" data-sscall="1">show all</button><button type="button" class="bp-link" data-sscall="0">hide all</button></div>${nse.map(chip).join('')}`:'');
  if(!only) document.querySelectorAll('[data-sscl]').forEach(b=>b.onclick=()=>{ const k=b.dataset.sscl; SSC.hidden.has(k)?SSC.hidden.delete(k):SSC.hidden.add(k); sscDraw(); });
  document.querySelectorAll('[data-sscall]').forEach(b=>b.onclick=()=>{ nse.forEach(s=>{ b.dataset.sscall==='1'?SSC.hidden.delete(s.key):SSC.hidden.add(s.key); }); sscDraw(); });
  const svg=box.querySelector('svg'), hit=box.querySelector('.ssc-hit'), cross=document.getElementById('ssc-cross'), tip=document.getElementById('ssc-tip');
  const move=ev=>{
    const rc=svg.getBoundingClientRect(), px=(ev.clientX-rc.left)*W/rc.width;
    const i=Math.max(0,Math.min(n-1,Math.round((px-L)/((W-L-R)/Math.max(1,n-1)))));
    cross.setAttribute('x1',x(i)); cross.setAttribute('x2',x(i)); cross.setAttribute('visibility','visible');
    const rows=vis.map(s=>({s,v:s.vals[i]})).filter(r=>r.v!=null).sort((a,b)=>b.v-a.v);
    tip.innerHTML=`<b>${esc(rcDayLong(dates[i]))}</b>`+rows.map(r=>`<div><i style="background:${r.s.color}"></i>${esc(r.s.label)}<span class="${r.v>=0?'ov-up':'ov-dn'}">${r.v>0?'+':''}${fmt(r.v,2)}%</span></div>`).join('');
    tip.hidden=false;
    const left=(x(i)/W)*rc.width; tip.style.left = (left > rc.width/2 ? left - tip.offsetWidth - 12 : left + 12) + 'px';
  };
  hit.addEventListener('mousemove', move);
  hit.addEventListener('touchmove', e=>{ if(e.touches[0]) move(e.touches[0]); }, {passive:true});
  hit.addEventListener('mouseleave', ()=>{ tip.hidden=true; cross.setAttribute('visibility','hidden'); });
}
window.addEventListener('resize', ()=>{ clearTimeout(SSC.rtl); SSC.rtl=setTimeout(()=>{ if(VIEW==='sstrength'){ const b=document.getElementById('ss-body'); if(b){ ssiWire(b); ssbhWire(b); } } },220); });
window.addEventListener('resize', ()=>{ clearTimeout(SSC.rt); SSC.rt=setTimeout(()=>{ if(document.getElementById('ssc-box')) sscDraw(); },200); });


/* ==================================================================
   Results Preview -- app/results_preview.py: for companies reporting in the next three weeks, the chance
   growth speeds up and profit rises, an expected growth figure and the reasons; a scorecard that grades
   every prediction once the result is out; and the walk-forward backtest. A preview, never a buy list. */
const RPVB={rows:null, busy:false, test:'post', group:'', q:'', qtr:'', sort:'score', page:1};
const RPV={data:null, tab:new URLSearchParams(location.hash.slice(1)).get('pt')||'upcoming', open:null, q:'', scope:'board', live:null, rd:{side:'', q:'', scope:'all', sort:'date'}, chk:{q:'', res:null, busy:false}};
async function openRPreview(){
  const body=document.getElementById('rpv-body');
  if(!RPV.data){
    body.innerHTML='<p class="view-hint">Loading…</p>';
    try{ RPV.data=await fetchJSON('/api/results-preview'); }catch(e){ RPV.data=null; }
    if(!RPV.data || !RPV.data.asof){ body.innerHTML='<p class="view-hint">The first preview is built by the nightly run.</p>'; return; }
  }
  rpvRender();
  /* on results day, the live move from Zerodha (the same snapshot Sector Strength uses) */
  const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
  if((RPV.data.upcoming||[]).some(r=>r.date===today) && !RPV.liveAsked){
    RPV.liveAsked=true;
    try{ const L=await fetchJSON('/api/sector-strength/live'); if(L && ['live','closed'].includes(L.status)){ RPV.live=L; if(VIEW==='rpreview') rpvRender(); } }catch(e){}
  }
}
const rpvPct=p=>p==null?'—':Math.round(p*100)+'%';
const rpvDate=d=>d?new Date(d+'T00:00:00Z').toLocaleDateString('en-IN',{weekday:'short',day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}):'—';
/* "filed 2:51 PM" -- during market hours the move is that day's; after 3:30 PM it is the next session's */
const rpvFiled=f=>{ if(!f||f.length<16||f.slice(11,16)==='00:00') return ''; const [h,m]=f.slice(11,16).split(':').map(Number); return `filed ${rpvDate(f.slice(0,10)).replace(/^\w+, /,'')} ${(h%12)||12}:${String(m).padStart(2,'0')} ${h<12?'AM':'PM'}`; };
const rpvMove=(raw)=>raw==null?'—':`<span class="rpv-rd ${raw>0?'up':'dn'}">${raw>0?'▲ up':'▼ down'} ${raw>0?'+':''}${fmt(raw,2)}%</span>`;
function rpvBar(p){
  if(p==null) return '—';
  const v=Math.round(p*100), w=Math.abs(v-50), left=v>=50?50:v;
  return `<span class="rpv-bar" title="${v}% chance"><i style="left:${left}%;width:${w}%" class="${v>=50?'up':'dn'}"></i><b class="mid"></b></span><span class="rpv-pv ${v>=60?'ov-up':v<=40?'ov-dn':''}">${v}%</span>`;
}
function rpvVerdict(r){
  const a=r.p_accel, pr=r.p_profit;
  if(a>=.6 && pr>=.6) return ['Likely strong','up'];
  if(a<=.4 && pr<=.4) return ['Likely weak','dn'];
  if(pr>=.65) return ['Profit likely up','up'];
  if(pr<=.35) return ['Profit at risk','dn'];
  if(a>=.6) return ['Growth may speed up','up'];
  if(a<=.4) return ['Growth may slow','dn'];
  return ['No clear call',''];
}
/* the chart going in: what the market is already pricing in */
function rpvChart(c){
  if(!c || c.ret20==null) return '—';
  const tag = (c.ret20>=8 || (c.hi1m!=null && c.hi1m>=-2 && c.ret20>0)) ? ['priced in','dn'] : (c.ret20<=-8 || (c.hi1m!=null && c.hi1m<=-10)) ? ['low expectations','up'] : ['neutral',''];
  return `<span class="${c.ret20>0?'ov-up':'ov-dn'}">${c.ret20>0?'+':''}${fmt(c.ret20,1)}%</span> vs mkt<small>${c.hi1m!=null?`${fmt(Math.abs(c.hi1m),1)}% ${c.hi1m<0?'below':'above'} 1-mo high`:''} · <span class="rpv-ctag ${tag[1]}">${tag[0]}</span></small>`;
}
/* only shown once the backtest says it beats guessing: ranking (AUC) 0.56+ and more right than the usual outcome */
function rpvReactOk(){ const r=(RPV.data.backtest||{}).react||{}; return r.auc!=null && r.auc>=0.56 && r.hit>r.always_majority+1; }
function rpvRender(){
  const d=RPV.data, body=document.getElementById('rpv-body'), b=d.backtest||{}, sc=d.scorecard||{};
  document.getElementById('rpv-asof').textContent=`Updated ${rcDayLong(d.asof)} · learns from ${fmtI(d.inputs?.companies||0)} companies`;
  const tabs=[['upcoming',`Upcoming results <small>${(d.upcoming||[]).length}</small>`],['reported',`Just reported <small>${(d.reported||[]).length}</small>`],['check','Check a stock'],['resday',`Result day: who beat <small>${(d.recent||[]).length}</small>`],['scorecard',`Scorecard <small>${(sc.rows||[]).length}</small>`],['backtest','Backtest'],['after','After the result'],['pead','Earnings drift strategy']];
  const bAcc=b.accel||{}, bPro=b.profit||{};
  const strip=`<div class="rpv-strip">
      <div><span>Profit up/down, backtest</span><b>${bPro.hit!=null?bPro.hit+'%':'—'}</b><small>right · vs ${bPro.always_majority??'—'}% by always guessing the usual</small></div>
      <div><span>Growth faster/slower, backtest</span><b>${bAcc.hit!=null?bAcc.hit+'%':'—'}</b><small>right · vs ${bAcc.always_majority??'—'}% by always guessing the usual</small></div>
      <div><span>Live scorecard</span><b>${(sc.profit||{}).n?((sc.profit||{}).hit+'%'):'—'}</b><small>${(sc.profit||{}).n?`profit calls right, ${sc.profit.n} graded`:`${d.pending||0} predictions waiting for results`}</small></div>
    </div>`;
  let html=strip+`<div class="dl-tabs" role="tablist">${tabs.map(([k,l])=>`<button class="dl-tab${RPV.tab===k?' on':''}" type="button" data-rpvt="${k}" role="tab" aria-selected="${RPV.tab===k}">${l}</button>`).join('')}</div>`;
  if(RPV.tab==='upcoming') html+=rpvUpcoming(d);
  else if(RPV.tab==='scorecard') html+=rpvScorecard(sc, d);
  else if(RPV.tab==='after') html+=rpvAfter(b);
  else if(RPV.tab==='resday') html+=rpvResDay(d);
  else if(RPV.tab==='reported') html+=rpvReported(d);
  else if(RPV.tab==='check') html+=rpvCheck(d);
  else if(RPV.tab==='pead') html+=rpvPead();
  else html+=rpvBacktest(b, d);
  html+=`<p class="caveat">A research preview, not advice or a buy list. It reads only what was public before each result — four quarters of results, management's guidance and what was said on the last earnings call, new-capacity and order-win filings (order values read from the filings), input-commodity prices, peers that already reported, and the chart going in — and is checked every night against what companies then reported.</p>`;
  body.innerHTML=html;
  body.querySelectorAll('[data-rpvt]').forEach(x=>x.onclick=()=>{ RPV.tab=x.dataset.rpvt; rpvRender(); syncURL(); });
  body.querySelectorAll('[data-rpvs]').forEach(x=>x.onclick=()=>{ RPV.scope=x.dataset.rpvs; rpvRender(); });
  body.querySelectorAll('[data-rpvo]').forEach(x=>x.onclick=e=>{ if(e.target.closest('a')) return; RPV.open = RPV.open===x.dataset.rpvo ? null : x.dataset.rpvo; rpvRender(); });
  const q=document.getElementById('rpv-q'); if(q) q.oninput=()=>{ clearTimeout(RPV.t); RPV.t=setTimeout(()=>{ RPV.q=q.value.trim().toLowerCase(); rpvRender(); const n=document.getElementById('rpv-q'); n.focus(); n.setSelectionRange(n.value.length,n.value.length); },150); };
  body.querySelectorAll('[data-co]').forEach(a=>a.onclick=e=>{ e.preventDefault(); e.stopPropagation(); openCompanyPage(a.dataset.co); });
  rpvWireResDay(body); rpvWireCheck(body); rpvWireBt(body); rpvWirePead(body); rpvWireRep(body);
}
/* ---- SRWD SUE and EAR calculators (india_pead_screener's SQLite via /api/pead/calc) */
const PCALC={q:'', res:null, busy:false, actual:'', sret:'', bret:'', q5:null, q5busy:false};
const pcQ=d=>{ if(!d) return '—'; const m=+d.slice(5,7), y=+d.slice(0,4); return `${['Mar','Jun','Sep','Dec'][Math.floor((m-1)/3)]} ${y}`; };
function pcNum(v,dp=2){ return v==null||isNaN(v)?'—':fmt(v,dp); }
function pcCalc(){
  const P=PCALC, r=P.res;
  let body='';
  if(P.busy) body='<p class="view-hint">Calculating…</p>';
  else if(r&&r.error) body=`<p class="view-hint">${esc(r.error)}</p>`;
  else if(r&&r.matches) body=r.matches.length?`<p class="cp-sub">Pick one:</p><div class="pc-matches">${r.matches.map(m=>`<button type="button" class="btn" data-pcpick="${ea(m.symbol)}">${esc(m.symbol)} · ${esc(m.name||'')}</button>`).join('')}</div>`:'<p class="view-hint">No company found (banks, NBFCs, insurers and utilities are outside the strategy).</p>';
  else if(r&&r.symbol){
    const f=r.forecast||{}, cut=r.cuts||{}, h=r.history||[], last=h[0]||{}, grp=r.group||{};
    const metric=(f.metric||last.metric||'net_profit')==='eps'?'EPS (₹)':'Net profit (₹ cr)';
    const recent=last.announcement_date && (Date.now()-new Date(last.announcement_date))/864e5<=20;
    // --- SUE calculator: the quarter just reported (if recent), else the upcoming one with a what-if
    const sueCut=recent&&grp.sue_q5!=null?grp.sue_q5:cut.sue;
    const exp=recent?last.expected:f.expected, sig=recent?last.sigma:f.sigma, base=recent?null:f.base, dr=recent?last.drift:f.drift;
    const act=P.actual!==''?parseFloat(P.actual):(recent?last.actual:null);
    let sue=null; if(act!=null&&!isNaN(act)&&exp!=null&&sig) sue=Math.max(-10,Math.min(10,(act-exp)/sig));
    if(recent&&P.actual===''&&last.sue!=null) sue=last.sue;
    const need=exp!=null&&sig&&sueCut!=null?exp+sueCut*sig:null;
    const sueFinal=recent&&P.actual===''&&last.sue_q!=null;
    const sueQ5=sueFinal?last.sue_q===5:(sue!=null&&sueCut!=null?sue>=sueCut:null);
    const sueWhy=recent&&P.actual===''&&last.sue==null?(last.sue_reason||'no SUE'):'';
    const sueCard=`<div class="pc-panel"><h4>SRWD SUE calculator <small>${esc(recent?pcQ(last.quarter_end_date)+' (just reported)':pcQ(f.quarter_end_date)+' (upcoming)')}</small></h4>
      <table class="pc-kv">
        ${recent?'':`<tr><td>Same quarter last year</td><td>${pcNum(base)}</td></tr>`}
        <tr><td>Drift <small>avg YoY change, last 4 quarters</small></td><td>${dr!=null&&dr>0?'+':''}${pcNum(dr)}</td></tr>
        <tr><td><b>Expected</b> <small>last year + drift</small></td><td><b>${pcNum(exp)}</b></td></tr>
        <tr><td>σ <small>sd of ${recent?last.n_errors:f.n_errors} earlier forecast errors</small></td><td>${pcNum(sig)}</td></tr>
        <tr><td>Q5 entry level <small>${recent&&grp.sue_q5!=null?'its reporting week':'typical, recent weeks'}</small></td><td>SUE ≥ ${pcNum(sueCut)}</td></tr>
        <tr><td><b>${metric} needed for Q5</b>${need==null&&!sig?'<small>needs σ: at least 4 earlier forecast errors</small>':''}</td><td><b>${pcNum(need)}</b></td></tr>
        <tr><td>Actual ${metric}${recent&&last.actual_source==='claude'?'<small class="pc-src">read by Claude from the filing on '+esc(last.announcement_date||'')+'</small>':recent&&last.actual_source?'<small>'+esc(last.actual_source==='screener'?'screener.in':'NSE XBRL')+'</small>':''}</td><td><input type="number" step="any" id="pc-act" class="pc-in" placeholder="${recent&&last.actual!=null?pcNum(last.actual):'enter when out'}" value="${ea(P.actual)}"></td></tr>
        <tr class="pc-res"><td><b>SUE</b></td><td><b>${sue==null?(sueWhy?esc(sueWhy):'—'):(sue>0?'+':'')+fmt(sue,2)}</b></td></tr>
      </table>
      <div class="pc-verdict ${sueQ5==null?'':sueQ5?'ok':'no'}">${sueQ5==null?'Enter the actual figure to score it':sueFinal?(sueQ5?'✓ SUE quintile 5':`✗ Not quintile 5 (quintile ${last.sue_q})`):(sueQ5?'✓ Above the Q5 entry level':'✗ Below the Q5 entry level')+'<small> — final once its reporting week is ranked</small>'}</div></div>`;
    // --- EAR calculator: the latest announcement's 3-day move vs Nifty 500, or a what-if
    const earCut=recent&&grp.ear_q5!=null?grp.ear_q5:cut.ear;
    let ear=recent?last.ear:null, sr=recent?last.stock_ret3:null, br=recent?last.bench_ret3:null;
    const sofar=recent&&ear==null&&last.ear_sofar!=null;          // window still open: the move so far, filled in automatically
    if(sofar){ ear=last.ear_sofar; sr=last.stock_ret_sofar; br=last.bench_ret_sofar; }
    if(P.sret!==''){ sr=parseFloat(P.sret)/100; br=P.bret!==''?parseFloat(P.bret)/100:0; ear=sr-br; }
    const earFinal=recent&&P.sret===''&&last.ear_q!=null;
    const earQ5=earFinal?last.ear_q===5:(ear!=null&&earCut!=null?ear>=earCut:null);
    const earCard=`<div class="pc-panel"><h4>EAR calculator <small>${recent?`reaction ${esc(rpvDate(last.announcement_date_used||''))}`:'next result'}</small></h4>
      <table class="pc-kv">
        <tr><td>Window <small>close t0−1 → close t0+1</small></td><td>${recent&&last.price_date_minus1?(sofar?`${esc(last.price_date_minus1)} → ${esc(last.sofar_date)} <small>so far</small>`:`${esc(last.price_date_minus1)} → ${esc(last.price_date_plus1)}`):'—'}</td></tr>
        <tr><td>Stock 3-day return${sofar?'<small>so far</small>':''}</td><td><b>${sr!=null?ssSigned(sr*100,2):'—'}</b></td></tr>
        <tr><td>Nifty 500 3-day return${sofar?'<small>so far</small>':''}</td><td><b>${br!=null?ssSigned(br*100,2):'—'}</b></td></tr>
        <tr><td><small>Try other returns (optional)</small></td><td><input type="number" step="any" id="pc-sret" class="pc-in" placeholder="stock %" value="${ea(P.sret)}"> <input type="number" step="any" id="pc-bret" class="pc-in" placeholder="Nifty %" value="${ea(P.bret)}"></td></tr>
        <tr><td>Q5 entry level</td><td>EAR ≥ ${earCut!=null?'+'+fmt(earCut*100,2)+'%':'—'}</td></tr>
        <tr class="pc-res"><td><b>EAR</b>${sofar?'<small>so far — final after the session following the result</small>':''}</td><td><b>${ear==null?(recent&&last.ear_reason?esc(last.ear_reason):'—'):(ear>0?'+':'')+fmt(ear*100,2)+'%'}</b></td></tr>
      </table>
      <div class="pc-verdict ${earQ5==null?'':earQ5?'ok':'no'}">${earQ5==null?'Known after the session following the result':sofar&&P.sret===''?(earQ5?'↗ On track for the Q5 entry level':'↘ Below the Q5 entry level so far')+'<small> — the window closes after the next session</small>':earFinal?(earQ5?'✓ EAR quintile 5':`✗ Not quintile 5 (quintile ${last.ear_q})`):(earQ5?'✓ Above the Q5 entry level':'✗ Below the Q5 entry level')+'<small> — final once its reporting week is ranked</small>'}</div></div>`;
    const both=sueQ5===true&&earQ5===true, fin=sueFinal&&earFinal;
    const inter=`<div class="pc-inter ${both?'ok':sueQ5===false||earQ5===false?'no':''}">${both?`<b>${esc(r.symbol)} ${fin?'sits at the intersection':'is on course for the intersection'}: SUE Q5 and EAR Q5</b> — the strategy buys it on day +2${fin?'':' if its reporting week’s ranking confirms it'}.`:sueQ5===false||earQ5===false?`<b>Not at the intersection</b> — it needs both SUE and EAR in quintile 5.`:'The intersection needs both calculators in quintile 5.'}</div>`;
    const rows=h.map(x=>`<tr><td>${esc(pcQ(x.quarter_end_date))}</td><td>${esc(x.announcement_date||'—')}${x.announcement_time?`<small>${esc(x.announcement_time)}</small>`:''}</td><td class="n">${pcNum(x.actual)}${x.actual_source==='claude'?'<small class="pc-src">Claude</small>':''}</td><td class="n">${pcNum(x.expected)}</td>
      <td class="n"><b>${x.sue==null?'—':(x.sue>0?'+':'')+fmt(x.sue,2)}</b>${x.sue==null&&x.sue_reason?`<small>${esc(x.sue_reason)}</small>`:''}</td><td class="n">${x.sue_q??'—'}</td>
      <td class="n">${x.ear==null?'—':(x.ear>0?'+':'')+fmt(x.ear*100,2)+'%'}</td><td class="n">${x.ear_q??'—'}</td><td>${x.qualifies?'<span class="al-chip al-dbuy">Q5 ∩ Q5</span>':''}</td>
      <td class="n">${x.car21==null?'—':ssSigned(x.car21*100,1)}</td><td class="n">${x.car61==null?'—':ssSigned(x.car61*100,1)}</td></tr>`).join('');
    body=`<div class="pc-head"><b class="mv-tick">${esc(r.symbol)}</b> ${esc(r.name||'')} <small class="cp-sub">${esc((r.sector||'').replace(/-/g,' '))} · engine updated ${esc((r.updated_at||'').slice(0,16).replace('T',' '))} UTC</small></div>
      <div class="pc-grid">${sueCard}${earCard}</div>${inter}
      <h4 class="rpp-sub">Stored history (SQLite) — last ${h.length} quarters</h4>
      <div class="mv-tablewrap"><table class="mv-table rpv-t"><thead><tr><th>Quarter</th><th>Announced</th><th class="n">Actual</th><th class="n">Expected</th><th class="n">SUE</th><th class="n">SUE Q</th><th class="n">EAR</th><th class="n">EAR Q</th><th></th><th class="n">CAR +2..+21</th><th class="n">CAR +2..+61</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }
  return `<div class="cp-card pc-card"><h3>SRWD SUE &amp; EAR calculators</h3>
    <p class="cp-sub">Enter a company. <b>SUE</b> = (actual − expected) ÷ σ, where expected = the same quarter last year + drift (average year-on-year change of the last 4 quarters) and σ = the standard deviation of the stock's own earlier forecast errors. <b>EAR</b> = the stock's return from the close before the reaction session to the close after it, minus the Nifty 500's. Quintiles are ranked among stocks reporting the same week; a stock qualifies when both are in quintile 5. Every score is stored in the engine's SQLite database.</p>
    <div class="mv-toolbar"><input type="search" id="pc-q" class="mv-search" placeholder="Company name or NSE symbol" value="${ea(P.q)}"><button type="button" class="btn" id="pc-go">Calculate</button></div>
    ${body}</div>`;
}
function pcQ5Card(){
  const P=PCALC;
  if(!P.q5){ if(!P.q5busy){ P.q5busy=true; fetchJSON('/api/pead/q5?days=120').then(j=>{P.q5=j;}).catch(()=>{P.q5={rows:[]};}).finally(()=>{P.q5busy=false; if(RPV.tab==='pead') rpvRender();}); } return ''; }
  const s=P.q5.stats||{}, rows=P.q5.rows||[];
  if(!rows.length&&!s.q5) return '';
  return `<div class="cp-card"><h3>At the intersection — SUE Q5 ∩ EAR Q5, last ${P.q5.days} days <small class="cp-sub">${rows.length} stocks</small></h3>
    <p class="cp-sub">All history in the database: ${fmtI(s.q5||0)} intersections; average return vs Nifty 500 from day +2 to +61: <b>${s.q5_car61==null?'—':ssSigned(s.q5_car61*100,2)}</b> (beat it ${s.q5_beat61==null?'—':Math.round(s.q5_beat61*100)+'%'} of the time) against ${s.all_car61==null?'—':ssSigned(s.all_car61*100,2)} for every ranked result.</p>
    <div class="mv-tablewrap"><table class="mv-table rpv-t"><thead><tr><th>Company</th><th>Reaction</th><th class="n">SUE</th><th class="n">EAR</th><th class="n">Profit<small>actual vs expected</small></th><th class="n">CAR +2..+21</th><th class="n">CAR +2..+61</th></tr></thead><tbody>
    ${rows.map(x=>`<tr><td><a href="#" data-pcpick="${ea(x.symbol)}"><b class="mv-tick">${esc(x.symbol)}</b></a><span class="mv-name">${esc(x.name||'')}</span></td><td>${esc(rpvDate(x.announcement_date_used||''))}<small>${esc(pcQ(x.quarter_end_date))}</small></td>
      <td class="n">+${fmt(x.sue,2)}</td><td class="n">${ssSigned(x.ear*100,2)}</td><td class="n">${pcNum(x.actual,1)}<small>vs ${pcNum(x.expected,1)}</small></td>
      <td class="n">${x.car21==null?'—':ssSigned(x.car21*100,1)}</td><td class="n">${x.car61==null?'—':ssSigned(x.car61*100,1)}</td></tr>`).join('')}</tbody></table></div></div>`;
}
function pcWire(body){
  const P=PCALC, go=async(q)=>{ P.q=q; P.actual=P.sret=P.bret=''; if(!q) return; P.busy=true; rpvRender(); try{ P.res=await fetchJSON('/api/pead/calc?q='+encodeURIComponent(q)); }catch(e){ P.res={error:'Could not reach the calculator.'}; } P.busy=false; rpvRender(); document.querySelector('.pc-card')?.scrollIntoView({block:'start'}); };
  const q=document.getElementById('pc-q'); if(q) q.onkeydown=e=>{ if(e.key==='Enter') go(q.value.trim()); };
  const b=document.getElementById('pc-go'); if(b) b.onclick=()=>go(document.getElementById('pc-q').value.trim());
  body.querySelectorAll('[data-pcpick]').forEach(x=>x.onclick=e=>{ e.preventDefault(); go(x.dataset.pcpick); });
  [['pc-act','actual'],['pc-sret','sret'],['pc-bret','bret']].forEach(([id,k])=>{ const el=document.getElementById(id); if(el) el.onchange=()=>{ P[k]=el.value; rpvRender(); }; });
}
/* ---- Earnings drift (PEAD): Quantpedia's post-earnings-announcement strategy, long only (app/pead.py) */
const RPVP={data:null, busy:false, show:'all', q:''};
function rpvPeadChart(curve){
  if(!curve||curve.length<2) return '';
  const W=800,H=230,P=34, xs=curve.map((_,i)=>i), ys=curve.flatMap(c=>[c[1],c[2]]);
  const lo=Math.min(0,...ys), hi=Math.max(0,...ys), sx=i=>P+(W-P-8)*i/(curve.length-1), sy=v=>8+(H-8-22)*(hi-v)/((hi-lo)||1);
  const line=k=>curve.map((c,i)=>`${i?'L':'M'}${sx(i).toFixed(1)},${sy(c[k]).toFixed(1)}`).join('');
  const ticks=[lo,0,hi].filter((v,i,a)=>a.indexOf(v)===i).map(v=>`<line x1="${P}" x2="${W-8}" y1="${sy(v)}" y2="${sy(v)}" stroke="var(--grid)"/><text x="${P-4}" y="${sy(v)+4}" text-anchor="end" font-size="11" fill="var(--ink2)">${v>0?'+':''}${Math.round(v)}%</text>`).join('');
  const lab=[0,Math.floor(curve.length/2),curve.length-1].map(i=>`<text x="${sx(i)}" y="${H-4}" text-anchor="${i===0?'start':i===curve.length-1?'end':'middle'}" font-size="11" fill="var(--ink2)">${esc(rpvDate(curve[i][0]))}</text>`).join('');
  const last=curve[curve.length-1];
  return `<svg viewBox="0 0 ${W} ${H}" class="rpp-chart" role="img" aria-label="Strategy vs Nifty 500">${ticks}${lab}
    <path d="${line(2)}" fill="none" stroke="#94a3b8" stroke-width="1.6"/><path d="${line(1)}" fill="none" stroke="#16a34a" stroke-width="2.2"/></svg>
    <div class="rpp-legend"><span><i style="background:#16a34a"></i>Strategy ${ssSigned(last[1],1)}</span><span><i style="background:#94a3b8"></i>Nifty 500 ${ssSigned(last[2],1)}</span><span class="cp-sub">equal weight across every position held that day; cash when none</span></div>`;
}
function rpvPeadRows(rows, live){
  const sg=v=>v==null?'—':`<span class="${v>0?'ov-up':v<0?'ov-dn':''}">${v>0?'+':''}${fmt(v,2)}%</span>`;
  return `<div class="mv-tablewrap"><table class="mv-table rpv-table"><thead><tr><th>Company</th><th>Result</th><th class="n">SUE<small>profit surprise, σ</small></th><th class="n">EAR<small>3-day move vs Nifty 500</small></th>
    <th class="n">Bought<small>open, 2nd session</small></th><th class="n">${live?'Now':'Sold'}</th><th class="n">Return</th><th class="n">vs Nifty 500</th><th class="n">Sessions<small>of 60</small></th></tr></thead><tbody>
    ${rows.map(r=>`<tr><td>${r.code?`<a href="#" data-co="${ea(r.code)}" class="rpv-co"><b class="mv-tick">${esc(r.symbol)}</b></a>`:`<b class="mv-tick">${esc(r.symbol)}</b>`}<span class="mv-name">${esc(r.name)}</span><small>${esc(r.sector||'')}</small></td>
      <td>${esc(r.q)}<small>filed ${esc(rpvDate((r.filed||'').slice(0,10)))}</small></td>
      <td class="n"><b>${r.sue!=null?(r.sue>0?'+':'')+fmt(r.sue,2):'—'}</b><small>profit ${r.np!=null?fmt(r.np,1):'—'} vs ${r.exp!=null?fmt(r.exp,1):'—'} cr expected</small></td>
      <td class="n">${sg(r.ear)}</td>
      <td class="n">${r.entry!=null?'₹'+fmt(r.entry,2):'—'}<small>${esc(rpvDate(r.entry_date||''))}</small></td>
      <td class="n">${r.last!=null?'₹'+fmt(r.last,2):'—'}<small>${esc(rpvDate(r.last_date||''))}</small></td>
      <td class="n"><b>${sg(r.ret)}</b></td><td class="n">${sg(r.xs)}</td><td class="n">${r.held??'—'}</td></tr>`).join('')}
    </tbody></table></div>`;
}
function rpvPead(){
  const P=RPVP;
  if(!P.data){
    if(!P.busy){ P.busy=true; fetchJSON('/api/results-preview/pead').then(j=>{P.data=j;}).catch(()=>{P.data={error:'Could not load the strategy.'};}).finally(()=>{P.busy=false; if(RPV.tab==='pead') rpvRender();}); }
    return '<p class="view-hint">Loading the earnings-drift strategy…</p>';
  }
  const d=P.data;
  if(d.error||!d.asof) return `<p class="view-hint">${esc(d.error||'The strategy is built with the nightly results run — not built yet.')}</p>`;
  const s=d.summary||{}, cuts=d.cuts||{}, cv=d.curve||[], last=cv[cv.length-1];
  const sg=(v,dp=2)=>v==null?'—':`${v>0?'+':''}${fmt(v,dp)}%`;
  const tile=(l,v,sub)=>`<div><span>${l}</span><b>${v}</b><small>${sub}</small></div>`;
  let maxdd=0, peak=1; cv.forEach(c=>{ const n=1+c[1]/100; peak=Math.max(peak,n); maxdd=Math.min(maxdd,n/peak-1); });
  const intro=`<div class="rpv-post-intro"><b>Earnings drift (PEAD), long only.</b> Stocks whose profit beat their own trend by the widest margin <i>and</i> that the market bid up hardest around the announcement tend to keep drifting higher for weeks (<a href="${esc(d.source)}" target="_blank" rel="noopener">Quantpedia: post-earnings announcement effect ↗</a>). The rules, run automatically on every NSE result:
    <ol class="rpp-rules">
      <li><b>Universe:</b> NSE companies with quarterly results; financials (banks, NBFCs, insurers) and utilities (power, water, city gas) left out (${fmtI((d.rules||{}).excluded||0)} companies); stocks under ₹${fmt((d.rules||{}).min_price||100,0)} skipped.</li>
      <li><b>SUE — the profit surprise:</b> expected profit = the same quarter last year + the average year-on-year change of the last 4 quarters (seasonal random walk with drift); SUE = (actual − expected) ÷ the standard deviation of those year-on-year changes.</li>
      <li><b>EAR — the price reaction:</b> the stock's move over the session before, the reaction session and the one after, minus the Nifty 500.</li>
      <li><b>Buy:</b> top fifth on both, using the <i>previous</i> results season's cut-offs (now SUE ≥ ${cuts.sue??'—'}, EAR ≥ ${cuts.ear!=null?'+'+cuts.ear+'%':'—'}, from ${esc(cuts.from||'—')} results) — at the open of the 2nd session after the announcement, equal weight.</li>
      <li><b>Sell:</b> after ${(d.rules||{}).hold||60} sessions (about a quarter).</li>
    </ol></div>`;
  const strip=`<div class="rpv-strip rpp-strip">
    ${tile('Closed trades', fmtI(s.c_n||0), `${fmtI(s.open||0)} held now · ${fmtI(s.trades||0)} in all`)}
    ${tile('Win rate', s.c_win!=null?s.c_win+'%':'—', `closed above the buy price · ${s.c_beat??'—'}% beat the Nifty 500`)}
    ${tile('Average trade', sg(s.c_avg), `median ${sg(s.c_median)} · ${sg(s.c_avg_cost)} after ${(d.rules||{}).cost}% costs`)}
    ${tile('vs Nifty 500', sg(s.c_xs), 'average per trade, same 60 sessions')}
    ${tile('Portfolio', last?sg(last[1],1):'—', `Nifty 500 ${last?sg(last[2],1):'—'} · worst fall ${fmt(maxdd*100,1)}%`)}
  </div>`;
  const buy=(d.to_buy||[]), hold=(d.holdings||[]), watch=(d.watch||[]);
  const M=d.morning||[], E=d.early||{}, ef=E.fifths||[], e5=ef.find(x=>x.sq===5)||{}, e1=ef.find(x=>x.sq===1)||{};
  const mcall={buy:['Buy at the open','al-dbuy'],avoid:['Avoid','al-dsell'],none:['No signal',''],track:['Watch the reaction','al-vcp']};
  const mrow=r=>`<tr><td>${r.code?`<a href="#" data-co="${ea(r.code)}" class="rpv-co"><b class="mv-tick">${esc(r.symbol)}</b></a>`:`<b class="mv-tick">${esc(r.symbol)}</b>`}<span class="mv-name">${esc(r.name)}</span><small>${esc(r.sector||'')}</small></td>
      <td><span class="al-chip ${mcall[r.call][1]}">${mcall[r.call][0]}</span>${r.cheap?'<small>under ₹100 — skipped</small>':''}</td>
      <td>${esc(r.q)}<small>${esc(rpvFiled(r.filed))}</small></td>
      <td class="n"><b>${r.sue>0?'+':''}${fmt(r.sue,2)}</b><small>fifth ${r.sq} of 5</small></td>
      <td class="n">${r.np!=null?fmt(r.np,1):'—'} cr<small>expected ${r.exp!=null?fmt(r.exp,1):'—'} cr${r.src==='claude'?' · read by Claude from the filing':''}</small></td>
      <td class="n">${r.price!=null?'₹'+fmt(r.price,2):'—'}</td>
      <td>${r.reacted?(r.call==='track'?`<small>Reacted ${esc(rcDayShort(r.reaction_day))} (filed in market hours). Move so far ${r.ear_sofar==null?'—':ssSigned(r.ear_sofar,2)} vs the +${r.ear_needed??'—'}% needed — ${r.on_track?'<b class="ov-up">on track</b>':'not there yet'}; the full strategy buys on ${esc(rcDayShort(r.buy_day))} if the 3-day move holds above it.</small>`:`<small>Reacted ${esc(rcDayShort(r.reaction_day))} (filed in market hours).</small>`)
        :(r.sq===5&&!r.cheap?`<small>Full strategy: also buy on day +2 if the 3-day move reaches +${r.ear_needed??'—'}% vs Nifty 500</small>`:'')}</td></tr>`;
  const M0=M.filter(r=>!r.reacted), M1=M.filter(r=>r.reacted);
  const mBuy=M0.filter(r=>r.call==='buy'), mAvoid=M0.filter(r=>r.call==='avoid'), mNone=M0.filter(r=>r.call==='none');
  const rOrder={track:0,avoid:1,none:2}, M1s=M1.slice().sort((a,b)=>rOrder[a.call]-rOrder[b.call]||b.sue-a.sue);
  const morning=`<div class="cp-card rpp-morning"><h3>Before the open — ${esc(rpvDate(d.next_session))} <small class="cp-sub">${M0.length} results filed since the last close · updated ${esc((d.generated_at||'').replace('T',' ').slice(0,16))} IST</small></h3>
    <p class="cp-sub">Results filed after the close react in the next session. Each is scored overnight on its profit surprise (SUE) against this season's cut-offs: <b>top fifth → buy at the 9:15 open</b> and hold 60 sessions (the early version of the strategy), <b>bottom fifth → avoid</b>. Backtest, 3 years: top fifth ${e5.win??'—'}% closed higher after 60 sessions, average ${ssSigned(e5.avg,2)} (${ssSigned(e5.xs,2)} vs Nifty 500); bottom fifth ${e1.win??'—'}%, average ${ssSigned(e1.avg,2)} (${ssSigned(e1.xs,2)} vs Nifty 500).</p>
    ${M0.length?`<div class="mv-tablewrap"><table class="mv-table rpv-table"><thead><tr><th>Company</th><th>Call</th><th>Result</th><th class="n">SUE<small>profit surprise</small></th><th class="n">Net profit<small>vs expected</small></th><th class="n">Last close</th><th></th></tr></thead><tbody>
      ${[...mBuy,...mAvoid,...mNone].map(mrow).join('')}</tbody></table></div>`:'<p class="view-hint">No results filed since the last close have numbers on file yet — the overnight runs (about 9:45 PM, 11:15 PM, 1:45 AM, 5:15 AM and 7:45 AM IST) fill this in before the open.</p>'}
    ${M1.length?`<h4 class="rpp-sub">Already reacted — filed during market hours (${M1.length})</h4><div class="mv-tablewrap"><table class="mv-table rpv-table"><thead><tr><th>Company</th><th>Call</th><th>Result</th><th class="n">SUE<small>profit surprise</small></th><th class="n">Net profit<small>vs expected</small></th><th class="n">Last close</th><th></th></tr></thead><tbody>
      ${M1s.map(mrow).join('')}</tbody></table></div>`:''}</div>`;
  const earlyBt=ef.length?`<div class="cp-card"><h3>Early version — decided before 9 AM on the profit surprise alone, bought at the reaction-day open, held 60 sessions</h3>
    <table class="mv-table rpv-t"><thead><tr><th>SUE fifth</th><th class="n">Trades</th><th class="n">Win rate</th><th class="n">Average</th><th class="n">Median</th><th class="n">vs Nifty 500</th></tr></thead><tbody>
    ${ef.map(x=>`<tr${x.sq===5?' class="rpp-hl"':''}><td>${x.sq===5?'Top fifth — buy':x.sq===1?'Bottom fifth — avoid':'Fifth '+x.sq}</td><td class="n">${fmtI(x.n||0)}</td><td class="n">${x.win??'—'}%</td><td class="n">${sg(x.avg)}</td><td class="n">${sg(x.median)}</td><td class="n">${sg(x.xs)}</td></tr>`).join('')}</tbody></table>
    <p class="cp-sub" style="margin-top:6px">Top fifth by season: ${(E.seasons||[]).map(x=>`${esc(x.q)} ${sg(x.avg,1)}`).join(' · ')}. It trades ~3× as many stocks as the full strategy for a similar average; the full strategy waits for the price reaction to confirm.</p></div>`:'';
  const earlyHold=(E.holdings||[]).length?`<div class="cp-card"><h3>Early version — held now <small class="cp-sub">${E.holdings.length} positions</small></h3>${rpvPeadRows(E.holdings, true)}</div>`:'';
  const buyCard=`<div class="cp-card"><h3>Full strategy — buy at the next open <small class="cp-sub">${buy.length?buy.length+' qualified':'none qualified tonight'}</small></h3>
    ${buy.length?buy.map(r=>`<div class="rpp-buy"><b class="mv-tick">${esc(r.symbol)}</b> ${esc(r.name)} · ${esc(r.q)} · SUE <b>+${fmt(r.sue,2)}</b> · EAR <b>${sg(r.ear)}</b></div>`).join(''):'<p class="cp-sub">A stock qualifies once its results are out and the session after the reaction has closed; it is bought at the open of the following session.</p>'}</div>`;
  const watchCard=watch.length?`<div class="cp-card"><h3>Watching — big profit surprise, reaction still coming in <small class="cp-sub">${watch.length}</small></h3>
    <div class="mv-tablewrap"><table class="mv-table rpv-t"><thead><tr><th>Company</th><th>Result</th><th class="n">SUE</th><th class="n">Move so far<small>vs Nifty 500</small></th></tr></thead><tbody>
    ${watch.map(r=>`<tr><td><b class="mv-tick">${esc(r.symbol)}</b><span class="mv-name">${esc(r.name)}</span></td><td>${esc(r.q)}<small>filed ${esc(rpvDate((r.filed||'').slice(0,10)))}</small></td><td class="n">+${fmt(r.sue,2)}</td><td class="n">${sg(r.ear_sofar)}</td></tr>`).join('')}</tbody></table></div>
    <p class="cp-sub" style="margin-top:6px">They need the 3-day move to reach the EAR cut-off (${cuts.ear!=null?'+'+cuts.ear+'%':'—'}) by the close of the session after the reaction.</p></div>`:'';
  const cmp=`<div class="cp-card"><h3>Does the combination matter? — 60-session returns of closed trades</h3>
    <table class="mv-table rpv-t"><thead><tr><th>Group</th><th class="n">Trades</th><th class="n">Win rate</th><th class="n">Average</th><th class="n">Median</th><th class="n">vs Nifty 500<small>average</small></th></tr></thead><tbody>
    ${(d.compare||[]).map((x,i)=>`<tr${i===0?' class="rpp-hl"':''}><td>${esc(x.group)}</td><td class="n">${fmtI(x.n||0)}</td><td class="n">${x.win??'—'}%</td><td class="n">${sg(x.avg)}</td><td class="n">${sg(x.median)}</td><td class="n">${sg(x.xs)}</td></tr>`).join('')}</tbody></table></div>`;
  const heat=v=>v==null?'':`background:${v>=0?`rgba(22,163,74,${Math.min(.45,Math.abs(v)/20)})`:`rgba(220,38,38,${Math.min(.45,Math.abs(v)/20)})`}`;
  const grid=`<div class="cp-card"><h3>Every SUE × EAR bucket — average 60-session return vs Nifty 500</h3>
    <div class="mv-tablewrap"><table class="mv-table rpp-grid"><thead><tr><th>SUE fifth ↓ / EAR fifth →</th>${[1,2,3,4,5].map(k=>`<th class="n">EAR ${k}${k===5?' (top)':k===1?' (bottom)':''}</th>`).join('')}</tr></thead><tbody>
    ${(d.grid||[]).map(g=>`<tr><td>SUE ${g.sq}${g.sq===5?' (top)':g.sq===1?' (bottom)':''}</td>${g.cells.map((c,j)=>`<td class="n${g.sq===5&&j===4?' rpp-pick':''}" style="${heat(c.xs)}"><b>${sg(c.xs,1)}</b><small>${c.win??'—'}% up · ${fmtI(c.n)}</small></td>`).join('')}</tr>`).join('')}
    </tbody></table></div><p class="cp-sub" style="margin-top:6px">Outlined: the bucket the strategy buys.</p></div>`;
  const coh=`<div class="cp-card"><h3>By results season</h3><table class="mv-table rpv-t"><thead><tr><th>Results for</th><th class="n">Trades</th><th class="n">Still held</th><th class="n">Win rate</th><th class="n">Average</th><th class="n">vs Nifty 500</th></tr></thead><tbody>
    ${(d.cohorts||[]).map(x=>`<tr><td>${esc(x.q)}</td><td class="n">${fmtI(x.n)}</td><td class="n">${fmtI(x.open)}</td><td class="n">${x.win}%</td><td class="n">${sg(x.avg)}</td><td class="n">${sg(x.xs)}</td></tr>`).join('')}</tbody></table>
    <p class="cp-sub" style="margin-top:6px">Each season's cut-offs come from the season before (${(d.seasons||[]).map(x=>`${esc(x.q)}: SUE ≥ ${x.sue_cut}, EAR ≥ +${x.ear_cut}%`).join(' · ')}).</p></div>`;
  const q=P.q.toLowerCase();
  const tr=(d.trades||[]).filter(r=>(P.show==='all'||(P.show==='open'?r.stage==='open':r.stage==='closed')) && (!q||`${r.symbol} ${r.name}`.toLowerCase().includes(q)));
  const trades=`<div class="cp-card"><h3>Every trade <small class="cp-sub">${fmtI(tr.length)}</small></h3>
    <div class="mv-toolbar"><div class="rc-seg" role="group">${[['all','All'],['closed','Closed'],['open','Held now']].map(([k,l])=>`<button type="button" data-rpps="${k}" class="${P.show===k?'on':''}">${l}</button>`).join('')}</div>
    <input type="search" id="rpp-q" class="mv-search" placeholder="Find a stock" value="${ea(P.q)}"></div>
    ${rpvPeadRows(tr.slice(0,300), false)}${tr.length>300?`<p class="cp-sub">Showing the latest 300.</p>`:''}</div>`;
  return intro+morning+pcCalc()+pcQ5Card()+strip+buyCard+(hold.length?`<div class="cp-card"><h3>Held now <small class="cp-sub">${hold.length} positions, equal weight</small></h3>${rpvPeadRows(hold, true)}</div>`:'')+watchCard
    +`<div class="cp-card"><h3>The portfolio vs the Nifty 500</h3>${rpvPeadChart(cv)}</div>`+cmp+earlyBt+earlyHold+grid+coh+trades
    +`<p class="cp-sub">Backtest caveats: ${(d.cohorts||[]).length} results seasons — profits before Sep 2023 come from the companies' NSE XBRL filings (kept only where they match screener.in's numbers on the overlapping quarters), later ones from screener.in; one bad season still moves a short record a lot. Prices are split-adjusted closes and opens; companies that later delisted are missing (survivorship), which flatters every group alike. Costs are a flat ${(d.rules||{}).cost}% per round trip. A research strategy, not advice.</p>`;
}
function rpvWirePead(body){
  pcWire(body);
  body.querySelectorAll('[data-rpps]').forEach(x=>x.onclick=()=>{ RPVP.show=x.dataset.rpps; rpvRender(); });
  const q=document.getElementById('rpp-q'); if(q) q.oninput=()=>{ clearTimeout(RPVP.t); RPVP.t=setTimeout(()=>{ RPVP.q=q.value.trim(); rpvRender(); const n=document.getElementById('rpp-q'); if(n){ n.focus(); n.setSelectionRange(n.value.length,n.value.length); } },200); };
}
/* ---- the overnight read: results filed out of market hours, scored on the actual numbers before the next open.
   A date picker shows any earlier filing day: /api/results-preview/reported (the live reads kept each evening,
   and before the live read began, the walk-forward backtest's reads). */
const RPVR={date:'', days:null, rows:{}, busy:false};   // date '' = the latest few days, else one filing day
function rpvRepDays(){
  if(RPVR.days || RPVR.busy) return;
  RPVR.busy=true;
  fetchJSON('/api/results-preview/reported').then(j=>{ RPVR.days=j.days||[]; }).catch(()=>{ RPVR.days=[]; })
    .finally(()=>{ RPVR.busy=false; if(RPV.tab==='reported') rpvRender(); });
}
function rpvRepLoad(date){
  RPVR.date=date;
  if(!date || RPVR.rows[date]){ rpvRender(); return; }
  RPVR.rows[date]=null; rpvRender();
  fetchJSON('/api/results-preview/reported?date='+encodeURIComponent(date)).then(j=>{ RPVR.rows[date]=j.rows||[]; if(j.days) RPVR.days=j.days; })
    .catch(()=>{ RPVR.rows[date]=[]; }).finally(()=>{ if(RPV.tab==='reported' && RPVR.date===date) rpvRender(); });
}
function rpvRepRow(r, sg){
  return `<tr><td><b>${esc(rpvDate(r.filed.slice(0,10)))}</b><small>${esc(r.quarter)}${r.half?' half-year':''} · ${esc(rpvFiled(r.filed).replace(/^filed \S+ \S+ \S+ /,''))}${r.in_hours?' · in market hours':''}${r.call==='backtest'?' · <span title="Read by the backtest model, fitted only on earlier quarters — the live read started later">backtest read</span>':''}</small></td>
      <td>${r.code?`<a href="#" data-co="${ea(r.code)}" class="rpv-co"><b class="mv-tick">${esc(r.symbol)}</b></a>`:`<b class="mv-tick">${esc(r.symbol)}</b>`}<span class="mv-name">${esc(r.name)}</span><small>${esc(r.sector||'')}</small></td>
      <td class="n"><b>${sg(r.sales_g)}</b><small>${r.last_g==null?'':'was '+sg(r.last_g)}</small></td>
      <td class="n">${r.profit_g==null?(r.np!=null&&r.np0!=null&&r.np0<=0?(r.np>0?'<span class="ov-up">loss → profit</span>':'<span class="ov-dn">still a loss</span>'):'—'):`<b class="${r.profit_g>0?'ov-up':'ov-dn'}">${sg(r.profit_g)}</b>`}</td>
      <td class="n">${r.margin_ch==null?'—':`${r.margin_ch>0?'+':''}${fmt(r.margin_ch,1)} pts`}</td>
      <td class="rpv-readc"><span class="rpv-call ${r.tone}">${esc(r.verdict)}</span><small><b>${rpvPct(r.p_up)}</b> chance it closes up · ${esc(r.action)}</small></td>
      <td class="rpv-readc">${rpvClaude(r.claude)}</td>
      <td class="n">${r.exp?`${sg(r.exp.gap)}<small>then ${sg(r.exp.oc)}</small>`:'—'}</td>
      <td class="n">${r.result?`<span class="rpv-rd ${r.result.move>0?'up':'dn'}">${sg(r.result.gap)} · ${r.result.move>0?'▲':'▼'} ${sg(r.result.move,2)}</span><small>${esc(rpvDate(r.result.date))}</small>`:'<span class="cp-sub">next session</span>'}</td></tr>`;
}
function rpvRepBar(){
  rpvRepDays();
  const days=(RPVR.days||[]).map(x=>x.date), cur=RPVR.date, today=dhIso(new Date());
  const prev=cur?days.filter(x=>x<cur).pop():days[days.length-1];   // from the latest view, ◀ opens the last day on file
  const next=cur?days.find(x=>x>cur):null;
  const span=days.length?`${fmtI(days.length)} filing days on file · ${esc(rpvDate(days[0]))} – ${esc(rpvDate(days[days.length-1]))}`:(RPVR.days?'no earlier days on file yet':'loading the days on file…');
  return `<div class="mv-toolbar rpv-datebar">
      <button type="button" class="btn" data-repgo="${ea(prev||'')}" ${prev?'':'disabled'} title="The previous day with results filed">◀ Previous day</button>
      <label class="rpv-chkdate"><span>Filed on</span><input type="date" id="rpv-repd" class="gal-select" value="${ea(cur||'')}" ${days.length?`min="${days[0]}" max="${days[days.length-1]}"`:''}></label>
      <button type="button" class="btn" data-repgo="${ea(next||'')}" ${next?'':'disabled'} title="The next day with results filed">Next day ▶</button>
      <button type="button" class="btn${cur===today?' on':''}" data-repgo="${ea(today)}" title="Results filed today (IST)">Today</button>
      <button type="button" class="btn" data-repgo="" ${cur?'':'disabled'} title="Back to the last few days">Latest</button>
      <span class="cp-sub">${span}</span></div>`;
}
function rpvReported(d){
  const pb=(d.backtest||{}).post||{}, live=pb.live||{};
  const sg=(v,dp=1)=>v==null?'—':`${v>0?'+':''}${fmt(v,dp)}%`;
  const fifths=pb.fifths||[], top=fifths[0], bot=fifths[fifths.length-1];
  const intro=`<div class="rpv-post-intro"><b>The overnight read.</b> Most companies file results after the 3:30 PM close, so the numbers are public before the next morning's open. Each one is scored on what it actually reported — sales and profit vs a year ago, against last quarter's pace, margins, a swing into loss or profit — plus the stock's trend and its own result-day record.
    In the backtest (${fmtI(pb.n||0)} out-of-hours results; ranking quality ${pb.auc??'—'} vs ${pb.pre_auc??'—'} before the numbers were known): the strongest fifth closed up ${top?top.up+'%':'—'} of the time next session (opening gap ${top?sg(top.gap):'—'}), the weakest fifth ${bot?bot.up+'%':'—'} (gap ${bot?sg(bot.gap):'—'}).
    <b>Most of the move is in the opening gap</b>: from the open, even strong results slipped ${top?sg(top.oc):'—'} that day on average, while weak ones kept falling (${bot?sg(bot.oc):'—'}, ${bot?sg(bot.o3):'—'} over 3 sessions).
    ${live.called?`<br>Live record so far: <b>${live.right} of ${live.called}</b> directional reads right.`:''}
    <br><span class="rpv-fresh">Read last updated <b>${d.generated_at?new Date(d.generated_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',hour:'numeric',minute:'2-digit'}):'—'} IST</b> · refreshed through the night (about 9:45 PM, 11:15 PM, 1:45 AM, 5:15 AM and 7:45 AM) so it is ready before the 9:15 AM open.</span></div>`;
  const scope=`<div class="mv-toolbar"><div class="rc-seg" role="group" aria-label="Companies"><button type="button" data-rpvs="board" class="${RPV.scope==='board'?'on':''}">Board companies</button><button type="button" data-rpvs="all" class="${RPV.scope==='all'?'on':''}">All listed</button></div></div>`;
  const head=intro+rpvRepBar()+scope;
  let src, note='';
  const today=dhIso(new Date());
  if(RPVR.date===today){
    // today: the evening reads already in the latest list, plus anything the per-day file has (same filing kept once)
    const seen=new Set(), key=r=>r.symbol+'|'+r.filed;
    src=[...(d.reported||[]).filter(r=>(r.filed||'').slice(0,10)===today), ...(RPVR.rows[today]||[])].filter(r=>!seen.has(key(r)) && seen.add(key(r)));
    note=`<p class="cp-sub">${src.length?`<b>${fmtI(src.length)}</b> results filed <b>today, ${esc(rpvDate(today))}</b>${RPVR.rows[today]==null?' · checking for more…':''}`:(RPVR.rows[today]==null?'Loading today’s results…':`No results with numbers on file for today (${esc(rpvDate(today))}) yet — reads appear the evening a company reports (about 9:45 PM, 11:15 PM and overnight). Results filed after the close are read before the next open.`)}</p>`;
  } else if(RPVR.date){
    src=RPVR.rows[RPVR.date];
    if(src==null) return head+'<p class="view-hint">Loading…</p>';
    const nb=src.filter(r=>r.call==='backtest').length, liveFrom=((RPVR.days||[]).find(x=>x.live)||{}).date;
    note=`<p class="cp-sub">${src.length?`<b>${fmtI(src.length)}</b> results filed on <b>${esc(rpvDate(RPVR.date))}</b>`:`No results on file for ${esc(rpvDate(RPVR.date))} — use ◀ / ▶ to jump to the nearest filing day`}${nb?`. ${nb===src.length?'All':fmtI(nb)} of them are <b>backtest reads</b>: the live read began${liveFrom?' on '+esc(rpvDate(liveFrom)):' later'}, so earlier days show what the walk-forward model (fitted only on earlier quarters) read — out-of-hours filings only, without margins or the sales pace`:''}.</p>`;
  } else src=d.reported||[];
  const all=src.filter(r=>RPV.scope==='all'||r.board);
  if(!all.length) return head+note+(RPVR.date?(src.length?'<p class="view-hint">None of these are board companies — switch to All listed.</p>':'')
    :'<p class="view-hint">No results filed in the last few days with numbers on file yet — reads appear the evening a company reports (runs at 9:30 PM and 11:30 PM IST, and again overnight). Pick an earlier day above.</p>');
  return head+note+`<div class="mv-tablewrap"><table class="mv-table rpv-table"><thead><tr><th>Filed</th><th>Company</th><th class="n">Sales<small>YoY · last qtr</small></th><th class="n">Profit<small>YoY</small></th><th class="n">Margin<small>vs a year ago</small></th>
      <th>Overnight read<small>chance it closes up next session</small></th><th>Claude's read of the filing<small>on trial — see Backtest</small></th><th class="n">Expected<small>gap · open→close</small></th><th class="n">What happened<small>gap · day</small></th></tr></thead><tbody>
    ${all.map(r=>rpvRepRow(r, sg)).join('')}
    </tbody></table></div>
    <p class="cp-sub" style="margin-top:8px">“Expected” is the median opening gap and open-to-close move of past results that were read alike. Results filed during market hours partly moved the stock the same day. Each read keeps the call made the evening it was filed. A research read, not advice.</p>`;
}
function rpvWireRep(body){
  body.querySelectorAll('[data-repgo]').forEach(b=>b.onclick=()=>rpvRepLoad(b.dataset.repgo));
  const i=document.getElementById('rpv-repd'); if(i) i.onchange=()=>{ if(/^\d{4}-\d{2}-\d{2}$/.test(i.value)) rpvRepLoad(i.value); };
}
/* ---- Claude's read of the results filing (scripts/run_results_read.py): on trial, graded in the Backtest tab */
const RPV_CV={strong:['Strong','up'],good:['Good','up'],mixed:['Mixed',''],weak:['Weak','dn'],poor:['Poor','dn']};
function rpvClaude(c){
  if(!c) return '<span class="cp-sub">reading…</span>';
  const v=RPV_CV[c.verdict]||[c.verdict||'—',''];
  const li=(xs,cls)=>(xs||[]).slice(0,3).map(x=>`<li class="${cls}">${esc(x)}</li>`).join('');
  const flags=(c.quality_flags||[]).length?`<li class="ov-dn">⚠ ${esc(c.quality_flags.slice(0,2).join('; '))}</li>`:'';
  return `<span class="rpv-call ${v[1]}">${esc(v[0])}</span><small><b>${c.p_up}%</b> chance it closes up · ${esc(c.summary||'')}</small>
    <details class="rpv-cl"><summary>why</summary><ul>${li(c.positives,'ov-up')}${li(c.negatives,'ov-dn')}${flags}</ul></details>`;
}
function rpvClaudeCard(c){
  if(!c) return '';
  const sg=v=>v==null?'—':`${v>0?'+':''}${fmt(v,2)}%`;
  const cmp=c.compare||{};
  if(!c.n) return `<div class="cp-card"><h3>Claude's read of the filing — live trial</h3><p class="cp-sub">Each results PDF is read by Claude the evening it is filed. Only filings after ${esc(rpvDate(c.since))} count (Claude's training data ends before then, so it cannot already know how the stock moved). No graded reads yet.</p></div>`;
  return `<div class="cp-card"><h3>Claude's read of the filing — live trial since ${esc(rpvDate(c.since))} (${fmtI(c.n)} graded results, ranking quality ${c.auc??'—'})</h3>
    <p class="cp-sub">Claude reads each results PDF (and press release) the evening it is filed and says how likely the stock is to close up in the first session that trades on it. Only filings after its training data ends are counted, so it cannot already know the answer. ${fmtI(c.n)} results; ${c.base}% of them closed up.</p>
    <table class="mv-table rpv-t"><thead><tr><th>Claude's verdict</th><th class="n">Cases</th><th class="n">Closed up</th><th class="n">Day move<small>median</small></th><th class="n">Opening gap<small>median</small></th><th class="n">Open → close<small>median</small></th></tr></thead><tbody>
    ${(c.by_verdict||[]).map(x=>`<tr><td><span class="rpv-call ${(RPV_CV[x.verdict]||['',''])[1]}">${esc((RPV_CV[x.verdict]||[x.verdict])[0])}</span></td><td class="n">${fmtI(x.n)}</td><td class="n">${x.up}%</td><td class="n">${sg(x.react)}</td><td class="n">${sg(x.gap)}</td><td class="n">${sg(x.oc)}</td></tr>`).join('')}</tbody></table>
    ${cmp.claude!=null?`<p class="cp-sub" style="margin-top:6px">Same ${fmtI(cmp.n)} out-of-hours results, ranking quality (0.5 = coin toss): <b>Claude ${cmp.claude}</b> · numbers model ${cmp.numbers} · the two averaged ${cmp.together}. Claude's read stays off the main read until it has proved itself over a couple of results seasons.</p>`:''}</div>`;
}
/* ---- every recent result day: did the stock close up or down that session (its own move), and what we had said */
function rpvResDay(d){
  const R=RPV.rd, all=d.recent||[];
  if(!all.length) return '<p class="view-hint">No result days in the last four months yet.</p>';
  let rows=all.filter(r=>(R.scope==='all'||r.board) && (!R.side || (R.side==='beat'?r.react>0:r.react<=0))
    && (!R.q || ((r.name||'')+' '+(r.symbol||'')).toLowerCase().includes(R.q)));
  if(R.sort==='best') rows=rows.slice().sort((a,b)=>b.react-a.react); else if(R.sort==='worst') rows=rows.slice().sort((a,b)=>a.react-b.react);
  const beat=all.filter(r=>(R.scope==='all'||r.board) && r.react>0).length, tot=all.filter(r=>R.scope==='all'||r.board).length;
  const shown=rows.slice(0,400);
  const ok=(p,y)=>p==null||y==null?'':((p>=.5)===!!y?' <span class="ov-up">✓</span>':' <span class="ov-dn">✗</span>');
  return `<div class="mv-toolbar"><input id="rpv-rdq" class="gal-search" type="search" placeholder="Search company" value="${ea(R.q)}" autocomplete="off">
      <div class="rc-seg" role="group" aria-label="Outcome">${[['','All'],['beat','▲ Closed up'],['lag','▼ Closed down']].map(([k,l])=>`<button type="button" data-rdside="${k}" class="${R.side===k?'on':''}">${l}</button>`).join('')}</div>
      <div class="rc-seg" role="group" aria-label="Companies">${[['all','All listed'],['board','Board companies']].map(([k,l])=>`<button type="button" data-rdscope="${k}" class="${R.scope===k?'on':''}">${l}</button>`).join('')}</div>
      <select class="gal-select" id="rpv-rdsort" aria-label="Sort"><option value="date"${R.sort==='date'?' selected':''}>Newest first</option><option value="best"${R.sort==='best'?' selected':''}>Biggest rise first</option><option value="worst"${R.sort==='worst'?' selected':''}>Biggest fall first</option></select></div>
    <p class="cp-sub">Last four months: <b>${fmtI(beat)}</b> of ${fmtI(tot)} stocks closed up on their result day (${tot?Math.round(100*beat/tot):0}%). Result day = the session the market could first react in (the filing day if results came out before the 3:30 PM close, else the next session); the move is the stock's own close-to-close change.${rows.length>shown.length?` Showing the first ${shown.length} of ${fmtI(rows.length)}.`:''}</p>
    <div class="mv-tablewrap"><table class="mv-table rpv-table"><thead><tr><th>Result</th><th>Company</th><th class="n">Sales<small>YoY</small></th><th>Profit</th><th class="n">Result day<small>the stock's own move</small></th><th>What we said before<small>rise chance · profit-up chance</small></th></tr></thead><tbody>
    ${shown.map(r=>`<tr><td><b>${esc(rpvDate(r.date))}</b><small>${esc(r.quarter)} results${rpvFiled(r.filed)?' · '+esc(rpvFiled(r.filed)):''}</small></td>
      <td>${r.code?`<a href="#" data-co="${ea(r.code)}" class="rpv-co"><b class="mv-tick">${esc(r.symbol)}</b></a>`:`<b class="mv-tick">${esc(r.symbol)}</b>`}<span class="mv-name">${esc(r.name)}</span><small>${esc(r.sector||'')}</small></td>
      <td class="n">${ssSigned(r.g,1)}</td><td>${r.profit_up==null?'—':r.profit_up?'<span class="ov-up">up</span>':'<span class="ov-dn">down</span>'}</td>
      <td class="n">${rpvMove(r.raw??r.react)}</td>
      <td>${r.p_react==null?'<span class="cp-sub">—</span>':`${rpvPct(r.p_react)}${ok(r.p_react,r.react>0)} · ${rpvPct(r.p_profit)}${ok(r.p_profit,r.profit_up)}`}</td></tr>`).join('') || '<tr><td colspan="6" class="nd">No match.</td></tr>'}
    </tbody></table></div>
    <p class="cp-sub" style="margin-top:8px">“What we said before” is the walk-forward call made only from information before that result (blank where the company wasn't in a tested quarter).</p>`;
}
function rpvWireResDay(body){
  const R=RPV.rd;
  body.querySelectorAll('[data-rdside]').forEach(b=>b.onclick=()=>{ R.side=b.dataset.rdside; rpvRender(); });
  body.querySelectorAll('[data-rdscope]').forEach(b=>b.onclick=()=>{ R.scope=b.dataset.rdscope; rpvRender(); });
  const so=document.getElementById('rpv-rdsort'); if(so) so.onchange=()=>{ R.sort=so.value; rpvRender(); };
  const q=document.getElementById('rpv-rdq'); if(q) q.oninput=()=>{ clearTimeout(RPV.t2); RPV.t2=setTimeout(()=>{ R.q=q.value.trim().toLowerCase(); rpvRender(); const n=document.getElementById('rpv-rdq'); n.focus(); n.setSelectionRange(n.value.length,n.value.length); },150); };
}
/* ---- Check a stock: type a name, get its next-result call */
function rpvCheck(d){
  const C=RPV.chk, br=(d.backtest||{}).trade_react||{}, rr=(br.react||[]);
  const top=rr.find(x=>x.group.startsWith('Top')), bot=rr.find(x=>x.group.startsWith('Bottom'));
  const res=C.res;
  let out=`<div class="rpv-check"><div class="rpv-chkbar"><input id="rpv-chk" class="gal-search" type="search" placeholder="Type a company name or NSE symbol — e.g. MODISONLTD, Bajaj Consumer" value="${ea(C.q)}" autocomplete="off">
      <label class="rpv-chkdate" title="If you know the result date and it isn't announced on NSE/BSE yet"><span>Result date</span><input type="date" id="rpv-chkd" class="gal-select" value="${ea(C.date||'')}"></label>
      <button type="button" class="btn" id="rpv-chkgo">Check</button></div>`;
  if(C.busy) out+='<p class="view-hint">Checking…</p>';
  else if(res && !res.matches.length) out+=`<p class="view-hint">No company found for “${esc(C.q)}” among the ${fmtI(d.inputs?.companies||0)} with quarterly results on file.</p>`;
  else if(res){
    const r=res.matches[C.pick||0];
    const hist=r.history||[], hb=hist.filter(h=>h.react>0).length;
    /* the result-day call, calibrated: what really happened to stocks scored like this (the model's bin) and to
       stocks with a result-day record like this one's (its own bin), averaged -- never the raw model number */
    const rday=C.date||r.date, rknown=!!C.date||r.date_known;
    const dist=(d.backtest?.react_dist||[]).find(x=>r.p_react>=x.lo && r.p_react<x.hi);
    const own=(r.history||[]).map(h=>h.raw??h.react).filter(v=>v!=null);
    const ownUp=own.filter(v=>v>0).length, ownAvg=own.length?own.reduce((a,v)=>a+v,0)/own.length:null;
    const hd=own.length>=3 ? (d.backtest?.hist_dist||[]).find(x=>ownUp/own.length>=x.lo && ownUp/own.length<x.hi) : null;
    const parts=[dist,hd].filter(Boolean), chance=parts.length?parts.reduce((a,x)=>a+x.up,0)/parts.length:null;
    const med=parts.length?parts.reduce((a,x)=>a+x.median,0)/parts.length:null;
    const p25=parts.length?parts.reduce((a,x)=>a+x.p25,0)/parts.length:null, p75=parts.length?parts.reduce((a,x)=>a+x.p75,0)/parts.length:null;
    const dir=chance==null?null:chance>=55?'UP':chance<=40?'DOWN':null;
    const lean=dir==='UP'?['Leans: closes up','up']:dir==='DOWN'?['Leans: closes down','dn']:['No clear direction',''];
    const sg=v=>`${v>0?'+':''}${fmt(v,1)}%`;
    const head=`<div class="rpv-pred ${dir==='UP'?'up':dir==='DOWN'?'dn':''}">
        <div class="rpv-pred-h"><span>Prediction for the result day · <b>${esc(rpvDate(rday))}</b>${rknown?'':' <em>(expected — date not announced; set it above if you know it)</em>'}</span>
          <b>${dir?`Leans ${dir}`:'No clear direction'}${chance!=null?` · ${Math.round(chance)}% chance it closes up`:''}</b></div>
        <div class="rpv-pred-g">
          <div><span>Expected move that day</span><b>${med==null?'—':sg(med)}</b><small>${p25!=null?`most likely between ${sg(p25)} and ${sg(p75)} (the middle half of similar past results)`:''}</small></div>
          ${hd?`<div><span>This stock's own result days</span><b>up ${ownUp} of ${own.length}</b><small>average ${sg(ownAvg)} · stocks with a record like this closed up ${hd.up}% of the time next (${fmtI(hd.n)} cases)</small></div>`
              :`<div><span>This stock's own result days</span><b>${own.length?`up ${ownUp} of ${own.length}`:'—'}</b><small>${own.length?'too few to lean on (needs 3+)':'no result day with prices on file yet'}</small></div>`}
          ${dist?`<div><span>The model's score</span><b>${rpvPct(r.p_react)}</b><small>stocks scored like this closed up ${dist.up}% of the time (${fmtI(dist.n)} past results)</small></div>`:''}
        </div>
        <p class="rpv-honest" style="margin:10px 0 0">Across all past results only ${(d.backtest?.react||{}).base??'—'}% of stocks closed up on their result day, so “down” is the usual outcome. Whether a particular stock goes up or down that day is hard to predict — this is a lean, not a forecast; the range is the more useful part.</p></div>`;
    out+=`${res.matches.length>1?`<div class="rpv-picks">${res.matches.map((m,i)=>`<button type="button" class="ssc-chip${i===(C.pick||0)?' on':''}" data-chkpick="${i}">${esc(m.symbol)} <small>${esc((m.name||'').slice(0,28))}</small></button>`).join('')}</div>`:''}
      ${head}
      <div class="cp-card rpv-chkcard"><div class="cp-card-h"><h3>${r.code?`<a href="#" data-co="${ea(r.code)}">${esc(r.name)}</a>`:esc(r.name)} <small class="cp-sub">${esc(r.symbol)} · ${esc(r.sector||'')}</small></h3>
        <span class="cp-sub">${esc(r.quarter)} ${r.half?'half-year ':''}results · ${r.date_known?`<b>${esc(rcDayLong(r.date))}</b>`:`expected around ${esc(rcDayLong(r.date))} (date not announced yet)`}</span></div>
        <div class="rpv-chkgrid">
          <div class="rpv-big3"><span>Closes up on result day?</span><b class="${lean[1]==='up'?'ov-up':lean[1]==='dn'?'ov-dn':''}">${chance==null?'—':Math.round(chance)+'%'}</b><small>${lean[0]} (calibrated — see above)</small></div>
          <div class="rpv-big3"><span>Profit up vs a year ago?</span><b class="${r.p_profit>=.6?'ov-up':r.p_profit<=.4?'ov-dn':''}">${rpvPct(r.p_profit)}</b><small>backtest: right ${(d.backtest?.profit||{}).hit}% of the time</small></div>
          <div class="rpv-big3"><span>Sales growth faster than last quarter (${ssSigned(r.last_g,0)})?</span><b class="${r.p_accel>=.6?'ov-up':r.p_accel<=.4?'ov-dn':''}">${rpvPct(r.p_accel)}</b><small>backtest: right ${(d.backtest?.accel||{}).hit}% of the time</small></div>
        </div>
        ${rpvHistTable(hist)}
        <h4 class="rpv-why-h">Why</h4><ul class="rpv-whyl">${(r.drivers||[]).map(x=>`<li class="${x.tone}"><span>${esc(x.text)}</span>${x.quote?`<q>${esc(x.quote)}</q>`:''}</li>`).join('')}</ul>
        <p class="cp-sub">Model ${esc(res.asof||'')} · refitted every night on every reported quarter. Not advice.</p></div>`;
  } else out+=`<p class="view-hint">Works for any of the ${fmtI(d.inputs?.companies||0)} companies with quarterly results on file — whether or not its result date is announced.</p>`;
  return out+'</div>';
}
/* the last year of result days: what was reported, and whether the stock closed up or down on the day */
function rpvHistTable(hist){
  const since=new Date(Date.now()-365*864e5).toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
  const yr=(hist||[]).filter(h=>h.date>=since).slice().reverse();
  if(!yr.length) return '<p class="cp-sub">No result day with prices in the last year on file.</p>';
  const up=yr.filter(h=>(h.raw??h.react)>0).length;
  return `<div class="rpv-hy"><h4 class="rpv-why-h">Last 1 year of result days — closed up ${up} of ${yr.length} times</h4>
    <div class="mv-tablewrap"><table class="mv-table rpv-table"><thead><tr><th>Result day</th><th class="n">Sales<small>YoY</small></th><th>Profit<small>vs a year ago</small></th><th>Growth<small>vs last quarter</small></th>
      <th class="n">Result day<small>the stock's own move</small></th><th class="n">5 days before → 3 after<small>vs market</small></th><th class="n">Next 20 sessions<small>vs market</small></th></tr></thead><tbody>
    ${yr.map(h=>`<tr><td><b>${esc(rpvDate(h.date))}</b><small>${esc(h.quarter)} results${rpvFiled(h.filed)?' · '+esc(rpvFiled(h.filed)):''}</small></td><td class="n">${ssSigned(h.g,1)}</td>
      <td>${h.profit_up==null?'—':h.profit_up?'<span class="ov-up">up</span>':'<span class="ov-dn">down</span>'}</td><td>${h.accel?'<span class="ov-up">faster</span>':'<span class="ov-dn">slower</span>'}</td>
      <td class="n">${rpvMove(h.raw??h.react)}</td>
      <td class="n">${ssPct(h.swing,2)}</td><td class="n">${ssPct(h.post20,2)}</td></tr>`).join('')}</tbody></table></div>
    <p class="cp-sub" style="margin-top:6px">Result day = the session the market could first react in: the filing day when results came out before the 3:30 PM close, else the next session. The move is the stock's own close-to-close change that session — not compared with the market.</p></div>`;
}
function rpvWireCheck(body){
  const C=RPV.chk, inp=document.getElementById('rpv-chk'); if(!inp) return;
  const go=async()=>{ const v=inp.value.trim(); if(!v) return; C.q=v; C.date=(document.getElementById('rpv-chkd')||{}).value||''; C.busy=true; C.pick=0; rpvRender();
    try{ C.res=await fetchJSON('/api/results-preview/stock?q='+encodeURIComponent(v)); }catch(e){ C.res={matches:[]}; }
    C.busy=false; rpvRender(); };
  document.getElementById('rpv-chkgo').onclick=go;
  inp.onkeydown=e=>{ if(e.key==='Enter') go(); };
  if(!C.res && !C.busy) inp.focus();
  body.querySelectorAll('[data-chkpick]').forEach(b=>b.onclick=()=>{ C.pick=+b.dataset.chkpick; rpvRender(); });
}
function rpvUpcoming(d){
  const all=d.upcoming||[];
  if(!all.length) return '<p class="view-hint">No company with results on file is due to report in the next three weeks.</p>';
  const rows=all.filter(r=>(RPV.scope==='all' || r.board) && (!RPV.q || ((r.name||'')+' '+(r.symbol||'')).toLowerCase().includes(RPV.q)));
  const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'}), L=RPV.live, showR=rpvReactOk();
  const liveMove=r=>{ if(!L || r.date!==today) return ''; const v=(L.moves||{})['NSE:'+r.symbol]; return v==null?'':`<small class="rpv-live">● live ${v>0?'+':''}${fmt(v,2)}%</small>`; };
  return `<div class="mv-toolbar"><input id="rpv-q" class="gal-search" type="search" placeholder="Search company" value="${ea(RPV.q)}" autocomplete="off">
      <div class="rc-seg" role="group" aria-label="Companies"><button type="button" data-rpvs="board" class="${RPV.scope==='board'?'on':''}">Board companies <small>${all.filter(r=>r.board).length}</small></button><button type="button" data-rpvs="all" class="${RPV.scope==='all'?'on':''}">All listed <small>${all.length}</small></button></div></div>
    <div class="mv-tablewrap"><table class="mv-table rpv-table"><thead><tr><th>Result</th><th>Company</th><th class="n">Last quarter<small>sales YoY</small></th>
      <th>Profit up YoY?</th><th>Growth faster?</th>${showR?'<th>Closes up?<small>result day</small></th>':''}<th>Chart going in<small>20 sessions</small></th><th>Call</th></tr></thead><tbody>
    ${rows.map(r=>{ const [v,tone]=rpvVerdict(r), k=r.key+'|'+r.quarter, open=RPV.open===k;
      return `<tr class="rpv-row${open?' open':''}" data-rpvo="${ea(k)}"><td><b>${esc(rcDayShort(r.date))}</b><small>${esc(r.quarter)} · ${r.status==='confirmed'?'confirmed':'expected'}</small>${liveMove(r)}</td>
        <td>${r.code?`<a href="#" data-co="${ea(r.code)}" class="rpv-co"><b class="mv-tick">${esc(r.symbol)}</b></a>`:`<b class="mv-tick">${esc(r.symbol)}</b>`}<span class="mv-name">${esc(r.name)}</span><small>${esc(r.sector||'')}</small></td>
        <td class="n">${ssSigned(r.last_g,1)}</td><td>${rpvBar(r.p_profit)}</td><td>${rpvBar(r.p_accel)}</td>${showR?`<td>${rpvBar(r.p_react)}</td>`:''}
        <td class="rpv-chart">${rpvChart(r.chart)}</td>
        <td><span class="rpv-call ${tone}">${esc(v)}</span><small>${esc(r.confidence)} confidence · ${open?'hide':'why'} ▾</small></td></tr>
        ${open?`<tr class="rpv-why"><td colspan="${showR?8:7}"><ul>${r.drivers.map(x=>`<li class="${x.tone}"><span>${esc(x.text)}</span>${x.quote?`<q>${esc(x.quote)}</q>`:''}</li>`).join('')}</ul></td></tr>`:''}`; }).join('') || `<tr><td colspan="8" class="nd">No match.</td></tr>`}
    </tbody></table></div>
    <p class="cp-sub" style="margin-top:8px">“Growth faster?” compares this quarter's year-on-year sales growth with last quarter's. “Chart going in” is the stock against the market over the 20 sessions before, and how far it sits from its 1-month high — what the market already expects. ${showR?'':'A “closes up on result day” chance isn\'t shown here: in the backtest it was barely better than a coin toss (Check a stock shows it, with that warning).'} Click a row for the reasons.</p>`;
}
function rpvScorecard(sc, d){
  const rows=sc.rows||[];
  if(!rows.length) return `<p class="view-hint">Every prediction is saved and graded here once that company's result is out — ${d.pending||0} predictions are waiting for their results now. The Backtest tab shows how the same model did on past quarters.</p>`;
  const ok=(p,y)=>y==null?'—':((p>=.5)===!!y?'<span class="ov-up">✓</span>':'<span class="ov-dn">✗</span>');
  return `<div class="mv-tablewrap"><table class="mv-table rpv-table"><thead><tr><th>Result</th><th>Company</th><th class="n">Last quarter<small>sales YoY</small></th><th class="n">This quarter<small>sales YoY</small></th><th>Profit up?</th><th>Growth faster?</th><th class="n">Result day<small>the stock's own move</small></th></tr></thead><tbody>
    ${rows.map(r=>`<tr><td>${esc(rcDayShort(r.date))}<small>${esc(r.quarter)}</small></td><td><b class="mv-tick">${esc(r.symbol||r.code)}</b><span class="mv-name">${esc(r.name)}</span></td>
      <td class="n">${ssSigned(r.last_g,1)}</td><td class="n"><b>${ssSigned(r.actual_g,1)}</b></td>
      <td>${rpvPct(r.p_profit)} ${ok(r.p_profit,r.profit_up)}</td><td>${rpvPct(r.p_accel)} ${ok(r.p_accel,r.accel)}</td><td class="n">${ssPct(r.react,2)}</td></tr>`).join('')}</tbody></table></div>`;
}
function rpvTable(rows, head, own){
  return `<table class="mv-table rpv-t"><thead><tr><th>${head}</th><th class="n">Cases</th><th class="n">Median<small>${own?'move':'vs market'}</small></th><th class="n">Average<small>${own?'move':'vs market'}</small></th><th class="n">${own?'Closed up':'Beat the market'}</th></tr></thead><tbody>
    ${(rows||[]).map(x=>`<tr><td>${esc(x.group)}</td><td class="n">${fmtI(x.n)}</td><td class="n">${ssPct(x.median,2)}</td><td class="n">${ssPct(x.mean,2)}</td><td class="n">${x.beat}%</td></tr>`).join('')}</tbody></table>`;
}
function rpvBacktest(b, d){
  if(!b.n) return '<p class="view-hint">The backtest runs with the nightly build.</p>';
  const cal=s=>`<table class="mv-table rpv-cal"><thead><tr><th>Predicted chance</th><th class="n">Cases</th><th class="n">Actually happened</th></tr></thead><tbody>${(s.buckets||[]).map(x=>`<tr><td>${x.range}</td><td class="n">${fmtI(x.n)}</td><td class="n"><b>${x.actual}%</b></td></tr>`).join('')}</tbody></table>`;
  const card=(t,s,what)=>`<div class="cp-card"><h3>${t}</h3><p class="rpv-big">${s.hit??'—'}%<small> right</small></p><p class="cp-sub">Always guessing the usual outcome: ${s.always_majority}%. ${what} in ${s.base}% of cases. Ranking quality (AUC, 0.5 = coin toss): <b>${s.auc??'—'}</b>.</p>${cal(s)}</div>`;
  const inp=d.inputs||{};
  return `<div class="rpv-bt">
    <p class="cp-sub">Walk-forward: each quarter (${esc((b.quarters||[]).join(', '))}) predicted by models fitted only on quarters reported before it — ${fmtI(b.n)} company-quarters from ${fmtI(b.companies||0)} companies. Inputs: ${fmtI(inp.order_values||0)} order values read from filings, guidance for ${fmtI(inp.with_guidance||0)} companies, ${fmtI(inp.calls_read||0)} earnings calls read by Claude, ${fmtI(inp.commodities||0)} input commodities, peers and charts.</p>
    <div class="rpv-grid">${card('Profit up vs a year ago', b.profit||{}, 'Profit rose')}${card('Growth faster than last quarter', b.accel||{}, 'Growth sped up')}${card('Stock closes up on its result day', b.react||{}, 'The stock closed up')}</div>
    <div class="cp-card"><h3>Would it have paid? — stocks ranked by the chance of profit up</h3>
      ${rpvTable((b.trade_profit||{}).swing, '5 sessions before → 3 after')}
      <p class="cp-sub" style="margin-top:6px">All result trades together: median ${ssPct(b.all_swing_median,2)} vs the market.</p></div>
    ${(b.post&&b.post.fifths)?`<div class="cp-card"><h3>The overnight read — after the numbers are out (${fmtI(b.post.n)} out-of-hours results, ranking quality ${b.post.auc})</h3>
      <table class="mv-table rpv-t"><thead><tr><th>Results ranked by the read</th><th class="n">Cases</th><th class="n">Closed up<small>next session</small></th><th class="n">Opening gap<small>median</small></th><th class="n">Open → close<small>median</small></th><th class="n">Open → 3 sessions<small>median</small></th></tr></thead><tbody>
      ${b.post.fifths.map(x=>`<tr><td>${esc(x.group)}</td><td class="n">${fmtI(x.n)}</td><td class="n">${x.up}%</td><td class="n">${ssSigned(x.gap,2)}</td><td class="n">${ssSigned(x.oc,2)}</td><td class="n">${ssSigned(x.o3,2)}</td></tr>`).join('')}</tbody></table>
      <p class="cp-sub" style="margin-top:6px">The stock's own moves (not vs the market). The edge is real but sits mostly in the opening gap — after the open, strong results tended to fade and weak ones kept falling.</p></div>`:''}
    ${rpvClaudeCard(b.claude)}
    ${rpvBtStocks()}
    <div class="cp-card"><h3>The chart going in — and the result-day move</h3>${rpvTable((b.chart_setup||{}).rows, 'Before the result', true)}
      <p class="cp-sub" style="margin-top:6px">What the price already says about expectations, against how the stock itself moved on its result day.</p></div></div>`;
}
/* ---- the stocks behind the backtest: every company-quarter, the walk-forward call and what happened.
   Groups are ranked within each quarter, the same way the tables above are built. */
const RPVB_TESTS={post:['Overnight read (after the numbers)','p',5],profit:['Profit up vs a year ago','pp',3],accel:['Growth faster than last quarter','pa',3],react:['Closes up on result day (before the numbers)','pr',3]};
function rpvBtGroups(rows, key, n){
  const byq={}; rows.forEach(r=>{ if(r[key]!=null) (byq[r.q]=byq[r.q]||[]).push(r); });
  Object.values(byq).forEach(g=>{ g.sort((a,b)=>a[key]-b[key]); g.forEach((r,i)=>{ r._grp=Math.min(n-1,Math.floor(i*n/g.length)); }); });
}
function rpvBtStocks(){
  const B=RPVB;
  if(!B.rows) return `<div class="cp-card" id="rpvb"><h3>The stocks in the backtest</h3><p class="cp-sub">Every company and quarter the backtest was run on — what was predicted (before it happened) and what really happened.</p>
      <button type="button" class="btn" id="rpvb-load">${B.busy?'Loading…':'Show the stocks'}</button></div>`;
  const [label,key,n]=RPVB_TESTS[B.test], post=B.test==='post';
  const src=(post?B.rows.post:B.rows.pre).filter(r=>r[key]!=null);
  rpvBtGroups(src,key,n);
  const gname=n===5?['Weakest fifth','2nd fifth','Middle fifth','4th fifth','Strongest fifth']:['Bottom third (least likely)','Middle third','Top third (most likely)'];
  const qtrs=[...new Set(src.map(r=>r.q))].sort((a,b)=>rcQ(b)-rcQ(a));
  let rows=src.filter(r=>(B.group===''||r._grp===+B.group) && (!B.qtr||r.q===B.qtr) && (!B.q||(r.s+' '+(r.n||'')).toLowerCase().includes(B.q)));
  const sk={score:(a,b)=>b[key]-a[key], date:(a,b)=>String(b.d||'').localeCompare(String(a.d||'')), move:(a,b)=>(b.mv??-99)-(a.mv??-99), name:(a,b)=>a.s.localeCompare(b.s)}[B.sort];
  rows=rows.slice().sort(sk);
  const per=200, pages=Math.max(1,Math.ceil(rows.length/per)); B.page=Math.min(B.page,pages);
  const shown=rows.slice((B.page-1)*per, B.page*per);
  const up=rows.filter(r=>r.mv!=null && r.mv>0).length, withMv=rows.filter(r=>r.mv!=null).length;
  const yes=(v,good)=>v==null?'—':v?`<span class="ov-up">${good}</span>`:`<span class="ov-dn">no</span>`;
  const sg=(v,d=2)=>v==null?'—':`${v>0?'+':''}${fmt(v,d)}%`;
  const head = post
    ? '<th>Result day</th><th>Company</th><th class="n">Read<small>chance it closes up</small></th><th class="n">Sales<small>YoY</small></th><th class="n">Profit<small>YoY</small></th><th class="n">Opening gap</th><th class="n">Open → close</th><th class="n">Day\'s move</th>'
    : `<th>Result day</th><th>Company</th><th class="n">${esc(label)}<small>predicted chance</small></th><th class="n">Sales<small>YoY</small></th><th>Profit up?</th><th>Growth faster?</th><th class="n">Result-day move</th>`;
  const body = shown.map(r=>post
    ? `<tr><td><b>${esc(rpvDate(r.d))}</b><small>${esc(r.q)}${r.f?` · filed ${esc(rpvFiled(r.f).replace(/^filed /,''))}`:''}</small></td><td><b class="mv-tick">${esc(r.s)}</b><span class="mv-name">${esc(r.n||'')}</span></td>
        <td class="n"><b>${rpvPct(r.p)}</b><small>${esc(gname[r._grp])}</small></td><td class="n">${sg(r.g,1)}</td><td class="n">${sg(r.pg,1)}</td><td class="n">${sg(r.gap)}</td><td class="n">${sg(r.oc)}</td><td class="n">${rpvMove(r.mv)}</td></tr>`
    : `<tr><td><b>${esc(rpvDate(r.d))}</b><small>${esc(r.q)}</small></td><td><b class="mv-tick">${esc(r.s)}</b><span class="mv-name">${esc(r.n||'')}</span></td>
        <td class="n"><b>${rpvPct(r[key])}</b><small>${esc(gname[r._grp])}</small></td><td class="n">${sg(r.g,1)}</td><td>${yes(r.pu,'up')}</td><td>${yes(r.ac,'faster')}</td><td class="n">${r.mv==null?'—':rpvMove(r.mv)}</td></tr>`).join('');
  return `<div class="cp-card" id="rpvb"><h3>The stocks in the backtest</h3>
    <div class="mv-toolbar rpvb-bar">
      <select class="gal-select" id="rpvb-test" aria-label="Test">${Object.entries(RPVB_TESTS).map(([k,[l]])=>`<option value="${k}"${B.test===k?' selected':''}>${esc(l)}</option>`).join('')}</select>
      <select class="gal-select" id="rpvb-group" aria-label="Group"><option value="">Every group</option>${gname.map((g,i)=>`<option value="${i}"${B.group===String(i)?' selected':''}>${esc(g)}</option>`).reverse().join('')}</select>
      <select class="gal-select" id="rpvb-qtr" aria-label="Quarter"><option value="">Every quarter</option>${qtrs.map(q=>`<option${B.qtr===q?' selected':''}>${esc(q)}</option>`).join('')}</select>
      <input id="rpvb-q" class="gal-search" type="search" placeholder="Search a company" value="${ea(B.q)}" autocomplete="off">
      <select class="gal-select" id="rpvb-sort" aria-label="Sort"><option value="score"${B.sort==='score'?' selected':''}>Highest chance first</option><option value="date"${B.sort==='date'?' selected':''}>Newest first</option><option value="move"${B.sort==='move'?' selected':''}>Biggest rise first</option><option value="name"${B.sort==='name'?' selected':''}>A–Z</option></select></div>
    <p class="cp-sub"><b>${fmtI(rows.length)}</b> company-quarters · ${withMv?`${fmtI(up)} of ${fmtI(withMv)} closed up on their result day (${Math.round(100*up/withMv)}%)`:''}. Each call was made by a model fitted only on quarters reported before it.</p>
    <div class="mv-tablewrap"><table class="mv-table rpv-table"><thead><tr>${head}</tr></thead><tbody>${body||'<tr><td colspan="8" class="nd">No match.</td></tr>'}</tbody></table></div>
    ${pages>1?`<div class="dh-more"><button type="button" class="btn" data-rpvbp="-1" ${B.page<=1?'disabled':''}>‹ Previous</button><span class="cp-sub">page ${B.page} of ${pages}</span><button type="button" class="btn" data-rpvbp="1" ${B.page>=pages?'disabled':''}>Next ›</button></div>`:''}</div>`;
}
function rcQ(q){ const [m,y]=String(q).split(' '); return (+y)*12+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].indexOf(m); }
function rpvWireBt(body){
  const B=RPVB, ld=document.getElementById('rpvb-load');
  if(ld) ld.onclick=async()=>{ B.busy=true; rpvRender(); try{ B.rows=await fetchJSON('/api/results-preview/backtest-rows'); }catch(e){ B.rows={pre:[],post:[]}; } B.busy=false; rpvRender(); document.getElementById('rpvb')?.scrollIntoView({block:'start'}); };
  const keep=()=>{ rpvRender(); document.getElementById('rpvb')?.scrollIntoView({block:'start'}); };
  [['rpvb-test','test'],['rpvb-group','group'],['rpvb-qtr','qtr'],['rpvb-sort','sort']].forEach(([id,k])=>{ const el=document.getElementById(id); if(el) el.onchange=()=>{ B[k]=el.value; if(k==='test') B.group=''; B.page=1; keep(); }; });
  const q=document.getElementById('rpvb-q'); if(q) q.oninput=()=>{ clearTimeout(B.t); B.t=setTimeout(()=>{ B.q=q.value.trim().toLowerCase(); B.page=1; keep(); const n=document.getElementById('rpvb-q'); n.focus(); n.setSelectionRange(n.value.length,n.value.length); },200); };
  body.querySelectorAll('[data-rpvbp]').forEach(b=>b.onclick=()=>{ B.page+= +b.dataset.rpvbp; keep(); });
}
function rpvAfter(b){
  const p=b.pead||[];
  if(!p.length) return '<p class="view-hint">Runs with the nightly build.</p>';
  return `<div class="rpv-bt"><p class="cp-sub">Does a stock keep moving after its result? Bought at the close the day after the result, against the market. No prediction involved — this only uses what the result and the first day's reaction were.</p>
    ${p.map(t=>`<div class="cp-card"><h3>${esc(t.label)}</h3>${rpvTable(t.rows,'After the result')}</div>`).join('')}</div>`;
}

/* ---------- Sector Strength: how broadly each tracked sector is moving ----------
   Every listed company (NSE + BSE, main board and SME) in five sectors against the Nifty 500 (the index's
   own move and how many of its 500 stocks rose). Two ways to read it: "Over the last N days" -- each stock's
   change from the close N sessions ago -- or "Day by day" -- each of the last five sessions' own change.
   Written once a day by app/sector_strength.py from the exchange bhavcopies. A breadth monitor: the backtest
   behind it found no dependable trading edge, so nothing here is labelled a buy. */
const SS={data:null, hist:null, mode:'cum', sel:'r3', slug:null, liquid:false, nosme:false, sort:null, dir:-1, q:'', ind:''};
const SS_W=[1,2,3,5];
function ssDay(iso){ return new Date(iso+'T00:00:00Z').toLocaleDateString('en-IN',{day:'numeric',month:'short',timeZone:'UTC'}); }
/* the columns in view: windows (cumulative) or sessions (day by day) */
function ssLiveCol(){
  const L=SS.live;
  if(!L || !L.moves || !['live','closed'].includes(L.status)) return [];
  const t=new Date(L.as_of).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Kolkata'});
  return [{k:'live', live:true, label:L.status==='live'?`LIVE ${t}`:`Today ${ssDay(L.date)}`, long:L.status==='live'?`today so far (${t})`:'today',
    get:s=>{ const v=L.moves[s.exchange+':'+s.symbol]; return v==null?null:v; },
    bench:()=>(L.benchmark||{}).chg, bb:()=>(L.benchmark||{}).breadth, hist:null}];
}
function ssCols(){
  const b=SS.data.benchmark||{};
  /* newest session first (leftmost); today's live column, when there is one, before them all */
  if(SS.mode==='day') return ssLiveCol().concat((SS.data.sessions||[]).map((dt,i)=>({k:'d'+i, label:ssDay(dt), long:`on ${rcDayShort(dt)}`, get:s=>s.d?s.d[i]:null,
    bench:()=>b.d?b.d[i]:null, bb:()=>b.d_breadth?b.d_breadth[i]:null, hist:null})).reverse());
  return ssLiveCol().concat(SS_W.map(w=>({k:'r'+w, label:`${w}D`, long:`over the last ${w} day${w>1?'s':''}`, get:s=>s['r'+w], bench:()=>b['r'+w],
    bb:()=>b.breadth?b.breadth[w]:null, hist:String(w)})));
}
/* Zerodha's live prices: fetched with the page, then every minute while the market is open and this tab is on screen */
async function ssLiveLoad(first){
  try{ SS.live=await fetchJSON('/api/sector-strength/live'); }catch(e){ SS.live={status:'error'}; }
  /* the through-the-day chart gains a point every 5 minutes: reload it while live and today is the day in view */
  if(SS.live && SS.live.status==='live' && Date.now()-SSI.loadedAt>290000 && (!SSI.date || SSI.date===SS.live.date)){ SSI.date=null; await ssiLoad(); }
  if(first && SS.live && ['live','closed'].includes(SS.live.status) && !/[#&]sw=/.test(location.hash)) SS.sel='live';
  clearTimeout(SS.liveT);
  if(SS.live && (SS.live.status==='live' || SS.live.status==='loading'))
    SS.liveT=setTimeout(()=>{ if(VIEW==='sstrength' && !document.hidden) ssLiveLoad().then(()=>{ if(VIEW==='sstrength') ssRender(); }); else ssLiveLoad(); }, SS.live.status==='loading'?8000:60000);
}
/* the daily Zerodha login, started from here and coming back here: the same window as Market view's, with
   "paste a request token" for a Kite app whose Redirect URL points at another site */
function ssKiteConnect(){
  if(typeof bpConnect==='function'){ bpConnect(); return; }
  if(ME && ME.is_admin){ location.href='/api/kite/login?next=sstrength'; return; }
  smallModal(`<h3>Connect Zerodha</h3><p class="sub">Enter the Zerodha admin key (KITE_ADMIN_KEY), then log in at Zerodha. You'll come straight back here.</p>
    <form id="ss-kiteform" style="display:flex;gap:8px;margin-top:12px"><input type="password" id="ss-kitekey" class="gal-search" placeholder="Admin key" autocomplete="off" required style="flex:1"><button class="btn" type="submit">Continue</button></form>`);
  document.getElementById('ss-kiteform').onsubmit=e=>{ e.preventDefault(); location.href='/api/kite/login?next=sstrength&key='+encodeURIComponent(document.getElementById('ss-kitekey').value); };
}
function ssLiveBar(){
  const L=SS.live||{}, admin=!!(ME&&ME.is_admin)||!ACCT.accounts;
  if(L.status==='live') return `<p class="ss-live on"><i></i>Live from Zerodha · updated ${esc(new Date(L.as_of).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata'}))} · ${fmtI(L.covered)} of ${fmtI(L.requested)} stocks priced · refreshes every minute</p>`;
  if(L.status==='closed') return `<p class="ss-live"><i></i>Market closed · today's closing moves from Zerodha (the nightly run adds today to the dated columns)</p>`;
  if(L.status==='not_connected') return `<p class="ss-live off">Live prices: Zerodha isn't connected today (its login ends at 6 AM every day). <button type="button" class="btn ss-kitebtn" id="ss-kite">Connect Zerodha</button></p>`;
  if(L.status==='no_session_today') return `<p class="ss-live"><i class="ok"></i>Zerodha connected · the Live column starts when the market opens at 9:15 AM</p>`;
  if(L.status==='loading') return `<p class="ss-live off">Fetching today's prices from Zerodha…</p>`;
  if(L.status==='error') return `<p class="ss-live off">Live prices: couldn't reach Zerodha just now; trying again.</p>`;
  return '';
}
function ssCur(){ const c=ssCols(); return c.find(x=>x.k===SS.sel) || (SS.mode==='day' ? c[0] : c[c.length-1]); }
function ssStocks(sec){
  const sme=new Set((SS.data&&SS.data.sme)||[]);
  return sec.stocks.filter(s=>s.exchange && (!SS.liquid || s.liquid) && (!SS.nosme || !ssIsSme(s,sme)));
}
function ssIsSme(s, sme){ return s.exchange==='NSE' ? (sme||new Set(SS.data.sme||[])).has(s.symbol) : false; }
function ssAgg(stocks, col){
  const v=stocks.map(col.get).filter(x=>x!=null).sort((a,b)=>a-b);
  if(!v.length) return {n:0};
  const med=v.length%2 ? v[(v.length-1)/2] : (v[v.length/2-1]+v[v.length/2])/2;
  return {n:v.length, up:v.filter(x=>x>0).length, down:v.filter(x=>x<0).length, up1:v.filter(x=>x>1).length, median:med};
}
function ssHeat(p){ if(p==null) return 'transparent'; const t=Math.max(0,Math.min(1,(p-20)/60)); return `hsla(${Math.round(t*130)} 70% 45% / .28)`; }
function ssSpark(arr){
  const pts=(arr||[]).map((x,i)=>[i,x&&x[0]]).filter(p=>p[1]!=null);
  if(pts.length<5) return '';
  const W=160,H=36,n=(arr.length-1)||1;
  const line=pts.map(([i,v])=>`${(i/n*W).toFixed(1)},${(H-v/100*H).toFixed(1)}`).join(' ');
  return `<svg class="ss-spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><line x1="0" x2="${W}" y1="${H/2}" y2="${H/2}" class="mid"/><polyline points="${line}"/></svg>`;
}
const ssPct=(v,d=1)=>v==null||!isFinite(v)?'—':`<span class="${v>0?'ov-up':v<0?'ov-dn':''}">${v>0?'+':''}${fmt(v,d)}%</span>`;
const ssPu=a=>a&&a.n?100*a.up/a.n:null;

/* ==================================================================
   MarginPulse: MTF (margin trading) pledged shares for every stock on NSE Clearing's approved list.
   One file, /api/marginpulse, rebuilt after each trading day by scripts/run_marginpulse.py from NSE's
   MTF report, bhavcopy and approved-collateral list. It is the MarginPulse_Master workbook as a page:
   Swing screen = its Swing_Screen sheet, Pledged shares = Master + MTF_History, NSE report = MTF_Report.
   Percentages arrive as percent (1.25 = 1.25%). */
const MPU={data:null, rows:[], report:[], tab:'swing', built:false, limit:150,
  sort:{swing:['amt_cr',-1], master:['qty',-1], report:['amt_lakh',-1]},
  on:{size:true, caution:false, breakout:false, surge:false, board:false}};
const MPU_TABS=['swing','master','report'];
const mpuD=iso=>{ if(!iso) return 'n/a'; const [,m,d]=String(iso).split('-').map(Number); return `${d} ${GMONTHS[m-1]}`; };
const mpuNum=(v,d=2)=> v==null ? '—' : (+v).toLocaleString('en-IN',{minimumFractionDigits:d,maximumFractionDigits:d});
const mpuPct=(v,d=2)=> v==null ? '—' : `<span class="${v>0?'up':v<0?'dn':''}">${v>0?'+':''}${(+v).toFixed(d)}%</span>`;
const mpuChg=v=> v==null ? '—' : `<span class="${v>0?'up':v<0?'dn':''}">${v>0?'+':''}${fmtI(v)}</span>`;
const MPU_SIT={'Leveraged buying':'mpu-buy','Adding into fall':'mpu-warn','Unwinding':'mpu-sell','Deleveraging':'mpu-calm',
  'Pledge up, price flat':'mpu-flat','Pledge down, price flat':'mpu-flat','Flat':'mpu-flat'};
const MPU_LEV={'Very high':'mpu-warn','High':'mpu-sell','Medium':'mpu-calm','Low':'mpu-flat'};

function mpuCols(tab){
  const d=MPU.data, r=d.refs||{}, mtf=mpuD(d.mtf_date), px=mpuD(d.price_date), sd=d.share_dates||{};
  const name={k:'sym', label:'Company', f:x=>`<b class="mv-tick">${esc(x.sym)}</b><span class="mv-name">${esc(x.name||x.sym)}</span>${x._bd?`<a href="#" class="mv-onboard" data-co="${ea(x._bd)}" title="Open this company's page">On the board ›</a>`:''}`};
  if(tab==='report') return [
    {k:'sym', label:'Symbol', f:x=>`<b class="mv-tick">${esc(x.sym)}</b>`},
    {k:'name', label:'Name', f:x=>esc(x.name)},
    {k:'qty', n:1, label:'Shares funded', t:'Qty Fin by all the members (number of shares)', f:x=>fmtI(x.qty)},
    {k:'amt_lakh', n:1, label:'Amount funded<small>₹ lakh</small>', t:'Amt Fin by all the members (₹ lakh)', f:x=>mpuNum(x.amt_lakh)},
    {k:'on_master', label:'On the approved list', t:'No: an ETF, a fund unit, or a share that is not on NSE Clearing\'s approved-collateral list', f:x=>x.on_master?'Yes':'<span class="mpu-dim">No</span>'}];
  if(tab==='master') return [name,
    {k:'issued', n:1, label:'Issued shares', t:'Total issued shares (latest figure; it rarely changes)', f:x=>fmtI(x.issued)},
    {k:'qty', n:1, label:`MTF pledged shares<small>${mtf}</small>`, t:`Qty Fin in NSE's MTF report for ${mtf}`, f:x=>fmtI(x.qty)},
    {k:'chg3', n:1, label:'Pledge chg<small>3 days</small>', t:`MTF pledged shares, ${mtf} against ${mpuD(r.d3)}`, f:x=>mpuPct(x.chg3)},
    {k:'chg5', n:1, label:'Pledge chg<small>1 week</small>', t:`MTF pledged shares, ${mtf} against ${mpuD(r.w1)}`, f:x=>mpuPct(x.chg5)},
    {k:'chg21', n:1, label:'Pledge chg<small>1 month</small>', t:`MTF pledged shares, ${mtf} against ${mpuD(r.m1)} (21 trading days earlier)`, f:x=>mpuPct(x.chg21)},
    ...['pi0','pi2','pi3','pi5'].filter(k=>sd[k]).map(k=>({k, n:1, label:`% of issued pledged<small>${mpuD(sd[k])}</small>`,
      t:`MTF pledged shares on ${mpuD(sd[k])} as a % of total issued shares`, f:x=>x[k]==null?'—':(+x[k]).toFixed(3)+'%'})),
    ...(d.history_dates||[]).map((dt,i)=>({k:'d'+i, n:1, label:`Day's change<small>${mpuD(dt)}</small>`,
      t:`Change in MTF pledged shares on ${mpuD(dt)} alone, in shares`, f:x=>mpuChg(x['d'+i])}))];
  return [name,
    {k:'amt_cr', n:1, label:'MTF amount<small>₹ crore</small>', t:`Money borrowed under MTF for this stock on ${mtf}`, f:x=>mpuNum(x.amt_cr)},
    {k:'pi0', n:1, label:'% of issued on margin', t:'MTF pledged shares / total issued shares. Low under 1%, Medium 1% to 2%, High 2% to 5%, Very high 5% or more',
      f:x=>x.pi0==null?'—':`${(+x.pi0).toFixed(3)}%${x.lev?` <span class="mv-badge ${MPU_LEV[x.lev]||'mpu-flat'}">${esc(x.lev)}</span>`:''}`},
    {k:'chg3', n:1, label:'Pledge chg<small>3 days</small>', t:`MTF pledged shares, ${mtf} against ${mpuD(r.d3)}`, f:x=>mpuPct(x.chg3)},
    {k:'px3', n:1, label:'Price chg<small>3 days</small>', t:`Close on ${mtf} against close on ${mpuD(r.d3)}`, f:x=>mpuPct(x.px3)},
    {k:'chg5', n:1, label:'Pledge chg<small>1 week</small>', t:`MTF pledged shares, ${mtf} against ${mpuD(r.w1)}`, f:x=>mpuPct(x.chg5)},
    {k:'px5', n:1, label:'Price chg<small>1 week</small>', t:`Close on ${mtf} against close on ${mpuD(r.w1)}`, f:x=>mpuPct(x.px5)},
    {k:'sit', label:'Situation<small>3 days</small>', t:'Pledge and price over the same 3 trading days; a move must be at least 1% to count. Leveraged buying = pledge up, price up. Adding into fall = pledge up, price down. Unwinding = pledge down, price down. Deleveraging = pledge down, price up.',
      f:x=>(x.sit?`<span class="mv-badge ${MPU_SIT[x.sit]||'mpu-flat'}">${esc(x.sit)}</span>`:'—')+(x.caution?'<span class="mv-badge mpu-warn" title="Pledged shares up 2% or more over the week while the price fell 2% or more">Caution</span>':'')},
    {k:'last', n:1, label:`Latest close<small>${px}</small>`, t:`NSE close on ${px}, the newest price day (the MTF figures are for ${mtf})`, f:x=>mpuNum(x.last)},
    {k:'day', n:1, label:'Day', t:`Close on ${px} against ${mpuD(r.prev)}`, f:x=>mpuPct(x.day)},
    {k:'px21', n:1, label:'1 month', t:`Close on ${px} against ${mpuD(r.month_ref)} (21 trading days earlier)`, f:x=>mpuPct(x.px21)},
    {k:'off_high', n:1, label:'From high<small>1 month</small>', t:'How far the latest close is below the highest close of the last 22 trading days', f:x=>mpuPct(x.off_high)},
    {k:'volx', n:1, label:'Volume<small>× 20-day avg</small>', t:`Shares traded on ${px} divided by the average of the previous 20 trading days`, f:x=>x.volx==null?'—':(+x.volx).toFixed(2)+'×'},
    {k:'breakout', label:'Signal', t:`Breakout: closed up on ${px}, at a 20-day high, on at least 1.5× usual volume. Volume surge: up 3% or more on at least 2× usual volume.`,
      f:x=>(x.breakout?'<span class="mv-badge mpu-buy">Breakout</span>':'')+(x.surge?'<span class="mv-badge mpu-calm">Volume surge</span>':'')}];
}

async function openMarginPulse(){
  const body=document.getElementById('mpu-body');
  if(!MPU.data){
    body.innerHTML='<p class="view-hint">Loading…</p>';
    let j; try{ j=await fetchJSON('/api/marginpulse'); }catch(e){ j=null; }
    if(!j || !j.rows || !j.rows.length){ body.innerHTML='<p class="view-hint">Not built yet. It refreshes automatically after each trading day.</p>'; return; }
    const byNse={}; DATA.forEach(x=>{ if(x.nse_code) byNse[x.nse_code]=x.code; });
    MPU.data=j;
    MPU.rows=j.rows.map(r=>{ const o={}; j.columns.forEach((c,i)=>o[c]=r[i]); o._bd=byNse[o.sym]||null; o._q=(o.sym+' '+(o.name||'')).toLowerCase(); return o; });
    const rc=(j.report||{}).columns||[];
    MPU.report=((j.report||{}).rows||[]).map(r=>{ const o={}; rc.forEach((c,i)=>o[c]=r[i]); o._q=(o.sym+' '+(o.name||'')).toLowerCase(); return o; });
  }
  if(!MPU.built) mpuBuild();
  const d=MPU.data;
  document.getElementById('mpu-asof').textContent=`MTF as of ${mvDay(d.mtf_date)}${d.provisional?' (provisional)':''} · prices to ${mvDay(d.price_date)}`;
  mpuKpis(); mpuSyncTabs(); mpuRender();
}

function mpuKpis(){
  const d=MPU.data, s=d.summary, c=d.counts||{}, tile=(v,l,t)=>`<div class="mpu-kpi"${t?` title="${ea(t)}"`:''}><b>${v}</b><span>${l}</span></div>`;
  const net=s ? s.closing_cr-s.opening_cr : null;
  document.getElementById('mpu-kpis').innerHTML=(s ? tile('₹'+mpuNum(s.closing_cr,0)+' cr','MTF book, all stocks',`Net outstanding at the end of ${mpuD(d.mtf_date)}, across every security in NSE's report`)
      + tile(`<span class="${net>0?'up':net<0?'dn':''}">${net>0?'+':''}${mpuNum(net,0)} cr</span>`,'Change on the day',`Fresh exposure ₹${mpuNum(s.fresh_cr,0)} cr, liquidated ₹${mpuNum(s.liquidated_cr,0)} cr`) : '')
    + tile(fmtI(c.stocks),'Stocks on the approved list')
    + tile(fmtI(c.caution),'Caution','Pledged shares up 2% or more over the week while the price fell 2% or more')
    + tile(fmtI(c.breakout),'Breakouts',`On ${mpuD(d.price_date)}`)
    + tile(fmtI(c.surge),'Volume surges',`On ${mpuD(d.price_date)}`);
}

function mpuBuild(){
  MPU.built=true;
  const sits=Object.keys((MPU.data.counts||{}).situations||{});
  document.getElementById('mpu-sit').innerHTML='<option value="">Every situation</option>'+sits.map(s=>`<option>${esc(s)}</option>`).join('');
  document.querySelectorAll('[data-mputab]').forEach(b=>b.onclick=()=>{ if(MPU.tab===b.dataset.mputab) return; MPU.tab=b.dataset.mputab; MPU.limit=150; mpuSyncTabs(); mpuRender(); syncURL(); });
  let t=0;
  document.getElementById('mpu-q').oninput=()=>{ clearTimeout(t); t=setTimeout(()=>{ MPU.limit=150; mpuRender(); },120); };
  ['mpu-sit','mpu-lev'].forEach(id=>document.getElementById(id).onchange=()=>{ MPU.limit=150; mpuRender(); });
  document.querySelectorAll('[data-mpuon]').forEach(b=>b.onclick=()=>{ const k=b.dataset.mpuon; MPU.on[k]=!MPU.on[k]; MPU.limit=150; mpuSyncTabs(); mpuRender(); });
  document.getElementById('mpu-clear').onclick=()=>{
    document.getElementById('mpu-q').value=''; document.getElementById('mpu-sit').value=''; document.getElementById('mpu-lev').value='';
    MPU.on={size:true, caution:false, breakout:false, surge:false, board:false}; MPU.limit=150; mpuSyncTabs(); mpuRender();
  };
  document.getElementById('mpu-csv').onclick=mpuCsv;
  const body=document.getElementById('mpu-body');
  body.onclick=e=>{
    if(e.target.closest('a')) return;
    const more=e.target.closest('#mpu-more'); if(more){ MPU.limit=Infinity; mpuRender(); return; }
    const th=e.target.closest('th[data-mpusort]'); if(!th) return;
    const s=MPU.sort[MPU.tab], k=th.dataset.mpusort;
    MPU.sort[MPU.tab]= s[0]===k ? [k,-s[1]] : [k, ['sym','name','sit'].includes(k)?1:-1];
    mpuRender();
  };
}

function mpuSyncTabs(){
  document.querySelectorAll('[data-mputab]').forEach(b=>{ const on=b.dataset.mputab===MPU.tab; b.classList.toggle('on',on); b.setAttribute('aria-selected',String(on)); });
  document.querySelectorAll('[data-mpuon]').forEach(b=>{ b.classList.toggle('on',MPU.on[b.dataset.mpuon]); b.setAttribute('aria-pressed',String(MPU.on[b.dataset.mpuon])); });
  document.querySelectorAll('.mpu-stockonly').forEach(el=>el.hidden=MPU.tab==='report');
}

function mpuRows(){
  const q=document.getElementById('mpu-q').value.trim().toLowerCase(), rep=MPU.tab==='report';
  const sit=document.getElementById('mpu-sit').value, lev=document.getElementById('mpu-lev').value, on=MPU.on;
  const rows=(rep?MPU.report:MPU.rows).filter(x=>{
    if(q && !x._q.includes(q)) return false;
    if(rep) return true;
    if(sit && x.sit!==sit) return false;
    if(lev && x.lev!==lev) return false;
    if(on.size && !x.size_ok) return false;
    if(on.caution && !x.caution) return false;
    if(on.breakout && !x.breakout) return false;
    if(on.surge && !x.surge) return false;
    if(on.board && !x._bd) return false;
    return true;
  });
  const [k,dir]=MPU.sort[MPU.tab];
  return rows.sort((a,b)=>{ const x=a[k], y=b[k];
    if(x==null || y==null) return (x==null)-(y==null) || a.sym.localeCompare(b.sym);      /* blanks last, either way */
    return (typeof x==='string' ? x.localeCompare(y) : x-y)*dir || a.sym.localeCompare(b.sym); });
}

function mpuRender(){
  const body=document.getElementById('mpu-body'); if(!body || !MPU.data) return;
  const rows=mpuRows(), cols=mpuCols(MPU.tab), all=(MPU.tab==='report'?MPU.report:MPU.rows).length, [sk,sd]=MPU.sort[MPU.tab];
  const small=MPU.tab!=='report' && MPU.on.size ? MPU.rows.filter(x=>!x.size_ok).length : 0;
  document.getElementById('mpu-count').textContent=`${fmtI(rows.length)} of ${fmtI(all)}`+(small?` · ${fmtI(small)} positions under ₹10 crore hidden`:'');
  if(!rows.length){ body.innerHTML='<p class="view-hint">Nothing matches. Clear the search or switch a filter off.</p>'; return; }
  const shown=rows.slice(0,MPU.limit);
  body.innerHTML=`<div class="mv-tablewrap"><table class="mv-table mpu-table"><thead><tr>${cols.map(c=>
      `<th class="${c.n?'n':''}" data-mpusort="${c.k}"${c.t?` title="${ea(c.t)}"`:''} aria-sort="${c.k===sk?(sd>0?'ascending':'descending'):'none'}">${c.label}${c.k===sk?`<i class="mpu-arrow">${sd>0?'▲':'▼'}</i>`:''}</th>`).join('')}</tr></thead>
    <tbody>${shown.map(x=>`<tr>${cols.map(c=>`<td class="${c.n?'n':''}">${c.f(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
    + (rows.length>shown.length ? `<p class="mpu-morewrap"><button class="btn" id="mpu-more" type="button">Show all ${fmtI(rows.length)}</button></p>` : '');
}

function mpuCsv(){
  if(!MPU.data) return;
  const rows=mpuRows(), d=MPU.data, text=h=>h.replace(/<small>/g,' (').replace(/<\/small>/g,')').replace(/<[^>]+>/g,'');
  const cols=MPU.tab==='report' ? mpuCols('report').map(c=>[text(c.label),c.k])
    : [['Symbol','sym'],['Company','name'],['ISIN','isin'], ...mpuCols(MPU.tab).slice(1).map(c=>[text(c.label),c.k]),
       ...(MPU.tab==='swing' ? [['Leverage level','lev'],['Caution','caution'],['Volume surge','surge']] : [])];
  const flags=new Set(['caution','breakout','surge','on_master']);
  const lines=[cols.map(c=>csvCell(c[0])).join(',')].concat(rows.map(x=>cols.map(([,k])=>csvCell(flags.has(k) ? (x[k]==null?'':x[k]?'Yes':'No') : x[k]??'')).join(',')));
  const url=URL.createObjectURL(new Blob(['﻿'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a'); link.href=url; link.download=`marginpulse-${MPU.tab}-${d.mtf_date}.csv`;
  document.body.appendChild(link); link.click(); link.remove(); setTimeout(()=>URL.revokeObjectURL(url),4000);
}

async function openSStrength(){
  const body=document.getElementById('ss-body');
  if(!SS.data){
    body.innerHTML='<p class="view-hint">Loading…</p>';
    try{ [SS.data, SS.hist, SS.daily]=await Promise.all([fetchJSON('/api/sector-strength'), fetchJSON('/api/sector-strength/history').catch(()=>null),
      fetchJSON('/api/sector-strength/daily').catch(()=>null), sscLoad()]); }
    catch(e){ body.innerHTML='<p class="view-hint">Sector Strength could not be loaded.</p>'; return; }
    try{ const p=JSON.parse(localStorage.getItem('dms.ss')||'{}'); if(p.mode && !/[#&]sw=/.test(location.hash)){ SS.mode=p.mode; if(p.sel) SS.sel=p.sel; } SS.liquid=!!p.liquid; SS.nosme=!!p.nosme; }catch(e){}
    if(SS.mode==='day' && !(SS.data.sessions||[]).length) SS.mode='cum';
  }
  if(!SS.data.sectors || !SS.data.sectors.length){ body.innerHTML='<p class="view-hint">Not built yet — it refreshes automatically after each trading day.</p>'; return; }
  ssRender();
  if(!SSI.days) ssiLoad().then(()=>{ if(VIEW==='sstrength') ssRender(); });
  if(!SS.liveAsked){ SS.liveAsked=true; ssLiveLoad(true).then(()=>{ if(VIEW==='sstrength') ssRender(); }); }
  else if(SS.live && SS.live.status==='live' && Date.now()-Date.parse(SS.live.as_of)>60000) ssLiveLoad().then(()=>{ if(VIEW==='sstrength') ssRender(); });
}
document.addEventListener('visibilitychange', ()=>{ if(!document.hidden && VIEW==='sstrength' && SS.live && SS.live.status==='live' && Date.now()-Date.parse(SS.live.as_of)>60000) ssLiveLoad().then(()=>ssRender()); });
function ssSave(){ try{ localStorage.setItem('dms.ss',JSON.stringify({mode:SS.mode,sel:SS.sel,liquid:SS.liquid,nosme:SS.nosme})); }catch(e){} }
function ssStickTop(){ const n=document.getElementById('topnav'); document.documentElement.style.setProperty('--ss-top', (n?n.offsetHeight:0)+'px'); }
window.addEventListener('resize', ssStickTop);
function ssRender(){
  ssStickTop();
  const d=SS.data, body=document.getElementById('ss-body'), cols=ssCols(), cur=ssCur();
  SS.sel=cur.k;
  document.getElementById('ss-asof').textContent = d.asof ? 'Closing prices of '+rcDayLong(d.asof) : '';
  const ctr=`<div class="ss-bar">
    <div class="rc-seg" role="group" aria-label="How to read the moves"><button type="button" data-ssm="cum" class="${SS.mode==='cum'?'on':''}" title="Each stock's change from the close N sessions ago">Over the last N days</button><button type="button" data-ssm="day" class="${SS.mode==='day'?'on':''}" title="Each session's own change">Day by day</button></div>
    <div class="rc-seg" role="group" aria-label="${SS.mode==='day'?'Session':'Window'}">${cols.map(c=>`<button type="button" data-ssw="${c.k}" class="${cur.k===c.k?'on':''}">${c.label}</button>`).join('')}</div>
    <label class="news-pm"><input type="checkbox" id="ss-liq"${SS.liquid?' checked':''}> Liquid only (₹${fmt(d.liquid_turnover_cr||1,0)} Cr+/day)</label>
    <label class="news-pm"><input type="checkbox" id="ss-sme"${SS.nosme?' checked':''}> Hide SME</label></div>
    ${ssLiveBar()}
    <p class="cp-sub ss-explain">${SS.mode==='day'
      ? 'Day by day: each column is that session\'s own move — the close against the previous close.'
      : 'Over the last N days: <b>3D</b> is the change from the close three sessions ago to the latest close (the sum of those days\' moves, compounded) — not a single day\'s move. Switch to <b>Day by day</b> to see each session separately.'}</p>`;
  body.innerHTML = ctr + (SS.slug ? ssDetail() : sscHtml() + ssOverview());
  if(body.querySelector('#ssc-box')) sscWire(body);
  ssiWire(body); ssbhWire(body);
  body.querySelectorAll('[data-ssm]').forEach(b=>b.onclick=()=>{ if(SS.mode===b.dataset.ssm) return; SS.histDate=null; SS.mode=b.dataset.ssm; SS.sel = SS.sel==='live' && ssLiveCol().length ? 'live' : SS.mode==='day' ? 'd'+((d.sessions||[]).length-1) : 'r3'; SS.sort=null; ssSave(); ssRender(); syncURL(); });
  body.querySelectorAll('[data-ssw]').forEach(b=>b.onclick=()=>{ SS.sel=b.dataset.ssw; SS.sort=null; SS.histDate=null; ssSave(); ssRender(); syncURL(); });
  document.getElementById('ss-liq').onchange=e=>{ SS.liquid=e.target.checked; ssSave(); ssRender(); };
  document.getElementById('ss-sme').onchange=e=>{ SS.nosme=e.target.checked; ssSave(); ssRender(); };
  body.querySelectorAll('[data-sstf]').forEach(th=>th.onclick=()=>{ const k=th.dataset.sstf; if((SS.tfSort||'a50')===k) SS.tfDir=-(SS.tfDir||-1); else { SS.tfSort=k; SS.tfDir=k==='name'?1:-1; } ssRender(); });
  body.querySelectorAll('[data-ssrw]').forEach(b=>b.onclick=()=>{ SS.rankW=+b.dataset.ssrw; ssRender(); });
  body.querySelectorAll('[data-ssbeat]').forEach(b=>b.onclick=()=>{ SS.beat=b.dataset.ssbeat; ssRender(); });
  const goDate=(raw, keep)=>{
    if(!raw) return;
    const v=ssSnapDate(raw); if(!v) return;
    SS.dayNote = v!==raw ? `The market was closed on ${rcDayLong(raw)}; showing the session before it, ${rcDayLong(v)}.` : '';
    const i=(d.sessions||[]).indexOf(v);
    if(i>=0){ SS.histDate=null; SS.mode='day'; SS.sel='d'+i; ssSave(); } else SS.histDate=v;
    ssRender(); syncURL();
    if(keep){ const c=document.getElementById('ss-tfcard'); if(c) c.scrollIntoView({block:'start'}); window.scrollBy(0,-(parseInt(getComputedStyle(document.documentElement).getPropertyValue('--ss-top'))||0)-10); }
  };
  const ad=document.getElementById('ss-anyday'); if(ad) ad.onchange=()=>goDate(ad.value);
  const td=document.getElementById('ss-tfdate'); if(td) td.onchange=()=>goDate(td.value, true);
  const tl=document.getElementById('ss-tflatest'); if(tl) tl.onclick=()=>{ SS.dayNote=''; SS.histDate=null; if(SS.mode==='day') SS.sel='d'+((d.sessions||[]).length-1); ssSave(); ssRender(); syncURL(); };
  body.querySelectorAll('[data-sstfstep]').forEach(bn=>bn.onclick=()=>{ const ds=ssDailyDates(), k=ds.indexOf(ssTfDate())+(+bn.dataset.sstfstep); if(ds[k]) goDate(ds[k], true); });
  const cv=document.getElementById('ss-tfcsv'); if(cv) cv.onclick=()=>ssTfCsv(false);
  const ca=document.getElementById('ss-tfcsvall'); if(ca) ca.onclick=()=>ssTfCsv(true);
  const gl=document.getElementById('ss-golive'); if(gl) gl.onclick=()=>{ SS.histDate=null; SS.sel='live'; ssSave(); ssRender(); syncURL(); };
  const kc=document.getElementById('ss-kite'); if(kc) kc.onclick=e=>{ e.preventDefault(); ssKiteConnect(); };
  const dp=document.getElementById('ss-date'); if(dp) dp.onchange=()=>{
    const v=dp.value, i=(d.sessions||[]).indexOf(v);
    SS.dayNote='';
    if(!v){ SS.histDate=null; }
    else if(v==='live'){ SS.histDate=null; SS.sel='live'; ssSave(); }
    else if(i>=0){ SS.histDate=null; SS.mode='day'; SS.sel='d'+i; ssSave(); }
    else SS.histDate=v;
    ssRender(); syncURL();
  };
  body.querySelectorAll('[data-ss]').forEach(el=>el.onclick=e=>{ if(e.target.closest('a')) return; SS.slug=el.dataset.ss; SS.ind=''; SS.q=''; ssRender(); syncURL(); window.scrollTo({top:0}); });
  const back=document.getElementById('ss-back'); if(back) back.onclick=e=>{ e.preventDefault(); SS.slug=null; ssRender(); syncURL(); };
  body.querySelectorAll('[data-ss-sort]').forEach(th=>th.onclick=()=>{ const k=th.dataset.ssSort; const now=SS.sort||cur.k; if(now===k) SS.dir=-SS.dir; else { SS.sort=k; SS.dir= k==='name'?1:-1; } ssRender(); });
  body.querySelectorAll('[data-ss-ind]').forEach(b=>b.onclick=()=>{ SS.ind = SS.ind===b.dataset.ssInd ? '' : b.dataset.ssInd; ssRender(); });
  const q=document.getElementById('ss-q'); if(q){ q.oninput=()=>{ clearTimeout(SS.t); SS.t=setTimeout(()=>{ SS.q=q.value.trim().toLowerCase(); ssRender(); const n=document.getElementById('ss-q'); n.focus(); n.setSelectionRange(n.value.length,n.value.length); },180); }; }
  body.querySelectorAll('[data-co]').forEach(a=>a.onclick=e=>{ e.preventDefault(); e.stopPropagation(); openCompanyPage(a.dataset.co); });
}
function ssBenchRow(cols, cur){
  const b=SS.data.benchmark; if(!b) return '';
  return `<tr class="ss-bench"><td class="ss-benchc"><b>${esc(b.name)}</b><small>${fmtI(b.constituents)} stocks · index ${b.close?fmtI(b.close):''}</small></td>
    ${cols.map(c=>{ const x=c.bb(), p=ssPu(x); return `<td style="background-image:linear-gradient(${ssHeat(p)},${ssHeat(p)})" class="ss-benchc${cur.k===c.k?' cur':''}"><b>${p==null?'—':fmt(p,0)+'%'}</b><small>index ${ssPct(c.bench(),2)}</small></td>`; }).join('')}</tr>`;
}
/* dates the picker offers: the last 60 sessions, newest first */
function ssDailyDates(){ return (SS.daily&&SS.daily.dates&&SS.daily.dates.length ? SS.daily.dates : (SS.hist&&SS.hist.dates)||[]); }
/* any calendar day: that session, or the last one before it when the market was shut */
function ssSnapDate(v){ const ds=ssDailyDates(); let best=null; for(const x of ds){ if(x<=v) best=x; else break; } return best; }
function ssDateOptions(){
  const dates=(SS.data.sessions||[]).slice().reverse();
  const cur = SS.histDate || (SS.mode==='day' && /^d\d$/.test(SS.sel) ? (SS.data.sessions||[])[+String(SS.sel).slice(1)] : '');
  const lc=ssLiveCol()[0];
  return `<option value="">${SS.mode==='day'?'Pick a date':'Pick a date (day by day)'}</option>`
    + (lc?`<option value="live"${!SS.histDate&&SS.sel==='live'?' selected':''}>● ${esc(lc.label.replace(/^LIVE/,'Live'))} (Zerodha)</option>`:'')
    + dates.map(x=>`<option value="${x}"${x===cur?' selected':''}>${esc(rcDayShort(x))}</option>`).join('')
    + (SS.histDate && !dates.includes(SS.histDate) ? `<option value="${SS.histDate}" selected>${esc(rcDayShort(SS.histDate))}</option>` : '');
}
/* one older session, from the 60-session history: share up and median move per sector vs the Nifty 500 */
function ssHistDay(){
  const D=SS.daily, useD=!!(D&&D.dates&&D.dates.includes(SS.histDate));
  const h=SS.hist, i=useD ? D.dates.indexOf(SS.histDate) : h.dates.indexOf(SS.histDate);
  const n=useD ? D.nifty500[i] : (h.nifty500&&h.nifty500['1']&&h.nifty500['1'][i]), nRet=n?n[1]:null, nUp=n?n[0]:null;
  const SS_GRP={theme:'Themes', nse:'All NSE sectors'};
  let rows=SS.data.sectors.map(sec=>{ const x=useD ? (D.sectors[sec.slug]||[])[i] : ((h.sectors[sec.slug]||{})['1']||[])[i];
      return {sec, up:x?x[0]:null, med:x?x[1]:null, n:x&&x[2]!=null?x[2]:null}; })
    .filter(r=>r.up!=null).map(r=>({...r, vs: r.med!=null&&nRet!=null ? r.med-nRet : null}));
  const all=rows.length;
  if(SS.beat) rows=rows.filter(r=>SS.beat==='beat' ? r.vs>0 : r.vs!=null && r.vs<=0);
  const g=r=>r.sec.group==='nse'?1:0;
  rows.sort((a,b)=>g(a)-g(b) || (SS.beat ? (b.vs??-99)-(a.vs??-99) : (b.up??-1)-(a.up??-1)));
  return `<div class="ss-heatwrap"><table class="ss-heat ss-hday"><thead><tr><th></th><th class="cur">% of stocks up · ${esc(rcDayShort(SS.histDate))}</th><th>Median move</th><th>vs Nifty 500</th></tr></thead><tbody>
    ${SS.dayNote?`<tr><td colspan="4" class="cp-sub" style="text-align:left;padding:6px 4px">${esc(SS.dayNote)}</td></tr>`:''}
    <tr class="ss-bench"><td class="ss-benchc"><b>Nifty 500</b><small>${n&&n[2]?n[2]+' of today\'s 500 traded':'500 stocks'}</small></td><td class="ss-benchc cur" style="background-image:linear-gradient(${ssHeat(nUp)},${ssHeat(nUp)})"><b>${nUp==null?'—':fmt(nUp,0)+'%'}</b></td><td class="ss-benchc"><b>index ${ssPct(nRet,2)}</b></td><td class="ss-benchc"></td></tr>
    ${rows.map((r,ri)=>`${ri===0||g(rows[ri-1])!==g(r)?`<tr class="ss-grp"><td colspan="4">${SS_GRP[r.sec.group||'theme']}</td></tr>`:''}<tr data-ss="${ea(r.sec.slug)}"><td><b>${esc(r.sec.name)}</b>${r.n!=null?`<small>${r.n} stocks traded</small>`:''}</td>
      <td style="background:${ssHeat(r.up)}" class="cur"><b>${fmt(r.up,0)}%${r.vs!=null?`<i class="ss-vs ${r.vs>0?'up':'dn'}">${r.vs>0?'▲':'▼'}</i>`:''}</b></td><td><b>${ssPct(r.med,2)}</b></td><td><b>${ssPct(r.vs,2)}</b></td></tr>`).join('')}
    ${!rows.length?`<tr><td colspan="4" class="nd" style="text-align:left;padding:14px">No sector ${SS.beat==='beat'?'beat':'lagged'} the Nifty 500 that day.</td></tr>`:''}
    </tbody></table></div>
    <p class="cp-sub" style="margin-top:8px">${SS.beat?`<b>${rows.length} of ${all}</b> sectors ${SS.beat==='beat'?'beat':'lagged'} the Nifty 500 (${ssPct(nRet,2)}) on ${esc(rcDayLong(SS.histDate))}. `:''}A past session: every member of each sector that traded that day counts (the Liquid only / Hide SME switches apply to the last five sessions). Sectors use today's member lists, so a company listed later isn't in an earlier day. Click a sector to see its stocks on that day.</p>`;
}
function ssOverview(){
  const d=SS.data, cols=ssCols(), cur=ssCur(), b=d.benchmark;
  const bwSel=cur.bench();
  const vsN=r=>{ const x=r.a[cur.k]; return x && x.n && bwSel!=null ? x.median-bwSel : null; };
  const allRows=d.sectors.map(sec=>{ const st=ssStocks(sec); return {sec, st, a:Object.fromEntries(cols.map(c=>[c.k, ssAgg(st,c)]))}; });
  const rows=allRows.filter(r=>!SS.beat || (SS.beat==='beat' ? vsN(r)>0 : vsN(r)!=null && vsN(r)<=0));
  const gOrd=r=>r.sec.group==='nse'?1:0;
  rows.sort((x,y)=>gOrd(x)-gOrd(y) || (SS.beat ? (vsN(y)??-99)-(vsN(x)??-99) : (ssPu(y.a[cur.k])??-1)-(ssPu(x.a[cur.k])??-1)));
  const SS_GRP={theme:'Themes', nse:'All NSE sectors'};
  const bpu=ssPu(cur.bb()), bw=cur.bench();
  const heat=`<div class="cp-card"><div class="cp-card-h"><h3>Share of stocks up</h3><span class="cp-sub">each cell: % of the sector's stocks that rose ${SS.mode==='day'?'that day':'over that window'} · how many · median move · click a sector</span></div>
    <div class="ss-beatbar"><span class="cp-lab">Against the Nifty 500 · ${esc(cur.label)}</span><div class="rc-seg" role="group" aria-label="Against the Nifty 500">
      <button type="button" data-ssbeat="" class="${!SS.beat?'on':''}">All sectors</button><button type="button" data-ssbeat="beat" class="${SS.beat==='beat'?'on':''}">▲ Beat Nifty 500</button><button type="button" data-ssbeat="lag" class="${SS.beat==='lag'?'on':''}">▼ Lagged Nifty 500</button></div>
      <label class="ss-datepick"><span class="cp-lab">Date</span><select class="gal-select" id="ss-date" aria-label="Date">${ssDateOptions()}</select></label>
      ${ssDailyDates().length?`<label class="ss-datepick" title="Any trading day since ${esc(rcDayLong(ssDailyDates()[0]))}"><span class="cp-lab">or any day</span><input type="date" class="gal-select" id="ss-anyday" min="${ssDailyDates()[0]}" max="${ssDailyDates()[ssDailyDates().length-1]}" value="${SS.histDate||''}"></label>`:''}
      ${ssLiveCol().length?`<button type="button" class="ss-livebtn${!SS.histDate&&SS.sel==='live'?' on':''}" id="ss-golive" title="Compare every sector with the Nifty 500 on today's live prices"><i></i>Live vs Nifty 500</button>`:''}</div>
    <div class="ss-heatwrap"><table class="ss-heat"><thead><tr><th></th>${cols.map(c=>`<th class="${cur.k===c.k?'cur':''}">${c.label}</th>`).join('')}</tr></thead><tbody>
    ${ssBenchRow(cols, cur)}
    ${rows.map(({sec,st,a},ri)=>`${ri===0||gOrd(rows[ri-1])!==gOrd(rows[ri])?`<tr class="ss-grp"><td colspan="${cols.length+1}">${SS_GRP[sec.group||'theme']}</td></tr>`:''}<tr data-ss="${ea(sec.slug)}"><td><b>${esc(sec.name)}</b><small>${st.length} stocks</small></td>
      ${cols.map(c=>{ const x=a[c.k], p=ssPu(x), bn=c.bench(), vs=x.n&&bn!=null?x.median-bn:null;
        return `<td style="background:${ssHeat(p)}" class="${cur.k===c.k?'cur':''}"><b>${p==null?'—':fmt(p,0)+'%'}${vs!=null?`<i class="ss-vs ${vs>0?'up':'dn'}" title="Median stock ${vs>0?'beat':'lagged'} the Nifty 500 by ${fmt(Math.abs(vs),2)} points">${vs>0?'▲':'▼'}</i>`:''}</b><small>${x.n?x.up+'/'+x.n+' · med '+ssPct(x.median):''}</small></td>`; }).join('')}</tr>`).join('')}
    ${!rows.length?`<tr><td colspan="${cols.length+1}" class="nd" style="text-align:left;padding:14px">No sector ${SS.beat==='beat'?'beat':'lagged'} the Nifty 500 ${esc(cur.long)}.</td></tr>`:''}
    </tbody></table></div>
    ${SS.beat?`<p class="cp-sub" style="margin-top:8px"><b>${rows.length} of ${allRows.length}</b> sectors ${SS.beat==='beat'?'beat':'lagged'} the Nifty 500 (${ssPct(bwSel,2)}) ${esc(cur.long)} — the sector's median stock against the index. Pick another date or window above to re-check.</p>`:`<p class="cp-sub" style="margin-top:8px">▲ / ▼ in a cell: the sector's median stock beat / lagged the Nifty 500 that ${SS.mode==='day'?'day':'window'}.</p>`}</div>`;
  const heatOut = SS.histDate && SS.hist ? heat.slice(0, heat.indexOf('<div class="ss-heatwrap">')) + ssHistDay() + '</div>' : heat;
  const card=({sec,st,a})=>{ const x=a[cur.k], p=ssPu(x);
    const lead=st.filter(s=>cur.get(s)!=null && (s.liquid || SS.liquid)).sort((m,n)=>cur.get(n)-cur.get(m)).slice(0,3);
    const h=cur.hist && SS.hist && SS.hist.sectors && SS.hist.sectors[sec.slug] && SS.hist.sectors[sec.slug][cur.hist];
    const vs = x.n && bw!=null ? x.median-bw : null;
    const tone = p==null?'':p>=70?'ss-hot':p<=30?'ss-cold':'';
    return `<article class="cp-card ss-card ${tone}" data-ss="${ea(sec.slug)}"><div class="cp-card-h"><h3>${esc(sec.name)}</h3><span class="ss-big">${p==null?'—':fmt(p,0)+'%'}</span></div>
      <p class="ss-line"><b>${x.n?x.up:0} / ${x.n||0}</b> up ${esc(cur.long)} · ${x.n?fmt(100*x.up1/x.n,0):'—'}% up more than 1%</p>
      <div class="ss-kv"><span>Median move<b>${ssPct(x.median,2)}</b></span><span>vs Nifty 500<b>${ssPct(vs,2)}</b></span><span>Nifty 500 breadth<b>${bpu==null?'—':fmt(bpu,0)+'%'}</b></span></div>
      ${h?`<div class="ss-sp"><span class="cp-sub">% up (${esc(cur.label)}), last ${h.length} sessions</span>${ssSpark(h)}</div>`:''}
      <p class="cp-lab" style="margin-top:8px">Leading ${esc(cur.long)}${SS.liquid?'':' (liquid stocks)'}</p>
      <ol class="ss-lead">${lead.map(s=>`<li><span>${esc(s.symbol||s.code)}</span><small>${esc((s.full_name||s.name||'').slice(0,28))}</small>${ssPct(cur.get(s))}</li>`).join('')||'<li class="nd">—</li>'}</ol></article>`; };
  const grp=g=>rows.filter(r=>(r.sec.group||'theme')===g);
  /* the per-sector cards were dropped on request: the table above carries the same numbers */
  return heatOut + ssiHtml() + ssTrendFlow() + ssRankGrid() + `
    <p class="caveat">Every listed company in each sector's NSE industries — NSE and BSE, main board and SME — from the exchanges' own closing prices (splits and bonuses accounted for). "vs Nifty 500" is the sector's median stock minus the index. A market-breadth monitor for research, not a buy list: our backtest found broad sector moves gave no dependable edge on their own.</p>`;
}
/* streaks and beats against the Nifty 500, from the daily file: a day "beats" when the sector's median stock
   rose more than the index */
function ssBeatSeries(slug){
  const D=SS.daily; if(!D||!D.dates) return [];
  const s=D.sectors[slug]||[];
  return D.dates.map((dt,i)=>{ const x=s[i], n=D.nifty500[i]; return x&&n&&n[1]!=null&&x[1]!=null ? x[1]-n[1] : null; });
}
function ssStreak(v){
  let k=v.length-1; while(k>=0&&v[k]==null) k--;
  if(k<0) return null;
  const up=v[k]>0; let n=0;
  for(;k>=0;k--){ if(v[k]==null) continue; if((v[k]>0)!==up) break; n++; }
  return up?n:-n;
}
function ssBeats(v, w){ const t=v.filter(x=>x!=null).slice(-w); return t.length?{b:t.filter(x=>x>0).length, n:t.length}:null; }
function ssDrvStock(x){
  for(const sec of SS.data.sectors) for(const s of sec.stocks) if(s.exchange===x.exchange && (x.exchange==='NSE' ? s.symbol===x.key : String(s.code)===x.key)) return s;
  return null;
}
function ssDrvName(x, short){ const s=ssDrvStock(x), n=s?(s.full_name||s.name||x.key):x.key;
  return short ? n.replace(/\b(LIMITED|LTD\.?|L|INDUSTRIES|IND|INTERNATIONAL|INTERNATION|COMPANY|CORPORATION|CORP)\b/gi,'').replace(/\s+/g,' ').trim().split(' ').slice(0,2).join(' ') : n; }
/* under a sector's value ratio: when one or two stocks made most of it, say who, and what the rest did */
function ssDrvNote(f){
  if(!f || !f.spikes || !f.drivers) return '';
  const sp=f.drivers.slice(0,f.spikes).map(x=>ssDrvName(x,true)+' '+fmt(x.x,0)+'×').join(', ');
  return `<small class="ss-drv" title="${ea(f.drivers.map(x=>`${ssDrvName(x)}: ₹${fmtI(x.value_cr)} Cr (${fmt(x.x,1)}× its normal, ${fmt(x.share,0)}% of the sector)`).join('\n'))}">⚠ led by ${esc(sp)}${f.value_ratio_ex!=null?` · rest ${fmt(f.value_ratio_ex,2)}×`:''}</small>`;
}
/* the date the trend table shows: a picked past day, the session picked in Day by day, else the latest close */
function ssTfDate(){
  const d=SS.data, ss=d.sessions||[];
  return SS.histDate || (SS.mode==='day' && /^d\d+$/.test(SS.sel) ? ss[+SS.sel.slice(1)] : null) || d.asof;
}
function ssTfIdx(date){ const D=SS.daily; return D&&D.dates ? D.dates.indexOf(date) : -1; }
const ssAvgPrev=(a,i,w)=>{ const t=(a||[]).slice(Math.max(0,i-w),i).filter(x=>x!=null&&x>0); return t.length?t.reduce((p,x)=>p+x,0)/t.length:null; };
/* one sector's (or "nifty500") trend and flow on daily.json session i */
function ssTfAt(slug, i){
  const h=((SS.daily||{}).trend||{})[slug]; if(!h) return {t:{}, f:{}};
  const g=k=>h[k]?h[k][i]:null, v20=ssAvgPrev(h.v,i,20), d20=ssAvgPrev(h.dl,i,20);
  return {t:{above50:g('a50'), above200:g('a200'), hi52:g('hi'), lo52:g('lo'), n:g('n')},
    f:{value_cr:g('v'), value_avg20_cr:v20, value_ratio:g('vr')??(g('v')!=null&&v20?g('v')/v20:null), deliv_pct:g('dl'), deliv_avg20_pct:d20}};
}
function ssTfRows(date){
  const latest = !date || date===SS.data.asof, i=ssTfIdx(date);
  if(!latest) return SS.data.sectors.map(sec=>{ const v=ssBeatSeries(sec.slug).slice(0,i+1), x=ssTfAt(sec.slug,i);
    return {sec, t:x.t, f:x.f, streak:ssStreak(v), b10:ssBeats(v,10), b20:ssBeats(v,20), live:null, liveR:null}; });
  return SS.data.sectors.map(sec=>{ const v=ssBeatSeries(sec.slug), t=sec.trend||{}, f=sec.flow||{};
    const lv=SS.live&&SS.live.sector_value&&SS.live.status==='live' ? SS.live.sector_value[sec.slug] : null;
    return {sec, t, f, streak:ssStreak(v), b10:ssBeats(v,10), b20:ssBeats(v,20), live:lv, liveR: lv!=null&&f.value_avg20_cr ? lv/f.value_avg20_cr : null}; });
}
function ssTrendFlow(){
  const d=SS.data, b=d.benchmark||{};
  if(!d.sectors.some(s=>s.trend)) return '';
  const date=ssTfDate(), latest=date===d.asof, di=ssTfIdx(date);
  if(!latest && di<0) return `<div class="cp-card"><div class="cp-card-h"><h3>Trend &amp; money flow</h3></div><p class="view-hint">No trend history for ${esc(rcDayLong(date))}.</p></div>`;
  const rows=ssTfRows(date);
  const SS_GRP={theme:'Themes', nse:'All NSE sectors'};
  const K={a50:r=>r.t.above50, a200:r=>r.t.above200, hi:r=>r.t.hi52, lo:r=>r.t.lo52, vr:r=>r.f.value_ratio, dl:r=>r.f.deliv_pct&&r.f.deliv_avg20_pct?r.f.deliv_pct-r.f.deliv_avg20_pct:null,
    live:r=>r.liveR, st:r=>r.streak, b10:r=>r.b10?r.b10.b:null, b20:r=>r.b20?r.b20.b:null, name:r=>r.sec.name};
  const sk=SS.tfSort||'a50', dir=SS.tfDir||-1, gOrd=r=>r.sec.group==='nse'?1:0;
  rows.sort((x,y)=>{ const g=gOrd(x)-gOrd(y); if(g) return g; const a=K[sk](x), c=K[sk](y);
    if(sk==='name') return dir*String(a).localeCompare(String(c)); if(a==null&&c==null) return 0; if(a==null) return 1; if(c==null) return -1; return dir*(a-c); });
  const live=latest && !!(SS.live&&SS.live.status==='live'&&SS.live.sector_value);
  const th=(k,l,tip)=>`<th data-sstf="${k}" title="${ea(tip||'')}">${l}${sk===k?(dir<0?' ↓':' ↑'):''}</th>`;
  const pctCell=v=>v==null?'<td>—</td>':`<td style="background-image:linear-gradient(${ssHeat(v)},${ssHeat(v)})"><b>${fmt(v,0)}%</b></td>`;
  const vr=v=>v==null?'—':`<b class="${v>=1.5?'ov-up':v<=0.6?'ov-dn':''}">${fmt(v,2)}×</b>`;
  const dlv=f=>f.deliv_pct==null?'—':`<b>${fmt(f.deliv_pct,1)}%</b><small>${f.deliv_avg20_pct!=null?'20D '+fmt(f.deliv_avg20_pct,1)+'%':''}</small>`;
  const strk=n=>n==null?'—':`<b class="${n>0?'ov-up':'ov-dn'}">${n>0?'▲':'▼'} ${Math.abs(n)}d</b>`;
  const bt=x=>x?`<b>${x.b}</b><small>of ${x.n}</small>`:'—';
  const row=(name,sub,t,f,extra,attr)=>`<tr${attr||''}><td class="ss-tfn"><b>${esc(name)}</b><small>${sub}</small></td>${pctCell(t.above50)}${pctCell(t.above200)}
    <td><b class="${t.hi52?'ov-up':''}">${t.hi52??'—'}</b></td><td><b class="${t.lo52?'ov-dn':''}">${t.lo52??'—'}</b></td>
    <td>${vr(f.value_ratio)}<small>${f.value_cr!=null?'₹'+fmtI(f.value_cr)+' Cr':''}</small>${ssDrvNote(f)}</td><td>${dlv(f)}</td>${extra}</tr>`;
  const bx=latest?{t:b.trend||{}, f:b.flow||{}}:ssTfAt('nifty500',di);
  const bv=SS.live&&SS.live.benchmark&&SS.live.benchmark.value_cr, bf=bx.f;
  SS.tfExport={date, rows:[{name:b.name||'Nifty 500', group:'benchmark', t:bx.t, f:bx.f}].concat(rows.map(r=>({name:r.sec.name, group:r.sec.group==='nse'?'NSE sector':'Theme', t:r.t, f:r.f, streak:r.streak, b10:r.b10, b20:r.b20})))};
  const DD=ssDailyDates();
  const benchExtra=(live?`<td>${bv!=null?`<b>₹${fmtI(bv)} Cr</b><small>${bf.value_avg20_cr?fmt(100*bv/bf.value_avg20_cr,0)+'% of 20D avg':''}</small>`:'—'}</td>`:'')+'<td colspan="3" class="cp-sub">the benchmark</td>';
  return `<div class="cp-card" id="ss-tfcard"><div class="cp-card-h"><h3>Trend &amp; money flow · ${esc(rcDayLong(date))}</h3><span class="cp-sub">click a heading to sort · click a sector to open it</span></div>
    <div class="ss-tfbar"><label class="ss-datepick"><span class="cp-lab">Date</span><input type="date" class="gal-select" id="ss-tfdate" min="${DD[0]||''}" max="${d.asof}" value="${date}"></label>
      ${!latest?`<button type="button" class="btn ghost" id="ss-tflatest">Latest (${esc(ssDay(d.asof))})</button>`:''}
      <span class="ss-tfnav">${di>0?`<button type="button" class="btn ghost" data-sstfstep="-1" title="Session before">‹ Prev</button>`:''}${!latest&&di>=0?`<button type="button" class="btn ghost" data-sstfstep="1" title="Session after">Next ›</button>`:''}</span>
      <span style="flex:1"></span>
      <button type="button" class="btn ghost" id="ss-tfcsv" title="This table for ${ea(rcDayLong(date))}">⬇ This day (CSV)</button>
      <button type="button" class="btn ghost" id="ss-tfcsvall" title="Every sector, every session since ${ea(DD[0]?rcDayLong(DD[0]):'')}">⬇ Full 3 years (CSV)</button></div>
    <div class="ss-heatwrap"><table class="ss-heat ss-tf"><thead><tr>${th('name','Sector')}${th('a50','Above<br>50-EMA','Share of the sector\'s stocks closing above their 50-day EMA')}${th('a200','Above<br>200-EMA','Share above the 200-day EMA')}
      ${th('hi','52W<br>highs','Stocks that closed at a 52-week high')}${th('lo','52W<br>lows','Stocks that closed at a 52-week low')}${th('vr','Value traded<br>vs 20D avg','The sector\'s traded value against its own 20-session average')}
      ${th('dl','Delivery %','Share of NSE traded value taken into demat, against its 20-session average (sorts by the gap)')}${live?th('live','Live value<br>today','Traded so far today (Zerodha), as a share of a full day\'s 20D average'):''}
      ${th('st','Streak vs<br>Nifty 500','Sessions in a row the median stock beat (▲) or lagged (▼) the Nifty 500')}${th('b10','Beat N500<br>last 10D')}${th('b20','Beat N500<br>last 20D')}</tr></thead><tbody>
    ${row(b.name||'Nifty 500', latest?`${fmtI(b.constituents||500)} stocks`:`${bx.t.n??'—'} of today's 500 with a price`, bx.t, bf, benchExtra, ' class="ss-bench"')}
    ${rows.map((r,ri)=>`${ri===0||gOrd(rows[ri-1])!==gOrd(r)?`<tr class="ss-grp"><td colspan="${live?11:10}">${SS_GRP[r.sec.group||'theme']}</td></tr>`:''}${row(r.sec.name, `${r.t.n??'—'} stocks`, r.t, r.f,
      (live?`<td>${r.live!=null?`<b>₹${fmtI(r.live)} Cr</b><small>${r.liveR!=null?fmt(100*r.liveR,0)+'% of 20D avg':''}</small>`:'—'}</td>`:'')+`<td>${strk(r.streak)}</td><td>${bt(r.b10)}</td><td>${bt(r.b20)}</td>`, ` data-ss="${ea(r.sec.slug)}"`)}`).join('')}
    </tbody></table></div>
    <p class="cp-sub" style="margin-top:8px">50/200-EMA and 52-week figures use split-adjusted closes; a stock needs 50 / 200 / 250 sessions of history to count. Value traded counts NSE and BSE; delivery % is NSE only, from NSE's daily delivery file. ⚠ = one or two stocks traded 3×+ their own normal and made up a big part of the sector's money; "rest" is the ratio without them (hover for amounts; latest day only). "Beat" means the sector's median stock rose more than the Nifty 500 that day; streak and beats count back from the date shown. Delivery % goes back as far as NSE's delivery files have been collected.</p></div>`;
}
const SS_CSV_HEAD=['Date','Sector','Group','Stocks','% above 50-EMA','% above 200-EMA','52W highs','52W lows','Value traded (Rs Cr)','Value 20D avg (Rs Cr)','Value vs 20D avg (x)','Delivery %','Delivery 20D avg %'];
function ssCsvRow(date, name, group, t, f){
  const r=v=>v==null||v===''?'':(typeof v==='number'?+v.toFixed(2):v);
  return [date, name, group, r(t.n), r(t.above50), r(t.above200), r(t.hi52), r(t.lo52), r(f.value_cr), r(f.value_avg20_cr), r(f.value_ratio), r(f.deliv_pct), r(f.deliv_avg20_pct)];
}
function ssTfCsv(all){
  const q=x=>{ const v=String(x); return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v; };
  let lines, name;
  if(!all){
    const E=SS.tfExport; if(!E) return;
    lines=[SS_CSV_HEAD.concat(['Streak vs Nifty 500 (days, - = lagging)','Beat Nifty 500 last 10D','Beat Nifty 500 last 20D'])]
      .concat(E.rows.map(r=>ssCsvRow(E.date, r.name, r.group, r.t, r.f).concat([r.streak??'', r.b10?r.b10.b:'', r.b20?r.b20.b:''])));
    name=`sector-trend-flow-${E.date}.csv`;
  } else {
    const D=SS.daily; if(!D||!D.trend) return;
    const secs=[{slug:'nifty500', name:'Nifty 500', group:'benchmark'}].concat(SS.data.sectors.map(s=>({slug:s.slug, name:s.name, group:s.group==='nse'?'NSE sector':'Theme'})));
    lines=[SS_CSV_HEAD];
    D.dates.forEach((dt,i)=>secs.forEach(s=>{ const x=ssTfAt(s.slug,i); lines.push(ssCsvRow(dt, s.name, s.group, x.t, x.f)); }));
    name=`sector-trend-flow-${D.dates[0]}-to-${D.dates[D.dates.length-1]}.csv`;
  }
  const blob=new Blob(['\ufeff'+lines.map(l=>l.map(q).join(',')).join('\n')], {type:'text/csv;charset=utf-8'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href), 2000);
}
/* each sector's daily rank (median move minus the Nifty 500) over the last sessions: green = near the top */
function ssRankGrid(){
  const D=SS.daily; if(!D||!D.dates||D.dates.length<5) return '';
  const at=ssTfIdx(ssTfDate()), L=(at>=0?at:D.dates.length-1)+1, W=SS.rankW||20, idx=[...Array(Math.min(W,L)).keys()].map(k=>L-1-k);   /* newest first, ending at the date in view */
  const secs=SS.data.sectors;
  const rank={}; secs.forEach(s=>rank[s.slug]={});
  idx.forEach(i=>{ const n=D.nifty500[i]; if(!n||n[1]==null) return;
    const v=secs.map(s=>{ const x=(D.sectors[s.slug]||[])[i]; return [s.slug, x&&x[1]!=null?x[1]-n[1]:null]; }).filter(x=>x[1]!=null).sort((a,b)=>b[1]-a[1]);
    v.forEach(([slug,val],r)=>rank[slug][i]=[r+1, val, v.length]); });
  const avg=slug=>{ const r=idx.map(i=>rank[slug][i]).filter(Boolean); return r.length?r.reduce((a,x)=>a+x[0],0)/r.length:999; };
  const rows=secs.slice().sort((a,b)=>avg(a.slug)-avg(b.slug));
  const col=x=>{ if(!x) return 'transparent'; const t=1-(x[0]-1)/Math.max(1,x[2]-1); return `hsla(${Math.round(t*130)} 70% 45% / ${(.12+.5*Math.abs(t-.5)*2).toFixed(2)})`; };
  return `<div class="cp-card"><div class="cp-card-h"><h3>Rank history</h3><span class="cp-sub">each day's rank of every sector by its median move minus the Nifty 500 · 1 = strongest · newest on the left · sorted by average rank</span></div>
    <div class="rc-seg" role="group" aria-label="Sessions" style="margin-bottom:10px">${[20,60].map(w=>`<button type="button" data-ssrw="${w}" class="${W===w?'on':''}">Last ${w} sessions</button>`).join('')}</div>
    <div class="ss-heatwrap"><table class="ss-rank"><thead><tr><th>Sector</th><th title="Average rank over these sessions">Avg</th>${idx.map(i=>`<th>${esc(ssDay(D.dates[i]))}</th>`).join('')}</tr></thead><tbody>
    ${rows.map(s=>`<tr data-ss="${ea(s.slug)}"><td><b>${esc(s.name)}</b></td><td><b>${avg(s.slug)<999?fmt(avg(s.slug),0):'—'}</b></td>${idx.map(i=>{ const x=rank[s.slug][i];
      return `<td style="background:${col(x)}" title="${ea(s.name)} · ${ea(rcDayShort(D.dates[i]))}${x?` · rank ${x[0]} of ${x[2]} · ${x[1]>0?'+':''}${fmt(x[1],2)} pts vs Nifty 500`:' · no data'}">${x?x[0]:''}</td>`; }).join('')}</tr>`).join('')}
    </tbody></table></div></div>`;
}
/* ---------- a plain line chart for Sector Strength's newer cards: one y-axis, end labels, a crosshair tooltip ----------
   o: {n, xTick(i) -> label or '', tipTitle(i), series:[{label,color,dash,vals}], yFmt(v), zero} */
function ssLine(box, o){
  if(!box) return;
  const vis=o.series.filter(s=>s.vals.some(v=>v!=null));
  if(!vis.length){ box.innerHTML='<p class="view-hint">No data for this view yet.</p>'; return; }
  const W=Math.max(300, box.clientWidth||800), H=o.h||Math.max(220, Math.min(340, Math.round(W*0.34))), L=6, R=60, T=10, B=24, n=o.n;
  const all=vis.flatMap(s=>s.vals.filter(v=>v!=null));
  let lo=Math.min(...all), hi=Math.max(...all); if(o.zero){ lo=Math.min(lo,0); hi=Math.max(hi,0); }
  if(o.min!=null) lo=Math.min(lo,o.min); if(o.max!=null) hi=Math.max(hi,o.max);
  if(hi-lo<1e-9){ hi+=1; lo-=1; }
  const pad=(hi-lo)*0.06; lo-=pad; hi+=pad;
  const x=i=>L+(W-L-R)*(n>1?i/(n-1):0), y=v=>T+(H-T-B)*(1-(v-lo)/(hi-lo));
  const step=[0.1,0.2,0.25,0.5,1,2,2.5,5,10,20,25,50,100,200,250,500,1000,2000,5000].find(st=>(hi-lo)/st<=6)||10000;
  let grid='';
  for(let v=Math.ceil(lo/step)*step; v<=hi+1e-9; v+=step){ const vv=Math.abs(v)<1e-9?0:v; grid+=`<line x1="${L}" x2="${W-R}" y1="${y(vv)}" y2="${y(vv)}" class="${vv===0&&o.zero?'zero':''}"/><text x="${W-R+6}" y="${y(vv)+4}">${o.yFmt(vv,true)}</text>`; }
  let xl=''; for(let i=0;i<n;i++){ const t=o.xTick(i); if(t) xl+=`<text x="${x(i)}" y="${H-6}" text-anchor="${i===0?'start':i===n-1?'end':'middle'}">${esc(t)}</text>`; }
  const path=s=>{ let d='', pen=false; s.vals.forEach((v,i)=>{ if(v==null){ pen=false; return; } d+=(pen?'L':'M')+x(i).toFixed(1)+','+y(v).toFixed(1); pen=true; }); return d; };
  const lines=vis.map(s=>`<path d="${path(s)}" style="stroke:${s.color}" class="${s.dash?'dash':''}"/>`).join('');
  const ends=vis.map(s=>{ let i=s.vals.length-1; while(i>=0&&s.vals[i]==null) i--; return {s, i, v:s.vals[i], yy:i>=0?y(s.vals[i]):null}; }).filter(e=>e.i>=0).sort((a,b)=>a.yy-b.yy);
  for(let k=1;k<ends.length;k++) if(ends[k].yy-ends[k-1].yy<15) ends[k].yy=ends[k-1].yy+15;
  const dots=ends.map(e=>`<circle cx="${x(e.i)}" cy="${y(e.v)}" r="3.5" style="fill:${e.s.color}" class="ssl-dot"/>`).join('');
  const tags=ends.map(e=>`<g class="ssc-tag" transform="translate(${W-R+2},${e.yy-9})"><rect width="${R-4}" height="18" rx="4" style="fill:${e.s.color}"/><text x="${(R-4)/2}" y="13" text-anchor="middle">${o.yFmt(e.v)}</text></g>`).join('');
  box.innerHTML=`<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" class="ssc-svg"><g class="ssc-grid">${grid}</g><g class="ssc-x">${xl}</g><g class="ssc-lines">${lines}</g>${dots}${tags}
    <line class="ssc-cross" y1="${T}" y2="${H-B}" x1="0" x2="0" visibility="hidden"/><rect class="ssc-hit" x="${L}" y="${T}" width="${W-L-R}" height="${H-T-B}"/></svg><div class="ssc-tip" hidden></div>`;
  const svg=box.querySelector('svg'), hit=box.querySelector('.ssc-hit'), cross=box.querySelector('.ssc-cross'), tip=box.querySelector('.ssc-tip');
  const move=ev=>{
    const rc=svg.getBoundingClientRect(), px=(ev.clientX-rc.left)*W/rc.width;
    const i=Math.max(0,Math.min(n-1,Math.round((px-L)/((W-L-R)/Math.max(1,n-1)))));
    const rows=vis.map(s=>({s,v:s.vals[i]})).filter(r=>r.v!=null).sort((a,b)=>b.v-a.v);
    if(!rows.length){ tip.hidden=true; cross.setAttribute('visibility','hidden'); return; }
    cross.setAttribute('x1',x(i)); cross.setAttribute('x2',x(i)); cross.setAttribute('visibility','visible');
    tip.innerHTML=`<b>${esc(o.tipTitle(i))}</b>`+rows.map(r=>`<div><i style="background:${r.s.color}"></i>${esc(r.s.label)}<span>${o.yFmt(r.v)}</span></div>`).join('');
    tip.hidden=false;
    const left=(x(i)/W)*rc.width, want=left>rc.width/2 ? left-tip.offsetWidth-12 : left+12;
    tip.style.left=Math.max(0, Math.min(rc.width-tip.offsetWidth, want))+'px';   /* stays inside the card on a phone */
  };
  hit.addEventListener('mousemove', move);
  hit.addEventListener('touchmove', e=>{ if(e.touches[0]) move(e.touches[0]); }, {passive:true});
  hit.addEventListener('mouseleave', ()=>{ tip.hidden=true; cross.setAttribute('visibility','hidden'); });
}
const ssSigned=(v,d=2,u='%')=>v==null?'—':`${v>0?'+':''}${fmt(v,d)}${u}`;

/* ---------- Through the day: Zerodha's live prices, recorded every 5 minutes (app/sector_intraday.py) ---------- */
const SSI={days:null, cache:{}, date:null, metric:'vs', picked:null, loadedAt:0};
const SSI_SLOTS=(()=>{ const a=[]; for(let m=9*60+15;m<=15*60+30;m+=5) a.push(String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')); return a; })();
async function ssiLoad(date){
  const j=await fetchJSON('/api/sector-strength/intraday'+(date?'?date='+encodeURIComponent(date):'')).catch(()=>null);
  if(!j) return;
  SSI.days=j.days||[]; SSI.loadedAt=Date.now();
  if(j.day){ SSI.cache[j.day.date]=j.day; if(!SSI.date || !date) SSI.date = date || j.day.date; }
}
function ssiDay(){ return SSI.date ? SSI.cache[SSI.date] : null; }
/* each sector's value at every slot for the metric in view; the Nifty 500 alongside (none for "vs Nifty 500": it is the zero line) */
function ssiVals(day, slug){
  const at=Object.fromEntries(day.times.map((t,k)=>[t,k]));
  return SSI_SLOTS.map(t=>{ const k=at[t]; if(k==null) return null;
    const n=day.nifty500[k]||[];
    if(slug==='nifty500') return SSI.metric==='med' ? n[0] : SSI.metric==='up' ? n[1] : null;
    const r=(day.sectors[slug]||[])[k]; if(!r) return null;
    return SSI.metric==='vs' ? (n[0]==null?null:+(r[0]-n[0]).toFixed(2)) : SSI.metric==='med' ? r[0] : r[1]; });
}
const ssiLast=v=>{ for(let i=v.length-1;i>=0;i--) if(v[i]!=null) return v[i]; return null; };
/* default lines: the sectors followed most closely; "+ Add sector" / × change them for the visit */
const SSI_DEFAULT=['chemicals','defence','financial-services','auto','power','jewellery'];
function ssiDefault(){ const have=new Set(SS.data.sectors.map(s=>s.slug)); return SSI_DEFAULT.filter(k=>have.has(k)); }
function ssiHtml(){
  if(!SSI.days) return '';
  const day=ssiDay();
  if(!day) return `<div class="cp-card ssi"><div class="cp-card-h"><h3>Through the day</h3></div><p class="view-hint" style="margin:0">Starts recording the first day Zerodha is connected: every sector, every 5 minutes from 9:15 to 3:30. Days are kept, so you can look back at any of them.</p></div>`;
  const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
  const live=day.date===today && SS.live && SS.live.status==='live';
  const picked=SSI.picked || ssiDefault(day);
  const names=Object.fromEntries(SS.data.sectors.map(s=>[s.slug,s.name]));
  const M=[['vs','vs Nifty 500','Each sector\'s median stock minus the Nifty 500, through the day'],['med','Median move','The median stock\'s move from yesterday\'s close'],['up','% of stocks up','Share of the sector\'s stocks above yesterday\'s close']];
  const days=(SSI.days||[]).slice().reverse();
  return `<div class="cp-card ssi"><div class="cp-card-h"><h3>Through the day${live?' <span class="ssi-live"><i></i>live</span>':''}</h3>
      <span class="ssc-ctl"><span class="cp-range">${M.map(([k,l,t])=>`<button type="button" data-ssim="${k}" class="${SSI.metric===k?'on':''}" title="${ea(t)}">${l}</button>`).join('')}</span>
      <select class="gal-select ssi-daysel" id="ssi-day" aria-label="Day">${days.map(d=>`<option value="${d}"${d===day.date?' selected':''}>${d===today?'Today':esc(rcDayShort(d))}</option>`).join('')}</select></span></div>
    <div class="ssc-legend">${(SSI.metric==='vs'?[]:[{k:'nifty500',l:'Nifty 500',c:SSC_COLORS.nifty500,d:1}]).concat(picked.map(k=>({k,l:names[k]||k,c:sscColor(k)}))).map(x=>`<span class="ssc-chip"><i style="background:${x.c}" class="${x.d?'dash':''}"></i>${esc(x.l)}${x.k!=='nifty500'?`<button type="button" class="ssi-x" data-ssix="${ea(x.k)}" aria-label="Remove ${ea(x.l)}">×</button>`:''}</span>`).join('')}
      <select class="gal-select ssi-add" id="ssi-add" aria-label="Add a sector"><option value="">+ Add sector</option>${SS.data.sectors.filter(s=>!picked.includes(s.slug)).map(s=>`<option value="${ea(s.slug)}">${esc(s.name)}</option>`).join('')}</select>
      ${SSI.picked?'<button type="button" class="bp-link" id="ssi-reset">Back to default sectors</button>':''}</div>
    <div class="ssc-box" id="ssi-box"></div>
    <p class="cp-sub ssi-note">${day.times.length} readings, ${esc(day.times[0])}–${esc(day.times[day.times.length-1])} · from Zerodha's live prices, every 5 minutes · ${SSI.picked?'your pick':'default sectors'}</p></div>`;
}
function ssiWire(root){
  const box=root.querySelector('#ssi-box'); if(!box) return;
  const day=ssiDay(), picked=SSI.picked || ssiDefault(day), names=Object.fromEntries(SS.data.sectors.map(s=>[s.slug,s.name]));
  const series=(SSI.metric==='vs'?[]:[{label:'Nifty 500', color:SSC_COLORS.nifty500, dash:true, vals:ssiVals(day,'nifty500')}])
    .concat(picked.map(k=>({label:names[k]||k, color:sscColor(k), vals:ssiVals(day,k)})));
  ssLine(box, {n:SSI_SLOTS.length, series, zero:SSI.metric!=='up', min:SSI.metric==='up'?0:null, max:SSI.metric==='up'?100:null,
    xTick:i=>{ const t=SSI_SLOTS[i], narrow=(box.clientWidth||800)<560;
      return t==='09:15'||t==='15:30'||(t.endsWith(':00')&&t!=='15:00'&&(!narrow||['11:00','13:00'].includes(t)))?t.replace(/^0/,''):''; },
    tipTitle:i=>`${rcDayShort(day.date)} · ${SSI_SLOTS[i]}`,
    yFmt:(v,axis)=>SSI.metric==='up' ? fmt(v,0)+'%' : SSI.metric==='vs' ? ssSigned(v,axis?1:2,axis?'':' pts') : ssSigned(v,axis?1:2)});
  root.querySelectorAll('[data-ssim]').forEach(b=>b.onclick=()=>{ SSI.metric=b.dataset.ssim; ssRender(); });
  root.querySelectorAll('[data-ssix]').forEach(b=>b.onclick=()=>{ SSI.picked=picked.filter(k=>k!==b.dataset.ssix); ssRender(); });
  const add=root.querySelector('#ssi-add'); if(add) add.onchange=()=>{ if(add.value){ SSI.picked=picked.concat([add.value]); ssRender(); } };
  const rs=root.querySelector('#ssi-reset'); if(rs) rs.onclick=()=>{ SSI.picked=null; ssRender(); };
  const ds=root.querySelector('#ssi-day'); if(ds) ds.onchange=async()=>{ const d=ds.value; if(!SSI.cache[d]) await ssiLoad(d); SSI.date=d; ssRender(); };
}

/* ---------- Breadth history on a sector's page: ~3 years from daily.json, against the Nifty 500 ---------- */
const SSBH={metric:'a50', range:'1Y'};
const SSBH_R=[['3M',63],['6M',126],['1Y',250],['3Y',99999]];
function ssbhSeries(slug){
  const D=SS.daily, T=(D&&D.trend)||{}, h=T[slug]||{}, nh=T.nifty500||{};
  const n=(D.dates||[]).length, s0=Math.max(0, n-(SSBH_R.find(r=>r[0]===SSBH.range)||SSBH_R[2])[1]);
  const sl=a=>(a||[]).slice(s0);
  const avg=(a,w)=>a.map((_,i)=>{ const t=a.slice(Math.max(0,i-w+1),i+1).filter(v=>v!=null); return t.length===Math.min(w,i+1)&&t.length?t.reduce((p,v)=>p+v,0)/t.length:null; });
  let f;
  if(SSBH.metric==='a50' || SSBH.metric==='a200') f=x=>sl(x[SSBH.metric==='a50'?'a50':'a200']);
  else if(SSBH.metric==='hl') f=x=>{ const hl=(x.hi||[]).map((v,i)=>v==null||x.lo[i]==null||!x.n[i]?null:100*(v-x.lo[i])/x.n[i]); return sl(avg(hl,10)); };
  /* advancers minus decliners (stocks that didn't move count as neither), as a share of the sector, added up day by day */
  else f=(x,daily)=>{ let c=0; return sl(daily.map(r=>r&&r[0]!=null?(r[3]!=null?r[0]-r[3]:2*r[0]-100):null)).map(u=>{ if(u==null) return null; c+=u/100; return +c.toFixed(2); }); };
  const sec=SS.data.sectors.find(s=>s.slug===slug);
  return {dates:(D.dates||[]).slice(s0), series:[
    {label:'Nifty 500', color:SSC_COLORS.nifty500, dash:true, vals:f(nh, D.nifty500||[])},
    {label:sec?sec.name:slug, color:sscColor(slug), vals:f(h, D.sectors[slug]||[])}]};
}
function ssbhHtml(sec){
  const D=SS.daily; if(!D || !D.trend || !D.trend[sec.slug]) return '';
  const M=[['a50','Above 50-EMA'],['a200','Above 200-EMA'],['hl','52W highs − lows'],['ad','Advance–decline line']];
  const NOTE={a50:'Share of the stocks closing above their 50-day EMA.', a200:'Share of the stocks closing above their 200-day EMA.',
    hl:'Stocks at a 52-week high minus those at a 52-week low, as a % of the sector (10-day average) — above 0, more new highs than lows.',
    ad:'Running total, from the start of the range, of each day\'s advancers minus decliners as a share of the sector — rising means more stocks up than down, day after day.'};
  return `<div class="cp-card ssbh"><div class="cp-card-h"><h3>Breadth history</h3>
      <span class="ssc-ctl"><span class="cp-range">${M.map(([k,l])=>`<button type="button" data-ssbhm="${k}" class="${SSBH.metric===k?'on':''}">${l}</button>`).join('')}</span>
      <span class="cp-range">${SSBH_R.map(([k])=>`<button type="button" data-ssbhr="${k}" class="${SSBH.range===k?'on':''}">${k}</button>`).join('')}</span></span></div>
    <div class="ssc-legend"><span class="ssc-chip"><i style="background:${sscColor(sec.slug)}"></i>${esc(sec.name)}</span><span class="ssc-chip"><i style="background:${SSC_COLORS.nifty500}" class="dash"></i>Nifty 500</span></div>
    <div class="ssc-box" id="ssbh-box" data-slug="${ea(sec.slug)}"></div>
    <p class="cp-sub ssi-note">${NOTE[SSBH.metric]}</p></div>`;
}
function ssbhWire(root){
  const box=root.querySelector('#ssbh-box'); if(!box) return;
  const {dates, series}=ssbhSeries(box.dataset.slug), n=dates.length, pct=SSBH.metric==='a50'||SSBH.metric==='a200';
  const every=Math.max(1, Math.ceil(n/6));
  ssLine(box, {n, series, zero:!pct, min:pct?0:null, max:pct?100:null,
    xTick:i=>i%every===0 ? new Date(dates[i]+'T00:00:00Z').toLocaleDateString('en-IN',{month:'short',year:n>300?'2-digit':undefined,day:n<=130?'numeric':undefined,timeZone:'UTC'}) : '',
    tipTitle:i=>rcDayLong(dates[i]),
    yFmt:(v,axis)=>pct ? fmt(v,0)+'%' : SSBH.metric==='hl' ? ssSigned(v,axis?0:1) : ssSigned(v,axis?0:1,'')});
  root.querySelectorAll('[data-ssbhm]').forEach(b=>b.onclick=()=>{ SSBH.metric=b.dataset.ssbhm; ssRender(); });
  root.querySelectorAll('[data-ssbhr]').forEach(b=>b.onclick=()=>{ SSBH.range=b.dataset.ssbhr; ssRender(); });
}
function ssPastDetail(sec){
  const k=sec.slug+'|'+SS.histDate, got=(SS.dayCache||{})[k];
  if(!got){
    SS.dayCache=SS.dayCache||{};
    if(!SS.dayLoading){ SS.dayLoading=k;
      fetchJSON('/api/sector-strength/day?slug='+encodeURIComponent(sec.slug)+'&date='+encodeURIComponent(SS.histDate))
        .then(j=>{ SS.dayCache[k]=j; }).catch(()=>{ SS.dayCache[k]={stocks:[],error:true}; })
        .finally(()=>{ SS.dayLoading=null; if(VIEW==='sstrength' && SS.slug===sec.slug) ssRender(); }); }
    return `<p class="cp-crumb"><a href="#" id="ss-back">Sector Strength</a> / <span>${esc(sec.name)}</span></p><div class="cp-card"><p class="view-hint">Loading ${esc(sec.name)} on ${esc(rcDayLong(SS.histDate))}…</p></div>`;
  }
  const D=SS.daily, i=D&&D.dates?D.dates.indexOf(SS.histDate):-1, n=i>=0?D.nifty500[i]:null, x=i>=0?(D.sectors[sec.slug]||[])[i]:null;
  let rows=(got.stocks||[]).filter(s=>s.move!=null && (!SS.q || ((s.name||'')+' '+(s.symbol||'')).toLowerCase().includes(SS.q)));
  rows.sort((a,b)=>b.move-a.move);
  const nRet=n?n[1]:null;
  return `<p class="cp-crumb"><a href="#" id="ss-back">Sector Strength</a> / <span>${esc(sec.name)}</span> / <span>${esc(rcDayLong(SS.histDate))}</span></p>
    <div class="cp-card"><div class="cp-card-h"><h3>${esc(sec.name)} on ${esc(rcDayLong(SS.histDate))}</h3><span class="cp-sub">${got.priced} stocks with a price that day</span></div>
      <div class="ss-kv" style="max-width:640px"><span>Stocks up<b>${x?fmt(x[0],0)+'%':'—'}</b></span><span>Median move<b>${ssPct(x?x[1]:null,2)}</b></span><span>Nifty 500<b>${ssPct(nRet,2)}</b></span></div>
      <div class="ss-tools" style="margin-top:12px"><input type="search" id="ss-q" class="gal-search" placeholder="Search this sector…" value="${ea(SS.q)}" autocomplete="off"></div>
      <div class="co-tablewrap"><table class="co-table ss-table"><thead><tr><th class="co-name-h">Company</th><th>Exch.</th><th>Close</th><th>Move that day</th><th>vs Nifty 500</th></tr></thead>
      <tbody>${rows.map(s=>`<tr><td class="co-name"><span class="ss-nm">${esc(s.name)}</span><small>${esc(s.symbol||s.code)} · ${esc(s.industry||'')}</small></td><td>${esc(s.exchange)}</td>
        <td>${s.close!=null?s.close.toLocaleString('en-IN',{maximumFractionDigits:2}):'—'}</td><td class="ss-curc">${ssPct(s.move,2)}</td><td>${nRet!=null?ssPct(s.move-nRet,2):'—'}</td></tr>`).join('')}</tbody></table></div>
      <p class="caveat">From each stock's split- and bonus-adjusted daily chart. Stocks too thinly traded to have a chart, and companies listed after that day, aren't in the list.</p></div>`;
}
/* a stock's traded value (Rs crore) on the session in view: that dated session, today's so far when live, else the latest */
function ssVal(s, cur){
  if(cur && cur.live){ const L=SS.live; return L&&L.values ? (L.values[s.exchange+':'+s.symbol] ?? null) : null; }
  const v=s.v||[], m=cur && /^d\d+$/.test(cur.k) ? +cur.k.slice(1) : v.length-1;
  return v[m]!=null ? v[m] : null;
}
function ssValDay(cur){
  if(cur && cur.live) return 'today so far';
  const ss=SS.data.sessions||[], m=cur && /^d\d+$/.test(cur.k) ? +cur.k.slice(1) : ss.length-1;
  return ss[m] ? ssDay(ss[m]) : '';
}
function ssValCell(s, cur){
  const v=ssVal(s,cur); if(v==null || v<=0) return '—';
  const x=s.v20>0 ? v/s.v20 : null;
  return `${v>=100?fmtI(v):fmt(v,2)}${x!=null&&!(cur&&cur.live)?`<small class="${x>=3?'ov-up':''}" title="Against its normal day (20-session average ₹${fmt(s.v20,2)} Cr)">${fmt(x,1)}× normal</small>`:''}`;
}
function ssTrendTags(s){
  const t=(ok,l,tip)=>ok==null?'':`<i class="ss-tr ${ok?'up':'dn'}" title="${tip} ${ok?'above':'below'}">${l}</i>`;
  return (t(s.a50,'50','Close vs 50-day EMA:')+t(s.a200,'200','Close vs 200-day EMA:')
    +(s.hi52?'<i class="ss-tr hi" title="Closed at a 52-week high">52W high</i>':'')+(s.lo52?'<i class="ss-tr lo" title="Closed at a 52-week low">52W low</i>':''))||'—';
}
function ssFlowCard(sec){
  const f=sec.flow; if(!f || f.value_ratio==null) return '';
  const day=rcDayLong(SS.data.asof);
  const verdict = f.spikes
    ? `Most of the extra money came from <b>${f.spikes===1?'one stock':f.spikes+' stocks'}</b>; without ${f.spikes===1?'it':'them'} the sector traded <b>${fmt(f.value_ratio_ex,2)}×</b> normal — ${f.value_ratio_ex>=1.5?'still busy across the board':f.value_ratio_ex>=1.15?'only a little busier than usual':f.value_ratio_ex>=0.9?'about a normal day':'a quiet day'}. Look for stock-specific news (Deals, News) rather than a sector-wide move.`
    : f.value_ratio>=1.5 ? 'The extra money was spread across the sector, not one or two stocks.' : f.value_ratio<=0.6 ? 'A quiet day for the sector.' : 'About a normal day.';
  return `<div class="cp-card"><div class="cp-card-h"><h3>Money flow on ${esc(day)}</h3><span class="cp-sub">₹${fmtI(f.value_cr)} Cr traded vs a normal (20-day average) ₹${fmtI(f.value_avg20_cr)} Cr = <b>${fmt(f.value_ratio,2)}×</b>${f.deliv_pct!=null?` · delivery ${fmt(f.deliv_pct,1)}% (normal ${fmt(f.deliv_avg20_pct,1)}%)`:''}</span></div>
    <p class="cp-sub" style="margin:0 0 10px">${verdict}</p>
    <div class="mv-tablewrap"><table class="mv-table"><thead><tr><th>Biggest contributors</th><th class="n">Traded that day</th><th class="n">Normal day</th><th class="n">Times normal</th><th class="n">Share of sector</th><th class="n">Price move</th><th class="n">Delivery</th></tr></thead><tbody>
    ${(f.drivers||[]).map((x,k)=>{ const st=ssDrvStock(x), mv=st&&st.d?st.d[st.d.length-1]:null;
      return `<tr${k<f.spikes?' class="cp-self"':''}><td>${esc(ssDrvName(x))}${k<f.spikes?' <i class="ss-tag">spike</i>':''}</td><td class="n">₹${fmtI(x.value_cr)} Cr</td><td class="n">₹${fmtI(x.avg20_cr)} Cr</td><td class="n"><b>${x.x!=null?fmt(x.x,1)+'×':'new'}</b></td><td class="n">${fmt(x.share,0)}%</td><td class="n">${ssPct(mv,2)}</td><td class="n">${x.dlv!=null?fmt(x.dlv,1)+'%':'—'}</td></tr>`; }).join('')}</tbody></table></div>
    <p class="caveat">Low delivery % means most shares were bought and sold the same day (trading), not taken home to hold.</p></div>`;
}
function ssDetail(){
  const d=SS.data, sec=d.sectors.find(s=>s.slug===SS.slug);
  if(!sec){ SS.slug=null; return ssOverview(); }
  if(SS.histDate) return ssPastDetail(sec);
  const sme=new Set(d.sme||[]), all=ssStocks(sec), cols=ssCols(), cur=ssCur();
  const byNse={}, byCode={}; DATA.forEach(x=>{ if(x.nse_code) byNse[x.nse_code]=x; byCode[String(x.code)]=x; });
  const head=`<div class="mv-tablewrap"><table class="mv-table ss-head"><thead><tr><th>${SS.mode==='day'?'Session':'Window'}</th><th class="n">Up / stocks</th><th class="n">% up</th><th class="n">% up &gt;1%</th><th class="n">Median</th><th class="n">Nifty 500</th><th class="n">vs Nifty 500</th><th class="n">Nifty 500 breadth</th></tr></thead><tbody>
    ${cols.map(c=>{ const a=ssAgg(all,c), bb=c.bb(), bn=c.bench();
      return `<tr class="${c.k===cur.k?'cp-self':''}"><td>${esc(c.label)}</td><td class="n">${a.n?a.up+' / '+a.n:'—'}</td><td class="n">${a.n?fmt(100*a.up/a.n,0)+'%':'—'}</td><td class="n">${a.n?fmt(100*a.up1/a.n,0)+'%':'—'}</td>
        <td class="n">${ssPct(a.median,2)}</td><td class="n">${ssPct(bn,2)}</td><td class="n">${a.n&&bn!=null?ssPct(a.median-bn,2):'—'}</td><td class="n">${bb&&bb.n?fmt(100*bb.up/bb.n,0)+'%':'—'}</td></tr>`; }).join('')}</tbody></table></div>`;
  const inds=[...new Set(sec.stocks.map(s=>s.industry))];
  let rows=all.filter(s=>(!SS.ind || s.industry===SS.ind) && (!SS.q || ((s.full_name||'')+' '+(s.name||'')+' '+(s.symbol||'')+' '+s.code).toLowerCase().includes(SS.q)));
  const sk=SS.sort||cur.k, colOf=k=>cols.find(c=>c.k===k);
  const val=s=> colOf(sk) ? colOf(sk).get(s) : sk==='val' ? ssVal(s,cur) : sk==='a50' ? (s.a50==null?null:(s.a50?1:0)+(s.a200?1:0)+(s.hi52?1:0)-(s.lo52?1:0)) : s[sk];
  rows.sort((a,b)=>{ if(sk==='name') return SS.dir*String(a.full_name||a.name).localeCompare(String(b.full_name||b.name));
    const x=val(a), y=val(b); if(x==null&&y==null) return 0; if(x==null) return 1; if(y==null) return -1; return SS.dir*(x-y); });
  rows.sort((a,b)=>(b.liquid?1:0)-(a.liquid?1:0));
  const th=(key,l,cls)=>`<th class="${cls||''}" data-ss-sort="${key}">${l}${sk===key?(SS.dir<0?' ↓':' ↑'):''}</th>`;
  const noTrade=sec.stocks.filter(s=>!s.exchange).length;
  const fresh=sec.stocks.filter(s=>s.listed).length;
  return `<p class="cp-crumb"><a href="#" id="ss-back">Sector Strength</a> / <span>${esc(sec.name)}</span></p>
    <div class="cp-card"><div class="cp-card-h"><h3>${esc(sec.name)}</h3><span class="cp-sub">${all.length} stocks${fresh?` · ${fresh} listed in the last year`:''}${noTrade?` · ${noTrade} listed but not traded recently`:''}</span></div>${head}</div>
    ${ssFlowCard(sec)}
    ${sscHtml(sec.slug)}
    ${ssbhHtml(sec)}
    <div class="cp-card"><div class="ss-tools"><input type="search" id="ss-q" class="gal-search" placeholder="Search this sector…" value="${ea(SS.q)}" autocomplete="off">
      <div class="ss-chips">${inds.map(i=>`<button type="button" data-ss-ind="${ea(i)}" class="${SS.ind===i?'on':''}">${esc(i)} <small>${sec.stocks.filter(s=>s.industry===i).length}</small></button>`).join('')}</div></div>
    <div class="co-tablewrap"><table class="co-table ss-table"><thead><tr>${th('name','Company','co-name-h')}<th>Exch.</th>${th('close','Price')}
      ${cols.map(c=>th(c.k, c.label+(c.k===cur.k?' •':''))).join('')}${th('a50','Trend<small>EMA · 52W</small>')}${th('dlv','Delivery<small>% today</small>')}${th('val',`Value traded<small>₹ Cr · ${esc(ssValDay(cur))}</small>`)}${th('turnover_cr','Turnover<small>₹ Cr/day, 20D</small>')}</tr></thead>
    <tbody>${rows.map(s=>{ const bd=s.exchange==='NSE'?byNse[s.symbol]:byCode[String(s.code)]||byNse[s.code];
      return `<tr class="${s.liquid?'':'ss-ill'}"><td class="co-name"><span class="ss-nm">${esc(s.full_name||s.name)}</span>
        <small>${esc(s.symbol||s.code)} · ${esc(s.industry)}</small>${ssIsSme(s,sme)?'<i class="ss-tag sme">SME</i>':''}${s.listed?`<i class="ss-tag ipo" title="First traded ${esc(rcDayLong(s.listed))}">New listing · ${esc(ssDay(s.listed))}</i>`:''}${s.liquid?'':'<i class="ss-tag">Illiquid</i>'}${bd?`<a href="#" class="ss-tag board" data-co="${ea(bd.code)}" title="On the board — open its page">On the board</a>`:''}</td>
        <td>${esc(s.exchange)}</td><td>${s.close!=null?s.close.toLocaleString('en-IN',{maximumFractionDigits:2}):'—'}</td>
        ${cols.map(c=>`<td class="${c.k===cur.k?'ss-curc':''}">${ssPct(c.get(s),2)}</td>`).join('')}<td class="ss-trc">${ssTrendTags(s)}</td><td>${s.dlv!=null?fmt(s.dlv,1)+'%':'—'}</td><td>${ssValCell(s,cur)}</td><td>${fmt(s.turnover_cr,2)}</td></tr>`; }).join('')}</tbody></table></div>
    <p class="caveat">Value traded is for the session picked above (the latest one for the 1D–5D windows; today so far on Live); "× normal" compares it with the stock's own 20-session average. Illiquid (under ₹${fmt(d.liquid_turnover_cr||1,0)} Cr average daily turnover, or not trading most days) are listed last and greyed — their moves can be a handful of trades. "—" on a day means the stock didn't trade that session.</p></div>`;
}

BUSY=true; buildColPop(); applyState(); BUSY=false;
setView(VIEW,{keep:true, nav: VIEW==='company' ? 'companies-link' : undefined});
if(window.dsSplashDone) window.dsSplashDone();   /* the ocean loading scene in index.html */
alertsInit();

if(DEEP_LINK_AL) alAct(DEEP_LINK_AL);

}

boot().catch(function(err){
  console.error(err);
  if (err && err.message !== "Login required" && window.dsSplashDone) window.dsSplashDone();
  if (err && err.message === "Login required") return;   /* already on its way to /login */
  document.body.innerHTML =
    '<div style="max-width:640px;margin:80px auto;padding:24px;font:15px/1.5 system-ui;text-align:center">'
    + '<h2 style="margin-bottom:8px">Could not load the screener</h2>'
    + '<p style="color:#666">The backend API did not respond as expected ('
    + String((err && err.message) || err).replace(/[&<>]/g, function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;"}[c];})
    + '). Make sure the API is running and reachable at <code>/api/companies</code>, then reload.</p></div>';
});
