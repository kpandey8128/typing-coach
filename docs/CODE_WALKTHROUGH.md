# TypeCoach: Code Walkthrough

This document explains how TypeCoach works, file by file and feature by feature. Use it to understand the code or to present the project.

- **Live app:** https://kpandey8128.github.io/typing-coach/
- **Tech:** plain HTML, CSS and JavaScript. No framework, no build step, no server. It is hosted as a static site on GitHub Pages.

---

## 1. The problem and how the app answers it

The problem statement asks for a typing practice page that:

| Requirement | Where it lives in TypeCoach |
|---|---|
| Shows a passage and marks each letter correct or wrong **instantly** | `onInput()` and `paint()` in `app.js`, with the `.ok`, `.err` and `.fixed` classes in `style.css` |
| Calculates **speed** | `netWpm()` and `rawWpm()` |
| Calculates **accuracy** | `accuracy()` |
| Calculates the **longest mistake-free stretch** | `st.streak` and `st.longest`, updated inside `onInput()` |
| Reports **commonly mistyped letters** | `st.missed`, `renderLetters()`, `paintHeat()`, and the Weakest keys table |
| **Stores previous attempts** to track progress | `loadHistory()` and `saveHistory()` (localStorage), and `renderProgress()` |

On top of that, the app adds extra modes, a keyboard heatmap, a mix-up analysis, charts, themes and settings. All of these are described below.

---

## 2. File structure

```
typing-coach/
├── index.html      # Page structure: top bar, Practice view, Results, Progress view, Settings drawer
├── style.css       # Themes (light/dark/sepia/system), layout, typing area, keyboard, charts, responsive rules
├── data.js         # Content: passages (with difficulty level) and the common-word list
├── app.js          # All logic: typing engine, metrics, modes, keyboard, charts, history, settings
├── README.md       # Short project overview
└── docs/
    └── CODE_WALKTHROUGH.md   # This file
```

`index.html` loads `data.js` first, which sets `window.TC_DATA`, and then loads `app.js`. All of `app.js` is wrapped in one immediately-invoked function `(() => { ... })()`, so none of its variables leak into the global scope.

---

## 3. `index.html`: the page layout

| Section | Element ids | Purpose |
|---|---|---|
| Top bar | `.tabs`, `pbChip`, `themeBtn`, `settingsBtn` | Switch between Practice and Progress, show the personal best, cycle the theme, open settings |
| Mode bar | `modeSeg`, `subOptions` | Choose the mode (Passage, Timed, Words, Weak-key drill, Custom) and its options |
| Custom box | `customBox`, `customText`, `customStart` | Text area for your own practice text (shown only in Custom mode) |
| Typing card | `live`, `passage`, `hiddenInput`, `keyboard` | Live stats, the text being typed, the hidden input that captures keystrokes, and the on-screen keyboard |
| Results | `results`, `rWpm`, `rAcc`, `rStreak`, `attemptChart`, `rLetters`, `rConfusions`, `rKeyboard`, `rTip` | The summary shown after each attempt |
| Progress view | `view-progress`, `historyChart`, `hKeyboard`, `weakBody`, `historyBody` | Long-term statistics |
| Settings drawer | `drawer`, `setTheme`, `setFont`, `setKeyboard`, `setSound`, `setStrict`, `setFocus`, `setSmooth` | User preferences |

**Why a hidden input?** The passage itself is a set of `<span>` elements, one per character, so each letter can be coloured on its own. Keystrokes go into an invisible `<input id="hiddenInput">`. This makes typing work the same way on desktop and on mobile soft keyboards, and lets the browser handle Backspace natively.

---

## 4. `data.js`: content

```js
window.TC_DATA = {
  passages: [ { title, level: "easy" | "medium" | "hard", text }, ... ],
  words: [ "the", "be", "to", ... ]   // ~250 common English words
};
```

- **Passages** are grouped by level. Hard passages include numbers, symbols and code-like text.
- **Words** feed the Timed, Words and Drill modes. The list deliberately includes words with less common letters (q, z, x, j) so the drill always has material to work with.

