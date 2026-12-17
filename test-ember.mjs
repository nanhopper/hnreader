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
  decodeHnEntities,
  safeHnUrl,
  formatHnLinkLabel,
  parseHnHtml,
  extractArchiveMirror,
  isSelfIdentifiedAuthor,
  normalizeMentionKey,
  findCaseInsensitiveRanges,
  pickReplyLookupRootIds,
  buildSearchMatchSnippet,
  searchLoadedComments,
  clampPreviewBlocks,
  buildThreadPreview,
  EMBER_DEFAULTS,
  EMBER_LIMITS
} = new Function(
  `${constants}\n${grab('buildItemClock')}\n${grab('analyzeThread')}\n${grab('emberScore')}\n${grab('emberScoreV2')}\n${grab('craftScore')}\n${grab('buildMissExport')}\n`
  + `${grab('decodeHnEntities')}\n${grab('safeHnUrl')}\n${grab('formatHnLinkLabel')}\n${grab('parseHnHtml')}\n${grab('extractArchiveMirror')}\n`
  + `${grab('isSelfIdentifiedAuthor')}\n${grab('normalizeMentionKey')}\n${grab('findCaseInsensitiveRanges')}\n${grab('pickReplyLookupRootIds')}\n`
  + `${grab('buildSearchMatchSnippet')}\n${grab('searchLoadedComments')}\n${grab('clampPreviewBlocks')}\n${grab('buildThreadPreview')}\n`
  + 'return { emberScore, emberScoreV2, craftScore, buildItemClock, analyzeThread, buildMissExport, '
  + 'decodeHnEntities, safeHnUrl, formatHnLinkLabel, parseHnHtml, extractArchiveMirror, isSelfIdentifiedAuthor, '
  + 'normalizeMentionKey, findCaseInsensitiveRanges, pickReplyLookupRootIds, buildSearchMatchSnippet, searchLoadedComments, '
  + 'clampPreviewBlocks, buildThreadPreview, EMBER_DEFAULTS, EMBER_LIMITS };'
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

// Thread preview & HTML sanitizer invariants:
// 1. Single-pass entity decoding (no double-unescaping), relative HN link resolution, javascript: rejection, script stripping.
const sanitizerBlocks = parseHnHtml(
  '&amp;lt;script&amp;gt;alert(1)&amp;lt;/script&amp;gt;'
  + '<p>&gt; Quoted line<p>Check <a href="javascript:alert(1)">bad</a> and '
  + '<a href="item?id=9224">item 9224</a> and '
  + '<a href="https:&#x2F;&#x2F;example.org&#x2F;deep&#x2F;specification&#x2F;v2?id=7#sec-3">https:&#x2F;&#x2F;example.org&#x2F;deep...</a>'
  + '<script>evil()</script><pre><code>const x = 1 &lt; 2;</code></pre>'
);
const previewSanitizerSafe = sanitizerBlocks.length === 4
  && sanitizerBlocks[0].text === '&lt;script&gt;alert(1)&lt;/script&gt;'
  && sanitizerBlocks[1].type === 'quote'
  && sanitizerBlocks[2].runs.some(r => r.kind === 'link' && r.href === 'https://news.ycombinator.com/item?id=9224')
  && sanitizerBlocks[2].runs.some(r => r.kind === 'link' && r.href === 'https://example.org/deep/specification/v2?id=7#sec-3')
  && !sanitizerBlocks[2].runs.some(r => r.kind === 'link' && /javascript/i.test(r.href || ''))
  && !sanitizerBlocks[2].text.includes('evil')
  && sanitizerBlocks[3].type === 'code'
  && sanitizerBlocks[3].text === 'const x = 1 < 2;';

// 2. Verified archive mirror extraction rejects spoofed query-param hosts and accepts exact archive hosts.
const archiveMirrorSafe = extractArchiveMirror({
  url: 'https://example.com/post',
  story_text: '<a href="https://evil.example.org/?u=https://web.archive.org/foo">spoof</a>'
}) === null && extractArchiveMirror({
  url: 'https://example.com/post',
  story_text: '<a href="https:&#x2F;&#x2F;web.archive.org&#x2F;web&#x2F;20261216&#x2F;https://example.com/post">mirror</a>'
}) === 'https://web.archive.org/web/20261216/https://example.com/post';

// 3. Cross-endpoint join: filters dead/missing Firebase kids before ranking, flags genuine Late arrival,
//    demotes <30m 0-reply visibility-slot boosts below established roots, and withholds "Top-ranked reply"
//    when Firebase's #1 reply is missing from Algolia.
const syntheticRoots = Array.from({ length: 20 }, (_, i) => ({
  id: 1001 + i,
  author: `reader_${i + 1}`,
  created_at_i: now - (22 - i) * 600,
  text: `Root discussion comment number ${i + 1} with substantive prose.`,
  children: i === 17
    ? [
        { id: 2001, author: null, created_at_i: now - 1500, text: '', children: [] }, // deleted #1 reply
        { id: 2002, author: 'replier_b', created_at_i: now - 1400, text: 'Available second reply.', children: [] },
        { id: 2003, author: 'replier_c', created_at_i: now - 1300, text: 'Available third reply.', children: [] }
      ]
    : []
}));
// Make root #20 (id 1020) a 3-minute-old 0-reply fresh visibility boost sitting at fb.kids[0]!
syntheticRoots[19].created_at_i = now - 180;
// Add a deleted parent (#3000) holding a self-identified author reply (#3001) + follow-up (#3002), plus OP reply (#3003).
const treeWithMakerAndLinks = {
  id: 1000,
  author: 'submitter_op',
  url: 'https://example.org/paper',
  text: 'See companion thread <a href="https:&#x2F;&#x2F;news.ycombinator.com&#x2F;item?id=8863">8863</a>',
  children: [
    ...syntheticRoots,
    {
      id: 3000,
      author: null,
      created_at_i: now - 5000,
      text: '',
      children: [
        {
          id: 3001,
          author: 'paper_author',
          created_at_i: now - 3200,
          text: 'Author here. Benchmark details are in <a href="https:&#x2F;&#x2F;github.com&#x2F;org&#x2F;repo#bench">repo#bench</a>.',
          children: []
        },
        {
          id: 3002,
          author: 'submitter_op',
          created_at_i: now - 3000,
          text: 'Submitted this because section 4 surprised me; see <a href="https:&#x2F;&#x2F;github.com&#x2F;org&#x2F;repo#bench">same link</a>.',
          children: []
        }
      ]
    }
  ]
};
const previewJoined = buildThreadPreview(
  treeWithMakerAndLinks,
  { kids: [999999, 1020, 1018, 1002, 1005] }, // 999999 is dead/missing; 1020 is fresh <30m 0-reply boost; 1018 is late arrival (#18/20 -> liveFbRank #2)
  { '1018': [2001, 2003, 2002] }, // 2001 missing -> 2003 must be labeled 'Reply', NOT 'Top-ranked reply'
  { objectID: '1000', author: 'submitter_op', url: 'https://example.org/paper' },
  now,
  new Map([['8863', { objectID: '8863', title: 'My YC app: Dropbox', points: 104, num_comments: 71 }]])
);
const previewJoinAccurate = previewJoined.orderingMode === 'hn_ranked'
  && previewJoined.featuredRoots[0].id === 1018 // established #1018 placed ahead of fresh boost #1020
  && previewJoined.featuredRoots[0].liveFbRank === 2 // true rank among resolved live roots preserved
  && previewJoined.featuredRoots[0].lateArrival === true
  && previewJoined.featuredRoots[0].topReply.id === 2003
  && previewJoined.featuredRoots[0].topReply.replyLabel === 'Reply'
  && previewJoined.featuredRoots[0].extraReplies.length === 1
  && previewJoined.featuredRoots[0].extraReplies[0].id === 2002
  && previewJoined.makerExchanges.length === 2
  && previewJoined.makerExchanges[0].role === 'Self-identified author'
  && previewJoined.makerExchanges[0].parentContext.available === false
  && previewJoined.makerExchanges[1].role === 'Submitter'
  && previewJoined.linksMentioned.length === 1
  && previewJoined.linksMentioned[0].href === 'https://github.com/org/repo#bench'
  && previewJoined.linksMentioned[0].mentionCount === 2;

// 4. Zero Firebase overlap / Firebase null degrades honestly without losing Algolia comments,
//    quoted "I wrote this" does NOT false-trigger Self-identified author, and dual char+block clamp bounds giant single paragraphs.
const zeroOverlapPreview = buildThreadPreview(
  {
    id: 4000,
    author: 'op',
    children: [{
      id: 4001,
      author: 'commenter',
      created_at_i: now - 900,
      text: 'People used to say "Author here, I wrote this" all the time. ' + 'word '.repeat(220),
      children: []
    }]
  },
  { kids: [88888, 88889] },
  null,
  { objectID: '4000', author: 'op' },
  now
);
const clampedCheck = clampPreviewBlocks(zeroOverlapPreview.featuredRoots[0].blocks);
const tinyRemainderBlocks = parseHnHtml('First paragraph of reasonable size.<p>Second paragraph.<p>Third paragraph.<p>Short tail.');
const tinyRemainderUnclamped = clampPreviewBlocks(tinyRemainderBlocks).clamped === false;
const waybackFormatted = formatHnLinkLabel(
  'https://web.archive.org/web/20261216004833/https://openintelligence.foundation/protect-open-models/',
  'https://web.archive.org/web/20261216004833/https://openintel...'
) === 'web.archive.org · openintelligence.foundation/protect-open-…';
const bareLinkNoEcho = buildThreadPreview(
  {
    id: 4100,
    author: 'op',
    url: 'https://example.org/post',
    children: [
      {
        id: 4101,
        author: 'op',
        created_at_i: now - 600,
        text: '<a href="https:&#x2F;&#x2F;en.wikipedia.org&#x2F;wiki&#x2F;Tethering">https:&#x2F;&#x2F;en.wikipedia.org&#x2F;wiki&#x2F;Tethering</a>',
        children: []
      },
      {
        id: 4102,
        author: 'reader',
        created_at_i: now - 300,
        text: 'See <a href="https:&#x2F;&#x2F;news.ycombinator.com&#x2F;item?id=4101">4101</a> and <a href="https:&#x2F;&#x2F;news.ycombinator.com&#x2F;item?id=8863">8863</a>',
        children: []
      }
    ]
  },
  { kids: [4101, 4102] },
  null,
  { objectID: '4100', author: 'op', url: 'https://example.org/post' },
  now,
  new Map([['8863', { objectID: '8863', title: 'My YC app: Dropbox', points: 104, num_comments: 71 }]])
);
const previewFallbacksAndClampsHold = zeroOverlapPreview.orderingMode === 'arrival_syncing'
  && zeroOverlapPreview.featuredRoots.length === 1
  && !zeroOverlapPreview.featuredRoots[0].liveFbRank
  && zeroOverlapPreview.makerExchanges.length === 0
  && isSelfIdentifiedAuthor('> Author here\n<p>He said "Author here" yesterday.') === false
  && clampedCheck.clamped === true
  && clampedCheck.previewBlocks[0].text.length < zeroOverlapPreview.featuredRoots[0].blocks[0].text.length
  && tinyRemainderUnclamped
  && waybackFormatted
  && bareLinkNoEcho.featuredRoots[0].role === 'Submitter'
  && bareLinkNoEcho.linksMentioned[0].excerpt === ''
  && bareLinkNoEcho.linksMentioned.some(l => l.label === 'Comment in this thread by op')
  && bareLinkNoEcho.linksMentioned.some(l => l.label === 'HN · My YC app: Dropbox (104p · 71c)');

// 5. In-thread loaded-comment filter invariants:
//    - <25 loaded comments keeps searchEntries empty; >=25 indexes every live comment once (including under deleted roots)
//    - literal substring matching handles regex metacharacters ('c++', '[pdf]'), inline-formatting spans ('<i>open</i> source'),
//      Unicode length-changing folds ('İstanbul'), author-only matches, abbreviated URL destinations, and deep-clamp centering.
const small24 = buildThreadPreview(
  {
    id: 5000,
    author: 'op',
    children: Array.from({ length: 24 }, (_, i) => ({
      id: 5001 + i, author: `u_${i}`, created_at_i: now - 600 + i, text: `Short note ${i}`, children: []
    }))
  },
  null,
  null,
  { objectID: '5000', author: 'op' },
  now
);
const searchableTree = {
  id: 6000,
  author: 'op',
  children: [
    ...Array.from({ length: 24 }, (_, i) => ({
      id: 6001 + i,
      author: i === 5 ? 'zig_maintainer' : `dev_${i}`,
      created_at_i: now - 3000 + i * 10,
      text: i === 2
        ? 'We love <i>open</i> source C++20 and [pdf] specs.'
        : (i === 3
          ? `${' filler'.repeat(180)} buried io_uring kernel benchmark at the very bottom.`
          : (i === 4
            ? 'Read <a href="https:&#x2F;&#x2F;example.org&#x2F;very&#x2F;deeply&#x2F;nested&#x2F;archive&#x2F;directory&#x2F;structure&#x2F;2026&#x2F;hidden-gem-paper.pdf">https:&#x2F;&#x2F;example.org&#x2F;very&#x2F;deep...</a>'
            : `Standard comment ${i}`)),
      children: []
    })),
    {
      id: 6100,
      author: null,
      created_at_i: now - 2500,
      text: '', // deleted root parent!
      children: [{
        id: 6101,
        author: 'istanbul_eng',
        created_at_i: now - 2400,
        text: 'İstanbul gateway latency dropped to 2ms.',
        children: []
      }]
    }
  ]
};
const searchablePreview = buildThreadPreview(
  searchableTree,
  { kids: [6004, 6003, 6005] },
  null,
  { objectID: '6000', author: 'op' },
  now
);
const unicodeRanges = findCaseInsensitiveRanges('İstanbul gateway', 'gateway');
const spanHits = searchLoadedComments(searchablePreview.searchEntries, 'open source c++20');
const regexMetaHits = searchLoadedComments(searchablePreview.searchEntries, '[pdf]');
const deepClampHits = searchLoadedComments(searchablePreview.searchEntries, 'io_uring');
const authorOnlyHits = searchLoadedComments(searchablePreview.searchEntries, 'zig_maintainer');
const hiddenHrefHits = searchLoadedComments(searchablePreview.searchEntries, 'hidden-gem-paper.pdf');
const deletedRootDescHits = searchLoadedComments(searchablePreview.searchEntries, 'latency dropped');
const replyTargetsPicked = pickReplyLookupRootIds(treeWithMakerAndLinks, { kids: [999999, 1020, 1018, 1002, 1005] }, now);
// Regression checks: tall short-line code blocks clamp to <= 8 lines; bare Wayback links don't echo 'web.archive.org ·';
// fresh <30m roots with only deleted children still demote in pickReplyLookupRootIds.
const tallCodeSnippet = buildSearchMatchSnippet({
  author: 'dev',
  blocks: parseHnHtml(`<pre><code>${Array.from({ length: 18 }, (_, i) => `step_${i}()`).join('\n')}</code></pre>`),
  hrefs: []
}, 'step_10');
const bareWaybackPreview = buildThreadPreview(
  {
    id: 7000,
    author: 'op',
    url: 'https://example.org/story',
    children: [{
      id: 7001,
      author: 'archiver',
      created_at_i: now - 600,
      text: '<a href="https:&#x2F;&#x2F;web.archive.org&#x2F;web&#x2F;20261216004833&#x2F;https://example.org/other">https:&#x2F;&#x2F;web.archive.org...</a>',
      children: []
    }]
  },
  { kids: [7001] },
  null,
  { objectID: '7000', author: 'op', url: 'https://example.org/story' },
  now
);
const freshWithDeletedChild = {
  id: 8000,
  children: Array.from({ length: 15 }, (_, i) => ({
    id: 8001 + i,
    author: `u_${i}`,
    created_at_i: i === 14 ? now - 120 : now - 7200 + i * 60,
    text: `Root ${i}`,
    children: i === 14
      ? [{ id: 8500, author: null, created_at_i: now - 60, text: '', children: [] }] // deleted child!
      : (i === 2 ? [
          { id: 8601, author: 'a', created_at_i: now - 3000, text: 'r1', children: [] },
          { id: 8602, author: 'b', created_at_i: now - 2900, text: 'r2', children: [] }
        ] : [])
  }))
};
const pickedDeadChildParity = pickReplyLookupRootIds(freshWithDeletedChild, { kids: [8015, 8001, 8002, 8003] }, now);

const inThreadSearchAccurate = small24.searchEntries.length === 0
  && searchablePreview.loadedCommentCount === 25
  && searchablePreview.searchEntries.length === 25
  && searchablePreview.searchEntries[0].id === 6004 // preserves HN root order first
  && unicodeRanges.length === 1 && 'İstanbul gateway'.slice(unicodeRanges[0][0], unicodeRanges[0][1]) === 'gateway'
  && spanHits.length === 1 && spanHits[0].entry.id === 6003
  && regexMetaHits.length === 1 && regexMetaHits[0].entry.id === 6003
  && deepClampHits.length === 1 && deepClampHits[0].snippet.needsExpand === true
  && deepClampHits[0].snippet.excerptBlocks[0].text.includes('io_uring')
  && authorOnlyHits.length === 1 && authorOnlyHits[0].snippet.authorMatched === true
  && hiddenHrefHits.length === 1 && hiddenHrefHits[0].snippet.matchedHref === 'https://example.org/very/deeply/nested/archive/directory/structure/2026/hidden-gem-paper.pdf'
  && deletedRootDescHits.length === 1 && deletedRootDescHits[0].entry.id === 6101 && deletedRootDescHits[0].entry.parentContext.available === false
  && replyTargetsPicked.length === 1 && replyTargetsPicked[0] === 1018
  && tallCodeSnippet.needsExpand === true
  && tallCodeSnippet.excerptBlocks[0].text.includes('step_10()')
  && tallCodeSnippet.excerptBlocks[0].text.split('\n').length <= 10
  && bareWaybackPreview.linksMentioned[0].excerpt === ''
  && pickedDeadChildParity.includes(8003);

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
  craftRescuesSilentGems,
  previewSanitizerSafe,
  archiveMirrorSafe,
  previewJoinAccurate,
  previewFallbacksAndClampsHold,
  inThreadSearchAccurate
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
  && craftRescuesSilentGems
  && previewSanitizerSafe
  && archiveMirrorSafe
  && previewJoinAccurate
  && previewFallbacksAndClampsHold
  && inThreadSearchAccurate ? 0 : 1);
