const personalPhrases = (() => {
  const clean = value => String(value ?? "").trim().replace(/\s+/gu, " ");
  const keyOf = id => "personal:" + id;

  function toCard(row){
    return { ...row, k: keyOf(row.id) };
  }

  async function list(){
    return (await idbDo("readonly", bucket => bucket.getAll(), "phrases")).map(toCard);
  }

  function forLesson(rows, { lv, g }){
    return rows.filter(row => row.lv === META.levels[lv].id && row.g === g);
  }

  async function save(form, loc, original){
    const lines = form.elements.chinese.value.split(/\r?\n/).map(clean).filter(Boolean);
    if (!original && lines.length > 1) {
      if (lines.some(line => !hanOf(line))) throw new Error("Каждая строка должна содержать китайскую фразу.");
      if (form.elements.translation.value.trim() || form.elements.pinyin.value.trim()) {
        throw new Error("При добавлении нескольких строк оставь перевод и пиньинь пустыми. Их можно исправить после сохранения.");
      }
      const lib = await loadPinyin().catch(() => { throw new Error("Пиньинь не загрузился. Повтори попытку."); });
      const rows = [...new Set(lines)].map(z => ({
        id: crypto.randomUUID(), lv: META.levels[loc.lv].id, g: loc.g, z, p: autoPinyin(z, lib), r: "",
      }));
      await idbDo("readwrite", bucket => { rows.forEach(row => bucket.add(row)); }, "phrases");
      return rows.map(toCard);
    }
    const z = clean(form.elements.chinese.value);
    const r = clean(form.elements.translation.value);
    if (!hanOf(z)) throw new Error("Добавь фразу с китайскими иероглифами.");
    let p = clean(form.elements.pinyin.value);
    if (!p) {
      try { p = autoPinyin(z, await loadPinyin()); }
      catch { throw new Error("Пиньинь не загрузился. Введи его вручную или повтори попытку."); }
    }
    const row = {
      id: original?.id || crypto.randomUUID(),
      lv: original?.lv ?? META.levels[loc.lv].id, g: original?.g ?? loc.g,
      z, r, p,
    };
    await idbDo("readwrite", bucket => bucket.put(row), "phrases");
    if (original && hanOf(original.z) !== hanOf(z)) {
      delete srs[keyOf(row.id)]; delete hard[keyOf(row.id)];
      store.set("-srs", srs); store.set("-hard", hard);
    }
    return [toCard(row)];
  }

  function start(rows){
    if (!rows.length) return;
    if (section !== "today") document.querySelector('#bnav [data-s="today"]').click();
    guidedPractice.openPersonal(rows);
  }

  function open(loc, add = false){
    const dialog = $("personal-dialog");
    if (dialog.open) return;
    let version = 0;
    const label = row => esc(lessonShort(META.levels.findIndex(level => level.id === row.lv), row.g));
    const showList = async () => {
      const current = ++version;
      dialog.innerHTML = `<div class="personal-head"><h2 id="personal-title" tabindex="-1">Мои фразы</h2>
        <button type="button" class="pr-btn personal-close">Закрыть</button></div>
        <div class="personal-actions"><button type="button" class="pr-btn pr-primary" id="personal-add">+ Фраза</button>
        <button type="button" class="pr-btn" id="personal-train" disabled>Тренировать</button></div>
        <label for="personal-search">Поиск по фразам</label>
        <input id="personal-search" type="search" placeholder="Китайский, перевод или пиньинь" autocomplete="off">
        <p id="personal-message" role="status">Загружаю фразы…</p><ul id="personal-list"></ul>`;
      dialog.querySelector(".personal-close").onclick = () => dialog.close();
      $("personal-add").onclick = () => showForm();
      $("personal-title").focus();
      try {
        const rows = await list();
        if (version !== current || !dialog.open) return;
        const here = forLesson(rows, loc);
        const hereIds = new Set(here.map(row => row.id));
        const ordered = [...here, ...rows.filter(row => !hereIds.has(row.id))];
        $("personal-search").oninput = draw;
        draw();
        function draw(){
          const q = clean($("personal-search").value).toLowerCase();
          const visible = ordered.filter(row => [row.z, row.p, row.r].some(value => value.toLowerCase().includes(q)));
          $("personal-message").textContent = visible.length ? "" : q ? "Совпадений нет." : "Добавь первую фразу из учебника.";
          $("personal-train").disabled = !visible.length;
          $("personal-train").onclick = () => { dialog.close(); start(visible.slice(0, 7)); };
          $("personal-list").innerHTML = visible.map(row => `<li><div><small>${label(row)}</small>
            <b lang="zh-CN" class="han">${esc(row.z)}</b><span>${esc(row.p)}</span><span>${esc(row.r)}</span></div>
            <div class="personal-actions"><button class="pr-btn personal-say" type="button">Слушать</button>
            <button class="pr-btn personal-edit" type="button">Править</button></div></li>`).join("");
          $("personal-list").querySelectorAll("li").forEach((item, index) => {
            item.querySelector(".personal-say").onclick = () => say(visible[index].z);
            item.querySelector(".personal-edit").onclick = () => showForm(visible[index]);
          });
        }
      } catch {
        if (version === current && dialog.open) $("personal-message").textContent = "Не удалось открыть хранилище фраз.";
      }
    };
    function showForm(row){
      version++;
      dialog.innerHTML = `<div class="personal-head"><h2 id="personal-title">${row ? "Править фразу" : "Фраза из учебника"}</h2>
        <button type="button" class="pr-btn" id="personal-back">К списку</button></div>
        <p>${row ? label(row) : esc(lessonShort(loc.lv, loc.g))}</p>
        <form id="personal-form">
          <label for="personal-chinese">Китайский текст ${row ? "" : "<small>Можно по фразе на строку</small>"}</label>
          <textarea id="personal-chinese" name="chinese" lang="zh-CN" rows="2" required maxlength="250">${esc(row?.z || "")}</textarea>
          <label for="personal-translation">Перевод</label>
          <input id="personal-translation" name="translation" maxlength="400" value="${esc(row?.r || "")}">
          <label for="personal-pinyin">Пиньинь <small>Пустое поле заполнится автоматически</small></label>
          <input id="personal-pinyin" name="pinyin" maxlength="400" value="${esc(row?.p || "")}">
          <p id="personal-message" role="status"></p>
          <div class="personal-actions"><button class="pr-btn pr-primary" type="submit" value="train">Сохранить и тренировать</button>
          <button class="pr-btn" type="submit" value="save">Сохранить</button>
          <button class="pr-btn" id="personal-cancel" type="button">Отмена</button></div>
        </form>`;
      $("personal-back").onclick = showList;
      $("personal-cancel").onclick = () => dialog.close();
      const form = $("personal-form");
      $("personal-chinese").focus();
      form.onsubmit = async event => {
        event.preventDefault();
        const controls = [...form.querySelectorAll("button[type=submit]")];
        if (controls[0].disabled) return;
        controls.forEach(button => button.disabled = true);
        const status = $("personal-message");
        try {
          const saved = await save(form, loc, row);
          renderDue();
          if (!form.isConnected || !dialog.open) return;
          if (event.submitter?.value === "train") { dialog.close(); start(saved); }
          else showList();
        } catch (error) {
          status.textContent = error instanceof Error ? error.message : "Не удалось сохранить фразу.";
        } finally {
          controls.forEach(button => button.disabled = false);
        }
      };
    }
    dialog.onclose = () => { version++; cancelSay(); };
    dialog.showModal();
    if (add) showForm(); else showList();
  }

  const backupFields = {
    "-done": value => value === "done" || value === "clean",
    "-srs": schedule, "-csrs": schedule, "-ssrs": schedule, "-bsrs": schedule,
    "-hard": value => Number.isInteger(value) && value >= 1 && value <= 3,
    "-peek": value => Number.isInteger(value) && value >= 1,
    "-practice-write": value => value === true,
  };
  function schedule(value){
    return value && Number.isInteger(value.n) && value.n >= 0 && value.n <= SRS_DAYS.length
      && Number.isInteger(value.d) && value.d > 0;
  }
  function validRow(row){
    if (!row || typeof row.id !== "string" || !/^[\w-]{1,80}$/.test(row.id)) return false;
    const levelIndex = META.levels.findIndex(level => level.id === row.lv);
    return levelIndex >= 0 && Number.isInteger(row.g) && pGroups(levelIndex)[row.g]
      && typeof row.z === "string" && row.z.length <= 2000 && hanOf(row.z)
      && typeof row.p === "string" && row.p.length <= 2000 && typeof row.r === "string" && row.r.length <= 2000;
  }
  function bindBackup(){
    const out = $("study-export"), input = $("study-file"), incoming = $("study-import"), status = $("study-status");
    out.onclick = async () => {
      out.disabled = true;
      try {
        const phrases = (await list()).map(({ k, ...row }) => row);
        const progress = Object.fromEntries(Object.keys(backupFields).map(key => [key, store.get(key, {})]));
        const payload = { kind: "hsk-trainer-progress", version: 1, phrases, progress, lesson: reach };
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
        a.download = "hsk-progress-" + new Date().toISOString().slice(0, 10) + ".json";
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        status.textContent = "Копия сохранена в загрузках.";
      } catch {
        status.textContent = "Не удалось создать копию.";
      } finally { out.disabled = false; }
    };
    incoming.onclick = () => input.click();
    input.onchange = async () => {
      const file = input.files[0];
      input.value = "";
      if (!file) return;
      incoming.disabled = out.disabled = true;
      let savedPhrases = false;
      try {
        if (file.size > 10 * 1024 * 1024) throw new Error("Выбери файл копии размером до 10 МБ.");
        const data = JSON.parse(await file.text());
        if (data?.version !== 1 || data.kind !== "hsk-trainer-progress"
          || !Array.isArray(data.phrases) || !data.phrases.every(validRow) || !data.progress) {
          throw new Error("Это не файл копии прогресса HSK Trainer.");
        }
        await idbDo("readwrite", bucket => {
          const keys = bucket.getAllKeys();
          keys.onsuccess = () => {
            const present = new Set(keys.result);
            for (const { id, lv, g, z, p, r } of data.phrases) {
              if (present.has(id)) continue;
              present.add(id);
              bucket.add({ id, lv, g, z, p, r });
            }
          };
        }, "phrases");
        savedPhrases = true;
        for (const [field, validate] of Object.entries(backupFields)) {
          const raw = data.progress[field];
          if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
          const entries = Object.entries(raw).filter(([id, value]) => !["__proto__", "constructor", "prototype"].includes(id) && validate(value));
          const value = { ...Object.fromEntries(entries), ...store.get(field, {}) };
          localStorage.setItem(KEY + field, JSON.stringify(value));
        }
        const lesson = data.lesson;
        if (!reach && Number.isInteger(lesson?.lv) && Number.isInteger(lesson.g) && META.levels[lesson.lv] && pGroups(lesson.lv)[lesson.g]) {
          localStorage.setItem(KEY + "-reach", JSON.stringify({ lv: lesson.lv, g: lesson.g }));
        }
        location.reload();
      } catch (error) {
        status.textContent = savedPhrases ? "Фразы добавлены. Восстановление истории прервалось, попробуй ещё раз."
          : error instanceof SyntaxError ? "Не удалось прочитать файл копии."
          : error instanceof Error ? error.message : "Не удалось восстановить копию.";
      } finally { incoming.disabled = out.disabled = false; }
    };
  }

  return { list, forLesson, open, bindBackup };
})();
