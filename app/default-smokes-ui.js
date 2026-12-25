// Default smokes switches for each map in the lobby (default-smokes-ui.js, default-smokes-v2, 25 Dec 2026).
// In the match lobby (app/match-lobby.js, .es-ml): one small "Smokes" switch next to the name of every map in
// the "Pick a map" list, and a "Default smokes On/Off" flag in the drill footer for the selected drill's map.
// The old card page (.al-wk-dock) gets a row of the same switches when the match lobby is not there. ON adds
// that map's default site smokes (app/default-smokes.js) to every round of the map. main.js saves the switches
// (/api/local/default-smokes, <userData>/default-smokes.json) and adds the smokes when it serves the scene.
(() => {
  if (window.__aimDefaultSmokes) return;
  window.__aimDefaultSmokes = true;
  const API = "/api/local/default-smokes";
  let maps = null;   // [{ mapId, name, sites }]
  let on = {};       // mapId -> true
  let byName = new Map(); // map name (lower) -> mapId
  let asked = false;
  const saving = new Set();
  const bandSw = new Map(); // mapId -> switch in the "Pick a map" list
  let flag = null;          // "Default smokes" switch in the drill footer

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
/* match lobby: small pill switch after the map name in the picker list (no text: the slanted edge cuts the right side) */
.es-ml-band .es-smoke-band { flex: none; position: relative; z-index: 4; margin-left: 4px; width: 24px; height: 14px; padding: 0; vertical-align: middle; justify-content: center; }
.es-ml-band .es-smoke-band i { width: 18px; height: 9px; border-radius: 5px; }
.es-ml-band .es-smoke-band i::after { width: 7px; height: 7px; }
.es-ml-band .es-smoke-band.on i::after { transform: translateX(9px); }
.es-ml-band .es-smoke-band:focus-visible { outline: 2px solid #ff4655; outline-offset: 1px; }
/* match lobby: "Default smokes" switch in the drill facts line */
.es-ml .es-ml-facts .es-smoke-flag { display: inline-flex; align-items: baseline; gap: 6px; padding: 0 !important; }
.es-ml .es-ml-facts .es-smoke-flag b { display: inline; font-size: 14px; }
.es-ml .es-ml-facts .es-smoke-flag small { display: inline; font-size: 13px; }
.es-ml .es-ml-facts .es-smoke-flag[aria-checked="true"] small { color: #fff; }
`;
  document.head.appendChild(style);

  async function load() {
    if (asked) return;
    asked = true;
    try {
      const r = await fetch(API, { cache: "no-store" });
      if (r.ok) { const d = await r.json(); maps = d.maps || []; on = d.on || {}; byName = new Map(maps.map((m) => [m.name.toLowerCase(), m.mapId])); }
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

  // ---- Match lobby (.es-ml) ----
  function bandSwitch(mapId) {
    let el = bandSw.get(mapId);
    if (!el) {
      const m = maps.find((x) => x.mapId === mapId);
      el = document.createElement("span");
      el.className = "es-smoke-sw es-smoke-band";
      el.dataset.map = mapId;
      el.setAttribute("role", "switch");
      el.setAttribute("aria-label", `Default smokes: ${m.name}`);
      el.tabIndex = 0;
      el.title = `${m.name}: default smokes on/off for site ${m.sites.join(" and ")}`;
      const sw = document.createElement("i");
      sw.setAttribute("aria-hidden", "true");
      el.append(sw);
      bandSw.set(mapId, el);
    }
    return el;
  }

  function paintMatch(root) {
    for (const band of root.querySelectorAll(".es-ml-fan .es-ml-band")) {
      const name = (band.querySelector(".nm")?.textContent || "").trim().toLowerCase();
      const id = byName.get(name);
      for (const old of band.querySelectorAll(".es-smoke-band")) if (old.dataset.map !== id) old.remove();
      if (!id) continue;
      const sw = bandSwitch(id), now = !!on[id];
      if (sw.parentElement !== band) {
        const count = band.querySelector(".n");
        if (count && count.nextSibling) band.insertBefore(sw, count.nextSibling); else band.append(sw);
      }
      if (sw.classList.contains("on") !== now) {
        sw.classList.toggle("on", now);
        sw.setAttribute("aria-checked", String(now));
      }
    }
    const mapId = root.dataset.mapId || "";
    const facts = root.querySelector(".es-ml-foot .es-ml-facts");
    if (!facts || !has(mapId)) { if (flag) flag.remove(); return; }
    if (!flag) {
      flag = document.createElement("button");
      flag.type = "button";
      flag.className = "es-ml-flag es-smoke-flag";
      flag.setAttribute("role", "switch");
      flag.append(document.createElement("b"), Object.assign(document.createElement("small"), { textContent: "Default smokes" }));
    }
    const now = !!on[mapId], m = maps.find((x) => x.mapId === mapId);
    const word = now ? "On" : "Off";
    if (flag.firstChild.textContent !== word) flag.firstChild.textContent = word;
    flag.dataset.map = mapId;
    flag.setAttribute("aria-checked", String(now));
    flag.title = `${m.name}: default smokes ${now ? "on" : "off"} for site ${m.sites.join(" and ")}. ON adds the usual execute smokes to every round of this map.`;
    if (flag.parentElement !== facts) facts.insertBefore(flag, facts.querySelector(".es-ml-tools"));
  }

  // ---- Old card page (.al-wk-dock) ----
  function paintDock(dock) {
    let bar = dock.querySelector(":scope > .es-smoke-bar");
    if (!bar) { bar = document.createElement("div"); bar.className = "es-smoke-bar"; dock.append(bar); }
    const key = (maps || []).map((m) => m.mapId + (on[m.mapId] ? "1" : "0")).join(",");
    if (bar.dataset.key === key) return;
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
      const sw = document.createElement("i");
      sw.setAttribute("aria-hidden", "true");
      b.append(sw, document.createTextNode(m.name));
      bar.append(b);
    }
  }

  function sync() {
    if (!maps) { load(); return; }
    if (document.body.classList.contains("al-training-active")) return;
    const root = document.querySelector(".es-ml");
    if (root && document.documentElement.classList.contains("es-ml-on")) { paintMatch(root); return; }
    const dock = document.querySelector(".al-wk-dock");
    if (dock) paintDock(dock);
  }

  const own = (e) => e.target.closest?.(".es-smoke-sw, .es-smoke-flag");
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
