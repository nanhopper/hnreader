import { readFileSync } from 'node:fs';

const html = readFileSync('index.html', 'utf8').replace(/\r\n/g, '\n');
const grab = name => {
  const start = html.indexOf(`    function ${name}(`);
  const end = html.indexOf('\n    }\n', start) + '\n    }\n'.length;
  if (start < 0 || end < start) throw new Error(`could not extract ${name}`);
  return html.slice(start, end);
};
const constants = html.slice(html.indexOf('const EMBER_DEFAULTS'), html.indexOf('const state ='));

const {
  emberScore,
  emberScoreV2,
  craftScore,
  buildItemClock,
  analyzeThread,
  buildMissExport,
  EMBER_DEFAULTS,
  EMBER_LIMITS
} = new Function(
  `${constants}\n${grab('buildItemClock')}\n${grab('analyzeThread')}\n${grab('emberScore')}\n${grab('emberScoreV2')}\n${grab('craftScore')}\n${grab('buildMissExport')}\n`
  + 'return { emberScore, emberScoreV2, craftScore, buildItemClock, analyzeThread, buildMissExport, EMBER_DEFAULTS, EMBER_LIMITS };'
)();

const now = Math.floor(Date.now() / 1000);
const story = (label, points, num_comments, ageHours) => ({
  label, title: label, points, num_comments, created_at_i: now - ageHours * 3600, ageHours
});

const cases = [
  story('Deep essay, quiet approval', 600, 180, 20),
  story('Fresh breakout', 180, 60, 4),
  story('Divisive but endorsed', 300, 900, 20),
  story('Pile-on, little approval', 60, 500, 20),
  story('Dull but upvoted', 120, 30, 22),
  story('Genuine megathread', 1500, 1200, 20),
  story('Brand new, no traction', 5, 1, 0.2)
];

const scored = cases
  .map(s => ({ ...s, ember: emberScore(s, now, EMBER_DEFAULTS) }))
  .sort((a, b) => b.ember - a.ember);

console.table(scored.map(s => ({
  story: s.label,
  points: s.points,
  comments: s.num_comments,
  age: `${s.ageHours}h`,
  ratio: ((s.num_comments + 1) / (s.points + 1)).toFixed(2),
  ember: s.ember.toFixed(2),
  flagged: s.ember >= EMBER_DEFAULTS.bar ? 'DON\'T MISS' : ''
})));

const order = scored.map(s => s.label);
const expected = [
  'Genuine megathread',
  'Deep essay, quiet approval',
  'Divisive but endorsed',
  'Fresh breakout',
  'Dull but upvoted',
  'Pile-on, little approval',
  'Brand new, no traction'
];
const ok = order.every((label, index) => label === expected[index]);
console.log(ok ? '\nPASS: ranking matches the designed ordering' : `\nFAIL: got ${order.join(' > ')}`);

// Monotonicity / sanity checks.
const base = story('base', 400, 160, 18);
const morePoints = emberScore({ ...base, points: 500 }, now, EMBER_DEFAULTS) > emberScore(base, now, EMBER_DEFAULTS);
const younger = emberScore({ ...base, created_at_i: now - 5 * 3600 }, now, EMBER_DEFAULTS) > emberScore(base, now, EMBER_DEFAULTS);
const flameHurts = emberScore({ ...base, num_comments: 2000 }, now, EMBER_DEFAULTS) < emberScore({ ...base, num_comments: 480 }, now, EMBER_DEFAULTS);
const finite = Number.isFinite(emberScore({ points: 0, num_comments: 0, created_at_i: now }, now, EMBER_DEFAULTS));

// Endorsement damping: at the same ratio, a story many people upvoted should
// keep less of the heat penalty than one almost nobody did.
const penaltyOf = (points, num_comments) => {
  const s = { points, num_comments, created_at_i: now - 20 * 3600 };
  return emberScore(s, now, { ...EMBER_DEFAULTS, weight: 0 }) - emberScore(s, now, EMBER_DEFAULTS);
};
const endorsementForgives = penaltyOf(600, 1800) < penaltyOf(60, 180);

