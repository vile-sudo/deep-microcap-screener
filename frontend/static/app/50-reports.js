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


