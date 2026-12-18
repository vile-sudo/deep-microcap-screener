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

