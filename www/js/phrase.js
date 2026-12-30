// Reading one typed line: "gym 6-7am", "Zahnarzt morgen um 15 Uhr",
// "明天下午3点开会". Pure: no app state and no clock, the caller passes both in.
//
// English always works. The app's current language is tried first, from the
// word tables below. A number is only taken as a time when something says it
// is one (a clock word, a part of the day, "from ... to"), because whatever
// is taken leaves the title. No lookbehind in any pattern: older WebViews
// refuse the whole file over one.
import { addDays, fromISO } from './util.js';
import { readDate, showDates } from './phrasedate.js';

// Letters, marks and digits. \b only knows ASCII, so "morgen" would match
// inside "übermorgen" and nothing at all would match in Russian.
const W = '\\p{L}\\p{M}\\p{N}';
const CLOCK = '\u25F7';   // stands in for "Uhr", "点", "h" once read as a time

// solid    written without spaces, so words have no edges to look for
// h24      the 24-hour clock is how people write ("à 7h" is the morning)
// at/soft  words before a time; a soft one ("um", "в") also means other things
// am/pm/night        beside a time    pam/ppm/pnight   anywhere in the line
// mask     looks like a day word and is not ("de la mañana", "am Morgen")
// loose    weekday names that are also ordinary words ("segunda", "quinta")
// past     "half past" and "quarter to" said after the hour, in minutes; the
//          half comes first, since "2 horas y media" is also a length
// toward   the same said before it: "halb 8" is 7:30
// counts   the toward words also count things ("साढ़े 3 किलो"), so they make a
//          time only with the clock word, and add to a length ("साढ़े 3 घंटे")
const EN = {
  today: 'today', tomorrow: 'tomorrow', after2: '(?:the )?day after tomorrow',
  prep: 'on|by|next|this', and: 'and',
  wd: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
  every: 'every', everyday: 'every day', weekdays: 'every weekday|on weekdays',
  pam: 'in the morning', ppm: 'in the afternoon|in the evening', pnight: 'at night|tonight', tonight: 'tonight'
};

