# HN Reader — The conversations worth catching

A lightweight, single-page Hacker News digest that surfaces the few threads worth your time. No server, no build step — just a plain HTML file that queries the public [HN Algolia API](https://hn.algolia.com/api).

## Why not just read the front page?

The HN front page ranks stories by a points/time decay formula, and raw sorts have their own blind spots: points alone miss the thread worth reading, comments alone reward flamewars, and both systematically hide anything posted in the last few hours. This app lets you filter by timeframe and rank by **Ember**, an absolute weighted-engagement score — alongside a **Craft** lens for quiet technical builds, papers, and essays, and a **Comments** mode that exists to check Ember's work.

## Features

- 💎 **Ember (v2)** — breadth-aware, maturity-projected score that ranks the few conversations you shouldn't miss
- ✦ **Craft mode** — isolates quiet technical repos, demos, papers, and essays (`rescued` badges mark silent gems below the Ember floor)
- 🔬 **Comments mode** — audit Ember by browsing raw comment thresholds, with everything Ember would have hidden marked
- 🩻 **Zero-request Thread X-Ray** — reconstructs root-comment timestamps (~14 s median precision) from monotonic HN item IDs to render 12-bin conversation-pulse sparklines, `wide` / `deep` / `merged` thread-shape pills, and Second-Chance Pool front-page rescues (`⚡ front page Xh ago`)
- 📖 **On-demand Thread Preview & Snapshot Filter** — zero background calls on load; clicking **Preview thread** joins Algolia's comment tree with HN's Firebase `kids` ordering (bounded to at most 5 requests) to render submission notes, **HN-ranked comments** with **Late arrival** annotations and top-ranked replies, **Submitter & author replies** with parent context, collapsed **Links mentioned**, and instant in-memory **Filter loaded comments** across the full loaded snapshot (including 350+ comment threads that HN paginates across `?p=2+`)
- 🎛️ **How Ember & Craft work** — in-app explainer with side-by-side Ember and Craft formulas, live counterfactual slider diff, `Ember v2 / v1` engine switch, and a **Blind A/B taste check**
- 🔎 Find and rank HN stories over 24 h / 3 d / 7 d / 30 d windows
- ⏱️ Trim the list to the time you actually have with a minimum-Ember threshold
- 🔗 Open the original submission from its headline or jump straight to the HN comments
- ✅ Track read stories locally, with controls to mark them read or unread
- 🔖 Persist filters and reflect them in the URL for bookmarkable, shareable views
- 🌓 Responsive light and dark themes — zero external dependencies

## The Ember score

Points measure approval, comments measure talkability, and neither alone tells you what to read. Ember combines them, then corrects for the two ways raw counts mislead you.

```math
\text{Ember} = \underbrace{\ln(\hat{P}+1) + \tfrac{1}{2}\ln(\hat{C}+1)}_{\text{magnitude}} - \underbrace{w \cdot d(P) \cdot \max\left(0, \ln\tfrac{r}{h\,t}\right)}_{\text{heat penalty}} - \underbrace{\tfrac{1}{4}\max\left(0, \ln\tfrac{a}{24}\right)}_{\text{staleness}}
```

where $a$ is the story's age in hours, $r = (C+1)/(P+1)$ is the comment-to-point ratio, $t=1.75$ for Ask HN and $1$ otherwise, and $\hat{P}, \hat{C}$ are the point and comment counts projected forward by the share of the accumulation curve already elapsed:

```math
\hat{P} = P / f(a), \quad \hat{C} = C / f(a), \quad f(a) = \max\left(1 - e^{-a/m},\ 0.2\right)
```

and $d(P)$ damps the heat penalty by how much endorsement the story actually collected:

```math
d(P) = \max\left(\frac{E}{E + P},\ 0.5\right)
```

Three corrections are doing the work:

- **Maturity projection.** Votes and comments accrue on a saturating curve, so a 3-hour-old story is a censored sample and can never win a raw-count sort. Dividing by $f(a)$ estimates where it will land, which surfaces breakouts hours earlier and makes everything in the window comparable. Capped at 5× so nothing brand new explodes.
- **Heat penalty.** Comments add value sublinearly up to a point; past it, a high ratio means an argument or a re-litigated topic rather than depth. Below the threshold the net exponent on $r$ is $+0.5$; above it the penalty takes over, so the response is an inverted-U rather than a straight reward. Ask HN gets a 1.75× threshold because participation is the format, not by itself evidence of a pile-on.
- **Endorsement damping.** A high ratio only means *pile-on* while few people have endorsed the story. Once many have, the same ratio describes a widely approved but divisive piece — which is signal, not noise. $d(P)$ therefore shrinks the penalty as points accumulate, but stops at $0.5$ so endorsement can forgive at most half. At the default weight, the net exponent on $r$ above the threshold runs from $-1.0$ for a story almost nobody upvoted to $-0.25$ for one that many did.

The $0.5$ floor on $d(P)$ and the $1.5$ minimum for $w$ are load-bearing. The magnitude term already contributes $+\tfrac{1}{2}$ per log-unit of comments, so an undamped $E/(E+P)$ eventually drops the penalty slope below that — at which point extra comments start *helping* again and the inverted-U collapses into exactly the flamewar-rewards-you behaviour Ember exists to prevent. The allowed settings keep $w \cdot d(P) > \tfrac{1}{2}$ at every point level. `test-ember.mjs` guards the full selectable weight range directly.

The scale is **absolute and logarithmic**: a score means the same thing in every timeframe. Before penalties, magnitude is the logarithm of the weighted reception index $(\hat P+1)\sqrt{\hat C+1}$, so every $+1$ is an $e$-fold increase in that index. If points and comments grow together, $+1$ corresponds to roughly $1.95\times$ both counts. Typical values run from 4 to 11. Stories at or above `emberBar` are badged **don't miss** — an absolute threshold, not a top-N, so on a dull day it correctly returns nothing.

### Three modes & zero-request Thread X-Ray

Ember is a set of explicit assumptions about what makes a conversation worth catching. Two companion modes complement it: **Craft** optimizes for quiet read-through appreciation rather than discussion, and **Comments** audits what Ember left out.

| Mode | Threshold | What it is for |
|---|---|---|
| **Ember** | Minimum Ember | Daily driver (`Ember v2` by default). Balances approval, breadth of independent root voices, and smooth pile-on damping. |
| **Craft** | Minimum Craft | Quiet technical read-through (`~5` stories/day, `~23`/week at `8.5+`). Rewards low chatter ratios, flat reply trees ($\le 2.1\times$ replies/root), and primary artifacts while discounting wire news and argument trenches. Marks quiet gems below your Ember floor as `rescued`. |
| **Comments** | Minimum comments | Unopinionated raw-comment audit. Stories below your Ember floor are tagged `Ember hid this` with a local `Ember missed this` export marker. |

Because Hacker News assigns every story and comment a single global monotonically increasing integer ID, each story's `children` array of root-comment IDs can be interpolated against the `(objectID, created_at_i)` pairs already loaded in the window (~14-second median timestamp accuracy, zero extra API calls). That powers:

- **Thread topology pills** — `wide` agora (many independent voices), `deep` trench (nested back-and-forth debates), and `merged` moderator-stub detection (linking to the active canonical sibling when loaded).
- **Conversation-pulse sparklines** — 12-bin root-comment arrival curves highlighting threads still actively buzzing.
- **Second-Chance Pool rescue** — `tags=front_page` cross-referencing plus root-comment onset detection surfaces older submissions that just reached the front page (`⚡ front page Xh ago`) and evaluates their maturity from front-page arrival rather than submission time.

### Ember v2 improvements & in-app A/B lab

`Ember v2` refines the baseline `v1` formula while keeping all five tunable parameters (`emberHeat`, `emberWeight`, `emberMaturity`, `emberEndorsement`, `emberBar`) on the same logarithmic scale:

- **Smooth $C^\infty$ softplus heat curve** instead of a sharp V-cusp at `r = emberHeat`.
- **Log-endorsement damping** across the full 150–3,000 point range (avoiding saturation at 150 points) while preserving strict inverted-U flamewar decline across all slider weights.
- **Root-breadth bonus & consensus stub guard** — rewards independent top-level voices (`story.children.length`) and prevents moderator-merged duplicate stubs (`1,700 pts / 4 comments`) from outranking genuine discussions, while rescuing quiet high-upvote technical pieces (`450 pts / 50 comments`).
- **Gentler multi-week staleness (`0.10` vs `0.25`)** so landmark essays stay visible in `7d` and `30d` windows.

Open **How Ember & Craft work** to toggle between `Ember v2` and `Ember v1 (legacy)` (`?emberEngine=v1`), inspect the live counterfactual diff (`+promoted / −dropped`), or run a **Blind A/B taste check** on boundary disagreements with scores hidden.

Where the disagreement actually lives, measured live over 7 days:

| Comments | Shown | Tagged *Ember hid this* |
|---|---|---|
| 100+ | 183 | 126 |
| 200+ | 91 | 38 |
| 500+ | 19 | 1 |

At 500+ Ember agrees with raw comment count almost perfectly, so there is nothing to learn. At 100+ the hidden set is too big to skim. **200+ over 7 days** is the useful audit: a few dozen judgement calls, which is a reviewable number. Regenerate this table for the current window with `node test-thresholds.mjs`.

### Choosing a threshold

The **Minimum Ember** control is the volume knob: pick the floor that matches the time you have. Measured against a live 24-hour window:

| Floor | Stories | Reading session |
|---|---|---|
| Any | ~200 | Browsing |
| 7.5+ | ~19 | A coffee |
| 8.5+ | ~8 | Ten minutes |
| 9+ | ~4 | Five minutes |
| 9.5+ | ~1 | The ones you'd regret missing |

### Tuning

Open **How Ember & Craft work** in the header for the side-by-side Ember and Craft formulas, the terms, and a slider for each parameter. Dragging previews the value; releasing rescores the stories already loaded, saves the setting and writes it to the URL, so a tuned setup stays bookmarkable. **Reset to defaults** restores all five.

Ranges spanning orders of magnitude use a logarithmic track. On a linear one the `emberEndorsement` default would sit 1.5% along it, leaving the useful range a few pixels wide.

Every parameter is also settable directly in the URL:

| Parameter | Symbol | Default | Range | Effect |
|---|---|---|---|---|
| `emberHeat` | $h$ | `1.2` | 0.05–20 | Base ratio at which comments start counting against a story. Ask HN uses 1.75× this baseline. |
| `emberWeight` | $w$ | `1.5` | 1.5–6 | How hard the heat penalty bites. The minimum preserves the post-threshold decline. |
| `emberMaturity` | $m$ | `6` | 0.5–72 | Accumulation-curve time constant in hours. Higher projects young stories further forward, favouring fresh ones more aggressively. |
| `emberEndorsement` | $E$ | `150` | 1–10000 | Points at which endorsement reaches its maximum half-penalty forgiveness. Higher keeps punishing divisive stories that many people upvoted. |
| `emberBar` | — | `9.5` | 0–20 | Score needed for the **don't miss** badge. Does not affect ranking. |

```
index.html?mode=ember&timeframe=86400&minEmber=9&emberHeat=0.9
```

The most direct way to judge a change: switch to Comments mode and tune from there. The **Ember hid this** marks update as you go, so you can see exactly which stories a setting excludes.

Hidden stories also have an **Ember missed this** control. It stores only the story-level fields already loaded by the reader; it never fetches comments or collects background observations. **Share marked misses** opens the native mobile share sheet with a small JSON file when file sharing is supported, so it can be saved to OneDrive, Files or another destination and attached to a later Copilot session. Other browsers fall back to downloading the same file. Nothing is uploaded automatically.

### A note on the API prefilter

The Algolia endpoint returns at most 1,000 hits, newest first, so an unfiltered 30-day query would silently discard everything older than its first thousand results. Each timeframe therefore carries a minimum-points prefilter (24 h → 5, 3 d → 10, 7 d → 20, 30 d → 200) chosen to keep the window under that cap.

A high floor would otherwise hide fresh stories that the maturity projection already rates highly — a six-hour-old story on 199 points and 239 comments clears the default floor yet sits below the 30-day prefilter. Any window whose floor exceeds the 24-hour floor therefore issues a second query covering the last 24 hours at the lower floor. The 30-day view at the low 7.5 floor (and in Craft mode, where 120-point builds can outscore 1,000-point debates) also adds a bounded 10-day query at 100 points: below that point count an older story cannot clear 7.5, while the query remains safely under the API cap. On `24h` and `3d` windows, a lightweight `tags=front_page` fetch also rescues Second-Chance Pool stories submitted days earlier that just reached the front page. Results are merged and deduplicated before scoring.

Stories that are both old and below their window's floor are still not retrieved; the cap makes some floor unavoidable. If a window ever does exceed 1,000 matches, the status bar says `first 1,000 matches` rather than failing silently.

Comments mode adds a `num_comments>=` query on top, which is not bounded by points and so is a separate cap risk. `test-thresholds.mjs` checks every mode/window/threshold combination against the cap; the worst case today is 30 days at 100+ comments, at 819 hits.

### Tests

```bash
node test-ember.mjs       # deterministic: scoring behaves as designed
node test-sliders.mjs     # deterministic: parameter sliders map exactly and clamp
node test-thresholds.mjs  # live: windows stay under the API cap, floors stay useful
```

## Running Locally

Open `index.html` directly in any modern browser:

```bash
# macOS
open index.html

# Linux
xdg-open index.html
```

No build step or local server required. The Algolia API is public and requires no API key.

## Deploying to GitHub Pages

1. Push this repository to GitHub.
2. Go to **Settings → Pages**.
3. Under **Source**, select **GitHub Actions**.
4. Push any commit to `main` — the workflow in `.github/workflows/deploy.yml` will build and publish the site automatically.
5. Your site will be live at `https://<username>.github.io/<repo>/`.

## License

MIT
