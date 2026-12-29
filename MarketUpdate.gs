// Daily market update to your own WhatsApp. Run setup() once, then testNow().
const IST = 'Asia/Kolkata';
const UK = 'Europe/London';
const STOCKS = [
  ['Name', 'Price code', 'News words'],
  ['HAL', 'NSE:HAL', 'Hindustan Aeronautics'],
  ['Reliance Industries', 'NSE:RELIANCE', 'Reliance Industries'],
  ['Tata Motors (commercial)', 'NSE:TMCV', 'Tata Motors commercial vehicles'],
  ['Tata Motors Passenger', 'NSE:TMPV', 'Tata Motors Passenger Vehicles'],
  ['Adani Enterprises', 'NSE:ADANIENT', 'Adani Enterprises'],
  ['NSE (listed on BSE 544937)', 'BOM:544937', 'National Stock Exchange of India'],
  ['GHCL', 'NSE:GHCL', 'GHCL Limited'],
  ['Adani Ports', 'NSE:ADANIPORTS', 'Adani Ports'],
  ['InterGlobe Aviation', 'NSE:INDIGO', 'IndiGo airline']
];

function setup() {
  const ss = SpreadsheetApp.getActive();
  ss.setSpreadsheetTimeZone(IST);
  if (!ss.getSheetByName('Stocks')) {
    ss.insertSheet('Stocks').getRange(1, 1, STOCKS.length, 3).setValues(STOCKS);
  }
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('savePrices').timeBased().everyDays(1).atHour(13).nearMinute(0).inTimezone(IST).create();
  ScriptApp.newTrigger('sendReport').timeBased().everyDays(1).atHour(8).nearMinute(30).inTimezone(UK).create();
  Logger.log('Setup done: Stocks tab and 2 daily timers are ready.');
}

function savePrices() {
  if (isWeekend_()) return;
  withLock_(function () { takeAndSave_(); });
}

function sendReport() {
  if (isWeekend_()) return;
  withLock_(function () {
    const props = PropertiesService.getScriptProperties();
    if (props.getProperty('SENT') === today_()) return;
    let data = JSON.parse(props.getProperty('PRICES') || 'null');
    if (!data || data.date !== today_()) data = takeAndSave_();
    if (deliver_(buildReport_(data, []), [])) props.setProperty('SENT', today_());
  });
}

// Sends straight away. Does not stop the normal daily message.
function testNow() {
  withLock_(function () {
    const failed = [];
    const data = takePrices_();
    const ok = deliver_(buildReport_(data, failed), failed);
    Logger.log(ok ? 'Report sent.' : 'Report NOT sent.');
    Logger.log(failed.length ? 'Failed:\n- ' + failed.join('\n- ') : 'Nothing failed.');
  });
}

// ---------- Prices ----------

function takeAndSave_() {
  const data = takePrices_();
  PropertiesService.getScriptProperties().setProperty('PRICES', JSON.stringify(data));
  return data;
}

function readStocks_() {
  const sheet = SpreadsheetApp.getActive().getSheetByName('Stocks');
  if (!sheet) throw new Error('No "Stocks" tab. Run setup() first.');
  return sheet.getDataRange().getValues().slice(1)
    .map(function (r) { return { name: String(r[0]).trim(), code: String(r[1]).trim(), words: String(r[2]).trim() }; })
    .filter(function (s) { return s.name && s.code; });
}

