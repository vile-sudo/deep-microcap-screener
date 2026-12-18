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
