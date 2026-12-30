#!/usr/bin/env node
// The add line, read in every language the app speaks.
//
// It understood English only, so in the other nine languages "Zahnarzt morgen
// um 15 Uhr" became a task for today with the whole sentence as its title.
// It also missed "14:30" in English, booked "Gym 06:00-07:00" at six in the
// evening, and could not repeat anything.
//
//   node tools/test-phrase.js
process.env.TZ = 'America/Toronto';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const JS = path.join(__dirname, '..', 'www', 'js');
const mod = f => import(pathToFileURL(path.join(JS, f)).href);

let failed = 0, total = 0;
const check = (name, ok, detail = '') => {
  total++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : '  -- ' + detail}`);
  if (!ok) failed++;
};

// 2026-12-16 is a Wednesday. The day on screen is another one, so a phrase
// that names no day can be told apart from one that says "today".
const TODAY = '2026-12-16', VIEW = '2026-12-20';
const hm = n => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
const DOW = ['su', 'mo', 'tu', 'we', 'th', 'fr', 'sa'];

// title | when | day    when: "15:00-16:00" or "task" or "task 45"
// day: +n from today, "-" for the day on screen, or the weekdays it repeats on
const CASES = {
  en: [
    ['Dentist 14:30', 'Dentist|14:30-15:30|-'],
    ['Gym 06:00-07:00', 'Gym|06:00-07:00|-'],
    ['Gym 7-9', 'Gym|19:00-21:00|-'],
    ['Call mum at 3', 'Call mum|15:00-16:00|-'],
    ['Call mum on Friday at 3pm', 'Call mum|15:00-16:00|+2'],
    ['Call from 3pm to 4pm', 'Call|15:00-16:00|-'],
    ['Dinner tonight at 8', 'Dinner|20:00-21:00|+0'],
    ['Study 1.5h', 'Study|task 90|-'],
    ['Study tomorrow 1h 30m', 'Study|task 90|+1'],
    ['Read for 45m', 'Read|task 45|-'],
    ['Trip day after tomorrow 9am', 'Trip|09:00-10:00|+2'],
    ['Football every Tuesday and Thursday 5pm', 'Football|17:00-18:00|tu,th'],
    ['Standup every weekday 9:15-9:30am', 'Standup|09:15-09:30|mo,tu,we,th,fr'],
    ['Walk every day 7-8am', 'Walk|07:00-08:00|su,mo,tu,we,th,fr,sa'],
    // Not times, and not days.
    ['Read John 3:16', 'Read John 3:16|task|-'],
    ['Call the bank every Monday', 'Call the bank every Monday|task|+5'],
    ['File 2026-10-12 report', 'File 2026-10-12 report|task|-'],
    ['Morning run', 'Morning run|task|-'],
    ['Buy 3 lamps', 'Buy 3 lamps|task|-'],
    ['Meeting at 45', 'Meeting at 45|task|-']
  ],
  es: [
    ['Gimnasio mañana 18:00', 'Gimnasio|18:00-19:00|+1'],
    ['Dentista el viernes a las 5 de la tarde', 'Dentista|17:00-18:00|+2'],
    ['Correr mañana a las 7 de la mañana', 'Correr|07:00-08:00|+1'],
    ['Correr mañana por la mañana a las 7', 'Correr|07:00-08:00|+1'],
    ['Clase de 9 a 11', 'Clase|09:00-11:00|-'],
    ['Cena esta noche a las 9', 'Cena|21:00-22:00|+0'],
    ['Llamar pasado mañana 20 minutos', 'Llamar|task 20|+2'],
    ['Reunión de 2 horas', 'Reunión de|task 120|-'],
    ['Yoga todos los lunes y miércoles 19:00', 'Yoga|19:00-20:00|mo,we'],
    ['Planificar la mañana', 'Planificar la mañana|task|-'],
    ['Gym tomorrow 6-7am', 'Gym|06:00-07:00|+1']
  ],
  pt: [
    ['Academia amanhã às 18h', 'Academia|18:00-19:00|+1'],
    ['Dentista sexta 15h30', 'Dentista|15:30-16:30|+2'],
    ['Aula das 9h às 11h', 'Aula|09:00-11:00|-'],
    ['Segunda reunião', 'Segunda reunião|task|-'],
    ['Reunião na segunda-feira às 10h', 'Reunião|10:00-11:00|+5'],
    ['Futebol toda quinta às 20h', 'Futebol|20:00-21:00|th'],
    ['Estudar 2h', 'Estudar|task 120|-']
  ],
  fr: [
    ['Dentiste demain à 14h30', 'Dentiste|14:30-15:30|+1'],
    ['Course vendredi 7h', 'Course|07:00-08:00|+2'],
    ['Réunion de 9h à 11h', 'Réunion|09:00-11:00|-'],
    ['Dîner ce soir à 8h', 'Dîner|20:00-21:00|+0'],
    ['Lire 1h30', 'Lire|task 90|-'],
    ['Appeler après-demain 20 minutes', 'Appeler|task 20|+2'],
    ['Yoga tous les mardis 18h-19h', 'Yoga|18:00-19:00|tu'],
    ['Parler à 3 clients', 'Parler à 3 clients|task|-']
  ],
  de: [
    ['Zahnarzt morgen um 15 Uhr', 'Zahnarzt|15:00-16:00|+1'],
    ['Laufen am Freitag um 7 Uhr', 'Laufen|07:00-08:00|+2'],
    ['Termin um 18.30 Uhr', 'Termin|18:30-19:30|-'],
    ['Kurs von 9 bis 11 Uhr', 'Kurs|09:00-11:00|-'],
    ['Anruf übermorgen 30 Minuten', 'Anruf|task 30|+2'],
    ['Essen heute Abend um 8', 'Essen|20:00-21:00|+0'],
    ['Joggen am Morgen', 'Joggen am Morgen|task|-'],
    ['Treffen 10 am Freitag', 'Treffen 10|task|+2'],
    ['Training jeden Dienstag 19:00', 'Training|19:00-20:00|tu']
  ],
  ru: [
    ['Врач завтра в 15:00', 'Врач|15:00-16:00|+1'],
    ['Встреча в пятницу в 10', 'Встреча|10:00-11:00|+2'],
    ['Пробежка в 7 утра', 'Пробежка|07:00-08:00|-'],
    ['Работа с 9 до 11', 'Работа|09:00-11:00|-'],
    ['Позвонить послезавтра 20 минут', 'Позвонить|task 20|+2'],
    ['Урок 2 часа', 'Урок|task 120|-'],
    ['Отпуск 3 дня', 'Отпуск 3 дня|task|-'],
    ['Йога каждую среду в 19:00', 'Йога|19:00-20:00|we']
  ],
  ar: [
    ['اجتماع غداً الساعة 3', 'اجتماع|15:00-16:00|+1'],
    ['رياضة يوم الجمعة الساعة ٧ صباحاً', 'رياضة|07:00-08:00|+2'],
    ['درس من 9 إلى 11', 'درس|09:00-11:00|-'],
    ['قراءة 30 دقيقة', 'قراءة|task 30|-'],
    ['رياضة كل اثنين الساعة 6 مساءً', 'رياضة|18:00-19:00|mo'],
    ['رياضة كل يوم الساعة 6 مساءً', 'رياضة|18:00-19:00|su,mo,tu,we,th,fr,sa']
  ],
  hi: [
    ['जिम कल सुबह 7 बजे', 'जिम|07:00-08:00|+1'],
    ['मीटिंग शुक्रवार को 3 बजे', 'मीटिंग|15:00-16:00|+2'],
    ['क्लास 9 बजे से 11 बजे तक', 'क्लास|09:00-11:00|-'],
    ['पढ़ाई 45 मिनट', 'पढ़ाई|task 45|-'],
    ['योग हर सोमवार शाम 6 बजे', 'योग|18:00-19:00|mo']
  ],
  zh: [
    ['明天下午3点开会', '开会|15:00-16:00|+1'],
    ['明天下午三点半开会', '开会|15:30-16:30|+1'],
    ['周五上午9点到11点培训', '培训|09:00-11:00|+2'],
    ['下周五上午9点培训', '培训|09:00-10:00|+9'],
    ['今晚8点吃饭', '吃饭|20:00-21:00|+0'],
    ['后天读书45分钟', '读书|task 45|+2'],
    ['每周一三五早上7点跑步', '跑步|07:00-08:00|mo,we,fr'],
    ['一周一次打扫', '一周一次打扫|task|-'],
    ['早一点睡', '早一点睡|task|-']
  ],
  ja: [
    ['明日の午後3時に会議', '会議|15:00-16:00|+1'],
    ['金曜日9時から11時まで研修', '研修|09:00-11:00|+2'],
    ['来週の金曜日10時半歯医者', '歯医者|10:30-11:30|+9'],
    ['勉強3時間', '勉強|task 180|-'],
    ['明後日読書45分', '読書|task 45|+2'],
    ['毎週火曜日19時ヨガ', 'ヨガ|19:00-20:00|tu'],
    ['日記を書く', '日記を書く|task|-']
  ]
};

(async () => {
  const { readPhrase } = await mod('phrase.js');
  const { addDays } = await mod('util.js');
  const { setLang, t, LANGS } = await mod('i18n.js');
  const read = (text, lang) => readPhrase(text, { lang, today: TODAY, day: VIEW, clock24: false });
  const show = p => {
    if (!p) return 'nothing';
    const when = p.start == null ? 'task' + (p.minutes ? ' ' + p.minutes : '') : `${hm(p.start)}-${hm(p.end)}`;
    const off = [0, 1, 2, 3, 5, 6, 7, 9].find(n => addDays(TODAY, n) === p.day);
    return `${p.title}|${when}|${p.days ? p.days.map(d => DOW[d]).join() : p.day === VIEW ? '-' : off == null ? p.day : '+' + off}`;
  };

  check('every language the app offers is covered', LANGS.every(l => CASES[l.code]?.length >= 5));
  for (const [lang, list] of Object.entries(CASES)) {
    for (const [typed, want] of list) {
      const got = show(read(typed, lang));
      check(`${lang}: ${typed}`, got === want, got);
    }
  }
  // Ordinary titles come through whole. Taking a word that was not a time
  // is worse than missing one that was: it changes what the person wrote.
  const PLAIN = {
    en: ['Pay invoice 2207', 'Call 555 1234', 'Ratio 4:3 export', 'Everyday carry list', 'Buy 2 tickets for 3 kids', 'Friday13 review', 'v1.2 release', 'Submit form 10-25'],
    es: ['Comprar 3 manzanas', 'Leer capítulo 7', 'Llevar a 2 niños', 'Cambiar la habitación 12', 'Limpiar de arriba a abajo'],
    pt: ['Comprar 3 livros', 'Ler a quinta parte', 'Ligar para as 2 irmãs', 'Quarta versão do texto'],
    fr: ['Acheter 3 pommes', 'Écrire à 2 amis', 'Relire le chapitre 7', 'Repas du soir'],
    de: ['3 Bücher kaufen', 'Kapitel 7 lesen', 'Um 3 Themen kümmern', 'Abendessen planen', 'Morgenroutine planen'],
    ru: ['Купить 3 книги', 'Сходить в 2 магазина', 'Прочитать главу 7', 'Завтрак для детей', 'Средства для дома'],
    ar: ['شراء 3 كتب', 'قراءة الفصل 7', 'كتابة رسالة'],
    hi: ['3 किताबें खरीदना', 'अध्याय 7 पढ़ना', 'बाज़ार से 2 किलो आलू', 'आलू साढ़े 3 किलो', 'सवा 2 लाख का बिल'],
    zh: ['买3本书', '读第7章', '一周总结', '写周报', '准备生日礼物'],
    ja: ['本を3冊買う', '第7章を読む', '日用品を買う', '月次報告', '朝食の準備']
  };
  for (const [lang, titles] of Object.entries(PLAIN)) for (const title of titles) {
    const got = show(read(title, lang));
    check(`${lang}: "${title}" is left as written`, got === `${title}|task|-`, got);
  }

  // What people really type, and what the first version made of it.
  const REAL = [
    ['en', 'Sleep tonight at 12', 'Sleep|00:00-01:00|+1', 'midnight tonight is not this morning'],
    ['en', 'Party tonight 10pm-1am', 'Party|22:00-24:00|+0'],
    ['en', 'Dinner with Ana tonight', 'Dinner with Ana tonight|task|+0', 'tonight is today, whatever day is on screen'],
    ['en', 'Standup 9.30am', 'Standup|09:30-10:30|-'],
    ['en', 'Standup 9.30-10.15am', 'Standup|09:30-10:15|-'],
    ['en', 'Pay $5-10', 'Pay $5-10|task|-', 'a price'],
    ['en', 'Pay 5-10€ fee', 'Pay 5-10€ fee|task|-', 'a price'],
    ['en', 'Score 3-1', 'Score 3-1|task|-', 'a range that runs backwards'],
    ['en', 'Party 20-12', 'Party 20-12|task|-', 'a date, not 20:00'],
    ['en', 'Work 9-5', 'Work|09:00-17:00|-'],
    ['en', 'Lunch 12-1', 'Lunch|12:00-13:00|-'],
    ['de', 'Party von 22 bis 1 Uhr', 'Party|22:00-24:00|-', 'past midnight, not one hour'],
    ['ru', 'Дежурство с 22 до 2', 'Дежурство|22:00-24:00|-', 'past midnight, not one hour'],
    ['fr', 'Fête de 21h à 2h', 'Fête|21:00-24:00|-', 'past midnight, not one hour'],
    ['es', 'Cena a las 9 y media de la noche', 'Cena|21:30-22:30|-'],
    ['es', 'Cita mañana a las 10 y cuarto', 'Cita|10:15-11:15|+1'],
    ['es', 'Cita a las 10 menos cuarto', 'Cita|09:45-10:45|-'],
    ['pt', 'Consulta às 9 e meia', 'Consulta|09:30-10:30|-'],
    ['pt', 'Jantar esta noite às 8', 'Jantar|20:00-21:00|+0'],
    ['fr', 'Réunion demain à 9h et demie', 'Réunion|09:30-10:30|+1'],
    ['fr', 'Train à 10h et quart', 'Train|10:15-11:15|-'],
    ['de', 'Treffen um halb 8', 'Treffen|07:30-08:30|-', 'half TO eight'],
    ['de', 'Treffen heute Abend um halb 8', 'Treffen|19:30-20:30|+0'],
    ['de', 'Arzt um Viertel nach 9', 'Arzt|09:15-10:15|-'],
    ['de', 'Kaffee um halb 3', 'Kaffee|14:30-15:30|-'],
    ['fr', 'Lire 2h et demie', 'Lire|task 150|-', 'a length'],
    ['es', 'Estudiar 2 horas y media', 'Estudiar|task 150|-', 'a length'],
    ['es', 'Café a las 3 y media', 'Café|15:30-16:30|-'],
    ['es', 'Comprar 2 y media docenas', 'Comprar 2 y media docenas|task|-'],
    ['de', 'Kosten von 5 bis 10 €', 'Kosten von 5 bis 10 €|task|-', 'a price'],
    ['zh', '周二十点开会', '开会|10:00-11:00|+6', 'Tuesday at ten'],
    ['en', 'Lunch 12-1pm $20', 'Lunch $20|12:00-13:00|-', 'the price is the 20'],
    ['zh', '星期三三点开会', '开会|15:00-16:00|+7', 'Wednesday at three'],
    ['zh', '周一二十点开会', '开会|20:00-21:00|+5', 'Monday at twenty'],
    ['zh', '每周一三十点开会', '开会|10:00-11:00|mo,we', 'both at ten, there is no hour thirty'],
    ['zh', '下午3点30分钟会议', '会议|15:00-15:30|-', 'three, for thirty minutes'],
    ['zh', '下午3点5个人开会', '5个人开会|15:00-16:00|-', 'five people, not five past'],
    ['zh', '下午3点10人开会', '10人开会|15:00-16:00|-', 'ten people, not ten past'],
    ['zh', '下午3点05分开会', '开会|15:05-16:05|-'],
    ['zh', '二十点开会', '开会|20:00-21:00|-'],
    ['zh', '二十二点半睡觉', '睡觉|22:30-23:30|-'],
    ['zh', '今晚12点睡觉', '睡觉|00:00-01:00|+1', 'midnight tonight is not this morning'],
    ['es', 'Comprar 3 libros a las 5', 'Comprar 3 libros|17:00-18:00|-', 'the first number is not the time'],
    ['de', '3 Bücher abholen um 15 Uhr', '3 Bücher abholen|15:00-16:00|-', 'the first number is not the time'],
    ['fr', 'Appeler 2 clients de 9h à 11h', 'Appeler 2 clients|09:00-11:00|-', 'the first number is not the time'],
    ['ru', 'Купить 3 книги в 15:00', 'Купить 3 книги|15:00-16:00|-', 'the first number is not the time'],
    ['zh', '买3本书下午5点', '买3本书|17:00-18:00|-', 'the first number is not the time'],
    ['en', 'Seat 40-45 guests 7-9pm', 'Seat 40-45 guests|19:00-21:00|-', 'the first range is not the time'],
    ['ja', '10時3人で会議', '3人で会議|10:00-11:00|-', 'three people, not three past'],
    ['ja', '10時10人で会議', '10人で会議|10:00-11:00|-', 'ten people, not ten past'],
    // साढ़े, सवा and पौने come before the hour, like "halb 8". ढ़ is typed both
    // as one letter (U+095D) and as ढ with a dot under it (U+0922 U+093C).
    ['hi', 'मीटिंग साढ़े 9 बजे', 'मीटिंग|09:30-10:30|-', 'half past nine'],
    ['hi', 'मीटिंग साढ़े 9 बजे', 'मीटिंग|09:30-10:30|-', 'the same, with the dot typed apart'],
    ['hi', 'डॉक्टर कल साढ़े 3 बजे', 'डॉक्टर|15:30-16:30|+1'],
    ['hi', 'योग शाम साढ़े 6 बजे', 'योग|18:30-19:30|-'],
    ['hi', 'योग सुबह साढ़े 6 बजे', 'योग|06:30-07:30|-'],
    ['hi', 'क्लास सवा 10 बजे', 'क्लास|10:15-11:15|-', 'quarter past ten'],
    ['hi', 'बस पौने 8 बजे', 'बस|07:45-08:45|-', 'quarter TO eight'],
    ['hi', 'पढ़ाई साढ़े 3 घंटे', 'पढ़ाई|task 210|-', 'three and a half hours, not a time'],
    ['hi', 'पढ़ाई सवा 2 घंटे', 'पढ़ाई|task 135|-', 'two and a quarter hours'],
    ['hi', 'मीटिंग 3 बजे साढ़े 2 घंटे', 'मीटिंग|15:00-17:30|-', 'a time and a length']
  ];
  for (const [lang, typed, want, why] of REAL) {
    const got = show(read(typed, lang));
    check(`${lang}: ${typed}${why ? ` (${why})` : ''}`, got === want, got);
  }
  // Dates. The day is written out here: today is Wednesday 2026-12-16.
  const at = (typed, lang, more) => {
    const p = readPhrase(typed, { lang, today: TODAY, day: VIEW, ...more });
    return p && `${p.title}|${p.start == null ? 'task' : `${hm(p.start)}-${hm(p.end)}`}|${p.day === VIEW ? '-' : p.day}`;
  };
  const J = '2027-01-14';
  const DATED = {
    en: [
      ['Dentist 14 Jan 3pm', `Dentist|15:00-16:00|${J}`], ['Dentist Jan 14 3pm', `Dentist|15:00-16:00|${J}`],
      ['Dentist 3pm on January 14th', `Dentist|15:00-16:00|${J}`], ['Dentist on the 14th of January at 3', `Dentist|15:00-16:00|${J}`],
      ['Dentist at 3 14 Jan', `Dentist|15:00-16:00|${J}`], ['Jan 14 dentist appointment', `dentist appointment|task|${J}`],
      ['Dentist Thu, 14 Jan 3-4pm', `Dentist|15:00-16:00|${J}`], ['Dentist Thursday Jan 14, 2027 9am', `Dentist|09:00-10:00|${J}`],
      ['Dentist - 14 Jan', `Dentist|task|${J}`], ['14 Jan: Dentist', `Dentist|task|${J}`], ['Dentist (14 Jan) 3pm', `Dentist|15:00-16:00|${J}`],
      ['Dentist 14-Jan 3pm', `Dentist|15:00-16:00|${J}`], ['Pay rent 1 Feb', 'Pay rent|task|2027-02-01'],
      ['Xmas party 24 Dec 6-9pm', 'Xmas party|18:00-21:00|2026-12-24'], ['Plan 16 Dec 5pm', 'Plan|17:00-18:00|2026-12-16'],
      ['Review 15 Dec', 'Review|task|2027-12-15'], ['Leap 29 Feb 9am', 'Leap|09:00-10:00|2028-02-29'],
      ['Dentist on the 14th at 3pm', `Dentist|15:00-16:00|${J}`], ['Rent by the 31st', 'Rent|task|2026-12-31'],
      ['Dentist Friday 18th 3pm', 'Dentist|15:00-16:00|2026-12-18'],
      ['Dentist on 1/14 3pm', `Dentist|15:00-16:00|${J}`], ['Dentist 1/14 3pm', `Dentist|15:00-16:00|${J}`],
      ['Dentist on 14/1 3pm', `Dentist|15:00-16:00|${J}`], ['Dentist 1/14/2027', `Dentist|task|${J}`],
      ['Dentist 2027-01-14 15:00', `Dentist|15:00-16:00|${J}`], ['Lunch 5 May 12-1pm', 'Lunch|12:00-13:00|2027-05-05'],
      // The title needs its date; the day is still read.
      ['Conference Feb 14-16', 'Conference Feb 14-16|task|2027-02-14'], ['Conference 14-16 Feb 9am-5pm', 'Conference 14-16 Feb|09:00-17:00|2027-02-14'],
      ['Trip from 14 Jan to 2 Feb', `Trip from 14 Jan to 2 Feb|task|${J}`], ['Submit before 14 Jan', `Submit before 14 Jan|task|${J}`],
      // Not dates.
      ['Notes of 12 Oct 2025', 'Notes of 12 Oct 2025|task|-'], ['Party 31 Apr', 'Party 31 Apr|task|-'],
      ['Call Jan 5 times', 'Call Jan 5 times|task|-'], ['Meet Jan 3pm', 'Meet Jan|15:00-16:00|-'], ['Meet Jan 10-11', 'Meet Jan|10:00-11:00|-'],
      ['March 3 miles', 'March 3 miles|task|-'], ['Ask if 3 may join', 'Ask if 3 may join|task|-'], ['Study Feb 3 hours', 'Study Feb|task|-'],
      ['Add 1/2 cup sugar at 3pm', 'Add 1/2 cup sugar|15:00-16:00|-'], ['24/7 support call 3pm', '24/7 support call|15:00-16:00|-'],
      ['Cut costs by 1/3', 'Cut costs by 1/3|task|-'], ['Stop by the 5th floor', 'Stop by the 5th floor|task|-'],
      ['Read the 14th chapter', 'Read the 14th chapter|task|-'], ['Install 14.1 at 3pm', 'Install 14.1|15:00-16:00|-']
    ],
    es: [
      ['Dentista 14 de enero a las 5', `Dentista|17:00-18:00|${J}`], ['Dentista el 14 de enero de 2027', `Dentista|task|${J}`],
      ['Dentista el jueves 14 a las 5', `Dentista|17:00-18:00|${J}`], ['Dentista viernes 14 a las 5', 'Dentista 14|17:00-18:00|2026-12-18'],
      ['Comprar el 1/2 kilo', 'Comprar el 1/2 kilo|task|-'], ['Dentista el 14 a las 5', `Dentista|17:00-18:00|${J}`],
      ['Dentista 14/1/2027', `Dentista|task|${J}`], ['Pagar el 1/2', 'Pagar|task|2027-02-01'],
      ['Viaje del 14 al 16 de enero', `Viaje del 14 al 16 de enero|task|${J}`], ['Regalo del 14 de febrero', 'Regalo del 14 de febrero|task|2027-02-14']
    ],
    pt: [
      ['Dentista 14 de janeiro às 15h', `Dentista|15:00-16:00|${J}`], ['Dentista dia 14 às 15h', `Dentista|15:00-16:00|${J}`],
      ['Pagar no dia 14/1', `Pagar|task|${J}`], ['Viagem de 14 a 16 de janeiro', `Viagem de 14 a 16 de janeiro|task|${J}`]
    ],
    fr: [
      ['Dentiste le 14 janvier à 15h', `Dentiste|15:00-16:00|${J}`], ['Loyer 1er février', 'Loyer|task|2027-02-01'],
      ['Dentiste jeudi 17 à 15h', 'Dentiste|15:00-16:00|2026-12-17'], ['Dentiste le 14/1 à 15h', `Dentiste|15:00-16:00|${J}`],
      ['Salon du 14 au 16 janvier', `Salon du 14 au 16 janvier|task|${J}`], ['Rendre avant le 14 janvier', `Rendre avant le 14 janvier|task|${J}`]
    ],
    de: [
      ['Zahnarzt am 14.1. um 15 Uhr', `Zahnarzt|15:00-16:00|${J}`], ['Zahnarzt 14.1. 15 Uhr', `Zahnarzt|15:00-16:00|${J}`],
      ['Zahnarzt am 14. Januar um 15 Uhr', `Zahnarzt|15:00-16:00|${J}`], ['Zahnarzt am Donnerstag, dem 14. Januar', `Zahnarzt|task|${J}`],
      ['Zahnarzt am 14. um 15 Uhr', `Zahnarzt|15:00-16:00|${J}`], ['Miete 1.2.2027', 'Miete|task|2027-02-01'],
      ['Messe vom 14. bis 16. Januar', `Messe vom 14. bis 16. Januar|task|${J}`],
      ['Treffen um 9.10 Uhr', 'Treffen|09:10-10:10|-'], ['Kapitel 2.1 lesen', 'Kapitel 2.1 lesen|task|-'],
      ['Den 2.1 Release testen', 'Den 2.1 Release testen|task|-'], ['Zahnarzt am 14.1 um 15 Uhr', `Zahnarzt|15:00-16:00|${J}`], ['Zahnarzt Do 14. 15 Uhr', `Zahnarzt|15:00-16:00|${J}`], ['Treffen mit Jan 15 Uhr', 'Treffen mit Jan|15:00-16:00|-']
    ],
    ru: [
      ['Врач 14 января в 15:00', `Врач|15:00-16:00|${J}`], ['Врач 14.01 в 15:00', `Врач|15:00-16:00|${J}`],
      ['Сдать до 14 января', `Сдать до 14 января|task|${J}`], ['Врач 14-го в 15:00', `Врач|15:00-16:00|${J}`],
      ['Купить 3 марки', 'Купить 3 марки|task|-'], ['Встреча в 9.10', 'Встреча в 9.10|task|-']
    ],
    ar: [['طبيب 14 يناير الساعة 3', `طبيب|15:00-16:00|${J}`], ['طبيب يوم ١٤ يناير', `طبيب|task|${J}`], ['طبيب يوم 14 الساعة 3', `طبيب|15:00-16:00|${J}`]],
    hi: [['डॉक्टर 14 जनवरी को 3 बजे', `डॉक्टर|15:00-16:00|${J}`], ['14 फ़रवरी की पार्टी', '14 फ़रवरी की पार्टी|task|2027-02-14'], ['डॉक्टर 14 तारीख को 3 बजे', `डॉक्टर|15:00-16:00|${J}`]],
    zh: [
      ['1月14日下午3点看牙医', `看牙医|15:00-16:00|${J}`], ['一月十四号下午三点看牙医', `看牙医|15:00-16:00|${J}`], ['14号下午3点看牙医', `看牙医|15:00-16:00|${J}`],
      ['1月14日至16日出差', `1月14日至16日出差|task|${J}`], ['1月14日前交报告', `1月14日前交报告|task|${J}`], ['明年5月1日旅行', '旅行|task|2027-05-01'],
      ['去3号楼', '去3号楼|task|-'], ['5月份总结', '5月份总结|task|-']
    ],
    ja: [
      ['1月14日の午後3時に歯医者', `歯医者|15:00-16:00|${J}`], ['1月14日(木)15時歯医者', `歯医者|15:00-16:00|${J}`], ['14日15時歯医者', `歯医者|15:00-16:00|${J}`],
      ['1月14日〜16日出張', `1月14日〜16日出張|task|${J}`], ['1月14日までに提出', `1月14日までに提出|task|${J}`], ['3日間の旅行', '3日間の旅行|task|-']
    ]
  };
  check('dates are covered in every language', LANGS.every(l => DATED[l.code]?.length >= 3));
  for (const [lang, list] of Object.entries(DATED)) for (const [typed, want] of list) {
    const got = at(typed, lang);
    check(`${lang}: ${typed}`, got === want, got);
  }
  check('where the day comes first, 1/2 is the first of February', at('Rent on 1/2', 'en', { dayFirst: true }) === 'Rent|task|2027-02-01'
    && at('Rent on 1/2', 'en') === 'Rent|task|2027-01-02', at('Rent on 1/2', 'en', { dayFirst: true }));
  check('a repeat keeps an end date in its title', show(read('Yoga every Monday 6pm until 14 Jan', 'en')) === 'Yoga until 14 Jan|18:00-19:00|mo'
    && show(read('Call mum every Monday until 14 Jan', 'en')) === 'Call mum every Monday until 14 Jan|task|+5', show(read('Yoga every Monday 6pm until 14 Jan', 'en')));

  const tagged = readPhrase('Pay invoice #2207 #work', { today: TODAY, isTag: x => x === 'work' });
  check('a # that names no category stays in the title', tagged.title === 'Pay invoice #2207' && tagged.tag === 'work', JSON.stringify(tagged));
  for (const [what, long] of [['spaces', 'every monday' + ' '.repeat(20000) + 'x'], ['words', 'lorem 5 ipsum '.repeat(1500)], ['digits', '1 '.repeat(10000)], ['dates', 'on 1/ 14 Jam '.repeat(1500)]]) {
    const t0 = Date.now();
    for (const { code } of LANGS) read(long, code);
    check(`a long paste (${what}) does not hang the field`, Date.now() - t0 < 3000, `${Date.now() - t0} ms`);
  }

  check('nothing typed is nothing', read('  ', 'en') === null && read('tomorrow 3pm', 'en') === null && read('明天下午3点', 'zh') === null);
  check('a 24-hour reader means 6:30 in the morning',
    readPhrase('Gym 6:30', { today: TODAY, clock24: true }).start === 390 && read('Gym 6:30', 'en').start === 1110);
  check('a category can be named in any script', read('Бег #работа', 'ru').tag === 'работа' && read('Бег #работа', 'ru').title === 'Бег');
  check('a repeat that includes today starts today', read('Yoga every Wednesday 6pm', 'en').day === TODAY);

  // The examples on screen have to work, in the language they are shown in.
  globalThis.document = { documentElement: {} };
  for (const { code } of LANGS) {
    await setLang(code);
    const a = read(t('today.nlEg1'), code), b = read(t('today.nlEg2'), code);
    check(`${code}: the first example books 6 to 7 in the morning`, a?.start === 360 && a.end === 420, `${t('today.nlEg1')} = ${show(a)}`);
    check(`${code}: the second is a 45 minute task for tomorrow`, b?.start === null && b.minutes === 45 && b.day === addDays(TODAY, 1), `${t('today.nlEg2')} = ${show(b)}`);
  }

  const src = fs.readFileSync(path.join(JS, 'phrase.js'), 'utf8');
  check('no lookbehind, which older phones cannot read', !/\(\?<[=!]/.test(src));
  const sw = fs.readFileSync(path.join(JS, '..', 'sw.js'), 'utf8');
  const missing = fs.readdirSync(JS).filter(f => f.endsWith('.js') && !sw.includes(`./js/${f}'`));
  check('every module is there offline', !missing.length, missing.join());

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
