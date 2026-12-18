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