const VOCAB = {
  es: {
    today: 'hoy', tomorrow: 'mañana', after2: 'pasado mañana', mask: '(?:la|cada|buena) mañana',
    prep: 'para el|el|este|para', and: 'y|e',
    wd: ['domingos?', 'lunes', 'martes', 'mi[eé]rcoles', 'jueves', 'viernes', 's[aá]bados?'],
    every: 'cada|todos los|los', everyday: 'todos los d[ií]as|cada d[ií]a', weekdays: 'entre semana',
    at: 'a las?', from: 'de|desde las?', to: 'a las?|a|hasta las?',
    am: 'de la mañana|de la madrugada|a\\.? ?m\\.?', pm: 'de la tarde|p\\.? ?m\\.?', night: 'de la noche',
    pam: 'por la mañana', ppm: 'por la tarde|esta tarde', pnight: 'por la noche|esta noche', tonight: 'esta tarde|esta noche',
    past: [['y media', 30], ['y cuarto', 15], ['menos cuarto', -15]],
    hour: 'horas?|h', min: 'minutos?|min', len: 'durante|por'
  },
  pt: {
    h24: true,
    today: 'hoje', tomorrow: 'amanhã|amanha', after2: 'depois de amanhã|depois de amanha',
    prep: 'na|no|nesta|neste|até|para', and: 'e',
    wd: ['domingos?', 'segundas?[- ]feiras?', 'terças?(?:[- ]feiras?)?', 'quartas?[- ]feiras?', 'quintas?[- ]feiras?', 'sextas?[- ]feiras?', 's[aá]bados?'],
    loose: [null, 'segundas?', null, 'quartas?', 'quintas?', 'sextas?', null],
    every: 'cada|todo|toda|todos os|todas as', everyday: 'todos os dias|todo dia', weekdays: 'dias úteis',
    at: 'às|à', soft: 'as', from: 'das|de|da', to: 'às|as|até às|até as|até|a|à',
    am: 'da manhã|da manha|da madrugada', pm: 'da tarde', night: 'da noite',
    pam: 'de manhã|de manha', ppm: 'à tarde', pnight: 'à noite|esta noite|nesta noite', tonight: 'esta noite|nesta noite',
    past: [['e meia', 30], ['e quinze', 15]],
    hour: 'horas?|h', min: 'minutos?|min', len: 'durante|por'
  },
  fr: {
    h24: true,
    today: 'aujourd[\'’]hui', tomorrow: 'demain', after2: 'après-demain|apres-demain',
    prep: 'pour le|le|ce|pour', and: 'et',
    wd: ['dimanches?', 'lundis?', 'mardis?', 'mercredis?', 'jeudis?', 'vendredis?', 'samedis?'],
    every: 'chaque|tous les', everyday: 'tous les jours|chaque jour', weekdays: 'en semaine',
    at: null, soft: 'à|a|vers', from: 'de', to: 'à|a|jusqu[\'’]à',
    am: 'du matin', pm: 'de l[\'’]après-midi', night: 'du soir',
    pam: 'ce matin|matin', ppm: 'cet après-midi|après-midi', pnight: 'ce soir|soir', tonight: 'ce matin|cet après-midi|ce soir',
    past: [['et demie?', 30], ['et quart', 15], ['moins le quart', -15]],
    hour: 'heures?|h', min: 'minutes?|min|mn', len: 'pendant|pour'
  },
  de: {
    h24: true,
    today: 'heute', tomorrow: 'morgen', after2: 'übermorgen|uebermorgen', mask: '(?:am|guten|jeden) morgen',
    prep: 'am|bis zum|bis|für|diesen|kommenden|nächsten', and: 'und',
    wd: ['sonntag', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag|sonnabend'],
    every: 'jeden|jede', everyday: 'jeden tag|täglich', weekdays: 'werktags|an werktagen',
    soft: 'um|gegen|ab', from: 'von', to: 'bis',
    am: 'morgens|vormittags', pm: 'nachmittags', night: 'abends|nachts',
    pam: 'früh|am morgen|am vormittag|vormittag', ppm: 'nachmittag|am nachmittag', pnight: 'am abend|abend',
    toward: [['halb', -30], ['viertel nach', 15], ['viertel vor', -15]],
    clock: 'uhr', hour: 'stunden?|std', min: 'minuten?|min', len: 'für'
  },
  ru: {
    h24: true,
    today: 'сегодня', tomorrow: 'завтра', after2: 'послезавтра',
    prep: 'во|в|ко|к|на', and: 'и',
    wd: ['воскресень(?:ям|ю|е)', 'понедельник(?:ам|у)?', 'вторник(?:ам|у)?', 'сред(?:ам|а|у|е)', 'четверг(?:ам|у)?', 'пятниц(?:ам|а|у|е)', 'суббот(?:ам|а|у|е)'],
    every: 'каждый|каждую|каждое|по', everyday: 'каждый день|ежедневно', weekdays: 'по будням',
    soft: 'в|во|к', from: 'с|со', to: 'до',
    am: 'утра', pm: 'дня', night: 'вечера|ночи', weak: 'дня',
    pam: 'утром', ppm: 'дн[её]м', pnight: 'вечером|ночью',
    hour: 'час(?:а|ов)?|ч', min: 'минут[аы]?|мин', len: 'на'
  },
  ar: {
    today: 'اليوم', tomorrow: 'غد[اًا]*', after2: 'بعد غد[اًا]*',
    prep: 'في يوم|يوم|في', and: 'و',
    wd: ['ال[أا]حد', 'ال[اإ]ثنين', 'الثلاثاء', 'ال[أا]ربعاء', 'الخميس', 'الجمعة', 'السبت'],
    wdEvery: ['(?:ال)?[أا]حد', '(?:ال)?[اإ]ثنين', '(?:ال)?ثلاثاء', '(?:ال)?[أا]ربعاء', '(?:ال)?خميس', '(?:ال)?جمعة', '(?:ال)?سبت'],
    every: 'كل يوم|كل', everyday: 'كل يوم|يومي[اًا]+', weekdays: 'أيام العمل',
    at: 'في الساعة|الساعة', from: 'من الساعة|من', to: 'إلى الساعة|إلى|الى|حتى',
    am: 'صباح[اًا]+|ص', pm: 'مساء[ًا]*|م|بعد الظهر|عصر[اًا]+', night: 'ليل[اًا]+',
    hour: 'ساعات|ساعة', min: 'دقيقة|دقائق', len: 'لمدة'
  },
  hi: {
    today: 'आज', tomorrow: 'कल', after2: 'परसों', suf: ' को', and: 'और',
    wd: ['रविवार|इतवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुर[ुू]वार|बृहस्पतिवार|वीरवार', 'शुक्रवार', 'शनिवार'],
    every: 'हर|प्रत्येक', everyday: 'हर दिन|हर रोज़?|रोज़ाना|प्रतिदिन', weekdays: 'कार्यदिवस',
    to: 'से', end: ' ?(?:तक|पर|से|को)',
    am: 'सुबह', pm: 'दोपहर|शाम', night: 'रात', before: true,
    // ढ़ is one letter (U+095D) or ढ with its dot typed apart.
    toward: [['सा(?:ढ़|ढ़)े', 30], ['सवा', 15], ['पौने', -15]], counts: true,
    clock: 'बजे', hour: 'घंट[ेाों]+|घण्ट[ेाों]+', min: 'मिनट', len: null
  },
  zh: {
    solid: true,
    today: '今天', tomorrow: '明天', after2: '后天|後天', suf: '的', and: '和|、',
    wd: ['日天', '一', '二', '三', '四', '五', '六'].map(c => `(?:周|週|星期|礼拜)[${c}](?!次)`),
    lastWk: '上个?', nextWk: '下个?',
    every: '每个?', everyday: '每天|每日', weekdays: '每个?工作日|工作日',
    from: '从', to: '到|至',
    am: '上午|早上|早晨|清晨|凌晨', pm: '下午|中午|傍晚', night: '今晚|晚上|夜里', before: true, tonight: '今晚',
    clock: '点钟|点|點', half: '半', minute: '分', hour: '个?小时|個?小時', min: '分钟|分鐘', len: null
  },
  ja: {
    solid: true,
    today: '今日', tomorrow: '明日|あした', after2: '明後日|あさって', suf: '[のはに]', and: '[と・、]',
    wd: ['日', '月', '火', '水', '木', '金', '土'].map(c => `${c}曜日?`),
    lastWk: '先週の?', nextWk: '来週の?',
    every: '毎週', everyday: '毎日', weekdays: '平日',
    to: 'から|より', end: 'まで|から|に|の',
    am: '午前|朝', pm: '午後|夕方', night: '今夜|今晩|夜', before: true, tonight: '今夜|今晩',
    clock: '時(?!間)', half: '半', minute: '分', hour: '時間', min: '分間?', len: null
  }
};

// ------------------------------------------------------------ small helpers

const compiled = new Map();
function lexicon(code) {
  if (compiled.has(code)) return compiled.get(code);
  const v = code === 'en' ? EN : VOCAB[code];
  if (!v) return null;
  const lead = v.solid ? '()' : `(^|[^${W}])`, tail = v.solid ? '' : `(?![${W}])`;
  const gap = v.solid ? '\\s*' : '\\s+';
  const re = body => body && new RegExp(`${lead}(?:${body})${tail}`, 'iu');
  const L = { ...v, code, re, gap, lead, tail, glue: v.solid ? '' : ' ' };
  compiled.set(code, L);
  return L;
}

// Match, and hand back the line without what matched. `shown` is the text to
// search when part of the line must not be seen; it has the same length.
function take(L, s, re, shown = s) {
  const m = re && re.exec(shown);
  if (!m) return null;
  return { m, rest: s.slice(0, m.index) + m[1] + L.glue + s.slice(m.index + m[0].length) };
}

// The first match that also makes sense: in "Comprar 3 libros a las 5" the
// first number is not the time, and the one after it still is. `read` gets the
// match and the line without it, and returns null to look further on. A line
// has a few numbers; a pasted table has thousands, and froze the field.
function seek(L, s, re, read) {
  const all = new RegExp(re.source, `${re.flags}g`);
  for (let m, tries = 0; tries < 20 && (m = all.exec(s)); tries++) {
    const r = read(m, () => s.slice(0, m.index) + m[1] + L.glue + s.slice(m.index + m[0].length));
    if (r) return r;
    all.lastIndex = m.index + m[1].length + 1;
  }
  return null;
}

// ٣ ३ ３ are digits too; the patterns only look for 0-9.
const asciiDigits = s => s.replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\uFF10-\uFF19]/g, c => {
  const n = c.charCodeAt(0);
  const zero = [0x0660, 0x06F0, 0x0966, 0xFF10].find(z => n >= z && n <= z + 9);
  return String(n - zero);
}).replace(/(\d)\uFF1A(?=\d)/g, '$1:').replace(/(\d|点|時|半|分)[\u301C\uFF5E~](?=\D{0,2}\d)/g, '$1-');

