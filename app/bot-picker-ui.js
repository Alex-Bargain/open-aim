// Pick the bots that appear in a round (bot-picker-ui.js, bot-picks-v2, 25 Dec 2026).
// Match lobby (app/match-lobby.js, .es-ml): the selected drill's facts line gets a small BOTS button
// ("BOTS 6 ▾"); it opens a list of the drill's bot spots (e.g. "A Main 1", "A Site 3") with a checkbox each:
// unchecked spots never spawn. On the old card page (.al-wk-card) the button sits on the card instead.
// main.js saves the picks (/api/local/bot-picks, <userData>/bot-picks.json) and removes the switched-off spots
// when it serves the scene.
(() => {
  if (window.__aimBotPicker) return;
  window.__aimBotPicker = true;
  const API = "/api/local/bot-picks";
  const cards = new Map();  // code -> { bots: [{ id, name, count }], off: Set }
  const asked = new Set();
  const saving = new Set();
  let modal = null, openCode = null;
  let footBtn = null;

  const style = document.createElement("style");
  style.id = "es-botpick-style";
  style.textContent = `
.es-botpick-row { display: flex; align-items: center; gap: 6px; margin-top: 3px; pointer-events: auto; }
.es-rank-hero > .es-botpick-row { position: static; transform: none; }
.al-wk-card > .es-botpick-row { position: absolute; left: 50%; top: 12px; transform: translateX(-50%); z-index: 6; margin: 0; }
.es-botpick-btn { height: 22px; padding: 0 9px; border: 1px solid #4a4f5a; background: rgba(10,12,16,.86); color: #c9ccd2; cursor: pointer;
  font: 900 11px/1 "Arial Narrow", Arial, sans-serif; letter-spacing: .14em; display: inline-flex; align-items: center; gap: 5px; }
.es-botpick-btn:hover { border-color: var(--es-rank-color, #ff4655); color: #fff; }
.es-botpick-btn.picked { color: #fff; border-color: var(--es-rank-color, #ff4655); background: rgba(40,14,18,.9); }
.es-botpick-btn b { color: #8b909a; font-weight: 900; }
.es-botpick-btn.picked b { color: #fff; }
/* match lobby: the facts line has its own button look (the lobby resets plain buttons) */
html[data-aim-local]:not(#es) body .hall-root .es-ml .es-ml-facts .es-botpick-btn { display: inline-flex; align-items: center; gap: 5px; height: 24px; min-height: 24px; padding: 0 8px !important; cursor: pointer;
  border: 1px solid #3a3f49 !important; background: rgba(10,12,16,.86) !important; color: #c9ccd2 !important; font: 800 11px/1 "Arial Narrow", Arial, sans-serif !important; letter-spacing: .1em !important; text-transform: uppercase !important; }
html[data-aim-local]:not(#es) body .hall-root .es-ml .es-ml-facts .es-botpick-btn:hover { border-color: var(--es-red, #ff4655) !important; color: #fff !important; }
html[data-aim-local]:not(#es) body .hall-root .es-ml .es-ml-facts .es-botpick-btn.picked { border-color: var(--es-red, #ff4655) !important; background: rgba(40,14,18,.9) !important; color: #fff !important; }
.es-ml-facts .es-botpick-btn b { color: #8b909a; font-weight: 800; }
.es-ml-facts .es-botpick-btn.picked b { color: #fff; }
.es-botpick-modal { position: fixed; inset: 0; z-index: 10000; display: grid; place-items: center; background: rgba(4,6,10,.72); pointer-events: auto; }
.es-botpick-panel { width: min(380px, 92vw); max-height: 80vh; display: flex; flex-direction: column; background: #0d1016; border: 1px solid #ff4655;
  box-shadow: 0 12px 40px rgba(0,0,0,.75); color: #e6e6e6; font: 13px/1.3 Arial, sans-serif; }
.es-botpick-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 12px; border-bottom: 1px solid #2a2f38; }
.es-botpick-head h3 { margin: 0; font: 900 14px/1.15 "Arial Narrow", Arial, sans-serif; letter-spacing: .12em; text-transform: uppercase; }
.es-botpick-head small { display: block; margin-top: 3px; color: #8b909a; font: 600 10.5px/1.2 Arial, sans-serif; letter-spacing: .02em; }
.es-botpick-x { width: 26px; height: 26px; border: 1px solid #4a4f5a; background: rgba(10,12,16,.85); color: #c9ccd2; cursor: pointer; font: 700 14px/1 Arial, sans-serif; }
.es-botpick-x:hover { color: #fff; border-color: #ff4655; }
.es-botpick-list { overflow-y: auto; padding: 8px 12px; display: grid; grid-template-columns: 1fr 1fr; gap: 2px 10px; }
.es-botpick-list label { display: flex; align-items: center; gap: 7px; padding: 4px 2px; cursor: pointer; }
.es-botpick-list label:hover { background: rgba(255,255,255,.04); }
.es-botpick-list input { accent-color: #ff4655; width: 15px; height: 15px; margin: 0; cursor: pointer; }
.es-botpick-list em { color: #8b909a; font-style: normal; font-size: 11px; }
.es-botpick-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 9px 12px; border-top: 1px solid #2a2f38; }
.es-botpick-foot span { color: #8b909a; font-size: 11px; }
.es-botpick-act { height: 28px; padding: 0 12px; border: 1px solid #4a4f5a; background: rgba(10,12,16,.85); color: #e6e6e6; cursor: pointer;
  font: 800 11px/1 "Arial Narrow", Arial, sans-serif; letter-spacing: .12em; text-transform: uppercase; }
.es-botpick-act:hover { border-color: #ff4655; color: #fff; }
.es-botpick-act.primary { border-color: #ff4655; background: #ff4655; color: #fff; }
.es-botpick-msg { padding: 0 12px 8px; color: #ff8a93; font-size: 11px; min-height: 14px; }
.es-botpick-msg:empty { display: none; }
`;
  document.head.appendChild(style);

  async function ask(code) {
    if (asked.has(code)) return;
    asked.add(code);
    try {
      const r = await fetch(`${API}?code=${encodeURIComponent(code)}`, { cache: "no-store" });
      if (r.ok) {
        const d = await r.json();
        if (Array.isArray(d.bots) && d.bots.length >= 2) cards.set(code, { bots: d.bots, off: new Set(Array.isArray(d.off) ? d.off : []) });
      }
    } catch {}
    sync();
  }

  function labelOf(state) {
    const total = state.bots.length, on = total - state.off.size;
    return on === total ? String(total) : `${on}/${total}`;
  }

  function fillBtn(btn, state) {
    const text = labelOf(state), picked = state.off.size > 0;
    if (btn.dataset.text === text && btn.classList.contains("picked") === picked) return;
    btn.dataset.text = text;
    btn.classList.toggle("picked", picked);
    btn.textContent = "";
    btn.append(document.createTextNode("BOTS "), Object.assign(document.createElement("b"), { textContent: text }), document.createTextNode(" ▾"));
  }

  // ---- Match lobby: BOTS button in the drill facts line ----
  function paintFoot(root, code) {
    const facts = root.querySelector(".es-ml-foot .es-ml-facts");
    if (!facts || !cards.has(code)) { hideFoot(); return; }
    if (!footBtn) {
      footBtn = document.createElement("button");
      footBtn.type = "button";
      footBtn.className = "es-botpick-btn es-ml-facts-bot";
      footBtn.setAttribute("aria-label", "Choose which bots appear in this round");
      footBtn.title = "Choose which bots appear in this round";
    }
    footBtn.dataset.code = code;
    fillBtn(footBtn, cards.get(code));
    if (footBtn.parentElement !== facts) facts.insertBefore(footBtn, facts.querySelector(".es-ml-tools"));
  }
  function hideFoot() { if (footBtn) footBtn.remove(); }

  // ---- Old card page: button on each card ----
  function paintCard(card, code) {
    const state = cards.get(code);
    if (!state) return;
    const hero = card.querySelector(":scope > .es-rank-hero");
    let row = card.querySelector(":scope > .es-botpick-row, :scope > .es-rank-hero > .es-botpick-row");
    if (!row) {
      row = document.createElement("div");
      row.className = "es-botpick-row";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "es-botpick-btn";
      btn.setAttribute("aria-label", "Choose which bots appear in this round");
      btn.title = "Choose which bots appear in this round";
      row.append(btn);
      (hero || card).append(row);
    } else if (hero && row.parentElement !== hero) {
      hero.append(row); // the rank badge was drawn after the first paint: move the button under it
    }
    const btn = row.querySelector(".es-botpick-btn");
    btn.dataset.code = code;
    fillBtn(btn, state);
  }

  function sync() {
    if (document.body.classList.contains("al-training-active")) { if (modal) close(); return; }
    const root = document.querySelector(".es-ml");
    if (root && document.documentElement.classList.contains("es-ml-on")) {
      const code = root.dataset.drill || "";
      if (/^[a-f0-9]{16}$/i.test(code) && (cards.has(code) || asked.has(code))) {
        if (cards.has(code)) paintFoot(root, code); else hideFoot();
      } else {
        hideFoot();
        if (/^[a-f0-9]{16}$/i.test(code)) ask(code);
      }
      if (openCode && openCode !== code) close();
      if (openCode) paintModal();
      return;
    }
    for (const card of document.querySelectorAll(".al-wk-card[data-share-code]")) {
      const code = card.dataset.shareCode;
      if (!cards.has(code)) { if (!asked.has(code)) ask(code); continue; }
      paintCard(card, code);
    }
    if (openCode) paintModal();
  }

  function paintModal() {
    if (!modal || !openCode) return;
    const state = cards.get(openCode);
    if (!state) { close(); return; }
    const list = modal.querySelector(".es-botpick-list");
    const key = state.bots.map((b) => b.id).join(",") + "|" + [...state.off].sort().join(",");
    if (list.dataset.key === key) return;
    list.dataset.key = key;
    list.textContent = "";
    for (const b of state.bots) {
      const lab = document.createElement("label");
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = !state.off.has(b.id);
      cb.dataset.id = b.id;
      lab.append(cb, document.createTextNode(b.name));
      if (b.count > 1) lab.append(Object.assign(document.createElement("em"), { textContent: `x${b.count}` }));
      list.append(lab);
    }
    const on = state.bots.length - state.off.size;
    modal.querySelector(".es-botpick-count").textContent = `${on} of ${state.bots.length} bot spots on`;
  }

  function open(code) {
    openCode = code;
    if (!modal) {
      modal = document.createElement("div");
      modal.className = "es-botpick-modal";
      modal.innerHTML = `<div class="es-botpick-panel" role="dialog" aria-modal="true" aria-label="Bots in this round">
        <div class="es-botpick-head"><div><h3>Bots in this round</h3><small class="es-botpick-sub"></small></div><button type="button" class="es-botpick-x" aria-label="Close">✕</button></div>
        <div class="es-botpick-list"></div>
        <div class="es-botpick-msg"></div>
        <div class="es-botpick-foot"><span class="es-botpick-count"></span><span><button type="button" class="es-botpick-act" data-act="all">All on</button> <button type="button" class="es-botpick-act primary" data-act="done">Done</button></span></div>
      </div>`;
      document.body.append(modal);
      modal.addEventListener("click", (e) => {
        if (e.target === modal) { close(); return; }
        const act = e.target.closest?.(".es-botpick-act, .es-botpick-x");
        if (!act) return;
        if (act.dataset.act === "all") change(openCode, []);
        else close();
      });
      modal.addEventListener("change", (e) => {
        const cb = e.target.closest?.("input[type=checkbox][data-id]");
        if (!cb || !openCode) return;
        const state = cards.get(openCode);
        if (!state) return;
        const off = new Set(state.off);
        if (cb.checked) off.delete(cb.dataset.id); else off.add(cb.dataset.id);
        if (off.size >= state.bots.length) { cb.checked = true; msg("At least one bot has to stay on."); return; }
        msg("");
        change(openCode, [...off]);
      });
    }
    const card = document.querySelector(`.al-wk-card[data-share-code="${code}"]`);
    const title = card?.querySelector(".al-wk-body h3")?.textContent?.trim() || document.querySelector(".es-ml-foot h1")?.textContent?.trim() || "Map drill";
    modal.querySelector(".es-botpick-sub").textContent = title;
    modal.querySelector(".es-botpick-msg").textContent = "";
    modal.querySelector(".es-botpick-list").dataset.key = "";
    paintModal();
  }

  function msg(text) { if (modal) modal.querySelector(".es-botpick-msg").textContent = text; }

  function close() {
    if (modal) modal.remove();
    modal = null; openCode = null;
  }

  async function change(code, offList) {
    const state = cards.get(code);
    if (!state || saving.has(code)) return;
    const before = [...state.off];
    state.off = new Set(offList);
    saving.add(code);
    msg("");
    if (footBtn && footBtn.dataset.code === code) fillBtn(footBtn, state);
    sync();
    try {
      const r = await fetch(`${API}?code=${encodeURIComponent(code)}&set=${encodeURIComponent(JSON.stringify({ off: offList }))}`, { headers: { "X-Aim-Local": "1" }, cache: "no-store" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    } catch (err) {
      console.warn("Bot picks: not saved", err);
      state.off = new Set(before);
      msg("Could not save. Try again.");
      sync();
    } finally { saving.delete(code); }
  }

  // Keep our clicks and scrolling to ourselves (the card and the drill row open the drill on click).
  const inside = (e) => e.target.closest?.(".es-botpick-btn, .es-botpick-modal");
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) {
    document.addEventListener(type, (e) => { if (inside(e)) e.stopPropagation(); }, true);
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest?.(".es-botpick-btn");
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    const card = e.target.closest(".al-wk-card[data-share-code]");
    const code = b.dataset.code || (card && card.dataset.shareCode);
    if (code && cards.has(code)) open(code);
  }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && modal) { e.stopPropagation(); close(); } }, true);
  document.addEventListener("keydown", (e) => {
    const b = e.target.closest?.(".es-botpick-btn");
    if (b && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.stopPropagation(); b.click(); }
  }, true);

  let queued = false;
  const schedule = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; sync(); }); };
  if (window.__aimWatchPage) window.__aimWatchPage(schedule, { childList: true, subtree: true });
  else new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  schedule();
})();
