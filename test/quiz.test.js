"use strict";

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { start, sql } = require("./setup");
const bank = require("../src/data/questions");
const migrations = require("../src/config/migrations");
const { runDailyJob } = require("../src/jobs/daily.job");

let call, server, admin, student, otherStudent, mentor, otherMentor;
const GOOGLE = 1; // added before the schema update, so it gets its own bank
const ACME = 2; // has no questions of its own

before(async () => {
  await sql("INSERT INTO companies (company_name, icon_class) VALUES ('Google', 'fas fa-building')");
  await sql(`INSERT INTO interview_questions (company_id, question_text, option_a, option_b, option_c, option_d, correct_answer)
    VALUES (1, 'What is the time complexity of binary search?', 'a', 'b', 'c', 'd', '1'), (1, 'Written by an admin', 'a', 'b', 'c', 'd', '2')`);
  let login;
  ({ call, login, server } = await start());
  [admin, student, otherStudent, mentor, otherMentor] = await Promise.all(
    ["admin", "s1", "s2", "mentor", "mentor2"].map(async (name) => (await login(`${name}@x.io`)).cookie));
});
after(() => server.close());

const begin = (company, as = student) => call("POST", `/api/quizzes/${company}/start`, { as });
const submit = (id, answers, as = student) => call("POST", `/api/quiz-sessions/${id}/submit`, { as, body: { answers } });
const key = async (quiz) => {
  const rows = await sql("SELECT question_id, correct_answer FROM interview_questions WHERE question_id = ANY($1)", [quiz.questions.map((q) => q.question_id)]);
  return Object.fromEntries(rows.map((r) => [r.question_id, Number(r.correct_answer)]));
};

test("the question bank is complete and well formed", () => {
  for (const q of bank) {
    const options = [q.a, q.b, q.c, q.d];
    assert.ok(options.every((o) => o && o.length <= 255) && new Set(options).size === 4, q.seed_key);
    assert.ok(["0", "1", "2", "3"].includes(q.answer) && q.explanation && q.topic, q.seed_key);
    assert.ok(["Easy", "Medium", "Hard"].includes(q.difficulty), q.seed_key);
  }
  assert.equal(new Set(bank.map((q) => q.seed_key)).size, bank.length);
  for (const company of ["TCS", "Infosys", "Microsoft", "Google", "Amazon"])
    assert.ok(bank.filter((q) => q.company === company).length >= 20, company);
});

test("the schema update adds the bank, retires the samples and keeps admin changes", async () => {
  const active = (text) => sql("SELECT is_active FROM interview_questions WHERE question_text = $1", [text]);
  assert.deepEqual(await active("What is the time complexity of binary search?"), [{ is_active: false }]);
  assert.deepEqual(await active("Written by an admin"), [{ is_active: true }]);
  assert.equal((await sql("SELECT icon_class FROM companies WHERE company_id = 1"))[0].icon_class, "fab fa-google");

  const count = async () => (await sql("SELECT COUNT(*)::int AS n FROM interview_questions"))[0].n;
  const before = await count();
  await sql("UPDATE interview_questions SET question_text = 'Edited' WHERE seed_key = 'google/linux/1'");
  await require("./setup").db.exec(migrations.SQL);
  assert.equal(await count(), before);
  assert.equal((await sql("SELECT question_text FROM interview_questions WHERE seed_key = 'google/linux/1'"))[0].question_text, "Edited");
});

test("every company has a quiz, with shared questions where it has none", async () => {
  const quizzes = (await call("GET", "/api/quizzes", { as: student })).data;
  const google = quizzes.find((q) => q.company_id === GOOGLE);
  const acme = quizzes.find((q) => q.company_id === ACME);
  assert.deepEqual([google.questions, google.minutes, google.attempts, google.best_percent, google.in_progress], [10, 15, 0, null, false]);
  assert.ok(google.topics.includes("Linux") && !google.topics.includes("Quantitative Aptitude"));
  assert.equal(acme.questions, 10);
  assert.ok(acme.topics.includes("Quantitative Aptitude"));
  assert.equal((await begin(999)).status, 404);
  assert.equal((await begin("abc")).status, 400);
});