// Regression guard: the inverted-U must survive at every point level. Plain
// E/(E+P) damping breaks this above ~300 points, where the magnitude term
// outruns the shrinking penalty and extra comments start helping again.
const uShapeHolds = [50, 200, 400, 800, 2000, 5000].every(points => {
  const at = num_comments => emberScore({ points, num_comments, created_at_i: now - 20 * 3600 }, now, EMBER_DEFAULTS);
  return at(points * 6) < at(points * 2);
});

// Every selectable weight must preserve the post-threshold decline, not just
// the default. This guards the relationship between the weight and damping
// floors that makes the inverted-U hold for highly endorsed stories.
const allowedWeightsHold = [EMBER_LIMITS.weight[0], EMBER_DEFAULTS.weight, EMBER_LIMITS.weight[1]]
  .every(weight => [50, 200, 400, 800, 2000, 5000].every(points => {
    const config = { ...EMBER_DEFAULTS, weight };
    const at = num_comments => emberScore({ points, num_comments, created_at_i: now - 20 * 3600 }, now, config);
    return at(points * 6) < at(points * 2);
  }));

// Ask HN is intentionally participatory. It gets a higher expected discussion
// baseline, while sufficiently extreme ratios must still lower its score.
const askBase = { title: 'Ask HN: What are you working on?', points: 372, num_comments: 1179, created_at_i: now - 87 * 3600 };
const genericBase = { ...askBase, title: 'A regular submission' };
const askScore = emberScore(askBase, now, EMBER_DEFAULTS);
const genericScore = emberScore(genericBase, now, EMBER_DEFAULTS);
const askGetsParticipatoryBaseline = askScore > genericScore;
const askClearsReadingFloor = askScore >= 8.5 && genericScore < 8.5;
const askHeatStillBites = emberScore({ ...askBase, num_comments: askBase.points * 8 }, now, EMBER_DEFAULTS)
  < emberScore({ ...askBase, num_comments: askBase.points * 3 }, now, EMBER_DEFAULTS);

const missExport = buildMissExport({
  version: 1,
  misses: {
    42: { objectID: '42', title: 'A missed story', ember: 8.4 }
  }
}, now, EMBER_DEFAULTS);
const missExportWorks = missExport.schema_version === 1
  && missExport.objective === 'threads a reader would regret missing'
  && missExport.exported_at === now
  && missExport.misses.length === 1
  && missExport.misses[0].objectID === '42'
  && missExport.active_config.heat === EMBER_DEFAULTS.heat;

// Item-ID clock & Thread X-Ray invariants.
const clockAnchors = [
  { objectID: '50000000', created_at_i: now - 36 * 3600 },
  { objectID: '50005000', created_at_i: now - 26 * 3600 },
  { objectID: '50010000', created_at_i: now - 10 * 3600 },
  { objectID: '50015000', created_at_i: now - 1 * 3600 }
];
const itemClock = buildItemClock(clockAnchors, now);
const clockExactMidpoint = Math.abs(itemClock(50012500) - (now - 5.5 * 3600)) < 1;
const clockMonotonic = [49999000, 50000000, 50002500, 50010000, 50016000]
  .map(id => itemClock(id))
  .every((ts, i, arr) => ts <= now && (i === 0 || ts >= arr[i - 1]));

// Second-Chance Pool story: posted 35h ago, 1 early comment, then front-page wave ~9h ago.
const scpStory = {
  objectID: '50000100',
  title: 'Show HN: Zero-request thread telemetry',
  points: 340,
  num_comments: 64,
  created_at_i: now - 35 * 3600,
  children: [
    50000150, // early comment right after submission
    50010500, 50010800, 50011200, 50011800, 50012400, 50013200,
    50014500, 50014700, 50014850, 50014950 // burst in last 2h
  ]
};
const scpXray = analyzeThread(scpStory, itemClock, now);
const secondChanceDetected = scpXray.isSecondChance
  && scpXray.lagHours >= 24
  && scpXray.frontPageAgeHours < 11
  && scpXray.isBuzzing
  && scpXray.bins.length === 12;

