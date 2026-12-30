// My Net Worth: one private dashboard for investments, loans and insurance.
// Use a NEW Google Sheet for this (not the market update sheet). Run setup() once.
const IST = 'Asia/Kolkata';
const NAV_URL = 'https://www.amfiindia.com/spages/NAVAll.txt';
const ROWS = 200; // rows that get the automatic share price formulas

// Tab name -> column headings. Type your data below the headings.
const TABS = {
  Bank: ['Bank', 'Account type', 'Last 4 digits', 'Balance', 'As on date'],
  Loans: ['Lender', 'Loan type', 'Last 4 digits', 'Outstanding', 'EMI', 'Interest % p.a.', 'As on date'],
  MutualFunds: ['Scheme name', 'ISIN or AMFI code', 'Folio', 'Units', 'Amount invested'],
  Shares: ['Company', 'Price code (NSE:HAL)', 'Quantity', 'Average buy price', 'Manual price (only if no auto price)', 'Auto price', 'Price time', 'Previous close'],
  PPF: ['Bank / Post office', 'Last 4 digits', 'Amount deposited', 'Balance', 'As on date'],
  NPS: ['Tier', 'PRAN last 4 digits', 'Amount contributed', 'Current value', 'As on date'],
  MedicalInsurance: ['Insurer', 'Policy name', 'Last 4 digits', 'Members covered', 'Sum insured', 'Yearly premium', 'Renewal date'],
  LifeInsurance: ['Insurer', 'Policy name', 'Last 4 digits', 'Life assured', 'Sum assured', 'Yearly premium', 'Next due date', 'Maturity date']
};

function setup() {
  const ss = SpreadsheetApp.getActive();
  ss.setSpreadsheetTimeZone(IST);
  Object.keys(TABS).forEach(function (name) {
    if (ss.getSheetByName(name)) return; // never overwrite your data
    const sheet = ss.insertSheet(name);
    const heads = TABS[name];
    sheet.getRange(1, 1, 1, heads.length).setValues([heads]).setFontWeight('bold').setBackground('#e8eefc');
    sheet.setFrozenRows(1);
    sheet.setColumnWidths(1, heads.length, 150);
    // Keep leading zeros in last-4-digit and folio columns.
    heads.forEach(function (h, i) {
      if (/digits|Folio|ISIN/.test(h)) sheet.getRange(2, i + 1, ROWS, 1).setNumberFormat('@');
    });
  });
  setPriceFormulas_(ss.getSheetByName('Shares'));
  Logger.log('Setup done. Fill the tabs, then Deploy > New deployment > Web app.');
}

// Writes only the automatic columns F to H, so it is safe to run again.
function setPriceFormulas_(sheet) {
  sheet.getRange(1, 6, 1, 3).setValues([TABS.Shares.slice(5)]).setFontWeight('bold').setBackground('#e8eefc');
  const formulas = [];
  for (let r = 2; r <= ROWS + 1; r++) {
    formulas.push(['price', 'tradetime', 'closeyest'].map(function (field) {
      return '=IF(B' + r + '="","",IFERROR(GOOGLEFINANCE(B' + r + ',"' + field + '"),""))';
    }));
  }
  sheet.getRange(2, 6, ROWS, 3).setFormulas(formulas);
  sheet.getRange(2, 7, ROWS, 1).setNumberFormat('dd-mmm-yyyy hh:mm');
}

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('My Net Worth')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// Called by the screen. Returns everything it shows.
function getData() {
  const warnings = [];
  const bank = read_('Bank', function (r) {
    return { name: join_(r[0], r[1], r[2]), value: num_(r[3]), asOn: date_(r[4]) };
  });
  const loans = read_('Loans', function (r) {
    return { name: join_(r[0], r[1], r[2]), value: num_(r[3]), emi: num_(r[4]), rate: num_(r[5]), asOn: date_(r[6]) };
  });
  const ppf = read_('PPF', function (r) {
    return { name: join_(r[0], 'PPF', r[1]), invested: num_(r[2]), value: num_(r[3]), asOn: date_(r[4]) };
  });
  const nps = read_('NPS', function (r) {
    return { name: join_('NPS', r[0], r[1]), invested: num_(r[2]), value: num_(r[3]), asOn: date_(r[4]) };
  });
  const medical = read_('MedicalInsurance', function (r) {
    return { name: join_(r[0], r[1], r[2]), who: String(r[3]), cover: num_(r[4]), premium: num_(r[5]), due: date_(r[6]), days: daysLeft_(r[6]) };
  });
  const life = read_('LifeInsurance', function (r) {
    return { name: join_(r[0], r[1], r[2]), who: String(r[3]), cover: num_(r[4]), premium: num_(r[5]), due: date_(r[6]), days: daysLeft_(r[6]), maturity: date_(r[7]) };
  });
  const shares = read_('Shares', function (r) {
    const name = String(r[0] || r[1]), qty = num_(r[2]), cost = qty * num_(r[3]);
    const manual = num_(r[4]), close = closing_(r[5], r[6], r[7]), auto = close.price;
    const price = auto || manual;
    if (!price) warnings.push('No price for ' + name + '. It is counted at cost.');
    return {
      name: name, qty: qty, invested: cost, price: price || null,
      value: price ? qty * price : cost,
      asOn: auto ? close.asOn : (manual ? 'manual price' : '')
    };
  }, 2);
  const funds = read_('MutualFunds', function (r) {
    return { name: String(r[0]), code: String(r[1]).trim().toUpperCase(), units: num_(r[3]), invested: num_(r[4]) };
  });

  const navs = getNavs_(funds.map(function (f) { return f.code; }), warnings);
  funds.forEach(function (f) {
    const n = navs[f.code];
    if (!n) warnings.push('No NAV for ' + (f.name || f.code) + '. It is counted at cost.');
    f.nav = n ? n.nav : null;
    f.asOn = n ? n.date : '';
    f.value = n ? f.units * n.nav : f.invested;
  });

  const totals = {
    bank: sum_(bank, 'value'),
    loans: sum_(loans, 'value'),
    fundsInvested: sum_(funds, 'invested'),
    funds: sum_(funds, 'value'),
    sharesInvested: sum_(shares, 'invested'),
    shares: sum_(shares, 'value'),
    ppf: sum_(ppf, 'value'),
    nps: sum_(nps, 'value'),
    medical: sum_(medical, 'cover'),
    life: sum_(life, 'cover')
  };
  // Insurance cover is not an asset, so it is not added here.
  totals.assets = totals.bank + totals.funds + totals.shares + totals.ppf + totals.nps;
  totals.net = totals.assets - totals.loans;

  return {
    totals: totals, warnings: warnings,
    bank: bank, loans: loans, funds: funds, shares: shares, ppf: ppf, nps: nps, medical: medical, life: life,
    updated: Utilities.formatDate(new Date(), IST, 'dd MMM yyyy, h:mm a'),
    sheetUrl: SpreadsheetApp.getActive().getUrl()
  };
}

