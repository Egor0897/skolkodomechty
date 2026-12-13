/* ПРЯМОЙ ЭФИР: курсы валют и цены криптовалют.
   • Валюты — официальный курс Банка России на сегодня (файл с сайта cbr-xml-daily.ru,
     который каждый день переписывает данные ЦБ в удобный для программ вид).
   • Криптовалюты — биржа Binance: сначала загружаем цены один раз,
     потом открываем WebSocket — постоянное соединение, по которому биржа
     сама присылает новую цену каждую секунду.
   • Если биржа недоступна, раз в минуту берём цены с CoinGecko.
   Другие файлы подписываются на обновления: Live.on(функция). */

var Live = (function () {
  "use strict";

  /* 20 самых крупных криптовалют по рыночной капитализации (CoinGecko, ноябрь 2026).
     Стейблкоины, кроме самого популярного USDT, и токены фондов не берём.
     Символ на бирже, тикер, название, id на CoinGecko, цвет значка[, 1 — цену переворачиваем]. */
  var COINS = [
    ["BTCUSDT", "BTC", "Bitcoin", "bitcoin", "#F7A93B"],
    ["ETHUSDT", "ETH", "Ethereum", "ethereum", "#A8B5FF"],
    ["USDCUSDT", "USDT", "Tether, стейблкоин", "tether", "#7FD8A9", 1],   // пары USDT/USD на бирже нет: 1 / (USDC в USDT)
    ["BNBUSDT", "BNB", "BNB", "binancecoin", "#F3D46B"],
    ["XRPUSDT", "XRP", "XRP", "ripple", "#D7E2DD"],
    ["SOLUSDT", "SOL", "Solana", "solana", "#C48CFF"],
    ["TRXUSDT", "TRX", "TRON", "tron", "#FF9C9C"],
    ["HYPEUSDT", "HYPE", "Hyperliquid", "hyperliquid", "#9FF0D6"],
    ["ZECUSDT", "ZEC", "Zcash", "zcash", "#F2C46D"],
    ["DOGEUSDT", "DOGE", "Dogecoin", "dogecoin", "#E6C97A"],
    ["LINKUSDT", "LINK", "Chainlink", "chainlink", "#8FB2FF"],
    ["ADAUSDT", "ADA", "Cardano", "cardano", "#9CC3FF"],
    ["XLMUSDT", "XLM", "Stellar", "stellar", "#E0E6E3"],
    ["BCHUSDT", "BCH", "Bitcoin Cash", "bitcoin-cash", "#A6E3A1"],
    ["NEARUSDT", "NEAR", "NEAR Protocol", "near", "#CFE8DD"],
    ["LTCUSDT", "LTC", "Litecoin", "litecoin", "#C9D3E0"],
    ["AVAXUSDT", "AVAX", "Avalanche", "avalanche-2", "#FFB4B4"],
    ["UNIUSDT", "UNI", "Uniswap", "uniswap", "#FFA6D5"],
    ["GRAMUSDT", "GRAM", "Gram, бывший Toncoin", "the-open-network", "#5CC4FF"],
    ["SUIUSDT", "SUI", "Sui", "sui", "#8FD3FF"],
  ];
  var TICKER = ["BTCUSDT", "ETHUSDT", "GRAMUSDT", "SOLUSDT"];   // монеты в строке курсов вверху
  var INV = {};   // символы, цену которых нужно перевернуть (USDT)
  COINS.forEach(function (c) { if (c[5]) INV[c[0]] = true; });
  // цена и изменение за сутки из данных биржи (для USDT — перевёрнутые)
  function fromPair(sym, close, open) {
    if (INV[sym]) { close = 1 / close; open = open ? 1 / open : 0; }
    return [close, open ? (close - open) / open * 100 : 0];
  }
  var FIAT = [["USD", "Доллар США"], ["EUR", "Евро"], ["CNY", "Китайский юань"], ["GBP", "Фунт стерлингов"],
              ["TRY", "Турецкая лира"], ["KZT", "Казахстанский тенге"], ["BYN", "Белорусский рубль"], ["AED", "Дирхам ОАЭ"]];

  var CBR = "https://www.cbr-xml-daily.ru/daily_json.js";
  var REST = "https://data-api.binance.vision/api/v3/";
  var WS = "wss://data-stream.binance.vision/stream?streams=";
  var GECKO = "https://api.coingecko.com/api/v3/simple/price?vs_currencies=usd&include_24hr_change=true&ids=";

  var state = {
    fiat: null,        // { USD: {rate, prev, nominal}, ... } — рублей за 1 единицу
    fiatDate: null, fiatFailed: false,
    coins: {},         // { BTCUSDT: {price, change, dir} }
    spark: {},         // { BTCUSDT: [цены за последние 24 часа] }
    mode: "wait",      // wait — загрузка, live — эфир, slow — обновление раз в минуту, off — нет связи
    updated: null,
  };
  var listeners = [], ws = null, wsFails = 0, pollTimer = null, started = false, pending = false, gaveUp = false, watchdog = null;

  function emit() {   // объединяем частые обновления в одно перерисовывание за кадр
    if (pending) return;
    pending = true;
    (window.requestAnimationFrame || setTimeout)(function () {
      pending = false;
      listeners.forEach(function (fn) { try { fn(state); } catch (e) { /* ошибка одного не мешает другим */ } });
    });
  }
  function getJSON(url) {
    var controller = new AbortController();
    var timeout = setTimeout(function () { controller.abort(); }, 10000);
    return fetch(url, { cache: "no-store", signal: controller.signal }).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    }).finally(function () { clearTimeout(timeout); });
  }
  function setCoin(sym, price, change) {
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(change)) return;
    var old = state.coins[sym];
    state.coins[sym] = { price: price, change: change, dir: old ? (price > old.price ? 1 : price < old.price ? -1 : old.dir) : 0 };
    var sp = state.spark[sym];
    if (sp && sp.length) sp[sp.length - 1] = price;   // последняя точка графика — текущая цена
  }

  /* ---------- валюты ЦБ (запоминаем на 30 минут, чтобы не скачивать на каждой странице) ---------- */
  function loadFiat() {
    var KEY = "sdm-cbr";
    try {
      var c = JSON.parse(sessionStorage.getItem(KEY) || "null");
      if (c && Date.now() - c.t < 30 * 60 * 1000) { applyFiat(c.d); return; }
    } catch (e) {}
    getJSON(CBR).then(function (d) {
      applyFiat(d);
      try { sessionStorage.setItem(KEY, JSON.stringify({ t: Date.now(), d: d })); } catch (e) {}
    }).catch(function () {
      state.fiatFailed = true;
      emit();
    });
  }
  function applyFiat(d) {
    var out = { RUB: { rate: 1, prev: 1, nominal: 1 } };
    Object.keys(d.Valute || {}).forEach(function (k) {
      var v = d.Valute[k];
      if (!(v.Value > 0 && v.Nominal > 0)) return;
      out[k] = { rate: v.Value / v.Nominal, prev: v.Previous > 0 ? v.Previous / v.Nominal : null, nominal: v.Nominal };
    });
    if (!out.USD && !out.CNY) throw new Error("Нет курсов");
    state.fiatFailed = false;
    state.fiat = out;
    state.fiatDate = d.Date ? new Date(d.Date) : null;
    emit();
  }

  /* ---------- криптовалюты ---------- */
  function symbolsParam() {
    return encodeURIComponent(JSON.stringify(COINS.map(function (c) { return c[0]; })));
  }
  function loadRest() {
    return getJSON(REST + "ticker/24hr?symbols=" + symbolsParam()).then(function (arr) {
      if (!Array.isArray(arr) || !arr.length) throw new Error("Нет котировок");
      arr.forEach(function (t) { var v = fromPair(t.symbol, +t.lastPrice, +t.openPrice); setCoin(t.symbol, v[0], v[1]); });
      state.updated = new Date();
      emit();
    });
  }
  function loadGecko() {
    return getJSON(GECKO + COINS.map(function (c) { return c[3]; }).join(",")).then(function (d) {
      if (!COINS.some(function (c) { return d[c[3]] && d[c[3]].usd > 0; })) throw new Error("Нет котировок");
      COINS.forEach(function (c) { var x = d[c[3]]; if (x && x.usd) setCoin(c[0], x.usd, x.usd_24h_change || 0); });
      state.updated = new Date();
      if (state.mode !== "live") state.mode = "slow";
      emit();
    });
  }
  var sparkLoaded = false, wantSpark = false;
  function loadSpark() {   // 24 часовые свечи на каждую монету → маленький график
    wantSpark = true;
    if (sparkLoaded || !Object.keys(state.coins).length) return;
    sparkLoaded = true;
    COINS.forEach(function (c) {
      getJSON(REST + "klines?symbol=" + c[0] + "&interval=1h&limit=24").then(function (k) {
        state.spark[c[0]] = k.map(function (x) { return INV[c[0]] ? 1 / +x[4] : +x[4]; });
        if (state.coins[c[0]]) state.spark[c[0]][state.spark[c[0]].length - 1] = state.coins[c[0]].price;
        emit();
      }).catch(function () {});
    });
  }
  function connect() {
    if (ws || document.hidden || gaveUp) return;
    var url = WS + COINS.map(function (c) { return c[0].toLowerCase() + "@miniTicker"; }).join("/");
    try { ws = new WebSocket(url); } catch (e) { return fallback(); }
    // если за 12 секунд биржа не прислала ни одной цены — переходим на обновление раз в минуту
    clearTimeout(watchdog);
    watchdog = setTimeout(function () { if (state.mode !== "live") fallback(); }, 12000);
    ws.onmessage = function (ev) {
      var m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      var d = m && (m.data || m);
      if (!d || !d.s) return;
      var v = fromPair(d.s, +d.c, +d.o);
      setCoin(d.s, v[0], v[1]);   // цена и изменение за 24 часа
      state.mode = "live";
      if (wantSpark && !sparkLoaded) loadSpark();
      state.updated = new Date();
      wsFails = 0;
      emit();
    };
    ws.onclose = function () {
      ws = null;
      if (document.hidden || gaveUp) return;
      state.mode = state.updated ? "slow" : "wait"; emit();
      wsFails++;
      if (wsFails >= 3) return fallback();
      setTimeout(connect, 2000 * wsFails);   // пробуем переподключиться
    };
    ws.onerror = function () { try { ws.close(); } catch (e) {} };
  }
  function fallback() {   // без WebSocket: обновляем раз в минуту
    gaveUp = true;
    clearTimeout(watchdog);
    if (ws) { var w = ws; ws = null; w.onclose = null; try { w.close(); } catch (e) {} }
    if (pollTimer) return;
    if (state.mode === "live") state.mode = "slow";
    emit();
    pollTimer = setInterval(function () {
      if (!document.hidden) refreshCoins();
    }, 60000);
  }
  var loading = null;
  function refreshCoins() {
    if (loading) return loading;
    loading = loadRest().catch(loadGecko).then(function () {
      if (state.mode !== "live") state.mode = "slow";
      if (wantSpark) loadSpark();
    }).catch(function () {
      if (state.mode !== "live") state.mode = "off";
    }).finally(function () {
      loading = null;
      emit();
    });
    return loading;
  }
  function retry() {
    if (state.fiatFailed) { state.fiatFailed = false; loadFiat(); }
    if (state.mode === "off") { state.mode = "wait"; refreshCoins(); }
    emit();
  }
  window.addEventListener("online", function () { if (started) retry(); });

  // когда вкладка скрыта, отключаемся — не тратим интернет и батарею
  document.addEventListener("visibilitychange", function () {
    if (!started) return;
    if (document.hidden) { clearTimeout(watchdog); if (ws) { var w = ws; ws = null; w.onclose = null; w.close(); } }
    else { loadFiat(); refreshCoins(); connect(); }
  });

  function start(opts) {
    if (started) {          // курсы уже идут (переход между вкладками без перезагрузки)
      if (opts && opts.spark) loadSpark();
      return;
    }
    started = true;
    loadFiat();
    wantSpark = !!(opts && opts.spark);
    refreshCoins();
    setInterval(function () { if (!document.hidden) loadFiat(); }, 30 * 60 * 1000);
    if (typeof WebSocket !== "undefined") connect(); else fallback();
  }

  /* ---------- оформление чисел ---------- */
  var NB = " ";
  function fmt(v, d) {
    return new Intl.NumberFormat("ru-RU", { minimumFractionDigits: d, maximumFractionDigits: d }).format(v).replace(/\s/g, NB);
  }
  function usd(v) { return "$" + fmt(v, v >= 1000 ? 0 : v >= 1 ? 2 : 4); }
  function rubles(v) { return fmt(v, v >= 1000 ? 0 : 2) + NB + "₽"; }
  function change(v) { return (v > 0 ? "▲" + NB : v < 0 ? "▼" + NB : "") + fmt(Math.abs(v), Math.abs(v) < 10 ? 2 : 1) + NB + "%"; }
  function cls(v) { return v > 0 ? "up" : v < 0 ? "down" : ""; }
  function usdRub() { return state.fiat && state.fiat.USD ? state.fiat.USD.rate : null; }
  function statusText() {
    return { wait: "загрузка…", live: "в эфире", slow: "раз в минуту", off: "нет связи" }[state.mode];
  }
  function statusHTML() {
    return '<span class="live ' + (state.mode === "live" ? "on" : state.mode === "slow" ? "slow" : "") + '" data-live-status><i></i>' + statusText() + "</span>";
  }

  /* ---------- строка курсов вверху каждой страницы ---------- */
  function paintTicker() {
    var box = document.getElementById("ticker-items");
    if (!box) return;
    var parts = [state.mode === "off" && state.fiat ? '<span class="live"><i></i>курсы ЦБ</span>' : statusHTML()];
    ["USD", "EUR", "CNY"].forEach(function (k) {
      var f = state.fiat && state.fiat[k];
      if (!f && (state.fiat || state.fiatFailed)) return;
      parts.push('<span class="t-item"><b>' + k + "</b><span>" + (f ? fmt(f.rate, 2) + NB + "₽" : "…") + "</span>" +
        (f && f.prev ? '<span class="t-ch ' + cls(f.rate - f.prev) + '">' + change((f.rate - f.prev) / f.prev * 100) + "</span>" : "") + "</span>");
    });
    COINS.filter(function (c) { return TICKER.indexOf(c[0]) >= 0; }).forEach(function (c) {
      var x = state.coins[c[0]];
      if (state.mode === "off" || (!x && state.updated)) return;
      parts.push('<span class="t-item"><b>' + c[1] + '</b><span class="' + (x && x.dir > 0 ? "flash-up" : x && x.dir < 0 ? "flash-down" : "") + '">' + (x ? usd(x.price) : "…") + "</span>" +
        (x ? '<span class="t-ch ' + cls(x.change) + '">' + change(x.change) + "</span>" : "") + "</span>");
    });
    if (parts.length === 1 && state.mode === "off") parts.push("<span>Курсы временно недоступны</span>");
    box.innerHTML = parts.join("");
  }
  listeners.push(paintTicker);

  return {
    COINS: COINS, FIAT: FIAT, state: state, start: start, retry: retry,
    on: function (fn) { listeners.push(fn); },
    off: function (fn) { listeners = listeners.filter(function (f) { return f !== fn; }); },
    fmt: fmt, usd: usd, rubles: rubles, change: change, cls: cls, usdRub: usdRub, statusHTML: statusHTML,
  };
})();
