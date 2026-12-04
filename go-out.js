/* 在 LINE 裡打開時，自動改用手機預設瀏覽器（相機、放到桌面都比較正常）。
   LINE 認得網址上的 openExternalBrowser=1；若它沒照做，網頁就留在 LINE 裡（用網頁內相機），不會一直重跳。
   網址加 ?inline=1 可以強制留在 LINE 裡。 */
(function () {
  if (!/\bLine\//i.test(navigator.userAgent)) return;
  var q = location.search;
  if (/[?&](openExternalBrowser|inline)=1(&|$)/.test(q)) return;
  location.replace(location.origin + location.pathname + (q ? q + "&" : "?") + "openExternalBrowser=1" + location.hash);
})();