---

## 5. `app.js`: how it works

The file is divided into commented sections. Here they are in order.

### 5.1 Storage and settings

```js
const store = { get(k, d), set(k, v) }   // JSON wrapper around localStorage, safe if storage is blocked
```

| localStorage key | What it stores |
|---|---|
| `typingCoach.history.v1` | An array of every finished attempt (up to the last 500) |
| `typingCoach.settings.v2` | Theme, font size, keyboard, sound, strict, focus and smooth-caret settings |
| `typingCoach.config.v2` | The last mode and its options (level, time, word count, punctuation, numbers) |
| `typingCoach.custom.v2` | The last custom text |

`applySettings()` writes the settings to the page. It sets `data-theme` on `<html>`, sets the CSS variable `--fs` for text size, and toggles body classes for focus mode and smooth caret.

### 5.2 Text generation (modes)

`makeText()` returns `{ text, label }` based on `config.mode`:

| Mode | How the text is built |
|---|---|
| **passage** | A random passage, filtered by `config.level`, that is never the same as the current one |
| **time** | 220 random words. `extendText()` appends 60 more whenever you get within 80 characters of the end, so the text never runs out |
| **words** | Exactly `config.words` random words (10, 25, 50 or 100) |
| **drill** | `weakKeys()` finds your worst letters from history, then picks 30 words that contain them |
| **custom** | Whatever is in the custom text box, with whitespace normalised |

`decorate(words)` optionally adds **punctuation** (commas, full stops, question marks, quotes, and a capital letter after each sentence end) and **numbers**.

`weakKeys()` combines all saved attempts with `aggregateKeys()`, keeps letters only, and ranks them by `error rate × log2(misses + 1)`. This favours keys you miss often relative to how often you type them, while ignoring one-off flukes.

### 5.3 Per-attempt state

`freshState()` creates the object `st` that tracks one attempt:

```js
{
  typed: "",            // what has been accepted so far
  start, end,           // timestamps from performance.now()
  keystrokes,           // every character typed (including wrong ones)
  correctKeys,          // keystrokes that matched the expected character
  streak, longest,      // current and best run of consecutive correct keystrokes
  missed:   { key: n }, // misses per expected key
  typedKeys:{ key: n }, // how many times each expected key was attempted
  confusions:{ "exp\0got": n }, // what was typed instead of what
  everWrong: Set,       // positions that were ever wrong (to mark "fixed" letters)
  series: [],           // one sample per second for the speed chart
}
```

`renderText(text)` turns the text into one `<span class="ch">` per character. `newTest(keepText)` resets the state. With `keepText = true` it keeps the same text, which is how **Retry** and the **Tab** shortcut work.

### 5.4 The typing engine: `onInput()`

This is the core of the app. It runs on every `input` event of the hidden input.

1. **Diff old and new input.** It finds the first position where the previous text and the new value differ.
2. **Backspace handling.** Characters that were removed are un-painted with `paint(i, null)`.
3. **Each new character is one keystroke:**
   - Increment `keystrokes` and `typedKeys[expectedKey]`.
   - **Correct:** increment `correctKeys` and `streak`, and update `longest` if the streak is a new record. Paint the span green (`.ok`). If that position was wrong before, also add `.fixed`, which shows an orange underline.
   - **Wrong:** reset `streak` to 0, increment `missed[expectedKey]`, record the pair in `confusions`, remember the position in `everWrong`, flash the key red on the keyboard, and play the optional beep. In **strict mode** the loop stops, so the wrong character is never accepted and you must type the right one. Otherwise the span is painted red (`.err`).
4. Move the caret, update live stats, and in non-timed modes call `finish()` when the whole text has been typed.

Letters are counted case-insensitively. `keyFor()` turns "E" and "e" into `e` and a space into `"space"`, so the statistics group naturally.

Pasting is blocked (`paste` → `preventDefault`) so scores are honest.

