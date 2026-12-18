/* ==================================================================
   MarginPulse: MTF (margin trading) pledged shares for every stock on NSE Clearing's approved list.
   One file, /api/marginpulse, rebuilt after each trading day by scripts/run_marginpulse.py from NSE's
   MTF report, bhavcopy and approved-collateral list. It is the MarginPulse_Master workbook as a page:
   Master = its Master sheet, column for column and in the sheet's order; Swing screen = Swing_Screen; NSE report = MTF_Report.
   Percentages arrive as percent (1.25 = 1.25%). */
const MPU={data:null, rows:[], report:[], tab:'master', built:false, limit:150,
  sort:{swing:['amt_cr',-1], master:['sym',1], report:['amt_lakh',-1]},
  on:{size:true, caution:false, breakout:false, surge:false, board:false}};
const MPU_TABS=['master','swing','report'];
const mpuD=iso=>{ if(!iso) return 'n/a'; const [,m,d]=String(iso).split('-').map(Number); return `${d} ${GMONTHS[m-1]}`; };
const mpuXd=iso=>{ const [,m,d]=String(iso).split('-').map(Number); return `${String(d).padStart(2,'0')}-${GMONTHS[m-1]}`; };   /* 16-Dec, as the workbook heads its columns */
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
  if(tab==='master'){          /* the workbook's Master sheet: same columns, same order, same headings */
    const pc=v=> v==null ? '' : (+v).toFixed(2)+'%', txt=v=> v==null ? '' : esc(v), int=v=> v==null ? '' : fmtI(v);
    return [
      {k:'sym', label:'Symbol', f:x=>txt(x.sym)},
      {k:'name', label:'Company', f:x=>txt(x.name)},
      {k:'isin', label:'ISIN', f:x=>txt(x.isin)},
      {k:'issued', n:1, label:'Total issued shares', t:'Total issued shares (latest figure; it rarely changes)', f:x=>int(x.issued)},
      {k:'qty', n:1, label:'MTF pledged shares', t:`As of ${mtf}: the Qty Fin column of NSE's MTF report`, f:x=>int(x.qty)},
      {k:'chg3', n:1, label:'MTF pledged chg % (3 Day)', t:`MTF pledged shares, ${mtf} against ${mpuD(r.d3)}`, f:x=>pc(x.chg3)},
      {k:'chg5', n:1, label:'MTF pledged chg % (1 Week)', t:`MTF pledged shares, ${mtf} against ${mpuD(r.w1)}`, f:x=>pc(x.chg5)},
      {k:'chg21', n:1, label:'MTF pledged chg % (1 Month)', t:`MTF pledged shares, ${mtf} against ${mpuD(r.m1)} (21 trading days earlier)`, f:x=>pc(x.chg21)},
      ...['pi0','pi2','pi3','pi5'].filter(k=>sd[k]).map(k=>({k, n:1, label:`% of issued shares pledged ${k==='pi0'?'now':k.slice(2)+' days earlier'} (${mpuXd(sd[k])})`,
        t:`MTF pledged shares on ${mpuD(sd[k])} as a % of total issued shares`, f:x=>pc(x[k])}))];
  }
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
    MPU.rows=j.rows.map(r=>{ const o={}; j.columns.forEach((c,i)=>o[c]=r[i]); o._bd=byNse[o.sym]||null; o._q=(o.sym+' '+(o.name||'')+' '+(o.isin||'')).toLowerCase(); return o; });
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
    MPU.sort[MPU.tab]= s[0]===k ? [k,-s[1]] : [k, ['sym','name','isin','sit'].includes(k)?1:-1];
    mpuRender();
  };
}

function mpuSyncTabs(){
  document.querySelectorAll('[data-mputab]').forEach(b=>{ const on=b.dataset.mputab===MPU.tab; b.classList.toggle('on',on); b.setAttribute('aria-selected',String(on)); });
  document.querySelectorAll('[data-mpuon]').forEach(b=>{ b.classList.toggle('on',MPU.on[b.dataset.mpuon]); b.setAttribute('aria-pressed',String(MPU.on[b.dataset.mpuon])); });
  document.querySelectorAll('.mpu-stockonly').forEach(el=>el.hidden=MPU.tab==='report');
  document.querySelectorAll('.mpu-swingonly').forEach(el=>el.hidden=MPU.tab!=='swing');
}

