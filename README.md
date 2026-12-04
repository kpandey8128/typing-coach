# Typing Coach with Error Analytics

A typing practice page that shows a passage, marks every letter correct or wrong the moment it is typed, and then summarises the attempt.

**Live demo:** https://kpandey8128.github.io/typing-coach/

## Features

- **Instant feedback:** each character turns green when correct and red (underlined) when wrong. Backspace is allowed so you can fix mistakes.
- **Live stats while typing:** elapsed time, WPM, accuracy and current streak.
- **Attempt summary:**
  - **Speed (WPM):** correctly typed characters ÷ 5, per minute. The timer starts on the first keystroke.
  - **Accuracy:** correct keystrokes ÷ total keystrokes (mistakes you later fixed still count against you).
  - **Longest mistake-free run:** the most consecutive correct keystrokes.
  - **Most-mistyped letters:** which expected letters you got wrong, and how often.
- **Progress over time:** every attempt is saved in the browser's `localStorage`. The progress section shows best and recent-average WPM and accuracy, a chart of WPM and accuracy across attempts, the letters you mistype most across all attempts, and a table of recent attempts.
- 7 built-in passages, light and dark mode, works on mobile.

## Run locally

It is a plain static site with no build step. Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

## Files

- `index.html`: page structure
- `style.css`: styles
- `app.js`: typing logic, metrics, history and chart
