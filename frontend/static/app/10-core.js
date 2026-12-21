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
            haslens:false, ipo:false, asme:false, auto:false, smid:false,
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
const LENSES=['overhang','heavycap','guide15','guideany','turn','debtfix','caputil','pivot','haslens','ipo','asme','auto','smid'];
/* The small & mid cap tier: companies the screen marked (segment 'smid'), plus older board names that are
   as widely held or as large. Everything else is the hidden-company board the site started as. */
function isSmid(d){ return d.segment==='smid' || (d.num_shareholders||0)>=40000 || (d.market_cap_cr||0)>10000; }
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

