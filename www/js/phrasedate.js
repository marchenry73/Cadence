// Dates in the add line: "Dentist 14 Jan 3pm", "am 14.1.", "le 14 janvier",
// "1月14日". Used by phrase.js, and pure like it: no app state, no clock.
//
// A month name beside a number is a date. Bare numbers need more, because
// "1/2 cup", "chapter 2.1" and "24/7" are not dates and whatever is taken
// leaves the title: a word like "on" in front, a year, or a time in the line.
// A date without a year is the next one to come.
import { addDays, fromISO, iso } from './util.js';

const W = '\\p{L}\\p{M}\\p{N}';

// months  January first
// on      words before a date that go with it
// link    words before a date that need it: "invoice from 14 Jan" keeps its
//         title whole, and the day is read all the same
// after   the same, where such words follow the date
// ord     what may trail the day number; of: between day and month
// till    between the two ends of "14 to 16 Jan"
// dom     a day of the month alone, "on the 14th"
// num     how a date is written in digits: 'dm/', 'md/' or 'dm.'
const DATES = {
  en: {
    months: ['january|jan', 'february|feb', 'march|mar', 'april|apr', 'may', 'june|jun', 'july|jul', 'august|aug', 'september|sept|sep', 'october|oct', 'november|nov', 'december|dec'],
    wd: ['sun', 'mon', 'tues?', 'wed', 'thu(?:rs?)?', 'fri', 'sat'],
    on: 'on the|by the|on|by', art: 'the', ord: 'st|nd|rd|th', of: 'of',
    link: 'of|from|since|after|before|until|till|for|to|and|or|between|the', till: 'to|until|till|through|and',
    dom: '(?:on|by)(?: the)? (\\d{1,2})(?:st|nd|rd|th)', at: 'at|@', follow: 'at|from|for|in the|tonight',
    monthFirst: true, num: 'md/', numOn: 'on'
  },
  es: {
    months: ['enero|ene', 'febrero|feb', 'marzo', 'abril|abr', 'mayo', 'junio|jun', 'julio|jul', 'agosto|ago', 'sep?tiembre|sept?', 'octubre|oct', 'noviembre|nov', 'diciembre|dic'],
    on: 'para el d[ií]a|para el|el d[ií]a|el', art: 'el|d[ií]a', ord: '[º°]', of: 'de',
    link: 'de|del|desde|hasta|al|a|y|entre|antes', till: 'al|a|hasta el|y',
    dom: '(?:para )?el(?: d[ií]a)? (\\d{1,2})', num: 'dm/'
  },
  pt: {
    months: ['janeiro|jan', 'fevereiro|fev', 'março|marco|mar', 'abril|abr', 'maio|mai', 'junho|jun', 'julho|jul', 'agosto|ago', 'setembro|set', 'outubro|out', 'novembro|nov', 'dezembro|dez'],
    on: 'para o dia|para dia|até o dia|até dia|no dia|dia|em|até', art: 'dia', ord: '[º°]', of: 'de',
    link: 'de|do|desde|a|ao|e|entre|antes', till: 'a|ao|até|e',
    dom: '(?:(?:no|até o|para o) )?dia (\\d{1,2})', num: 'dm/'
  },
  fr: {
    months: ['janvier|janv', 'février|fevrier|févr?|fevr?', 'mars', 'avril|avr', 'mai', 'juin', 'juillet|juil', 'août|aout', 'septembre|sept', 'octobre|oct', 'novembre|nov', 'décembre|decembre|déc|dec'],
    on: 'pour le|le', art: 'le', ord: 'er',
    link: 'du|de|depuis|avant|après|jusqu[\'’]au|au|et|entre|dès', till: 'au|et',
    dom: '(?:pour )?le (\\d{1,2})(?:er)?', num: 'dm/'
  },
  de: {
    months: ['januar|jänner|jan', 'februar|feb', 'märz|maerz|mrz', 'april|apr', 'mai', 'juni|jun', 'juli|jul', 'august|aug', 'september|sept|sep', 'oktober|okt', 'november|nov', 'dezember|dez'],
    wd: ['so', 'mo', 'di', 'mi', 'do', 'fr', 'sa'],
    on: 'bis zum|bis|am|zum|für den|den', art: 'dem|den|der', ord: '\\.',
    link: 'vom|von|seit|vor|nach|ab|des|dem|der|und|zwischen', till: 'bis zum|bis|und',
    dom: '(?:am|bis zum) (\\d{1,2})\\.', num: 'dm.'
  },
  ru: {
    months: ['января|янв', 'февраля|февр?', 'марта|мар', 'апреля|апр', 'мая', 'июня|июн', 'июля|июл', 'августа|авг', 'сентября|сент?', 'октября|окт', 'ноября|нояб?', 'декабря|дек'],
    on: 'на|к', ord: '-?го|-?е', year: '(?: (?:года|г\\.?))?',
    link: 'от|с|со|до|после|перед|и|по|для|за', till: 'до|по|и',
    dom: '(?:на |к )?(\\d{1,2})(?:-го числа|-го| числа)', num: 'dm.'
  },
  ar: {
    months: ['يناير|كانون الثاني', 'فبراير|شباط', 'مارس|آذار', '[أا]بريل|نيسان', 'مايو|أيار', 'يونيو|حزيران', 'يوليو|تموز', '[أا]غسطس|آب', 'سبتمبر|أيلول', '[أا]كتوبر|تشرين الأول', 'نوفمبر|تشرين الثاني', 'ديسمبر|كانون الأول'],
    on: 'في يوم|يوم|في|بتاريخ',
    link: 'من|حتى|إلى|الى|قبل|بعد|و|منذ|بين', till: 'إلى|الى|حتى|و',
    dom: '(?:في )?يوم (\\d{1,2})', num: 'dm/'
  },
  hi: {
    months: ['जनवरी', 'फ\u093C?रवरी|\u095Eरवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर|सितम्बर', 'अक्टूबर|अक्तूबर', 'नवंबर|नवम्बर', 'दिसंबर|दिसम्बर'],
    till: 'से', after: ' (?:का|की|के|से)', dom: '(\\d{1,2}) तारीख', num: 'dm/'
  },
  zh: { link: '从|從|到|至|自|前', after: '之?前|以前|之?后|以后|起|到|至', num: 'md/' },
  ja: { after: 'から|まで|以降|以前|より|付|分', num: 'md/' }
};