function mpuRows(){
  const q=document.getElementById('mpu-q').value.trim().toLowerCase(), rep=MPU.tab==='report', sw=MPU.tab==='swing';
  const sit=document.getElementById('mpu-sit').value, lev=document.getElementById('mpu-lev').value, on=MPU.on;
  const rows=(rep?MPU.report:MPU.rows).filter(x=>{
    if(q && !x._q.includes(q)) return false;
    if(rep) return true;
    if(on.board && !x._bd) return false;
    if(!sw) return true;          /* the rest are the swing screen's own filters */
    if(sit && x.sit!==sit) return false;
    if(lev && x.lev!==lev) return false;
    if(on.size && !x.size_ok) return false;
    if(on.caution && !x.caution) return false;
    if(on.breakout && !x.breakout) return false;
    if(on.surge && !x.surge) return false;
    return true;
  });
  const [k,dir]=MPU.sort[MPU.tab];
  return rows.sort((a,b)=>{ const x=a[k], y=b[k];
    if(x==null || y==null) return (x==null)-(y==null) || a.sym.localeCompare(b.sym);      /* blanks last, either way */
    return (typeof x==='string' ? x.localeCompare(y) : x-y)*dir || a.sym.localeCompare(b.sym); });
}

function mpuRender(){
  const body=document.getElementById('mpu-body'); if(!body || !MPU.data) return;
  ssStickTop();               /* --ss-top = the menu's height: the Master heading row sticks just under it */
  const rows=mpuRows(), cols=mpuCols(MPU.tab), all=(MPU.tab==='report'?MPU.report:MPU.rows).length, [sk,sd]=MPU.sort[MPU.tab];
  const xl=MPU.tab==='master', small=MPU.tab==='swing' && MPU.on.size ? MPU.rows.filter(x=>!x.size_ok).length : 0;
  document.getElementById('mpu-count').textContent=`${fmtI(rows.length)} of ${fmtI(all)}`+(small?` · ${fmtI(small)} positions under ₹10 crore hidden`:'');
  if(!rows.length){ body.innerHTML='<p class="view-hint">Nothing matches. Clear the search or switch a filter off.</p>'; return; }
  const shown=xl ? rows : rows.slice(0,MPU.limit);      /* the sheet shows every stock */
  body.innerHTML=`<div class="mv-tablewrap${xl?' mpu-xlwrap':''}"><table class="mv-table mpu-table${xl?' mpu-xl':''}"><thead><tr>${cols.map(c=>
      `<th class="${c.n?'n':''}" data-mpusort="${c.k}"${c.t?` title="${ea(c.t)}"`:''} aria-sort="${c.k===sk?(sd>0?'ascending':'descending'):'none'}">${c.label}${c.k===sk?`<i class="mpu-arrow">${sd>0?'▲':'▼'}</i>`:''}</th>`).join('')}</tr></thead>
    <tbody>${shown.map(x=>`<tr>${cols.map(c=>`<td class="${c.n?'n':''}"${xl&&c.k==='name'&&x.name?` title="${ea(x.name)}"`:''}>${c.f(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
    + (rows.length>shown.length ? `<p class="mpu-morewrap"><button class="btn" id="mpu-more" type="button">Show all ${fmtI(rows.length)}</button></p>` : '');
}

function mpuCsv(){
  if(!MPU.data) return;
  const rows=mpuRows(), d=MPU.data, text=h=>h.replace(/<small>/g,' (').replace(/<\/small>/g,')').replace(/<[^>]+>/g,'');
  const cols=MPU.tab!=='swing' ? mpuCols(MPU.tab).map(c=>[text(c.label),c.k])
    : [['Symbol','sym'],['Company','name'],['ISIN','isin'], ...mpuCols('swing').slice(1).map(c=>[text(c.label),c.k]), ['Leverage level','lev'],['Caution','caution'],['Volume surge','surge']];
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
