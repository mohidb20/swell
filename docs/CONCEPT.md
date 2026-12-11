# Swell: concept (Phase 0)

Decisions taken with the owner: evolve Swell (no new brand), audience is marketers and brand teams, free tiers only, built straight through without a separate approval gate. The brief's "no code before approval" rule was waived by the owner in chat.

## What is real, and what limits us

- **Real, daily:** Wikipedia pageviews, Google Trends, Hacker News for 141 tracked trends (7 categories), with a fitted lifecycle (stage, phase, window score, forecast band). Updated by a GitHub Action, served as static JSON.
- **Not available at $0 without a server:** shared live presence, a CMS, per-request OG images. Those are scoped as free-tier upgrades below, never faked.
- **Honesty rule:** every number on screen is from the snapshot and carries its source and "updated" time. Nothing decorative is presented as data. Where something is only art (twinkle, drift), the legend says what is data and what is not.

## Six concepts

| # | Concept | One sentence | Only-the-web element | Feasibility at $0 |
|---|---|---|---|---|
| 1 | **Observatory** | Culture as a night sky: every trend is a star, brightness = attention, colour = lifecycle stage, constellations = categories. | Live data, cursor and touch, time of day | High |
| 2 | **Cultural weather** | Trends as pressure systems and storms on a map; a forecast for culture. | Live data, location/time | Medium (needs a convincing spatial metaphor; trends have no geography) |
| 3 | **Ecosystem** | Trends as organisms that are born, grow, merge and die in a simulation. | Live data, simulation | Medium (the "merge" rules would be invented, which breaks the honesty rule) |
| 4 | **Signal from noise** | Opens as static; attention tunes trends out of it. | Input as the interaction | High, but thin on its own |
| 5 | **Collective prediction** | Visitors back which emerging trends will break out; the crowd layer is scored against reality. | Shared state across visitors | Low at $0 (needs a backend and enough visitors); Swell's public forecast ledger is the honest first version |
| 6 | **Trend radio** | A generative soundscape where each trend is a voice; you listen to culture. | Audio, live data | Medium (strong shareable moment, weak for scanning) |

### Opening ten seconds, signature interaction, difference per visit

1. **Observatory.** 0s: the page is dark, one star fades in. 1s: the rest bloom in over 1.5s, starting from the brightest. 3s: constellation lines draw between neighbours. 5s: a slow drift starts. 8s: the closest few stars near the cursor grow labels. *Signature:* the cursor is a lens that tunes the sky: stars near it sharpen and name themselves, the rest stay a soft glow. *Different each visit:* the snapshot changes daily, so stars move between core and rim, new ones appear (flagged "new since your last visit"), the sky tint follows your local hour. *Shareable moment:* "Save this sky" exports a PNG with the date and source baked in. *Risk:* a pretty toy if it is not also useful; mitigated by every star linking to the real trend page and a plain list alternative.
2. **Weather.** Rejected: trends have no geography, and a metaphor that needs invented data to fill the map is decoration.
3. **Ecosystem.** Rejected: only "birth" and "death" are data; "merge" would be made up.
4. **Signal from noise.** Kept as a *mechanic*, not a concept: the lens in concept 1 does this.
5. **Collective prediction.** Kept as phase 2: the ledger already scores forecasts in public. A visitor-vote layer needs a free-tier backend (Cloudflare Workers + KV) and enough traffic to mean anything.
6. **Radio.** Kept as an opt-in layer later (off by default): the same star data driving a generative bed.

## Recommendation: Observatory, with the signal-from-noise lens

It is the only concept where **every visual attribute is a real field** and the metaphor is honest: stars really are things you look at, whose brightness changes. It also answers the audience's question, "what is worth watching right now", at a glance, and it gets a shareable still for free.

### Encoding (the legend is part of the page)

| Visual | Data | Source field |
|---|---|---|
| Star size and glow | How far above its normal level attention is | `level` |
| Star colour | Lifecycle stage | `stage` |
| Distance from the galaxy's core | How far from the peak (core = peaking, rim = emerging or fading) | `phase` |
| Pulse speed | How fast it is changing | `growth` |
| Galaxy | Category | `category` |
| Ring around a star | Still has room to act on (window score 40+) | `window` |
| Twinkle, background dust, drift | Nothing. Art only. | none |

### Narrative arc (scroll as acts)

1. **Hook:** the sky assembles. Emotion: wonder. World: dark, quiet.
2. **Immersion:** you tune it with the cursor; labels resolve. Emotion: control.
3. **Insight:** filter by stage; the "most room to climb" stars ring. Emotion: "that one is early".
4. **Proof:** click through to a trend's fitted wave, and the public ledger of past forecast hits and misses. Emotion: trust.
5. **Action:** subscribe via the Atom feed or save the sky.

### Three screen-recordable moments

1. **The tuning:** sweep the cursor across a cluster; stars sharpen, names resolve, lines brighten, then fade as you leave.
2. **The stage filter:** press "Emerging"; every other star dims to dust and the emerging ones pulse once, in sequence from the rim inwards.
3. **The export:** press "Save this sky"; the frame freezes, a caption strip with the date and sources slides in, and the PNG downloads.

### Motion tokens

- Easing: `settle` cubic-bezier(.22,1,.36,1) for arrivals, `exit` cubic-bezier(.4,0,1,1) for leaving, spring (stiffness 170, damping 22) for the lens following the cursor.
- Durations: 120 / 220 / 420 / 900 / 1600 ms. Stagger 12 ms per star, capped at 900 ms total. Exits are faster than entrances (about 0.6x).
- The lens keeps the cursor's velocity (it overshoots slightly) rather than snapping.

### Type, colour, sound

- Type: Nunito (already shipped, variable weight). Labels use weight 700 near the lens, 500 elsewhere; no new font file.
- Colour: stage colours are fixed and also carried by shape (the stage glyph in labels), so colour is never the only signal. The sky tint shifts with the local hour (dawn, day-dusk, night).
- Sound: not built. Planned as opt-in and off by default.
- Calm and low-power: reduced motion draws one still frame and redraws only on interaction; Save-Data or a low-memory device caps resolution and drops glow. These are the same sky, not a lesser one.

## What was built vs what is left

See the README section "The sky" for the built part. Left, in order: stage-filter pulse sequence, the free-tier "what visitors watch" layer, an opt-in sound bed, per-trend OG cards in the sky style.