const DASH = '[-–—]';
const compiled = new Map();

function patterns(L) {
  if (compiled.has(L.code)) return compiled.get(L.code);
  const v = DATES[L.code];
  const make = body => new RegExp(body, 'iu');
  const EDGE = L.solid ? '(^|[^\\d:/.\\-])' : `(^|[^${W}:/.\\-$€£¥₹₽])`;
  const OPEN = '(?:[-–—:,]\\s+|\\()?', CLOSE = '(?:\\)|\\s?[-–—:](?=\\s)|,(?=\\s))?';
  const TAIL = L.solid ? '' : `(?![${W}])`, SUF = L.suf ? `(?:${L.suf})?` : '';
  const P = { v, set: [], num: null };

  if (L.solid) {
    const YEAR = '(?:(20\\d\\d)年\\s?|(今年|明年|来年)の?)?', D = '[日号號]';
    const WD = `(?:[（(]\\s?[日一二三四五六月火水木金土]\\s?[)）]|[（(]?(?:${L.wd.join('|')})[)）]?)?`;
    const words = [L.am, L.pm, L.night].join('|');
    P.set.push(
      { range: true, re: make(`${EDGE}()${YEAR}(\\d{1,2})月(\\d{1,2})${D}?\\s?(?:[-–—~〜～]|到|至|から)\\s?(?:(\\d{1,2})月)?(\\d{1,2})${D}`),
        read: m => ({ y: m[3], rel: m[4], m: +m[5], d: +m[6], m2: m[7] ? +m[7] : +m[5], d2: +m[8] }) },
      { re: make(`${EDGE}()${YEAR}(\\d{1,2})月(\\d{1,2})${D}(?!間)${WD}${SUF}`),
        read: m => ({ y: m[3], rel: m[4], m: +m[5], d: +m[6] }) },
      // "3号楼" and "3日分" are not days of the month.
      { re: make(`(^|[^\\d:/.\\-月第])()(\\d{1,2})${D}(?:${SUF}(?=\\s?$|\\s?\\d|\\s?(?:${words}))|(?=\\s))`), read: m => ({ d: +m[3] }) });
  } else {
    const months = v.months.join('|'), M = `(${months})\\.?${TAIL}`;
    const month = x => v.months.findIndex(b => make(`^(?:${b})$`).test(x)) + 1;
    const on = v.on ? `(?:(${v.on})\\s)?` : '()';
    const days = [...L.wd, ...(v.wd || [])].map(b => `(?:${b})`).join('|');
    const art = v.art ? `(?:(?:${v.art})\\s)?` : '';
    const WD = `(?:(?:${days})\\.?,?\\s${art})?`;
    const D = `(\\d{1,2})(?:${v.ord || '(?!)'})?`, OF = v.of ? `(?:\\s${v.of})?` : '';
    const YEAR = `(?:,?[\\s\\-](?:del?\\s)?(20\\d\\d)(?![${W}:])${v.year || ''})?`;
    const TO = `(?:\\s?${DASH}\\s?|\\s(?:${v.till})\\s)`;
    // "Feb 3 hours", "Jan 10:30", "Feb 3 pm" are not the third or the tenth.
    const ALONE = `(?![${W}]|[:./]\\d|${DASH}\\d|\\s?(?:am|pm|h|hrs?|hours?|m|mins?|minutes?|uhr)(?![${W}]))`;
    P.follow = make(`^(?:\\s?$|,|\\s[\\d@]|\\s(?:${[v.follow, L.at, L.soft, L.from, L.len, L.am, L.pm, L.night, L.pam, L.ppm, L.pnight].filter(Boolean).join('|')})${TAIL})`);
    P.set.push(
      { range: true, re: make(`${EDGE}${on}${WD}${D}${TO}${WD}${D}${OF}\\s${M}${YEAR}`),
        read: m => ({ d: +m[3], d2: +m[4], m: month(m[5]), m2: month(m[5]), y: m[6] }) },
      { range: true, re: make(`${EDGE}${on}${WD}${D}${OF}\\s${M}${YEAR}${TO}${WD}${D}${OF}\\s${M}${YEAR}`),
        read: m => ({ d: +m[3], m: month(m[4]), y: m[5], d2: +m[6], m2: month(m[7]) }) });
    if (v.monthFirst) P.set.push(
      { range: true, re: make(`${EDGE}${on}${WD}${M}\\s${D}${TO}(?:(${months})\\.?\\s)?${D}${ALONE}${YEAR}`),
        read: m => ({ m: month(m[3]), word: m[3], d: +m[4], m2: month(m[5] || m[3]), d2: +m[6], y: m[7] }) });
    P.set.push(
      { dayFirst: true, re: make(`${EDGE}${OPEN}${on}${WD}${D}${OF}[\\s\\-]?${M}${YEAR}${CLOSE}${SUF}`),
        read: m => ({ d: +m[3], m: month(m[4]), word: m[4], y: m[5] }) });
    if (v.monthFirst) P.set.push(
      { re: make(`${EDGE}${OPEN}${on}${WD}${M}\\s(?:the\\s)?${D}${ALONE}${YEAR}${CLOSE}`),
        read: m => ({ m: month(m[3]), word: m[3], d: +m[4], y: m[5] }) });
    P.set.push(
      { alone: true, re: make(`${EDGE}()${v.dom}${TAIL}${SUF}`), read: m => ({ d: +m[3] }) },
      // "jeudi 14": only when the 14th that comes next is a Thursday.
      { alone: true, re: make(`${EDGE}${on}(${days})\\.?,?\\s${art}${D}${TAIL}${SUF}`),
        read: m => ({ d: +m[4], dow: [L.wd, v.wd || []].map(l => l.findIndex(b => make(`^(?:${b})$`).test(m[3]))).find(i => i >= 0) }) });
  }

  const numOn = v.numOn || v.on, ON = numOn ? `(?:(${numOn}|by)\\s)?` : '()';
  const sep = v.num[2] === '.' ? '\\.' : '/';
  const second = L.code === 'ru' ? '(\\d{2})' : '(\\d{1,2})';   // "2.1" is a version, "14.01" is a day
  P.num = make(`${EDGE}${OPEN}${ON}(\\d{1,2})${sep}${second}(?:(${sep})(20\\d\\d|\\d\\d)?)?(?![${L.solid ? '\\d' : W}/%]|[.:\\-]\\d|\\s?(?:${L.clock || '(?!)'})${TAIL})${CLOSE}${SUF}`);
  P.iso = make(`${EDGE}${OPEN}${ON}(20\\d\\d)-(\\d\\d)-(\\d\\d)(?![${L.solid ? '\\d' : W}\\-])${CLOSE}${SUF}`);
  P.link = v.link && make(`(?:^|${L.solid ? '' : `[^${W}]`})(?:${v.link})\\s?$`);
  P.after = v.after && make(`^(?:${v.after})${TAIL}`);
  P.at = make(`(?:^|[^${W}])(?:${[v.at, L.at, 'at', '@'].filter(Boolean).join('|')})\\s?$`);
  compiled.set(L.code, P);
  return P;
}

