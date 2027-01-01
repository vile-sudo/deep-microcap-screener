/* ---------- a company's Order flow tab: the live order book and the recorded footprint ----------
   The owner's own Zerodha feed (backend/app/orderflow.py). /api/orderflow/status says whether this visitor
   may see it; when not, the tab is never drawn. The book refreshes every 3 seconds while the tab is open;
   the footprint comes from what the server recorded (5-minute bars, saved every 30 seconds). */
const OF={allowed:null, status:null, code:null, q:null, data:null, date:null, end:null, timer:null, n:0};
const OF_STEPS=[0.01,0.02,0.05,0.1,0.2,0.25,0.5,1,2,5,10,20,50,100], OF_BARS=12, OF_ROWS=26;
function ofAllowed(){
  if(OF.allowed===null){ OF.allowed=false;
    fetchJSON('/api/orderflow/status').then(s=>{ OF.status=s; OF.allowed=!!s.allowed; if(OF.allowed && VIEW==='company') coPageRender(); }).catch(()=>{}); }
  return OF.allowed;
}
function ofK(v){ if(v==null||isNaN(v)) return '—'; const a=Math.abs(v);
  return a>=1e7?(v/1e7).toFixed(2)+'Cr':a>=1e5?(v/1e5).toFixed(2)+'L':a>=1e3?(v/1e3).toFixed(1)+'K':String(Math.round(v)); }
function ofSigned(v){ return v==null||isNaN(v)?'—':`<span class="${v>0?'of-up':v<0?'of-dn':''}">${v>0?'+':''}${ofK(v)}</span>`; }
function ofPx(v){ return v==null||isNaN(v)?'—':(+v).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}); }

function coOrderflow(d){
  return `<div class="cp-card of-card"><div class="cp-card-h"><h3>Order book</h3><span class="cp-sub" id="of-depth-sub"></span></div>
      <div id="of-depth"><p class="view-hint">Loading…</p></div></div>
    <div class="cp-card of-card"><div class="cp-card-h"><h3>Order flow</h3><span class="of-tools" id="of-tools"></span></div>
      <div id="of-flow"><p class="view-hint">Loading…</p></div></div>
    <div class="cp-card of-card"><div class="cp-card-h"><h3>Day by day</h3><span class="cp-sub">One row per recorded day · click a day to open it above</span></div>
      <div id="of-days"></div></div>`;
}
function ofMount(code){
  if(OF.code!==code){ OF.code=code; OF.q=null; OF.data=null; OF.date=null; OF.end=null; }
  ofDrawDepth(); ofDrawFlow();
  ofLoadDepth(); if(!OF.data) ofLoadDay();
  if(!OF.timer) OF.timer=setInterval(ofTick,3000);
}
function ofLive(){ return VIEW==='company' && CO.tab==='orderflow' && CO.code===OF.code && !!document.getElementById('of-depth'); }
function ofTick(){
  if(!ofLive()){ clearInterval(OF.timer); OF.timer=null; return; }
  if(document.hidden) return;
  OF.n++;
  const live=OF.q && OF.q.status==='live';
  if(live ? (OF.q.market_open || OF.n%20===0) : OF.n%10===0) ofLoadDepth();   /* closed market or no session: look again now and then */
  const D=OF.data;
  if(OF.n%10===0 && D && D.recording && (!OF.date || OF.date===D.days[D.days.length-1])) ofLoadDay();
}
async function ofLoadDepth(){
  const code=OF.code;
  try{ const q=await fetchJSON('/api/orderflow/depth?code='+encodeURIComponent(code)); if(code!==OF.code) return; OF.q=q; }
  catch(e){ if(code!==OF.code) return; OF.q={status:'error'}; }
  if(ofLive()) ofDrawDepth();
}
async function ofLoadDay(){
  const code=OF.code, date=OF.date;
  try{ const d=await fetchJSON('/api/orderflow/day?code='+encodeURIComponent(code)+(date?'&date='+date:'')); if(code!==OF.code||date!==OF.date) return; OF.data=d; }
  catch(e){ if(code!==OF.code) return; OF.data={days:[],history:[],day:null,recording:false,failed:true}; }
  if(ofLive()) ofDrawFlow();
}

