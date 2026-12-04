# TypeCoach: Typing Coach with Error Analytics

A typing practice web app that marks every letter correct or wrong the moment you type it, then tells you *how* to improve: speed, accuracy, your longest mistake-free run, and the keys you miss most. Every attempt is saved so you can watch your progress over time.

**Live demo:** https://kpandey8128.github.io/typing-coach/

📖 **[Code walkthrough](docs/CODE_WALKTHROUGH.md)**: how every part of the code and every feature works.

## Features

### Practice modes
- **Passage**: curated passages at easy, medium and hard levels (hard ones include numbers and symbols).
- **Timed**: 15, 30, 60 or 120 second tests with an endless word stream.
- **Words**: 10, 25, 50 or 100 word tests.
- **Weak-key drill**: builds a word set around the letters *you* miss most, based on your history.
- **Custom**: paste any text you want to practise.
- Optional **punctuation** and **numbers** for the timed and word modes.

### While typing
- Instant per-letter feedback: correct, wrong, and letters you fixed after a mistake.
- Live WPM, accuracy, current streak and a progress bar.
- **On-screen keyboard** that highlights the next key (and Shift when it's needed) and flashes red on mistakes.
- Caps Lock warning, optional error sound, **strict mode** (you can't move on until the letter is right), and **focus mode** that hides everything else while you type.
- Shortcuts: `Tab` restarts the same text, `Esc` loads new text, `Enter` starts the next test from the results screen.

### Attempt summary
- WPM, accuracy, longest mistake-free run, raw WPM, time, correct/wrong/fixed characters, and a consistency score.
- Speed-over-time chart for the attempt, with error markers.
- Most-mistyped letters with error rates, plus **mix-ups** (for example `e → r`: what you typed instead).
- A per-key **heatmap** of the keyboard.
- A personalised tip, and a personal-best badge when you beat your record.

### Progress over time
- Tests taken, time spent typing, best WPM, last-10 average (with change against the previous 10), accuracy and a daily streak.
- WPM and accuracy chart across attempts with a 5-test moving average, filterable by mode.
- All-time key heatmap, weakest-keys table and most common mix-ups.
- History table and **CSV export**.

### Look and feel
- Light, dark, sepia or system theme, adjustable text size, and a responsive layout for phones.

All data (history and settings) is stored in your browser's `localStorage`. Nothing is sent anywhere.

## How the numbers are calculated
- **WPM** = correctly typed characters ÷ 5 ÷ minutes. **Raw WPM** counts every keystroke.
- **Accuracy** = correct keystrokes ÷ all keystrokes. Mistakes you fixed later still count.
- **Longest mistake-free run** = the most consecutive correct keystrokes.
- **Consistency** = 100 − the coefficient of variation of your per-second speed.

## Run locally
It is a static site with no build step. Open `index.html`, or serve the folder:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

## Files
- `index.html`: page structure
- `style.css`: themes and layout
- `data.js`: passages and the word list
- `app.js`: typing engine, metrics, charts, heatmaps and history
- `docs/CODE_WALKTHROUGH.md`: detailed explanation of the code
