(() => {
  "use strict";

  const { passages: PASSAGES, words: WORDS } = window.TC_DATA;
  const HISTORY_KEY = "typingCoach.history.v1"; // kept from v1 so old attempts carry over
  const SETTINGS_KEY = "typingCoach.settings.v2";
  const CONFIG_KEY = "typingCoach.config.v2";
  const CUSTOM_KEY = "typingCoach.custom.v2";

  const $ = (id) => document.getElementById(id);
  const store = {
    get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* blocked */ } },
  };

  // ---------------------------------------------------------------- settings
  const settings = Object.assign(
    { theme: "system", fontSize: 24, keyboard: true, sound: false, strict: false, focus: true, smooth: true },
    store.get(SETTINGS_KEY, {})
  );
  const config = Object.assign(
    { mode: "passage", level: "all", time: 30, words: 25, punct: false, numbers: false },
    store.get(CONFIG_KEY, {})
  );

  function applySettings() {
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.style.setProperty("--fs", settings.fontSize + "px");
    document.body.classList.toggle("focus-on", settings.focus);
    document.body.classList.toggle("smooth", settings.smooth);
    $("keyboard").classList.toggle("hidden", !settings.keyboard);
    $("setTheme").value = settings.theme;
    $("setFont").value = settings.fontSize;
    $("setKeyboard").checked = settings.keyboard;
    $("setSound").checked = settings.sound;
    $("setStrict").checked = settings.strict;
    $("setFocus").checked = settings.focus;
    $("setSmooth").checked = settings.smooth;
    store.set(SETTINGS_KEY, settings);
  }

  // ---------------------------------------------------------------- helpers
  const rand = (n) => Math.floor(Math.random() * n);
  const pick = (arr) => arr[rand(arr.length)];
  const keyFor = (ch) => (ch === " " ? "space" : /[a-z]/i.test(ch) ? ch.toLowerCase() : ch);
  const showKey = (k) => (k === "space" ? "␣" : k);
  const fmtTime = (s) => (s >= 60 ? `${Math.floor(s / 60)}m ${Math.round(s % 60)}s` : `${s.toFixed(1)}s`);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const MODE_NAMES = { passage: "Passage", time: "Timed", words: "Words", drill: "Drill", custom: "Custom" };

  // ---------------------------------------------------------------- text generation
  function decorate(words) {
    if (!config.punct && !config.numbers) return words.join(" ");
    let out = [];
    let capNext = config.punct;
    for (let w of words) {
      if (config.numbers && Math.random() < 0.12) w = String(rand(1000));
      if (capNext) { w = w[0].toUpperCase() + w.slice(1); capNext = false; }
      if (config.punct) {
        const r = Math.random();
        if (r < 0.08) { w += "."; capNext = true; }
        else if (r < 0.14) w += ",";
        else if (r < 0.16) { w += "?"; capNext = true; }
        else if (r < 0.17) { w += "!"; capNext = true; }
        else if (r < 0.19) w = `"${w}"`;
        else if (r < 0.2) w += ";";
      }
      out.push(w);
    }
    let s = out.join(" ");
    if (config.punct && !/[.?!]$/.test(s)) s += ".";
    return s;
  }
  const randomWords = (n) => Array.from({ length: n }, () => pick(WORDS));

  function weakKeys(limit = 5) {
    const agg = aggregateKeys(loadHistory());
    return Object.entries(agg.missed)
      .filter(([k]) => /^[a-z]$/.test(k))
      .map(([k, m]) => ({ k, m, rate: m / Math.max(agg.typed[k] || m, 1) }))
      .sort((a, b) => b.rate * Math.log2(b.m + 1) - a.rate * Math.log2(a.m + 1))
      .slice(0, limit)
      .map((x) => x.k);
  }

  function makeText() {
    switch (config.mode) {
      case "time": return { text: decorate(randomWords(220)), label: `Timed · ${config.time}s` };
      case "words": return { text: decorate(randomWords(config.words)), label: `${config.words} words` };
      case "drill": {
        const keys = weakKeys();
        drillKeys = keys;
        let pool = keys.length ? WORDS.filter((w) => keys.some((k) => w.includes(k))) : [];
        if (pool.length < 8) pool = WORDS.filter((w) => /[qzxjkv]/.test(w));
        const ws = randomWords(0);
        while (ws.length < 30) ws.push(pick(pool));
        return { text: ws.join(" "), label: keys.length ? `Drill · ${keys.join(" ")}` : "Drill · tricky letters" };
      }
      case "custom": {
        const t = ($("customText").value || "").replace(/\s+/g, " ").trim();
        return { text: t || "Type your own text in the box above and press Start.", label: "Custom text" };
      }
      default: {
        const pool = config.level === "all" ? PASSAGES : PASSAGES.filter((p) => p.level === config.level);
        let p = pick(pool);
        if (pool.length > 1) while (p.text === target) p = pick(pool);
        return { text: p.text, label: `${p.title} · ${p.level}` };
      }
    }
  }

  // ---------------------------------------------------------------- state
  const el = {
    passage: $("passage"), input: $("hiddenInput"), liveMain: $("liveMain"), liveWpm: $("liveWpm"),
    liveAcc: $("liveAcc"), liveStreak: $("liveStreak"), fill: $("progressFill"), source: $("sourceLabel"),
    typingCard: $("typingCard"), results: $("results"), kb: $("keyboard"),
  };
  let target = "";
  let label = "";
  let spans = [];
  let drillKeys = [];
  let st;
  let ticker = null;

  function freshState() {
    return {
      typed: "", start: null, end: null, done: false,
      keystrokes: 0, correctKeys: 0, streak: 0, longest: 0,
      missed: {}, typedKeys: {}, confusions: {}, everWrong: new Set(),
      series: [], lastSampleKeys: 0, lastSampleErrs: 0, errs: 0,
    };
  }

  function renderText(text) {
    target = text;
    el.passage.innerHTML = "";
    el.passage.scrollTop = 0;
    const frag = document.createDocumentFragment();
    spans = [...text].map((c) => {
      const s = document.createElement("span");
      s.className = "ch";
      s.textContent = c;
      frag.appendChild(s);
      return s;
    });
    el.passage.appendChild(frag);
  }

  function newTest(keepText = false) {
    clearInterval(ticker); ticker = null;
    if (!keepText) {
      const t = makeText();
      label = t.label;
      renderText(t.text);
    } else {
      spans.forEach((s) => (s.className = "ch"));
      el.passage.scrollTop = 0;
    }
    st = freshState();
    el.input.value = "";
    el.source.textContent = label;
    el.results.classList.add("hidden");
    el.typingCard.classList.remove("hidden");
    el.passage.classList.remove("typing");
    document.body.classList.remove("running");
    moveCaret();
    updateLive();
    focusInput();
  }

  function focusInput() {
    if (currentView !== "practice" || !el.results.classList.contains("hidden")) return;
    el.input.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- typing
  let audioCtx = null;
  function beep() {
    if (!settings.sound) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = "square"; o.frequency.value = 180;
      g.gain.setValueAtTime(0.05, audioCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.08);
      o.connect(g).connect(audioCtx.destination);
      o.start(); o.stop(audioCtx.currentTime + 0.09);
    } catch { /* no audio */ }
  }

  function onInput() {
    if (st.done) { el.input.value = st.typed; return; }
    let value = el.input.value;
    if (value.length > target.length) value = value.slice(0, target.length);
    const prev = st.typed;
    let common = 0;
    while (common < prev.length && common < value.length && prev[common] === value[common]) common++;

    for (let i = common; i < prev.length; i++) paint(i, null);

    let accepted = value.slice(0, common);
    for (let i = common; i < value.length; i++) {
      if (st.start === null) startTimer();
      const expected = target[i], got = value[i], k = keyFor(expected);
      st.keystrokes++;
      st.typedKeys[k] = (st.typedKeys[k] || 0) + 1;
      if (got === expected) {
        st.correctKeys++;
        st.streak++;
        if (st.streak > st.longest) st.longest = st.streak;
        accepted += got;
        paint(i, got);
      } else {
        st.streak = 0;
        st.errs++;
        st.missed[k] = (st.missed[k] || 0) + 1;
        const pair = `${expected}\u0000${got}`;
        st.confusions[pair] = (st.confusions[pair] || 0) + 1;
        st.everWrong.add(i);
        flashKey(expected);
        beep();
        if (settings.strict) break; // don't advance past a wrong letter
        accepted += got;
        paint(i, got);
      }
    }

    st.typed = accepted;
    el.input.value = accepted;
    el.passage.classList.add("typing");
    clearTimeout(onInput.t);
    onInput.t = setTimeout(() => el.passage.classList.remove("typing"), 600);

    if (config.mode === "time" && target.length - accepted.length < 80) extendText();
    moveCaret();
    updateLive();
    if (accepted.length === target.length && config.mode !== "time") finish();
  }

  function extendText() {
    const more = " " + decorate(randomWords(60));
    const frag = document.createDocumentFragment();
    for (const c of more) {
      const s = document.createElement("span");
      s.className = "ch"; s.textContent = c;
      frag.appendChild(s); spans.push(s);
    }
    el.passage.appendChild(frag);
    target += more;
  }

  function paint(i, got) {
    const s = spans[i];
    if (!s) return;
    s.className = "ch";
    if (got === null) return;
    if (got === target[i]) {
      s.classList.add("ok");
      if (st.everWrong.has(i)) s.classList.add("fixed");
    } else {
      s.classList.add("err");
      if (target[i] === " ") s.classList.add("space");
    }
  }

  function moveCaret() {
    el.passage.querySelector(".cur")?.classList.remove("cur");
    const s = spans[st.typed.length];
    if (s) {
      s.classList.add("cur");
      const lh = parseFloat(getComputedStyle(el.passage).lineHeight) || 40;
      const lineTop = s.offsetTop - el.passage.offsetTop;
      el.passage.scrollTop = Math.max(0, Math.floor(lineTop / lh) - 1) * lh;
    }
    highlightNextKey(s ? target[st.typed.length] : null);
  }

  function startTimer() {
    st.start = performance.now();
    document.body.classList.add("running");
    ticker = setInterval(tick, 100);
  }

  function tick() {
    const secs = elapsed() / 1000;
    // sample once per whole second
    while (st.series.length < Math.floor(secs)) {
      const t = st.series.length + 1;
      const keysThisSec = st.keystrokes - st.lastSampleKeys;
      st.series.push({ t, wpm: netWpm(t * 1000), raw: keysThisSec * 12, errs: st.errs - st.lastSampleErrs });
      st.lastSampleKeys = st.keystrokes;
      st.lastSampleErrs = st.errs;
    }
    if (config.mode === "time" && secs >= config.time) { finish(); return; }
    updateLive();
  }

  // ---------------------------------------------------------------- metrics
  function correctChars() {
    let n = 0;
    for (let i = 0; i < st.typed.length; i++) if (st.typed[i] === target[i]) n++;
    return n;
  }
  function elapsed() {
    if (st.start === null) return 0;
    const ms = (st.end ?? performance.now()) - st.start;
    return config.mode === "time" ? Math.min(ms, config.time * 1000) : ms;
  }
  const netWpm = (ms) => (ms > 0 ? correctChars() / 5 / (ms / 60000) : 0);
  const rawWpm = (ms) => (ms > 0 ? st.keystrokes / 5 / (ms / 60000) : 0);
  const accuracy = () => (st.keystrokes ? (st.correctKeys / st.keystrokes) * 100 : 100);

  function updateLive() {
    const ms = elapsed();
    if (config.mode === "time") {
      el.liveMain.textContent = Math.max(0, Math.ceil(config.time - ms / 1000));
      el.fill.style.width = Math.min(100, (ms / (config.time * 1000)) * 100) + "%";
    } else {
      const total = target.split(" ").length;
      const done = st.typed.length ? st.typed.split(" ").length - (st.typed.endsWith(" ") ? 0 : 1) : 0;
      el.liveMain.textContent = `${done}/${total}`;
      el.fill.style.width = (st.typed.length / Math.max(target.length, 1)) * 100 + "%";
    }
    el.liveWpm.textContent = ms > 1500 ? Math.round(netWpm(ms)) : 0;
    el.liveAcc.textContent = Math.round(accuracy()) + "%";
    el.liveStreak.textContent = st.streak;
  }

  // ---------------------------------------------------------------- keyboard
  const ROWS = [
    ["`", "1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "="],
    ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p", "[", "]", "\\"],
    ["a", "s", "d", "f", "g", "h", "j", "k", "l", ";", "'"],
    ["⇧", "z", "x", "c", "v", "b", "n", "m", ",", ".", "/", "⇧"],
    [" "],
  ];
  const SHIFTED = { "~": "`", "!": "1", "@": "2", "#": "3", "$": "4", "%": "5", "^": "6", "&": "7", "*": "8", "(": "9", ")": "0", "_": "-", "+": "=", "{": "[", "}": "]", "|": "\\", ":": ";", '"': "'", "<": ",", ">": ".", "?": "/" };
  const baseKey = (ch) => (ch == null ? null : /[A-Z]/.test(ch) ? ch.toLowerCase() : SHIFTED[ch] ?? ch);
  const needsShift = (ch) => ch != null && (/[A-Z]/.test(ch) || ch in SHIFTED);

  function buildKeyboard(container) {
    container.innerHTML = "";
    ROWS.forEach((row) => {
      const r = document.createElement("div");
      r.className = "kb-row";
      row.forEach((k) => {
        const d = document.createElement("div");
        d.className = "key" + (k === " " ? " space" : k === "⇧" ? " wide shift" : "") + ("fj".includes(k) && k ? " home" : "");
        d.dataset.key = k;
        d.textContent = k === " " ? "space" : k;
        r.appendChild(d);
      });
      container.appendChild(r);
    });
  }

  function highlightNextKey(ch) {
    if (!settings.keyboard) return;
    el.kb.querySelectorAll(".next, .shift-next").forEach((k) => k.classList.remove("next", "shift-next"));
    if (ch == null) return;
    const k = el.kb.querySelector(`.key[data-key="${CSS.escape(baseKey(ch))}"]`);
    k?.classList.add("next");
    if (needsShift(ch)) el.kb.querySelectorAll(".shift").forEach((s) => s.classList.add("shift-next"));
  }

  function flashKey(ch) {
    if (!settings.keyboard) return;
    const k = el.kb.querySelector(`.key[data-key="${CSS.escape(baseKey(ch))}"]`);
    if (!k) return;
    k.classList.add("flash-bad");
    setTimeout(() => k.classList.remove("flash-bad"), 220);
  }

  function paintHeat(container, typed, missed) {
    buildKeyboard(container);
    const byKey = {};
    const add = (k, t, m) => {
      const b = k === "space" ? " " : baseKey(k);
      byKey[b] = byKey[b] || { t: 0, m: 0 };
      byKey[b].t += t; byKey[b].m += m;
    };
    Object.entries(typed).forEach(([k, t]) => add(k, t, 0));
    Object.entries(missed).forEach(([k, m]) => add(k, 0, m));
    const rates = Object.values(byKey).filter((v) => v.t >= 2).map((v) => v.m / v.t);
    const maxRate = Math.max(0.05, ...rates);
    container.querySelectorAll(".key").forEach((d) => {
      const v = byKey[d.dataset.key];
      if (!v || !v.t) { d.title = "not typed yet"; return; }
      const rate = v.m / v.t;
      const heat = Math.min(1, rate / maxRate) * 0.9;
      d.style.setProperty("--heat", heat.toFixed(3));
      if (heat > 0.5) d.dataset.hot = "1";
      d.title = `${d.dataset.key === " " ? "space" : d.dataset.key}: ${v.m} miss${v.m === 1 ? "" : "es"} out of ${v.t} (${(rate * 100).toFixed(1)}%)`;
    });
  }

  // ---------------------------------------------------------------- results
  function topEntries(map, n) {
    return Object.entries(map).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);
  }

  function renderLetters(container, missed, typed, n, emptyText) {
    const items = topEntries(missed, n);
    if (!items.length) { container.innerHTML = `<span class="muted">${emptyText}</span>`; return; }
    container.innerHTML = items.map(([k, m]) => {
      const t = typed[k];
      const rate = t ? ` · ${Math.round((m / t) * 100)}%` : "";
      return `<div class="letter" title="${esc(k)}"><span class="k">${esc(showKey(k))}</span><span class="c"><b>${m}</b> miss${m === 1 ? "" : "es"}${rate}</span></div>`;
    }).join("");
  }

  function renderConfusions(container, conf, n) {
    const items = topEntries(conf, n);
    if (!items.length) { container.innerHTML = `<span class="muted">No mix-ups recorded.</span>`; return; }
    container.innerHTML = items.map(([pair, c]) => {
      const [exp, got] = pair.split("\u0000");
      return `<span class="conf" title="expected ${esc(exp === " " ? "space" : exp)}, typed ${esc(got === " " ? "space" : got)}"><span class="exp">${esc(exp === " " ? "␣" : exp)}</span>→<span class="got">${esc(got === " " ? "␣" : got)}</span><span class="n">×${c}</span></span>`;
    }).join("");
  }

  function consistency(series) {
    const xs = series.map((s) => s.raw).filter((x) => x > 0);
    if (xs.length < 3) return null;
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);
    return Math.max(0, Math.round(100 * (1 - sd / mean)));
  }

  function finish() {
    if (st.done) return;
    st.done = true;
    st.end = performance.now();
    clearInterval(ticker); ticker = null;
    tick();
    document.body.classList.remove("running");
    if (st.start === null) { newTest(true); return; }

    const ms = elapsed();
    const secs = ms / 1000;
    if (st.series.length === 0 || secs - st.series[st.series.length - 1].t > 0.3) {
      const keysLeft = st.keystrokes - st.lastSampleKeys;
      const frac = Math.max(secs - st.series.length, 0.3);
      st.series.push({ t: +secs.toFixed(1), wpm: netWpm(ms), raw: keysLeft * 60 / 5 / frac, errs: st.errs - st.lastSampleErrs });
    }
    const correct = correctChars();
    const wrong = st.typed.length - correct;
    const fixed = [...st.everWrong].filter((i) => i < st.typed.length && st.typed[i] === target[i]).length;

    const history = loadHistory();
    const prevBest = history.length ? Math.max(...history.map((a) => a.wpm)) : 0;
    const attempt = {
      date: new Date().toISOString(),
      mode: config.mode,
      label,
      wpm: Math.round(netWpm(ms) * 10) / 10,
      raw: Math.round(rawWpm(ms) * 10) / 10,
      accuracy: Math.round(accuracy() * 10) / 10,
      longestStreak: st.longest,
      seconds: Math.round(secs * 10) / 10,
      chars: st.typed.length,
      correct, wrong, fixed,
      consistency: consistency(st.series),
      mistakes: st.missed,
      typed: st.typedKeys,
      confusions: st.confusions,
      series: st.series.map((s) => ({ t: s.t, wpm: Math.round(s.wpm), raw: Math.round(s.raw), errs: s.errs })),
    };
    history.push(attempt);
    saveHistory(history);

    $("rWpm").textContent = Math.round(attempt.wpm);
    $("rAcc").textContent = attempt.accuracy.toFixed(1) + "%";
    $("rStreak").textContent = attempt.longestStreak;
    $("rRaw").textContent = Math.round(attempt.raw);
    $("rTime").textContent = fmtTime(attempt.seconds);
    $("rChars").textContent = `${correct} / ${wrong} / ${fixed}`;
    $("rCons").textContent = attempt.consistency == null ? "–" : attempt.consistency + "%";
    $("rMode").textContent = label;
    $("pbBadge").classList.toggle("hidden", !(history.length > 1 && attempt.wpm > prevBest && attempt.accuracy >= 75));
    renderLetters($("rLetters"), st.missed, st.typedKeys, 8, "No mistakes at all. Perfect run! 🎯");
    renderConfusions($("rConfusions"), st.confusions, 10);
    paintHeat($("rKeyboard"), st.typedKeys, st.missed);
    drawAttemptChart($("attemptChart"), attempt.series);
    $("rTip").innerHTML = makeTip(attempt);

    el.typingCard.classList.add("hidden");
    el.results.classList.remove("hidden");
    el.input.blur();
    updatePB();
    renderProgress();
  }

  function makeTip(a) {
    const worst = topEntries(a.mistakes, 3).map(([k]) => `<b>${esc(showKey(k))}</b>`);
    if (a.accuracy < 90) return `💡 Accuracy is <b>${a.accuracy}%</b>. Try slowing down a little: getting every letter right will raise your speed faster than rushing. ${worst.length ? `Watch out for ${worst.join(", ")}.` : ""}`;
    if (worst.length) return `💡 Your trickiest keys this time were ${worst.join(", ")}. Hit <b>Drill my weak keys</b> for a set of words built around them.`;
    if (a.consistency != null && a.consistency < 60) return `💡 Your speed went up and down a lot (consistency ${a.consistency}%). Aim for a steady rhythm rather than bursts.`;
    return `💡 Clean run! Try a harder passage, turn on punctuation and numbers, or go for a longer timed test.`;
  }

  // ---------------------------------------------------------------- history
  function loadHistory() {
    const h = store.get(HISTORY_KEY, []);
    return Array.isArray(h) ? h.map((a) => ({ mode: "passage", label: a.passage || "", typed: {}, confusions: {}, raw: a.wpm, ...a })) : [];
  }
  function saveHistory(h) { store.set(HISTORY_KEY, h.slice(-500)); }

  function aggregateKeys(h) {
    const typed = {}, missed = {}, confusions = {};
    h.forEach((a) => {
      Object.entries(a.typed || {}).forEach(([k, c]) => (typed[k] = (typed[k] || 0) + c));
      Object.entries(a.mistakes || {}).forEach(([k, c]) => (missed[k] = (missed[k] || 0) + c));
      Object.entries(a.confusions || {}).forEach(([k, c]) => (confusions[k] = (confusions[k] || 0) + c));
    });
    return { typed, missed, confusions };
  }

  function dayStreak(h) {
    const days = new Set(h.map((a) => new Date(a.date).toDateString()));
    let n = 0;
    const d = new Date();
    if (!days.has(d.toDateString())) d.setDate(d.getDate() - 1);
    while (days.has(d.toDateString())) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }

  function updatePB() {
    const h = loadHistory();
    $("pbValue").textContent = h.length ? Math.round(Math.max(...h.map((a) => a.wpm))) : "–";
  }

  function renderProgress() {
    const all = loadHistory();
    const has = all.length > 0;
    $("emptyHistory").classList.toggle("hidden", has);
    $("historyWrap").classList.toggle("hidden", !has);
    if (!has) return;

    const last10 = all.slice(-10), prev10 = all.slice(-20, -10);
    const avg = (arr, k) => arr.reduce((s, a) => s + a[k], 0) / arr.length;
    $("hCount").textContent = all.length;
    const totalSec = all.reduce((s, a) => s + (a.seconds || 0), 0);
    $("hTime").textContent = totalSec >= 3600 ? `${(totalSec / 3600).toFixed(1)}h` : totalSec >= 60 ? `${Math.round(totalSec / 60)}m` : `${Math.round(totalSec)}s`;
    $("hBest").textContent = Math.round(Math.max(...all.map((a) => a.wpm)));
    $("hAvg").textContent = Math.round(avg(last10, "wpm"));
    const delta = $("hAvgDelta");
    if (prev10.length >= 3) {
      const d = avg(last10, "wpm") - avg(prev10, "wpm");
      delta.textContent = `${d >= 0 ? "▲" : "▼"} ${Math.abs(d).toFixed(1)} vs previous 10`;
      delta.className = d >= 0 ? "up" : "down";
    } else delta.textContent = "";
    $("hAcc").textContent = avg(last10, "accuracy").toFixed(1) + "%";
    $("hDays").textContent = dayStreak(all);

    const filter = $("modeFilter").value;
    const data = (filter === "all" ? all : all.filter((a) => a.mode === filter)).slice(-50);
    drawHistoryChart($("historyChart"), data);

    const agg = aggregateKeys(all);
    paintHeat($("hKeyboard"), agg.typed, agg.missed);
    renderConfusions($("hConfusions"), agg.confusions, 12);

    const weak = Object.entries(agg.missed)
      .map(([k, m]) => ({ k, m, t: agg.typed[k] || 0 }))
      .sort((a, b) => (b.t ? b.m / b.t : 0) - (a.t ? a.m / a.t : 0) || b.m - a.m)
      .filter((x) => x.t >= 3 || !Object.keys(agg.typed).length)
      .slice(0, 8);
    const maxR = Math.max(0.01, ...weak.map((x) => (x.t ? x.m / x.t : 0)));
    $("weakBody").innerHTML = weak.length
      ? weak.map((x) => {
          const r = x.t ? x.m / x.t : 0;
          return `<tr><td>${esc(showKey(x.k))}</td><td>${x.m}</td><td>${x.t || "–"}</td><td><span class="rate"><i style="width:${Math.max(4, (r / maxR) * 70)}px"></i>${x.t ? (r * 100).toFixed(1) + "%" : "–"}</span></td></tr>`;
        }).join("")
      : `<tr><td colspan="4" class="muted">No mistakes yet.</td></tr>`;

    const body = $("historyBody");
    body.innerHTML = all.map((a, i) => ({ a, i })).reverse().slice(0, 30).map(({ a, i }) => {
      const d = new Date(a.date).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
      const top = topEntries(a.mistakes || {}, 3).map(([k]) => showKey(k)).join(" ") || "none";
      return `<tr><td>${i + 1}</td><td>${esc(d)}</td><td><span class="pill">${esc(MODE_NAMES[a.mode] || a.mode)}</span></td><td><b>${Math.round(a.wpm)}</b></td><td>${a.accuracy.toFixed(1)}%</td><td>${a.longestStreak}</td><td>${fmtTime(a.seconds)}</td><td class="mono">${esc(top)}</td></tr>`;
    }).join("");
  }

  function exportCSV() {
    const h = loadHistory();
    const rows = [["date", "mode", "label", "wpm", "raw_wpm", "accuracy", "longest_run", "seconds", "consistency", "top_misses"]];
    h.forEach((a) => rows.push([a.date, a.mode, a.label, a.wpm, a.raw, a.accuracy, a.longestStreak, a.seconds, a.consistency ?? "",
      topEntries(a.mistakes || {}, 5).map(([k, c]) => `${k}:${c}`).join(" ")]));
    const csv = rows.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `typecoach-history-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------------------------------------------------------------- charts
  const niceMax = (v, step) => Math.max(step * 2, Math.ceil(v / step) * step);
  const path = (pts) => pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("");
  const gradDef = `<defs><linearGradient id="gradA" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".25"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>`;

  function axes(W, H, L, R, T, B, max, rightLabels) {
    let s = "";
    const ih = H - T - B;
    for (let g = 0; g <= 4; g++) {
      const y = T + (ih * g) / 4;
      s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/>`;
      s += `<text class="axis" x="${L - 6}" y="${y + 3.5}" text-anchor="end">${Math.round(max * (1 - g / 4))}</text>`;
      if (rightLabels) s += `<text class="axis" x="${W - R + 6}" y="${y + 3.5}">${rightLabels(g)}</text>`;
    }
    return s;
  }

  function drawAttemptChart(svg, series) {
    const W = 600, H = 200, L = 34, R = 14, T = 10, B = 24;
    const iw = W - L - R, ih = H - T - B;
    if (!series.length) { svg.innerHTML = ""; return; }
    const maxT = series[series.length - 1].t || 1;
    const max = niceMax(Math.max(...series.map((s) => Math.max(s.wpm, s.raw))), 20);
    const x = (t) => L + (t / maxT) * iw;
    const y = (v) => T + ih - (v / max) * ih;
    let out = gradDef + axes(W, H, L, R, T, B, max);
    const pa = series.map((s) => [x(s.t), y(s.wpm)]);
    const pb = series.map((s) => [x(s.t), y(s.raw)]);
    if (pa.length > 1) {
      out += `<path class="area" d="${path(pa)}L${pa[pa.length - 1][0]},${T + ih}L${pa[0][0]},${T + ih}Z"/>`;
      out += `<path class="lb" d="${path(pb)}"/><path class="la" d="${path(pa)}"/>`;
    }
    series.forEach((s) => {
      if (s.errs) out += `<circle class="err" cx="${x(s.t)}" cy="${T + ih - 4}" r="${Math.min(3 + s.errs, 7)}"><title>${s.errs} error(s) at ${s.t}s</title></circle>`;
      out += `<circle class="dot" cx="${x(s.t)}" cy="${y(s.wpm)}" r="2.5"><title>${s.t}s: ${Math.round(s.wpm)} wpm</title></circle>`;
    });
    const step = Math.max(1, Math.ceil(maxT / 8));
    for (let t = step; t <= maxT; t += step) out += `<text class="axis" x="${x(t)}" y="${H - 6}" text-anchor="middle">${t}s</text>`;
    svg.innerHTML = out;
  }

  function drawHistoryChart(svg, data) {
    const W = 1000, H = 300, L = 34, R = 38, T = 10, B = 24;
    const iw = W - L - R, ih = H - T - B;
    if (!data.length) { svg.innerHTML = `<text class="axis" x="${W / 2}" y="${H / 2}" text-anchor="middle">No attempts in this mode yet</text>`; return; }
    const max = niceMax(Math.max(...data.map((d) => d.wpm)), 20);
    const x = (i) => L + (data.length === 1 ? iw / 2 : (i / (data.length - 1)) * iw);
    const yW = (v) => T + ih - (v / max) * ih;
    const yA = (v) => T + ih - (v / 100) * ih;
    let out = gradDef + axes(W, H, L, R, T, B, max, (g) => `${100 - g * 25}%`);
    const pw = data.map((d, i) => [x(i), yW(d.wpm)]);
    const pa = data.map((d, i) => [x(i), yA(d.accuracy)]);
    const ma = data.map((d, i) => {
      const win = data.slice(Math.max(0, i - 4), i + 1);
      return [x(i), yW(win.reduce((s, a) => s + a.wpm, 0) / win.length)];
    });
    if (data.length > 1) {
      out += `<path class="area" d="${path(pw)}L${pw[pw.length - 1][0]},${T + ih}L${pw[0][0]},${T + ih}Z"/>`;
      out += `<path class="lb acc" d="${path(pa)}"/><path class="la" d="${path(pw)}"/>`;
      if (data.length >= 5) out += `<path class="lc" d="${path(ma)}"/>`;
    }
    data.forEach((d, i) => {
      out += `<circle class="dot" cx="${x(i)}" cy="${yW(d.wpm)}" r="3.2"><title>${new Date(d.date).toLocaleString()} · ${MODE_NAMES[d.mode] || ""}\n${Math.round(d.wpm)} wpm · ${d.accuracy}% accuracy</title></circle>`;
    });
    out += `<text class="axis" x="${L}" y="${H - 6}">older</text><text class="axis" x="${W - R}" y="${H - 6}" text-anchor="end">latest</text>`;
    svg.innerHTML = out;
  }

  // ---------------------------------------------------------------- mode UI
  function renderSubOptions() {
    const sub = $("subOptions");
    const seg = (name, opts, cur) =>
      `<div class="seg" data-opt="${name}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(cur) === String(v) ? "on" : ""}">${l}</button>`).join("")}</div>`;
    const toggles = `<div class="seg" data-opt="toggles"><button data-v="punct" class="${config.punct ? "on" : ""}">@ punctuation</button><button data-v="numbers" class="${config.numbers ? "on" : ""}"># numbers</button></div>`;
    let html = "";
    if (config.mode === "passage") html = seg("level", [["all", "Any level"], ["easy", "Easy"], ["medium", "Medium"], ["hard", "Hard"]], config.level);
    if (config.mode === "time") html = seg("time", [[15, "15s"], [30, "30s"], [60, "60s"], [120, "120s"]], config.time) + toggles;
    if (config.mode === "words") html = seg("words", [[10, "10"], [25, "25"], [50, "50"], [100, "100"]], config.words) + toggles;
    if (config.mode === "drill") {
      const k = weakKeys();
      html = `<span class="note">${k.length ? `Words built around your weakest keys: <b>${k.map(esc).join(" ")}</b>` : "Finish a few tests first; until then this drills tricky letters like q, z, x, j."}</span>`;
    }
    if (config.mode === "custom") html = `<span class="note">Practise any text you like.</span>`;
    sub.innerHTML = html;
    $("customBox").classList.toggle("hidden", config.mode !== "custom");
    document.querySelectorAll("#modeSeg button").forEach((b) => b.classList.toggle("on", b.dataset.mode === config.mode));
    store.set(CONFIG_KEY, config);
  }

  $("modeSeg").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    config.mode = b.dataset.mode;
    renderSubOptions();
    newTest();
  });
  $("subOptions").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const opt = b.parentElement.dataset.opt;
    if (opt === "toggles") config[b.dataset.v] = !config[b.dataset.v];
    else config[opt] = isNaN(+b.dataset.v) ? b.dataset.v : +b.dataset.v;
    renderSubOptions();
    newTest();
  });
  $("customStart").addEventListener("click", () => { store.set(CUSTOM_KEY, $("customText").value); newTest(); });

  // ---------------------------------------------------------------- views, settings
  let currentView = "practice";
  function showView(v) {
    currentView = v;
    document.querySelectorAll(".tab").forEach((t) => {
      const on = t.dataset.view === v;
      t.classList.toggle("active", on);
      t.setAttribute("aria-selected", on);
    });
    $("view-practice").classList.toggle("hidden", v !== "practice");
    $("view-progress").classList.toggle("hidden", v !== "progress");
    if (v === "progress") renderProgress();
    else focusInput();
  }
  document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => showView(t.dataset.view)));

  const drawer = $("drawer"), backdrop = $("drawerBackdrop");
  function openSettings(open) {
    drawer.classList.toggle("open", open);
    drawer.setAttribute("aria-hidden", !open);
    backdrop.classList.toggle("hidden", !open);
    if (!open) focusInput();
  }
  $("settingsBtn").addEventListener("click", () => openSettings(true));
  $("closeSettings").addEventListener("click", () => openSettings(false));
  backdrop.addEventListener("click", () => openSettings(false));
  const THEMES = ["system", "light", "dark", "sepia"];
  $("themeBtn").addEventListener("click", () => {
    settings.theme = THEMES[(THEMES.indexOf(settings.theme) + 1) % THEMES.length];
    applySettings();
    focusInput();
  });
  $("setTheme").addEventListener("change", (e) => { settings.theme = e.target.value; applySettings(); });
  $("setFont").addEventListener("input", (e) => { settings.fontSize = +e.target.value; applySettings(); moveCaret(); });
  [["setKeyboard", "keyboard"], ["setSound", "sound"], ["setStrict", "strict"], ["setFocus", "focus"], ["setSmooth", "smooth"]].forEach(([id, k]) =>
    $(id).addEventListener("change", (e) => { settings[k] = e.target.checked; applySettings(); if (k === "keyboard") moveCaret(); }));

  // ---------------------------------------------------------------- events
  el.input.addEventListener("input", onInput);
  el.input.addEventListener("paste", (e) => e.preventDefault());
  el.input.addEventListener("focus", () => el.passage.classList.remove("blurred"));
  el.input.addEventListener("blur", () => setTimeout(() => {
    if (document.activeElement !== el.input && currentView === "practice" && el.results.classList.contains("hidden")) el.passage.classList.add("blurred");
  }, 50));
  $("wordsWrap").addEventListener("click", focusInput);

  const capsCheck = (e) => { if (e.getModifierState) $("capsWarn").classList.toggle("hidden", !e.getModifierState("CapsLock")); };
  document.addEventListener("keydown", (e) => {
    capsCheck(e);
    if (drawer.classList.contains("open")) { if (e.key === "Escape") openSettings(false); return; }
    if (currentView !== "practice") return;
    const inField = ["TEXTAREA", "SELECT"].includes(e.target.tagName) || (e.target.tagName === "INPUT" && e.target !== el.input);
    if (inField) return;
    if (e.key === "Tab") { e.preventDefault(); newTest(true); return; }
    if (e.key === "Escape") { e.preventDefault(); newTest(); return; }
    if (!el.results.classList.contains("hidden")) {
      if (e.key === "Enter") { e.preventDefault(); newTest(); }
      return;
    }
    if (e.target !== el.input && !e.metaKey && !e.ctrlKey && !e.altKey && (e.key.length === 1 || e.key === "Backspace")) focusInput();
    if (settings.keyboard && e.key.length === 1) {
      const k = el.kb.querySelector(`.key[data-key="${CSS.escape(baseKey(e.key))}"]`);
      k?.classList.add("pressed");
      setTimeout(() => k?.classList.remove("pressed"), 90);
    }
  });
  document.addEventListener("keyup", capsCheck);

  $("nextBtn").addEventListener("click", () => newTest());
  $("retryBtn").addEventListener("click", () => newTest(true));
  $("drillBtn").addEventListener("click", () => { config.mode = "drill"; renderSubOptions(); newTest(); });
  $("modeFilter").addEventListener("change", renderProgress);
  $("exportBtn").addEventListener("click", exportCSV);
  $("clearBtn").addEventListener("click", () => {
    if (confirm("Delete all saved attempts from this browser? This can't be undone.")) {
      localStorage.removeItem(HISTORY_KEY);
      renderProgress(); updatePB();
    }
  });
  window.addEventListener("resize", () => st && moveCaret());

  // ---------------------------------------------------------------- init
  $("customText").value = store.get(CUSTOM_KEY, "");
  buildKeyboard(el.kb);
  applySettings();
  renderSubOptions();
  newTest();
  updatePB();
  renderProgress();

  // Small hook for automated tests.
  window.__typecoach = { get target() { return target; }, finish, config };
})();
