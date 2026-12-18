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