// Phones type "下午三点". 一点 alone also means "a bit", so it needs the part
// of the day in front.
const HAN = '一二三四五六七八九';
const hanHours = s => s
  .replace(/([十一二三四五六七八九]{1,2})月([二三]?十[一二三四五六七八九]?|[一二三四五六七八九])(?=[日号號])/g,
    (all, m, d) => Number(hanNumber(m)) <= 12 ? `${hanNumber(m)}月${hanNumber(d)}` : all)
  .replace(/([午上晚晨])一(?=[点點])/g, '$11')
  .replace(/([周週期拜][一二三四五六日天]*?)?([二三]?十[一二三四五六七八九]?|[两二三四五六七八九])(?=[点點]|个?小时)/g, (all, week, x) => {
    // The week still needs its day: "周二十点" is Tuesday at ten. Once it has
    // one the rest is the hour, unless there is no such hour ("周一三十点").
    const n = hanNumber(x), dayless = /^[周週期拜]$/.test(week || '');
    if (week && x.length > 1 && x[0] !== '十' && (dayless || n > 24)) return week + x[0] + hanNumber(x.slice(1));
    return dayless ? all : (week || '') + n;
  });
function hanNumber(x) {
  if (x === '两') return '2';
  const digit = c => c ? HAN.indexOf(c) + 1 : 0, ten = x.indexOf('十');
  return String(ten < 0 ? digit(x) : (ten ? digit(x[0]) : 1) * 10 + digit(x[ten + 1]));
}

