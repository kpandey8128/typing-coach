(() => {
  "use strict";

  const PASSAGES = [
    { title: "Practice makes progress", text: "Typing well is less about speed and more about rhythm. Keep your eyes on the screen, let your fingers rest on the home row, and aim for steady, even keystrokes. Speed follows accuracy, never the other way around." },
    { title: "The quiet library", text: "The library was quiet except for the soft turning of pages. A student near the window copied notes from a heavy book, pausing now and then to watch the rain trace thin lines down the glass." },
    { title: "Pangram warm-up", text: "The quick brown fox jumps over the lazy dog. Pack my box with five dozen liquor jugs. How vexingly quick daft zebras jump! Sphinx of black quartz, judge my vow." },
    { title: "Learning to code", text: "Every program starts as a small idea. You write a few lines, run them, and watch what breaks. Fixing each mistake teaches you something new, and slowly the small idea grows into something useful." },
    { title: "Science of sleep", text: "Sleep is when the brain sorts the events of the day. Memories are replayed and stored, while waste that builds up during waking hours is cleared away. A regular bedtime helps this process work well." },
    { title: "Numbers and symbols", text: "In 2024, the team shipped 37 updates; each one took about 3.5 days. Costs rose by 12% (from $480 to $538), so the plan for Q3 is simple: test early, review often, and keep notes!" },
    { title: "A walk in the hills", text: "We left before sunrise, climbing a narrow path through pine trees. By noon the valley lay far below us, its river shining like a ribbon, and the wind carried the smell of grass and distant smoke." },
  ];

  const STORAGE_KEY = "typingCoach.history.v1";
  const $ = (id) => document.getElementById(id);

  const el = {
    select: $("passageSelect"), newBtn: $("newBtn"), restartBtn: $("restartBtn"),
    passage: $("passage"), input: $("hiddenInput"), hint: $("hint"),
    liveTime: $("liveTime"), liveWpm: $("liveWpm"), liveAcc: $("liveAcc"), liveStreak: $("liveStreak"),
    results: $("results"), rWpm: $("rWpm"), rAcc: $("rAcc"), rStreak: $("rStreak"), rTime: $("rTime"), rLetters: $("rLetters"),
    againBtn: $("againBtn"), clearBtn: $("clearBtn"),
    emptyHistory: $("emptyHistory"), historyWrap: $("historyWrap"), historyBody: $("historyBody"),
    hCount: $("hCount"), hBestWpm: $("hBestWpm"), hAvgWpm: $("hAvgWpm"), hAvgAcc: $("hAvgAcc"),
    hLetters: $("hLetters"), chart: $("chart"),
  };

  let passageIndex = 0;
  let target = "";
  let spans = [];
  let state;
  let ticker = null;

  function freshState() {
    return {
      typed: "", startTime: null, endTime: null, finished: false,
      keystrokes: 0, correctKeystrokes: 0,
      streak: 0, longestStreak: 0,
      mistakes: {}, // expected char -> count
    };
  }

  // ---------- Passage rendering ----------
  function loadPassage(i) {
    passageIndex = (i + PASSAGES.length) % PASSAGES.length;
    el.select.value = String(passageIndex);
    target = PASSAGES[passageIndex].text;
    el.passage.innerHTML = "";
    const frag = document.createDocumentFragment();
    spans = [...target].map((c) => {
      const s = document.createElement("span");
      s.className = "ch";
      s.textContent = c;
      frag.appendChild(s);
      return s;
    });
    el.passage.appendChild(frag);
    reset();
  }

  function reset() {
    clearInterval(ticker); ticker = null;
    state = freshState();
    el.input.value = "";
    spans.forEach((s) => (s.className = "ch"));
    if (spans[0]) spans[0].classList.add("cur");
    el.results.classList.add("hidden");
    updateLive();
    focusInput();
  }

  function focusInput() {
    el.input.focus({ preventScroll: true });
  }

  // ---------- Typing ----------
  function onInput() {
    if (state.finished) { el.input.value = state.typed; return; }
    let value = el.input.value;
    if (value.length > target.length) value = value.slice(0, target.length);
    const prev = state.typed;

    // Find the first position where old and new differ.
    let common = 0;
    while (common < prev.length && common < value.length && prev[common] === value[common]) common++;

    // Characters removed (backspace / selection replace)
    for (let i = common; i < prev.length; i++) paint(i, null);

    // Characters added: each is a keystroke judged instantly
    for (let i = common; i < value.length; i++) {
      if (state.startTime === null) startTimer();
      const expected = target[i];
      const got = value[i];
      state.keystrokes++;
      if (got === expected) {
        state.correctKeystrokes++;
        state.streak++;
        if (state.streak > state.longestStreak) state.longestStreak = state.streak;
      } else {
        state.streak = 0;
        const key = keyFor(expected);
        state.mistakes[key] = (state.mistakes[key] || 0) + 1;
      }
      paint(i, got);
    }

    state.typed = value;
    el.input.value = value;
    moveCursor();
    updateLive();
    if (value.length === target.length) finish();
  }

  function keyFor(ch) {
    if (ch === " ") return "space";
    return /[a-z]/i.test(ch) ? ch.toLowerCase() : ch;
  }

  function paint(i, got) {
    const s = spans[i];
    if (!s) return;
    s.className = "ch";
    if (got === null) return;
    if (got === target[i]) s.classList.add("ok");
    else { s.classList.add("err"); if (target[i] === " ") s.classList.add("space"); }
  }

  function moveCursor() {
    el.passage.querySelectorAll(".cur").forEach((s) => s.classList.remove("cur"));
    const s = spans[state.typed.length];
    if (s) {
      s.classList.add("cur");
      const r = s.getBoundingClientRect();
      if (r.bottom > window.innerHeight - 40 || r.top < 0) s.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }

  function startTimer() {
    state.startTime = performance.now();
    ticker = setInterval(updateLive, 200);
    el.hint.textContent = "Keep going. Mistakes are underlined in red; you can backspace to fix them.";
  }

  // ---------- Metrics ----------
  function correctChars() {
    let n = 0;
    for (let i = 0; i < state.typed.length; i++) if (state.typed[i] === target[i]) n++;
    return n;
  }
  function elapsedMs() {
    if (state.startTime === null) return 0;
    return (state.endTime ?? performance.now()) - state.startTime;
  }
  function wpm(ms) {
    const minutes = ms / 60000;
    return minutes > 0 ? (correctChars() / 5) / minutes : 0;
  }
  function accuracy() {
    return state.keystrokes ? (state.correctKeystrokes / state.keystrokes) * 100 : 100;
  }

  function updateLive() {
    const ms = elapsedMs();
    el.liveTime.textContent = (ms / 1000).toFixed(1) + "s";
    el.liveWpm.textContent = ms > 1000 ? Math.round(wpm(ms)) : 0;
    el.liveAcc.textContent = Math.round(accuracy()) + "%";
    el.liveStreak.textContent = state.streak;
  }

  function topMistakes(map, n) {
    return Object.entries(map).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);
  }

  function renderLetters(container, entries, emptyText) {
    container.innerHTML = "";
    if (!entries.length) {
      container.innerHTML = `<span class="muted">${emptyText}</span>`;
      return;
    }
    for (const [k, c] of entries) {
      const d = document.createElement("div");
      d.className = "letter";
      const key = document.createElement("span");
      key.className = "key";
      key.textContent = k === "space" ? "␣" : k;
      key.title = k === "space" ? "space" : `"${k}"`;
      const cnt = document.createElement("span");
      cnt.className = "cnt";
      cnt.textContent = `${c} miss${c === 1 ? "" : "es"}`;
      d.append(key, cnt);
      container.appendChild(d);
    }
  }

  // ---------- Finish ----------
  function finish() {
    state.finished = true;
    state.endTime = performance.now();
    clearInterval(ticker); ticker = null;
    updateLive();
    el.passage.querySelectorAll(".cur").forEach((s) => s.classList.remove("cur"));

    const ms = elapsedMs();
    const attempt = {
      date: new Date().toISOString(),
      passage: PASSAGES[passageIndex].title,
      wpm: Math.round(wpm(ms) * 10) / 10,
      accuracy: Math.round(accuracy() * 10) / 10,
      longestStreak: state.longestStreak,
      seconds: Math.round(ms / 100) / 10,
      chars: target.length,
      mistakes: state.mistakes,
    };

    el.rWpm.textContent = Math.round(attempt.wpm);
    el.rAcc.textContent = attempt.accuracy.toFixed(1) + "%";
    el.rStreak.textContent = attempt.longestStreak;
    el.rTime.textContent = attempt.seconds.toFixed(1) + "s";
    renderLetters(el.rLetters, topMistakes(attempt.mistakes, 8), "No mistakes. Perfect run!");
    el.results.classList.remove("hidden");
    el.hint.textContent = "Done! Press Enter or click “Try another passage” to go again.";

    const history = loadHistory();
    history.push(attempt);
    saveHistory(history);
    renderHistory();
    el.results.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // ---------- History ----------
  function loadHistory() {
    try {
      const h = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(h) ? h : [];
    } catch { return []; }
  }
  function saveHistory(h) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(h.slice(-200))); } catch { /* storage full or blocked */ }
  }

  function renderHistory() {
    const h = loadHistory();
    const has = h.length > 0;
    el.emptyHistory.classList.toggle("hidden", has);
    el.historyWrap.classList.toggle("hidden", !has);
    el.clearBtn.disabled = !has;
    if (!has) return;

    const last5 = h.slice(-5);
    const avg = (arr, k) => arr.reduce((s, a) => s + a[k], 0) / arr.length;
    el.hCount.textContent = h.length;
    el.hBestWpm.textContent = Math.round(Math.max(...h.map((a) => a.wpm)));
    el.hAvgWpm.textContent = Math.round(avg(last5, "wpm"));
    el.hAvgAcc.textContent = avg(last5, "accuracy").toFixed(1) + "%";

    const all = {};
    h.forEach((a) => Object.entries(a.mistakes || {}).forEach(([k, c]) => (all[k] = (all[k] || 0) + c)));
    renderLetters(el.hLetters, topMistakes(all, 10), "No mistakes recorded yet.");

    el.historyBody.innerHTML = "";
    h.map((a, i) => ({ a, i })).reverse().slice(0, 20).forEach(({ a, i }) => {
      const tr = document.createElement("tr");
      const d = new Date(a.date);
      const top = topMistakes(a.mistakes || {}, 3).map(([k]) => (k === "space" ? "␣" : k)).join(" ") || "none";
      const cells = [i + 1, d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }),
        Math.round(a.wpm), a.accuracy.toFixed(1) + "%", a.longestStreak, a.seconds.toFixed(1) + "s", top];
      cells.forEach((v, ci) => {
        const td = document.createElement("td");
        td.textContent = v;
        if (ci === 6) td.className = "mono";
        tr.appendChild(td);
      });
      el.historyBody.appendChild(tr);
    });

    drawChart(h.slice(-30));
  }

  function drawChart(data) {
    const svg = el.chart;
    const W = 600, H = 220, L = 36, R = 36, T = 12, B = 28;
    const iw = W - L - R, ih = H - T - B;
    const maxW = Math.max(40, Math.ceil(Math.max(...data.map((d) => d.wpm)) / 20) * 20);
    const x = (i) => L + (data.length === 1 ? iw / 2 : (i / (data.length - 1)) * iw);
    const yW = (v) => T + ih - (v / maxW) * ih;
    const yA = (v) => T + ih - (v / 100) * ih;
    let out = "";
    for (let g = 0; g <= 4; g++) {
      const y = T + (ih * g) / 4;
      out += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/>`;
      out += `<text class="axis" x="${L - 6}" y="${y + 4}" text-anchor="end">${Math.round(maxW * (1 - g / 4))}</text>`;
      out += `<text class="axis" x="${W - R + 6}" y="${y + 4}">${100 - g * 25}%</text>`;
    }
    const pts = (fy, k) => data.map((d, i) => `${x(i).toFixed(1)},${fy(d[k]).toFixed(1)}`).join(" ");
    if (data.length > 1) {
      out += `<polyline class="l-wpm" points="${pts(yW, "wpm")}"/>`;
      out += `<polyline class="l-acc" points="${pts(yA, "accuracy")}"/>`;
    }
    data.forEach((d, i) => {
      out += `<circle class="d-wpm" cx="${x(i)}" cy="${yW(d.wpm)}" r="3.5"><title>Attempt: ${Math.round(d.wpm)} WPM</title></circle>`;
      out += `<circle class="d-acc" cx="${x(i)}" cy="${yA(d.accuracy)}" r="3.5"><title>Attempt: ${d.accuracy}% accuracy</title></circle>`;
    });
    out += `<text class="axis" x="${L}" y="${H - 6}">oldest</text>`;
    out += `<text class="axis" x="${W - R}" y="${H - 6}" text-anchor="end">latest</text>`;
    svg.innerHTML = out;
  }

  // ---------- Wiring ----------
  PASSAGES.forEach((p, i) => {
    const o = document.createElement("option");
    o.value = String(i);
    o.textContent = p.title;
    el.select.appendChild(o);
  });

  el.input.addEventListener("input", onInput);
  el.input.addEventListener("paste", (e) => e.preventDefault());
  el.input.addEventListener("focus", () => el.passage.classList.add("focused"));
  el.input.addEventListener("blur", () => el.passage.classList.remove("focused"));
  el.passage.addEventListener("click", focusInput);
  el.passage.addEventListener("focus", focusInput);
  el.select.addEventListener("change", () => loadPassage(Number(el.select.value)));
  el.newBtn.addEventListener("click", () => {
    let next = passageIndex;
    if (PASSAGES.length > 1) while (next === passageIndex) next = Math.floor(Math.random() * PASSAGES.length);
    loadPassage(next);
  });
  el.restartBtn.addEventListener("click", reset);
  el.againBtn.addEventListener("click", () => el.newBtn.click());
  el.clearBtn.addEventListener("click", () => {
    if (confirm("Delete all saved attempts from this browser?")) {
      localStorage.removeItem(STORAGE_KEY);
      renderHistory();
    }
  });

  // Typing anywhere on the page goes to the passage.
  document.addEventListener("keydown", (e) => {
    if (e.target === el.input || e.target === el.select || e.metaKey || e.ctrlKey || e.altKey) return;
    if (state.finished && e.key === "Enter") { e.preventDefault(); el.newBtn.click(); return; }
    if (e.key.length === 1 || e.key === "Backspace") focusInput();
  });
  el.input.addEventListener("keydown", (e) => {
    if (state.finished && e.key === "Enter") { e.preventDefault(); el.newBtn.click(); }
  });

  loadPassage(Math.floor(Math.random() * PASSAGES.length));
  renderHistory();
})();