const agoraXray = analyzeThread({
  objectID: '50012000',
  points: 220,
  num_comments: 140,
  created_at_i: now - 8 * 3600,
  children: Array.from({ length: 80 }, (_, idx) => 50012010 + idx * 20)
}, itemClock, now);
const trenchXray = analyzeThread({
  objectID: '50012001',
  points: 220,
  num_comments: 140,
  created_at_i: now - 8 * 3600,
  children: Array.from({ length: 8 }, (_, idx) => 50012010 + idx * 20)
}, itemClock, now);
const mergedXray = analyzeThread({
  objectID: '50012002',
  points: 950,
  num_comments: 3,
  created_at_i: now - 12 * 3600,
  children: Array.from({ length: 11 }, (_, idx) => 50012010 + idx * 5) // includes deleted stubs
}, itemClock, now);
const topologiesClassified = agoraXray.topology === 'agora'
  && trenchXray.topology === 'trench'
  && mergedXray.topology === 'merged'
  && mergedXray.roots === 3;

// Ember v2 structural invariants: strict points monotonicity, active high-point endorsement,
// breadth reward (agora > trench at identical P & C), and consensus-floor stub rejection.
const v2PointsMonotone = [0.5, 2, 8, 36, 240].every(ageH =>
  [0, 5, 40, 250, 1200].every(num_comments => {
    const ptsGrid = [0, 10, 50, 150, 280, 340, 600, 2000];
    const scores = ptsGrid.map(points =>
      emberScoreV2({ points, num_comments, created_at_i: now - ageH * 3600 }, now, EMBER_DEFAULTS)
    );
    return scores.every((val, i) => Number.isFinite(val) && (i === 0 || val > scores[i - 1]));
  })
);
const v2WeightsHold = [EMBER_LIMITS.weight[0], EMBER_DEFAULTS.weight, EMBER_LIMITS.weight[1]]
  .every(weight => [50, 200, 600, 2000, 5000].every(points => {
    const cfg = { ...EMBER_DEFAULTS, weight };
    const at = num_comments => emberScoreV2({ points, num_comments, created_at_i: now - 20 * 3600 }, now, cfg);
    return at(points * 8) < at(points * 2);
  }));
const v2BreadthRewardsAgora = emberScoreV2({
  points: 220, num_comments: 200, created_at_i: now - 12 * 3600,
  children: Array.from({ length: 100 }, (_, i) => i + 1)
}, now, EMBER_DEFAULTS) > emberScoreV2({
  points: 220, num_comments: 200, created_at_i: now - 12 * 3600,
  children: Array.from({ length: 10 }, (_, i) => i + 1)
}, now, EMBER_DEFAULTS);
const v2ConsensusDistinguishesStub = emberScoreV2(
  { points: 460, num_comments: 52, created_at_i: now - 48 * 3600, children: Array.from({ length: 26 }, (_, i) => i + 1) },
  now,
  EMBER_DEFAULTS
) >= 8.5 && emberScoreV2(
  { points: 460, num_comments: 3, created_at_i: now - 48 * 3600, children: [1, 2, 3] },
  now,
  EMBER_DEFAULTS
) < 8.5;

// Craft lens invariants: elevates quiet technical builds/essays, penalizes deep trenches
// and wire-news debates, rejects merged stubs, and leaves Ask/Tell HN to Ember.
const quietRepo = {
  title: 'Show HN: Zero-copy WebGL 2 volumetric cloud renderer',
  url: 'https://github.com/example/cloud-shader',
  points: 280,
  num_comments: 45,
  created_at_i: now - 16 * 3600,
  children: Array.from({ length: 28 }, (_, i) => i + 1)
};
const wireDebate = {
  title: 'Regulators Clash Over Emergency Tech Tariff Proposal?',
  url: 'https://www.nytimes.com/2026/12/16/technology/tariff-debate.html',
  points: 1200,
  num_comments: 950,
  created_at_i: now - 16 * 3600,
  children: Array.from({ length: 160 }, (_, i) => i + 1)
};
const craftFavorsQuietBuildOverDebate = craftScore(quietRepo, now, EMBER_DEFAULTS) >= 8.5
  && craftScore(quietRepo, now, EMBER_DEFAULTS) - craftScore(wireDebate, now, EMBER_DEFAULTS) >= 2.0;

