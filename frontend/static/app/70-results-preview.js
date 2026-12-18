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

