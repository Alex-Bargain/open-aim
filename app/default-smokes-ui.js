// Default smokes switches for each map in the lobby (default-smokes-ui.js, default-smokes-v2, 26 Dec 2026).
// In the match lobby (app/match-lobby.js, .es-ml): one "Smokes" switch in the controls row of the drill footer
// (next to the weapon and enemy rank switches; .es-ml-act), for the selected drill's map. ON adds that map's
// default site smokes (app/default-smokes.js) to every round of the map. main.js saves the switches
// (/api/local/default-smokes, <userData>/default-smokes.json) and adds the smokes when it serves the scene.
// The old card page (.al-wk-dock) gets a row of the same switches when the match lobby is not there.
(() => {
  if (window.__aimDefaultSmokes) return;
  window.__aimDefaultSmokes = true;
  const API = "/api/local/default-smokes";
  let maps = null;   // [{ mapId, name, sites }]
  let on = {};       // mapId -> true
  let asked = false;
  const saving = new Set();
  let sw = null;     // "Smokes" switch in the drill controls row
  let dockKey = "";

  const style = document.createElement("style");
  style.id = "es-smoke-bar-style";
  style.textContent = `
html[data-aim-local] body .al-wk-dock { flex-wrap: wrap !important; }
.es-smoke-bar { flex-basis: 100%; grid-column: 1 / -1; width: 100%; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding-top: 4px; }
.es-smoke-label { font: 900 10px/1 "Arial Narrow", Arial, sans-serif; letter-spacing: .2em; color: #8b909a; margin-right: 2px; }
.es-smoke-sw { display: inline-flex; align-items: center; gap: 6px; height: 22px; padding: 0 8px 0 4px; cursor: pointer;
  border: 1px solid #3a3f49; background: rgba(10,12,16,.82); color: #8b909a;
  font: 800 11px/1 "Arial Narrow", Arial, sans-serif; letter-spacing: .1em; text-transform: uppercase; }
.es-smoke-sw:hover { border-color: #ff4655; color: #fff; }
.es-smoke-sw i { position: relative; width: 20px; height: 10px; border-radius: 5px; background: #2a2f38; flex: none; transition: background .12s; }
.es-smoke-sw i::after { content: ""; position: absolute; left: 1px; top: 1px; width: 8px; height: 8px; border-radius: 50%; background: #8b909a; transition: transform .12s, background .12s; }
.es-smoke-sw.on { color: #fff; border-color: #ff4655; background: rgba(40,14,18,.88); }
.es-smoke-sw.on i { background: #ff4655; }
.es-smoke-sw.on i::after { transform: translateX(10px); background: #fff; }
.es-smoke-sw:disabled { opacity: .5; cursor: default; }
/* match lobby: the "Smokes" switch in the drill controls row (.es-ml-act), next to the weapon and enemy rank switches */
html[data-aim-local]:not(#es) body .hall-root .es-ml .es-smoke-act { flex: none; height: 36px; padding: 0 12px 0 9px !important; gap: 9px;
  border: 1px solid #3a3f49 !important; background: rgba(10,12,16,.82) !important; color: #8b909a !important;
  font: 800 12px/1 var(--es-head, "Arial Narrow", Arial, sans-serif) !important; letter-spacing: .1em !important; text-transform: uppercase !important; }
html[data-aim-local]:not(#es) body .hall-root .es-ml .es-smoke-act:hover { border-color: #ff4655 !important; color: #fff !important; }
html[data-aim-local]:not(#es) body .hall-root .es-ml .es-smoke-act.on { color: #fff !important; border-color: #ff4655 !important; background: rgba(40,14,18,.88) !important; }
.es-ml .es-smoke-act i { width: 26px; height: 13px; border-radius: 7px; }
.es-ml .es-smoke-act i::after { width: 11px; height: 11px; }
.es-ml .es-smoke-act.on i::after { transform: translateX(13px); }
`;
  document.head.appendChild(style);

  async function load() {
    if (asked) return;
    asked = true;
    try {
      const r = await fetch(API, { cache: "no-store" });
      if (r.ok) { const d = await r.json(); maps = d.maps || []; on = d.on || {}; }
    } catch { asked = false; }
    sync();
  }

  const has = (mapId) => !!(maps && maps.find((m) => m.mapId === mapId));

  async function change(mapId, next) {
    if (saving.has(mapId)) return;
    const before = !!on[mapId];
    if (next === before) return;
    saving.add(mapId);
    if (next) on[mapId] = true; else delete on[mapId];
    sync();
    try {
      const r = await fetch(`${API}?map=${encodeURIComponent(mapId)}&set=${next ? "on" : "off"}`, { headers: { "X-Aim-Local": "1" }, cache: "no-store" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    } catch (err) {
      console.warn("Default smokes: not saved", err);
      if (before) on[mapId] = true; else delete on[mapId];
      sync();
    } finally { saving.delete(mapId); }
  }

  // ---- Match lobby (.es-ml): one switch in the drill controls row, for the selected drill's map ----
  function actSwitch() {
    sw = document.createElement("button");
    sw.type = "button";
    sw.className = "es-smoke-sw es-smoke-act";
    sw.setAttribute("role", "switch");
    sw.setAttribute("aria-label", "Default smokes");
    const knob = document.createElement("i");
    knob.setAttribute("aria-hidden", "true");
    sw.append(knob, Object.assign(document.createElement("span"), { textContent: "Smokes" }));
    return sw;
  }

  function paintMatch(root) {
    const mapId = root.dataset.mapId || "";
    const act = root.querySelector(".es-ml-foot .es-ml-act");
    if (!act || !has(mapId)) { if (sw) sw.remove(); return; }
    if (!sw) actSwitch();
    const now = !!on[mapId], m = maps.find((x) => x.mapId === mapId);
    const word = now ? "on" : "off";
    sw.classList.toggle("on", now);
    sw.setAttribute("aria-checked", String(now));
    sw.dataset.map = mapId;
    sw.title = `${m.name}: default smokes ${word} for site ${m.sites.join(" and ")}. ON adds the usual execute smokes to every round of this map.`;
    const go = act.querySelector(".es-ml-go");
    if (sw.parentElement !== act || sw.nextElementSibling !== go) act.insertBefore(sw, go);
  }

  // ---- Old card page (.al-wk-dock) ----
  function paintDock(dock) {
    let bar = dock.querySelector(":scope > .es-smoke-bar");
    if (!bar) { bar = document.createElement("div"); bar.className = "es-smoke-bar"; dock.append(bar); }
    const key = (maps || []).map((m) => m.mapId + (on[m.mapId] ? "1" : "0")).join(",");
    if (dockKey === key && bar.dataset.key === key) return;
    dockKey = key;
    bar.dataset.key = key;
    bar.textContent = "";
    const label = document.createElement("span");
    label.className = "es-smoke-label";
    label.textContent = "DEFAULT SMOKES";
    label.title = "Smoke per map: ON adds that map's default site smokes to its rounds (Omen smokes at the usual execute spots).";
    bar.append(label);
    for (const m of maps || []) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "es-smoke-sw" + (on[m.mapId] ? " on" : "");
      b.dataset.map = m.mapId;
      b.setAttribute("aria-pressed", on[m.mapId] ? "true" : "false");
      b.title = `${m.name}: default smokes on/off for site ${m.sites.join(" and ")}`;
      const knob = document.createElement("i");
      knob.setAttribute("aria-hidden", "true");
      b.append(knob, document.createTextNode(m.name));
      bar.append(b);
    }
  }

  function sync() {
    if (!maps) { load(); return; }
    if (document.body.classList.contains("al-training-active")) return;
    const root = document.querySelector(".es-ml");
    if (root && document.documentElement.classList.contains("es-ml-on")) { dockKey = ""; paintMatch(root); return; }
    const dock = document.querySelector(".al-wk-dock");
    if (dock) paintDock(dock);
  }

  const own = (e) => e.target.closest?.(".es-smoke-sw");
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) {
    document.addEventListener(type, (e) => { if (own(e)) e.stopPropagation(); }, true);
  }
  document.addEventListener("click", (e) => {
    const b = own(e);
    if (!b || !b.dataset.map) return;
    e.preventDefault();
    e.stopPropagation();
    change(b.dataset.map, !on[b.dataset.map]);
  }, true);
  document.addEventListener("keydown", (e) => {
    const b = own(e);
    if (!b || !b.dataset.map || (e.key !== "Enter" && e.key !== " ")) return;
    e.preventDefault();
    e.stopPropagation();
    change(b.dataset.map, !on[b.dataset.map]);
  }, true);

  let queued = false;
  const schedule = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; sync(); }); };
  if (window.__aimWatchPage) window.__aimWatchPage(schedule, { childList: true, subtree: true });
  else new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  schedule();
})();