### 5.5 Caret and scrolling: `moveCaret()`

The span at the next position gets the `.cur` class. A CSS `::before` draws a blinking bar there, and the blinking pauses while you type. The text box shows three lines. When the caret reaches the third line, `scrollTop` moves up one line, so the current line always stays near the top, in the style of popular typing tutors. `moveCaret()` also calls `highlightNextKey()`.

### 5.6 Timer and sampling: `startTimer()` and `tick()`

- The timer starts on the **first keystroke**, not on page load.
- `tick()` runs every 100 ms. Once per whole second it stores a sample `{ t, wpm, raw, errs }` in `st.series`:
  - `wpm` is the net WPM so far.
  - `raw` is the keystrokes made during that second × 12. This converts characters per second to words per minute (60 / 5 = 12).
  - `errs` is the number of mistakes made during that second.
- In **Timed** mode, `tick()` calls `finish()` when the time is up.

### 5.7 The metrics: formulas

| Metric | Formula | Function |
|---|---|---|
| **WPM (net)** | `correct characters ÷ 5 ÷ minutes` | `netWpm(ms)` |
| **Raw WPM** | `all keystrokes ÷ 5 ÷ minutes` | `rawWpm(ms)` |
| **Accuracy** | `correct keystrokes ÷ all keystrokes × 100` | `accuracy()` |
| **Longest mistake-free run** | The highest value `streak` reaches. It resets to 0 on every wrong keystroke | `st.longest` |
| **Correct / wrong / fixed** | Characters in the final text that match, that don't match, and that were wrong once but later corrected | computed in `finish()` |
| **Consistency** | `100 × (1 − standard deviation ÷ mean)` of the per-second raw speeds (coefficient of variation) | `consistency(series)` |

Using 5 characters per "word" is the standard typing-test convention. Accuracy is measured on keystrokes rather than on the final text, so a mistake still counts even if you fix it with Backspace.

### 5.8 Finishing an attempt: `finish()`

1. Stop the timer and take one final sample.
2. Build the `attempt` object (date, mode, label, wpm, raw, accuracy, longestStreak, seconds, correct/wrong/fixed, consistency, mistakes, typed, confusions, series) and append it to history.
3. Fill in the results panel:
   - The large WPM and accuracy numbers, and the secondary metrics.
   - `renderLetters()`: the most-missed letters with miss count and error rate.
   - `renderConfusions()`: pairs such as `e → r ×3`.
   - `paintHeat()`: the keyboard heatmap for this attempt.
   - `drawAttemptChart()`: speed over the attempt, with red dots for errors.
   - `makeTip()`: one piece of advice. If accuracy is under 90% it suggests slowing down. If there are weak keys it suggests the drill. If speed was uneven it mentions rhythm. Otherwise it suggests a harder challenge.
   - A **personal-best badge** if WPM beats every earlier attempt with at least 75% accuracy.

### 5.9 The on-screen keyboard and heatmap

- `ROWS` describes a US QWERTY layout. `SHIFTED` maps shifted symbols to their base key, for example `"?"` → `"/"`.
- `buildKeyboard(container)` draws the keys. The F and J keys have home-row bumps.
- `highlightNextKey(ch)` lights the key for the next character, and lights both Shift keys for capitals and symbols.
- `flashKey(ch)` briefly turns a key red when you mistype it.
- `paintHeat(container, typed, missed)` adds up attempts and misses per physical key and works out each key's **error rate** (misses ÷ attempts). It scales the rate against the worst key and stores it in the CSS variable `--heat`. The CSS mixes red into the key background in proportion to `--heat`. Hovering over a key shows, for example, "e: 4 misses out of 120 (3.3%)".

### 5.10 History and progress