function takePrices_() {
  const stocks = readStocks_();
  const ss = SpreadsheetApp.getActive();
  const calc = ss.getSheetByName('Calc') || ss.insertSheet('Calc').hideSheet();
  calc.clear();
  SpreadsheetApp.flush();
  const range = calc.getRange(1, 1, stocks.length, 3);
  range.setFormulas(stocks.map(function (s) {
    return ['price', 'closeyest', 'tradetime'].map(function (field) {
      return '=GOOGLEFINANCE("' + s.code.replace(/"/g, '') + '","' + field + '")';
    });
  }));
  let values;
  for (let i = 0; i < 10; i++) { // wait up to 30 seconds for Google Finance
    SpreadsheetApp.flush();
    Utilities.sleep(3000);
    values = range.getValues();
    const ready = values.every(function (r) {
      return typeof r[0] === 'number' && typeof r[1] === 'number' && r[2] instanceof Date;
    });
    if (ready) break;
  }

  const prices = {};
  let nseSeen = false, nseToday = false;
  stocks.forEach(function (s, i) {
    const price = values[i][0], prev = values[i][1], time = values[i][2];
    const isToday = time instanceof Date && fmt_(time, IST, 'yyyy-MM-dd') === today_();
    if (/^NSE:/i.test(s.code) && time instanceof Date) {
      nseSeen = true;
      if (isToday) nseToday = true;
    }
    // Only a price traded today is accepted.
    prices[s.code] = {
      price: isToday && typeof price === 'number' ? price : null,
      prev: isToday && typeof prev === 'number' ? prev : null
    };
  });

  const closed = isWeekend_() || (nseSeen && !nseToday);
  return {
    date: today_(),
    time: fmt_(new Date(), IST, 'h:mm a'),
    closed: closed,
    prices: prices,
    gold: closed ? null : gold_()
  };
}

// Nearest MCX Gold contract: the 5th of Feb/Apr/Jun/Aug/Oct/Dec (Friday before, if a weekend).
function goldExpiry_() {
  const today = today_();
  const year = Number(today.slice(0, 4));
  for (let y = year; y <= year + 1; y++) {
    for (let m = 1; m < 12; m += 2) {
      const d = new Date(Date.UTC(y, m, 5));
      while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1);
      if (fmt_(d, 'UTC', 'yyyy-MM-dd') >= today) return d;
    }
  }
}

// At most one request a day; the result (good or bad) is remembered for that day only.
function gold_() {
  const props = PropertiesService.getScriptProperties();
  const saved = JSON.parse(props.getProperty('GOLD') || 'null');
  if (saved && saved.date === today_()) return saved;

  const expiry = goldExpiry_();
  const gold = { date: today_(), month: fmt_(expiry, 'UTC', 'MMM yyyy'), price: null, prev: null, error: '' };
  try {
    const url = 'https://priceapi.moneycontrol.com/pricefeed/mcx/commodityfuture/GOLD?expiry=' +
      fmt_(expiry, 'UTC', 'ddMMMyyyy').toUpperCase();
    const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error('moneycontrol replied with code ' + res.getResponseCode());
    const d = JSON.parse(res.getContentText()).data;
    if (!d) throw new Error('moneycontrol sent no data');
    const price = number_(d.pricecurrent || d.lastPrice || d.lastprice);
    const prev = number_(d.priceprevclose || d.prevclose || d.previousclose);
    if (!price || !prev) throw new Error('price fields not found. Fields seen: ' + Object.keys(d).join(',').slice(0, 300));
    const epoch = Number(d.lastupd_epoch);
    if (epoch && fmt_(new Date(epoch * 1000), IST, 'yyyy-MM-dd') !== today_()) throw new Error('price is not from today');
    gold.price = price;
    gold.prev = prev;
  } catch (e) {
    gold.error = String(e.message || e).slice(0, 400);
  }
  props.setProperty('GOLD', JSON.stringify(gold));
  return gold;
}

// ---------- Report ----------

// Short names so the table fits a phone screen (10 letters or fewer).
const SHORT = {
  'NSE:HAL': 'HAL', 'NSE:RELIANCE': 'Reliance', 'NSE:TMCV': 'Tata CV', 'NSE:TMPV': 'Tata PV',
  'NSE:ADANIENT': 'Adani Ent', 'BOM:544937': 'NSE', 'NSE:GHCL': 'GHCL',
  'NSE:ADANIPORTS': 'AdaniPorts', 'NSE:INDIGO': 'IndiGo'
};

