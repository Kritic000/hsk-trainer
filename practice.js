/* Speaking practice reuses the lesson phrases, recording engine and repetition schedule. */
const guidedPractice = (() => {
  const size = 7;
  let catalog, renderId = 0, session = null, recording = null, recognition = null, attempt = null;
  const box = () => $("practice-content");
  const button = (id, label, type = "plain") =>
    `<button type="button" id="${id}" class="pr-btn pr-${type}">${label}</button>`;
  const focus = id => $(id)?.focus({ preventScroll: true });
  const route = () => location.hash.match(/^#practice\/([a-z-]+)\/(\d+)\/(\d+)$/);
  const hasLink = () => location.hash.startsWith("#practice/");

  function stop(){
    attempt?.abort();
    attempt = null;
    recording?.stop(false);
    recording = null;
    if (recognition) {
      try { recognition.abort(); } catch {}
      recognition = null;
    }
  }

  function leave(){
    renderId++;
    stop();
    session = null;
    if (hasLink()) history.replaceState(null, "", location.pathname + location.search);
  }

  const lessonTopics = [
    "Приветствие", "Благодарность и прощание", "Знакомство",
    "Учитель китайского", "Семья и возраст", "Я говорю по-китайски",
    "Какое сегодня число?", "Я хочу чаю", "Где работает твой сын?",
    "Можно здесь сесть?", "Который час?", "Погода",
    "Готовим китайскую еду", "Покупка одежды", "Поездка на самолёте",
  ];

  function lessonFor(courses, loc){
    const course = courses.find(c => c.level === META.levels[loc.lv]?.id);
    const number = +lessonNo({ l: loc.lv, g: loc.g });
    const topic = lessonTopics[number - 1];
    if (!course || course.level !== 1 || !topic) return null;
    const prepared = course.lessons.find(l => l.number === number);
    return { course, lesson: { number, title: topic, prepared }, loc };
  }

  function resolve(courses){
    if (!hasLink()) return lessonFor(courses, myLesson());
    const r = route();
    const course = r && courses.find(c => c.id === r[1] && c.level === +r[2]);
    const g = r ? +r[3] - 1 : -1;
    const lv = course ? META.levels.findIndex(level => level.id === course.level) : -1;
    return lv >= 0 && g >= 0 && g < lessonTopics.length ? lessonFor(courses, { lv, g }) : null;
  }

  function phraseMap(lesson){
    const entries = [
      ...lesson.d.flatMap(d => d.l.map(x => x.slice(1))),
      ...lesson.f.flatMap(f => [f.q, ...f.a]),
    ];
    const byKey = new Map();
    for (const [z, p, r] of entries.filter(Boolean)) {
      const k = hanOf(z);
      if (k && r && !byKey.has(k)) byKey.set(k, { z, p, r, k });
    }
    return byKey;
  }

  function buildQueue(current, speech){
    const here = phraseMap(speech[current.loc.g]);
    const preferred = (current.lesson.prepared?.speak || []).map(z => here.get(hanOf(z))).filter(Boolean);
    const phrases = [...new Map([...preferred, ...here.values()].map(row => [row.k, row])).values()];
    const old = new Map();
    for (const lesson of speech.slice(0, current.loc.g)) for (const p of phraseMap(lesson).values()) old.set(p.k, p);
    const due = [...old.values()].filter(row => !here.has(row.k) && srs[row.k]?.d <= today())
      .sort((a, b) => srs[a.k].d - srs[b.k].d).slice(0, 3);
    const rank = row => !srs[row.k] || srs[row.k].d <= today() ? 0 : 1;
    return [...due, ...phrases.sort((a, b) => rank(a) - rank(b))].slice(0, size);
  }

  function rangeTitle(from, to){
    return from === to ? "Урок " + from : "Уроки " + from + "–" + to;
  }

  function rangeSelection(){
    const saved = store.get("-practice-range", null);
    return saved?.range ? { from: saved.range.from, to: saved.range.to } : store.get("-practice-range-selection", null);
  }

  function canResumeRange(from, to){
    const saved = store.get("-practice-range", null);
    return saved?.range?.from === from && saved.range.to === to
      && (saved.index < saved.quiz.length || saved.range.remaining.length > 0);
  }

  function buildRange(from, to, speech){
    const rows = new Map();
    for (const lesson of speech.slice(from - 1, to).filter(Boolean)) {
      for (const [k, phrase] of phraseMap(lesson)) if (!rows.has(k)) rows.set(k, phrase);
    }
    const priority = row => isHard(row.k) ? 0 : srs[row.k]?.d <= today() ? 1 : !srs[row.k] ? 2 : 3;
    return [...rows.values()].sort((a, b) => priority(a) - priority(b));
  }

  async function loadRange(from, to){
    const lv = META.levels.findIndex(level => level.id === 1);
    return buildRange(from, to, await loadSpeech(lv) || []);
  }

  async function rangeInfo(from, to){
    const queue = await loadRange(from, to);
    return { count: queue.length, size };
  }

  async function openRange(from, to){
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || from > to || to > lessonTopics.length) return;
    stop();
    const id = ++renderId;
    store.set("-practice-range-selection", { from, to });
    if (canResumeRange(from, to)) {
      session = store.get("-practice-range", null);
      if (session.index < session.quiz.length) renderCard();
      else renderSummary();
      return;
    }
    box().innerHTML = '<p class="pr-loading" role="status">Готовлю фразы…</p>';
    try {
      const queue = await loadRange(from, to);
      if (id !== renderId || section !== "today") return;
      if (!queue.length) throw Error("Нет фраз");
      beginRange(from, to, queue);
    } catch {
      if (id !== renderId || section !== "today") return;
      box().innerHTML = '<h1>Фразы не загрузились</h1>' + button("pr-retry", "Попробовать ещё раз", "primary");
      $("pr-retry").onclick = () => openRange(from, to);
    }
  }

  function beginRange(from, to, queue){
    begin({ course: { level: 1 }, lesson: { number: from } }, queue.slice(0, size), false,
      { from, to, remaining: queue.slice(size) });
  }

  function goToLessons(){
    openLessonRangePicker();
  }

  function pausedFor(current){
    const saved = store.get("-practice-resume", null);
    if (!saved || saved.personal || saved.current?.course?.level !== current.course.level
      || saved.current?.lesson?.number !== current.lesson.number || !Array.isArray(saved.quiz)) return null;
    if (saved.version === 2) return saved.index < saved.quiz.length ? { ...saved, current } : null;
    // Keep uncompleted phrase cards from older mixed sessions.
    const quiz = saved.quiz.slice(saved.index).map(task => task.value).filter(row => row?.z && row.r);
    return quiz.length ? { version: 2, current, quiz, index: 0, results: {}, retry: [], total: quiz.length } : null;
  }

  async function render(autoStart = false){
    stop();
    session = null;
    const id = ++renderId;
    box().innerHTML = '<p class="pr-loading" role="status">Загружаю урок…</p>';
    try {
      if (!catalog) catalog = loadJSON("data/practice.json").catch(error => { catalog = null; throw error; });
      const { courses } = await catalog;
      if (id !== renderId || section !== "today") return;
      const current = resolve(courses);
      if (!current) {
        box().innerHTML = `<h1>Занятие</h1><p>Тренировка фраз доступна для 15 уроков HSK 1.</p>${button("pr-lessons", "Выбрать урок", "primary")}`;
        $("pr-lessons").onclick = openLessonRangePicker;
        return;
      }
      const paused = pausedFor(current);
      box().innerHTML = `<article class="pr-lesson">
        <p class="pr-kicker">HSK ${current.course.level} · Урок ${current.lesson.number}</p>
        <h1 id="pr-title" tabindex="-1">${esc(current.lesson.title)}</h1>
        <p>Вспомни фразу и скажи её по-китайски.</p>
        ${button("pr-start", paused ? "Продолжить" : "Начать", "primary")}
      </article>
      <div class="pr-home-actions">${button("pr-range", "Повторить уроки")}</div>
      <p class="pr-message" id="pr-home-status" role="status"></p>`;
      const start = () => {
        if (paused) { session = paused; renderCard(); }
        else startLesson(current, id);
      };
      $("pr-start").onclick = start;
      $("pr-range").onclick = openLessonRangePicker;
      if (autoStart) start();
    } catch {
      if (id !== renderId || section !== "today") return;
      box().innerHTML = `<h1>Урок не загрузился</h1>${button("pr-retry", "Попробовать ещё раз", "primary")}`;
      $("pr-retry").onclick = () => render(autoStart);
    }
  }

  async function startLesson(current, id){
    const start = $("pr-start"), status = $("pr-home-status");
    if (start.disabled) return;
    start.disabled = true;
    status.textContent = "Готовлю фразы…";
    try {
      const speech = await loadSpeech(current.loc.lv);
      if (id !== renderId || section !== "today") return;
      const quiz = speech?.[current.loc.g] ? buildQueue(current, speech) : [];
      if (quiz.length) begin(current, quiz);
      else status.textContent = "В этом уроке пока нет фраз для тренировки.";
    } catch {
      status.textContent = "Фразы не загрузились. Попробуй ещё раз.";
    } finally { start.disabled = false; }
  }

  function begin(current, quiz, personal = false, range = null){
    session = { version: 2, current, quiz, index: 0, results: {}, retry: [], total: quiz.length, personal, range };
    saveSession();
    renderCard();
  }

  function openPersonal(rows){
    if (!rows.length) return;
    renderId++;
    stop();
    const row = rows[0], lv = META.levels.findIndex(level => level.id === row.lv);
    begin({ course: { level: row.lv }, lesson: { number: lessonNo({ l: lv, g: row.g }) } }, rows, true);
  }

  function saveSession(){
    const incomplete = session.index < session.quiz.length;
    if (session.range) store.set("-practice-range", incomplete || session.range.remaining.length ? session : null);
    else if (!session.personal) store.set("-practice-resume", incomplete ? session : null);
  }

  function advance(ok){
    const { quiz, index, results, retry, total } = session;
    const phrase = quiz[index];
    results[phrase.k] = ok;
    const previous = srs[phrase.k];
    if (!ok || !previous || previous.d <= today()) srsGrade(phrase.k, ok, previous);
    markHard(phrase.k, ok);
    if (!ok && index < total) retry.push(phrase);
    if (index + 1 === total) quiz.push(...retry);
    session.index++;
    stop();
    saveSession();
    if (session.index === quiz.length) renderSummary();
    else renderCard();
  }

  function renderCard(){
    const { current, quiz, index, total, personal, range } = session;
    const phrase = quiz[index], active = index < total;
    const title = range ? rangeTitle(range.from, range.to) : personal ? "Мои фразы" : "Урок " + current.lesson.number;
    if (!personal) prepareRecordedVoice(phrase.z, current.course.level);
    box().innerHTML = `<div class="pr-session">
      <div class="pr-session-head">${button("pr-exit", range ? "К урокам" : "Выйти")}<span>${esc(title)}</span>
        <b>${active ? (index + 1) + " из " + total : "Ещё раз"}</b></div>
      <progress class="pr-progress" value="${Math.min(index, total)}" max="${total}" aria-label="Прогресс занятия"></progress>
      <article class="pr-panel pr-card pr-speak">
        <p class="pr-kicker">${phrase.r ? "Скажи по-китайски" : "Прочитай вслух"}</p>
        <h1 class="pr-prompt" id="pr-question" tabindex="-1"${phrase.r ? "" : ' lang="zh-CN"'}>${esc(phrase.r || phrase.z)}</h1>
        <div class="pr-answer" id="pr-answer" hidden>
          <p class="pr-answer-pinyin" lang="zh-Latn">${esc(phrase.p || phrase.z)}</p>
          ${phrase.p ? '<p class="pr-answer-hanzi" lang="zh-CN">(' + esc(phrase.z) + ')</p>' : ''}
          ${!personal ? button("pr-example-voice", "Послушать пример", "link") : ""}
          <p id="pr-feedback" role="status"></p>
          <div class="pr-speech-result" id="pr-speech-result" hidden>
            <h2>Что услышал тренажёр</h2>
            <p class="pr-heard-line" id="pr-heard"></p>
            <p class="pr-syllable-score" id="pr-syllable-score" hidden></p>
            <ul class="pr-syllables" id="pr-syllables" aria-label="Сравнение по слогам" hidden></ul>
          </div>
        </div>
        <p class="pr-message" id="pr-card-status" role="status"></p>
        <div class="pr-actions">
          ${button("pr-say", "Сказать", "primary")}
          ${button("pr-skip", "Не помню", "link")}
          ${button("pr-next", "Дальше", "primary").replace('type="button"', 'type="button" hidden')}
        </div>
        ${SR ? `<details id="pr-fallback" class="pr-settings" hidden><summary>Использовать распознавание браузера</summary>
          <p>Браузер может обработать голос через свой сервис. Здесь проверяются только слова.</p>
          ${button("pr-browser", "Начать распознавание")}</details>` : ""}
      </article>
    </div>`;
    $("pr-exit").onclick = range ? goToLessons : () => render();
    if (!personal) $("pr-example-voice").onclick = () => sayRecorded(phrase.z, current.course.level, ok => {
      if ($("pr-card-status") !== status) return;
      status.textContent = ok ? "" : "Запись диктора не загрузилась. Нажми ещё раз.";
    });
    let grade = false;
    const say = $("pr-say"), skip = $("pr-skip"), next = $("pr-next"), status = $("pr-card-status");
    const fallback = $("pr-fallback");
    const show = (message, ok, result = null, again = false) => {
      grade = ok;
      $("pr-answer").hidden = false;
      $("pr-feedback").textContent = message;
      $("pr-speech-result").hidden = !result;
      if (result) renderSpeechResult(result);
      skip.hidden = true;
      next.hidden = false;
      say.hidden = !again;
      say.textContent = "Попробовать ещё раз";
      say.disabled = false;
      next.classList.toggle("pr-primary", !again);
      say.classList.toggle("pr-primary", again);
      status.textContent = "";
      focus(again ? "pr-say" : "pr-next");
    };
    const prepare = () => {
      stop();
      cancelSay();
      $("pr-answer").hidden = true;
      next.hidden = true;
      skip.hidden = true;
      return attempt = new AbortController();
    };
    const recover = (message, browser = false) => {
      say.disabled = false;
      say.textContent = "Попробовать ещё раз";
      skip.hidden = false;
      status.textContent = message;
      if (browser && fallback) fallback.hidden = false;
    };
    const assess = async (heard, clip, signal) => {
      const result = await speechResult(phrase, heard, clip);
      if (!signal.aborted) show(result.message, result.ok, result, !result.ok);
    };
    say.onclick = async () => {
      if (recording) { recording.stop(true); return; }
      if (!REC_OK) {
        if (fallback) { fallback.hidden = false; fallback.open = true; focus("pr-browser"); }
        return;
      }
      const a = prepare();
      say.textContent = "Готово";
      status.textContent = "Открываю микрофон…";
      try {
        const run = recStart({ wait: 12000, max: 15000, onStart: () => { if (!a.signal.aborted) status.textContent = "Слушаю…"; } });
        recording = run;
        asrLoad();
        const result = await run.result;
        if (a.signal.aborted) return;
        recording = null;
        if (!result.blob) {
          recover(result.why === "denied" ? "Разреши доступ к микрофону или открой ответ." : "Не услышал фразу. Попробуй ещё раз.", true);
          return;
        }
        say.disabled = true;
        say.textContent = "Проверяю…";
        status.textContent = "";
        const clip = await recProcess(result.blob);
        if (a.signal.aborted) return;
        if (clip.silent) { recover("Не услышал фразу. Попробуй ещё раз."); return; }
        await asrReady(got => { if (!a.signal.aborted) status.textContent = `Готовлю проверку речи · ${Math.min(99, Math.floor(100 * got / ASR_BYTES))}%`; }, a.signal);
        if (a.signal.aborted) return;
        status.textContent = "";
        const heard = await asrRecognize(clip.pcm, clip.rate, true);
        if (!a.signal.aborted) await assess(heard, clip, a.signal);
      } catch {
        if (!a.signal.aborted) { recording = null; recover("Не удалось проверить запись. Можно попробовать ещё раз или открыть ответ.", true); }
      }
    };
    if (fallback) $("pr-browser").onclick = () => {
      if (recording || recognition || say.disabled) return;
      const a = prepare(), browser = $("pr-browser");
      say.disabled = browser.disabled = true;
      status.textContent = "Слушаю…";
      try {
        const rec = recognition = recognizer(1);
        let received = false;
        rec.onresult = async e => {
          if (a.signal.aborted) return;
          received = true;
          try { await assess({ text: e.results[0][0].transcript }, null, a.signal); }
          catch { if (!a.signal.aborted) recover("Не удалось разобрать результат. Попробуй ещё раз.", true); }
        };
        rec.onerror = () => {
          if (a.signal.aborted) return;
          received = true;
          recover("Браузеру не удалось распознать речь.", true);
        };
        rec.onend = () => {
          if (a.signal.aborted) return;
          recognition = null;
          say.disabled = browser.disabled = false;
          if (!received) recover("Не услышал фразу. Попробуй ещё раз.");
        };
        rec.start();
      } catch {
        recognition = null;
        browser.disabled = false;
        recover("Браузеру не удалось открыть микрофон.", true);
      }
    };
    if (!REC_OK && !fallback) {
      say.hidden = true;
      skip.textContent = "Показать ответ";
      skip.classList.replace("pr-link", "pr-primary");
      status.textContent = "В этом режиме микрофон недоступен.";
    }
    skip.onclick = () => { stop(); show("Эта фраза вернётся в повторение.", false, null, REC_OK || !!fallback); };
    next.onclick = () => advance(grade);
    window.scrollTo({ top: 0 });
    focus("pr-question");
  }

  function renderSummary(){
    const { total, results, range } = session;
    const passed = Object.values(results).filter(Boolean).length;
    const more = range?.remaining.length;
    box().innerHTML = `<article class="pr-panel pr-session pr-summary">
      <h1 id="pr-title" tabindex="-1">Занятие завершено</h1>
      <p>Фраз вспомнил: ${passed} из ${total}.</p>
      ${passed < total ? "<p>Сложные фразы вернутся в следующих занятиях.</p>" : ""}
      ${more ? button("pr-range-more", "Следующие фразы", "primary") : ""}
      ${button("pr-summary-done", range ? "К урокам" : "Готово", more ? "plain" : "primary")}
    </article>`;
    $("pr-summary-done").onclick = range ? goToLessons : () => render();
    if (more) $("pr-range-more").onclick = () => beginRange(range.from, range.to, range.remaining);
    focus("pr-title");
  }

  function toneContours(clip, heard, han){
    const { tokens, timestamps } = heard;
    if (!clip || !tokens?.length || tokens.length !== timestamps?.length) return [];
    // Zipformer uses byte-BPE tokens. The marker starts a character; continuation bytes have no new timing.
    const starts = timestamps.filter((_, i) => tokens[i].startsWith("▁") || hanOf(tokens[i]).length === 1);
    if (starts.length !== [...han].length || starts.some((t, i) => !Number.isFinite(t) || t < 0 || (i && t <= starts[i - 1]))) return [];
    const frames = pcmFrames(clip.pcm, clip.rate);
    return starts.map((start, i) => {
      const end = starts[i + 1] ?? clip.dur;
      const voiced = frames.filter(f => f.f0 && (f.t + 20) / 1000 >= start && (f.t + 20) / 1000 < end);
      if (voiced.length < 8 || voiced.at(-1).t - voiced[0].t < 70) return "";
      const mid = median(voiced.map(f => 12 * Math.log2(f.f0)));
      const ys = voiced.map(f => 12 * Math.log2(f.f0) - mid).filter(y => Math.abs(y) <= 8);
      if (ys.length < 8) return "";
      const part = Math.floor(ys.length / 3);
      const a = median(ys.slice(0, part)), m = median(ys.slice(part, part * 2)), b = median(ys.slice(part * 2));
      if (a - m > 2 && b - m > 2) return "вниз-вверх";
      if (b - a > 2.7 && m >= a - 1 && m <= b + 1) return "вверх";
      if (a - b > 2.7 && m <= a + 1 && m >= b - 1) return "вниз";
      if (Math.max(...ys) - Math.min(...ys) < 2) return "ровно";
      return "";
    });
  }

  async function speechResult(phrase, response, clip){
    const heard = (response.text || "").replace(/<unk>/g, "").trim();
    const expected = hanOf(phrase.z), raw = hanOf(heard);
    const recognized = numVariants(heard).map(hanOf).find(value => value === expected) || raw;
    const exact = recognized === expected;
    const letters = [...expected];
    const expectedPinyin = syllables(phrase.p);
    const bySyllable = expectedPinyin.length === letters.length;
    const lib = exact && bySyllable ? null : await loadPinyin().catch(() => null);
    const comparison = lib ? pronCompare(expected, recognized, lib, "strict") : null;
    const heardPinyin = (exact && phrase.p) || comparison?.py.join(" ") || "";
    const contours = exact && raw === recognized ? toneContours(clip, response, recognized) : [];
    const marks = comparison?.syl || (exact && bySyllable ? letters.map((h, i) => ({
      h, gotH: h, got: { y: expectedPinyin[i].syl }, gotIndex: i, st: "ok",
    })) : []);

    const units = marks.map((unit, i) => {
      const written = bySyllable ? expectedPinyin[i] : null;
      const want = written?.syl.toLowerCase() || unit.want?.y || "";
      const shape = contours[unit.gotIndex];
      let tone = written?.tone;
      if (tone === 3 && expectedPinyin[i + 1]?.tone === 3) tone = 2;
      const toneConflict = tone === 1 && (shape === "вверх" || shape === "вниз")
        || tone === 2 && shape === "вниз" || tone === 4 && shape === "вверх";
      const state = unit.st === "miss" ? "missing" : unit.st === "bad" ? "different"
        : unit.st === "tone" || toneConflict ? "tone" : "match";
      return { want, got: exact && want ? want : unit.got?.y || "", han: unit.gotH || unit.h, state, toneConflict };
    });
    const extra = comparison?.extra || [];
    const matched = units.filter(unit => unit.state === "match" || unit.state === "tone").length;
    const uncertain = !bySyllable || expectedPinyin.some(({tone}, i) => tone && !contours[i]);
    const problem = units.find(unit => unit.toneConflict);
    let message = "Фраза совпала.";
    if (!recognized) message = "Не разобрал фразу. Попробуй ещё раз.";
    else if (!exact) message = units.length && matched === units.length && !extra.length
      ? "Слоги похожи, но тренажёр распознал другие слова."
      : "Фраза не совпала. Посмотри разбор и попробуй снова.";
    else if (problem) message = "Проверь тон в «" + problem.want + "».";
    else if (!clip) message = "Слоги совпали. В этом режиме тоны не проверяются.";
    else if (uncertain) message = "Слоги совпали. Не все тоны удалось оценить.";
    return { ok: exact && !problem, heard, heardPinyin, units, extra, matched, message };
  }

  function renderSpeechResult(result){
    const { heard, heardPinyin, units, extra, matched } = result;
    $("pr-heard").innerHTML = heardPinyin
      ? '<strong lang="zh-Latn">' + esc(heardPinyin) + '</strong> <span lang="zh-CN">(' + esc(heard) + ')</span>'
      : heard ? '<span lang="zh-CN">(' + esc(heard) + ')</span> · Пиньинь недоступен.'
        : "Распознавание не вернуло фразу.";
    const score = $("pr-syllable-score"), list = $("pr-syllables");
    score.hidden = list.hidden = !units.length;
    const ratio = units.length ? Math.round(100 * matched / (units.length + extra.length)) : 0;
    score.textContent = "Слоги: " + matched + " из " + units.length + " · " + ratio + "%"
      + (extra.length ? " · Лишние: " + extra.length : "");
    const labels = {
      match: "Совпал", missing: "Не услышал", different: "Другой слог", tone: "Проверь тон", extra: "Лишний слог",
    };
    const texts = (state, pinyin, han, detail = "") =>
      '<li class="pr-syllable" data-state="' + state + '"><strong lang="zh-Latn">' + esc(pinyin)
      + '</strong><span lang="zh-CN"> (' + esc(han) + ')</span><small>' + labels[state]
      + (detail ? ' · ' + esc(detail) : '') + '</small></li>';
    const chips = [];
    let j = 0;
    for (let i = 0; i <= units.length; i++) {
      while (extra[j]?.at === i) {
        const part = extra[j++];
        chips.push(texts("extra", part.y, part.h));
      }
      const unit = units[i];
      if (!unit) continue;
      const detail = unit.state === "different" || unit.state === "tone" && !unit.toneConflict
        ? "ожидалось " + unit.want : "";
      chips.push(texts(unit.state, unit.got || unit.want, unit.han, detail));
    }
    list.innerHTML = chips.join("");
  }

  return { hasLink, leave, render, openPersonal, openRange, rangeSelection, canResumeRange, rangeInfo, rangeTitle, topic: number => lessonTopics[number - 1] };
})();
