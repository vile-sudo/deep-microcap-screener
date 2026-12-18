BUSY=true; buildColPop(); applyState(); BUSY=false;
setView(VIEW,{keep:true, nav: VIEW==='company' ? 'companies-link' : undefined});
if(window.dsSplashDone) window.dsSplashDone();   /* the ocean loading scene in index.html */
alertsInit();

if(DEEP_LINK_AL) alAct(DEEP_LINK_AL);

