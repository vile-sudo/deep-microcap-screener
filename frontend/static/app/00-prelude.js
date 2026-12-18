"use strict";

/* ================================================================
   Deep Microcap Screener — frontend
   Loads the full research dataset and board metadata from the API,
   then drives the same interactive board as the original single-file
   version: filters, sliders, full-text search, a sortable table, a
   company detail drawer, watchlist, side-by-side compare, CSV export,
   shareable URL state, and keyboard navigation.
   ================================================================ */

async function fetchJSON(url) {
  const r = await fetch(url, {credentials: "same-origin"});
  if (r.status === 401) {
    /* session ended (logged out elsewhere, expired, or access removed) */
    location.href = "/login?next=" + encodeURIComponent(location.pathname + location.hash);
    throw new Error("Login required");
  }
  if (!r.ok) throw new Error(url + " -> HTTP " + r.status);
  return r.json();
}