const craftPenalizesTrenchesAtSameStats = craftScore({
  title: 'Deterministic BitTorrent Infohashes',
  url: 'https://blog.example.org/bittorrent',
  points: 320,
  num_comments: 80,
  created_at_i: now - 14 * 3600,
  children: Array.from({ length: 50 }, (_, i) => i + 1)
}, now, EMBER_DEFAULTS) > craftScore({
  title: 'Deterministic BitTorrent Infohashes',
  url: 'https://blog.example.org/bittorrent',
  points: 320,
  num_comments: 80,
  created_at_i: now - 14 * 3600,
  children: Array.from({ length: 10 }, (_, i) => i + 1)
}, now, EMBER_DEFAULTS);

const craftRejectsMergedStubs = craftScore({
  title: 'Major launch stub',
  url: 'https://example.org/launch',
  points: 1715,
  num_comments: 4,
  created_at_i: now - 20 * 3600,
  children: [1, 2, 3, 4]
}, now, EMBER_DEFAULTS) < 3.0;

const craftExcludesAskTell = craftScore({
  title: 'Ask HN: What are you working on?',
  points: 400,
  num_comments: 300,
  created_at_i: now - 12 * 3600
}, now, EMBER_DEFAULTS) === 0 && craftScore({
  title: 'Tell HN: Thank you',
  points: 400,
  num_comments: 80,
  created_at_i: now - 12 * 3600
}, now, EMBER_DEFAULTS) === 0;

const silentEssay = {
  title: 'Volumetric clouds in WebGL 2',
  url: 'https://example.dev/volumetric-clouds',
  points: 460,
  num_comments: 52,
  created_at_i: now - 48 * 3600,
  children: Array.from({ length: 28 }, (_, i) => i + 1)
};
const craftRescuesSilentGems = emberScore(silentEssay, now, EMBER_DEFAULTS) < 8.5
  && craftScore(silentEssay, now, EMBER_DEFAULTS) >= 9.0;

console.log({
  morePoints,
  younger,
  flameHurts,
  finite,
  endorsementForgives,
  uShapeHolds,
  allowedWeightsHold,
  askGetsParticipatoryBaseline,
  askClearsReadingFloor,
  askHeatStillBites,
  missExportWorks,
  clockExactMidpoint,
  clockMonotonic,
  secondChanceDetected,
  topologiesClassified,
  v2PointsMonotone,
  v2WeightsHold,
  v2BreadthRewardsAgora,
  v2ConsensusDistinguishesStub,
  craftFavorsQuietBuildOverDebate,
  craftPenalizesTrenchesAtSameStats,
  craftRejectsMergedStubs,
  craftExcludesAskTell,
  craftRescuesSilentGems
});
process.exit(ok
  && morePoints
  && younger
  && flameHurts
  && finite
  && endorsementForgives
  && uShapeHolds
  && allowedWeightsHold
  && askGetsParticipatoryBaseline
  && askClearsReadingFloor
  && askHeatStillBites
  && missExportWorks
  && clockExactMidpoint
  && clockMonotonic
  && secondChanceDetected
  && topologiesClassified
  && v2PointsMonotone
  && v2WeightsHold
  && v2BreadthRewardsAgora
  && v2ConsensusDistinguishesStub
  && craftFavorsQuietBuildOverDebate
  && craftPenalizesTrenchesAtSameStats
  && craftRejectsMergedStubs
  && craftExcludesAskTell
  && craftRescuesSilentGems ? 0 : 1);