- `loadHistory()` reads the saved attempts and fills in defaults for older records. Attempts saved by the first version of the app still load, and are treated as Passage mode.
- `aggregateKeys(history)` adds up `typed`, `missed` and `confusions` across all attempts.
- `dayStreak()` counts consecutive days, up to today, that have at least one attempt.
- `renderProgress()` fills the Progress tab:
  - **Tiles:** tests, total time, best WPM, last-10 average WPM (with ▲/▼ against the previous 10), last-10 accuracy, day streak.
  - **Trend chart:** `drawHistoryChart()` plots WPM, accuracy (on the right axis) and a 5-test moving average. It can be filtered by mode.
  - **All-time heatmap**, the **weakest keys** table (sorted by error rate, with bars) and **most common mix-ups**.
  - **History table** showing the last 30 attempts.
- `exportCSV()` builds a CSV file in the browser and downloads it with a Blob URL.
- **Clear history** removes the stored key after you confirm.

### 5.11 Charts

The charts are drawn as **plain SVG strings**, with no chart library.

- `axes()` draws gridlines and axis labels. `niceMax()` rounds the top of the scale.
- `path()` turns points into an SVG path string. An area under the WPM line uses a gradient.
- Each point has a `<title>` element, so hovering shows the exact value.

### 5.12 Mode bar, views and settings

- `renderSubOptions()` shows the right options for the current mode: level for Passage, seconds for Timed, word count for Words, a note for Drill. It also saves `config`.
- Clicking a mode or option updates `config` and starts a new test.
- `showView()` switches between the Practice and Progress tabs.
- `openSettings()` slides the drawer in or out. Every setting control writes to `settings` and calls `applySettings()`, which saves to localStorage.

### 5.13 Keyboard shortcuts and focus

| Key | Action |
|---|---|
| `Tab` | Restart the same text |
| `Esc` | New text (or close settings) |
| `Enter` | Next test, from the results screen |
| Any letter | If the typing box isn't focused, focuses it |

When the input loses focus, the passage blurs and shows "Click here or press any key to focus". `capsCheck()` shows a warning while Caps Lock is on.

---

## 6. `style.css`: design system

- **Themes** are CSS custom properties (`--bg`, `--card`, `--text`, `--accent`, `--bad` and so on) defined for `[data-theme="light" | "dark" | "sepia"]`. `system` follows the operating system through `prefers-color-scheme`.
- **Typing area:** a monospace font, a height of exactly three lines, colour states (`.ok`, `.err`, `.fixed`, `.cur`), and the blinking caret.
- **Keyboard:** `.key`, `.next`, `.shift-next`, `.flash-bad`, plus `.keyboard.heat .key`, which uses `color-mix()` with `--heat` for the heatmap colours.
- **Focus mode:** while `body.running` is set, the top bar, mode bar and keyboard fade out.
- **Responsive:** at 900px and 640px breakpoints the grids reflow, the mode selector scrolls sideways, and the keyboard hides on phones.

---

## 7. A full attempt, step by step

1. The page loads, then `applySettings()`, `renderSubOptions()` and `newTest()` run, and `makeText()` renders the text as spans.
2. The first keystroke triggers `onInput()`, which calls `startTimer()`. From then on `tick()` takes a sample every second.
3. Every keystroke runs through `onInput()`, which updates the counters, calls `paint()` to colour the letter, and moves the caret and keyboard highlight.
4. The test ends when the text is complete, or when time runs out in Timed mode. `finish()` builds the attempt, saves it to localStorage and renders the results.
5. **Enter** or **Next** starts a new test with `newTest()`. **Retry** calls `newTest(true)`. **Drill my weak keys** switches to Drill mode.
6. The Progress tab reads all attempts back from localStorage and shows the long-term analytics.

---

## 8. Privacy and limitations

- Everything stays in the browser. There is no backend, no tracking, and no data sent anywhere. Clearing browser data removes your history.
- The heatmap assumes a US QWERTY layout.
- History is limited to the last 500 attempts to keep storage small.

## 9. Ideas for future work

- Sync history across devices with an optional backend or an exported and imported JSON file.
- Support other keyboard layouts (Dvorak, Colemak, other languages).
- Measure per-key **latency** to find slow keys, not just wrong ones.
- Add multiplayer races and leaderboards.