// ------------------------------------------------------------------- times

// Hour as written to hour of the day. With nothing said, 1 to 7 is the
// afternoon ("gym 6-7" almost never means 6am); where the 24-hour clock is
// the custom only 1 to 4 is.
function hour24(x, mer, o) {
  const h = x.h;
  if (mer) {
    if (h > 12) return h;
    if (mer === 'am') return h === 12 ? 0 : h;
    if (mer === 'night') return h === 12 ? 0 : h <= 4 ? h : h + 12;
    return h === 12 ? 12 : h + 12;
  }
  if (x.literal || h === 0) return h;
  return h <= (o.h24 ? 4 : 7) ? h + 12 : h;
}

const point = (h, m, mer, o) => ({ h: Number(h), m: Number(m || 0), mer: mer || null,
  // "06:00" and, for someone reading a 24-hour clock, "6:30" mean what they say.
  literal: /^0\d/.test(h) || (!!m && (o.h24 || o.clock24)) });

// "pages 10-25" and "45pm" look like times and are not: such a number stays
// in the title. Booked, it would be past midnight, where no screen shows it.
const real = x => x.m < 60 && x.h <= 24;

function startAt(a, o) {
  if (!real(a)) return null;
  const start = hour24(a, a.mer || o.part, o) * 60 + a.m;
  return start < 1440 ? { start, end: null, usedPart: !a.mer && !!o.part } : null;
}

function span(a, b, o) {
  if (!real(a) || !real(b)) return null;
  const none = !a.mer && !b.mer;
  let sh = hour24(a, a.mer || b.mer || o.part, o), eh = hour24(b, b.mer || a.mer || o.part, o);
  // An am/pm written on one end covers the other only while that keeps
  // them in order: "11-1pm" is eleven in the morning to one, "11am-1" the
  // same, "10-2am" ten at night. Copied blindly, "11-1pm" was booked at
  // 23:00. The borrowed half is the one that flips.
  if (eh * 60 + b.m <= sh * 60 + a.m) {
    if (!a.mer !== !b.mer) {
      if (!a.mer) sh = sh >= 12 ? sh - 12 : sh + 12;
      else eh = eh >= 12 ? eh - 12 : eh + 12;
    } else if (none && !o.part) {
      if (!b.literal && eh < 12) eh += 12;   // "7-9" in the evening
      if (eh * 60 + b.m <= sh * 60 + a.m) {
        // "22 bis 1" ends after midnight. "3-1" and "20-12" are a score and
        // a date: a range that runs backwards is not a time.
        if (a.h > 12 && b.h < 12) eh = b.h; else return null;
      }
    }
  }
  const start = sh * 60 + a.m;
  let end = eh * 60 + b.m;
  // "10pm-2am" runs past midnight; a block keeps the part on its own day.
  if (end <= start) end = eh < 12 && start >= 720 ? 1440 : Math.min(1440, start + 60);
  return start >= 1440 || end > 1440 ? null : { start, end, usedPart: none && !!o.part };
}

