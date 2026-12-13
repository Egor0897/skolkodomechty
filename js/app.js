/* ЛОГИКА СТРАНИЦ: формы, пересчёт на лету, графики и подсказки.
   Каждая HTML-страница сообщает, кто она, атрибутом <body data-page="...">.
   Этот файл рисует для неё форму и результаты, а считает всё через Finance (js/finance.js).

   Введённые числа сохраняются в памяти браузера (localStorage), поэтому:
   • после перезагрузки страницы они не пропадают;
   • цель с главной страницы используется на страницах «Кредит», «Мелкие траты» и «Бюджет». */

(function () {
  "use strict";
  var F = Finance;

  /* ---------------------------------------------------------------- вывод чисел по-русски */
  var NB = " "; // неразрывный пробел: «64 996 ₽» не разорвётся на две строки
  var MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
  function group(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, NB); }
  function rub(kop) {          // копейки → «64 996 ₽»
    var k = Math.round(kop), r = Math.floor((Math.abs(k) + 50) / 100);
    if (k && !r) return rub2(k) + NB + "₽";
    return (k < 0 && r ? "−" : "") + group(r) + NB + "₽";
  }
  function rub2(kop) {         // копейки → «64 996,18»
    var k = Math.round(kop), a = Math.abs(k);
    return (k < 0 ? "−" : "") + group(Math.floor(a / 100)) + "," + String(a % 100).padStart(2, "0");
  }
  function num(v, d) {
    d = d || 0;
    return new Intl.NumberFormat("ru-RU", { minimumFractionDigits: d, maximumFractionDigits: d }).format(v).replace(/\s/g, NB);
  }
  function shortRub(v) {       // подписи оси: 20 000 → «20 тыс.»
    if (v >= 1e15) return v.toExponential(1).replace(".0e", "e").replace("e+", "e").replace(".", ",");
    var units = [[1e12, "трлн"], [1e9, "млрд"], [1e6, "млн"], [1e3, "тыс."]];
    for (var i = 0; i < units.length; i++) {
      if (v >= units[i][0]) return fv(+(v / units[i][0]).toFixed(2)) + NB + units[i][1];
    }
    return fv(+v.toFixed(3));
  }
  function plural(n, one, few, many) {   // 1 год, 2 года, 5 лет
    var a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b === 1) return one;
    if (b > 1 && b < 5) return few;
    return many;
  }
  function monthLabel(n) {     // через n месяцев от сегодня → «июль 2028»
    var d = new Date(), idx = d.getMonth() + n;
    return MONTHS[idx % 12] + " " + (d.getFullYear() + Math.floor(idx / 12));
  }
  function monthsText(m) { return m === null ? "больше 50 лет" : m === 0 ? "уже хватает" : m + NB + "мес."; }
  function esc(s) {            // защита: текст пользователя не превратится в HTML-код
    return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }
  function fv(v) { return typeof v === "number" ? String(v).replace(".", ",") : String(v); }
  function pct(v) { return Math.max(0, Math.min(100, v)).toFixed(2) + "%"; }

  /* ---------------------------------------------------------------- данные (примеры по умолчанию) */
  var DEFAULTS = {
    goal: { name: "Ноутбук", price: 60000, start: 0, monthly: 3000, rate: 10, inflation: 4, target: 12 },
    credit: { amount: 60000, months: 12, rate: 20, extra: 0, lender: "bank" },
    expenses: {
      rows: [
        { name: "Перекус в школе", price: 120, times: 5, period: "week" },
        { name: "Напиток по дороге", price: 90, times: 3, period: "week" },
        { name: "Подписка на музыку", price: 199, times: 1, period: "month" },
        { name: "Покупки в играх", price: 300, times: 1, period: "month" },
        { name: "", price: "", times: "", period: "week" },
        { name: "", price: "", times: "", period: "week" },
      ],
      cut: 50,
    },
    deposits: {
      amount: 50000, months: 12, offers: [
        { name: "Вклад 1", rate: 10, cap: "monthly" },
        { name: "Вклад 2", rate: 10.5, cap: "end" },
        { name: "Вклад 3", rate: 9.8, cap: "monthly" },
      ],
    },
    budget: { pocket: 3000, job: 2000, other: 0, needs: 2000, wants: 2000, savings: 1000 },
    tax: { free: 160000 },     // проценты по вкладам без налога за год: 1 млн ₽ × макс. ключевая ставка (2026 — 16 %)
    inflation: { price: 60000, inflation: 4, years: 10 },
    rates: { amount: null },   // null — взять цену цели со страницы «Накопления»
    goals: {
      draft: { name: "", price: "", saved: "", monthly: "" },
      list: [], examples: [], examplesSeparated: true,
    },
    quiz: { i: 0, answers: [], best: 0 },
  };
  var KEY = "skolko-do-mechty-v1";
  var S = JSON.parse(JSON.stringify(DEFAULTS));
  var storageFailed = false;
  try {
    var saved = JSON.parse(localStorage.getItem(KEY) || "null");
    if (saved && typeof saved === "object") {
      Object.keys(DEFAULTS).forEach(function (k) {
        if (saved[k]) Object.assign(S[k], saved[k]);
      });
      // Старые примеры оставляем доступными, но не суммируем с реальными взносами.
      if (saved.goals && !saved.goals.examplesSeparated) {
        var examples = [["Наушники",8000,2500,1500], ["Велосипед",25000,4000,2000]];
        S.goals.examples = [];
        S.goals.list = S.goals.list.filter(function (item, index) {
          if (index < 2 && examples.some(function (row) {
            return item.name === row[0] && item.price === row[1] && item.saved === row[2] && item.monthly === row[3];
          })) {
            S.goals.examples.push(item);
            return false;
          }
          return true;
        });
      }
    }
  } catch (e) { storageFailed = true; }

  function storageNotice() {
    var notice = document.getElementById("storage-notice");
    if (!storageFailed || notice) return;
    notice = document.createElement("p");
    notice.id = "storage-notice";
    notice.className = "wrap alert";
    notice.setAttribute("role", "alert");
    notice.textContent = "Не удалось открыть хранилище браузера. Изменения доступны только до закрытия страницы. Проверьте разрешение на сохранение данных.";
    document.querySelector("header").after(notice);
  }
  function save() {
    if (storageFailed) return;
    try { localStorage.setItem(KEY, JSON.stringify(S)); }
    catch (e) { storageFailed = true; storageNotice(); }
  }

  function clearError(input) {
    var message = document.getElementById(input.id + "-error");
    if (message) message.remove();
    input.removeAttribute("aria-invalid");
    input.removeAttribute("aria-describedby");
  }
  function invalid(input, errors, message) {
    clearError(input);
    var note = document.createElement("span");
    note.id = input.id + "-error";
    note.className = "field-error";
    note.textContent = message;
    note.setAttribute("role", "alert");
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-describedby", note.id);
    var holder = input.closest(".exp-row, .g-act") || input.closest(".field");
    holder.appendChild(note);
    errors.push(message);
    return 0;
  }
  function readNumber(input, lo, hi, integer, errors, optional) {
    var t = input.value.trim().replace(/[\s\u00a0]/g, "").replace(",", ".");
    if (!t && optional) return 0;
    if (!t) return invalid(input, errors, "Введите число.");
    if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(t)) return invalid(input, errors, "Введите число, например 100.");
    var n = Number(t);
    if (n < lo || n > hi) return invalid(input, errors, "Допустимо от " + fv(lo) + " до " + group(hi) + ".");
    if (integer && !Number.isInteger(n)) return invalid(input, errors, "Введите целое число.");
    var digits = /^(rate\d*|inflation)$/.test(input.name) ? 4 : 2;
    if (!integer && (t.split(".")[1] || "").length > digits) {
      return invalid(input, errors, "После запятой допускается до " + digits + " знаков.");
    }
    return n;
  }

  /* ---------------------------------------------------------------- элементы форм */
  function numField(page, name, label, value, unit, wide) {
    var id = page + "-" + name;
    return '<label class="field' + (wide ? " wide" : "") + '" for="' + id + '"><span class="label">' + label + "</span>" +
      '<span class="input"><input id="' + id + '" name="' + name + '" type="text" inputmode="decimal" autocomplete="off" value="' + esc(fv(value)) + '">' +
      (unit ? '<span class="unit">' + unit + "</span>" : "") + "</span></label>";
  }
  function textField(page, name, label, value, wide) {
    var id = page + "-" + name;
    return '<label class="field' + (wide ? " wide" : "") + '" for="' + id + '"><span class="label">' + label + "</span>" +
      '<span class="input"><input id="' + id + '" name="' + name + '" type="text" maxlength="40" autocomplete="off" value="' + esc(value) + '"></span></label>';
  }
  function errorsBox(errs) {
    return errs.length ? '<div class="alert" role="alert">' + errs.map(function (e) { return "<p>" + esc(e) + "</p>"; }).join("") + "</div>" : "";
  }
  function val(form, name) { return form.elements[name] ? form.elements[name].value : ""; }
  function goalCtx() { return Object.assign({}, S.goal, { name: S.goal.name || "цель" }); }
  function bar(label, value, max, muted) {
    var w = pct(value / max * 100);
    return '<div class="bar-row"><span class="bar-label">' + label + '</span><span class="bar-track"><span class="bar' + (muted ? " muted" : "") +
      '" style="width:' + w + '"></span><span class="bar-val" style="left:' + w + '">' + rub(value) + "</span></span></div>";
  }

  /* ---------------------------------------------------------------- предложения Сбера
     Ставки банки меняют часто, поэтому здесь нет чисел — только продукты и ссылки
     на официальный сайт. Кнопка «Сравнить» переносит вклад в форму слева. */
  var OUT = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3h7v7M13 3 4 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var SBER_FINE = '<p class="fine">Подборка для учебного проекта: не реклама и не предложение заключить договор. Проект SDM не связан с ПАО Сбербанк ' +
    "(генеральная лицензия Банка России №" + NB + "1481). Актуальные ставки и условия — только на сайте банка.</p>";
  var SBER = {
    deposits: [
      { name: "СберВклад", url: "https://www.sberbank.ru/promo/vkl",
        text: "Вклад на выбранный срок. В приложении СберБанк Онлайн ставка выше, чем в отделении." },
      { name: "Вклад «Лучший %»", url: "https://www.sberbank.ru/ru/person/contributions/deposits",
        text: "Самая высокая ставка — если общий остаток на счетах и вкладах в Сбере не ниже порога, который назначает банк." },
      { name: "Вклад «Ключевой»", url: "https://www.sberbank.ru/ru/person/contributions/deposits",
        text: "Ставка привязана к ключевой ставке Банка России и меняется вслед за ней." },
    ],
    credit: [
      { name: "Кредитная СберКарта", url: "https://www.sberbank.ru/ru/person/bank_cards/credit_cards",
        text: "Беспроцентный период действует на покупки. На снятие наличных и переводы он обычно не распространяется, и за них берут комиссию." },
      { name: "Кредит наличными", url: "https://www.sberbank.ru/ru/person/credits/money",
        text: "Деньги на любые цели с одинаковыми ежемесячными платежами. Перед оформлением сравните ПСК с предложениями других банков." },
    ],
  };
  function sberHTML(kind) {
    var rows = SBER[kind].map(function (o, i) {
      return '<div class="o-row"><div><p class="o-name">' + o.name + (o.tag ? "<small>" + o.tag + "</small>" : "") + '</p><p class="o-text">' + o.text + "</p></div>" +
        '<div class="o-actions">' + (kind === "deposits" ? '<button type="button" class="btn" data-fill="' + i + '">Сравнить</button>' : "") +
        '<a class="btn primary" href="' + o.url + '" target="_blank" rel="noopener noreferrer">На сайт Сбера' + OUT + "</a></div></div>";
    }).join("");
    var intro = kind === "deposits"
      ? "Кнопка «Сравнить» подставит название в третью строку. Ставку и порядок выплаты процентов проверьте на сайте банка и укажите в форме."
      : "Для оформления кредита нужно быть совершеннолетним. Сверьте полную стоимость кредита и условия льготного периода на сайте банка.";
    return '<div class="card"><div class="card-head"><h2 class="card-title">Предложения Сбера</h2></div><p class="hint" style="margin-bottom:14px">' + intro + "</p>" +
      '<div class="offers-list">' + rows + "</div>" + SBER_FINE + "</div>";
  }

  /* ---------------------------------------------------------------- налоги (только «Кредит» и «Вклады»)
     НДФЛ считает js/finance.js; здесь — понятное объяснение для страниц. */
  function taxFreeText() { return rub(F.TAX.free) + " в год"; }
  // С какой суммы на вкладе проценты за год станут больше необлагаемой суммы — тогда налог появится сам
  function taxStart(rate, cap, months) {
    if (!(rate > 0)) return 0;
    var i = rate / 1200;
    var share = rate / 100 * months / 12;
    if (cap === "monthly") {
      var years = Math.floor(months / 12);
      var full = years ? Math.pow(1 + i, (years - 1) * 12) * Math.expm1(12 * Math.log1p(i)) : 0;
      var tail = Math.pow(1 + i, years * 12) * Math.expm1((months % 12) * Math.log1p(i));
      share = Math.max(full, tail);
    }
    return Math.floor(F.TAX.free / share / 100) * 100;
  }
  var TAX_LAW = "НДФЛ с процентов по вкладам (ст." + NB + "214.2 НК РФ). Банк налог не удерживает: налоговая присылает уведомление, заплатить нужно до 1 декабря следующего года.";
  function r2(v) { return String(Math.round(v * 100) / 100).replace(".", ","); }   // 9,33 · 14 · 0

  /* БЛОК «НАЛОГ» — один и тот же на всех вкладках и пересчитывается при каждом изменении суммы.
     Сумма ниже порога → «налога нет»: пишем, с какой суммы начинается налог, и рисуем полоску «сколько до порога».
     Сумма выше порога → «налог посчитан»: до налога → налог → итого. */
  function taxBox(o) {
    var html = '<div class="card tax-box"><div class="card-head"><h2 class="card-title">' + o.title + '</h2><span class="chip ' + (o.on ? "tax" : "ok") + '">' +
      (o.chip || (o.on ? "налог посчитан" : "налога нет")) + "</span></div>";
    if (o.on) {
      html += '<div class="plan-row"><div><span>' + o.before[0] + "</span><strong>" + o.before[1] + "</strong></div>" +
        "<div><span>" + o.tax[0] + '</span><strong class="minus">' + (o.sign || "−") + NB + o.tax[1] + "</strong></div>" +
        "<div><span>" + o.total[0] + '</span><strong class="accent">' + o.total[1] + "</strong></div></div>";
    } else {
      html += '<p class="note">' + o.start + "</p>";
      if (o.meter && o.meter.need > 0) {
        var p = Math.min(100, Math.max(0, o.meter.have / o.meter.need * 100));
        html += '<div class="btrack tax-meter" role="img" aria-label="До порога налога: ' + num(p) + ' %"><span class="bfill" style="width:' + p.toFixed(1) + '%"></span></div>' +
          '<p class="hint">' + o.meter.text + ", это " + num(p) + NB + "% от порога налога.</p>";
      }
    }
    return html + (o.note ? '<p class="note" style="margin-top:10px">' + o.note + "</p>" : "") + (o.extra || "") +
      (o.fine ? '<p class="hint" style="margin-top:8px">' + o.fine + "</p>" : "") + "</div>";
  }
  /* ================================================================ СТРАНИЦЫ
     У каждой страницы три функции:
       form()    — рисует поля формы;
       read()    — читает введённые числа в память;
       results() — считает и возвращает HTML с результатами. */
  var PAGES = {};

  // Подробные строки нужны только после раскрытия таблицы.
  var monthlyResult = null;
  function showMonths() {
    var body = box.querySelector("#months-body");
    if (!body || !monthlyResult || body.children.length) return;
    body.innerHTML = monthlyResult.rows.slice(1).map(function (x) {
      return "<tr" + (x.month === monthlyResult.dm ? ' class="goal"' : "") + "><td>" + x.month +
        (x.month === monthlyResult.dm ? " ✓" : "") + "</td><td>" + rub2(x.piggy) + "</td><td>" +
        rub2(x.interest) + "</td><td>" + rub2(x.deposit) + "</td><td>" + rub2(x.price) + "</td></tr>";
    }).join("");
  }

  /* ---------- 1. Накопления (главная) ---------- */
  PAGES.goal = {
    form: function () {
      var g = S.goal;
      return textField("goal", "name", "На что копим", g.name, true) +
        numField("goal", "price", "Цена сейчас", g.price, "₽") +
        numField("goal", "start", "Уже накоплено", g.start, "₽") +
        numField("goal", "monthly", "Откладываю каждый месяц", g.monthly, "₽", true) +
        numField("goal", "rate", "Ставка вклада", g.rate, "% год.") +
        numField("goal", "inflation", "Инфляция", g.inflation, "% год.") +
        numField("goal", "target", "Хочу купить через", g.target, "мес.", true) +
        '<p class="hint"><button class="btn wide" type="button" id="transfer-goal">Перенести в «Мои цели» →</button></p>';
    },
    read: function (f, e) {
      var g = S.goal;
      g.name = val(f, "name").trim().slice(0, 40);
      g.price = readNumber(f.elements["price"], 0.01, 1e8, false, e);
      g.start = readNumber(f.elements["start"], 0, 1e8, false, e);
      g.monthly = readNumber(f.elements["monthly"], 0, 1e7, false, e);
      g.rate = readNumber(f.elements["rate"], 0, 100, false, e);
      g.inflation = readNumber(f.elements["inflation"], 0, 100, false, e);
      g.target = readNumber(f.elements["target"], 1, 600, true, e);
    },
    results: function (errs) {
      var g = goalCtx();
      var r = F.simulate(g.price, g.start, g.monthly, g.rate, g.inflation);
      var p = r.pm, d = r.dm;
      var need = F.neededMonthly(g.price, g.start, g.rate, g.inflation, g.target);
      var targetPrice = F.priceAt(F.toKop(g.price), g.inflation, g.target);
      var jump = document.getElementById("jump");
      var summary = d === 0 ? "Уже можно покупать" : d === null ? "Больше 50 лет" : "На вкладе · " + monthsText(d);
      jump.innerHTML = "<b>" + summary + "</b><span>К расчёту ↓</span>";
      jump.hidden = false;
      function dateLine(label, month, main) {
        var date = month === null ? "Больше 50 лет" : monthLabel(month);
        return '<div class="forecast-date' + (main ? " first" : "") + '"><span>' + label +
          (month === null ? "" : " · " + monthsText(month)) + '</span><strong>' + date + "</strong></div>";
      }
      var answer;
      if (d === 0) {
        answer = '<h2 class="card-title">Денег хватает, можно покупать</h2><p>После покупки останется ' +
          rub(F.toKop(g.start) - F.toKop(g.price)) + ".</p>";
      } else if (d === null) {
        answer = '<h2 class="card-title">За 50 лет накопить не получится</h2><p>' +
          (g.monthly ? "Попробуйте увеличить ежемесячный взнос." : "Укажите, сколько можете откладывать каждый месяц.") + "</p>";
      } else {
        var diff = p === null ? null : p - d;
        var verdict = p === null ? "В копилке за 50 лет нужная сумма не наберётся."
          : p === d ? (r.rows[d].total === 0 ? "Сроки и суммы совпадают." : "Срок одинаковый.")
          : "Со вкладом вы накопите на <b>" + diff + NB + plural(diff, "месяц", "месяца", "месяцев") + "</b> раньше.";
        answer = '<div class="dates">' + dateLine("На вкладе", d, true) + dateLine("В копилке", p, false) + "</div>" +
          '<p class="comparison">' + verdict + (r.rows[d].total ? " Доход по вкладу — " + rub(r.rows[d].total) + "." : "") + "</p>";
      }
      var apply = need[0] > F.toKop(g.monthly) && need[0] <= 1e9 && (d === null || d > g.target);
      var action = apply ? '<button class="inline-action" type="button" data-payment="' + need[0] / 100 +
        '">Откладывать по ' + rub(need[0]) + ' в месяц</button>' : "";
      monthlyResult = r;
      return errorsBox(errs) + '<div class="stats forecast">' + answer + "</div>" +
        (d === 0 ? "" : chartHTML(r)) +
        '<div class="card plan"><h2 class="plan-k">План на ' + g.target + NB + plural(g.target, "месяц", "месяца", "месяцев") + "</h2>" +
        '<div class="plan-row"><div><span>На вклад в месяц</span><strong>' + rub(need[0]) + "</strong></div><div><span>В копилку в месяц</span><strong>" + rub(need[1]) +
        "</strong></div><div><span>Цена · " + monthLabel(g.target) + "</span><strong>" + rub(targetPrice) + "</strong></div></div>" +
        action + '</div>' +
        '<details class="months"><summary>Расчёт по месяцам</summary><div class="table-wrap"><table><thead><tr><th>Месяц</th><th>Копилка</th><th>Проценты</th><th>Вклад</th><th>Цена цели</th></tr></thead><tbody id="months-body">' +
        "</tbody></table></div></details>";
    },
  };

  /* График накоплений: линии в SVG (координаты 0…1000), подписи осей — обычным HTML */
  function niceStep(max) {
    var raw = max / 4, p = Math.pow(10, Math.floor(Math.log10(raw)));
    var ks = [1, 2, 2.5, 5, 10];
    for (var i = 0; i < ks.length; i++) if (raw / p <= ks[i]) return ks[i] * p;
    return 10 * p;
  }
  function chartHTML(r) {
    // Если копилка так и не догоняет цену, не сжимаем дату покупки до края графика.
    var rows = r.pm === null && r.dm !== null ? r.rows.slice(0, r.dm + 3) : r.rows;
    var last = rows.length - 1;
    if (last < 1) return "";
    var top = Math.max.apply(null, rows.map(function (x) { return Math.max(x.deposit, x.piggy, x.price); })) / 100;
    if (top <= 0) return "";
    var step = niceStep(top), ymax = Math.ceil(top / step) * step;
    function X(m) { return m / last * 1000; }
    function Y(k) { return 1000 - (k / 100) / ymax * 1000; }
    function path(key) {
      return rows.map(function (x, i) { return (i ? "L" : "M") + X(x.month).toFixed(1) + "," + Y(x[key]).toFixed(1); }).join(" ");
    }
    var yt = "", grid = "", xt = "", dots = "";
    for (var v = 0; v <= ymax + 1e-9; v += step) {
      var pos = 100 - v / ymax * 100;
      yt += '<span style="top:' + pos.toFixed(2) + '%">' + shortRub(v) + "</span>";
      grid += '<line class="grid" x1="0" x2="1000" y1="' + (pos * 10).toFixed(1) + '" y2="' + (pos * 10).toFixed(1) + '"/>';
    }
    var xs = [1, 2, 3, 6, 12, 24, 60, 120].filter(function (s) { return last / s <= 8; })[0] || 120;
    for (var m = 0; m <= last; m += xs) {
      var align = m === 0 ? "start" : m / last > 0.89 ? "end" : "";
      xt += '<span class="' + align + '" style="left:' + (m / last * 100).toFixed(2) + '%">' + (m === 0 ? "0" : m + NB + "мес.") + "</span>";
    }
    [["piggy", r.pm], ["deposit", r.dm]].forEach(function (pair) {
      var key = pair[0], mm = pair[1];
      if (!mm) return;
      var left = mm / last * 100, topPct = 100 - rows[mm][key] / 100 / ymax * 100;
      dots += '<span class="dot ' + key + '" style="left:' + left.toFixed(2) + "%;top:" + topPct.toFixed(2) + '%"></span>';
      if (key === "deposit") dots += '<span class="dot-label' + (left > 70 ? " left" : "") + '" style="left:' + left.toFixed(2) + "%;top:" + topPct.toFixed(2) + '%">цель · ' + mm + NB + "мес.</span>";
    });
    return '<figure class="card chart-card"><figcaption class="chart-caption"><span class="chart-date"></span>' +
      '<ul class="legend"><li><i class="key deposit"></i>Вклад <b></b></li><li><i class="key piggy"></i>Копилка <b></b></li><li><i class="key price"></i>Цена <b></b></li></ul></figcaption>' +
      '<div class="chart"><div class="y-axis" aria-hidden="true">' + yt + '</div>' +
      '<div class="plot" role="slider" tabindex="0" aria-label="Месяц на графике накоплений" aria-valuemin="0" aria-valuemax="' + last + '">' +
      '<svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">' + grid +
      '<path class="ln price" d="' + path("price") + '"/><path class="ln piggy" d="' + path("piggy") + '"/><path class="ln deposit" d="' + path("deposit") + '"/>' +
      '</svg><span class="cursor-line"></span>' + dots + '</div><div class="x-axis" aria-hidden="true">' + xt + "</div></div>" +
      '<p class="chart-hint">Выберите месяц на графике, чтобы сравнить суммы.</p></figure>';
  }

  // Подписи всегда на одном месте, даже если водить по графику пальцем.
  function bindChart() {
    var plot = box.querySelector(".plot");
    if (!plot) return;
    var labels = box.querySelectorAll(".legend b");
    var date = box.querySelector(".chart-date"), line = plot.querySelector(".cursor-line");
    var rows = monthlyResult.rows, last = +plot.getAttribute("aria-valuemax");
    var current, initial = monthlyResult.dm === null ? Math.min(last, S.goal.target) : monthlyResult.dm;
    function inspect(index) {
      index = Math.max(0, Math.min(last, index));
      if (index === current) return;
      current = index;
      var row = rows[index];
      date.textContent = monthLabel(index);
      labels[0].textContent = rub(row.deposit);
      labels[1].textContent = rub(row.piggy);
      labels[2].textContent = rub(row.price);
      plot.setAttribute("aria-valuenow", index);
      plot.setAttribute("aria-valuetext", monthLabel(index) + ", вклад " + rub(row.deposit) + ", копилка " + rub(row.piggy) + ", цена " + rub(row.price));
      line.style.left = (100 * index / last) + "%";
    }
    function point(ev) {
      var rect = plot.getBoundingClientRect();
      inspect(Math.round(last * (ev.clientX - rect.left) / rect.width));
    }
    plot.addEventListener("pointerdown", function (ev) {
      if (ev.button !== 0) return;
      plot.setPointerCapture(ev.pointerId);
      point(ev);
    });
    plot.addEventListener("pointermove", point);
    plot.addEventListener("keydown", function (ev) {
      var steps = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 12, PageDown: -12, Home: -last, End: last };
      if (!Object.prototype.hasOwnProperty.call(steps, ev.key)) return;
      ev.preventDefault();
      inspect(current + steps[ev.key]);
    });
    inspect(initial);
  }

  /* ---------- 2. Кредит ---------- */
  function creditTaxBox(c, bt, res, saving) {
    var lim = "<b>" + r2(bt.limit) + NB + "%</b> — 2/3 ключевой ставки ЦБ (" + r2(F.KEY_RATE) + NB + "%)";
    var dep = saving && saving.tax ? "В варианте «накопить на вкладе» учтён налог с процентов вклада: " + rub(saving.tax) + "." : "";
    if (bt.tax) return taxBox({ title: "Налог", on: true, sign: "+",
      before: ["заплатите без налога", rub(res.total - bt.tax)], tax: ["НДФЛ 35" + NB + "%", rub(bt.tax)], total: ["итого с налогом", rub(res.total)],
      note: "Ставка займа " + r2(c.rate) + NB + "% ниже " + lim + ". Разница — «экономия на процентах» " + rub(bt.base) + ", с неё платят 35" + NB + "%. " +
        "Налог прибавлен к сумме «Всего заплатите», его удерживает работодатель из зарплаты. " + dep,
      fine: "Ст." + NB + "212 и 224 НК РФ. Ключевая ставка — решение Банка России от 23 октября 2026 года." });
    var start = c.lender === "employer"
      ? "Налог начинается, если ставка займа от работодателя ниже " + lim + ". Сейчас ставка " + r2(c.rate) + NB + "% — налога нет. Если ввести ставку ниже, налог 35" + NB + "% с «экономии на процентах» посчитается сам."
      : (c.lender === "bank" ? "Кредит в банке налогом не облагается при любой сумме." : "Заём у родных или друзей налогом не облагается при любой сумме, даже без процентов.") +
        " Налог бывает только у займа от работодателя под ставку ниже " + lim + ".";
    return taxBox({ title: "Налог", on: false, start: start, note: dep });
  }
  var LENDERS = [["bank", "банк"], ["family", "родные или друзья"], ["employer", "работодатель"]];
  PAGES.credit = {
    form: function () {
      var c = S.credit;
      return numField("credit", "amount", "Цена покупки", c.amount, "₽", true) +
        numField("credit", "months", "Срок", c.months, "мес.") +
        numField("credit", "rate", "Ставка", c.rate, "% год.") +
        numField("credit", "extra", "Страховка и комиссии", c.extra, "₽", true) +
        '<label class="field wide" for="credit-lender"><span class="label">Кто даёт деньги</span><span class="input sel"><select id="credit-lender" name="lender">' +
        LENDERS.map(function (l) { return '<option value="' + l[0] + '"' + (c.lender === l[0] ? " selected" : "") + ">" + l[1] + "</option>"; }).join("") + "</select></span></label>" +
        '<p class="hint">Сравнивайте предложения по ПСК — полной стоимости кредита. Её печатают в рамке в правом верхнем углу первой страницы договора.</p>';
    },
    read: function (f, e) {
      var c = S.credit;
      c.amount = readNumber(f.elements["amount"], 0.01, 1e8, false, e);
      c.months = readNumber(f.elements["months"], 1, 360, true, e);
      c.rate = readNumber(f.elements["rate"], 0, 200, false, e);
      c.extra = readNumber(f.elements["extra"], 0, 1e7, false, e);
      c.lender = LENDERS.some(function (l) { return l[0] === val(f, "lender"); }) ? val(f, "lender") : "bank";
    },
    results: function (errs) {
      var c = S.credit, g = goalCtx(), res = F.credit(c.amount, c.months, c.rate, c.extra);
      // налог с «экономии на процентах» — только у займа от работодателя под ставку ниже 2/3 ключевой
      var bt = c.lender === "employer" ? F.benefitTax(c.amount, c.months, c.rate) : { limit: F.KEY_RATE * 2 / 3, base: 0, tax: 0 };
      res.total += bt.tax; res.overpay += bt.tax;
      res.percent = c.amount > 0 ? res.overpay / F.toKop(c.amount) * 100 : 0;
      var bars = [], saving = null;
      if (c.amount > 0) {
        // что, если ту же сумму платежа каждый месяц класть на вклад?
        var sim = F.simulate(c.amount, 0, res.payment / 100, g.rate, g.inflation, true);   // true — с налогом с процентов
        bars.push([c.lender === "bank" ? "Купить сразу в кредит" : "Купить сразу в долг", res.total]);
        if (sim.dm) {
          var row = sim.rows[sim.dm], own = Math.max(0, row.price - row.total + row.tax);          // налог с процентов вклада тоже платим из своих денег
          saving = { months: sim.dm, price: row.price, interest: row.total, tax: row.tax, diff: res.total - own };
          bars.push(["Накопить на вкладе и купить через " + sim.dm + NB + "мес.", own]);
        }
      }
      var top = Math.max.apply(null, [1].concat(bars.map(function (b) { return b[1]; })));
      var note = "";
      if (saving) {
        note = '<p class="note">Если откладывать по ' + rub2(res.payment) + NB + '₽ в месяц, денег хватит через ' + saving.months + NB +
          "мес. К тому времени покупка обойдётся в " + rub(saving.price) + "." +
          (saving.interest ? " Банк начислит " + rub(saving.interest) + " процентов." : "") +
          (saving.diff > 0 ? " За возможность купить сейчас вы заплатите дополнительно <b>" + rub(saving.diff) + "</b>."
            : saving.diff < 0 ? " Купить сразу дешевле на <b>" + rub(-saving.diff) + "</b>." : " Оба варианта обойдутся одинаково.") + "</p>" +
          '<p class="hint">В расчёте ставка вклада ' + fv(g.rate) + NB + "%, инфляция " + fv(g.inflation) + NB + '% в год. <a href="index.html">Изменить условия</a></p>';
      } else if (res.overpay <= 0) {
        note = '<p class="note">Переплаты нет. Проверьте, что цена в рассрочку такая же, как без неё, и нет платной страховки.</p>';
      }
      return errorsBox(errs) +
        '<div class="stats three">' +
        '<div class="stat"><span class="stat-k">Платёж в месяц</span><strong>' + rub2(res.payment) + NB + '₽</strong><span class="stat-sub">' + c.months + " " + plural(c.months, "платёж", "платежа", "платежей") + "</span></div>" +
        '<div class="stat"><span class="stat-k">Всего заплатите</span><strong>' + rub(res.total) + '</strong><span class="stat-sub">вместо ' + rub(c.amount * 100) + (bt.tax ? ", с налогом " + rub(bt.tax) : "") + "</span></div>" +
        '<div class="stat' + (res.overpay > 0 ? " warn" : "") + '"><span class="stat-k">Переплата</span><strong>' + rub(res.overpay) + '</strong><span class="stat-sub">' + num(res.percent, 1) + NB + "% сверх цены</span></div></div>" +
        (bars.length ? '<div class="card"><h2 class="card-title">Сколько придётся заплатить из своих денег</h2><div class="bars">' +
          bars.map(function (b) { return bar(b[0], b[1], top); }).join("") + "</div>" + note + "</div>" : "") +
        creditTaxBox(c, bt, res, saving) +
        sberHTML("credit");
    },
  };

  /* ---------- 3. Мелкие траты ---------- */
  PAGES.expenses = {
    form: function () {
      var ex = S.expenses;
      var rows = ex.rows.map(function (r, i) {
        var opts = Object.keys(F.PERIODS).map(function (k) {
          return '<option value="' + k + '"' + (r.period === k ? " selected" : "") + ">" + F.PERIODS[k][0] + "</option>";
        }).join("");
        return '<div class="exp-row">' +
          '<span class="input"><label class="sr" for="exp-name' + i + '">Трата ' + (i + 1) + '</label><input id="exp-name' + i + '" name="name' + i + '" type="text" maxlength="40" autocomplete="off" placeholder="Трата" value="' + esc(r.name) + '"></span>' +
          '<span class="input"><label class="sr" for="exp-price' + i + '">Цена, рублей</label><input id="exp-price' + i + '" name="price' + i + '" type="text" inputmode="decimal" autocomplete="off" placeholder="Цена, ₽" value="' + esc(fv(r.price)) + '"></span>' +
          '<span class="input"><label class="sr" for="exp-times' + i + '">Сколько раз</label><input id="exp-times' + i + '" name="times' + i + '" type="text" inputmode="decimal" autocomplete="off" placeholder="Раз" value="' + esc(fv(r.times)) + '"></span>' +
          '<span class="input sel"><label class="sr" for="exp-period' + i + '">Как часто</label><select id="exp-period' + i + '" name="period' + i + '">' + opts + "</select></span></div>";
      }).join("");
      var cuts = [0, 25, 50, 75, 100].map(function (p) { return '<option value="' + p + '"' + (ex.cut === p ? " selected" : "") + ">" + p + NB + "%</option>"; }).join("");
      return '<div class="exp-head" aria-hidden="true"><span>Трата</span><span>Цена, ₽</span><span>Раз</span><span>Как часто</span></div>' + rows +
        '<label class="field" for="exp-cut" style="margin-top:8px"><span class="label">На сколько сократить расходы</span><span class="input sel"><select id="exp-cut" name="cut">' + cuts + "</select></span></label>" +
        '<p class="hint">Укажите цену одной покупки и сколько раз вы её повторяете.</p>';
    },
    read: function (f, e) {
      var ex = S.expenses;
      ex.rows = ex.rows.map(function (_, i) {
        var pr = val(f, "price" + i), tm = val(f, "times" + i), per = val(f, "period" + i);
        return {
          name: val(f, "name" + i).slice(0, 40),
          price: pr.trim() === "" ? "" : readNumber(f.elements["price" + i], 0, 1e6, false, e),
          times: tm.trim() === "" ? "" : readNumber(f.elements["times" + i], 0, 1000, false, e),
          period: F.PERIODS[per] ? per : "week",
        };
      });
      ex.cut = readNumber(f.elements["cut"], 0, 100, true, e);
    },
    results: function (errs) {
      var ex = S.expenses, g = goalCtx();
      var items = ex.rows.filter(function (r) { return r.name.trim() || Number(r.price); }).map(function (r) {
        return { name: r.name.trim() || "Без названия", monthly: F.expenseMonthly(Number(r.price) || 0, Number(r.times) || 0, r.period) };
      });
      var total = items.reduce(function (s, x) { return s + x.monthly; }, 0);
      var top = Math.max.apply(null, [1].concat(items.map(function (x) { return x.monthly; })));
      var ranked = items.slice().sort(function (a, b) { return b.monthly - a.monthly; });   // самые дорогие — сверху
      var extra = total * ex.cut / 100;
      var before = F.simulate(g.price, g.start, g.monthly, g.rate, g.inflation).dm;
      var after = F.simulate(g.price, g.start, g.monthly + extra / 100, g.rate, g.inflation).dm;
      var share = g.price > 0 ? total * 12 / F.toKop(g.price) * 100 : 0;
      var result = ex.cut === 0 || total === 0
        ? '<p class="verdict">Выберите, на сколько сократить траты, чтобы увидеть, как приблизится цель.</p>'
        : '<p class="plan-k">На вклад можно добавить ' + rub(extra) + " в месяц</p>" +
          '<div class="plan-row"><div><span>сейчас</span><strong>' + monthsText(before) + '</strong></div><div><span>после сокращения</span><strong class="accent">' + monthsText(after) + "</strong></div></div>" +
          '<p class="hint">Срок для цели «' + esc(g.name) + '». <a href="index.html">Изменить условия накопления</a></p>';
      return errorsBox(errs) +
        '<div class="stats"><div class="stat"><span class="stat-k">В месяц</span><strong>' + rub(total) + '</strong><span class="stat-sub">откладываете ' + rub(g.monthly * 100) + "</span></div>" +
        '<div class="stat"><span class="stat-k">За год</span><strong>' + rub(total * 12) + '</strong><span class="stat-sub">' + num(share) + NB + "% цены цели «" + esc(g.name) + "»</span></div></div>" +
        (ranked.length ? '<div class="card"><h2 class="card-title">Куда уходят деньги</h2><div class="bars">' +
          ranked.map(function (x) { return bar(esc(x.name), x.monthly, top); }).join("") +
          '</div><p class="hint" style="margin-top:12px">Средние расходы в месяц за год из 52 недель или 365 дней.</p></div>' : "") +
        '<div class="card result-card">' + result + "</div>";
    },
  };

  /* ---------- 4. Вклады ---------- */
  function depositTaxBox(d, best) {
    var nm = "«" + esc(best.name) + "»", fine = TAX_LAW + " Лимит общий для всех вкладов и накопительных счетов человека.";
    if (best.res.tax) return taxBox({ title: "Налог с процентов по вкладу " + nm, on: true,
      before: ["доход до налога", rub(best.res.income)], tax: ["налог (НДФЛ)", rub(best.res.tax)], total: ["итого в конце срока", rub(best.res.final - best.res.tax)],
      note: "Налог берут с процентов сверх " + taxFreeText() + ": 13" + NB + "%, а с части больше 2,4" + NB + "млн ₽ — 15" + NB + "%. " +
        (best.cap === "end" ? "Проценты приходят в конце срока, поэтому весь доход попадает в один год. " : "") + "Налог по каждому вкладу — в таблице выше.", fine: fine });
    var start = taxStart(best.rate, best.cap, d.months);
    return taxBox({ title: "Налог с процентов по вкладу " + nm, on: false,
      start: start ? "При сумме вклада выше <b>" + rub(start) + "</b> проценты за год могут превысить лимит в " + rub(F.TAX.free) + "."
        : best.rate > 0 ? "Налог зависит от суммы годовых процентов и необлагаемого лимита." : "Налог берут только с процентов, а при ставке 0" + NB + "% процентов нет.",
      meter: start ? { have: F.toKop(d.amount), need: start, text: "Сейчас на вкладе " + rub(F.toKop(d.amount)) } : null, fine: fine });
  }
  PAGES.deposits = {
    form: function () {
      var d = S.deposits;
      return numField("dep", "amount", "Сумма вклада", d.amount, "₽", true) +
        numField("dep", "months", "Срок", d.months, "мес.", true) +
        d.offers.map(function (o, i) {
          return '<fieldset class="offer"><legend class="sr">Вклад ' + (i + 1) + "</legend>" +
            textField("dep", "name" + i, "Название вклада", o.name, true) +
            numField("dep", "rate" + i, "Ставка", o.rate, "% годовых", true) +
            '<label class="field wide" for="dep-cap' + i + '"><span class="label">Когда начисляются проценты</span><span class="input sel"><select id="dep-cap' + i + '" name="cap' + i + '">' +
            '<option value="monthly"' + (o.cap === "monthly" ? " selected" : "") + ">каждый месяц</option>" +
            '<option value="end"' + (o.cap === "end" ? " selected" : "") + ">один раз в конце срока</option></select></span></label></fieldset>";
        }).join("") +
        numField("dep", "taxfree", "Проценты без налога", S.tax.free, "₽ в год", true) +
        '<p class="hint">Ставки — пример. Подставьте предложения банков. Без налога — проценты до 1 млн ₽ × макс. ключевая ставка ЦБ за год: за 2025 год 210 000 ₽, за 2026 год 160 000 ₽. ' +
        "Лимит общий для всех вкладов и накопительных счетов человека.</p>";
    },
    read: function (f, e) {
      var d = S.deposits;
      d.amount = readNumber(f.elements["amount"], 0.01, 1e8, false, e);
      d.months = readNumber(f.elements["months"], 1, 120, true, e);
      d.offers = d.offers.map(function (o, i) {
        return {
          name: val(f, "name" + i).trim().slice(0, 40) || "Вклад " + (i + 1),
          rate: readNumber(f.elements["rate" + i], 0, 100, false, e),
          cap: val(f, "cap" + i) === "end" ? "end" : "monthly",
        };
      });
      S.tax.free = readNumber(f.elements["taxfree"], 0, 1e8, false, e);
      F.setTaxFree(S.tax.free);
    },
    results: function (errs) {
      var d = S.deposits;
      var offers = d.offers.map(function (o) { return Object.assign({}, o, { res: F.depositOffer(d.amount, d.months, o.rate, o.cap) }); });
      var best = offers.reduce(function (a, b) { return b.res.net > a.res.net ? b : a; });   // самый выгодный — по доходу после налога
      var top = Math.max.apply(null, [1].concat(offers.map(function (o) { return o.res.net; })));
      var winners = offers.filter(function (o) { return o.res.net === best.res.net; });
      function capText(c) { return c === "monthly" ? "каждый месяц" : "в конце срока"; }
      var rows = offers.map(function (o) {
        return "<tr" + (o.res.net === best.res.net ? ' class="goal"' : "") + "><td>" + esc(o.name) + "</td><td>" + num(o.rate, 1) + NB + "%</td><td>" + rub(o.res.income) +
          "</td><td>" + rub(o.res.tax) + "</td><td>" + rub(o.res.net) + "</td><td>" + num(o.res.eff, 2) + NB + "%</td></tr>";
      }).join("");
      return errorsBox(errs) +
        '<div class="stats"><div class="stat win"><span class="stat-k">' + (winners.length > 1 ? "Одинаковый доход" : "Выгоднее всего") + '</span><strong>' + winners.map(function (o) { return esc(o.name); }).join(", ") + '</strong><span class="stat-sub">доход ' + rub(best.res.net) + " после налога за " + d.months + NB + "мес.</span></div>" +
        '<div class="stat"><span class="stat-k">Сумма к концу срока</span><strong>' + rub(best.res.final - best.res.tax) + '</strong><span class="stat-sub">' +
        (best.res.tax ? "после налога, до налога " + rub(best.res.final) : "налога нет — процентный доход за год не превышает " + taxFreeText()) + "</span></div></div>" +
        '<div class="card"><h2 class="card-title">Доход после налога</h2><div class="bars">' +
        offers.map(function (o) { return bar(esc(o.name) + "<small>" + num(o.rate, 1) + NB + "%, " + capText(o.cap) + "</small>", o.res.net, top, o.res.net !== best.res.net); }).join("") + "</div></div>" +
        '<div class="card"><h2 class="card-title">Подробно</h2><div class="table-wrap plain"><table><thead><tr><th>Вклад</th><th>Ставка</th><th>Доход</th><th>Налог</th><th>После налога</th><th>Эффективная ставка</th></tr></thead><tbody>' + rows + "</tbody></table></div>" +
        '<p class="hint" style="margin-top:10px">Эффективная ставка показывает годовой доход с учётом капитализации.</p></div>' +
        depositTaxBox(d, best) +
        '<div class="card"><p class="plan-k">Что такое капитализация</p><p class="note">Если банк прибавляет проценты к вкладу каждый месяц, то в следующем месяце начислит проценты и на них. Поэтому при сравнении вкладов смотрите на итоговую сумму.</p></div>' +
        sberHTML("deposits");
    },
  };

  /* ---------- 5. Бюджет ---------- */
  var BUDGET_FIELDS = [["pocket", "Карманные деньги"], ["job", "Подработка"], ["other", "Подарки и другое"], ["needs", "Нужное"], ["wants", "Желания"], ["savings", "Откладываю на цель"]];
  PAGES.budget = {
    form: function () {
      var b = S.budget;
      return '<p class="form-group">Доходы в месяц</p>' +
        numField("bud", "pocket", "Карманные деньги", b.pocket, "₽", true) +
        numField("bud", "job", "Подработка", b.job, "₽") +
        numField("bud", "other", "Подарки и другое", b.other, "₽") +
        '<p class="form-group">Расходы в месяц</p>' +
        numField("bud", "needs", "Нужное", b.needs, "₽") +
        numField("bud", "wants", "Желания", b.wants, "₽") +
        numField("bud", "savings", "Откладываю на цель", b.savings, "₽", true) +
        '<p class="hint">Проезд и обеды можно отнести к нужному, игры и подписки — к желаниям.</p>';
    },
    read: function (f, e) {
      BUDGET_FIELDS.forEach(function (p) { S.budget[p[0]] = readNumber(f.elements[p[0]], 0, 1e7, false, e); });
    },
    results: function (errs) {
      var b = S.budget, g = goalCtx();
      var income = F.toKop(b.pocket + b.job + b.other);
      var spent = { needs: F.toKop(b.needs), wants: F.toKop(b.wants), savings: F.toKop(b.savings) };
      var left = income - spent.needs - spent.wants - spent.savings;
      var parts = F.BUDGET_RULE.map(function (r) {
        var key = r[0], share = r[2], actualPct = income ? spent[key] / income * 100 : 0, status;
        var rec = F.rhu(income * share / 100), delta = spent[key] - rec;
        if (key === "savings") status = delta >= 0 ? "ok" : "low";
        else status = delta <= 0 ? "ok" : "high";
        return { key: key, label: r[1], share: share, actual: spent[key], actualPct: actualPct, rec: rec, delta: delta, status: status };
      });
      var nowM = F.simulate(g.price, g.start, spent.savings / 100, g.rate, g.inflation).dm;
      var ruleM = F.simulate(g.price, g.start, parts[2].rec / 100, g.rate, g.inflation).dm;
      var rows = !income ? '<p class="hint">Укажите доход, чтобы сравнить расходы с правилом 50/30/20.</p>' : parts.map(function (p) {
        return '<div class="brow"><div class="brow-name"><strong>' + p.label + "</strong><span>" + rub(p.actual) + ", ориентир " + rub(p.rec) + "</span></div>" +
          '<div class="btrack" title="Сейчас ' + num(p.actualPct) + " %, по правилу " + p.share + ' %"><span class="bfill ' + p.status + '" style="width:' + pct(p.actualPct) + '"></span><span class="bmark" style="left:' + p.share + '%"></span></div>' +
          '<div class="brow-pct"><strong>' + num(p.actualPct) + NB + '%</strong><span class="chip ' + p.status + '">' + (p.delta ? (p.delta > 0 ? "+" : "") + rub(p.delta) : "по плану") + "</span></div></div>";
      }).join("");
      return errorsBox(errs) +
        '<div class="stats three"><div class="stat"><span class="stat-k">Доходы</span><strong>' + rub(income) + '</strong><span class="stat-sub">в месяц</span></div>' +
        '<div class="stat"><span class="stat-k">Распределено</span><strong>' + rub(income - left) + '</strong><span class="stat-sub">нужное, желания и накопления</span></div>' +
        '<div class="stat' + (left < 0 ? " warn" : left > 0 ? " win" : "") + '"><span class="stat-k">Остаток</span><strong>' + rub(left) + '</strong><span class="stat-sub">' +
        (left < 0 ? "тратите больше, чем получаете" : left > 0 ? "можно добавить в накопления" : "всё распределено") + "</span></div></div>" +
        '<div class="card"><h2 class="card-title">Сравнение с правилом 50/30/20</h2><div class="budget-rows">' + rows + "</div>" +
        (income ? '<p class="hint">Золотые отметки показывают ориентиры — 50 % на нужное, 30 % на желания и 20 % на накопления.</p>' : '') + '</div>' +
        '<div class="card result-card"><p class="plan-k">Цель «' + esc(g.name) + "» на вкладе</p>" +
        (spent.savings === parts[2].rec ? '<p class="budget-term">При взносе ' + rub(spent.savings) + ' в месяц ' +
          (nowM === 0 ? "денег уже хватает" : nowM === null ? "за 50 лет не накопить" : 'на покупку хватит через <b>' + monthsText(nowM) + '</b>') + '.</p>'
          : '<div class="plan-row"><div><span>Ваш взнос · ' + rub(spent.savings) + "</span><strong>" + monthsText(nowM) + "</strong></div>" +
          "<div><span>20" + NB + "% дохода · " + rub(parts[2].rec) + '</span><strong class="accent">' + monthsText(ruleM) + "</strong></div></div>") +
        '<p class="hint"><a href="index.html">Изменить цель, ставку или инфляцию</a></p></div>';
    },
  };

  /* ---------- 6. Инфляция ---------- */
  PAGES.inflation = {
    form: function () {
      var v = S.inflation;
      return numField("inf", "price", "Цена сейчас", v.price, "₽", true) +
        numField("inf", "inflation", "Инфляция", v.inflation, "% год.") +
        numField("inf", "years", "Срок", v.years, "лет") +
        '<p class="hint">Инфляцию за прошлые годы публикует Росстат, а цель Банка России — около 4' + NB + "% в год.</p>";
    },
    read: function (f, e) {
      var v = S.inflation;
      v.price = readNumber(f.elements["price"], 0.01, 1e8, false, e);
      v.inflation = readNumber(f.elements["inflation"], 0, 100, false, e);
      v.years = readNumber(f.elements["years"], 1, 30, true, e);
    },
    results: function (errs) {
      var v = S.inflation, ys = F.inflationYears(v.price, v.inflation, v.years), last = ys[ys.length - 1];
      var top = Math.max.apply(null, [1].concat(ys.map(function (y) { return y.price; })));
      var lost = ys[0].price ? (1 - last.value / ys[0].price) * 100 : 0;
      var step = ys.length <= 12 ? 1 : 5;
      var cols = ys.map(function (y, i) {
        var h = pct(y.price / top * 100), isLast = i === ys.length - 1;
        return '<div class="col" style="--h:' + h + '" title="Через ' + y.year + " " + plural(y.year, "год", "года", "лет") + ": " + rub(y.price) + '">' +
          (i === 0 || isLast ? '<span class="col-val">' + rub(y.price) + "</span>" : "") +
          '<span class="col-fill' + (isLast ? " last" : "") + '" style="height:' + h + '"></span></div>';
      }).join("");
      var labels = ys.map(function (y, i) {
        return "<span>" + (y.year % step === 0 || i === ys.length - 1 ? (y.year === 0 ? "сейчас" : y.year) : "") + "</span>";
      }).join("");
      var table = ys.map(function (y) {
        return "<tr><td>" + (y.year === 0 ? "сейчас" : y.year + " " + plural(y.year, "год", "года", "лет")) + "</td><td>" + rub(y.price) + "</td><td>" + rub(y.value) + "</td></tr>";
      }).join("");
      return errorsBox(errs) +
        '<div class="stats three"><div class="stat warn"><span class="stat-k">Через ' + v.years + " " + plural(v.years, "год", "года", "лет") + " вещь будет стоить</span><strong>" + rub(last.price) + '</strong><span class="stat-sub">сейчас ' + rub(ys[0].price) + "</span></div>" +
        '<div class="stat"><span class="stat-k">Потеря покупательной способности</span><strong>' + num(lost) + NB + '%</strong><span class="stat-sub">' + rub(ys[0].price) + " будут стоить как " + rub(last.value) + " сейчас</span></div>" +
        '<div class="stat win"><span class="stat-k">Ставка для защиты от инфляции</span><strong>от ' + num(Math.ceil(F.rateToBeat(v.inflation) * 100) / 100, 2) + NB + '%</strong><span class="stat-sub">при ежемесячной капитализации</span></div></div>' +
        '<div class="card"><h2 class="card-title">Цена по годам</h2><div class="cols" role="img" aria-label="Цена растёт с ' + rub(ys[0].price) + " до " + rub(last.price) + '">' + cols + "</div>" +
        '<div class="col-labels" aria-hidden="true">' + labels + '</div><p class="hint">Суммы за каждый год можно посмотреть в таблице.</p></div>' +
        '<details class="months"><summary>Таблица по годам</summary><div class="table-wrap"><table><thead><tr><th>Через</th><th>Цена вещи</th><th>Сколько стоят отложенные деньги</th></tr></thead><tbody>' + table + "</tbody></table></div></details>";
    },
  };

  /* ---------- 7. Курсы: валюты ЦБ и криптовалюты в прямом эфире ---------- */
  function sparkSVG(arr) {   // маленький график цены за сутки
    if (!arr || arr.length < 2) return '<svg class="spark" viewBox="0 0 96 30" aria-hidden="true"></svg>';
    var lo = Math.min.apply(null, arr), hi = Math.max.apply(null, arr), span = hi - lo || 1;
    var d = arr.map(function (v, i) { return (i ? "L" : "M") + (i / (arr.length - 1) * 96).toFixed(1) + "," + (27 - (v - lo) / span * 24).toFixed(1); }).join(" ");
    return '<svg class="spark ' + (arr[arr.length - 1] >= arr[0] ? "up" : "down") + '" viewBox="0 0 96 30" aria-hidden="true"><path d="' + d + '"/></svg>';
  }
  function coinRows(st) {
    if (st.mode === "off") return '<p class="hint">Не удалось загрузить котировки. Проверьте соединение и повторите запрос.</p>';
    var usdRub = Live.usdRub();
    return '<div class="m-row head"><span>Монета</span><span>Цена, $</span><span class="px-rub">Цена, ₽</span><span>24 ч</span><span class="spark-cell">Сутки</span></div>' +
      Live.COINS.map(function (c) {
        var x = st.coins[c[0]];
        return '<div class="m-row"><span class="coin"><i' + (c[1].length > 3 ? ' class="sm"' : "") + ' style="--c:' + c[4] + '">' + c[1] + "</i><span><b>" + c[1] + "</b><small>" + c[2] + "</small></span></span>" +
          '<span class="px' + (x && x.dir > 0 ? " flash-up" : x && x.dir < 0 ? " flash-down" : "") + '">' + (x ? Live.usd(x.price) : st.updated ? "—" : '<span class="wait">…</span>') + "</span>" +
          '<span class="px-rub">' + (x && usdRub ? "≈" + NB + Live.rubles(x.price * usdRub) : "") + "</span>" +
          '<span class="ch ' + (x ? Live.cls(x.change) : "") + '">' + (x ? Live.change(x.change) : "") + "</span>" +
          '<span class="spark-cell">' + sparkSVG(st.spark[c[0]]) + "</span></div>";
      }).join("");
  }
  function fxRows(st) {
    if (st.fiatFailed) return '<p class="hint">Не удалось загрузить курсы Банка России. Повторите запрос позже.</p>';
    return '<div class="m-row fx head"><span>Валюта</span><span>Курс ЦБ</span><span>За день</span></div>' +
      Live.FIAT.map(function (f) {
        var x = st.fiat && st.fiat[f[0]], d = x && x.prev ? x.rate - x.prev : 0;
        return '<div class="m-row fx"><span class="coin"><i style="--c:#CFEFDF">' + f[0] + "</i><span><b>" + f[0] + "</b><small>" + f[1] + "</small></span></span>" +
          '<span class="px">' + (x ? Live.fmt(x.rate, x.rate < 1 ? 4 : 2) + NB + "₽" : st.fiat ? "—" : '<span class="wait">…</span>') + "</span>" +
          '<span class="ch ' + (x ? Live.cls(d) : "") + '">' + (x && x.prev ? Live.change(d / x.prev * 100) : "") + "</span></div>";
      }).join("");
  }
  function rateAmount() {
    return S.rates.amount === null ? S.goal.price : S.rates.amount;
  }
  function convHTML(st) {
    var a = rateAmount(), f = st.fiat, btc = st.coins.BTCUSDT, usdRub = Live.usdRub();
    function cell(label, value, sub, win) {
      return '<div class="stat' + (win ? " win" : "") + '"><span class="stat-k">' + label + "</span><strong>" + value + '</strong><span class="stat-sub">' + sub + "</span></div>";
    }
    function fiat(label, code, sign) {
      var quote = f && f[code];
      if (!quote) return f || st.fiatFailed ? cell(label, "—", "курс недоступен") : cell(label, "…", "загружаем курс");
      return cell(label, sign + Live.fmt(a / quote.rate, 2), "курс ЦБ " + Live.fmt(quote.rate, 2) + NB + "₽");
    }
    var noQuote = st.mode === "off" || st.fiatFailed || (f && !usdRub) || (st.updated && !btc);
    var amount = btc && usdRub ? a / (btc.price * usdRub) : null;
    return fiat("В долларах", "USD", "$") + fiat("В евро", "EUR", "€") + fiat("В юанях", "CNY", "¥") +
      (noQuote ? cell("В биткоинах", "—", "нет данных для пересчёта", true)
        : amount === null ? cell("В биткоинах", "…", "загружаем цену", true)
        : cell("В биткоинах", "₿" + Live.fmt(amount, amount < 0.0001 ? 8 : 5), "по последней котировке и курсу ЦБ", true));
  }
  function fxDate(st) {
    return st.fiatDate ? "на " + st.fiatDate.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" }) : "";
  }
  PAGES.rates = {
    form: function () {
      return numField("rates", "amount", "Сумма", rateAmount(), "₽", true) +
        '<p class="hint">Цена цели «' + esc(goalCtx().name) + "» — " + rub(F.toKop(S.goal.price)) + ".</p>" +
        '<button class="btn wide" type="button" id="retry-quotes"' + (Live.state.mode === "off" || Live.state.fiatFailed ? "" : " hidden") + '>Обновить курсы</button>';
    },
    read: function (f, e) { S.rates.amount = readNumber(f.elements["amount"], 0, 1e9, false, e); },
    results: function (errs) {
      var st = Live.state;
      return errorsBox(errs) +
        '<div class="stats three" id="conv">' + convHTML(st) + "</div>" +
        '<div class="card"><div class="card-head"><h2 class="card-title">Курсы валют Банка России</h2><span class="hint" id="fx-date">' + fxDate(st) + "</span></div>" +
        '<div class="mkt" id="mkt-fx">' + fxRows(st) + "</div>" +
        '<p class="fine">Официальный курс ЦБ на день. В банке или обменнике курс может отличаться.</p></div>' +
        '<div class="card"><div class="card-head"><h2 class="card-title">Криптовалюты</h2><span id="live-status">' + Live.statusHTML() + "</span></div>" +
        '<div class="mkt" id="mkt-coins">' + coinRows(st) + "</div>" +
        '<p class="fine">Котировки поступают с Binance. Если биржа недоступна, запрашиваем цены на CoinGecko раз в минуту. ' +
        "Цены в рублях приблизительные. Для пересчёта используем курс доллара ЦБ и считаем 1 USDT равным 1 доллару.</p></div>" +
        '<div class="card"><h2 class="card-title">Риск изменения цены</h2><p class="note">Курс криптовалюты может резко упасть как раз к дате покупки. Сравните с <a href="deposits.html">доходом по вкладу</a> за тот же срок.</p></div>';
    },
    live: function (st) {   // обновляем только числа, форму не трогаем
      document.getElementById("retry-quotes").hidden = !(st.mode === "off" || st.fiatFailed);
      var ids = { conv: convHTML, "mkt-coins": coinRows, "mkt-fx": fxRows, "fx-date": fxDate, "live-status": function () { return Live.statusHTML(); } };
      Object.keys(ids).forEach(function (id) { var el = document.getElementById(id); if (!el) return; var html = ids[id](st); if (el.innerHTML !== html) el.innerHTML = html; });
    },
  };

  /* ---------- 8. Мои цели: несколько целей и прогресс накопления ---------- */
  var GOAL_COLORS = ["#5EEAA8", "#F4CF72", "#6BC1FF", "#FFB067", "#C48CFF", "#7DE3D6"];
  function confetti() {   // праздник, когда цель достигнута
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var box = document.createElement("div"), colors = ["#5EEAA8", "#F4CF72", "#FFFFFF", "#6BC1FF", "#FFB067"];
    box.className = "confetti";
    for (var i = 0; i < 70; i++) {
      var p = document.createElement("i");
      p.style.left = Math.random() * 100 + "%";
      p.style.background = colors[i % colors.length];
      p.style.setProperty("--dx", (Math.random() * 200 - 100) + "px");
      p.style.setProperty("--rot", (Math.random() * 900 - 450) + "deg");
      p.style.setProperty("--t", (1.6 + Math.random() * 1.4) + "s");
      p.style.animationDelay = Math.random() * .4 + "s";
      box.appendChild(p);
    }
    document.body.appendChild(box);
    setTimeout(function () { box.remove(); }, 3600);
  }
  PAGES.goals = {
    form: function () {
      var d = S.goals.draft;
      return '<p class="form-group">Новая цель</p>' +
        textField("goals", "name", "Название", d.name, true) +
        numField("goals", "price", "Цена", d.price, "₽") +
        numField("goals", "saved", "Уже есть", d.saved, "₽") +
        numField("goals", "monthly", "Откладываю в месяц", d.monthly, "₽", true) +
        '<button class="btn primary wide" type="submit">Добавить цель</button>' +
        '<p class="hint">Для расчёта срока используем ставку и инфляцию из раздела <a href="index.html">«Накопления»</a>.</p>';
    },
    read: function (f) {
      S.goals.draft = { name: val(f, "name").slice(0, 40), price: val(f, "price"), saved: val(f, "saved"), monthly: val(f, "monthly") };
    },
    onSubmit: function (f, errs) {
      var name = val(f, "name").trim();
      if (!name) invalid(f.elements.namedItem("name"), errs, "Введите название цели.");
      var price = readNumber(f.elements.price, 0.01, 1e8, false, errs);
      var saved = readNumber(f.elements.saved, 0, 1e8, false, errs, true);
      var monthly = readNumber(f.elements.monthly, 0, 1e7, false, errs, true);
      if (S.goals.list.length >= 12) invalid(f.elements.namedItem("name"), errs, "Можно добавить до 12 целей.");
      if (errs.length) return false;
      S.goals.list.push({ name: name, price: price, saved: saved, monthly: monthly });
      S.goals.draft = { name: "", price: "", saved: "", monthly: "" };
      return true;
    },
    results: function (errs) {
      var g = S.goal, list = S.goals.list;
      var examples = S.goals.examples.length ? '<div class="card"><p class="hint">Примеры из старой версии (' +
        S.goals.examples.map(function (x) { return esc(x.name); }).join(", ") +
        ') не входят в итог. <button class="inline-action" type="button" data-act="restore-examples">Включить в мои цели</button></p></div>' : "";
      if (!list.length) {
        return '<div class="card empty-goals"><h2 class="card-title">Первая цель</h2>' +
          '<p>Задайте цену и начальную сумму или перенесите данные из калькулятора. Позже можно будет записывать каждый взнос.</p>' +
          '<div class="draft-source"><p class="hint">В разделе «Накопления»</p><p class="draft-title">' +
          esc(g.name || "Без названия") + " · " + rub(F.toKop(g.price)) + '</p><button class="inline-action" type="button" data-act="copy">Заполнить форму из расчёта</button></div></div>' + examples;
      }
      var total = list.reduce(function (s, x) { return s + F.toKop(x.saved); }, 0);
      var soon = null;
      var rows = list.map(function (x, i) {
        var done = x.saved >= x.price, p = done ? 100 : Math.min(99, Math.floor(x.saved / x.price * 100));
        var m = done ? 0 : F.simulate(x.price, x.saved, x.monthly, g.rate, g.inflation).dm;
        if (!done && m !== null && (soon === null || m < soon.m)) soon = { m: m, name: x.name };
        var when = done ? '<span class="done-chip">цель достигнута</span>' : m === null ? "взноса не хватает" : "через <b>" + m + NB + "мес.</b>, " + monthLabel(m);
        return '<div class="g-row' + (done ? " done" : "") + '"><p class="g-name"><i style="--c:' + GOAL_COLORS[i % GOAL_COLORS.length] + '">' + esc(Array.from(x.name)[0].toUpperCase()) +
          "</i><span>" + esc(x.name) + '</span></p><span class="g-pct">' + num(p) + NB + "%</span>" +
          '<div class="g-bar" role="progressbar" aria-valuenow="' + Math.round(p) + '" aria-valuemin="0" aria-valuemax="100" aria-label="' + esc(x.name) + '"><span style="width:' + p.toFixed(1) + '%"></span></div>' +
          '<p class="g-meta"><span>накоплено <b>' + rub(F.toKop(x.saved)) + "</b> из " + rub(F.toKop(x.price)) + "</span><span>" + (done ? "" : "осталось <b>" + rub(F.toKop(x.price - x.saved)) + "</b>") + "</span><span>" + when + "</span></p>" +
          '<div class="g-act"><span class="input"><label class="sr" for="add' + i + '">Сколько внести в «' + esc(x.name) + '»</label><input id="add' + i + '" type="text" inputmode="decimal" placeholder="Сумма" autocomplete="off"><span class="unit">₽</span></span>' +
          '<button type="button" class="btn primary" data-act="add" data-i="' + i + '" aria-label="Внести в «' + esc(x.name) + '»">Внести</button>' +
          '<button type="button" class="btn" data-act="plan" data-i="' + i + '" aria-label="Подробный расчёт для «' + esc(x.name) + '»">Подробный расчёт</button>' +
          '<button type="button" class="btn ghost" data-act="del" data-i="' + i + '" aria-label="Удалить цель «' + esc(x.name) + '»">Удалить</button></div></div>';
      }).join("");
      var count = list.filter(function (x) { return x.saved >= x.price; }).length;
      var next = soon ? "Ближайшая покупка — «" + esc(soon.name) + "», " + monthLabel(soon.m) + "."
        : count === list.length ? "Все цели достигнуты." : "Увеличьте взносы, чтобы успеть накопить за 50 лет.";
      return errorsBox(errs) +
        '<div class="stats goal-overview"><p>Всего накоплено <strong>' + rub(total) + '</strong></p><p>' + next +
        '</p><span class="hint">Выполнено ' + count + " из " + list.length + '</span></div>' +
        '<div class="card"><div class="goals">' + rows + "</div></div>" + examples;
    },
    onClick: function (ev, rerender) {
      var b = ev.target.closest("[data-act]");
      if (!b) return;
      var act = b.dataset.act, i = +b.dataset.i, x = S.goals.list[i];
      if (act === "copy") {
        if (!copyGoal()) return;
        rerender(true);
        var name = form.elements.namedItem("name");
        name.focus({ preventScroll: true });
        form.scrollIntoView({ block: "start" });
        return;
      }
      if (act === "restore-examples") {
        if (S.goals.list.length + S.goals.examples.length > 12) {
          window.alert("Можно добавить до 12 целей. Освободите место для примеров.");
          return;
        }
        S.goals.list = S.goals.list.concat(S.goals.examples);
        S.goals.examples = [];
      } else if (!x) return;
      else if (act === "del") {
        if (!window.confirm("Удалить цель «" + x.name + "» и запись о накоплениях?")) return;
        S.goals.list.splice(i, 1);
      } else if (act === "plan") {
        Object.assign(S.goal, { name: x.name, price: x.price, start: x.saved, monthly: x.monthly });
        save(); navigate("index.html"); return;
      } else if (act === "add") {
        var inp = document.getElementById("add" + i), errors = [];
        clearError(inp);
        var v = readNumber(inp, 0.01, 1e8, false, errors);
        if (!errors.length && F.toKop(x.saved) + F.toKop(v) > 1e10) {
          invalid(inp, errors, "Общая сумма не должна превышать 100 000 000 ₽.");
        }
        if (errors.length) { inp.focus(); return; }
        var was = x.saved >= x.price;
        x.saved = (F.toKop(x.saved) + F.toKop(v)) / 100;
        if (!was && x.saved >= x.price) setTimeout(confetti, 50);
      } else return;
      save(); rerender();
      var next = box.querySelector("#add" + Math.min(i, S.goals.list.length - 1));
      (next || form.elements.namedItem("name")).focus({ preventScroll: true });
    },
  };

  /* ---------- 9. Викторина по финансовой грамотности ---------- */
  var QUIZ = [
    ["Что такое капитализация вклада?", ["Проценты прибавляются к вкладу, и дальше начисляются и на них", "Плата банку за хранение денег", "Запрет снимать деньги до конца срока", "Ставка, которая растёт каждый месяц"], 0,
      "Это «проценты на проценты». Поэтому вклад с капитализацией растёт быстрее, чем с выплатой процентов в конце срока."],
    ["Ноутбук стоит 60 000 ₽, инфляция — 4 % в год. Сколько он будет стоить примерно через год?", ["60 000 ₽", "62 400 ₽", "64 000 ₽", "84 000 ₽"], 1,
      "60 000 × 1,04 = 62 400 ₽. Пока копите, цель тоже дорожает — SDM учитывает это в расчётах."],
    ["Звонят «из службы безопасности банка» и просят назвать код из СМС. Что делать?", ["Назвать код, чтобы спасти деньги", "Положить трубку и позвонить в банк по номеру с карты", "Перевести деньги на «безопасный счёт»", "Назвать только половину кода"], 1,
      "Настоящие сотрудники банка никогда не спрашивают коды из СМС и не просят переводить деньги. Это мошенники."],
    ["Что показывает ПСК в кредитном договоре?", ["Только процентную ставку", "Полную стоимость кредита со всеми обязательными платежами", "Сумму штрафов за просрочку", "Срок кредита"], 1,
      "ПСК — полная стоимость кредита в процентах годовых. Её печатают в рамке на первой странице договора — по ней удобно сравнивать банки."],
    ["По правилу 50/30/20 какую долю дохода советуют откладывать?", ["50 %", "30 %", "20 %", "5 %"], 2,
      "50 % — на нужное, 30 % — на желания, 20 % — на накопления. Проверьте свой бюджет на вкладке «Бюджет»."],
    ["Ставка 10 % годовых. Какой вклад на год принесёт больше?", ["С выплатой процентов в конце срока", "С ежемесячной капитализацией", "Одинаково", "Зависит от суммы"], 1,
      "С капитализацией эффективная ставка — около 10,47 %, а без неё — ровно 10 %."],
    ["С какого возраста можно самостоятельно открыть вклад и распоряжаться им?", ["С 10 лет", "С 14 лет", "С 16 лет", "Только с 18 лет"], 1,
      "По статье 26 Гражданского кодекса с 14 лет можно самостоятельно вносить вклады и распоряжаться своими доходами."],
    ["Что такое аннуитетный платёж по кредиту?", ["Платёж, который уменьшается каждый месяц", "Одинаковый платёж каждый месяц", "Платёж только процентов", "Весь долг одним платежом в конце"], 1,
      "Аннуитет — одинаковая сумма каждый месяц. Именно так считает вкладка «Кредит»."],
    ["Курс доллара — 80 ₽. Сколько долларов можно купить на 8 000 ₽ по этому курсу?", ["10", "100", "1 000", "640"], 1,
      "8 000 / 80 = 100. В обменнике сумма может отличаться из-за курса продажи или комиссии."],
    ["Что лучше всего защищает накопления от инфляции?", ["Копилка дома", "Вклад со ставкой выше инфляции", "Карта без процентов на остаток", "Хранить деньги наличными в кошельке"], 1,
      "Если ставка вклада выше инфляции, деньги не теряют ценность. Нужную ставку показывает вкладка «Инфляция»."],
    ["Почему копить на мечту в криптовалюте рискованно?", ["Её цена может сильно измениться за сутки", "Её нельзя купить в интернете", "Она всегда только дешевеет", "Её запрещено хранить"], 0,
      "Цена может вырасти или упасть на 5–10 % за день. Посмотрите изменения на вкладке «Курсы»."],
    ["Каждый день вы покупаете перекус за 100 ₽. Сколько это примерно за год?", ["3 650 ₽", "12 000 ₽", "36 500 ₽", "100 000 ₽"], 2,
      "100 × 365 = 36 500 ₽. Мелкие траты складываются в большие суммы — проверьте на вкладке «Мелкие траты»."],
  ];
  function quizScore() { return S.quiz.answers.filter(function (a, i) { return a === QUIZ[i][2]; }).length; }
  PAGES.quiz = {
    form: function () {
      var q = S.quiz, bars = QUIZ.map(function (x, i) {
        var a = q.answers[i];
        return "<i class=\"" + (a === undefined ? (i === q.i ? "now" : "") : a === x[2] ? "ok" : "no") + "\"></i>";
      }).join("");
      return '<p class="form-group">Прогресс</p><div class="q-progress" aria-hidden="true">' + bars + "</div>" +
        '<div class="field wide"><span class="label">Верных ответов</span><strong style="font-size:1.1rem;font-variant-numeric:tabular-nums">' + quizScore() + " из " + QUIZ.length + "</strong></div>" +
        '<div class="field wide"><span class="label">Лучший результат</span><strong style="font-size:1.1rem">' + q.best + " из " + QUIZ.length + "</strong></div>" +
        (q.i < QUIZ.length && q.answers.length ? '<button class="btn wide" type="button" data-quiz="restart">Начать заново</button>' : "");
    },
    read: function () {},
    results: function () {
      var q = S.quiz;
      if (q.i >= QUIZ.length) {
        var sc = quizScore(), missed = QUIZ.length - sc;
        var review = QUIZ.map(function (x, i) {
          var ok = q.answers[i] === x[2];
          return '<li class="' + (ok ? "ok" : "no") + '"><span>' + (ok ? "✓" : "✗") + "</span><div>" + esc(x[0]) +
            (ok ? "" : '<br><small class="hint">Ваш ответ — ' + esc(x[1][q.answers[i]]) + "</small>") +
            '<br><small class="hint">Верный ответ — ' + esc(x[1][x[2]]) + "</small>" +
            (ok ? "" : '<p class="review-note">' + esc(x[3]) + "</p>") + "</div></li>";
        }).join("");
        return '<div class="stats"><div class="stat win"><span class="stat-k">Результат</span><strong>' + sc + " из " + QUIZ.length + '</strong><span class="stat-sub">' + (missed ? "Ошибок — " + missed : "Все ответы верные") + "</span></div>" +
          '<div class="stat"><span class="stat-k">Лучший результат</span><strong>' + q.best + " из " + QUIZ.length + "</strong></div></div>" +
          '<div class="card"><div class="card-head"><h2 class="card-title">Разбор ответов</h2><button class="btn primary" type="button" data-quiz="restart">Пройти ещё раз</button></div><ul class="q-review">' + review + "</ul></div>";
      }
      var x = QUIZ[q.i], a = q.answers[q.i], answered = a !== undefined;
      var opts = x[1].map(function (o, k) {
        var cls = answered ? (k === x[2] ? " right" : k === a ? " wrong" : "") : "";
        return '<button type="button" class="q-opt' + cls + '" data-opt="' + k + '"' + (answered ? " disabled" : "") + "><b>" + "АБВГ"[k] + "</b>" + esc(o) + "</button>";
      }).join("");
      return '<div class="card" aria-live="polite"><p class="q-num">Вопрос ' + (q.i + 1) + " из " + QUIZ.length + '</p><h2 class="q-text">' + esc(x[0]) + '</h2><div class="q-opts">' + opts + "</div>" +
        (answered ? '<div class="q-expl"><strong class="' + (a === x[2] ? "accent" : "") + '"' + (a === x[2] ? "" : ' style="color:var(--bad)"') + ">" + (a === x[2] ? "Верно!" : "Не совсем.") + "</strong>" + esc(x[3]) + "</div>" +
          '<button class="btn primary q-next" type="button" data-quiz="next">' + (q.i + 1 < QUIZ.length ? "Следующий вопрос" : "Узнать результат") + "</button>" : "") + "</div>";
    },
    onClick: function (ev, rerender) {
      var q = S.quiz, t = ev.target.closest && ev.target.closest("[data-opt],[data-quiz]");
      if (!t) return;
      if (t.hasAttribute("data-opt")) {
        if (q.answers[q.i] !== undefined) return;
        q.answers[q.i] = +t.getAttribute("data-opt");
      } else if (t.getAttribute("data-quiz") === "next") {
        q.i++;
        if (q.i >= QUIZ.length) { var sc = quizScore(); if (sc > q.best) q.best = sc; if (sc >= 9) setTimeout(confetti, 100); }
      } else if (t.getAttribute("data-quiz") === "restart") {
        q.i = 0; q.answers = [];
      }
      save(); rerender(true);
      var next = document.querySelector(".q-next, .q-opt:not([disabled])");
      if (t.hasAttribute("data-opt")) {
        var explanation = box.querySelector(".q-expl");
        if (explanation) {
          explanation.tabIndex = -1;
          explanation.focus({ preventScroll: true });
          explanation.scrollIntoView({ block: "nearest" });
        }
      } else {
        var target = box.querySelector(".q-num, .stats");
        if (target) target.scrollIntoView({ block: "nearest" });
        if (next) next.focus({ preventScroll: true });
        else {
          var again = box.querySelector("[data-quiz=restart]");
          if (again) again.focus({ preventScroll: true });
        }
      }
    },
  };

  /* ================================================================ ЗАПУСК СТРАНИЦЫ
     Вкладки переключаются без перезагрузки: скрипт берёт с сервера нужную страницу и заменяет только
     содержимое (main). Шапка и курсы остаются на месте и не начинают всё заново. */
  var key, page, form, box, liveFn = null, timer = null;
  var menu = document.querySelector(".menu-toggle");
  var sections = document.getElementById("sections");
  function expandMenu(open) {
    menu.setAttribute("aria-expanded", String(open));
    sections.classList.toggle("expanded", open);
    if (!open) revealTab();
  }
  menu.addEventListener("click", function () { expandMenu(!sections.classList.contains("expanded")); });
  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape" && sections.classList.contains("expanded")) {
      expandMenu(false);
      menu.focus();
    }
  });
  document.addEventListener("click", function (ev) {
    if (sections.classList.contains("expanded") && !menu.contains(ev.target)) expandMenu(false);
  });
  document.addEventListener("focusin", function (ev) {
    if (sections.classList.contains("expanded") && !sections.contains(ev.target) && ev.target !== menu) expandMenu(false);
  });

  function mount(k) {                   // нарисовать форму и результаты вкладки k
    clearTimeout(timer);
    timer = null;
    tableOpen = false;
    tableX = tableY = 0;
    monthlyResult = null;
    key = k; page = PAGES[k];
    form = document.getElementById("form"); box = document.getElementById("results");
    storageNotice();
    revealTab();
    if (liveFn && typeof Live !== "undefined") { Live.off(liveFn); liveFn = null; }
    if (typeof Live !== "undefined") Live.start({ spark: k === "rates" });
    if (!page || !form || !box) return;
    box.setAttribute("aria-live", key === "rates" ? "off" : "polite");
    F.setTaxFree(S.tax.free);
    if (page.live) { liveFn = page.live; Live.on(liveFn); }
    rerender(true);
    bind();
  }

  function revealTab() {
    var current = document.querySelector(".nav [aria-current]");
    if (current) {
      var nav = current.parentNode;
      if (current.offsetLeft + current.offsetWidth - nav.scrollLeft > nav.clientWidth ||
          current.offsetLeft - nav.scrollLeft < 0) {
        nav.scrollLeft = current.offsetLeft - (nav.clientWidth - current.offsetWidth) / 2;
      }
    }
  }

  // Оставляем столько подписей, сколько помещается на оси.
  function fitAxes() {
    // Числа разной длины и системный масштаб шрифта влияют на ширину оси.
    var chart = box.querySelector(".chart");
    if (chart) {
      var labels = chart.querySelectorAll(".y-axis span");
      var min = Math.max.apply(null, Array.from(labels, function (el) { return el.offsetWidth; })) + 12;
      chart.style.setProperty("--axis", min + "px");
      var dot = chart.querySelector(".dot-label");
      if (dot) {
        var plot = chart.querySelector(".plot");
        var x = dot.offsetLeft, width = dot.offsetWidth + 10;
        dot.style.visibility = width > Math.max(x, plot.clientWidth - x) ? "hidden" : "";
        dot.classList.toggle("left", x + width > plot.clientWidth || (x > plot.clientWidth * 0.7 && x >= width));
      }
    }
    box.querySelectorAll(".bar-track").forEach(function (track) {
      var size = track.querySelector(".bar-val").offsetWidth;
      track.style.marginRight = "max(6rem, " + (size + 12) + "px)";
    });
    [".x-axis", ".col-labels"].forEach(function (selector) {
      var ticks = Array.from(box.querySelectorAll(selector + " span")).filter(function (e) {
        return e.textContent && e.offsetWidth;
      });
      if (ticks.length < 2) return;
      var right = -Infinity;
      var last = ticks[ticks.length - 1];
      var lastLeft = last.getBoundingClientRect().right - last.scrollWidth;
      ticks.forEach(function (tick, index) {
        var rect = tick.getBoundingClientRect();
        var hide = index > 0 && tick !== last &&
          (rect.left < right + 8 || rect.right > lastLeft - 8);
        tick.style.visibility = hide ? "hidden" : "";
        if (!hide) right = Math.max(rect.right, rect.left + tick.scrollWidth);
      });
    });
  }
  window.addEventListener("resize", function () { revealTab(); fitAxes(); });
  if (typeof ResizeObserver !== "undefined") {
    // Масштаб текста в браузере может измениться без события resize.
    var sizeObserver = new ResizeObserver(function () { if (box) fitAxes(); });
    sizeObserver.observe(document.querySelector(".top-in"));
  }

  // Переход на другую вкладку: загружаем страницу, меняем содержимое, заголовок вкладки браузера и меню
  function samePath(a, b) { return a.replace(/\/$/, "/index.html") === b.replace(/\/$/, "/index.html"); }
  // При открытии index.html с диска не загружаем соседние файлы через fetch.
  // Все расчёты остаются в одном документе, раздел определяется по фрагменту URL.
  var local = location.protocol === "file:" && document.getElementById("local-sections");
  var home = local && document.querySelector("main").cloneNode(true);
  var homeTitle = document.title;
  function showLocal() {
    var slug = location.hash.slice(1);
    var info = Array.from(local.content.children).find(function (x) { return x.id === slug; });
    var k = info ? slug : "goal";
    if (timer !== null) recalc();
    var main = home.cloneNode(true);
    if (info) {
      var intro = info.cloneNode(true);
      intro.removeAttribute("id");
      main.querySelector(".intro").replaceWith(intro);
      main.querySelector(".layout").classList.toggle("wide-form", k === "expenses");
      main.querySelector("form").classList.toggle("expenses-form", k === "expenses");
    }
    document.title = info ? info.dataset.title : homeTitle;
    document.body.dataset.page = k;
    document.querySelectorAll(".nav a").forEach(function (a) {
      if (a.getAttribute("href") === (k === "goal" ? "index" : k) + ".html") a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    document.querySelector("main").replaceWith(main);
    window.scrollTo(0, 0);
    var title = main.querySelector("h1");
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
    mount(k);
  }
  var navigationId = 0;
  function go(url, push) {
    var requestId = ++navigationId;
    if (timer !== null) recalc();
    if (location.protocol === "file:") { location.href = url; return; }
    var u = new URL(url, location.href);
    fetch(u.pathname, { credentials: "same-origin" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.text();
    }).then(function (html) {
      if (requestId !== navigationId) return;
      var doc = new DOMParser().parseFromString(html, "text/html");
      var main = doc.querySelector("main"), k = doc.body.getAttribute("data-page");
      if (!main || !PAGES[k]) throw new Error("нет страницы");
      if (push) history.pushState({ page: k }, "", u.pathname);
      document.title = doc.title;
      var d1 = document.querySelector('meta[name="description"]'), d2 = doc.querySelector('meta[name="description"]');
      if (d1 && d2) d1.setAttribute("content", d2.getAttribute("content"));
      document.body.setAttribute("data-page", k);
      document.querySelectorAll(".nav a").forEach(function (a) {
        if (samePath(new URL(a.href).pathname, u.pathname)) a.setAttribute("aria-current", "page");
        else a.removeAttribute("aria-current");
      });
      main = document.adoptNode(main);
      main.classList.add("enter");
      document.querySelector("main").replaceWith(main);
      window.scrollTo(0, 0);
      var h1 = main.querySelector("h1");
      if (h1) { h1.setAttribute("tabindex", "-1"); h1.focus({ preventScroll: true }); }   // для экранных дикторов
      mount(k);
    }).catch(function () { if (requestId === navigationId) location.href = u.href; });   // что-то пошло не так — обычный переход
  }
  function navigate(url) {
    if (!local) { go(url, true); return; }
    var slug = url.replace(/\.html$/, "");
    if (slug === (key === "goal" ? "index" : key)) window.scrollTo(0, 0);
    else location.hash = slug;
  }
  document.addEventListener("click", function (ev) {
    var a = ev.target.closest && ev.target.closest("a[href]");
    if (!a || ev.defaultPrevented || ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || a.target) return;
    if (a.hasAttribute("download")) return;
    if (local && /^[a-z]+\.html$/.test(a.getAttribute("href"))) {
      ev.preventDefault();
      navigate(a.getAttribute("href"));
      return;
    }
    if (location.protocol === "file:") return;
    var u = new URL(a.href, location.href);
    if (u.origin !== location.origin || u.hash || !/\/([\w-]+\.html)?$/.test(u.pathname)) return;
    ev.preventDefault();
    if (samePath(u.pathname, location.pathname)) { navigationId++; window.scrollTo(0, 0); return; }
    go(u.href, true);
  });
  if (local) window.addEventListener("hashchange", showLocal);
  else if (location.protocol !== "file:") window.addEventListener("popstate", function () { go(location.href, false); });   // кнопки «назад» и «вперёд»

  var tableOpen = false, tableX = 0, tableY = 0;

  function renderResults(errors) {
    var old = box.querySelector("details.months");
    if (old) {
      tableOpen = old.open;
      var scroll = old.querySelector(".table-wrap");
      tableX = scroll.scrollLeft;
      tableY = scroll.scrollTop;
    }
    box.innerHTML = errors.length ? errorsBox(["Исправьте отмеченные поля, чтобы увидеть расчёт."]) : page.results([]);
    if (key === "goal") {
      document.getElementById("jump").hidden = !!errors.length;
      bindChart();
    }
    fitAxes();
    var table = box.querySelector("details.months");
    if (!table) return;
    if (tableOpen) {
      table.open = true;
      showMonths();
      var area = table.querySelector(".table-wrap");
      area.scrollLeft = tableX;
      area.scrollTop = tableY;
    }
    table.addEventListener("toggle", function () { if (table.open) showMonths(); });
  }

  function clearFormErrors() {
    form.querySelectorAll("[aria-invalid]").forEach(clearError);
  }

  // Данные других вкладок должны видеть только полностью проверенный расчёт.
  function recalc() {
    clearTimeout(timer);
    timer = null;
    if (key === "goals") {
      page.read(form, []);
      save();
      return true;
    }
    clearFormErrors();
    var prev = S[key], free = S.tax.free, errors = [];
    S[key] = Object.assign({}, prev);
    page.read(form, errors);
    if (errors.length) {
      S[key] = prev;
      S.tax.free = free;
      F.setTaxFree(free);
    } else save();
    renderResults(errors);
    return !errors.length;
  }

  function rerender(withForm) {
    if (withForm) form.innerHTML = page.form();
    renderResults([]);
  }

  function copyGoal() {
    var g = S.goal, draft = S.goals.draft;
    var fields = { name: g.name, price: g.price, saved: g.start, monthly: g.monthly };
    if (Object.keys(fields).some(function (k) { return String(draft[k]).trim() && fv(draft[k]) !== fv(fields[k]); }) &&
        !window.confirm("Заменить незаконченные данные в форме «Новая цель» этим расчётом?")) return false;
    S.goals.draft = fields;
    save();
    return true;
  }
  function transferGoal() {
    if (!recalc()) { form.querySelector("[aria-invalid]").focus(); return; }
    if (copyGoal()) navigate("goals.html");
  }

  function bind() {
    var retry = form.querySelector("#retry-quotes");
    if (retry) retry.addEventListener("click", Live.retry);
    var transfer = form.querySelector("#transfer-goal");
    if (transfer) transfer.addEventListener("click", transferGoal);
    box.addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-fill]");
      if (!b || key !== "deposits") return;
      if (!recalc()) { form.querySelector("[aria-invalid]").focus(); return; }
      var o = SBER.deposits[+b.getAttribute("data-fill")], slot = S.deposits.offers.length - 1;
      S.deposits.offers[slot].name = o.name.replace(/[«»]/g, "").slice(0, 40);
      save();
      rerender(true);
      var fs = form.querySelectorAll(".offer")[slot], inp = document.getElementById("dep-rate" + slot);
      if (fs) fs.classList.add("filled");
      if (inp) { inp.focus(); inp.select(); inp.scrollIntoView({ block: "center" }); }
    });
    form.addEventListener("input", function (ev) {
      clearTimeout(timer);
      if (key === "goals") {
        clearError(ev.target);
        recalc();
      } else {
        timer = setTimeout(recalc, 180);
      }
    });
    form.addEventListener("change", function (ev) {
      if (ev.target.tagName === "SELECT") recalc();
    });
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      clearTimeout(timer);
      if (!page.onSubmit) {
        if (!recalc()) form.querySelector("[aria-invalid]").focus();
        return;
      }
      clearFormErrors();
      var errors = [];
      page.read(form, errors);
      if (!page.onSubmit(form, errors)) {
        form.querySelector("[aria-invalid]").focus();
        return;
      }
      save();
      rerender(true);
      var added = box.querySelector(".g-row:last-child");
      if (added) {
        added.tabIndex = -1;
        added.focus({ preventScroll: true });
        added.scrollIntoView({ block: "nearest" });
      }
    });
    // кнопки внутри результатов (мои цели, викторина) и в форме (викторина: «Начать заново»)
    if (page.onClick) {
      box.addEventListener("click", function (ev) { page.onClick(ev, rerender); });
      form.addEventListener("click", function (ev) { page.onClick(ev, rerender); });
      box.addEventListener("keydown", function (ev) {   // Enter в поле «Сумма» у цели = «Внести»
        if (ev.key !== "Enter" || !ev.target.id || ev.target.id.indexOf("add") !== 0) return;
        ev.preventDefault();
        var b = box.querySelector('[data-act="add"][data-i="' + ev.target.id.slice(3) + '"]');
        if (b) b.click();
      });
    }
    if (key === "goal") {
      document.getElementById("jump").addEventListener("click", function () {
        if (timer !== null && !recalc()) { form.querySelector("[aria-invalid]").focus(); return; }
        box.tabIndex = -1;
        box.focus({ preventScroll: true });
        box.scrollIntoView({ block: "start" });
      });
      box.addEventListener("click", function (ev) {
        var apply = ev.target.closest("[data-payment]");
        if (!apply) return;
        if (timer !== null) { recalc(); return; }
        var monthly = form.elements.monthly;
        monthly.value = apply.dataset.payment;
        recalc();
        monthly.focus({ preventScroll: true });
        monthly.scrollIntoView({ block: "nearest" });
      });
    }
  }

  window.addEventListener("pagehide", function () { if (timer !== null) recalc(); });
  if (location.protocol !== "file:") history.replaceState({ page: document.body.getAttribute("data-page") }, "");
  if (local && location.hash) showLocal();
  else mount(document.body.getAttribute("data-page"));
})();
