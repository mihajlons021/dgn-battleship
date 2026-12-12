// Telegram games. When this game is opened from the "Play" button of a Telegram game, the URL carries a
// signed ticket (?pftg=...) from the Project Freedom bot. That puts the page in "Telegram mode" for this tab:
// Telegram's game rules forbid asking players to pay and external links, so token matches, the wallet,
// the site menu and outside links are hidden (elements marked .pf-no-tg, plus the rules below).
// The game calls pfTelegramLive() when a game starts and pfTelegramWin() when the local player wins it;
// the win is sent once to the bot, which adds one win to the player's score in that Telegram chat.
// Opened any other way, nothing changes.
(function () {
  var KEY = "pftg", MODE = "pftg-mode", API = "https://freedom-tg-bot.vercel.app/api/game-score";
  var tgMode = false;
  try {
    var u = new URL(location.href), t = u.searchParams.get(KEY);
    if (t && t.length < 1500) {
      sessionStorage.setItem(KEY, t);
      sessionStorage.setItem(MODE, "1");
      u.searchParams.delete(KEY);
      history.replaceState(history.state, "", u.pathname + u.search + u.hash);   // keep the ticket out of the address bar
    }
    tgMode = sessionStorage.getItem(MODE) === "1";
  } catch (e) {}
  window.pfTelegramMode = tgMode;
  if (tgMode) {
    document.documentElement.classList.add("pf-tg");
    var css = document.createElement("style");
    css.textContent = ".pf-tg .pf-no-tg,.pf-tg footer,.pf-tg a[href^='http'],.pf-tg a[target='_blank']{display:none!important}";
    (document.head || document.documentElement).appendChild(css);
  }
  // Load the site-wide scripts (wallet, site menu) only outside Telegram.
  window.pfSiteScripts = function () {
    if (tgMode) return;
    document.write('<script src="https://www.projectfreedom.fun/pf-wallet.js"><\/script>' +
      '<script src="https://www.projectfreedom.fun/pf-hub.js" defer data-pos="br"><\/script>');
  };
  var live = false;
  window.pfTelegramLive = function () { live = true; };
  window.pfTelegramWin = function () {
    if (!live) return;
    live = false;
    var t = null;
    try { t = sessionStorage.getItem(KEY); sessionStorage.removeItem(KEY); } catch (e) {}
    if (!t) return;
    try {
      fetch(API, { method: "POST", headers: { "content-type": "application/json" }, keepalive: true,
        body: JSON.stringify({ ticket: t, result: "win" }) }).catch(function () {});
    } catch (e) {}
  };
})();