// ---------- Mutual fund NAV (AMFI, the official source) ----------

// Downloads AMFI's daily file. If that fails, the last saved NAV is used with its own date.
function getNavs_(codes, warnings) {
  codes = codes.filter(String);
  if (!codes.length) return {};
  const props = PropertiesService.getScriptProperties();
  const cache = CacheService.getScriptCache();
  const saved = JSON.parse(props.getProperty('NAVS') || '{}');
  const missing = codes.some(function (c) { return !saved[c]; });
  if (cache.get('NAV_FRESH') && !missing) return saved;

  try {
    const res = UrlFetchApp.fetch(NAV_URL, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error('code ' + res.getResponseCode());
    const found = parseNavs_(res.getContentText(), codes);
    const merged = {};
    codes.forEach(function (c) { const n = found[c] || saved[c]; if (n) merged[c] = n; });
    props.setProperty('NAVS', JSON.stringify(merged));
    cache.put('NAV_FRESH', '1', 3600);
    return merged;
  } catch (e) {
    warnings.push('Could not download NAV from AMFI (' + e.message + '). Showing the last saved NAV.');
    return saved;
  }
}

// A code may be the AMFI scheme code or either ISIN. Columns are found from the heading line.
function parseNavs_(text, codes) {
  const wanted = {};
  codes.forEach(function (c) { wanted[c] = true; });
  const lines = text.split(/\r?\n/);
  const head = (lines[0] || '').split(';').map(function (h) { return h.trim().toLowerCase(); });
  const navCol = head.indexOf('net asset value'), dateCol = head.indexOf('date');
  if (navCol < 0 || dateCol < 0) throw new Error('AMFI file format has changed');
  const found = {};
  lines.forEach(function (line) {
    const p = line.split(';');
    if (p.length <= Math.max(navCol, dateCol)) return;
    const nav = Number(p[navCol]);
    if (!nav) return;
    p.slice(0, 3).forEach(function (key) { // scheme code, ISIN, ISIN reinvestment
      key = key.trim().toUpperCase();
      if (wanted[key]) found[key] = { nav: nav, date: p[dateCol].trim() };
    });
  });
  return found;
}

// ---------- Helpers ----------

// Closing basis: until 4 PM on a trading day, today's moving price is ignored.
function closing_(price, time, previous) {
  const now = new Date();
  const stillOpen = time instanceof Date && date_(time) === date_(now) &&
    Number(Utilities.formatDate(now, IST, 'HH')) < 16;
  if (stillOpen) return { price: num_(previous), asOn: 'previous close' };
  return { price: num_(price), asOn: date_(time) };
}

// Reads a tab, skipping rows where the first `keys` columns are empty.
function read_(tab, map, keys) {
  const sheet = SpreadsheetApp.getActive().getSheetByName(tab);
  if (!sheet) throw new Error('Tab "' + tab + '" is missing. Run setup() first.');
  return sheet.getDataRange().getValues().slice(1)
    .filter(function (r) { return r.slice(0, keys || 1).some(function (v) { return String(v).trim(); }); })
    .map(map);
}

// Accepts 125000, "1,25,000" or "Rs 1,25,000".
function num_(v) {
  if (typeof v === 'number') return v;
  return Number(String(v || '').replace(/rs\.?|[₹,\s]/gi, '')) || 0;
}
function date_(v) { return v instanceof Date ? Utilities.formatDate(v, IST, 'dd MMM yyyy') : String(v || ''); }
function daysLeft_(v) {
  if (!(v instanceof Date)) return null;
  const day = function (d) { return Date.parse(Utilities.formatDate(d, IST, 'yyyy-MM-dd')); };
  return Math.round((day(v) - day(new Date())) / 86400000);
}
function join_(a, b, last4) {
  return [a, b].map(String).filter(String).join(' - ') + (String(last4) ? ' (xx' + last4 + ')' : '');
}
function sum_(list, key) { return list.reduce(function (t, x) { return t + x[key]; }, 0); }