test("a quiz covers all topics, hides the answers and can be resumed", async () => {
  const quiz = (await begin(GOOGLE)).data;
  assert.equal(quiz.questions.length, 10);
  assert.ok(quiz.seconds_left > 890 && quiz.seconds_left <= 900);
  const topics = new Set(quiz.questions.map((q) => q.topic));
  for (const topic of ["Data Structures", "Algorithms", "Troubleshooting", "Linux", "Web Technology"]) assert.ok(topics.has(topic), topic);
  assert.doesNotMatch(JSON.stringify(quiz), /correct|explanation|seed_key/);

  const first = quiz.questions[0].question_id;
  assert.equal((await call("PUT", `/api/quiz-sessions/${quiz.session_id}`, { as: student, body: { answers: { [first]: 2, x: 1, 5: 9 } } })).status, 200);
  const again = (await begin(GOOGLE)).data;
  assert.equal(again.session_id, quiz.session_id);
  assert.deepEqual(again.answers, { [first]: "2" });
  assert.ok((await call("GET", "/api/quizzes", { as: student })).data.find((q) => q.company_id === GOOGLE).in_progress);

  // Only the owner can use the session
  assert.equal((await call("PUT", `/api/quiz-sessions/${quiz.session_id}`, { as: otherStudent, body: { answers: {} } })).status, 404);
  assert.equal((await submit(quiz.session_id, {}, otherStudent)).status, 404);
});

test("the server scores the quiz, once, whatever the browser claims", async () => {
  const quiz = (await begin(GOOGLE)).data;
  const right = await key(quiz);
  const ids = quiz.questions.map((q) => q.question_id);
  // 7 right, 2 wrong, 1 left out
  const answers = Object.fromEntries(ids.slice(0, 9).map((id, i) => [id, i < 7 ? right[id] : (right[id] + 1) % 4]));
  const both = await Promise.all([1, 2].map(() => call("POST", `/api/quiz-sessions/${quiz.session_id}/submit`, {
    as: student, body: { answers, total_score: 10, student_id: 5 } })));
  assert.deepEqual(both.map((r) => r.status), [200, 200]);
  const review = both[0].data;
  assert.equal(both[1].data.attempt_id, review.attempt_id);
  assert.deepEqual([review.student_id, review.total_score, review.max_score, review.percent, review.passed], [4, 7, 10, 70, true]);
  assert.deepEqual(review.questions.map((q) => q.selected === null), [...Array(9).fill(false), true]);
  assert.ok(review.questions.every((q, i) => q.correct === right[ids[i]] && q.explanation !== undefined));
  assert.equal(review.topics.reduce((n, t) => n + t.correct, 0), 7);
  assert.equal((await sql("SELECT COUNT(*)::int AS n FROM student_attempts WHERE quiz_session_id = $1", [quiz.session_id]))[0].n, 1);
  assert.equal((await sql("SELECT COUNT(*)::int AS n FROM user_badges WHERE user_id = 4 AND badge_id = 7"))[0].n, 1);

  // Changing answers afterwards does nothing
  assert.equal((await call("PUT", `/api/quiz-sessions/${quiz.session_id}`, { as: student, body: { answers: right } })).status, 404);
  assert.equal((await submit(quiz.session_id, right)).data.total_score, 7);
  // The old route that trusted the browser's score is gone
  assert.equal((await call("POST", "/api/attempts", { as: student, body: { company_id: 1, total_score: 9, max_score: 9 } })).status, 404);
});

test("reviews are for the student, their mentor and admins", async () => {
  const [attempt] = (await call("GET", "/api/student/4/attempts", { as: student })).data;
  const review = (as) => call("GET", `/api/attempts/${attempt.attempt_id}/review`, { as });
  for (const as of [student, mentor, admin]) assert.equal((await review(as)).status, 200);
  for (const as of [otherStudent, otherMentor]) assert.equal((await review(as)).status, 404);
});