// "5-10€" is a price; in "12-1pm $20" the price is what comes after.
const NO_PRICE = '(?!\\s*[%€$£¥₹₽](?!\\s*\\d))';
const EDGE = '(^|[^\\d:/.\\-$€£¥₹₽])', NO_MORE = '(?![-/.:]?\\d)' + NO_PRICE;
const EN_RANGE = new RegExp(`${EDGE}(?:\\bfrom\\s+)?\\b(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?\\s*(?:[-–—]|to|until|till)\\s*(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?\\b${NO_MORE}`, 'i');
const EN_MERIDIEM = /(^|[^\d:/.\-])(?:\bat\s+|@\s*)?\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i;
const EN_CLOCK = /(^|[^\d:/.\-])(\bat\s+|@\s*)?\b(\d{1,2}):(\d{2})(?![\d:])/i;
const EN_AT = /(^|[^\p{L}\p{N}])(?:at\s+|@\s*)(\d{1,2})(?=\s*$|\s+(?:\d|for\b|in the\b|tonight\b))/iu;

const EN_CUT = { glue: ' ' };
const lower = x => x ? x.toLowerCase() : null;
const twelve = x => !x.mer || (x.h >= 1 && x.h <= 12);

// "9.30am", as much of the world writes it. Only beside an am or pm.
const EN_DOTTED = /(\d{1,2})\.([0-5]\d)(?=\s*(?:[-–—]\s*\d{1,2}(?:[.:]\d{2})?\s*)?(?:am|pm)\b)/gi;

function englishTime(line, o) {
  const s = line.replace(EN_DOTTED, '$1:$2');
  const find = (re, read) => seek(EN_CUT, s, re, (m, rest) => {
    const r = read(m);
    return r ? { ...r, rest: rest() } : null;
  });
  return find(EN_RANGE, m => {
    const a = point(m[2], m[3], lower(m[4]), o), b = point(m[5], m[6], lower(m[7]), o);
    return twelve(a) && twelve(b) && span(a, b, o);
  }) || find(EN_MERIDIEM, m => {
    const a = point(m[2], m[3], lower(m[4]), o);
    return twelve(a) && startAt(a, o);
  // "Dentist 14:30". Without "at", only the times people really book, so
  // "Read John 3:16" keeps its verse.
  }) || find(EN_CLOCK, m => (m[2] || Number(m[4]) % 5 === 0) && startAt(point(m[3], m[4], null, o), o))
    || find(EN_AT, m => startAt(point(m[2], '', null, o), o));
}

// "9 y media", "9h et quart", "halb 8": worked out here and written as 09:30.
// Said aloud, so the hour is guessed as for a bare number, and the zero in
// front says it has been.
function markFractions(L, s, o) {
  const clock = (h, off) => {
    let at = h * 60 + off;
    if (!o.part && (o.h24 ? at < 300 : h <= 7)) at += 720;
    return `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}${CLOCK}`;
  };
  const real = h => h >= 1 && h <= 23;
  for (const [said, off] of L.past || []) {
    const at = [L.at, L.soft].filter(Boolean).join('|');
    s = s.replace(new RegExp(`(^|[^${W}:.,])(?:(${at}) |(${L.from}|${L.to}) )?(\\d{1,2})( ?(?:${L.hour}))? (?:${said})${L.tail}`, 'giu'),
      // "2 horas y media" is a length unless a word like "at" is in front.
      (all, edge, at, link, h, word) => real(Number(h)) && (at || (word ? Number(h) >= 6 : link))
        ? `${edge}${at || link ? `${at || link} ` : ''}${clock(Number(h), off)}` : all);
  }
  for (const [said, off] of L.toward || []) {
    const word = `(?: ?(?:${L.clock}))${L.counts ? '' : '?'}`;
    s = s.replace(new RegExp(`(^|[^${W}])(?:${said}) (\\d{1,2})(?![\\d:.,])${word}${L.tail}`, 'giu'),
      (all, edge, h) => real(Number(h)) ? edge + clock(Number(h), off) : all);
  }
  return s;
}

