/* 標籤評分：介面、揭曉動畫、分享、紀錄、放到桌面、AI 拍照 */
(function () {
  "use strict";

  var CFG = window.LS_CONFIG || {};
  var S = window.LabelScore;
  var STAR = "M12 2.2l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17l-5.9 3.3 1.3-6.6L2.5 9.1l6.6-.8z";
  var KEYS = ["protein", "fat", "carbs", "sugar", "fiber"];
  var ROW_ORDER = ["protein", "fat", "sugar", "fiber", "net"];
  var HIST_KEY = "ls_history_v1";

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function fmt(x) { return String(Math.round(x * 10) / 10); }
  // 營養素顯示到小數兩位，才看得出 4.96 為什麼沒過 5
  function fmtV(x) { return String(Math.round(x * 100) / 100); }
  // 去掉浮點誤差（0.1+0.2）但不提前四捨五入
  function clean(x) { return Number(x.toPrecision(10)); }
  var MAX_G = 1000;
  function cleanUrl() { return location.origin + location.pathname; }

  var parseNum = S.parseNum;

  /* ---------- 畫面切換 ---------- */
  var FOCUS = { "screen-input": null, "screen-result": "r-name", "screen-history": "hist-title" };
  function show(id) {
    ["screen-input", "screen-result", "screen-history"].forEach(function (s) { $(s).classList.toggle("active", s === id); });
    window.scrollTo(0, 0);
    var f = $(FOCUS[id]);
    if (f) f.focus({ preventScroll: true });
  }

  /* ---------- 輸入頁 ---------- */
  var noFiber = false;
  var aiNote = "";
  var basis = "serving";   // serving＝每份；100g＝標籤只有每 100 公克
  var formVer = 0;          // 使用者每改一次表單就加一，AI 晚到的結果不會蓋掉新輸入

  function setBasis(b) {
    basis = b;
    var per100 = b === "100g";
    $("f-head").textContent = per100 ? "每 100 公克含有" : "每份含有";
    $("servings-field").hidden = per100;
  }

  function setNoFiber(on) {
    noFiber = on;
    $("t-nofiber").setAttribute("aria-pressed", on ? "true" : "false");
    $("f-fiber").disabled = on;
    if (on) { $("f-fiber").value = ""; $("f-fiber").classList.remove("is-ai", "is-unclear"); }
    refresh();
  }

  function readInput() {
    var v = {};
    KEYS.forEach(function (k) { v[k] = parseNum($("f-" + k).value); });
    if (noFiber) v.fiber = null;
    var sv = parseNum($("f-servings").value, 100), al = parseNum($("f-alcohol").value);
    return {
      protein: v.protein, fat: v.fat, carbs: v.carbs, sugar: v.sugar, fiber: v.fiber,
      servings: (basis === "serving" && !isNaN(sv)) ? sv : undefined,
      sugarAlcohol: isNaN(al) ? undefined : al,
      goodFat: $("f-goodfat").checked,
      dairy: $("f-dairy").checked
    };
  }

  function refresh() {
    var v = readInput();
    var filled = 0, bad = [];
    KEYS.forEach(function (k) {
      var raw = $("f-" + k).value.trim();
      if (k === "fiber" && noFiber) { filled++; return; }
      if (!isNaN(v[k])) filled++;
      else if (raw) bad.push(k);
    });
    // 選填欄位：留白可以，填了就要是數字
    var badOpt = [];
    if ($("f-servings").value.trim() && basis === "serving" && isNaN(parseNum($("f-servings").value, 100))) badOpt.push("份數");
    if ($("f-alcohol").value.trim() && isNaN(parseNum($("f-alcohol").value))) badOpt.push("糖醇");
    $("progress").textContent = "已填 " + filled + " / 5 項";
    $("btn-go").disabled = filled < 5 || bad.length > 0 || badOpt.length > 0 || aiBusy;
    var msgs = [];
    if (bad.length) msgs.push("有欄位不是數字，請只填數字（例如 3.5；微量可填 <0.5）");
    if (badOpt.length) msgs.push(badOpt.join("、") + "請填數字，或留白");
    if (filled === 5) msgs = msgs.concat(S.evaluate(v).warnings);
    $("warn").hidden = !msgs.length;
    $("warn").innerHTML = msgs.map(esc).join("<br>");
  }

  function resetForm() {
    $("form").reset();
    setNoFiber(false);
    document.querySelectorAll(".is-ai, .is-unclear").forEach(function (el) { el.classList.remove("is-ai", "is-unclear"); });
    $("ai-banner").hidden = true;
    $("more").open = false;
    aiNote = "";
    setBasis("serving");
    refresh();
  }

  /* ---------- 結果頁 ---------- */
  var timers = [];
  var animating = false;
  var current = null;

  /* ---------- 雷達圖（07 星星端點）：越外圈越好，虛線＝及格線 ---------- */
  var RADAR_AXES = [
    { k: "protein", label: "蛋白質", hi: true, th: 5 },
    { k: "fiber", label: "纖維", hi: true, th: 5 },
    { k: "net", label: "淨碳水", hi: false, th: 10 },
    { k: "fat", label: "脂肪", hi: false, th: 5 },
    { k: "sugar", label: "糖", hi: false, th: 5 }
  ];
  var RADAR_PASS = 0.6, RADAR_R = 100;
  var MINI_STAR = "M0,-9 L2.6,-3 9,-2.8 4.1,1.6 5.6,8 0,4.6 -5.6,8 -4.1,1.6 -9,-2.8 -2.6,-3Z";
  function radarPt(i, r) { var a = -Math.PI / 2 + i * 2 * Math.PI / 5; return [(Math.cos(a) * r * RADAR_R).toFixed(1), (Math.sin(a) * r * RADAR_R).toFixed(1)]; }
  function radarPoly(rs) { return rs.map(function (r, i) { return radarPt(i, r).join(","); }).join(" "); }
  function radarSvg(r) {
    var byKey = {};
    r.checks.forEach(function (c) { byKey[c.key] = c; });
    var pts = RADAR_AXES.map(function (ax) {
      var c = byKey[ax.k], v = c.value, rr;
      if (v === null || v === undefined) rr = 0.02;
      else if (ax.hi) rr = Math.min(1, v * RADAR_PASS / ax.th);
      else rr = Math.max(0.04, Math.min(1, 1 - (1 - RADAR_PASS) * v / ax.th));
      if (c.pass) rr = Math.max(rr, RADAR_PASS);         // 過關（含好脂肪例外）至少落在及格線上
      else rr = Math.min(rr, RADAR_PASS - 0.04);         // 沒過一定在及格線內
      return { r: rr, pass: c.pass };
    });
    var grid = [0.25, 0.5, 0.75, 1].map(function (g) { return '<polygon class="rd-grid" points="' + radarPoly([g, g, g, g, g]) + '"/>'; }).join("") +
      RADAR_AXES.map(function (_, i) { var q = radarPt(i, 1); return '<line class="rd-grid" x1="0" y1="0" x2="' + q[0] + '" y2="' + q[1] + '"/>'; }).join("");
    var labels = RADAR_AXES.map(function (ax, i) {
      var q = radarPt(i, 1.24), x = +q[0];
      var anchor = Math.abs(x) < 5 ? "middle" : x > 0 ? "start" : "end";
      return '<text class="rd-label" x="' + q[0] + '" y="' + (+q[1] + 5) + '" text-anchor="' + anchor + '">' + ax.label + "</text>";
    }).join("");
    var stars = pts.map(function (p, i) {
      var q = radarPt(i, p.r);
      return '<path class="rd-star' + (p.pass ? " on" : "") + '" transform="translate(' + q[0] + "," + q[1] + ') scale(1.5)" d="' + MINI_STAR + '"/>';
    }).join("");
    return '<svg class="radar" viewBox="-165 -150 330 290" aria-hidden="true">' + grid +
      '<polygon class="rd-pass" points="' + radarPoly([RADAR_PASS, RADAR_PASS, RADAR_PASS, RADAR_PASS, RADAR_PASS]) + '"/>' +
      '<g class="rd-shape"><polygon class="rd-area" points="' + radarPoly(pts.map(function (p) { return p.r; })) + '"/>' + stars + "</g>" +
      labels + "</svg>" +
      '<div class="rd-key">越外圈越好・虛線＝及格線</div>';
  }

  function starSvg() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="empty" d="' + STAR + '"/><path class="full" d="' + STAR + '"/></svg>';
  }

  var BASIS_LABEL = { serving: "每份", "100g": "每 100 公克" };

  function renderResult(rec) {
    var r = S.evaluate(rec.input);
    current = { rec: rec, r: r };
    ["r-name", "r-label", "r-calc", "after"].forEach(function (id) { $(id).classList.remove("show"); });
    $("stage").classList.remove("thud");
    $("r-head").textContent = "營養標示（" + BASIS_LABEL[rec.basis || "serving"] + "）";

    $("r-name").textContent = rec.name || "這個商品";

    var byKey = {};
    r.checks.forEach(function (c) { byKey[c.key] = c; });
    $("r-rows").innerHTML = ROW_ORDER.map(function (k) {
      var c = byKey[k];
      var val = c.value === null ? "未標示" : fmtV(c.value) + "g";
      return '<li class="' + (c.pass ? "ok" : "no") + '"><span class="nm">' + esc(c.name) + (c.note ? "<small>" + esc(c.note) + "</small>" : "") +
        '</span><span class="val">' + val + '</span><span class="rule">' + esc(c.rule) + '</span><span class="mk">' + (c.pass ? "✓" : "✗") + "</span></li>";
    }).join("");

    var i = rec.input;
    var calc = "淨碳水 ＝ 碳水 " + fmtV(i.carbs);
    if (i.fiber !== null) calc += " − 纖維 " + fmtV(i.fiber);
    if (i.sugarAlcohol) calc += " − 糖醇 " + fmtV(i.sugarAlcohol);
    calc += " ＝ " + fmt(r.net) + "g";
    if (i.fiber === null) calc += "（纖維未標示）";
    $("r-calc").textContent = calc;

    var slots = "";
    for (var s = 0; s < 5; s++) slots += '<div class="slot">' + starSvg() + "</div>";
    $("slots").innerHTML = slots;
    $("stage").setAttribute("aria-label", r.stars + " 顆星");

    var notes = r.warnings.map(function (w) { return "⚠️ " + w; }).concat(r.notes);
    if (rec.aiNote) notes.unshift(rec.aiNote);
    if (rec.saveFailed) notes.unshift("⚠️ 這筆沒存進紀錄（手機儲存空間可能不足）");
    $("notes").innerHTML = notes.map(function (n) { return "<li>" + esc(n) + "</li>"; }).join("");
    $("notes").hidden = !notes.length;
    $("tip").textContent = r.tip;
    if ($("radar")) $("radar").innerHTML = radarSvg(r);

    renderDetective(rec);
  }

  function clearTimers() { timers.forEach(clearTimeout); timers = []; }
  function at(ms, fn) { timers.push(setTimeout(fn, ms)); }

  function finishAll() {
    clearTimers();
    animating = false;
    $("skip-hint").hidden = true;
    var n = current ? current.r.stars : 0;
    document.querySelectorAll("#screen-result .a-item, #r-rows li, .slot").forEach(function (el) { el.classList.add("show"); });
    document.querySelectorAll(".slot").forEach(function (el, idx) { el.classList.remove("stamp"); el.classList.toggle("on", idx < n); });
    $("stage").classList.remove("thud");
  }

  function animate() {
    clearTimers();
    var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) { finishAll(); return; }
    animating = true;
    $("skip-hint").hidden = false;
    var stars = current.r.stars;
    var rows = document.querySelectorAll("#r-rows li");
    var slots = document.querySelectorAll(".slot");
    var t = 100;

    at(t, function () { $("r-name").classList.add("show"); });       // ① 商品名稱
    t += 650;
    at(t, function () { $("r-label").classList.add("show"); });      // ② 營養標示
    t += 300;
    Array.prototype.forEach.call(rows, function (li) {
      at(t, function () { li.classList.add("show"); });
      t += 230;
    });
    at(t, function () { $("r-calc").classList.add("show"); });
    t += 600;
    at(t, function () {                                               // ③ 星星空格出現
      $("stage").scrollIntoView({ behavior: "smooth", block: "center" });
    });
    Array.prototype.forEach.call(slots, function (sl, idx) { at(t + idx * 60, function () { sl.classList.add("show"); }); });
    t += 750;
    for (var k = 0; k < stars; k++) {                                // ④ 一顆一顆壓上去
      (function (idx) {
        at(t, function () {
          slots[idx].classList.add("on", "stamp");
          var st = $("stage");
          st.classList.remove("thud"); void st.offsetWidth; st.classList.add("thud");
          if (navigator.vibrate) navigator.vibrate(30);
        });
      })(k);
      t += 520;
    }
    t += stars ? 250 : 400;
    at(t, function () {                                               // ⑤ 燈號與建議
      $("after").classList.add("show");
      animating = false;
      $("skip-hint").hidden = true;
    });
  }

  function openResult(rec, withAnim) {
    renderResult(rec);
    show("screen-result");
    if (withAnim) animate(); else finishAll();
  }

  $("screen-result").addEventListener("click", function (e) {
    if (animating && !e.target.closest("button")) finishAll();
  });

  /* ---------- 成分表偵探 ---------- */
  var MANUAL_SUGAR = ["砂糖", "蔗糖", "果糖", "高果糖玉米糖漿", "麥芽糖", "麥芽糊精", "葡萄糖", "糖漿", "蜂蜜", "黑糖", "濃縮果汁", "乳糖"];
  var MANUAL_SWEET = [["阿斯巴甜", "r"], ["糖精", "r"], ["蔗糖素", "y"], ["糖醇類", "y"], ["甜菊", "g"], ["羅漢果", "g"]];
  var LIGHT = { red: "🔴", yellow: "🟡", green: "🟢", r: "🔴", y: "🟡", g: "🟢" };
  var WHY = { "sugar": "糖的別名", "sweet-red": "甘味劑・建議避開", "sweet-yellow": "甘味劑・少量可以", "sweet-green": "天然甘味劑・仍要節制", "trans": "可能含反式脂肪", "frac": "加工油脂" };
  function badgeOf(t) { return t === "sugar" ? "🍬 " : t === "trans" ? "⚠️ " : t === "frac" ? "ℹ️ " : t ? LIGHT[t.slice(6)] + " " : ""; }

  function renderDetective(rec) {
    var box = $("detective");
    var text = (rec.ingredients || "").trim();
    if (text) {
      var d = S.scanIngredients(text);
      var heads = d.items.map(function (it) { return it.text.split(/[(（]/)[0].trim() || it.text; });
      // ① 主要成分前三名
      var top = d.items.slice(0, 3).map(function (it, i) {
        var inside = it.type && heads[i].indexOf(it.term) === -1;
        return '<li class="' + (it.type ? "hit " + it.type : "") + '">' + (it.type && !inside ? badgeOf(it.type) : "") + esc(heads[i]) +
          (inside ? '<span class="in">含</span><mark class="' + it.type + '">' + badgeOf(it.type) + esc(it.term) + "</mark>" : "") + "</li>";
      }).join("");
      // ② 位置條：一格＝一個成分，左邊含量多
      var bar = d.items.map(function (it) { return '<i class="' + (it.type || "") + '"></i>'; }).join("");
      // ③ 有問題的成分：依第一次出現的名次排
      var found = [], byTerm = {};
      d.items.forEach(function (it, i) {
        it.hits.forEach(function (h) {
          var f = byTerm[h.term];
          if (!f) { f = byTerm[h.term] = { term: h.term, type: h.type, pos: [] }; found.push(f); }
          if (f.pos.indexOf(i + 1) === -1) f.pos.push(i + 1);
        });
      });
      var probs = found.length
        ? '<ul class="d-probs">' + found.map(function (f) {
            return '<li><span class="sw ' + f.type + '"></span><b>' + esc(f.term) + '</b><span class="why">' + (WHY[f.type] || "") + '</span><span class="pos">第 ' + f.pos.join("、") + " 名</span></li>";
          }).join("") + "</ul>"
        : '<div class="d-clean">✓ 成分乾淨，沒有藏糖</div>';
      var nameWarn = d.sugars.length && /無糖|零糖|0糖/.test(rec.name || "")
        ? '<div class="d-result">名稱寫「無糖」，但成分裡有 ' + esc(d.sugars.join("、")) + "，要留意喔</div>" : "";
      box.innerHTML =
        '<div class="d-title">🔍 成分表偵探</div>' +
        '<div class="d-h">主要成分前三名</div><ol class="d-top">' + top + "</ol>" +
        '<div class="d-h">成分位置<span>共 ' + d.count + ' 種</span></div><div class="d-bar">' + bar + '</div><div class="d-axis"><span>← 含量多</span><span>含量少 →</span></div>' +
        nameWarn + probs +
        '<details class="d-others"><summary>看全部 ' + d.count + " 種成分</summary>" +
        '<div class="d-others-list">' + d.items.map(function (it) { return esc(it.text); }).join("、") + "</div></details>";
      return;
    }
    box.innerHTML =
      '<div class="d-title">🔍 成分表偵探</div>' +
      '<div class="d-sub">翻到包裝上的成分表，看到這些字就點一下</div>' +
      '<div class="d-group">🍬 糖的別名</div><div class="chips">' +
      MANUAL_SUGAR.map(function (w) { return '<button type="button" class="ing tapchip" data-kind="sugar" aria-pressed="false">' + w + "</button>"; }).join("") +
      '</div><div class="d-group">甘味劑</div><div class="chips">' +
      MANUAL_SWEET.map(function (w) { return '<button type="button" class="ing tapchip sw ' + w[1] + '" data-kind="sweet" aria-pressed="false">' + LIGHT[w[1]] + " " + w[0] + "</button>"; }).join("") +
      '</div><div class="d-group">其他</div><div class="chips"><button type="button" class="ing tapchip" data-kind="trans" aria-pressed="false">⚠️ 氫化油</button></div>' +
      '<div class="d-result" id="d-result">還沒點選</div>';
    box.querySelectorAll(".tapchip").forEach(function (b) {
      b.addEventListener("click", function () {
        b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") === "true" ? "false" : "true");
        var on = box.querySelectorAll('.tapchip[aria-pressed="true"]');
        var cnt = { sugar: 0, sweet: 0, trans: 0 };
        on.forEach(function (x) { cnt[x.dataset.kind]++; });
        var parts = [];
        if (cnt.sugar) parts.push("糖的別名 " + cnt.sugar + " 種");
        if (cnt.sweet) parts.push("甘味劑 " + cnt.sweet + " 種");
        if (cnt.trans) parts.push("可能含反式脂肪");
        $("d-result").textContent = parts.length ? "找到：" + parts.join("、") : "還沒點選";
      });
    });
  }

  /* ---------- 紀錄 ---------- */
  function validHist(h) {
    if (!h || typeof h !== "object" || !Number.isFinite(h.id) || !Number.isFinite(h.ts) || !h.input || typeof h.input !== "object") return false;
    return ["protein", "fat", "carbs", "sugar"].every(function (k) { return Number.isFinite(h.input[k]); }) &&
      (h.input.fiber === null || Number.isFinite(h.input.fiber));
  }
  function loadHist() {
    try {
      var list = JSON.parse(localStorage.getItem(HIST_KEY));
      return Array.isArray(list) ? list.filter(validHist).slice(0, 50) : [];
    } catch (e) { return []; }
  }
  function saveHist(list) {
    try { localStorage.setItem(HIST_KEY, JSON.stringify(list.slice(0, 50))); return true; } catch (e) { return false; }
  }
  function str(x, n) { return typeof x === "string" ? x.slice(0, n) : ""; }

  function addHist(rec, stars) {
    var list = loadHist();
    var now = Date.now();
    var id = list.length && list[0].id >= now ? list[0].id + 1 : now;
    list.unshift({ id: id, ts: now, name: rec.name, input: rec.input, ingredients: rec.ingredients, aiNote: rec.aiNote, basis: rec.basis, stars: stars });
    return saveHist(list);
  }

  function miniStars(n) {
    var h = "";
    for (var i = 0; i < 5; i++) h += '<svg viewBox="0 0 24 24"><path class="' + (i < n ? "mini-on" : "mini-off") + '" d="' + STAR + '"/></svg>';
    return h;
  }

  function renderHist() {
    var list = loadHist();
    if (!list.length) { $("hist").innerHTML = '<li class="empty-msg">還沒有紀錄，先去評一個吧！</li>'; return; }
    $("hist").innerHTML = list.map(function (h) {
      var d = new Date(h.ts);
      var when = (d.getMonth() + 1) + "/" + d.getDate() + " " + ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
      var id = String(Math.floor(h.id));
      var stars = Math.max(0, Math.min(5, Math.floor(h.stars) || 0));
      return '<li><button type="button" class="h-open" data-id="' + id + '" aria-label="' + esc((h.name || "這個商品") + "，" + stars + " 顆星") + '">' +
        '<span class="h-name">' + esc(str(h.name, 30) || "這個商品") + '</span><span class="h-meta">' + when +
        '</span><span class="h-stars" aria-hidden="true">' + miniStars(stars) + '</span></button><button type="button" class="h-del" data-del="' + id + '">刪除</button></li>';
    }).join("");
  }

  $("hist").addEventListener("click", function (e) {
    var del = e.target.closest("[data-del]");
    var list = loadHist();
    if (del) {
      saveHist(list.filter(function (h) { return String(h.id) !== del.dataset.del; }));
      renderHist();
      return;
    }
    var li = e.target.closest("[data-id]");
    if (!li) return;
    var h = list.filter(function (x) { return String(Math.floor(x.id)) === li.dataset.id; })[0];
    if (h) openResult({ name: str(h.name, 30), input: h.input, ingredients: str(h.ingredients, 2000), aiNote: str(h.aiNote, 200), basis: h.basis === "100g" ? "100g" : "serving" }, false);
  });

  /* ---------- 分享到 LINE ---------- */
  function shareText() {
    var rec = current.rec, r = current.r;
    var stars = new Array(r.stars + 1).join("⭐") + new Array(6 - r.stars).join("☆");
    var lines = r.checks.map(function (c) {
      return (c.pass ? "✓ " : "✗ ") + c.name + " " + (c.value === null ? "未標示" : fmtV(c.value) + "g") + (c.note ? "（" + c.note + "）" : "");
    });
    return (rec.name || "這個商品") + "\n" + stars + " " + r.verdict.text + "\n（以" + BASIS_LABEL[rec.basis || "serving"] + "計分）\n" +
      lines.join("\n") + "\n\n用五個 5 法則評評看 👉 " + cleanUrl() + "?openExternalBrowser=1";
  }
  $("btn-share").addEventListener("click", function () {
    location.href = "https://line.me/R/share?text=" + encodeURIComponent(shareText());
  });

  /* ---------- 存成圖片 ---------- */
  function roundRect(ctx, x, y, w, h, rad) {
    ctx.beginPath();
    ctx.moveTo(x + rad, y); ctx.arcTo(x + w, y, x + w, y + h, rad); ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad); ctx.arcTo(x, y, x + w, y, rad); ctx.closePath();
  }
  function wrap(ctx, text, maxW) {
    var lines = [], line = "";
    Array.from(text).forEach(function (ch) {
      if (ctx.measureText(line + ch).width > maxW && line) { lines.push(line); line = ch; } else line += ch;
    });
    if (line) lines.push(line);
    return lines.slice(0, 2);
  }

  function makeImage() {
    var rec = current.rec, r = current.r;
    var W = 1080, H = 1350, c = document.createElement("canvas");
    c.width = W; c.height = H;
    var ctx = c.getContext("2d");
    var serif = '"Noto Serif TC","Songti TC","PMingLiU",serif', sans = '"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif';
    ctx.fillStyle = "#ebe6e0"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#f6f3ef"; roundRect(ctx, 60, 60, W - 120, H - 120, 40); ctx.fill();

    ctx.fillStyle = "#5e5852"; ctx.font = "700 64px " + serif; ctx.textAlign = "center";
    var y = 190;
    wrap(ctx, rec.name || "這個商品", W - 220).forEach(function (l) { ctx.fillText(l, W / 2, y); y += 80; });

    ctx.fillStyle = "#6f6862"; ctx.font = "400 30px " + sans;
    ctx.fillText("以" + BASIS_LABEL[rec.basis || "serving"] + "計分", W / 2, y - 18);
    y += 20;
    var star = new Path2D(STAR), size = 130, gap = 22, sx = (W - (size * 5 + gap * 4)) / 2, sy = y + 10;
    for (var i = 0; i < 5; i++) {
      ctx.save(); ctx.translate(sx + i * (size + gap), sy); ctx.scale(size / 24, size / 24);
      if (i < r.stars) {
        ctx.shadowColor = "rgba(255,225,40,.9)"; ctx.shadowBlur = 30;
        ctx.fillStyle = "#ffe94d"; ctx.fill(star);
        ctx.shadowBlur = 0; ctx.lineWidth = 0.6; ctx.strokeStyle = "#d9b800"; ctx.stroke(star);
      } else { ctx.fillStyle = "#ddd5cb"; ctx.fill(star); }
      ctx.restore();
    }
    y = sy + size + 90;

    var colors = { green: ["#dfe8dc", "#4f6f55"], yellow: ["#efe4cc", "#7d6a4b"], red: ["#f0dedb", "#8a4d48"] }[r.verdict.level];
    ctx.font = "700 44px " + sans;
    var vw = ctx.measureText(r.verdict.text).width + 90;
    ctx.fillStyle = colors[0]; roundRect(ctx, (W - vw) / 2, y - 52, vw, 76, 38); ctx.fill();
    ctx.fillStyle = colors[1]; ctx.fillText(r.verdict.text, W / 2, y);
    y += 90;

    var byKey = {};
    r.checks.forEach(function (k) { byKey[k.key] = k; });
    ctx.textAlign = "left";
    ROW_ORDER.forEach(function (k) {
      var ck = byKey[k];
      ctx.strokeStyle = "#ddd5cb"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(150, y + 28); ctx.lineTo(W - 150, y + 28); ctx.stroke();
      ctx.fillStyle = "#5e5852"; ctx.font = "700 42px " + sans; ctx.fillText(ck.name, 160, y);
      if (ck.note) {
        var nw = ctx.measureText(ck.name).width;
        ctx.font = "400 26px " + sans; ctx.fillStyle = "#7d6a4b"; ctx.fillText(ck.note, 160 + nw + 14, y);
        ctx.font = "700 42px " + sans; ctx.fillStyle = "#5e5852";
      }
      ctx.textAlign = "right"; ctx.fillText(ck.value === null ? "未標示" : fmtV(ck.value) + "g", W - 330, y);
      ctx.font = "400 30px " + sans; ctx.fillStyle = "#6f6862"; ctx.fillText(ck.rule, W - 220, y);
      ctx.font = "900 44px " + sans; ctx.fillStyle = ck.pass ? "#6f8f76" : "#a87c78"; ctx.fillText(ck.pass ? "✓" : "✗", W - 160, y);
      ctx.textAlign = "left";
      y += 82;
    });

    ctx.textAlign = "center"; ctx.fillStyle = "#6f6862"; ctx.font = "400 30px " + sans;
    ctx.fillText("五個 5 法則", W / 2, H - 110);
    return c.toDataURL("image/png");
  }

  $("btn-image").addEventListener("click", function () {
    var url = makeImage();
    $("share-img").src = url;
    $("dl-img").href = url;
    openSheet("sheet-image");
  });

  /* ---------- 放到桌面 ---------- */
  var deferredPrompt = null;
  var ua = navigator.userAgent;
  var isLine = /\bLine\//i.test(ua);
  var isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var isStandalone = (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;

  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); deferredPrompt = e; });
  if (isStandalone) $("btn-install").hidden = true;

  function installContent() {
    if (isLine) {
      return "<p>LINE 裡沒辦法直接放到桌面，請先用手機的瀏覽器打開：</p>" +
        '<a class="btn btn-sage" href="' + esc(cleanUrl() + "?openExternalBrowser=1") + '">用瀏覽器打開</a>' +
        '<p class="hint">打開後，再按一次「📲 放到桌面」照著做就好。</p>';
    }
    if (isIOS) {
      return "<ol><li>點畫面下方的「分享」按鈕 <span class=\"kbd\">⬆︎</span></li><li>往下滑，選「<b>加入主畫面</b>」</li><li>右上角按「<b>新增</b>」</li></ol>" +
        '<p class="hint">完成後桌面會出現圖示，一按就打開。</p>';
    }
    if (deferredPrompt) {
      return '<p>按下面的按鈕，就會把圖示放到桌面：</p><button class="btn btn-sage" id="btn-do-install" type="button">安裝到桌面</button>';
    }
    return "<ol><li>點右上角的「<span class=\"kbd\">⋮</span>」選單</li><li>選「<b>加到主畫面</b>」或「<b>安裝應用程式</b>」</li><li>按「<b>新增</b>」</li></ol>";
  }

  $("btn-install").addEventListener("click", function () {
    $("install-content").innerHTML = installContent();
    openSheet("sheet-install");
    var b = $("btn-do-install");
    if (b) b.addEventListener("click", function () {
      deferredPrompt.prompt();
      deferredPrompt.userChoice.then(function () { deferredPrompt = null; closeSheet(); });
    });
  });

  // 底部面板：開啟時焦點移進去、背後畫面不能操作，關閉後焦點回到原按鈕
  var openSh = null, lastFocus = null;
  function openSheet(id) {
    lastFocus = document.activeElement;
    openSh = $(id);
    openSh.hidden = false;
    document.querySelectorAll(".screen").forEach(function (s) { s.inert = true; s.setAttribute("aria-hidden", "true"); });
    var f = openSh.querySelector("h3");
    if (f) f.focus();
  }
  function closeSheet() {
    if (!openSh) return;
    openSh.hidden = true;
    openSh = null;
    document.querySelectorAll(".screen").forEach(function (s) { s.inert = false; s.removeAttribute("aria-hidden"); });
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  document.querySelectorAll(".sheet").forEach(function (sh) {
    sh.addEventListener("click", function (e) {
      if (e.target === sh || e.target.hasAttribute("data-close")) closeSheet();
    });
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeSheet(); });

  /* ---------- AI 拍照 ---------- */
  function loadImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("bad image")); };
      img.src = url;
    });
  }
  // 縮到長邊 1280，重新編碼成 JPEG（順便去掉 GPS 等拍攝資訊）
  function shrink(file) {
    return loadImage(file).then(function (img) {
      var max = 1280, w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, max / Math.max(w, h));
      var c = document.createElement("canvas");
      c.width = Math.round(w * k); c.height = Math.round(h * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      return { mime: "image/jpeg", data: c.toDataURL("image/jpeg", 0.85).split(",")[1] };
    });
  }

  function aiStatus(msg) { $("ai-status").hidden = !msg; $("ai-status").textContent = msg || ""; }

  function setField(id, val, unclear) {
    var el = $(id);
    if (val === null || val === undefined || val === "") return;
    el.value = typeof val === "number" ? String(clean(val)) : val;
    el.classList.add("is-ai");
    if (unclear) el.classList.add("is-unclear");
  }

  function okNum(v) { return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= MAX_G; }

  // 先檢查 AI 回傳是否完整，完整才清空表單套用；不完整就保留使用者原本填的
  function applyAI(d) {
    d = d || {};
    var unclear = Array.isArray(d.unclear_fields) ? d.unclear_fields : [];
    var src = d.per_serving, note = "", newBasis = "serving";
    function valid(o) { return o && ["protein", "fat", "carbs", "sugar"].every(function (k) { return okNum(o[k]); }); }
    if (!valid(src) && valid(d.per_100g)) {
      if (okNum(d.serving_size_g) && d.serving_size_g > 0) {
        var k = d.serving_size_g / 100;
        src = {};
        ["protein", "fat", "carbs", "sugar", "fiber", "sugar_alcohol"].forEach(function (key) {
          var v = d.per_100g[key];
          src[key] = okNum(v) ? clean(v * k) : null;
        });
        note = "AI 依每份 " + fmt(d.serving_size_g) + " 公克，從「每 100 公克」換算";
      } else {
        src = d.per_100g;
        newBasis = "100g";
        note = "這個標籤只有「每 100 公克」的數字，以每 100 公克計分";
      }
    }
    if (!valid(src)) { aiStatus("照片裡讀不到完整的營養標示，請手動輸入或再拍清楚一點"); return; }

    resetForm();
    setBasis(newBasis);
    setField("f-name", typeof d.product_name === "string" ? d.product_name.slice(0, 30) : null, false);
    ["protein", "fat", "carbs", "sugar"].forEach(function (key) { setField("f-" + key, src[key], unclear.indexOf(key) !== -1); });
    if (okNum(src.fiber)) setField("f-fiber", src.fiber, unclear.indexOf("fiber") !== -1);
    else setNoFiber(true);
    var extra = false;
    if (newBasis === "serving" && okNum(d.servings_per_package) && d.servings_per_package > 1 && d.servings_per_package <= 100) { setField("f-servings", d.servings_per_package, false); extra = true; }
    if (okNum(src.sugar_alcohol) && src.sugar_alcohol > 0) { setField("f-alcohol", src.sugar_alcohol, false); extra = true; }
    if (typeof d.ingredients === "string" && d.ingredients) { $("f-ingredients").value = d.ingredients.slice(0, 2000); extra = true; }
    if (d.good_fat === true) { $("f-goodfat").checked = true; $("f-goodfat").parentNode.classList.add("is-ai"); extra = true; }
    if (d.dairy === true) { $("f-dairy").checked = true; $("f-dairy").parentNode.classList.add("is-ai"); extra = true; }
    if (extra) $("more").open = true;
    aiNote = note;
    $("ai-banner").hidden = false;
    aiStatus("");
    refresh();
  }

  var aiBusy = false, aiSeq = 0;

  function setBusy(on) {
    aiBusy = on;
    document.body.classList.toggle("ai-busy", on);   // 小狐狸換成拿放大鏡
    $("btn-photo").disabled = on;
    $("form").inert = on;
    $("form").classList.toggle("busy", on);
    $("btn-history").disabled = on;
    refresh();
  }

  function runAI(files) {
    var list = Array.prototype.slice.call(files, 0, 2);
    if (!list.length) return;
    var seq = ++aiSeq, verAtStart = formVer;
    setBusy(true);
    aiStatus("AI 讀取中…大約 3～10 秒");
    var ctrl = window.AbortController ? new AbortController() : null;
    var killer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 45000);
    Promise.all(list.map(function (f) {
      return shrink(f).catch(function () { var e = new Error("decode"); e.decode = true; throw e; });
    })).then(function (images) {
      return fetch(CFG.aiEndpoint, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ v: 1, images: images }),
        signal: ctrl ? ctrl.signal : undefined
      });
    }).then(function (res) { return res.json(); }).then(function (out) {
      // 晚到的舊結果、或使用者已經離開輸入頁／改過表單，就不覆蓋
      if (seq !== aiSeq) return;
      if (!$("screen-input").classList.contains("active") || formVer !== verAtStart) { aiStatus("AI 讀完了，但你已經改過資料，所以沒有覆蓋"); return; }
      if (out && out.ok) applyAI(out.data);
      else if (out && out.error === "quota") aiStatus("今天的 AI 額度用完了，請先手動輸入");
      else if (out && out.error === "not_label") aiStatus("照片裡好像沒有營養標示，再拍清楚一點");
      else aiStatus("辨識失敗，請手動輸入或再試一次");
    }).catch(function (err) {
      if (seq !== aiSeq) return;
      if (err && err.decode) aiStatus("這張照片的格式讀不到。請改用相機直接拍，或先截圖再選截圖");
      else aiStatus("連線失敗，請手動輸入或再試一次");
    }).then(function () {
      clearTimeout(killer);
      if (seq !== aiSeq) return;
      setBusy(false);
    });
  }

  // 拍照：一次一張，順序不限（AI 自己分辨哪張是營養標示、哪張是成分表）→ 拍完問要不要再拍一張；相簿可一次選 2 張
  // LINE 內建瀏覽器會忽略 capture（只跳相簿），所以在 LINE 裡改用網頁自己開相機
  var firstShot = null, camStream = null;
  var liveCam = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) &&
    (isLine || /[?&]cam=1(&|$)/.test(location.search));
  function setFirstShot(f) {
    firstShot = f;
    $("photo-next").hidden = !f;
    $("photo-hint").hidden = !!f;
    $("btn-photo").textContent = f ? "📷 再拍一張" : "📷 拍標籤";
  }
  function gotShot(f) {
    if (!firstShot) { setFirstShot(f); return; }
    var pair = [firstShot, f]; setFirstShot(null); runAI(pair);
  }
  function openCam() {
    $("cam-tip").textContent = firstShot ? "拍另一面（營養標示或成分表）" : "對準營養標示或成分表";
    $("cam-err").hidden = true;
    $("cam-shot").disabled = true;
    $("cam").hidden = false;
    document.body.classList.add("cam-open");
    navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false
    }).then(function (s) {
      if ($("cam").hidden) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
      camStream = s;
      var v = $("cam-video");
      v.srcObject = s;
      var p = v.play(); if (p && p.catch) p.catch(function () {});
      $("cam-shot").disabled = false;
    }).catch(function () {
      $("cam-err").textContent = "相機打不開（可能沒有允許使用相機）。可以按「相簿」選照片，或從右上角選單改用手機瀏覽器開啟。";
      $("cam-err").hidden = false;
    });
  }
  function closeCam() {
    if (camStream) { camStream.getTracks().forEach(function (t) { t.stop(); }); camStream = null; }
    $("cam-video").srcObject = null;
    $("cam").hidden = true;
    document.body.classList.remove("cam-open");
  }
  if (CFG.aiEndpoint) {
    $("ai-box").hidden = false;
    $("btn-photo").addEventListener("click", function () {
      if (liveCam) openCam(); else $("photo-input").click();
    });
    $("btn-album").addEventListener("click", function () { $("album-input").click(); });
    $("photo-input").addEventListener("change", function () {
      var f = this.files && this.files[0];
      this.value = "";
      if (f) gotShot(f);
    });
    $("btn-photo-go").addEventListener("click", function () {
      if (!firstShot) return;
      var one = [firstShot]; setFirstShot(null); runAI(one);
    });
    $("album-input").addEventListener("change", function () {
      var fs = Array.prototype.slice.call(this.files || []);
      this.value = "";
      if (fs.length) { setFirstShot(null); runAI(fs); }
    });
    $("cam-shot").addEventListener("click", function () {
      var v = $("cam-video");
      if (!v.videoWidth) return;
      var c = document.createElement("canvas");
      c.width = v.videoWidth; c.height = v.videoHeight;
      c.getContext("2d").drawImage(v, 0, 0);
      $("cam-shot").disabled = true;
      c.toBlob(function (b) { closeCam(); if (b) gotShot(b); }, "image/jpeg", 0.92);
    });
    $("cam-cancel").addEventListener("click", closeCam);
    $("cam-album").addEventListener("click", function () { closeCam(); $("album-input").click(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("cam").hidden) closeCam(); });
  }

  /* ---------- 示範模式（?demo=1）：模擬 AI 讀到標籤＋成分表 ---------- */
  function demo() {
    applyAI({
      product_name: "無糖燕麥奶",
      per_serving: { protein: 3.5, fat: 4.2, carbs: 10.8, sugar: 3.1, fiber: 2.4, sugar_alcohol: null },
      per_100g: null, serving_size_g: 240, servings_per_package: 4,
      ingredients: "水、燕麥(12%)、芥花油、麥芽糊精、碳酸鈣、海鹽、蔗糖素、穩定劑(結蘭膠)",
      unclear_fields: ["fiber"]
    });
  }

  /* ---------- 綁定 ---------- */
  document.querySelectorAll("#form input, #form textarea").forEach(function (el) {
    el.addEventListener("input", function () { formVer++; el.classList.remove("is-ai", "is-unclear"); refresh(); });
  });
  $("t-nofiber").addEventListener("click", function () { formVer++; setNoFiber(!noFiber); });
  $("f-goodfat").addEventListener("change", refresh);
  $("f-dairy").addEventListener("change", refresh);

  $("btn-go").addEventListener("click", function () {
    var rec = {
      name: $("f-name").value.trim(),
      input: readInput(),
      ingredients: $("f-ingredients").value.trim(),
      aiNote: aiNote,
      basis: basis
    };
    var r = S.evaluate(rec.input);
    rec.saveFailed = !addHist(rec, r.stars);
    openResult(rec, true);
  });
  function goInput() { clearTimers(); animating = false; resetForm(); show("screen-input"); }
  $("btn-back").addEventListener("click", goInput);
  $("btn-again").addEventListener("click", goInput);
  $("btn-history").addEventListener("click", function () { renderHist(); show("screen-history"); });
  $("btn-hist-back").addEventListener("click", function () { show("screen-input"); });

  refresh();
  var dm = /[?&]demo=(\w+)/.exec(location.search);
  if (dm && dm[1] === "1") demo();
  // 測試用：只有每 100 公克的標籤
  if (dm && dm[1] === "100g") applyAI({ product_name: "海苔餅乾", per_serving: null, per_100g: { protein: 7.2, fat: 21, carbs: 64, sugar: 18, fiber: null }, serving_size_g: null, ingredients: "麵粉、分餾棕櫚仁油、砂糖、海苔" });

  // 只在正式網址（https）啟用離線快取，本機測試不快取，改了馬上看得到
  // 新版本整包快取好之後才換，換好時重新載入一次，避免新舊檔案混用
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    var hadController = !!navigator.serviceWorker.controller, reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (!hadController || reloaded) return;
      if (animating || aiBusy) return;   // 正在揭曉或辨識中就不打斷，下次開啟自然是新版
      reloaded = true;
      location.reload();
    });
    navigator.serviceWorker.register("sw.js").catch(function () {});
  }
})();
