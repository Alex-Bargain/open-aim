// Window title (the openVaim logo in the lobby top bar is removed; see lobby-cleanup-v1 in theme-esports.css).
(() => {
  if (window.__aimBrandName) return;
  window.__aimBrandName = true;
  const NAME = "openVaim";

  function fix() {
    if (/open-aim/i.test(document.title)) document.title = document.title.replace(/open-aim/gi, NAME);
  }

  fix();
  const title = document.querySelector("head > title");
  if (title) new MutationObserver(fix).observe(title, { childList: true, characterData: true, subtree: true });
  setInterval(fix, 1000);
})();