// Every way a language writes "o'clock" becomes one mark. Where the same word
// also counts hours ("18h" and "2h", "в 3 часа" and "3 часа"), it is a time
// after a word like "at", or when it is an h nobody would book as a length.
function markClock(L, s) {
  if (L.clock) {
    if (L.half) s = s.replace(new RegExp(`(\\d{1,2})\\s*(?:${L.clock})\\s*${L.half}`, 'giu'), `$1:30${CLOCK}`)
      // "3点5分" and "3点05" are minutes; "3点5个人", "10時10人" and
      // "3点30分钟" are how many people come and how long it takes.
      .replace(new RegExp(`(\\d{1,2})\\s*(?:${L.clock})\\s*(?:(\\d{1,2})\\s*${L.minute}(?![钟鐘间間])|([0-5]\\d)(?![\\d分人名个個位本冊枚件]))`, 'giu'),
        (_, h, m, bare) => `${h}:${(m || bare).padStart(2, '0')}${CLOCK}`);
    else s = s.replace(new RegExp(`(\\d{1,2})\\.(\\d{2})(?=\\s*(?:${L.clock}))`, 'giu'), '$1:$2')
      .replace(new RegExp(`(\\d{1,2})\\s*(?:${L.clock})\\s*(\\d{2})${L.tail}`, 'giu'), `$1:$2${CLOCK}`);
    return s.replace(new RegExp(`(\\d{1,2}(?::\\d{2})?)\\s*(?:${L.clock})${L.tail}`, 'giu'), `$1${CLOCK}`);
  }
  const before = [L.at, L.soft].filter(Boolean).join('|');
  return s.replace(new RegExp(`(^|[^${W}:.,])((?:${before})\\s+)?(\\d{1,2})\\s?(${L.hour})\\s?(\\d{2})?${L.tail}`, 'giu'),
    (all, edge, at, h, word, m) => at || (/^h$/i.test(word) && Number(h) >= 6)
      ? `${edge}${at || ''}${h}${m ? ':' + m : ''}${CLOCK}` : all);
}

function localTime(L, line, o) {
  const s = markClock(L, markFractions(L, line, o));
  const words = [L.am, L.pm, L.night].filter(Boolean).join('|');
  const mer = x => !x ? null : L.re(L.am)?.test(x) ? 'am' : L.re(L.pm)?.test(x) ? 'pm' : 'night';
  const T = `(?:(${L.before ? words : '(?!)'})\\s*)?(\\d{1,2})(?::(\\d{2}))?(?![\\d:])(${CLOCK})?(?:\\s*(${L.before ? '(?!)' : words}))?`;
  const read = g => point(g[1], g[2], mer(g[0] || g[4]), o);
  const says = g => !!(g[0] || g[3] || (g[4] && !(L.weak && L.re(L.weak).test(g[4]))));
  const end = L.end ? `(?:${L.end})?` : '';
  const stop = `${NO_PRICE}${L.tail}`;
  const done = (r, rest) => r && { ...r, rest: rest.split(CLOCK).join(L.solid ? '点' : ' h') };

  const range = seek(L, s, new RegExp(`${L.solid ? '(^|[^\\d:/.\\-])' : `(^|[^${W}:/.\\-])`}(?:(${L.from || '(?!)'})\\s*)?${T}\\s*(?:[-–—]|${L.to})\\s*${T}${end}${stop}`, 'iu'), (g, rest) => {
    const a = g.slice(3, 8), b = g.slice(8, 13);
    const r = (g[2] || says(a) || says(b) || (a[2] && b[2])) && span(read(a), read(b), o);
    return r ? done(r, rest()) : null;
  });
  if (range) return range;
  const day = [L.today, L.tomorrow, L.after2, ...L.wd].join('|');
  return seek(L, s, new RegExp(`${L.solid ? '(^|[^\\d:/.\\-])' : `(^|[^${W}:/.\\-])`}(?:(?:(${L.at || '(?!)'})|(${L.soft || '(?!)'}))\\s+)?${T}${end}${stop}(?:(\\s*$|\\s+\\d|\\s+(?:(?:${L.prep || '(?!)'})\\s+)?(?:${day}))|)`, 'iu'), (g, rest) => {
    const a = g.slice(4, 9), follows = g[9];
    const r = (g[2] || says(a) || (g[3] && (a[2] || follows != null || a[4]))) && startAt(read(a), o);
    // What follows was only looked at.
    return r ? done(r, follows ? `${s.slice(0, g.index + g[1].length)} ${follows}${s.slice(g.index + g[0].length)}` : rest()) : null;
  });
}

// "tonight at 8", "mañana por la tarde a las 5": said once, away from the time.
function dayPart(L, s) {
  for (const [mer, body] of [
    ['night', [L.pnight, L.night]], ['pm', [L.ppm, L.pm]], ['am', [L.pam, L.am]]
  ]) {
    const hit = take(L, s, L.re(body.filter(Boolean).join('|')));
    if (hit && !(L.weak && L.re(L.weak).test(hit.m[0]))) return { mer, word: hit.m[0].slice(hit.m[1].length) };
  }
  return null;
}

// --------------------------------------------------------------- durations

