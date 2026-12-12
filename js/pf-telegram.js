// Telegram high scores. When this game is opened from the "Play" button of a Telegram game, the URL carries a
// signed ticket (?pftg=...) from the Project Freedom bot. On a win the ticket is sent back once, and the bot
// adds one win to the player's score in that Telegram chat. Opened any other way, this does nothing.
// The game calls pfTelegramLive() when a game starts and pfTelegramWin() when the local player wins it.
(function () {
  var KEY = "pftg", API = "https://freedom-tg-bot.vercel.app/api/game-score";
  try {
    var u = new URL(location.href), t = u.searchParams.get(KEY);
    if (t && t.length < 1500) {
      sessionStorage.setItem(KEY, t);
      u.searchParams.delete(KEY);
      history.replaceState(history.state, "", u.pathname + u.search + u.hash);   // keep the ticket out of the address bar
    }
  } catch (e) {}
  // Called when a game is actually under way on this page, so reopening an old, finished game never counts.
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
