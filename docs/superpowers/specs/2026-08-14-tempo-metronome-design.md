# TEMPO — Lifting Tempo Metronome (Design Spec)

**Date:** 2026-08-14
**Status:** Approved pending user review
**Repo:** JaetGym

## What it is

A web app (PWA) that coaches a lifter through prescribed lifting tempo. The user
enters the classic 4-number tempo prescription — eccentric / pause / concentric /
pause (e.g. `3-1-1-2`) — plus reps, sets, and rest. The app then runs the set:
a voice counts every phase of every rep through the user's headphones while the
screen displays the phase full-bleed in color, glanceable from the floor.

Spider-Man-inspired visual theme, implemented as a swappable skin (all colors,
words, and icons live in one tokens file). Personal-use app; if ever published,
the skin swaps to a generic web-slinger theme to avoid Marvel IP.

## Decisions made during brainstorming

| Question | Decision |
|---|---|
| Scope | Simple tempo metronome only — no workout logging, no accounts |
| Platform | Web app / PWA (vanilla HTML/CSS/JS, no framework, no build step) |
| Cues | Voice counting (primary) + full-screen visual phases + Web Audio clicks |
| Structure | Two screens: Setup → Run |
| Set model | Reps + sets + rest timer; next set auto-starts after rest |
| Pull movements | Toggle flips cue order; the 4 numbers keep eccentric-first meaning |
| Theme | Spider-Man-inspired skin; app title is "TEMPO" (not "Spidey") |

## The 4 numbers

Inputs are always in standard eccentric-first notation:

1. **Down** — eccentric (lowering), seconds
2. **Pause** — hold after lowering (bottom), seconds
3. **Up** — concentric (lifting), seconds
4. **Pause** — hold after lifting (top), seconds

Execution order depends on the movement toggle:

- **Starts by lowering** (squat, bench): Down → Bottom pause → Up → Top pause
- **Starts by lifting** (row, pull-up): Up → Top pause → Down → Bottom pause

A rep is one full 4-phase cycle in execution order. Phases with 0 seconds are
skipped entirely (no cue, no click).

## Screen 1 — Setup

Dark navy background, faint white web-line pattern, red accents, bold display
font (open-licensed, bundled locally for offline use).

| Control | Range / default |
|---|---|
| 4 tempo steppers (Down / Pause / Up / Pause) | 0–10 s each; live notation preview `3 · 1 · 1 · 2` |
| Movement toggle | "Starts by lowering (squat, bench)" ↔ "Starts by lifting (row, pull-up)" |
| Reps | 1–50, default 8 |
| Sets | 1–10, default 3 |
| Rest | 0–600 s in 15 s steps, default 90 (0 = no rest timer; after each set the app waits, showing a "Start set N" button) |
| Lead-in | 5 / 10 / 15 s segmented control, default 5 |
| START | Giant red button |

- All settings persist to localStorage and reload on next visit.
- Validation: if all four tempo numbers are 0, START is disabled.
- START tap also unlocks audio (speech synthesis + Web Audio) per iOS rules.

## Screen 2 — Run

Full-bleed background color = current phase, with web-line overlay:

| Phase | Color | On-screen word |
|---|---|---|
| Down (eccentric) | Blue `#185FA5` | DOWN |
| Up (concentric) | Red `#A32D2D` | UP |
| Either pause | Near-black navy `#14192e` | HOLD |

On screen: set counter (Set 1/3), rep counter (Rep 3/8), giant phase word,
giant per-phase countdown number, a 4-segment progress bar for the current
rep's phases, current voice line, Pause and End controls.

### Voice script

| Moment | Voice |
|---|---|
| START tapped | "Get ready… 3, 2, 1, go" (spread across the lead-in) |
| Phase start | Phase name on beat 1, then counts each second: "Down, 2, 3… Hold… Up… Hold, 2" |
| Final rep begins | "Last rep" |
| Set ends | "Rest" |
| Rest countdown | "15 seconds" at 15 s remaining; "3, 2, 1" for the last 3 s |
| Rest hits 0 | Next set starts immediately — the 3-2-1 was the count-in (no second lead-in) |
| All sets done | "Done — N sets in the bag" → Done screen |

Every phase boundary also fires a short percussive click via Web Audio (speech
may lag by milliseconds; the click is the precise beat).

### Controls & interruptions

- **Pause:** tap anywhere on the run screen during lifting phases (everywhere
  except the End button; rest and done screens use their own buttons instead of
  tap-to-pause). Resume shows/speaks a quick
  "3, 2, 1" and restarts the **current rep from its beginning** (partial reps
  aren't worth counting).
- **End:** corner button with a one-tap confirm ("End set?") to survive sweaty
  mis-taps. Ends the workout, returns to Setup.
- **Rest extras:** big "+30 s" button (adds to remaining rest) and a "Start now"
  button (skips remaining rest).
- **Done screen:** summary line ("3 × 8 @ 3-1-1-2"), buttons: "Again" (same
  settings, straight to lead-in) and "Back" (Setup).

## Architecture

```
index.html          single page, both screens
styles.css          layout + components
theme.css           the skin: colors, words, web pattern (swappable)
engine.js           pure tempo logic — no DOM, no audio
speech.js           voice queue + Web Audio clicks
app.js              UI wiring, state, localStorage, wake lock
manifest.webmanifest + sw.js   PWA install + offline cache
```

### Engine (pure, unit-testable)

`buildSchedule(config)` takes `{tempo: [d,p,u,p], startsBy, reps, sets, rest,
leadIn}` and returns an ordered list of segments `{kind, label, seconds,
set, rep}` covering lead-in, every phase of every rep, and rests. Runtime
walks the schedule against absolute timestamps from `performance.now()` —
no accumulated drift, ever. Display updates via `requestAnimationFrame`.

### Platform handling

- **Wake Lock API** keeps the screen on during a run; re-acquired on
  `visibilitychange`.
- If the tab is backgrounded and throttled, position is recomputed from
  absolute timestamps on return — the schedule never desyncs.
- If speech synthesis is unavailable or fails, clicks + visuals still run the
  set; a small hint appears on Setup.
- Speech uses the default system voice at default rate; volume is the phone's
  volume. No audio settings in v1.

## Out of scope (v1)

Workout logging/history, exercise database, presets, accounts, native app,
watch app, custom voices, sound packs, haptics.

## Testing

1. **Unit tests (engine):** schedule generation — direction flip order,
   zero-phase skipping, rep/set counts, total duration, rest placement,
   lead-in placement. Run with a lightweight test page or node script.
2. **Browser test:** full run-through in desktop + iPhone Safari; timing
   sanity-checked against a stopwatch.
3. **Field test:** an actual gym session drives v1.1 tweaks.