const EN_BOTH = /(^|[^\d:/.,\-])(?:\bfor\s+)?\b(\d{1,2})\s*(?:h|hrs?|hours?)(?:(\d{2})|\s*(\d{1,2})\s*(?:m|mins?|minutes?))\b/i;
const EN_LENGTH = /(^|[^\d:/.,])(?:\bfor\s+)?\b(\d{1,3}(?:[.,]\d{1,2})?)\s*(m|mins?|minutes?|h|hrs?|hours?)\b/i;
const num = x => Number(String(x).replace(',', '.'));

function readLength(L, s) {
  if (L.hour) {
    const len = L.len ? `(?:(?:${L.len})\\s+)?` : '';
    const N = `(\\d{1,3}(?:[.,]\\d{1,2})?)\\s*`;
    const edge = L.solid ? '(^|[^\\d:/.,])' : `(^|[^${W}:/.,])`;
    const half = L.past ? `(?: (${L.past[0][0]}))?` : '()';
    // "साढ़े 3 घंटे" is three and a half hours.
    const frac = L.counts ? `(?:(${L.toward.map(w => w[0]).join('|')}) )?` : '()';
    const by = w => w ? L.toward.find(([said]) => new RegExp(`^(?:${said})$`, 'iu').test(w))[1] : 0;
    let hit = take(L, s, new RegExp(`${edge}${len}${frac}${N}(?:${L.hour})(?:\\s*(\\d{1,2})\\s*(?:${L.min}))?${half}${L.tail}`, 'iu'));
    if (hit) return { minutes: num(hit.m[3]) * 60 + Number(hit.m[4] || 0) + (hit.m[5] ? 30 : 0) + by(hit.m[2]), rest: hit.rest };
    hit = take(L, s, new RegExp(`${edge}${len}${N}(?:${L.min})${L.tail}`, 'iu'));
    if (hit) return { minutes: num(hit.m[2]), rest: hit.rest };
  }
  let hit = take(EN_CUT, s, EN_BOTH);
  if (hit) return { minutes: Number(hit.m[2]) * 60 + Number(hit.m[3] || hit.m[4]), rest: hit.rest };
  hit = take(EN_CUT, s, EN_LENGTH);
  return hit && { minutes: /^h/i.test(hit.m[3]) ? num(hit.m[2]) * 60 : num(hit.m[2]), rest: hit.rest };
}

// -------------------------------------------------------------------- days

const nextOn = (today, dow, from = 1) => {
  const now = fromISO(today).getDay();
  return addDays(today, (dow - now - from + 14) % 7 + from);
};

function readRepeat(L, s) {
  const wd = L.wdEvery || L.wd.map((w, i) => L.loose?.[i] ? `${w}|${L.loose[i]}` : w);
  const any = `(?:${wd.join('|')})`;
  // "每周一三五" names the week once for all three days.
  const run = L.code === 'zh' ? '[一二三四五六日天、和]*(?!次)' : '';
  const hit = take(L, s, L.re(`(?:${L.every})${L.gap}(${any}${run}(?:\\s*(?:,|&|${L.and}|\\s)\\s*(?:(?:${L.every})\\s*)?${any}${run})*)(?:${L.suf || '(?!)'})?`));
  if (hit) {
    const said = hit.m[2];
    const days = L.code === 'zh'
      ? [...'日一二三四五六'].flatMap((c, i) => said.replace(/天/g, '日').includes(c) ? [i] : [])
      : wd.flatMap((w, i) => new RegExp(w, 'iu').test(said) ? [i] : []);
    return { days, rest: hit.rest };
  }
  for (const [body, days] of [[L.weekdays, [1, 2, 3, 4, 5]], [L.everyday, [0, 1, 2, 3, 4, 5, 6]]]) {
    const all = take(L, s, L.re(body));
    if (all) return { days, rest: all.rest };
  }
  return null;
}

function readDay(L, s, today) {
  // Hide what only looks like a day, without moving anything.
  const shown = L.mask ? s.replace(new RegExp(L.mask, 'giu'), x => '\u0001'.repeat(x.length)) : s;
  const prep = L.prep ? `(?:(?:${L.prep})\\s+)?` : '', suf = L.suf ? `(?:${L.suf})?` : '';
  const find = body => take(L, s, L.re(`${prep}(?:${body})${suf}`), shown);
  for (const [body, n] of [[L.after2, 2], [L.tomorrow, 1], [L.today, 0]]) {
    const hit = find(body);
    if (hit) return { day: addDays(today, n), rest: hit.rest };
  }
  for (let i = 0; i < 7; i++) {
    if (L.lastWk && L.re(`(?:${L.lastWk})(?:${L.wd[i]})`).test(s)) continue;   // last week's: leave it be
    if (L.nextWk) {
      // Next week's, counted from Monday, not simply the next one to come.
      const hit = find(`(?:${L.nextWk})(?:${L.wd[i]})`);
      const monday = addDays(today, -((fromISO(today).getDay() + 6) % 7));
      if (hit) return { day: addDays(monday, 7 + (i + 6) % 7), rest: hit.rest };
    }
    let hit = find(L.wd[i]);
    if (!hit && L.loose?.[i]) {
      hit = take(L, s, L.re(`(?:${L.prep})\\s+(?:${L.loose[i]})`))
        || take(L, s, L.re(`(?:${L.loose[i]})(?=\\s*(?:$|\\d|às))`));
    }
    if (hit) return { day: nextOn(today, i), rest: hit.rest };
  }
  return null;
}