/* ---- the order book ---- */
function ofDrawDepth(){
  const box=document.getElementById('of-depth'), sub=document.getElementById('of-depth-sub'); if(!box) return;
  const q=OF.q;
  if(!q){ box.innerHTML='<p class="view-hint">Loading…</p>'; return; }
  if(q.status!=='live'){
    if(sub) sub.textContent='';
    box.innerHTML=`<p class="view-hint">${q.status==='offline'?'Zerodha is not connected today. Connect it in <a href="#" data-of-market>Market view</a> and the order book shows here.'
      :q.status==='unknown'?'Zerodha has no listing for this company.':'Could not reach Zerodha. Trying again shortly.'}</p>`;
    return;
  }
  if(sub) sub.textContent=(q.market_open?'Live · refreshes every 3 seconds':'Market closed · the book as it last stood')+' · '+q.as_of;
  const chg=q.ltp!=null&&q.prev_close?q.ltp-q.prev_close:null, pct=chg!=null?chg/q.prev_close*100:null;
  const tile=(l,v)=>`<div class="of-t"><span>${l}</span><b>${v}</b></div>`;
  const max=Math.max(1,...q.bids.map(r=>r[1]||0),...q.asks.map(r=>r[1]||0));
  const w=n=>Math.round(100*(n||0)/max);
  const rows=(list,buy)=>{ const out=[]; for(let i=0;i<5;i++){ const r=list[i]||[null,null,null], on=r[1]>0;
      const qty=`<td class="of-q ${buy?'of-qb':'of-qs'}"><i style="width:${on?w(r[1]):0}%"></i><span>${on?fmtI(r[1]):'—'}</span></td>`;
      const px=`<td class="${buy?'of-up':'of-dn'}">${on?ofPx(r[0]):'—'}</td>`, ord=`<td>${on?fmtI(r[2]):'—'}</td>`;
      out.push('<tr>'+(buy?ord+qty+px:px+qty+ord)+'</tr>'); } return out.join(''); };
  box.innerHTML=`<div class="of-head"><b>${esc(q.symbol)}</b><small>${esc(q.exchange)}</small>
      <span class="of-ltp">${ofPx(q.ltp)}</span>${chg!=null?`<span class="${chg>=0?'of-up':'of-dn'}">${chg>=0?'+':''}${chg.toFixed(2)} (${pct>=0?'+':''}${pct.toFixed(2)}%)</span>`:''}</div>
    <div class="of-tiles">${tile('Open',ofPx(q.open))}${tile('High',ofPx(q.high))}${tile('Low',ofPx(q.low))}${tile('Prev close',ofPx(q.prev_close))}${tile('Volume',fmtI(q.vol))}
      ${tile('Avg price',ofPx(q.atp))}${tile('Lower circuit',ofPx(q.lower_circuit))}${tile('Upper circuit',ofPx(q.upper_circuit))}${tile('Last qty',fmtI(q.ltq))}${tile('Last trade',esc(q.ltt||'—'))}</div>
    <div class="of-books">
      <table class="of-book"><caption class="of-up">Buy orders</caption><thead><tr><th>Orders</th><th>Quantity</th><th>Bid</th></tr></thead>
        <tbody>${rows(q.bids,true)}</tbody><tfoot><tr><td></td><td>${fmtI(q.tbq)}</td><td>Total</td></tr></tfoot></table>
      <table class="of-book of-sell"><caption class="of-dn">Sell orders</caption><thead><tr><th>Ask</th><th>Quantity</th><th>Orders</th></tr></thead>
        <tbody>${rows(q.asks,false)}</tbody><tfoot><tr><td>Total</td><td>${fmtI(q.tsq)}</td><td></td></tr></tfoot></table>
    </div>`;
}

