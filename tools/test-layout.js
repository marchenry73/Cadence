#!/usr/bin/env node
// Where overlapping blocks sit on the day grid (layout.js), pinned.
//
// Today's spine and the week grid both draw from packOverlaps / capDensity /
// laneStyle / placeInGrid, so a wrong lane here hides a real meeting on both.
// No test touched any of it. Every claim below is about what is drawn: no two
// shown blocks that overlap in time share a lane, nothing is narrower than
// the legibility floor, nothing is lost without a chip to open it.
//
//   node tools/test-layout.js
const path = require('path');
const { pathToFileURL } = require('url');
const mod = f => import(pathToFileURL(path.join(__dirname, '..', 'www', 'js', f)).href);

let failed = 0, total = 0;
const check = (name, ok, detail = '') => {
  total++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : '  -- ' + detail}`);
  if (!ok) failed++;
};

(async () => {
  const L = await mod('layout.js');
  const b = (id, start, end) => ({ id, start, end });
  const byId = (arr, id) => arr.find(x => x.id === id);
  const collide = (x, y) => x.start < y.end && x.end > y.start;
  // The invariant everything else rests on.
  const noLaneShared = (arr) => {
    for (const x of arr) for (const y of arr) {
      if (x === y || !collide(x, y)) continue;
      const xs = [x.lane, x.lane + x.span], ys = [y.lane, y.lane + y.span];
      if (xs[0] < ys[1] && ys[0] < xs[1]) return false;
    }
    return true;
  };

  // ---------------------------------------------------------- packOverlaps
  check('empty / missing input', L.packOverlaps([]).length === 0 && L.packOverlaps(null).length === 0);

  const solo = L.packOverlaps([b('a', 540, 600)]);
  check('a lone block takes the whole column', solo[0].lane === 0 && solo[0].lanes === 1 && solo[0].span === 1);

  const input = [b('a', 540, 600)];
  L.packOverlaps(input);
  check('does not mutate its input', input[0].lane === undefined);

  const two = L.packOverlaps([b('a', 540, 600), b('b', 570, 630)]);
  check('two concurrent blocks split into two lanes',
    byId(two, 'a').lane !== byId(two, 'b').lane && two.every(x => x.lanes === 2));

  const back = L.packOverlaps([b('a', 540, 600), b('b', 600, 660)]);
  check('back-to-back blocks do not compete for width',
    back.every(x => x.lanes === 1 && x.lane === 0));

  // A-B and B-C collide, A-C do not: still one cluster, and A/C may share a lane.
  const chain = L.packOverlaps([b('a', 540, 600), b('b', 590, 660), b('c', 650, 700)]);
  check('overlap is transitive: one cluster', new Set(chain.map(x => x.cluster)).size === 1);
  check('chain uses the minimum two lanes', chain.every(x => x.lanes === 2), JSON.stringify(chain));
  check('chain: no collision shares a lane', noLaneShared(chain));

  // The 5pm block that overlaps nothing must not shrink for the 9am pile-up.
  const pile = L.packOverlaps([b('a', 540, 600), b('b', 540, 600), b('c', 540, 600), b('late', 1020, 1080)]);
  check('a pile-up does not narrow an unrelated block', byId(pile, 'late').lanes === 1);
  check('three identical blocks get three lanes', byId(pile, 'a').lanes === 3);
  check('pile: no collision shares a lane', noLaneShared(pile));

  // Long block + one short meeting: the short one is beside it, the long one
  // stays the left lane; after the meeting ends nothing else widens it wrongly.
  const longShort = L.packOverlaps([b('long', 540, 720), b('short', 600, 630)]);
  check('longer block on a tie takes the left lane',
    byId(L.packOverlaps([b('s', 540, 560), b('l', 540, 700)]), 'l').lane === 0);
  check('long + short: two lanes, neither widened over the other',
    longShort.every(x => x.span === 1 && x.lanes === 2));

  // Widen: three lanes, but a block whose neighbours are empty for its span grows.
  const widen = L.packOverlaps([
    b('a', 540, 720), b('b', 540, 560), b('c', 540, 560), b('d', 660, 700)]);
  // a lane0 (540-720); b lane1; c lane2; d fits lane1 (free after 560).
  check('widen: a block grows across lanes empty for its whole span',
    byId(widen, 'd').span === 2 && byId(widen, 'd').lane === 1, JSON.stringify(byId(widen, 'd')));
  check('widen: blocked neighbour keeps span 1', byId(widen, 'b').span === 1);
  check('widen: no collision shares a lane', noLaneShared(widen));

  // Zero-length block inside another must not vanish or throw.
  const zero = L.packOverlaps([b('a', 540, 600), b('z', 570, 570)]);
  check('zero-length block is kept', zero.length === 2);

  // Output is chronological.
  const order = L.packOverlaps([b('c', 700, 720), b('a', 540, 560), b('b', 600, 620)]);
  check('output is chronological', order.map(x => x.id).join('') === 'abc');

  // Randomised: the invariant holds for arbitrary days.
  let seed = 12345;
  const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  let bad = 0;
  for (let i = 0; i < 300; i++) {
    const items = Array.from({ length: 1 + rnd(12) }, (_, k) => {
      const s = rnd(1380), len = 5 + rnd(240);
      return b('i' + k, s, Math.min(1440, s + len));
    });
    const out = L.packOverlaps(items);
    if (out.length !== items.length || !noLaneShared(out)
      || out.some(x => x.lane + x.span > x.lanes)) bad++;
  }
  check('300 random days: no shared lane, nothing lost, nothing past the last lane', bad === 0, `${bad} bad`);

  // ----------------------------------------------------------- visibleLanes
  check('one lane is always shown', L.visibleLanes(40, 1, 4, 1) === 1);
  check('two lanes shown when the column can carry both', L.visibleLanes(200, 2, 4, 1) === 2);
  check('two lanes on a 104px phone column collapse to one + chip', L.visibleLanes(104, 2, 4, 1) === 1);
  check('never fewer than one lane, however narrow', L.visibleLanes(10, 6, 4, 1) === 1);
  check('never more lanes than exist', L.visibleLanes(2000, 3, 4, 1) === 3);
  let under = 0;
  for (let w = 40; w <= 400; w += 3) for (let n = 2; n <= 6; n++) {
    const v = L.visibleLanes(w, n, L.GAP_PX, 1);
    // A kept block's width (last lane gets the full share) must not fall under the floor
    // unless it is the single-lane fallback.
    if (v > 1 && (w - L.overflowW(1) * (v < n ? 1 : 0)) / v - L.GAP_PX < L.MIN_LEGIBLE - 0.5) under++;
  }
  check('no width/lane combination draws under the legibility floor', under === 0, `${under} under`);
  check('larger text scale shows fewer lanes',
    L.visibleLanes(260, 4, 4, 1.5) <= L.visibleLanes(260, 4, 4, 1));

  // ------------------------------------------------------------- capDensity
  const five = L.packOverlaps([1, 2, 3, 4, 5].map(i => b('p' + i, 540, 600)));
  const capped = L.capDensity(five, 100, 1);
  check('capDensity: shown + hidden accounts for every block',
    capped.shown.length + capped.piles.reduce((a, p) => a + p.items.length, 0) === 5);
  check('capDensity: a narrow column collapses the pile behind one chip',
    capped.piles.length === 1 && capped.shown.length >= 1);
  check('capDensity: pile spans the hidden blocks\' time',
    capped.piles[0].start === 540 && capped.piles[0].end === 600);
  check('capDensity: kept blocks re-span the remaining lanes',
    capped.shown.every(x => x.span === 1 && x.lane < x.lanes && x.capped));
  const wide = L.capDensity(L.packOverlaps([1, 2].map(i => b('w' + i, 540, 600))), 400, 1);
  check('capDensity: a wide column shows everything, no chip', wide.piles.length === 0 && wide.shown.length === 2);
  const empty = L.capDensity([], 100, 1);
  check('capDensity: empty', empty.shown.length === 0 && empty.piles.length === 0);

  // ------------------------------------------------------------ placeInGrid
  const pph = 60;
  const mid = L.placeInGrid(540, 600, pph, 30);
  check('placeInGrid: ordinary block', mid.top === 540 && mid.height === 60);
  const tiny = L.placeInGrid(600, 605, pph, 30);
  check('placeInGrid: a short block gets the minimum height', tiny.height === 30);
  const late = L.placeInGrid(1430, 1439, pph, 30);
  check('placeInGrid: a 23:50 block gives back height, not position',
    late.top === 1430 && late.height === 24, JSON.stringify(late));
  check('placeInGrid: gap is taken out of the height', L.placeInGrid(540, 600, pph, 30, 4).height === 56);
  check('placeInGrid: top never negative', L.placeInGrid(-30, 30, pph, 30).top === 0);

  // -------------------------------------------------------------- laneStyle
  const full = L.laneStyle({ lane: 0, lanes: 1, span: 1 });
  check('laneStyle: single lane is flush, no gutter', full.left === '0%' && full.width === 'calc(100% - 0px)', JSON.stringify(full));
  const first = L.laneStyle({ lane: 0, lanes: 2, span: 1 });
  check('laneStyle: first of two pays a gutter', first.width === 'calc(50% - 4px)' && first.left === '0%');
  const last = L.laneStyle({ lane: 1, lanes: 2, span: 1 });
  check('laneStyle: last lane runs flush', last.width === 'calc(50% - 0px)' && last.left === '50%' && last.z === 1);
  check('laneStyle: floor wraps width in max()', L.laneStyle({ lane: 0, lanes: 3, span: 1 }, 4, 56).width.startsWith('max('));
  check('laneStyle: reserved chip strip is charged once',
    L.laneStyle({ lane: 0, lanes: 2, span: 1 }, 4, 0, 26).left === 'calc((100% - 26px) * 0.000000)');

  // ----------------------------------------------- focus window and opening
  check('inFocusMin: forward window', L.inFocusMin(600, 540, 1020) && !L.inFocusMin(1100, 540, 1020));
  check('inFocusMin: wrapping window (night shift)', L.inFocusMin(1400, 1320, 360) && L.inFocusMin(100, 1320, 360) && !L.inFocusMin(720, 1320, 360));
  check('inFocusMin: empty window is never in focus', !L.inFocusMin(540, 540, 540) && !L.inFocusMin(0, 540, 540));
  check('offHoursBand: forward window lights the middle',
    L.offHoursBand(540, 1020, 60).includes('transparent 540px 1020px'));
  check('offHoursBand: empty window dims the whole day',
    L.offHoursBand(540, 540, 60) === 'linear-gradient(var(--offhours) 0 1440px)');
  check('offHoursBand: wrapping window keeps stops in order',
    L.offHoursBand(1320, 360, 60) === 'linear-gradient(to bottom, transparent 0 360px, var(--offhours) 360px 1320px, transparent 1320px 1440px)');
  check('openingMinute: today opens at now', L.openingMinute({ isToday: true, nowMin: 725 }) === 725);
  check('openingMinute: another day opens at its first event', L.openingMinute({ isToday: false, nowMin: 725, firstEventMin: 480 }) === 480);
  check('openingMinute: an empty day opens at focus start', L.openingMinute({ isToday: false, nowMin: 725, focusStart: 510 }) === 510);
  check('openingMinute: an event at midnight is not treated as missing',
    L.openingMinute({ isToday: false, nowMin: 725, firstEventMin: 0 }) === 0);
  check('typeScale: 1 without a document', L.typeScale() === 1);

  console.log(`\n${total - failed}/${total} passed`);
  process.exit(failed ? 1 : 0);
})();