// -------------------------------------------------------------------- line

// Returns null when there is nothing to call it, else
//   { title, day, start, end, minutes, days, tag }
// start is null for a task; days is the weekdays it repeats on, or null.
// isTag says whether #word names something: "invoice #2207" does not, and what
// is not a tag stays in the title. dayFirst: in English, whether 1/2 is the
// first of February.
export function readPhrase(text, { lang = 'en', today, day = today, clock24 = false, dayFirst = false, isTag = () => true } = {}) {
  // One space at most: the patterns try every way to share out a run of them,
  // and a pasted line with a few thousand froze the screen.
  let s = asciiDigits(String(text || '').trim().replace(/\s+/g, ' '));
  if (!s) return null;
  if (lang === 'zh') s = hanHours(s);
  const en = lexicon('en'), local = lang === 'en' ? null : lexicon(lang);
  const both = local ? [local, en] : [en];

  let tag = null;
  const label = [...s.matchAll(/#([\p{L}\p{M}\p{N}_]+)/gu)].find(m => isTag(m[1]));
  if (label) { tag = label[1]; s = s.slice(0, label.index) + s.slice(label.index + label[0].length); }

  // Repeats first: "every Monday" must not be read as this Monday.
  let repeat = null, whole = s;
  for (const L of both) if (!repeat && (repeat = readRepeat(L, s))) s = repeat.rest;

  const o = { clock24, h24: !!local?.h24, part: null };
  const time = line => (local && localTime(local, line, o)) || englishTime(line, o);

  // Dates before times, or "Feb 14-16" is two to four in the afternoon. A
  // routine has no first or last day to give one to, so there it stays text.
  let date = null;
  for (const L of both) {
    if (!date && (date = readDate(L, s, { today, dayFirst, keep: !!repeat, own: L === both[0], hasTime: line => !!time(line) }))) s = date.rest;
  }

  let part = null, partIn = null;
  for (const L of both) if (!part && (part = dayPart(L, s))) partIn = L;
  o.part = part?.mer || null;

  let when = date?.day ? { day: date.day } : null, found = null;
  if (repeat) {
    found = time(s);
    // Only a block can repeat. A task keeps the words and gets the first day.
    s = found ? found.rest : whole;
  } else {
    // The time is read before the day, because "9 de la mañana" is not
    // tomorrow; then again, for "um 15 Uhr" split by a day word.
    found = local && localTime(local, s, o);
    if (found) s = found.rest;
    for (const L of both) if (!when && (when = readDay(L, s, today))) s = when.rest;
    if (!found && (found = time(s))) s = found.rest;
  }

  // The part of the day goes only when it said something the time did not,
  // or when it named the day ("tonight").
  const tonight = !!part && !!partIn.tonight && partIn.re(partIn.tonight).test(part.word);
  if (tonight && !when) when = { day: today };
  if (found && part && (found.usedPart || tonight)) s = s.replace(part.word, partIn.glue);
  // "Tonight at 12" is the midnight still to come, which the calendar files
  // under tomorrow. Today's was this morning.
  if (found && part?.mer === 'night' && found.start < 300 && when?.day === today) when = { day: addDays(today, 1) };

  const length = readLength(local || en, s);
  if (length) s = length.rest;

  let { start = null, end = null } = found || {};
  if (start != null && end == null) end = Math.min(1440, start + (Math.round(length?.minutes) || 60));

  const title = showDates(s).replace(/\s{2,}/g, ' ').replace(/^[\s,;，、]+|[\s,;，、]+$/g, '');
  if (!title) return null;
  const first = repeat && repeat.days.map(d => nextOn(today, d, 0)).sort()[0];
  return { title, start, end, tag, minutes: length ? length.minutes : null,
    day: first || when?.day || day, days: repeat && start != null ? repeat.days : null };
}
