BUSY=true; buildColPop(); applyState(); BUSY=false;
setView(VIEW,{keep:true, nav: VIEW==='company' ? 'companies-link' : undefined});
if(window.dsSplashDone) window.dsSplashDone();   /* the ocean loading scene in index.html */
alertsInit();
inwInit();   /* starred insider-trading companies: anything new since the last visit? */
if(CMP.link.length){ openCompare(CMP.link); CMP.link=[]; }   /* a shared compare link opens its comparison */

if(DEEP_LINK_AL) alAct(DEEP_LINK_AL);

