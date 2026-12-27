"use strict";

// Interview practice in the student dashboard. The server picks the questions,
// keeps the time and scores the answers. Uses state, navigate, showToast and the
// render functions of student_dashboard.html.
(function () {
  const LETTERS = ["A", "B", "C", "D"];
  const esc = (value) => window.escapeHtml(value);
  const list = () => document.getElementById("practice-dashboard");
  const stage = () => document.getElementById("quiz-stage");

  let quiz = null; // the quiz being taken
  let clock = null;

  const request = async (path, method = "GET", body) => {
    const response = await fetch(`${window.AMI_API_BASE}/api${path}`, {
      method,
      ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Please try again.");
    return data;
  };

  const time = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const topicTag = (topic) => `<span class="quiz-tag">${esc(topic)}</span>`;
  const difficultyTag = (level) =>
    level ? `<span class="quiz-tag quiz-${esc(level.toLowerCase())}">${esc(level)}</span>` : "";
  const codeBlock = (code) => (code ? `<pre class="quiz-code" tabindex="0"><code>${esc(code)}</code></pre>` : "");
  const icon = (c) => `<div class="quiz-icon ${esc(c.bg_color)} ${esc(c.text_color)}"><i class="${esc(c.icon_class || "fas fa-building")}" aria-hidden="true"></i></div>`;

  function show(html) {
    list().classList.add("hidden");
    stage().classList.remove("hidden");
    stage().innerHTML = html;
    document.querySelector(".dash-content")?.scrollTo(0, 0);
    stage().querySelector("[data-focus]")?.focus({ preventScroll: true });
  }

  /** Back to the companies, or to the quiz that is still running. */
  function back() {
    if (quiz) return drawQuiz();
    stage().classList.add("hidden");
    stage().innerHTML = "";
    list().classList.remove("hidden");
  }

  // ── Companies ───────────────────────────────────────────────────────────────

  window.renderQuizList = function () {
    const grid = document.getElementById("company-grid");
    if (!state.companies.length) {
      grid.innerHTML = `<div class="quiz-empty"><i class="fas fa-building" aria-hidden="true"></i>
        <p><strong>No practice tests available yet.</strong></p><p>Check back later for new company assessments.</p></div>`;
      return;
    }
    grid.innerHTML = state.companies.map((c) => `
      <article class="quiz-card">
        <div class="quiz-card-head">
          ${icon(c)}
          <div>
            <h3>${esc(c.company_name)}</h3>
            <p>${c.questions ? `${c.questions} questions · ${c.minutes} min` : "Coming soon"}</p>
          </div>
        </div>
        <div class="quiz-tags">${c.topics.map(topicTag).join("")}</div>
        <div class="quiz-card-foot">
          <span>${c.attempts ? `Best <strong>${c.best_percent ?? 0}%</strong> · ${c.attempts} ${c.attempts === 1 ? "attempt" : "attempts"}` : "Not attempted yet"}</span>
          <button type="button" class="quiz-btn ${c.in_progress ? "quiz-btn-warn" : "quiz-btn-main"}" ${c.questions ? "" : "disabled"}
            data-onclick="openQuiz(${Number(c.company_id)})">${c.in_progress ? "Resume" : c.attempts ? "Practice again" : "Start"}
            <span class="sr-only">${esc(c.company_name)} quiz</span></button>
        </div>
      </article>`).join("");
  };

  const refresh = async () => {
    const [companies, history] = await Promise.all([
      request("/quizzes"),
      request(`/student/${state.currentUser.id}/attempts`),
    ]);
    state.companies = companies;
    state.history = history;
    renderQuizList();
    renderHistory();
    updateDashboardStats();
    renderProfileStats();
  };

  // ── Instructions ────────────────────────────────────────────────────────────

  window.openQuiz = function (companyId) {
    const c = state.companies.find((item) => item.company_id === companyId);
    if (!c) return;
    if (c.in_progress) return startQuiz(companyId);
    show(`
      <div class="panel-card quiz-panel">
        <div class="quiz-card-head">${icon(c)}<div>
          <h2 tabindex="-1" data-focus>${esc(c.company_name)} assessment</h2>
          <p>${esc(c.description)}</p></div></div>
        <dl class="quiz-facts">
          <div><dt>Questions</dt><dd>${c.questions}</dd></div>
          <div><dt>Time</dt><dd>${c.minutes} min</dd></div>
          <div><dt>To pass</dt><dd>${c.pass_percent}%</dd></div>
        </dl>
        <h3>Sections</h3>
        <div class="quiz-tags">${c.topics.map(topicTag).join("")}</div>
        <h3>Before you start</h3>
        <ul class="quiz-rules">
          <li>The clock starts when you press Start and keeps running if you leave the page.</li>
          <li>Each right answer is worth 1 mark. Wrong answers cost nothing, so answer every question.</li>
          <li>You can move between questions, change answers and flag questions to come back to.</li>
          <li>Your answers are saved as you go. When the time is up, the quiz is submitted for you.</li>
          <li>You see the right answers with explanations after you submit.</li>
        </ul>
        <div class="quiz-actions">
          <button type="button" class="quiz-btn" data-onclick="closeQuizView()">Back</button>
          <button type="button" class="quiz-btn quiz-btn-main" id="quiz-start" data-onclick="startQuiz(${Number(c.company_id)})">Start quiz</button>
        </div>
      </div>`);
  };

  // ── Taking the quiz ─────────────────────────────────────────────────────────

  window.startQuiz = async function (companyId) {
    const button = document.getElementById("quiz-start");
    if (button) button.disabled = true;
    try {
      const data = await request(`/quizzes/${companyId}/start`, "POST");
      quiz = {
        ...data,
        company: state.companies.find((c) => c.company_id === companyId),
        answers: data.answers || {},
        flagged: new Set(),
        index: 0,
        endsAt: Date.now() + data.seconds_left * 1000,
        warned: false,
      };
      // Continue at the first question without an answer
      quiz.index = Math.max(0, quiz.questions.findIndex((q) => !(q.question_id in quiz.answers)));
      drawQuiz();
      clearInterval(clock);
      clock = setInterval(tick, 1000);
    } catch (err) {
      showToast(`Could not start the quiz. ${err.message}`, "error");
      if (button) button.disabled = false;
    }
  };

  const secondsLeft = () => Math.max(0, Math.ceil((quiz.endsAt - Date.now()) / 1000));

  function tick() {
    if (!quiz) return clearInterval(clock);
    const left = secondsLeft();
    const label = document.getElementById("quiz-time");
    if (label) {
      label.textContent = time(left);
      label.parentElement.classList.toggle("quiz-low", left <= 60);
    }
    if (left <= 60 && left > 0 && !quiz.warned) {
      quiz.warned = true;
      showToast("One minute left.", "info");
    }
    if (left === 0) {
      clearInterval(clock);
      showToast("Time is up. Submitting your answers.", "info");
      submitQuiz();
    }
  }

  const save = () =>
    quiz && request(`/quiz-sessions/${quiz.session_id}`, "PUT", { answers: quiz.answers }).catch(() => {
      /* the full set is sent again with the next answer and on submit */
    });
  const saveSoon = window.amiDebounce(save, 500);

  const isAnswered = (q) => q.question_id in quiz.answers;

  function drawPalette() {
    document.getElementById("quiz-palette").innerHTML = quiz.questions.map((q, i) => {
      const flagged = quiz.flagged.has(i);
      const status = [isAnswered(q) ? "answered" : "not answered", flagged && "flagged"].filter(Boolean).join(", ");
      return `<button type="button" class="${isAnswered(q) ? "is-answered" : ""} ${flagged ? "is-flagged" : ""}"
        ${i === quiz.index ? 'aria-current="true"' : ""} aria-label="Question ${i + 1}, ${status}" data-onclick="goToQuestion(${i})">${i + 1}</button>`;
    }).join("");
    const done = quiz.questions.filter(isAnswered).length;
    document.getElementById("quiz-progress").textContent = `${done} of ${quiz.questions.length} answered`;
    document.getElementById("quiz-bar").style.width = `${(done / quiz.questions.length) * 100}%`;
  }

  function drawQuiz() {
    const q = quiz.questions[quiz.index];
    const last = quiz.index === quiz.questions.length - 1;
    show(`
      <div class="panel-card quiz-head">
        <div><h2>${esc(quiz.company?.company_name)} assessment</h2><p id="quiz-progress"></p></div>
        <div class="quiz-clock" role="timer" aria-label="Time left"><i class="far fa-clock" aria-hidden="true"></i> <span id="quiz-time">${time(secondsLeft())}</span></div>
        <div class="quiz-track"><div id="quiz-bar"></div></div>
      </div>
      <div class="quiz-layout">
        <div class="panel-card quiz-question">
          <div class="quiz-tags">${topicTag(q.topic)}${difficultyTag(q.difficulty)}</div>
          <fieldset>
            <legend tabindex="-1" data-focus><span>Question ${quiz.index + 1} of ${quiz.questions.length}</span>${esc(q.question_text)}</legend>
            ${codeBlock(q.code)}
            ${q.options.map((option, i) => `
              <label class="quiz-option">
                <input type="radio" name="quiz-option" value="${i}" ${String(quiz.answers[q.question_id]) === String(i) ? "checked" : ""} data-onchange="answerQuestion(${i})">
                <span class="quiz-letter" aria-hidden="true">${LETTERS[i]}</span><span>${esc(option)}</span>
              </label>`).join("")}
          </fieldset>
          <div class="quiz-actions">
            <button type="button" class="quiz-btn" ${quiz.index ? "" : "disabled"} data-onclick="goToQuestion(${quiz.index - 1})">Previous</button>
            <button type="button" class="quiz-btn" data-onclick="clearAnswer()">Clear</button>
            <button type="button" class="quiz-btn" aria-pressed="${quiz.flagged.has(quiz.index)}" data-onclick="flagQuestion()"><i class="fas fa-flag" aria-hidden="true"></i> Flag</button>
            ${last
              ? '<button type="button" class="quiz-btn quiz-btn-main" data-onclick="confirmSubmit()">Submit</button>'
              : `<button type="button" class="quiz-btn quiz-btn-main" data-onclick="goToQuestion(${quiz.index + 1})">Next</button>`}
          </div>
        </div>
        <aside class="panel-card quiz-side">
          <h3>Questions</h3>
          <div class="quiz-palette" id="quiz-palette"></div>
          <ul class="quiz-legend"><li class="is-answered">Answered</li><li>Not answered</li><li class="is-flagged">Flagged</li></ul>
          <button type="button" class="quiz-btn quiz-btn-main" data-onclick="confirmSubmit()">Submit quiz</button>
          <button type="button" class="quiz-btn" data-onclick="leaveQuiz()">Leave for now</button>
        </aside>
      </div>
      <dialog class="quiz-dialog" id="quiz-dialog" aria-labelledby="quiz-dialog-title"></dialog>`);
    drawPalette();
    tick();
  }

  window.goToQuestion = function (index) {
    if (!quiz || index < 0 || index >= quiz.questions.length) return;
    quiz.index = index;
    drawQuiz();
  };

  window.answerQuestion = function (choice) {
    quiz.answers[quiz.questions[quiz.index].question_id] = String(choice);
    drawPalette();
    saveSoon();
  };

  window.clearAnswer = function () {
    delete quiz.answers[quiz.questions[quiz.index].question_id];
    stage().querySelectorAll('input[name="quiz-option"]').forEach((input) => (input.checked = false));
    drawPalette();
    saveSoon();
  };

  window.flagQuestion = function () {
    const flagged = !quiz.flagged.delete(quiz.index) && quiz.flagged.add(quiz.index);
    stage().querySelector("[aria-pressed]").setAttribute("aria-pressed", Boolean(flagged));
    drawPalette();
  };

  window.leaveQuiz = async function () {
    await save();
    clearInterval(clock);
    if (quiz.company) quiz.company.in_progress = true;
    quiz = null;
    renderQuizList();
    back();
    showToast("Your answers are saved. The clock is still running, so press Resume to continue.", "info");
  };

  window.confirmSubmit = function () {
    const blank = quiz.questions.filter((q) => !isAnswered(q)).length;
    const flagged = quiz.flagged.size;
    const dialog = document.getElementById("quiz-dialog");
    dialog.innerHTML = `
      <h2 id="quiz-dialog-title">Submit your quiz?</h2>
      <dl class="quiz-facts">
        <div><dt>Answered</dt><dd>${quiz.questions.length - blank}</dd></div>
        <div><dt>Not answered</dt><dd>${blank}</dd></div>
        <div><dt>Flagged</dt><dd>${flagged}</dd></div>
      </dl>
      <p>You cannot change your answers after this.</p>
      <div class="quiz-actions">
        <button type="button" class="quiz-btn" data-onclick="closeDialog(this)">Keep working</button>
        <button type="button" class="quiz-btn quiz-btn-main" id="quiz-submit" data-onclick="submitQuiz()">Submit</button>
      </div>`;
    dialog.showModal();
  };

  window.submitQuiz = async function () {
    if (!quiz || quiz.submitting) return;
    quiz.submitting = true;
    const button = document.getElementById("quiz-submit");
    if (button) button.disabled = true;
    try {
      const review = await request(`/quiz-sessions/${quiz.session_id}/submit`, "POST", { answers: quiz.answers });
      clearInterval(clock);
      quiz = null;
      drawReview(review);
      await refresh().catch(() => showToast("Your result is saved. Reload the page to update your history.", "info"));
    } catch (err) {
      quiz.submitting = false;
      if (button) button.disabled = false;
      showToast(`Your quiz was not submitted. ${err.message} Your answers are kept, so try again.`, "error");
    }
  };

  // ── Result and review ───────────────────────────────────────────────────────

  function drawReview(r) {
    const minutes = Math.floor(r.duration_seconds / 60);
    const seconds = r.duration_seconds % 60;
    const wrong = r.questions.filter((q) => !q.is_correct).length;
    show(`
      <div class="panel-card quiz-panel">
        <div class="quiz-result">
          <div class="quiz-ring ${r.passed ? "is-pass" : ""}" style="--percent:${Number(r.percent)}"><strong>${Number(r.percent)}%</strong></div>
          <div>
            <span class="quiz-tag ${r.passed ? "quiz-easy" : "quiz-hard"}">${r.passed ? "Passed" : "Keep practicing"}</span>
            <h2 tabindex="-1" data-focus>${esc(r.company_name)} assessment</h2>
            <p>${r.total_score} of ${r.max_score} right in ${minutes ? `${minutes} min ` : ""}${seconds} s</p>
          </div>
        </div>
        <h3>Score by section</h3>
        ${r.topics.map((t) => `
          <div class="quiz-topic"><span>${esc(t.topic)}</span><span>${t.correct}/${t.total}</span>
            <div class="quiz-track"><div style="width:${(t.correct / t.total) * 100}%"></div></div></div>`).join("")}
        <div class="quiz-actions">
          <button type="button" class="quiz-btn" data-onclick="closeQuizView()">Back to quizzes</button>
          <button type="button" class="quiz-btn quiz-btn-main" data-onclick="closeQuizView(); openQuiz(${Number(r.company_id)})">Try new questions</button>
        </div>
      </div>
      <div class="quiz-review-head">
        <h2>Review your answers</h2>
        <label><input type="checkbox" data-onchange="showOnlyWrong(this)" ${wrong ? "" : "disabled"}> Show only mistakes (${wrong})</label>
      </div>
      <div id="quiz-review">${r.questions.map(drawAnswer).join("")}</div>`);
  }

  function drawAnswer(q, index) {
    const result = q.is_correct ? ["quiz-easy", "Right"] : q.selected === null ? ["", "Not answered"] : ["quiz-hard", "Wrong"];
    return `
      <article class="panel-card quiz-answer ${q.is_correct ? "is-right" : ""}">
        <div class="quiz-tags"><span class="quiz-tag ${result[0]}">${result[1]}</span>${topicTag(q.topic)}${difficultyTag(q.difficulty)}</div>
        <h3><span>Question ${index + 1}</span>${esc(q.question_text)}</h3>
        ${codeBlock(q.code)}
        <ul>${q.options.map((option, i) => {
          const note = i === q.correct ? "Right answer" : i === q.selected ? "Your answer" : "";
          return `<li class="quiz-option ${i === q.correct ? "is-right" : i === q.selected ? "is-wrong" : ""}">
            <span class="quiz-letter" aria-hidden="true">${LETTERS[i]}</span><span>${esc(option)}</span>${note ? `<em>${note}</em>` : ""}</li>`;
        }).join("")}</ul>
        ${q.explanation ? `<p class="quiz-why"><strong>Why:</strong> ${esc(q.explanation)}</p>` : ""}
      </article>`;
  }

  window.openReview = async function (attemptId) {
    try {
      const review = await request(`/attempts/${attemptId}/review`);
      navigate("practice");
      drawReview(review);
    } catch (err) {
      showToast(`Could not open the review. ${err.message}`, "error");
    }
  };

  window.closeQuizView = back;
  window.showOnlyWrong = (box) => document.getElementById("quiz-review").classList.toggle("only-wrong", box.checked);
})();