test("a second quiz prefers questions the student has not seen", async () => {
  const seen = new Set((await sql("SELECT question_id FROM attempt_details")).map((r) => r.question_id));
  const quiz = (await begin(GOOGLE)).data;
  assert.ok(quiz.questions.every((q) => !seen.has(q.question_id)));
  await submit(quiz.session_id, {});
});

test("late answers do not count, and saved ones do", async () => {
  const expire = (id) => sql("UPDATE quiz_sessions SET started_at = NOW() - INTERVAL '20 minutes', expires_at = NOW() - INTERVAL '5 minutes' WHERE session_id = $1", [id]);
  const late = (await begin(ACME)).data;
  const right = await key(late);
  const one = Object.fromEntries(Object.entries(right).slice(0, 1));
  await call("PUT", `/api/quiz-sessions/${late.session_id}`, { as: student, body: { answers: one } });
  await expire(late.session_id);
  const result = (await submit(late.session_id, right)).data;
  assert.deepEqual([result.total_score, result.duration_seconds], [1, 900]);

  // Left open until the time ran out: it is scored when the history is opened
  const left = (await begin(ACME)).data;
  await call("PUT", `/api/quiz-sessions/${left.session_id}`, { as: student, body: { answers: await key(left) } });
  await expire(left.session_id);
  const [latest] = (await call("GET", "/api/student/4/attempts", { as: student })).data;
  assert.deepEqual([latest.quiz_session_id, latest.total_score], [left.session_id, 10]);
  assert.equal((await call("GET", "/api/quizzes", { as: student })).data.find((q) => q.company_id === ACME).best_percent, 100);
});

test("admins manage the bank, and removed questions stay in old reviews", async () => {
  const body = { company_id: ACME, topic: "Java", difficulty: "Easy", question_text: "Which <b>?", code: "  int x;\n", explanation: "Because",
    option_a: "1", option_b: "2", option_c: "3", option_d: "4", correct_answer: 3 };
  const post = (changes) => call("POST", "/api/questions", { as: admin, body: { ...body, ...changes } });
  const added = await post({});
  assert.equal(added.status, 201);
  assert.equal(added.data.code, "  int x;");
  for (const bad of [{ option_d: "" }, { option_d: "1" }, { correct_answer: 4 }, { topic: " " }, { difficulty: "x" }, { company_id: 999 }, { company_id: "" }, { explanation: "" }])
    assert.equal((await post(bad)).status, 400, JSON.stringify(bad));
  assert.equal((await post({ company_id: "shared", question_text: "For all" })).data.company_id, null);

  const id = added.data.question_id;
  const url = `/api/questions/${id}`;
  assert.equal((await call("PUT", url, { as: admin, body: { ...body, topic: "Core Java" } })).data.topic, "Core Java");
  assert.deepEqual((await call("GET", `/api/questions/${ACME}`, { as: admin })).data.map((q) => q.question_id), [id]);
  assert.equal((await call("GET", "/api/questions/shared", { as: admin })).data.length, 21);

  const quiz = (await begin(ACME)).data;
  assert.ok(quiz.questions.some((q) => q.question_id === id), "a company's own questions come first");
  assert.equal((await call("DELETE", url, { as: admin })).status, 200);
  assert.equal((await call("DELETE", url, { as: admin })).status, 404);
  const review = (await submit(quiz.session_id, { [id]: 3 })).data;
  assert.equal(review.total_score, 1);
  assert.equal(review.questions.length, 10);
});

test("the daily job removes old sessions and keeps results", async () => {
  const count = async () => (await sql("SELECT COUNT(*)::int AS n FROM student_attempts"))[0].n;
  const before = await count();
  await sql("UPDATE quiz_sessions SET expires_at = NOW() - INTERVAL '8 days'");
  assert.equal((await runDailyJob()).ok, true);
  assert.deepEqual(await sql("SELECT * FROM quiz_sessions"), []);
  assert.equal(await count(), before);
});
