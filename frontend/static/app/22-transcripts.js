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

