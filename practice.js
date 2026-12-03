/* Guided practice uses the same lesson, speech, writing and repetition stores as the other tabs. */
const guidedPractice = (() => {
  const kinds = [
    { id: "listen", name: "Слушай", desc: "Пойми фразу на слух", icon: "sound" },
    { id: "speak", name: "Говори", desc: "Вспомни фразу по смыслу", icon: "mic" },
    { id: "write", name: "Пиши", desc: "Восстанови знак по памяти", icon: "pen" },
  ];
  let catalog, renderId = 0, session = null, writer = null, recording = null, takeUrl = "";
  let checkAttempt = null, browserRecognition = null, writingResize = null;

  const box = () => $("practice-content");
  const icon = name => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const route = () => location.hash.match(/^#practice\/([a-z-]+)\/(\d+)\/(\d+)$/);
  const hasLink = () => location.hash.startsWith("#practice/");
  const linkFor = (course, number) => `#practice/${course.id}/${course.level}/${number}`;
  const button = (id, label, type = "plain") =>
    `<button type="button" id="${id}" class="pr-btn pr-${type}">${label}</button>`;
  const focus = id => $(id)?.focus({ preventScroll: true });
  const top = () => window.scrollTo({ top: 0 });

  function stopAudio(){
    cancelSay();
    checkAttempt?.abort();
    checkAttempt = null;
    if (browserRecognition) { try { browserRecognition.abort(); } catch (error) {} }
    browserRecognition = null;
    recording?.stop(false);
    recording = null;
    if (takeUrl) URL.revokeObjectURL(takeUrl);
    takeUrl = "";
  }
  function clearCard(){
    writingResize?.disconnect();
    writingResize = null;
    stopAudio();
    if (writer) writer.cancelQuiz();
    writer = null;
  }
  function leave(){
    renderId++;
    if (session) clearCard();
    session = null;
    if (hasLink()) history.replaceState(null, "", location.pathname + location.search);
  }
  function sound(text){
    sayThen(text, () => {});
  }
  function loadCatalog(){
    if (!catalog) catalog = loadJSON("data/practice.json").catch(error => {
      catalog = null;
      throw error;
    });
    return catalog;
  }
  const lessonTopics = [
    "Приветствие", "Благодарность и прощание", "Знакомство",
    "Учитель китайского", "Семья и возраст", "Я говорю по-китайски",
    "Какое сегодня число?", "Я хочу чаю", "Где работает твой сын?",
    "Можно здесь сесть?", "Который час?", "Погода на завтра",
    "Готовим китайскую еду", "Покупка одежды", "Поездка на самолёте",
  ];
  function byNumber(course, number){
    const prepared = course.lessons.find(lesson => lesson.number === number);
    if (prepared) return prepared;
    if (course.level !== 1 || !lessonTopics[number - 1]) return null;
    return { number, title: lessonTopics[number - 1], han: lessonTitle(0, number - 1).han };
  }
  function resolve(courses){
    const r = route();
    if (r) {
      const course = courses.find(c => c.id === r[1] && c.level === +r[2]);
      const lesson = course && byNumber(course, +r[3]);
      return lesson && { course, lesson, linked: true, loc: { lv: META.levels.findIndex(level => level.id === course.level), g: lesson.number - 1 } };
    }
    if (hasLink()) return null;
    const loc = myLesson();
    const course = courses.find(c => c.level === META.levels[loc.lv].id);
    const lesson = course && byNumber(course, +lessonNo({ l: loc.lv, g: loc.g }));
    return lesson && { course, lesson, loc };
  }
  function intro(label, title, detail){
    return `<div class="pr-intro">
      <p class="pr-kicker">${label}</p><h1 id="pr-title" tabindex="-1">${title}</h1><p class="pr-lead">${detail}</p></div>`;
  }
  async function render(){
    if (session) clearCard();
    session = null;
    const id = ++renderId;
    box().innerHTML = `<p class="pr-loading" role="status">Загружаю урок…</p>`;
    try {
      const { courses } = await loadCatalog();
      if (id !== renderId || section !== "today") return;
      const current = resolve(courses);
      if (!current) {
        const preview = courses[0];
        box().innerHTML = `${intro("Прописи HSK", "Практика по урокам",
          "Короткие тренировки доступны для уроков 1–15 уровня HSK 1.")}
          <div class="pr-panel pr-empty"><a class="pr-btn pr-primary" href="${linkFor(preview, 3)}">Открыть пробный урок ${icon("next")}</a>
          ${button("pr-lessons", "Открыть знаки моего урока")}${button("pr-personal", "Мои фразы")}</div>`;
        $("pr-lessons").onclick = () => document.querySelector('#bnav [data-s="hanzi"]').click();
        $("pr-personal").onclick = () => personalPhrases.open(myLesson());
        return;
      }
      loadVoiceIndex(current.course.level).catch(() => {});
      if (id !== renderId || section !== "today") return;
      renderHome(current);
    } catch (error) {
      if (id !== renderId || section !== "today") return;
      box().innerHTML = `${intro("Прописи HSK", "Урок не загрузился", "Проверь подключение и попробуй ещё раз.")}
        ${button("pr-retry", "Повторить загрузку", "primary")}`;
      $("pr-retry").onclick = render;
    }
  }
  function renderHome(current){
    const { course, lesson, linked, loc } = current;
    const paused = store.get("-practice-resume", null);
    const resumable = paused && paused.levelIndex === loc.lv && paused.current?.lesson.number === lesson.number && Array.isArray(paused.quiz)
      && paused.index >= 0 && paused.index < paused.quiz.length && !paused.personal;
    box().innerHTML = `<div class="pr-heading"><div><h1 id="pr-title" tabindex="-1">Сегодня</h1></div>
      <details class="pr-lesson-menu"><summary>Урок</summary><div class="pr-home-actions">
      ${button("pr-hard", "Повторить трудное")}${button("pr-review", "Расписание повтора")}${button("pr-share", "Скопировать ссылку")}
      ${linked ? button("pr-my", "К моему уроку") : ""}</div></details></div>
      <article class="pr-lesson">
        <p class="pr-kicker">HSK ${course.level} · Урок ${lesson.number}</p>
        <h2>${esc(lesson.title)}</h2>
        <div class="pr-phrase"><p class="pr-lesson-han" lang="zh-CN">${esc(lesson.han)}</p>
        ${lesson.pinyin ? `<p class="pr-lesson-pinyin">${esc(lesson.pinyin)}</p>` : ""}</div>
        <div class="pr-lesson-bottom">${button("pr-start", `${resumable ? "Продолжить" : "Начать тренировку"} ${icon("next")}`, "primary")}
          <span class="pr-length" id="pr-due"></span></div>
      </article>
      <div class="personal-actions lesson-phrase-actions">${button("pr-add-phrase", "+ Фраза")}${button("pr-open-phrases", "Мои фразы")}</div>
      <p class="pr-message" id="pr-home-status" role="status"></p>`;
    const due = $("pr-due");
    collectReview(current).then(({ due: rows }) => {
      if (due.isConnected && rows.length) due.textContent = "К повторению: " + rows.length;
    }).catch(() => {});
    $("pr-start").onclick = () => {
      if (!resumable) { start(current, false); return; }
      session = { ...paused, current };
      renderCard();
    };
    $("pr-hard").onclick = () => start(current, true);
    $("pr-review").onclick = () => document.querySelector('#bnav [data-s="review"]').click();
    $("pr-add-phrase").onclick = () => personalPhrases.open(loc, true);
    $("pr-open-phrases").onclick = () => personalPhrases.open(loc);
    $("pr-share").onclick = async () => {
      const u = new URL(linkFor(course, lesson.number), location.href).href;
      const status = $("pr-home-status");
      try { await navigator.clipboard.writeText(u); status.textContent = "Ссылка скопирована."; }
      catch {
        const a = document.createElement("a");
        a.href = u; a.textContent = u;
        status.replaceChildren(a);
      }
    };
    if (linked) $("pr-my").onclick = () => { leave(); render(); };
  }
  function phraseMap(lesson){
    const entries = [
      ...lesson.d.flatMap(d => d.l.map(x => x.slice(1))),
      ...lesson.f.flatMap(f => [f.q, ...f.a]),
    ];
    return new Map(entries.filter(Boolean).map(([z, p, r]) => [z, { z, p, r, k: hanOf(z) }]));
  }
  async function collectReview(current){
    const { loc } = current;
    const own = await personalPhrases.list().catch(() => []);
    const passed = own.filter(row => row.lv === META.levels[loc.lv].id && row.g <= loc.g);
    const speech = await loadSpeech(loc.lv).catch(() => null);
    const builtIn = (speech || []).slice(0, loc.g + 1).flatMap(lesson => [...phraseMap(lesson).values()]);
    const unique = new Map([...passed, ...builtIn].map(row => [row.k, row]));
    const all = [...unique.values()];
    return {
      speech, own: personalPhrases.forLesson(own, loc),
      due: all.filter(row => srs[row.k]?.d <= today()).sort((a, b) => srs[a.k].d - srs[b.k].d),
      hard: all.filter(row => isHard(row.k)),
    };
  }
  function lessonTasks(lesson, phrases){
    if (lesson.listen) {
      return [
        ...lesson.listen.map(z => ({ id: "listen", value: phrases.get(z) })),
        ...lesson.speak.map(z => ({ id: "speak", value: phrases.get(z) })),
        ...lesson.write.map(z => ({ id: "write", value: z })),
      ].filter(task => task.value);
    }
    const pick = [...phrases.values()].filter(row => row.r);
    const unseen = pick.filter(row => !srs[row.k]);
    const pool = unseen.length >= 5 ? unseen : [...unseen, ...pick.filter(row => srs[row.k])];
    return pool.slice(0, 5).map((value, i) => ({ id: i < 2 && pick.length >= 3 ? "listen" : "speak", value }));
  }
  function makeSession(current, quiz, translations, options = {}){
    session = {
      current, levelIndex: current.loc.lv, quiz, translations, index: 0,
      counts: { listen: 0, speak: 0, write: 0, redo: 0 }, ...options,
    };
    if (!session.personal && !session.hardOnly) store.set("-practice-resume", session);
    renderCard();
  }
  async function start(current, hardOnly){
    const startButton = $("pr-start"), hardButton = $("pr-hard"), status = $("pr-home-status");
    if (startButton.disabled) return;
    const id = renderId;
    startButton.disabled = hardButton.disabled = true;
    status.textContent = "Готовлю тренировку…";
    try {
      const data = await collectReview(current);
      if (id !== renderId || section !== "today") return;
      const { lesson } = current;
      const source = data.speech?.[lesson.number - 1];
      const phrases = source ? phraseMap(source) : new Map();
      const reviews = (hardOnly ? data.hard : [...data.due, ...data.own.filter(p => !srs[p.k])])
        .slice(0, hardOnly ? 7 : 3).map(value => ({ id: "speak", value }));
      const scheduled = new Set(reviews.map(task => task.value.k));
      const practice = hardOnly ? [] : lessonTasks(lesson, phrases).filter(task => !scheduled.has(task.value.k));
      const quiz = [...reviews, ...practice];
      if (!quiz.length) {
        status.textContent = hardOnly ? "Пока нет трудных фраз."
          : "Фразы урока не загрузились. Попробуй ещё раз или открой свои фразы.";
        return;
      }
      if (!hardOnly) store.set("-practice-resume", null);
      makeSession(current, quiz, [...phrases.values()].map(row => row.r), { hardOnly });
    } catch {
      status.textContent = "Не удалось загрузить задания. Попробуй ещё раз.";
    } finally {
      startButton.disabled = hardButton.disabled = false;
    }
  }
  function openPersonal(rows){
    if (!rows.length) return;
    if (session) clearCard();
    renderId++;
    const first = rows[0], lv = META.levels.findIndex(level => level.id === first.lv);
    makeSession({
      loc: { lv, g: first.g }, course: { level: first.lv },
      lesson: { number: lessonNo({ l: lv, g: first.g }) },
    }, rows.map(value => ({ id: "speak", value })), [], { personal: true });
  }
  function advance(ok, completed = true){
    if (!session) return;
    const { id, value } = session.quiz[session.index];
    if (ok) session.counts[id]++;
    else session.counts.redo++;
    if (id !== "write" && (id === "speak" || !ok)) {
      const previous = srs[value.k];
      if (!ok || !previous || previous.d <= today()) srsGrade(value.k, ok, previous);
      markHard(value.k, ok);
      renderDue();
    }
    if (id === "write") {
      const writeRedo = store.get("-practice-write", {});
      if (ok) delete writeRedo[value]; else writeRedo[value] = true;
      store.set("-practice-write", writeRedo);
      if (completed && (ok || done[value] !== "clean")) {
        done[value] = ok ? "clean" : "done";
        save();
      }
      if (ok) goalHit(value);
    }
    clearCard();
    session.index++;
    const finished = session.index === session.quiz.length;
    if (!session.personal && !session.hardOnly) store.set("-practice-resume", finished ? null : session);
    if (finished) renderSummary();
    else renderCard();
  }
  function renderCard(){
    const { current, quiz, index, hardOnly, personal } = session;
    const task = quiz[index], kind = kinds.find(k => k.id === task.id);
    const labels = { listen: "Что ты услышал?", speak: "Скажи по-китайски", write: "Напиши знак по памяти" };
    box().innerHTML = `<div class="pr-session">
      <div class="pr-session-head">${button("pr-exit", `${icon("prev")} Сегодня`)}
        <span>${personal ? "Мои фразы" : `HSK ${current.course.level} · Урок ${current.lesson.number}`}${hardOnly ? " · Трудное" : ""}</span>
        <b>${index + 1} / ${quiz.length}</b></div>
      <progress class="pr-progress" value="${index}" max="${quiz.length}" aria-label="Завершено заданий"></progress>
      <article class="pr-panel pr-card pr-${task.id}" id="pr-card">
        <p class="pr-kicker">${kind.name}</p>
        <h1 id="pr-question" tabindex="-1">${task.id === "speak" && !task.value.r ? "Прочитай фразу вслух" : labels[task.id]}</h1>
        <div id="pr-exercise"></div>
        <p class="pr-message" id="pr-card-status" role="status"></p>
      </article></div>`;
    $("pr-exit").onclick = render;
    if (task.id === "listen") renderListening(task.value);
    if (task.id === "speak") renderSpeaking(task.value);
    if (task.id === "write") renderWriting(task.value, session.levelIndex);
    top(); focus("pr-question");
  }
  function renderListening(phrase){
    voiceAhead(phrase.z);
    const wrong = [...new Set(session.translations)].filter(r => r !== phrase.r);
    const options = [phrase.r, ...wrong.slice(0, 2)];
    for (let i = options.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [options[i], options[j]] = [options[j], options[i]];
    }
    $("pr-exercise").innerHTML = `<p class="pr-instruction">Послушай диктора и выбери перевод.</p>
      <div class="pr-audio-line">${button("pr-audio", `${icon("sound")} Послушать`, "primary")}
        ${button("pr-text", "Показать текст")}</div>
      <div id="pr-listen-reading" hidden>
        <p class="pr-answer-han han" id="pr-listen-text" lang="zh-CN">${esc(phrase.z)}</p>
        <p class="pr-pinyin">${esc(phrase.p)}</p>
      </div>
      <div class="pr-options">${options.map((t, i) => `<button class="pr-option" type="button" data-answer="${i}"><span>${i + 1}</span>${esc(t)}</button>`).join("")}</div>
      <div class="pr-actions" id="pr-listen-next" hidden>${button("pr-next", `Дальше ${icon("next")}`, "primary")}</div>`;
    $("pr-audio").onclick = () => sound(phrase.z);
    $("pr-text").onclick = () => { $("pr-listen-reading").hidden = false; $("pr-text").disabled = true; };
    const buttons = [...box().querySelectorAll("[data-answer]")];
    buttons.forEach(b => b.onclick = () => {
      const ok = options[+b.dataset.answer] === phrase.r;
      buttons.forEach(x => {
        x.disabled = true;
        if (options[+x.dataset.answer] === phrase.r) x.dataset.result = "correct";
      });
      if (!ok) b.dataset.result = "incorrect";
      $("pr-listen-reading").hidden = false;
      $("pr-text").disabled = true;
      $("pr-card-status").textContent = ok ? "Верно." : `Верный перевод: ${phrase.r}`;
      $("pr-listen-next").hidden = false;
      $("pr-next").onclick = () => advance(ok);
      focus("pr-next");
    });
  }
  function renderSpeaking(phrase){
    voiceAhead(phrase.z);
    $("pr-exercise").innerHTML = `<p class="pr-prompt">${esc(phrase.r || phrase.z)}</p>
      <div class="pr-audio-line">
        ${button("pr-reveal", "Показать ответ", "primary")}
        ${button("pr-pinyin", `<span class="pr-bulb">${icon("bulb")}</span> Подсказка`)}
      </div>
      <div class="pr-hint" id="pr-reading" ${REC_OK ? "hidden" : ""}>${phrase.p.trim().split(/\s+/).length > 1
        ? `Начало фразы · ${esc(phrase.p.trim().split(/\s+/)[0])}…`
        : "Вспомни, как звучит это слово."}</div>
      <details class="pr-settings" id="pr-settings"><summary>Запись и проверка речи</summary>
      ${REC_OK ? button("pr-record", `${icon("mic")} Записать себя`) : ""}
      <p class="pr-instruction pr-rec-note" id="pr-rec-note">${REC_OK
        ? asrState.status === "ready" ? "Запись проверяется на устройстве." : "Проверка на устройстве. При первом запуске загрузится модель около 75 МБ."
        : "Запись недоступна в этом браузере. Можно открыть ответ и сравнить с диктором."}</p>
      ${SR ? `<details id="pr-browser-fallback" ${REC_OK ? "" : "open"}><summary>Распознавание через браузер</summary>
        <p class="pr-instruction">Браузер может отправить звук своему сервису. Оценка тонов доступна при проверке записи на устройстве.</p>
        ${button("pr-browser", "Начать распознавание")}</details>` : ""}</details>
      <div class="pr-answer" id="pr-answer" hidden>
        <p class="pr-answer-han han" lang="zh-CN">${esc(phrase.z)}</p>
        <p class="pr-pinyin">${esc(phrase.p)}</p>
        <div id="pr-assessment" class="pr-assessment" tabindex="-1" hidden></div>
        <div class="pr-audio-line">${button("pr-voice", `${icon("sound")} Диктор`)}${button("pr-take", `${icon("sound")} Моя запись`)}</div>
        <div class="pr-actions">${button("pr-redo", "Повторить завтра")}${button("pr-ok", "Вспомнил", "primary")}</div>
      </div>`;
    $("pr-take").hidden = true;
    $("pr-exercise").append($("pr-settings"));
    $("pr-pinyin").setAttribute("aria-controls", "pr-reading");
    $("pr-pinyin").setAttribute("aria-expanded", "false");
    $("pr-pinyin").onclick = () => {
      $("pr-reading").hidden = !$("pr-reading").hidden;
      $("pr-pinyin").setAttribute("aria-expanded", String(!$("pr-reading").hidden));
    };
    const reveal = () => {
      $("pr-reading").hidden = true;
      $("pr-answer").hidden = false;
      $("pr-pinyin").hidden = $("pr-reveal").hidden = true;
    };
    $("pr-reveal").onclick = () => {
      reveal();
      focus("pr-voice");
    };
    $("pr-voice").onclick = () => { if (!recording) sound(phrase.z); };
    $("pr-take").onclick = () => {
      if (!takeUrl || recording) return;
      const player = new Audio(takeUrl);
      cancelSay();
      const status = $("pr-card-status");
      player.play().catch(() => { if (status.isConnected) status.textContent = "Запись не воспроизвелась."; });
      sayCancel = () => player.pause();
    };
    $("pr-redo").onclick = () => advance(false);
    $("pr-ok").onclick = () => advance(true);
    if (REC_OK) bindRecording(phrase, reveal);
    if (SR) bindBrowserRecognition(phrase, reveal);
  }
  function bindRecording(phrase, reveal){
    const recordButton = $("pr-record"), take = $("pr-take"), status = $("pr-card-status");
    recordButton.onclick = async () => {
      if (recording) { recording.stop(true); return; }
      if (browserRecognition) return;
      cancelSay();
      checkAttempt?.abort();
      const attempt = checkAttempt = new AbortController();
      $("pr-assessment").hidden = true;
      $("pr-answer").classList.remove("pr-has-assessment");
      if (takeUrl) URL.revokeObjectURL(takeUrl);
      takeUrl = ""; take.hidden = true;
      recordButton.textContent = "Стоп";
      status.textContent = "Открываю микрофон…";
      const run = recStart({ wait: 12000, max: 12000, pause: 0, onStart: () => { status.textContent = "Запись идёт. Скажи фразу и нажми «Стоп»."; } });
      recording = run;
      asrLoad();
      const result = await run.result;
      if (recording !== run) return;
      recording = null;
      recordButton.textContent = "Записать ещё раз";
      if (!result.blob) {
        status.textContent = result.why === "denied" ? "Нет доступа к микрофону. Можно продолжить без записи." : "Запись не сохранилась. Попробуй ещё раз.";
        return;
      }
      takeUrl = URL.createObjectURL(result.blob);
      take.hidden = false;
      reveal();
      status.textContent = "Проверяю запись…";
      try {
        const clip = await recProcess(result.blob);
        if (attempt.signal.aborted) return;
        if (clip.silent) { status.textContent = "Голос не услышан. Попробуй ещё раз, ближе к микрофону."; return; }
        await asrReady(got => { status.textContent = `Загружаю модель: ${Math.min(99, Math.floor(got / ASR_BYTES * 100))}%…`; }, attempt.signal);
        if (attempt.signal.aborted) return;
        $("pr-rec-note").textContent = "Запись проверяется на устройстве.";
        status.textContent = "Распознаю запись…";
        const heard = await asrRecognize(clip.pcm, clip.rate, true);
        await showAssessment(phrase, heard, clip, attempt.signal);
      } catch (error) {
        if (attempt.signal.aborted) return;
        status.textContent = "Проверка на устройстве недоступна. Запись можно послушать или попробовать ещё раз.";
        if (SR) { $("pr-settings").open = true; $("pr-browser-fallback").open = true; }
      }
    };
  }
  function bindBrowserRecognition(phrase, reveal){
    const btn = $("pr-browser"), status = $("pr-card-status");
    btn.onclick = () => {
      if (browserRecognition) { browserRecognition.stop(); return; }
      if (recording) return;
      cancelSay();
      checkAttempt?.abort();
      if (takeUrl) URL.revokeObjectURL(takeUrl);
      takeUrl = "";
      $("pr-take").hidden = true;
      const attempt = checkAttempt = new AbortController(), rec = recognizer(1);
      browserRecognition = rec;
      btn.textContent = "Стоп";
      $("pr-assessment").hidden = true;
      status.textContent = "Слушаю…";
      rec.onresult = async e => {
        if (attempt.signal.aborted) return;
        reveal();
        try { await showAssessment(phrase, { text: e.results[0][0].transcript }, null, attempt.signal); }
        catch (error) { if (!attempt.signal.aborted) status.textContent = "Не удалось разобрать результат распознавания."; }
      };
      const finish = () => {
        if (browserRecognition === rec) browserRecognition = null;
        btn.textContent = "Начать распознавание";
        if (!attempt.signal.aborted && status.textContent === "Слушаю…") status.textContent = "Не услышал фразу. Попробуй ещё раз.";
      };
      rec.onerror = () => {
        if (!attempt.signal.aborted) status.textContent = "Браузер не распознал речь. Проверь микрофон и попробуй снова.";
        finish();
      };
      rec.onend = finish;
      try { rec.start(); } catch (error) { finish(); }
    };
  }
  function wordParts(phrase){
    const readings = phrase.p.match(/[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu) || [];
    const words = readings.map(p => ({ p, syllables: syllables(p) }));
    return words.reduce((n, word) => n + word.syllables.length, 0) === [...phrase.k].length
      ? words : [{ p: phrase.p, syllables: syllables(phrase.p) }];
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
  async function showAssessment(phrase, heard, clip, signal){
    if (signal.aborted) return;
    const status = $("pr-card-status"), result = $("pr-assessment");
    const text = (heard.text || "").replace(/<unk>/g, "").trim(), raw = hanOf(text);
    const recognized = numVariants(text).map(hanOf).find(han => han === phrase.k) || raw;
    if (!recognized) {
      status.textContent = text ? `Распознано «${text}». Ожидалась фраза на китайском.` : "Фраза не распознана. Попробуй произнести её ещё раз.";
      return;
    }
    const lib = await loadPinyin();
    if (signal.aborted) return;
    const comparison = pronCompare(phrase.k, recognized, lib, "strict");
    const words = wordParts(phrase), expected = words.flatMap(word => word.syllables);
    const contours = raw === recognized ? toneContours(clip, heard, recognized) : [];
    let offset = 0, matched = 0, assessed = 0, uncertain = 0;
    const cards = words.map(word => {
      const n = words.length === 1 ? comparison.syl.length : word.syllables.length;
      const units = comparison.syl.slice(offset, offset + n);
      const extra = comparison.extra.some(x => x.at > offset && x.at < offset + n);
      const exact = !extra && units.every(o => o.h === o.gotH);
      if (exact) matched++;
      let wordUncertain = false;
      const tones = units.flatMap((unit, j) => {
        if (unit.h !== unit.gotH) return [];
        const k = offset + j, syl = expected[k];
        if (!syl?.tone) return [];
        const contour = contours[unit.gotIndex];
        if (!contour) { uncertain++; wordUncertain = true; return []; }
        assessed++;
        // Two third tones in sequence: the first can rise. A half-third can fall or stay low.
        const tone = syl.tone === 3 && expected[k + 1]?.tone === 3 ? 2 : syl.tone;
        const wrong = tone === 1 && (contour === "вверх" || contour === "вниз")
          || tone === 2 && contour === "вниз" || tone === 4 && contour === "вверх";
        return [{ syl: syl.syl, tone, contour, wrong }];
      });
      offset += n;
      const wrongTone = tones.some(t => t.wrong);
      const hint = exact ? wrongTone ? "Проверь тон" : "Слово совпало"
        : units.some(o => !o.gotH) ? "Слово не распознано полностью" : "Слово распознано иначе";
      return `<li class="pr-word" data-result="${exact && !wrongTone ? "correct" : "incorrect"}">
        <b class="han" lang="zh-CN">${esc(units.map(o => o.h).join(""))}</b><span>${esc(word.p)}</span>
        <small>${hint}</small>${tones.map(t => `<small class="pr-tone">${esc(t.syl)} · ${t.tone}-й тон · контур ${t.contour}</small>`).join("")}
        ${clip && wordUncertain ? '<small class="pr-tone">Тон неясен</small>' : ""}</li>`;
    });
    const extra = comparison.extra.map(x => x.h).join("");
    result.innerHTML = `<h3 class="pr-answer-title">Что услышал тренажёр</h3><p class="pr-heard">Распознано <b class="han" lang="zh-CN">${esc(text)}</b></p>
      <p class="pr-pinyin">${matched} из ${words.length} слов совпали${extra ? ` · лишнее: ${esc(extra)}` : ""}</p>
      <ul class="pr-words" aria-label="Проверка по словам">${cards.join("")}</ul>
      <p class="pr-instruction">${assessed
        ? `Тоны оценены приблизительно по высоте голоса.${uncertain ? " Часть слогов оценить не удалось." : ""}`
        : "Тоны по этой попытке оценить не удалось."}</p>`;
    result.hidden = false;
    $("pr-answer").classList.add("pr-has-assessment");
    status.textContent = "";
    result.focus({ preventScroll: true });
    result.scrollIntoView({ block: "nearest" });
  }
  async function renderWriting(character, levelIndex){
    const item = IT[character], card = $("pr-card");
    $("pr-exercise").innerHTML = `<div class="pr-writing-layout"><div><p class="pr-prompt">${esc(item.m)}</p><p class="pr-pinyin">${esc(item.p)}</p>
      <p class="pr-instruction">Напиши иероглиф в клетке.<br>Можно пальцем или мышью.</p>${button("pr-strokes", "Показать знак", "link")}</div>
      <div><div class="pr-writing" id="pr-writing" aria-label="Поле для написания знака"></div>${button("pr-clear", `${icon("redo")} Очистить`, "link")}</div></div>
      <div class="pr-actions">
        ${button("pr-skip", "Повторить позже")}${button("pr-written", `Дальше ${icon("next")}`, "primary")}</div>`;
    const target = $("pr-writing"), show = $("pr-strokes"), next = $("pr-written"), status = $("pr-card-status");
    show.disabled = next.disabled = $("pr-clear").disabled = true;
    $("pr-skip").onclick = () => advance(false, false);
    status.textContent = "Загружаю прописи…";
    try {
      await loadStrokes(levelIndex);
      if (!card.isConnected) return;
      if (!STROKES[character] || !window.HanziWriter) throw new Error("strokes");
      const size = Math.floor(target.clientWidth);
      writer = HanziWriter.create(target, character, writerOptions(size, "memory"));
      const activeWriter = writer;
      writingResize = new ResizeObserver(() => {
        if (writer === activeWriter && target.isConnected) {
          const width = Math.floor(target.clientWidth);
          activeWriter.updateDimensions({ width, height: width });
        }
      });
      writingResize.observe(target);
      let usedHint = false;
      show.disabled = false;
      status.textContent = "Пиши в клетке пальцем или мышью.";
      const quiz = () => writer.quiz({
        leniency: 1.15,
        showHintAfterMisses: 2,
        onMistake: () => { status.textContent = "Проверь черту или её направление."; },
        onComplete: result => {
          const ok = !usedHint && result.totalMistakes === 0;
          status.textContent = ok ? "Знак написан по памяти." : "Готово. Этот знак можно повторить ещё раз.";
          show.disabled = true;
          next.disabled = false;
          next.onclick = () => advance(ok);
          focus("pr-written");
        },
      });
      quiz();
      $("pr-clear").disabled = false;
      $("pr-clear").onclick = () => {
        writer.cancelQuiz();
        next.disabled = true;
        show.disabled = false;
        status.textContent = "Пиши в клетке пальцем или мышью.";
        quiz();
      };
      show.onclick = () => {
        usedHint = true;
        show.disabled = true;
        writer.cancelQuiz();
        const active = writer;
        active.animateCharacter({ onComplete: () => {
          if (!card.isConnected || writer !== active) return;
          status.textContent = "Теперь напиши знак сам.";
          show.disabled = false;
          quiz();
        } });
      };
    } catch (error) {
      if (card.isConnected) status.textContent = "Прописи не загрузились. Можно пропустить знак и вернуться позже.";
    }
  }
  function renderSummary(){
    const { counts, current, hardOnly, personal, quiz } = session;
    const totals = id => quiz.filter(task => task.id === id).length;
    const row = (id, title) => totals(id) ? `<li><span>${title}</span><b>${counts[id]} / ${totals(id)}</b></li>` : "";
    box().innerHTML = `<div class="pr-session pr-enter">
      ${intro(personal ? "Мои фразы" : `HSK ${current.course.level} · Урок ${current.lesson.number}`, "Тренировка завершена",
        counts.redo ? `На повторение — ${counts.redo} ${plural(counts.redo, "задание", "задания", "заданий")}.` : "Все задания пройдены.")}
      <article class="pr-panel pr-summary">
        <ul>${row("listen", "Выбрал верный перевод")}${row("speak", "Вспомнил фразу")}${row("write", "Написал по памяти")}</ul>
        <div class="pr-actions">${button("pr-summary-repeat", "Ещё раз")}
          ${button("pr-summary-done", "Готово", "primary")}</div>
      </article></div>`;
    $("pr-summary-done").onclick = render;
    $("pr-summary-repeat").onclick = async () => {
      if (personal) { openPersonal(quiz.map(task => task.value)); return; }
      const loading = render(), id = renderId;
      await loading;
      if (id === renderId && $("pr-start")) start(current, hardOnly);
    };
    top(); focus("pr-title");
  }

  return { hasLink, leave, render, openPersonal, topic: number => lessonTopics[number - 1] };
})();