/* ---- the footprint ---- */
function ofFootprint(day){
  const times=Object.keys(day.bars).sort(), end=OF.end==null?times.length:Math.min(Math.max(OF.end,1),times.length);
  const vis=times.slice(Math.max(0,end-OF_BARS),end), bars=day.bars;
  const lo=Math.min(...vis.map(t=>bars[t].l)), hi=Math.max(...vis.map(t=>bars[t].h));
  const step=OF_STEPS.find(s=>(hi-lo)/s<=OF_ROWS) || OF_STEPS[OF_STEPS.length-1];
  const dec=(String(step).split('.')[1]||'').length, bk=p=>Math.floor(p/step+1e-6);
  const cum={}; let run=0; times.forEach(t=>{ run+=bars[t].buy-bars[t].sell; cum[t]=run; });
  const cols=vis.map(t=>{ const b=bars[t], lv={}; let poc=null;
    Object.entries(b.lv).forEach(([p,[s,u]])=>{ const k=bk(+p), c=lv[k]||(lv[k]=[0,0]); c[0]+=s; c[1]+=u; });
    Object.entries(lv).forEach(([k,c])=>{ if(poc===null || c[0]+c[1]>lv[poc][0]+lv[poc][1]) poc=+k; });
    /* value area: widen from the busiest price until 70% of the bar's volume is inside */
    let top=poc, bot=poc, inside=poc===null?0:lv[poc][0]+lv[poc][1]; const tot=b.buy+b.sell, at=k=>lv[k]?lv[k][0]+lv[k][1]:0;
    while(poc!==null && inside<0.7*tot && (top<bk(b.h) || bot>bk(b.l))){
      const up=top<bk(b.h)?at(top+1):-1, dn=bot>bk(b.l)?at(bot-1):-1;
      if(up>=dn){ top++; inside+=Math.max(up,0); } else { bot--; inside+=Math.max(dn,0); } }
    return {t, b, lv, poc, top, bot, k:{l:bk(b.l), h:bk(b.h), o:bk(Math.min(b.o,b.c)), c:bk(Math.max(b.o,b.c))}}; });
  let body='';
  for(let k=bk(hi); k>=bk(lo); k--){
    body+=`<tr><th>${(k*step).toFixed(dec)}</th>`+cols.map(c=>{ const v=c.lv[k], up=c.b.c>=c.b.o;
      const candle=k>=c.k.o&&k<=c.k.c?`<i class="of-k of-kb ${up?'u':'d'}"></i>`:k>=c.k.l&&k<=c.k.h?`<i class="of-k ${up?'u':'d'}"></i>`:'';
      if(!v) return `<td class="of-c">${candle}</td>`;
      const cls=[k===c.poc?'poc':'', k===c.top?'vah':'', k===c.bot?'val':'', v[1]>=3*v[0]&&v[1]>0?'bi':v[0]>=3*v[1]&&v[0]>0?'si':''].filter(Boolean).join(' ');
      return `<td class="of-c ${cls}" title="${c.t} · ₹${(k*step).toFixed(dec)} · sold at bid ${fmtI(v[0])} · bought at ask ${fmtI(v[1])}">${candle}<span class="s">${ofK(v[0])}</span><span class="b">${ofK(v[1])}</span></td>`;
    }).join('')+'</tr>';
  }
  const foot=(label,fn,cls)=>`<tr class="${cls||''}"><th>${label}</th>${cols.map(c=>`<td>${fn(c)}</td>`).join('')}</tr>`;
  return {times, end, vis, html:`<div class="of-wrap"><table class="of-fp"><thead><tr><th>₹</th>${cols.map(c=>`<th>${c.t}</th>`).join('')}</tr></thead>
      <tbody>${body}</tbody>
      <tfoot>${foot('Sold at bid',c=>`<span class="of-dn">${ofK(c.b.sell)}</span>`)}${foot('Bought at ask',c=>`<span class="of-up">${ofK(c.b.buy)}</span>`)}
        ${foot('Delta',c=>ofSigned(c.b.buy-c.b.sell),'of-delta')}${foot('Cum Δ',c=>ofSigned(cum[c.t]))}</tfoot></table></div>
    <p class="of-key"><span><i class="k-poc"></i>Busiest price in the bar</span><span><i class="k-va"></i>Top and bottom of the range holding 70% of the bar's volume</span>
      <span><i class="k-bi"></i>Buyers 3× sellers</span><span><i class="k-si"></i>Sellers 3× buyers</span><span>Each cell: sold at bid | bought at ask</span></p>`};
}
function ofDrawFlow(){
  const box=document.getElementById('of-flow'), tools=document.getElementById('of-tools'), hist=document.getElementById('of-days'); if(!box) return;
  const D=OF.data;
  if(!D){ box.innerHTML='<p class="view-hint">Loading…</p>'; return; }
  const day=D.day, has=day && Object.keys(day.bars||{}).length;
  const starred=typeof WATCH!=='undefined' && WATCH.has(OF.code);
  if(!has){
    if(tools) tools.innerHTML='';
    box.innerHTML=`<p class="view-hint">${D.failed?'Could not load the record.'
      :D.recording?'Recording. The first bar appears within a minute of the first trade.'
      :D.days.length?'No trades were recorded that day.'
      :starred?'Nothing recorded yet. This company is on your watchlist, so it is recorded from the next market session with Zerodha connected (within five minutes if the market is open now). Past days cannot be filled in.'
      :'Nothing recorded yet. Add this company to your watchlist (the ★ beside its name) and it is recorded from then on, every market day Zerodha is connected. Past days cannot be filled in.'}</p>`;
  } else {
    const fp=ofFootprint(day), s=day.summary||{};
    if(tools) tools.innerHTML=`<select id="of-date" class="of-date" title="Recorded day">${D.days.slice().reverse().map(x=>`<option value="${x}"${x===day.date?' selected':''}>${esc(rcDayShort(x))}</option>`).join('')}</select>
      <button type="button" class="btn" data-of-step="-1"${fp.end<=OF_BARS?' disabled':''} title="Earlier bars">◀</button>
      <button type="button" class="btn" data-of-step="1"${fp.end>=fp.times.length?' disabled':''} title="Later bars">▶</button>`;
    box.innerHTML=`<p class="cp-sub of-sum">${fp.vis[0]} – ${fp.vis[fp.vis.length-1]} of ${fp.times.length} five-minute bars${D.recording&&day.date===D.days[D.days.length-1]?' · recording now':''}
        · ${D.recording&&day.date===D.days[D.days.length-1]?'day so far':'the day'}: bought at ask <b class="of-up">${ofK(s.buy)}</b>, sold at bid <b class="of-dn">${ofK(s.sell)}</b>, delta <b>${ofSigned(s.delta)}</b>${s.volume&&s.recorded<s.volume?` · ${Math.round(100*s.recorded/s.volume)}% of the day's volume was recorded`:''}</p>`+fp.html;
  }
  if(hist) hist.innerHTML=D.history&&D.history.length?`<div class="mv-tablewrap"><table class="mv-table of-hist"><thead><tr><th>Date</th><th>Close</th><th>Day's volume</th><th>Recorded</th><th>Bought at ask</th><th>Sold at bid</th><th>Delta</th><th>Delta %</th><th title="Total quantity waiting to buy at the close">Buy qty at close</th><th title="Total quantity waiting to sell at the close">Sell qty at close</th></tr></thead>
      <tbody>${D.history.map(h=>`<tr data-of-day="${h.date}" class="${day&&h.date===day.date?'on':''}"><td>${esc(rcDayShort(h.date))}</td><td>${ofPx(h.close)}</td><td>${fmtI(h.volume)}</td><td>${fmtI(h.recorded)}</td>
        <td class="of-up">${fmtI(h.buy)}</td><td class="of-dn">${fmtI(h.sell)}</td><td>${ofSigned(h.delta)}</td><td>${h.recorded?sgn(100*h.delta/h.recorded,1)+'%':'—'}</td><td>${fmtI(h.tbq)}</td><td>${fmtI(h.tsq)}</td></tr>`).join('')}</tbody></table></div>`
    :'<p class="view-hint">No days recorded yet.</p>';
}
document.addEventListener('click', e=>{
  const t=e.target.closest && e.target.closest('[data-of-step],[data-of-day],[data-of-market]'); if(!t) return;
  if(t.dataset.ofMarket!==undefined){ e.preventDefault(); setView('market'); return; }
  if(t.dataset.ofDay){ OF.date=t.dataset.ofDay; OF.end=null; ofLoadDay(); return; }
  const day=OF.data&&OF.data.day; if(!day) return;
  const n=Object.keys(day.bars).length, cur=OF.end==null?n:OF.end;
  OF.end=Math.min(n,Math.max(OF_BARS,cur+(+t.dataset.ofStep)*Math.floor(OF_BARS/2)));
  if(OF.end>=n) OF.end=null;
  ofDrawFlow();
});
document.addEventListener('change', e=>{ if(e.target && e.target.id==='of-date'){ OF.date=e.target.value; OF.end=null; ofLoadDay(); } });