const make = (y, m, d) => {
  const at = new Date(y, m - 1, d);
  return m >= 1 && m <= 12 && d >= 1 && at.getMonth() === m - 1 && at.getDate() === d ? iso(at) : null;
};

// The day meant, null for one that is over (it stays in the title as text),
// undefined for one that does not exist.
function resolve({ y, rel, m, d }, today) {
  const now = fromISO(today).getFullYear();
  if (rel) y = rel === '今年' ? now : now + 1;
  if (y) {
    const day = make(Number(y), m, d);
    return day ? (day >= today ? day : null) : undefined;
  }
  if (m) {
    // Eight years, so the 29th of February is found from anywhere.
    for (let i = 0; i <= 8; i++) { const day = make(now + i, m, d); if (day && day >= today) return day; }
    return undefined;
  }
  if (d < 1 || d > 31) return undefined;
  for (let day = today, i = 0; i < 62; i++, day = addDays(day, 1)) if (fromISO(day).getDate() === d) return day;
  return undefined;
}

// Digits that belong to a date left in the title are put out of reach of the
// time patterns ("Conference Feb 14-16" is not two to four), and brought back
// by showDates() at the end.
const hide = x => x.replace(/\d/g, c => String.fromCharCode(0xE000 + Number(c)));
export const showDates = s => s.replace(/[\uE000-\uE009]/g, c => String(c.charCodeAt(0) - 0xE000));

