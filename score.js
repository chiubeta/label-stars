/* 五個 5 法則計分規則（純邏輯，瀏覽器與 node 測試共用） */
(function (root) {
  "use strict";

  function r1(x) { return Math.round(x * 10) / 10; }
  function isNum(x) { return typeof x === "number" && isFinite(x); }

  // 只接受明確的數字；「<0.5」「<1」這類微量標示當 0；其他 <… 一律不收
  function parseNum(str, max) {
    var s = String(str == null ? "" : str).trim()
      .replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/[．。]/g, ".").replace(/[，]/g, ",").replace(/[＜]/g, "<").replace(/\s/g, "").replace(/(公克|克|g)$/i, "");
    if (!s) return NaN;
    if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(",", ".");   // 3,5 → 3.5（1,000 這種不收）
    var trace = false;
    if (s.charAt(0) === "<") { trace = true; s = s.slice(1); }
    if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return NaN;
    var n = Number(s);
    if (!Number.isFinite(n) || n < 0 || n > (max || 1000)) return NaN;
    if (trace) return n <= 1 ? 0 : NaN;
    return n;
  }

  var TIPS = {
    protein: "想多一顆星？搭配一顆茶葉蛋或一杯無糖豆漿，補上蛋白質",
    fiber: "搭配一份青菜或一份水果，補上膳食纖維",
    sugar: "找找看有沒有無糖或減糖的版本",
    fat: "挑烤的、蒸的版本，或搭配蔬菜一起吃",
    net: "搭配蛋白質和蔬菜一起吃，血糖會比較穩"
  };

  /*
   * input: { protein, fat, carbs, sugar, fiber (null＝未標示), sugarAlcohol?, servings?, goodFat?, dairy? }
   * 數字皆為「每份」公克數
   */
  function evaluate(input) {
    var p = input.protein, f = input.fat, c = input.carbs, s = input.sugar;
    var fiber = isNum(input.fiber) ? input.fiber : null;
    var alc = isNum(input.sugarAlcohol) ? input.sugarAlcohol : 0;
    var netRaw = Math.max(0, c - (fiber || 0) - alc);   // 保留原值，整包計算用
    var net = r1(netRaw);                                // 判斷用：取到小數一位

    var checks = [
      { key: "sugar", name: "糖", value: s, rule: "≤ 5g", pass: s <= 5, note: "" },
      { key: "fiber", name: "膳食纖維", value: fiber, rule: "≥ 5g", pass: fiber !== null && fiber >= 5, note: "" },
      { key: "protein", name: "蛋白質", value: p, rule: "≥ 5g", pass: p >= 5, note: "" },
      { key: "fat", name: "脂肪", value: f, rule: "≤ 5g", pass: f <= 5 || !!input.goodFat, note: (f > 5 && input.goodFat) ? "好脂肪例外" : "" },
      { key: "net", name: "淨碳水", value: net, rule: "個位數", pass: net < 10, note: "" }
    ];
    if (input.dairy && s > 5) checks[0].note = "含天然乳糖";

    var stars = checks.filter(function (k) { return k.pass; }).length;
    var verdict = stars >= 4 ? { level: "green", text: "好選擇" }
      : stars >= 2 ? { level: "yellow", text: "搭配著吃" }
      : { level: "red", text: "偶爾吃" };

    var warnings = [];
    if (s > c) warnings.push("糖不會比碳水化合物多，再對照一下標籤");
    if (fiber !== null && fiber > c) warnings.push("膳食纖維通常不會比碳水化合物多，再對照一下標籤");
    if (alc > c) warnings.push("糖醇不會比碳水化合物多，再對照一下標籤");
    else if (fiber !== null && alc > 0 && fiber + alc > c) warnings.push("膳食纖維加糖醇超過碳水化合物了，再對照一下標籤");

    var notes = [];
    if (input.dairy && s > 5) notes.push("乳製品本身就含天然乳糖，記得看成分表有沒有另外加糖");
    if (f > 5 && input.goodFat) notes.push("堅果、橄欖油這類好脂肪不扣星，但份量還是要留意");

    var pkg = null;
    var n = input.servings;
    if (isNum(n) && n > 1) {
      pkg = { servings: n, sugar: r1(s * n), net: r1(netRaw * n), fat: r1(f * n), protein: r1(p * n) };
    }

    var firstMiss = checks.filter(function (k) { return !k.pass; })[0];
    var tip = firstMiss ? TIPS[firstMiss.key] : "五顆星！可以收進你的好物清單了";

    return { checks: checks, stars: stars, net: net, verdict: verdict, warnings: warnings, notes: notes, pkg: pkg, tip: tip };
  }

  /* ---------- 成分表偵探 ---------- */
  // 依手冊「糖的其他名稱」與「甘味劑紅黃綠燈」整理；比對時長字優先，命中的字會被「吃掉」，避免短字重複算
  var TERMS = [
    // 甘味劑
    ["阿斯巴甜", "sweet-red"], ["糖精", "sweet-red"], ["醋磺內酯鉀", "sweet-red"], ["乙醯磺胺酸鉀", "sweet-red"],
    ["蔗糖素", "sweet-yellow"], ["麥芽糖醇", "sweet-yellow"], ["赤藻糖醇", "sweet-yellow"], ["木糖醇", "sweet-yellow"], ["山梨醇", "sweet-yellow"], ["山梨糖醇", "sweet-yellow"], ["糖醇", "sweet-yellow"],
    ["羅漢果", "sweet-green"], ["甜菊", "sweet-green"], ["龍舌蘭", "sweet-green"],
    // 反式脂肪疑慮（氫化）與加工油脂（分餾，不等於反式脂肪）
    ["部分氫化", "trans"], ["氫化", "trans"], ["分餾", "frac"],
    // 糖的別名（「龍舌蘭糖漿」等植物糖漿要寫完整，才不會被植物名稱蓋掉）
    ["龍舌蘭糖漿", "sugar"], ["龍舌蘭蜜", "sugar"], ["椰子花蜜", "sugar"], ["椰糖", "sugar"],
    ["高果糖玉米糖漿", "sugar"], ["玉米糖漿", "sugar"], ["麥芽糖漿", "sugar"], ["糙米糖漿", "sugar"], ["高粱糖漿", "sugar"], ["果糖糖漿", "sugar"], ["楓糖漿", "sugar"], ["轉化糖", "sugar"], ["糖漿", "sugar"],
    ["麥芽糊精", "sugar"], ["麥芽糖", "sugar"], ["葡萄糖", "sugar"], ["果糖", "sugar"], ["木糖", "sugar"], ["乳糖", "sugar"], ["蔗糖", "sugar"],
    ["砂糖", "sugar"], ["二砂", "sugar"], ["冰糖", "sugar"], ["紅糖", "sugar"], ["黑糖", "sugar"], ["粗糖", "sugar"], ["糖蜜", "sugar"], ["蜂蜜", "sugar"],
    ["甘蔗汁", "sugar"], ["濃縮果汁", "sugar"], ["果汁濃縮", "sugar"]
  ].sort(function (a, b) { return b[0].length - a[0].length; });

  // 這些字裡雖然有「糖」，但不是糖
  var EXCLUDE = ["難消化性麥芽糊精", "抗性麥芽糊精", "葡萄糖酸", "無糖", "低糖", "減糖"];   // 前兩個是膳食纖維
  // 緊接在詞前面的否定語：「無氫化」「不含蔗糖」「未添加砂糖」
  var NEGATION = /(無|不含|非|未|未添加|無添加|不添加|零)$/;
  // 一項成分若有多種命中，顯示時用最需要注意的那種上色
  var PRIORITY = ["trans", "sugar", "sweet-red", "sweet-yellow", "sweet-green", "frac"];

  function findHits(item) {
    var t = item;
    EXCLUDE.forEach(function (x) { t = t.split(x).join(new Array(x.length + 1).join("＿")); });
    var hits = [];
    TERMS.forEach(function (term) {
      var w = term[0], i = t.indexOf(w);
      while (i !== -1) {
        var negated = NEGATION.test(t.slice(Math.max(0, i - 3), i));
        if (!negated) hits.push({ type: term[1], term: w, at: i });
        t = t.slice(0, i) + new Array(w.length + 1).join("＿") + t.slice(i + w.length);
        i = t.indexOf(w);
      }
    });
    hits.sort(function (a, b) { return a.at - b.at; });
    return hits.map(function (h) { return { type: h.type, term: h.term }; });
  }

  function classify(item) {
    var hits = findHits(item);
    var main = null;
    PRIORITY.some(function (p) { return hits.some(function (h) { if (h.type === p) { main = h; return true; } return false; }); });
    return { type: main ? main.type : null, term: main ? main.term : "", hits: hits };
  }

  // 以頓號、逗號、分號切開，括號內不切（複方成分的子成分仍會被掃描）
  function splitIngredients(text) {
    var out = [], buf = "", depth = 0;
    var open = "(（[【", close = ")）]】", seps = "、，,;；\n";
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (open.indexOf(ch) !== -1) depth++;
      if (close.indexOf(ch) !== -1) depth = Math.max(0, depth - 1);
      if (depth === 0 && seps.indexOf(ch) !== -1) {
        if (buf.trim()) out.push(buf.trim());
        buf = "";
      } else buf += ch;
    }
    if (buf.trim()) out.push(buf.trim());
    return out.map(function (x) { return x.replace(/^(成分|原料|內容物)[:：]\s*/, ""); }).filter(Boolean);
  }

  function uniq(arr) { return arr.filter(function (x, i) { return arr.indexOf(x) === i; }); }

  function scanIngredients(text) {
    var items = splitIngredients(text || "").map(function (x) {
      var c = classify(x);
      return { text: x, type: c.type, term: c.term, hits: c.hits };
    });
    var all = [];
    items.forEach(function (it) { all = all.concat(it.hits); });
    function terms(pred) { return uniq(all.filter(pred).map(function (h) { return h.term; })); }
    var sweetTerms = terms(function (h) { return h.type.indexOf("sweet") === 0; });
    return {
      items: items,
      count: items.length,
      first: items.length ? items[0].text : "",
      sugars: terms(function (h) { return h.type === "sugar"; }),
      sweeteners: sweetTerms.map(function (term) {
        var h = all.filter(function (x) { return x.term === term; })[0];
        return { term: term, light: h.type.slice(6) };
      }),
      trans: terms(function (h) { return h.type === "trans"; }),
      frac: terms(function (h) { return h.type === "frac"; })
    };
  }

  var api = { evaluate: evaluate, parseNum: parseNum, scanIngredients: scanIngredients, splitIngredients: splitIngredients, TERMS: TERMS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.LabelScore = api;
})(this);
