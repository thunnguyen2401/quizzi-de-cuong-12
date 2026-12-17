(() => {
  const DATA = window.QUIZ_DATA;
  if (!DATA) {
    document.body.innerHTML = "<h2 style='padding:40px;color:#fff'>Không tải được dữ liệu câu hỏi (data/questions.js).</h2>";
    return;
  }

  const STORAGE_KEY = "quizizz_decuong12_v1";
  const LABELS = ["A", "B", "C", "D"];

  // ==================== STATE ====================
  let persisted = loadPersisted();
  let soundEnabled = persisted.sound !== false;
  let currentSubjectId = "all"; // subject id or "all"

  let session = {
    title: "",
    questions: [],
    index: 0,
    answers: {}, // idx -> { correct: bool, partial?: number, userVal: any, points: number }
    score: 0,
    streak: 0,
    maxStreak: 0,
    timerEnabled: true,
    startTime: 0,
    qStartTime: 0,
    timerInterval: null,
    shuffleOpt: false,
  };

  // ==================== DOM REFS ====================
  const views = {
    home: document.getElementById("view-home"),
    config: document.getElementById("view-config"),
    quiz: document.getElementById("view-quiz"),
    result: document.getElementById("view-result"),
    study: document.getElementById("view-study"),
  };

  const elSound = document.getElementById("btn-sound");
  const elWrongBankBtn = document.getElementById("btn-wrong-bank");
  const elWrongBankCount = document.getElementById("wrong-bank-count");

  // ==================== PERSISTENCE ====================
  function loadPersisted() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}") || {};
    } catch {
      return {};
    }
  }
  function savePersisted() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted));
    } catch {}
  }
  function getWrongIds() {
    return Array.isArray(persisted.wrongIds) ? persisted.wrongIds : [];
  }
  function recordQuestionResult(qId, isCorrect) {
    const set = new Set(getWrongIds());
    if (isCorrect) set.delete(qId);
    else set.add(qId);
    persisted.wrongIds = Array.from(set);
    savePersisted();
    updateWrongBankUI();
  }
  function saveBestScore(subjectKey, pct, score) {
    persisted.best = persisted.best || {};
    const prev = persisted.best[subjectKey];
    if (!prev || pct > prev.pct || (pct === prev.pct && score > prev.score)) {
      persisted.best[subjectKey] = { pct, score };
      savePersisted();
    }
  }
  function updateWrongBankUI() {
    const n = getWrongIds().length;
    elWrongBankCount.textContent = n;
    elWrongBankBtn.classList.toggle("hidden", n === 0);
  }

  // ==================== SOUND (Web Audio API) ====================
  let audioCtx = null;
  function playTone(type) {
    if (!soundEnabled) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      if (type === "ok") {
        osc.type = "triangle";
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.setValueAtTime(659.25, now + 0.08);
        osc.frequency.setValueAtTime(783.99, now + 0.16);
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
        osc.start(now);
        osc.stop(now + 0.35);
      } else if (type === "bad") {
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.linearRampToValueAtTime(140, now + 0.22);
        gain.gain.setValueAtTime(0.1, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
        osc.start(now);
        osc.stop(now + 0.26);
      } else if (type === "win") {
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
          const o = audioCtx.createOscillator();
          const g = audioCtx.createGain();
          o.type = "triangle";
          o.connect(g);
          g.connect(audioCtx.destination);
          o.frequency.setValueAtTime(freq, now + i * 0.09);
          g.gain.setValueAtTime(0.12, now + i * 0.09);
          g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.3);
          o.start(now + i * 0.09);
          o.stop(now + i * 0.09 + 0.31);
        });
      }
    } catch {}
  }

  // ==================== HELPERS ====================
  function showView(name) {
    Object.entries(views).forEach(([k, el]) => el.classList.toggle("active", k === name));
    if (name !== "quiz" && session.timerInterval) {
      clearInterval(session.timerInterval);
      session.timerInterval = null;
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getAllQuestions() {
    return DATA.subjects.flatMap((s) =>
      s.questions.map((q) => ({ ...q, subjectId: s.id, subjectName: s.shortName }))
    );
  }

  function getSubject(id) {
    return DATA.subjects.find((s) => s.id === id);
  }

  function renderTableHTML(tbl) {
    if (!tbl) return "";
    let html = "";
    if (tbl.title) html += `<div class="tbl-title">${escapeHtml(tbl.title)}</div>`;
    if (tbl.unit) html += `<div class="tbl-unit">${escapeHtml(tbl.unit)}</div>`;
    html += `<table class="data-table"><thead><tr>`;
    (tbl.headers || []).forEach((h) => {
      html += `<th>${escapeHtml(h)}</th>`;
    });
    html += `</tr></thead><tbody>`;
    (tbl.rows || []).forEach((row) => {
      html += `<tr>`;
      row.forEach((cell) => {
        html += `<td>${escapeHtml(cell)}</td>`;
      });
      html += `</tr>`;
    });
    html += `</tbody></table>`;
    if (tbl.source) html += `<div class="tbl-source">${escapeHtml(tbl.source)}</div>`;
    return html;
  }

  function showToast(text, isOk) {
    const toast = document.getElementById("score-toast");
    toast.textContent = text;
    toast.className = `score-toast ${isOk ? "ok" : "bad"}`;
    // Force reflow to restart animation
    void toast.offsetWidth;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => toast.classList.add("hidden"), 950);
  }

  // Smart short-answer comparator (handles Vietnamese decimal commas, units, prefixes like "x = 2,5", etc.)
  function normalizeShort(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/,/g, ".")
      .replace(/\s+/g, " ")
      .trim();
  }
  function extractNumbers(s) {
    const norm = String(s || "").replace(/\s+(?=\d{3}\b)/g, "").replace(/,/g, ".");
    const matches = norm.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi);
    return matches ? matches.map(Number).filter((n) => !Number.isNaN(n)) : [];
  }
  function checkShortAnswer(userRaw, expectedRaw) {
    const u = normalizeShort(userRaw);
    const e = normalizeShort(expectedRaw);
    if (!u) return false;
    if (u === e) return true;
    // Strip parentheses/units/variable prefix from expected
    const eClean = e.replace(/\([^)]*\)/g, "").replace(/^[a-z0-9₁₂₃]+\s*=\s*/i, "").trim();
    const uClean = u.replace(/^[a-z0-9₁₂₃]+\s*=\s*/i, "").trim();
    if (uClean === eClean) return true;

    const uNums = extractNumbers(uClean);
    const eNums = extractNumbers(eClean);
    if (uNums.length > 0 && eNums.length > 0) {
      // Match primary numeric value within tiny floating tolerance
      const target = eNums[eNums.length - 1];
      const targetFirst = eNums[0];
      const uVal = uNums[0];
      if (Math.abs(uVal - target) <= Math.max(0.015, Math.abs(target) * 0.005)) return true;
      if (Math.abs(uVal - targetFirst) <= Math.max(0.015, Math.abs(targetFirst) * 0.005)) return true;
      // Special scientific notation like 230000 vs 2.3*10^5
      if (e.includes("2.3.10") && Math.abs(uVal - 230000) < 1) return true;
    }
    return false;
  }

  // ==================== HOME VIEW ====================
  function renderHome() {
    const grid = document.getElementById("subject-grid");
    grid.innerHTML = "";
    DATA.subjects.forEach((s) => {
      const mcq = s.questions.filter((q) => q.type === "mcq").length;
      const tf = s.questions.filter((q) => q.type === "tf").length;
      const sh = s.questions.filter((q) => q.type === "short").length;
      const imgs = s.questions.filter((q) => q.image).length;
      const best = persisted.best && persisted.best[s.id];

      const card = document.createElement("div");
      card.className = "subject-card";
      card.style.setProperty("--card-grad", s.gradient);
      card.innerHTML = `
        <div class="subject-top">
          <div class="subject-icon">${s.icon}</div>
          <span class="subject-count">${s.questions.length} câu</span>
        </div>
        <h3>${escapeHtml(s.name)}</h3>
        <p>${escapeHtml(s.description)}</p>
        <div class="subject-tags">
          ${mcq ? `<span class="mini-tag">TN: ${mcq}</span>` : ""}
          ${tf ? `<span class="mini-tag">Đ/S: ${tf}</span>` : ""}
          ${sh ? `<span class="mini-tag">TLN: ${sh}</span>` : ""}
          ${imgs ? `<span class="mini-tag">🖼️ ${imgs} hình</span>` : ""}
        </div>
        ${best ? `<div class="subject-best">🏆 Kỷ lục: ${best.pct}% (${best.score} điểm)</div>` : ""}
      `;
      card.addEventListener("click", () => openConfig(s.id));
      grid.appendChild(card);
    });
    updateWrongBankUI();
  }

  // ==================== CONFIG VIEW ====================
  function openConfig(subjectId) {
    currentSubjectId = subjectId;
    const isAll = subjectId === "all";
    const subj = isAll ? null : getSubject(subjectId);

    const badge = document.getElementById("config-subject-badge");
    badge.textContent = isAll ? `📚 Tổng hợp ${DATA.subjects.length} môn` : `${subj.icon} ${subj.name}`;
    badge.style.background = isAll ? "linear-gradient(135deg,#9333ea,#ec4899)" : subj.gradient;

    document.getElementById("config-title").textContent = isAll
      ? `Thi Tổng Hợp Đề Cương ${DATA.subjects.length} Môn`
      : `Ôn Tập ${subj.name}`;
    document.getElementById("config-desc").textContent = isAll
      ? `Trộn toàn bộ ${DATA.totalQuestions} câu hỏi từ Hóa học, Lịch sử, Vật lí, Địa lí, Sinh học và Tiếng Anh.`
      : subj.description;

    const secSelect = document.getElementById("filter-section");
    secSelect.innerHTML = `<option value="all">Tất cả các phần / chương</option>`;
    if (isAll) {
      DATA.subjects.forEach((s) => {
        const opt = document.createElement("option");
        opt.value = `subj:${s.id}`;
        opt.textContent = `${s.icon} ${s.name} (${s.questions.length} câu)`;
        secSelect.appendChild(opt);
      });
    } else {
      subj.sections.forEach((sec) => {
        const cnt = subj.questions.filter((q) => q.section === sec).length;
        if (cnt > 0) {
          const opt = document.createElement("option");
          opt.value = sec;
          opt.textContent = `${sec} (${cnt} câu)`;
          secSelect.appendChild(opt);
        }
      });
    }

    document.querySelectorAll(".type-checkbox").forEach((cb) => {
      cb.checked = true;
    });
    document.getElementById("filter-count").value = "all";
    updateConfigMatchCount();
    showView("config");
  }

  function getSectionFilteredPool() {
    const secVal = document.getElementById("filter-section").value;
    let pool =
      currentSubjectId === "all"
        ? getAllQuestions()
        : getSubject(currentSubjectId).questions.map((q) => ({
            ...q,
            subjectId: currentSubjectId,
            subjectName: getSubject(currentSubjectId).shortName,
          }));

    if (secVal !== "all") {
      if (secVal.startsWith("subj:")) {
        const sid = secVal.slice(5);
        pool = pool.filter((q) => q.subjectId === sid);
      } else {
        pool = pool.filter((q) => q.section === secVal);
      }
    }
    return pool;
  }

  function getSelectedTypes() {
    return Array.from(document.querySelectorAll(".type-checkbox:checked")).map((cb) => cb.value);
  }

  function getFilteredConfigQuestions() {
    const pool = getSectionFilteredPool();
    const selectedTypes = new Set(getSelectedTypes());
    if (selectedTypes.size === 0) return [];
    return pool.filter((q) => selectedTypes.has(q.type));
  }

  function updateConfigMatchCount() {
    const secPool = getSectionFilteredPool();
    ["mcq", "tf", "short"].forEach((t) => {
      const cnt = secPool.filter((q) => q.type === t).length;
      const badge = document.querySelector(`.type-cnt[data-type="${t}"]`);
      if (badge) badge.textContent = cnt;
      const pill = badge ? badge.closest(".type-pill") : null;
      if (pill) pill.classList.toggle("is-empty", cnt === 0);
    });
    const pool = getFilteredConfigQuestions();
    document.getElementById("config-match-count").textContent = pool.length;
    document.getElementById("btn-start-quiz").disabled = pool.length === 0;
  }

  // ==================== QUIZ ENGINE ====================
  function startQuiz(questionsPool, title, options = {}) {
    if (!questionsPool.length) return;
    const shuffleQ = options.shuffleQ !== undefined ? options.shuffleQ : document.getElementById("opt-shuffle-q").checked;
    const shuffleOpt = options.shuffleOpt !== undefined ? options.shuffleOpt : document.getElementById("opt-shuffle-opt").checked;
    const timerOn = options.timerOn !== undefined ? options.timerOn : document.getElementById("opt-timer").checked;
    const limit = options.limit || "all";

    let list = shuffleQ ? shuffle(questionsPool) : questionsPool.slice();
    if (limit !== "all") {
      list = list.slice(0, Number(limit));
    }

    // Prepare per-question option shuffling if enabled
    list = list.map((q) => {
      if (q.type === "mcq" && shuffleOpt) {
        const indexed = q.options.map((text, idx) => ({ text, isCorrect: idx === q.correctIndex }));
        const mixed = shuffle(indexed);
        return {
          ...q,
          options: mixed.map((x) => x.text),
          correctIndex: mixed.findIndex((x) => x.isCorrect),
        };
      }
      return { ...q };
    });

    session = {
      title,
      subjectKey: options.subjectKey || currentSubjectId,
      questions: list,
      index: 0,
      answers: {},
      score: 0,
      streak: 0,
      maxStreak: 0,
      timerEnabled: timerOn,
      startTime: Date.now(),
      qStartTime: Date.now(),
      timerInterval: null,
      shuffleOpt,
    };

    document.getElementById("hud-timer-box").classList.toggle("hidden", !timerOn);
    if (timerOn) {
      document.getElementById("hud-timer").textContent = "00:00";
      session.timerInterval = setInterval(() => {
        const elapsed = Math.floor((Date.now() - session.startTime) / 1000);
        document.getElementById("hud-timer").textContent = formatTime(elapsed);
      }, 1000);
    }

    showView("quiz");
    renderQuestion();
  }

  function renderQuestion() {
    const q = session.questions[session.index];
    const total = session.questions.length;
    const answered = session.answers[session.index];
    session.qStartTime = Date.now();

    // HUD
    document.getElementById("hud-progress").textContent = `${session.index + 1} / ${total}`;
    document.getElementById("hud-section").textContent = `${q.subjectName ? q.subjectName + " • " : ""}${q.section || ""}`;
    document.getElementById("hud-score").textContent = session.score;
    document.getElementById("hud-streak").textContent = session.streak;
    document.getElementById("hud-streak-box").classList.toggle("hot", session.streak >= 3);
    document.getElementById("progress-fill").style.width = `${((session.index + 1) / total) * 100}%`;

    // Type badge
    const typeMap = {
      mcq: "Trắc nghiệm (1 đáp án)",
      tf: "Đúng / Sai (4 ý)",
      short: "Trả lời ngắn",
    };
    document.getElementById("q-badge-type").textContent = typeMap[q.type] || q.type;
    document.getElementById("q-num-label").textContent = q.num;

    // Stem / Quote / Source / Image / Table / Note
    document.getElementById("q-stem").textContent = q.stem || "";

    const elQuote = document.getElementById("q-quote");
    if (q.quote) {
      elQuote.textContent = q.quote;
      elQuote.classList.remove("hidden");
    } else elQuote.classList.add("hidden");

    const elSource = document.getElementById("q-source");
    if (q.source) {
      elSource.textContent = q.source;
      elSource.classList.remove("hidden");
    } else elSource.classList.add("hidden");

    const elImgWrap = document.getElementById("q-image-wrap");
    const elImg = document.getElementById("q-image");
    if (q.image) {
      elImg.src = q.image;
      elImgWrap.classList.remove("hidden");
    } else elImgWrap.classList.add("hidden");

    const elTblWrap = document.getElementById("q-table-wrap");
    if (q.table) {
      elTblWrap.innerHTML = renderTableHTML(q.table);
      elTblWrap.classList.remove("hidden");
    } else {
      elTblWrap.innerHTML = "";
      elTblWrap.classList.add("hidden");
    }

    const elNote = document.getElementById("q-note");
    if (q.note) {
      elNote.textContent = q.note;
      elNote.classList.remove("hidden");
    } else elNote.classList.add("hidden");

    // Answer Zone
    const zone = document.getElementById("answer-zone");
    zone.innerHTML = "";

    if (q.type === "mcq") {
      renderMCQZone(zone, q, answered);
      document.getElementById("kbd-hint").textContent = "Phím tắt: 1-4 (hoặc A-D) chọn đáp án • Enter sang câu tiếp";
    } else if (q.type === "tf") {
      renderTFZone(zone, q, answered);
      document.getElementById("kbd-hint").textContent = "Chọn Đúng/Sai cho đủ 4 ý rồi nhấn Chấm điểm";
    } else if (q.type === "short") {
      renderShortZone(zone, q, answered);
      document.getElementById("kbd-hint").textContent = "Nhập đáp số rồi nhấn Enter để kiểm tra";
    }

    // Feedback box
    renderFeedback(q, answered);

    // Nav buttons
    document.getElementById("btn-prev-q").disabled = session.index === 0;
    const btnNext = document.getElementById("btn-next-q");
    btnNext.textContent = session.index === total - 1 ? "🏁 Xem kết quả" : "Câu tiếp →";
  }

  function renderMCQZone(zone, q, answered) {
    const maxLen = Math.max(...q.options.map((o) => o.length));
    const grid = document.createElement("div");
    grid.className = `mcq-grid${maxLen > 95 ? " single-col" : ""}`;

    q.options.forEach((optText, idx) => {
      const btn = document.createElement("button");
      btn.className = "mcq-tile";
      btn.dataset.color = idx % 4;
      btn.innerHTML = `<span class="mcq-letter">${LABELS[idx] || idx + 1}</span><span class="mcq-text">${escapeHtml(optText)}</span>`;

      if (answered) {
        btn.disabled = true;
        if (idx === q.correctIndex) btn.classList.add("is-correct");
        else if (idx === answered.userVal) btn.classList.add("is-wrong");
        else btn.classList.add("is-dim");
      } else {
        btn.addEventListener("click", () => submitMCQ(idx));
      }
      grid.appendChild(btn);
    });
    zone.appendChild(grid);
  }

  function submitMCQ(chosenIdx) {
    if (session.answers[session.index]) return;
    const q = session.questions[session.index];
    const isCorrect = chosenIdx === q.correctIndex;
    const pts = computePoints(isCorrect, 1);

    session.answers[session.index] = { correct: isCorrect, userVal: chosenIdx, points: pts };
    applyScoreAndFeedback(q, isCorrect, pts);
    renderQuestion();
  }

  function renderTFZone(zone, q, answered) {
    const list = document.createElement("div");
    list.className = "tf-list";
    const tempChoice = answered ? answered.userVal : {};

    q.items.forEach((item, idx) => {
      const row = document.createElement("div");
      row.className = "tf-row";
      if (answered) {
        const ok = tempChoice[idx] === item.answer;
        row.classList.add(ok ? "tf-correct" : "tf-wrong");
      }

      const stmt = document.createElement("div");
      stmt.className = "tf-stmt";
      stmt.innerHTML = `<b>${escapeHtml(item.label)}</b> ${escapeHtml(item.text)}${
        answered ? ` <span class="ans-red">→ ${item.answer ? "Đúng" : "Sai"}</span>` : ""
      }`;

      const btns = document.createElement("div");
      btns.className = "tf-btns";

      const bTrue = document.createElement("button");
      bTrue.className = `tf-btn${tempChoice[idx] === true ? " selected-true" : ""}`;
      bTrue.textContent = "Đúng";
      bTrue.disabled = Boolean(answered);

      const bFalse = document.createElement("button");
      bFalse.className = `tf-btn${tempChoice[idx] === false ? " selected-false" : ""}`;
      bFalse.textContent = "Sai";
      bFalse.disabled = Boolean(answered);

      if (!answered) {
        bTrue.addEventListener("click", () => {
          tempChoice[idx] = true;
          bTrue.classList.add("selected-true");
          bFalse.classList.remove("selected-false");
        });
        bFalse.addEventListener("click", () => {
          tempChoice[idx] = false;
          bFalse.classList.add("selected-false");
          bTrue.classList.remove("selected-true");
        });
      }

      btns.append(bTrue, bFalse);
      row.append(stmt, btns);
      list.appendChild(row);
    });

    zone.appendChild(list);

    if (!answered) {
      const wrap = document.createElement("div");
      wrap.className = "tf-submit-wrap";
      const submitBtn = document.createElement("button");
      submitBtn.className = "btn btn-primary";
      submitBtn.textContent = "✔ Chấm điểm 4 ý";
      submitBtn.addEventListener("click", () => {
        const pickedCount = Object.keys(tempChoice).length;
        if (pickedCount < q.items.length) {
          showToast("Hãy chọn Đúng/Sai cho đủ cả 4 ý!", false);
          return;
        }
        let rightCount = 0;
        q.items.forEach((it, i) => {
          if (tempChoice[i] === it.answer) rightCount++;
        });
        // Official THPT 2025 partial scoring ratios
        const ratioMap = { 0: 0, 1: 0.1, 2: 0.25, 3: 0.5, 4: 1.0 };
        const ratio = ratioMap[rightCount] || 0;
        const isFullCorrect = rightCount === q.items.length;
        const pts = computePoints(rightCount > 0, ratio);

        session.answers[session.index] = {
          correct: isFullCorrect,
          rightCount,
          totalItems: q.items.length,
          userVal: { ...tempChoice },
          points: pts,
        };
        applyScoreAndFeedback(q, isFullCorrect, pts, `Đúng ${rightCount}/${q.items.length} ý`);
        renderQuestion();
      });
      wrap.appendChild(submitBtn);
      zone.appendChild(wrap);
    }
  }

  function renderShortZone(zone, q, answered) {
    const box = document.createElement("div");
    box.className = "short-box";

    const input = document.createElement("input");
    input.type = "text";
    input.className = "short-input";
    input.placeholder = "Nhập đáp số (ví dụ: 0,24 hoặc 21,7)...";
    if (answered) {
      input.value = answered.userVal || "";
      input.disabled = true;
    }

    const btnCheck = document.createElement("button");
    btnCheck.className = "btn btn-primary";
    btnCheck.textContent = "✔ Kiểm tra";
    btnCheck.disabled = Boolean(answered);

    const btnReveal = document.createElement("button");
    btnReveal.className = "btn btn-ghost";
    btnReveal.textContent = "👁 Xem đáp án";
    btnReveal.disabled = Boolean(answered);

    const doSubmit = (revealOnly = false) => {
      if (session.answers[session.index]) return;
      const val = revealOnly ? "" : input.value.trim();
      const isCorrect = !revealOnly && checkShortAnswer(val, q.answer);
      const pts = computePoints(isCorrect, 1);
      session.answers[session.index] = { correct: isCorrect, userVal: val || "(Xem đáp án)", points: pts };
      applyScoreAndFeedback(q, isCorrect, pts);
      renderQuestion();
    };

    btnCheck.addEventListener("click", () => {
      if (!input.value.trim()) {
        input.focus();
        return;
      }
      doSubmit(false);
    });
    btnReveal.addEventListener("click", () => doSubmit(true));
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !answered) {
        e.preventDefault();
        if (input.value.trim()) doSubmit(false);
      }
    });

    box.append(input, btnCheck, btnReveal);
    zone.appendChild(box);
    if (!answered) setTimeout(() => input.focus(), 40);
  }

  function computePoints(isPositive, ratio = 1) {
    if (!isPositive || ratio <= 0) return 0;
    const base = 600;
    let speedBonus = 0;
    if (session.timerEnabled) {
      const sec = (Date.now() - session.qStartTime) / 1000;
      speedBonus = Math.max(0, Math.round(400 * Math.max(0, 1 - sec / 30)));
    } else {
      speedBonus = 200;
    }
    const streakBonus = Math.min(session.streak, 10) * 50;
    return Math.round((base + speedBonus + streakBonus) * ratio);
  }

  function applyScoreAndFeedback(q, isCorrect, pts, customMsg) {
    if (isCorrect) {
      session.streak++;
      if (session.streak > session.maxStreak) session.maxStreak = session.streak;
      session.score += pts;
      playTone("ok");
      showToast(customMsg ? `${customMsg} • +${pts} điểm` : `Chính xác! +${pts} điểm 🔥`, true);
    } else {
      session.streak = 0;
      if (pts > 0) session.score += pts;
      playTone("bad");
      showToast(customMsg ? `${customMsg} • +${pts} điểm` : "Chưa chính xác! Xem đáp án nhé", false);
    }
    recordQuestionResult(q.id, isCorrect);
  }

  function renderFeedback(q, answered) {
    const box = document.getElementById("feedback-box");
    if (!answered) {
      box.classList.add("hidden");
      return;
    }
    box.classList.remove("hidden", "ok", "bad");
    box.classList.add(answered.correct ? "ok" : "bad");

    const title = document.getElementById("feedback-title");
    const ptsEl = document.getElementById("feedback-points");
    const solEl = document.getElementById("feedback-solution");

    if (q.type === "tf") {
      title.textContent = answered.correct
        ? `🎉 Tuyệt vời! Đúng cả ${answered.totalItems}/${answered.totalItems} ý`
        : `📊 Đúng ${answered.rightCount}/${answered.totalItems} ý`;
    } else {
      title.textContent = answered.correct ? "✅ Chính xác!" : "❌ Chưa chính xác!";
    }
    ptsEl.textContent = answered.points > 0 ? `+${answered.points} điểm` : "+0 điểm";

    if (q.type === "short") {
      solEl.innerHTML = `<b>Đáp án chuẩn:</b> <span class="ans-red">${escapeHtml(q.answer)}</span>\n${escapeHtml(q.solution || "")}`;
    } else if (q.type === "mcq") {
      const corrText = `${LABELS[q.correctIndex]}. ${q.options[q.correctIndex]}`;
      solEl.innerHTML = `<b>Đáp án đúng:</b> <span class="ans-red">${escapeHtml(corrText)}</span>${
        q.solution ? `\n<b>Lời giải:</b> ${escapeHtml(q.solution)}` : ""
      }`;
    } else {
      solEl.textContent = "Đáp án đúng của từng ý đã được đánh dấu màu đỏ ở trên.";
    }
  }

  // ==================== NAVIGATOR MODAL ====================
  function openNavModal() {
    const grid = document.getElementById("nav-grid");
    grid.innerHTML = "";
    session.questions.forEach((_, idx) => {
      const btn = document.createElement("button");
      btn.className = "nav-cell";
      btn.textContent = idx + 1;
      const ans = session.answers[idx];
      if (idx === session.index) btn.classList.add("current");
      if (ans) btn.classList.add(ans.correct ? "correct" : "wrong");
      btn.addEventListener("click", () => {
        session.index = idx;
        closeNavModal();
        renderQuestion();
      });
      grid.appendChild(btn);
    });
    document.getElementById("nav-modal").classList.remove("hidden");
  }
  function closeNavModal() {
    document.getElementById("nav-modal").classList.add("hidden");
  }

  // ==================== RESULTS VIEW ====================
  function finishQuiz() {
    if (session.timerInterval) {
      clearInterval(session.timerInterval);
      session.timerInterval = null;
    }
    const total = session.questions.length;
    let correctCount = 0;
    const wrongQuestions = [];

    session.questions.forEach((q, idx) => {
      const ans = session.answers[idx];
      if (ans && ans.correct) correctCount++;
      else wrongQuestions.push(q);
    });

    const pct = total ? Math.round((correctCount / total) * 100) : 0;
    const elapsed = Math.floor((Date.now() - session.startTime) / 1000);

    saveBestScore(session.subjectKey, pct, session.score);

    document.getElementById("res-accuracy").textContent = `${pct}%`;
    document.getElementById("res-correct").textContent = `${correctCount}/${total}`;
    document.getElementById("res-score").textContent = session.score;
    document.getElementById("res-streak").textContent = session.maxStreak;
    document.getElementById("res-time").textContent = formatTime(elapsed);

    const emojiEl = document.getElementById("result-emoji");
    const titleEl = document.getElementById("result-title");
    if (pct >= 85) {
      emojiEl.textContent = "🏆";
      titleEl.textContent = "Xuất sắc đỉnh cao!";
      playTone("win");
      launchConfetti();
    } else if (pct >= 60) {
      emojiEl.textContent = "🔥";
      titleEl.textContent = "Làm rất tốt!";
      playTone("ok");
    } else {
      emojiEl.textContent = "💪";
      titleEl.textContent = "Cố gắng thêm nhé!";
    }
    document.getElementById("result-subtitle").textContent = session.title;

    const btnRetryWrong = document.getElementById("btn-retry-wrong");
    if (wrongQuestions.length > 0) {
      btnRetryWrong.classList.remove("hidden");
      btnRetryWrong.textContent = `🎯 Làm Lại ${wrongQuestions.length} Câu Sai`;
      btnRetryWrong.onclick = () =>
        startQuiz(wrongQuestions, `Ôn lại câu sai — ${session.title}`, {
          shuffleQ: true,
          limit: "all",
          subjectKey: session.subjectKey,
        });
    } else {
      btnRetryWrong.classList.add("hidden");
    }

    renderReviewList("all");
    document.querySelectorAll(".chip-filter").forEach((b) => {
      b.classList.toggle("active", b.dataset.filter === "all");
    });

    showView("result");
  }

  function renderReviewList(filter) {
    const wrap = document.getElementById("review-list");
    wrap.innerHTML = "";
    session.questions.forEach((q, idx) => {
      const ans = session.answers[idx];
      const isOk = Boolean(ans && ans.correct);
      if (filter === "wrong" && isOk) return;
      if (filter === "correct" && !isOk) return;

      const div = document.createElement("div");
      div.className = `review-item ${isOk ? "ok" : "bad"}`;

      let detailHTML = "";
      if (q.type === "mcq") {
        const userStr = ans ? `${LABELS[ans.userVal]}. ${q.options[ans.userVal]}` : "(Chưa trả lời)";
        const corrStr = `${LABELS[q.correctIndex]}. ${q.options[q.correctIndex]}`;
        detailHTML = `
          <div style="margin-top:8px;font-size:0.93rem;">
            <div>Bạn chọn: <b>${escapeHtml(userStr)}</b></div>
            <div>Đáp án đúng: <span class="ans-red">${escapeHtml(corrStr)}</span></div>
            ${q.solution ? `<div style="margin-top:4px;color:#e2d9f3">${escapeHtml(q.solution)}</div>` : ""}
          </div>`;
      } else if (q.type === "tf") {
        detailHTML = `<div style="margin-top:8px;font-size:0.92rem;">` +
          q.items.map((it, i) => {
            const u = ans && ans.userVal ? ans.userVal[i] : undefined;
            const ok = u === it.answer;
            return `<div style="margin-top:4px;">${ok ? "✅" : "❌"} <b>${escapeHtml(it.label)}</b> ${escapeHtml(it.text)} <span class="ans-red">→ ${it.answer ? "Đúng" : "Sai"}</span></div>`;
          }).join("") + `</div>`;
      } else {
        detailHTML = `
          <div style="margin-top:8px;font-size:0.93rem;">
            <div>Bạn nhập: <b>${escapeHtml(ans ? ans.userVal : "(Chưa trả lời)")}</b></div>
            <div>Đáp án đúng: <span class="ans-red">${escapeHtml(q.answer)}</span></div>
            <div style="margin-top:4px;color:#e2d9f3">${escapeHtml(q.solution || "")}</div>
          </div>`;
      }

      div.innerHTML = `
        <div style="font-size:0.82rem;color:#c2b6d6;margin-bottom:4px;">${isOk ? "✅ Đúng" : "❌ Sai"} • ${escapeHtml(q.subjectName || "")} • ${escapeHtml(q.section || "")}</div>
        <div style="font-weight:700;">${escapeHtml(q.num)}. ${escapeHtml(q.stem || "")}</div>
        ${q.note ? `<div style="margin-top:4px;">${escapeHtml(q.note)}</div>` : ""}
        ${detailHTML}
      `;
      wrap.appendChild(div);
    });
    if (!wrap.children.length) {
      wrap.innerHTML = `<div style="text-align:center;color:#c2b6d6;padding:24px;">Không có câu hỏi nào trong mục này.</div>`;
    }
  }

  // ==================== STUDY SHEET VIEW ====================
  let studySubjectId = "all";

  function openStudySheet(subjectId) {
    studySubjectId = subjectId || "all";
    document.getElementById("study-search").value = "";
    document.getElementById("study-hide-ans").checked = false;
    document.getElementById("study-list").classList.remove("hide-answers");
    renderStudyTabs();
    populateStudySections();
    renderStudyList();
    showView("study");
  }

  function renderStudyTabs() {
    const tabsEl = document.getElementById("study-subject-tabs");
    tabsEl.innerHTML = "";

    const allBtn = document.createElement("button");
    allBtn.className = `study-tab${studySubjectId === "all" ? " active" : ""}`;
    allBtn.style.setProperty("--tab-grad", "linear-gradient(135deg, #9333ea, #ec4899)");
    allBtn.innerHTML = `📚 Tất cả <span class="tab-cnt">${DATA.totalQuestions}</span>`;
    allBtn.addEventListener("click", () => {
      studySubjectId = "all";
      renderStudyTabs();
      populateStudySections();
      renderStudyList();
    });
    tabsEl.appendChild(allBtn);

    DATA.subjects.forEach((s) => {
      const btn = document.createElement("button");
      btn.className = `study-tab${studySubjectId === s.id ? " active" : ""}`;
      btn.style.setProperty("--tab-grad", s.gradient);
      btn.innerHTML = `${s.icon} ${escapeHtml(s.shortName)} <span class="tab-cnt">${s.questions.length}</span>`;
      btn.addEventListener("click", () => {
        studySubjectId = s.id;
        renderStudyTabs();
        populateStudySections();
        renderStudyList();
      });
      tabsEl.appendChild(btn);
    });
  }

  function populateStudySections() {
    const secSel = document.getElementById("study-section-select");
    secSel.innerHTML = `<option value="all">Tất cả các phần / chương</option>`;
    if (studySubjectId === "all") {
      secSel.classList.add("hidden");
      return;
    }
    secSel.classList.remove("hidden");
    const subj = getSubject(studySubjectId);
    subj.sections.forEach((sec) => {
      const cnt = subj.questions.filter((q) => q.section === sec).length;
      if (cnt > 0) {
        const opt = document.createElement("option");
        opt.value = sec;
        opt.textContent = `${sec} (${cnt} câu)`;
        secSel.appendChild(opt);
      }
    });
  }

  function renderStudyCard(q) {
    const card = document.createElement("div");
    card.className = "study-item";
    let body = `
      <div style="font-size:0.8rem;color:#c2b6d6;margin-bottom:6px;">${escapeHtml(q.subjectName || "")} • ${escapeHtml(q.section || "")}</div>
      <div style="font-weight:700;font-size:1.03rem;white-space:pre-line;">${escapeHtml(q.num)}. ${escapeHtml(q.stem || "")}</div>
    `;
    if (q.quote) body += `<blockquote class="q-quote" style="margin-top:8px;">${escapeHtml(q.quote)}</blockquote>`;
    if (q.source) body += `<div class="q-source">${escapeHtml(q.source)}</div>`;
    if (q.image) {
      body += `<div class="q-image-wrap"><img src="${q.image}" alt="Hình minh họa" loading="lazy" onclick="window.__openLightbox('${q.image}')" /></div>`;
    }
    if (q.table) body += `<div class="q-table-wrap">${renderTableHTML(q.table)}</div>`;
    if (q.note) body += `<div class="q-note">${escapeHtml(q.note)}</div>`;

    if (q.type === "mcq") {
      body += q.options
        .map(
          (o, i) =>
            `<div class="study-opt${i === q.correctIndex ? " is-red" : ""}">${LABELS[i]}. ${escapeHtml(o)}</div>`
        )
        .join("");
      if (q.solution) {
        body += `<div class="study-ans-reveal ans-red" style="margin-top:8px;font-size:0.93rem;">Lời giải: ${escapeHtml(q.solution)}</div>`;
      }
    } else if (q.type === "tf") {
      body += q.items
        .map(
          (it) =>
            `<div class="study-opt"><b>${escapeHtml(it.label)}</b> ${escapeHtml(it.text)} <span class="study-ans-reveal ans-red">→ ${it.answer ? "Đúng" : "Sai"}</span></div>`
        )
        .join("");
    } else {
      body += `<div class="study-ans-reveal ans-red" style="margin-top:10px;font-size:0.96rem;">Đáp án / Lời giải: ${escapeHtml(q.solution || q.answer)}</div>`;
    }

    card.innerHTML = body;
    return card;
  }

  function renderStudyList() {
    const kw = document.getElementById("study-search").value.trim().toLowerCase();
    const secFilter = document.getElementById("study-section-select").value;
    const listEl = document.getElementById("study-list");
    listEl.innerHTML = "";

    const targetSubjects = studySubjectId === "all" ? DATA.subjects : [getSubject(studySubjectId)];
    const frag = document.createDocumentFragment();
    let totalShown = 0;

    targetSubjects.forEach((subj) => {
      let pool = subj.questions.map((q) => ({ ...q, subjectName: subj.shortName }));
      if (studySubjectId !== "all" && secFilter !== "all") {
        pool = pool.filter((q) => q.section === secFilter);
      }
      if (kw) {
        pool = pool.filter((q) => {
          const hay = [q.num, q.section, q.stem, q.quote, q.note, ...(q.options || []), ...(q.items || []).map((i) => i.text), q.answer, q.solution]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          return hay.includes(kw);
        });
      }
      if (!pool.length) return;
      totalShown += pool.length;

      // Always render clear Subject Header banner
      const banner = document.createElement("div");
      banner.className = "study-group-banner";
      banner.style.setProperty("--grp-grad", subj.gradient);
      banner.innerHTML = `<span>${subj.icon} ${escapeHtml(subj.name)}</span><span class="grp-count">${pool.length} câu</span>`;
      frag.appendChild(banner);

      let lastSec = null;
      pool.forEach((q) => {
        if (q.section && q.section !== lastSec) {
          lastSec = q.section;
          const divSec = document.createElement("div");
          divSec.className = "study-section-divider";
          divSec.textContent = `📂 ${q.section}`;
          frag.appendChild(divSec);
        }
        frag.appendChild(renderStudyCard(q));
      });
    });

    if (totalShown === 0) {
      const empty = document.createElement("div");
      empty.style.cssText = "text-align:center;color:#c2b6d6;padding:32px;";
      empty.textContent = "Không tìm thấy câu hỏi nào khớp với từ khóa.";
      frag.appendChild(empty);
    }

    const subjLabel = studySubjectId === "all" ? `Tất cả ${DATA.subjects.length} môn` : getSubject(studySubjectId).name;
    document.getElementById("study-title").textContent = `Xem Đề & Đáp Án Đỏ — ${subjLabel} (${totalShown} câu)`;
    listEl.appendChild(frag);
  }

  // ==================== CONFETTI ====================
  function launchConfetti() {
    const canvas = document.getElementById("confetti-canvas");
    const ctx = canvas.getContext("2d");
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    const colors = ["#a855f7", "#ec4899", "#22d3ee", "#facc15", "#10b981", "#f97316"];
    const pieces = Array.from({ length: 110 }, () => ({
      x: Math.random() * canvas.width,
      y: -20 - Math.random() * 200,
      r: 5 + Math.random() * 6,
      vx: (Math.random() - 0.5) * 4,
      vy: 3 + Math.random() * 4.5,
      rot: Math.random() * 360,
      vrot: (Math.random() - 0.5) * 10,
      color: colors[Math.floor(Math.random() * colors.length)],
    }));
    let frames = 0;
    function tick() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      pieces.forEach((p) => {
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vrot;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate((p.rot * Math.PI) / 180);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.r / 2, -p.r / 2, p.r, p.r * 0.6);
        ctx.restore();
      });
      frames++;
      if (frames < 140) requestAnimationFrame(tick);
      else ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    requestAnimationFrame(tick);
  }

  // ==================== LIGHTBOX ====================
  window.__openLightbox = (src) => {
    document.getElementById("lightbox-img").src = src;
    document.getElementById("lightbox").classList.remove("hidden");
  };
  document.getElementById("q-image").addEventListener("click", (e) => window.__openLightbox(e.target.src));
  document.getElementById("lightbox-close").addEventListener("click", () => document.getElementById("lightbox").classList.add("hidden"));
  document.getElementById("lightbox").addEventListener("click", (e) => {
    if (e.target.id === "lightbox") document.getElementById("lightbox").classList.add("hidden");
  });

  // ==================== EVENT LISTENERS ====================
  document.getElementById("btn-home").addEventListener("click", () => {
    renderHome();
    showView("home");
  });
  document.getElementById("btn-all-quiz").addEventListener("click", () => openConfig("all"));
  document.getElementById("btn-study-all").addEventListener("click", () => openStudySheet("all"));

  elSound.textContent = soundEnabled ? "🔊" : "🔇";
  elSound.addEventListener("click", () => {
    soundEnabled = !soundEnabled;
    persisted.sound = soundEnabled;
    savePersisted();
    elSound.textContent = soundEnabled ? "🔊" : "🔇";
  });

  elWrongBankBtn.addEventListener("click", () => {
    const ids = new Set(getWrongIds());
    const pool = getAllQuestions().filter((q) => ids.has(q.id));
    if (pool.length) startQuiz(pool, "Ôn tập các câu đã làm sai", { shuffleQ: true, limit: "all", subjectKey: "wrong_bank" });
  });

  // Config listeners
  document.getElementById("btn-config-back").addEventListener("click", () => {
    renderHome();
    showView("home");
  });
  document.getElementById("filter-section").addEventListener("change", updateConfigMatchCount);
  document.querySelectorAll(".type-checkbox").forEach((cb) => {
    cb.addEventListener("change", updateConfigMatchCount);
  });

  document.getElementById("btn-start-quiz").addEventListener("click", () => {
    const pool = getFilteredConfigQuestions();
    const limit = document.getElementById("filter-count").value;
    const title = currentSubjectId === "all" ? `Tổng hợp ${DATA.subjects.length} môn` : getSubject(currentSubjectId).name;
    startQuiz(pool, title, { limit, subjectKey: currentSubjectId });
  });
  document.getElementById("btn-open-study").addEventListener("click", () => openStudySheet(currentSubjectId));

  // Quiz controls
  document.getElementById("btn-quit-quiz").addEventListener("click", () => {
    renderHome();
    showView("home");
  });
  document.getElementById("btn-prev-q").addEventListener("click", () => {
    if (session.index > 0) {
      session.index--;
      renderQuestion();
    }
  });
  document.getElementById("btn-next-q").addEventListener("click", () => {
    if (session.index < session.questions.length - 1) {
      session.index++;
      renderQuestion();
    } else {
      finishQuiz();
    }
  });
  document.getElementById("btn-toggle-nav").addEventListener("click", openNavModal);
  document.getElementById("btn-close-nav").addEventListener("click", closeNavModal);
  document.querySelector("#nav-modal .modal-backdrop").addEventListener("click", closeNavModal);
  document.getElementById("btn-finish-early").addEventListener("click", () => {
    closeNavModal();
    finishQuiz();
  });

  // Result controls
  document.getElementById("btn-retry-all").addEventListener("click", () => {
    startQuiz(session.questions, session.title, {
      shuffleQ: true,
      limit: "all",
      subjectKey: session.subjectKey,
    });
  });
  document.getElementById("btn-result-home").addEventListener("click", () => {
    renderHome();
    showView("home");
  });
  document.querySelectorAll(".chip-filter").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".chip-filter").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      renderReviewList(btn.dataset.filter);
    });
  });

  // Study Sheet controls
  document.getElementById("btn-study-back").addEventListener("click", () => {
    renderHome();
    showView("home");
  });
  document.getElementById("study-section-select").addEventListener("change", renderStudyList);
  document.getElementById("study-search").addEventListener("input", renderStudyList);
  document.getElementById("study-hide-ans").addEventListener("change", (e) => {
    document.getElementById("study-list").classList.toggle("hide-answers", e.target.checked);
  });

  // Keyboard shortcuts during quiz
  document.addEventListener("keydown", (e) => {
    if (!views.quiz.classList.contains("active")) return;
    if (document.activeElement && ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
    const q = session.questions[session.index];
    if (!q) return;

    const k = e.key.toLowerCase();
    if (q.type === "mcq" && !session.answers[session.index]) {
      const idxMap = { "1": 0, "2": 1, "3": 2, "4": 3, a: 0, b: 1, c: 2, d: 3 };
      if (k in idxMap && idxMap[k] < q.options.length) {
        submitMCQ(idxMap[k]);
        return;
      }
    }
    if (e.key === "Enter" || e.key === "ArrowRight") {
      if (session.answers[session.index]) {
        document.getElementById("btn-next-q").click();
      }
    } else if (e.key === "ArrowLeft") {
      document.getElementById("btn-prev-q").click();
    }
  });

  // Init immediately so home cards always render first
  renderHome();
})();