// "Jan" is also a name, and "may" and "march" are verbs. "Meet Jan 10-11",
// "Call Jan 5 times", "3 may join", "March 3 miles".
const COUNTED = /^\s?(?:miles?|km|times|x|people|steps|laps|blocks)(?![\p{L}\p{N}])/iu;
function doubtful(p, r, on, before, after) {
  if (!r.word || on) return false;
  const word = r.word.toLowerCase(), start = !before.trim();
  if (p.range) return word === 'jan' && !start && r.d2 <= 12;
  if (p.dayFirst) return word === 'may' && !p.follow.test(after);
  if (!['jan', 'mar', 'march', 'may'].includes(word)) return false;
  return COUNTED.test(after) || !(start || p.follow.test(after));
}

// Returns { day, rest } or null. `own` is true for the app's language, whose
// way of writing dates in digits is the one that counts. `hasTime` says
// whether a line holds a time. `dayFirst` is for English, where 1/2 depends
// on the country. `keep` leaves every date in the title.
export function readDate(L, s, { today, own, hasTime, dayFirst, keep }) {
  const P = patterns(L);
  const cut = m => {
    const at = m.index + m[1].length, end = m.index + m[0].length;
    const before = s.slice(0, at), after = s.slice(end);
    return { before, after, whole: before + hide(s.slice(at, end)) + after, out: `${before}${L.glue}${after}`.replace(/\(\s*\)/, '') };
  };
  const give = (day, c) => ({ day, rest: keep || day === null || P.link?.test(c.before) || P.after?.test(c.after) ? c.whole : c.out });

  for (const p of P.set) {
    const m = p.re.exec(s);
    if (!m) continue;
    const r = p.read(m), c = cut(m), closed = /[),:–—-]$/.test(m[0]);
    if (p.dayFirst && !m[2] && P.at.test(c.before)) continue;
    if (doubtful({ ...p, follow: P.follow }, r, m[2], c.before, closed ? '' : c.after)) continue;
    if (p.alone && !P.follow.test(c.after)) continue;
    const day = resolve(r, today);
    if (day === undefined) continue;
    if (p.range) {
      // One block or task cannot span days: it goes on the first, and the
      // title keeps saying how long it lasts.
      if (r.m2 === r.m ? r.d2 <= r.d : !make(2028, r.m2, r.d2)) continue;
      if (r.d2 > 31) continue;
      return { day, rest: c.whole };
    }
    if (r.dow != null && fromISO(day).getDay() !== r.dow) continue;
    return give(day, c);
  }

  if (!own) return null;
  const digits = P.iso.exec(s);
  if (digits) {
    const c = cut(digits), day = resolve({ y: digits[3], m: +digits[4], d: +digits[5] }, today);
    if (day && (digits[2] || hasTime(c.out))) return give(day, c);
  }
  const m = P.num.exec(s);
  if (!m) return null;
  const c = cut(m), a = +m[3], b = +m[4], on = m[2] && m[2].toLowerCase();
  const y = m[6] && (m[6].length === 2 ? 2000 + Number(m[6]) : Number(m[6]));
  const english = L.code === 'en', dm = english ? dayFirst : P.v.num.startsWith('dm');
  let day = resolve(dm ? { y, d: a, m: b } : { y, m: a, d: b }, today);
  if (day === undefined && english) day = resolve(dm ? { y, m: a, d: b } : { y, d: a, m: b }, today);
  if (day === undefined) return null;
  const timed = () => hasTime(c.out);
  // "den 2.1 Release" and "le 1/2 poulet" go on with what they measure.
  const ends = !!on && P.follow.test(/[),:–—-]$/.test(m[0]) ? '' : c.after);
  let sure = m[6]?.length === 4;
  if (!sure && P.v.num[2] === '.') {
    // "14.30" and "9.10" are also times. A second dot, a word only days take,
    // or a real time elsewhere in the line settles it.
    sure = L.code === 'ru' ? timed() || (!!on && (a > 23 || b % 5 !== 0)) : m[5] ? !!on || timed() : ends;
  } else if (!sure) {
    const clear = Math.max(a, b) > 12 && !(a === 24 && b === 7);   // cannot be a half or a third
    sure = clear ? !!on || timed() : ends && on !== 'by';
  }
  return sure ? give(day, c) : null;
}