// The ``` marks make WhatsApp use equal-width letters, so the columns line up.
function buildReport_(data, failed) {
  if (data.closed) return ['Market closed today'];
  const rows = [row_('#', 'Stock', 'Today', 'Prev')];
  readStocks_().forEach(function (s, i) {
    const p = data.prices[s.code] || {};
    if (!p.price) failed.push('Price for ' + s.name + ' (' + s.code + ')');
    rows.push(row_(i + 1, SHORT[s.code] || s.name,
      p.price ? money_(p.price) : 'n/a', p.prev ? money_(p.prev) : 'n/a'));
  });
  const g = data.gold;
  if (g.error) failed.push('Gold: ' + g.error);
  const gold = 'MCX Gold ' + g.month + ' (per 10g)\n' +
    (g.price ? 'Today: Rs ' + money_(g.price) + '\nPrev close: Rs ' + money_(g.prev) : 'unavailable');
  return ['Market Update: ' + fmt_(new Date(), IST, 'dd MMM yyyy') + '\nPrices in Rs as at ' + data.time + ' IST\n' +
    '```\n' + rows.join('\n') + '\n```\n' + gold];
}

function row_(no, name, price, prev) {
  return String(no).padEnd(2) + ' ' + String(name).slice(0, 10).padEnd(10) + ' ' +
    String(price).padStart(9) + ' ' + String(prev).padStart(9);
}

function deliver_(blocks, failed) {
  try {
    sendWhatsApp_(blocks);
    return true;
  } catch (e) {
    failed.push('WhatsApp: ' + e.message);
  }
  try {
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Market Update (WhatsApp failed)', blocks.join('\n'),
      { htmlBody: '<pre>' + blocks.join('\n').replace(/```\n?/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</pre>' });
    failed.push('(The report was emailed to you instead.)');
    return true;
  } catch (e) {
    failed.push('Email: ' + e.message);
    return false;
  }
}

function sendWhatsApp_(blocks) {
  const props = PropertiesService.getScriptProperties();
  const phone = props.getProperty('PHONE'), key = props.getProperty('APIKEY');
  if (!phone || !key) throw new Error('PHONE or APIKEY is missing in Script Properties');
  const base = 'https://api.callmebot.com/whatsapp.php?phone=' + encodeURIComponent(phone.trim()) +
    '&apikey=' + encodeURIComponent(key.trim()) + '&text=';

  const messages = [];
  let current = '';
  blocks.forEach(function (block) {
    const joined = current ? current + '\n' + block : block;
    if (current && (base + encodeURIComponent(joined)).length > 2000) {
      messages.push(current);
      current = block;
    } else {
      current = joined;
    }
  });
  messages.push(current);

  messages.forEach(function (text, i) {
    if (i) Utilities.sleep(10000);
    let code, body;
    try {
      const res = UrlFetchApp.fetch(base + encodeURIComponent(text), { muteHttpExceptions: true });
      code = res.getResponseCode();
      body = res.getContentText().replace(/<[^>]*>/g, ' ');
    } catch (e) {
      throw new Error('could not reach CallMeBot'); // the original error would show your key
    }
    if (code !== 200 || !/queued|message sent/i.test(body)) {
      throw new Error('CallMeBot did not confirm message ' + (i + 1) + ' (code ' + code + ')');
    }
  });
}

// ---------- Helpers ----------

function fmt_(date, zone, pattern) { return Utilities.formatDate(date, zone, pattern); }
function today_() { return fmt_(new Date(), IST, 'yyyy-MM-dd'); }
function isWeekend_() { return Number(fmt_(new Date(), IST, 'u')) > 5; }
function number_(v) { return Number(String(v || '').replace(/,/g, '')) || null; }

// Indian style: 1,23,456.78
function money_(n) {
  const parts = n.toFixed(2).split('.');
  const head = parts[0].slice(0, -3), tail = parts[0].slice(-3);
  return (head ? head.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' : '') + tail + '.' + parts[1];
}

function withLock_(work) {
  const lock = LockService.getScriptLock();
  lock.waitLock(300000);
  try { work(); } finally { lock.releaseLock(); }
}
