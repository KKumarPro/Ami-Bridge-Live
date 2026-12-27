// --- SMART API BASE ---
const API_BASE = window.AMI_API_BASE;

// --- 1. ADMIN DYNAMIC STATE ---
const state = {
  currentUser: null,
  stats: { students: 0, mentors: 0, admins: 0, companies: 0, attempts: 0, unassigned_students: 0, attempts_by_day: [] },
  people: { mentors: [], students: [] },
  companies: [],
  questions: [],
};

const safeText = (val, fallback = "N/A") => {
  const str = String(val ?? "").trim();
  return str || fallback;
};

// --- 2. INITIALIZATION & DATA FETCHING ---
document.addEventListener("DOMContentLoaded", async () => {
  // 1. Authenticate user
  const loggedInUser = JSON.parse(localStorage.getItem("ami_user"));
  if (!loggedInUser || loggedInUser.role !== "admin") {
    window.location.href = "index.html";
    return;
  }
  state.currentUser = loggedInUser;

  // 2. Set Up UI basics
  document.getElementById("header-user-name").innerText =
    loggedInUser.name;
  const avatarUrl = `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(loggedInUser.name)}`;
  document.getElementById("header-avatar").src = avatarUrl;
  // Sidebar profile card
  document.getElementById("sidebar-user-name").textContent = loggedInUser.name;
  document.getElementById("sidebar-avatar").src = avatarUrl;

  // Populate My Profile section
  document.getElementById("profile-name-display").innerText = loggedInUser.name;
  document.getElementById("profile-avatar").src = avatarUrl;
  document.getElementById("prof-name").value  = loggedInUser.name;
  document.getElementById("prof-email").value = loggedInUser.email;
  fetch(`${API_BASE}/api/users/${loggedInUser.id}`)
    .then(r => r.ok ? r.json() : null)
    .then(user => {
      if (!user) return;
      document.getElementById("prof-course").value  = user.course  || "";
      document.getElementById("prof-college").value = user.college || "";
      document.getElementById("prof-phone").value   = user.phone   || "";
      document.getElementById("prof-city").value    = user.city    || "";
      if (user.created_at) {
        const joined = new Date(user.created_at).toLocaleDateString("en-US", { month: "long", year: "numeric" });
        document.getElementById("profile-joined").innerHTML = `<i class="fas fa-calendar-alt"></i> Joined ${joined}`;
      }
      const synced = { ...loggedInUser, course: user.course || "", college: user.college || "", phone: user.phone || "", city: user.city || "" };
      localStorage.setItem("ami_user", JSON.stringify(synced));
      state.currentUser = synced;
    })
    .catch(() => {
      document.getElementById("prof-course").value  = loggedInUser.course  || "";
      document.getElementById("prof-college").value = loggedInUser.college || "";
      document.getElementById("prof-phone").value   = loggedInUser.phone   || "";
      document.getElementById("prof-city").value    = loggedInUser.city    || "";
    });

  // 3. Load each part on its own, all at the same time
  markRoleFilter("all");
  const people = amiPart(null, async () => {
    await refreshPeople();
    updateStats();
    initCharts();
    renderAdminProfileStats();
  });
  const companies = amiPart("admin-company-grid", async () => {
    state.companies = (await amiGet("/api/companies")).map((c) => ({
      ...c,
      company_name: safeText(c.company_name, "Unnamed Company"),
      icon_class: c.icon_class || "fas fa-building",
      description: safeText(c.description, "No description provided."),
    }));
    renderCompanies();
  });
  userList.load();
  assignmentList.load();
  loadLatency();
  Promise.all([people, companies]).then(() => {
    populateSelects();
    _buildAdminNotifications();
  });

  // 4. Pages
  amiPages({
    first: "analytics",
    titles: {
      analytics: "Platform Analytics",
      users: "User Management",
      companies: "Company Configuration",
      questions: "Interview Question Bank",
      mentors: "Mentor Assignments",
      internships: "Local Internships",
      ocr: "Ami-Bridge AI OCR — All Students",
      bulkregister: "Bulk Register Students",
      system: "System",
      profile: "My Profile",
    },
    shown(page) {
      if (page === "profile") amiScript("two-factor.js").then(() => showTwoFactor(), (err) => showToast(err.message, "error"));
      if (page === "system") amiScript("admin-system.js").then(() => showSystem(), (err) => showToast(err.message, "error"));
      if (page === "questions") companies.then(renderQuestions);
      if (page === "internships") adminInternshipList.load();
    },
  });
});

// --- 3. DYNAMIC UI RENDER FUNCTIONS ---

/** Counts for the overview and names for the assignment dropdowns. */
async function refreshPeople() {
  const [summaryRes, peopleRes] = await Promise.all([
    fetch(`${API_BASE}/api/admin/summary`),
    fetch(`${API_BASE}/api/admin/people`),
  ]);
  if (!summaryRes.ok || !peopleRes.ok) throw new Error("Could not load the overview");
  state.stats = await summaryRes.json();
  state.people = await peopleRes.json();
}

function updateStats() {
  document.getElementById("stat-students").innerText =
    state.stats.students.toLocaleString();
  document.getElementById("stat-mentors").innerText =
    state.stats.mentors.toLocaleString();
  document.getElementById("stat-companies").innerText =
    state.stats.companies.toLocaleString();
  document.getElementById("stat-attempts").innerText =
    state.stats.attempts.toLocaleString();
}

/** Populate the My Profile stats strip from already-loaded state data */
function renderAdminProfileStats() {
  const setStat = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = (val ?? 0).toLocaleString();
  };
  setStat("pstat-total-users", state.stats.students + state.stats.mentors + state.stats.admins);
  setStat("pstat-students", state.stats.students);
  setStat("pstat-mentors", state.stats.mentors);
  setStat("pstat-companies", state.stats.companies);
}

// ── Filter helpers ─────────────────────────────────────────────────────
window._activeRoleFilter = "all";

function toggleFilterDropdown() {
  document.getElementById("filter-dropdown").classList.toggle("hidden");
}

function setRoleFilter(role) {
  window._activeRoleFilter = role;
  markRoleFilter(role);
  userList.load(1);
}

function markRoleFilter(role) {
  const labels = { all: "All Roles", student: "Students", mentor: "Mentors", admin: "Admins" };
  document.getElementById("filter-btn-label").textContent = labels[role] || "All Roles";
  ["all", "student", "mentor", "admin"].forEach((r) => {
    const el = document.getElementById("filter-opt-" + r);
    if (!el) return;
    if (r === role) {
      el.style.background = "rgba(124,58,237,0.1)";
      el.style.color = "var(--c-violet-1)";
      el.style.fontWeight = "600";
      // Update mouseout to keep active bg
      el.onmouseout = () => { el.style.background = "rgba(124,58,237,0.1)"; };
      el.onmouseover = () => { el.style.background = "rgba(124,58,237,0.18)"; };
    } else {
      el.style.background = "transparent";
      el.style.color = "var(--fg-soft)";
      el.style.fontWeight = "";
      el.onmouseover = () => { el.style.background = "var(--surface-2)"; };
      el.onmouseout = () => { el.style.background = "transparent"; };
    }
  });
  document.getElementById("filter-dropdown").classList.add("hidden");
}

// Close dropdown when clicking outside
document.addEventListener("click", function(e) {
  const wrapper = document.getElementById("filter-dropdown-wrapper");
  if (wrapper && !wrapper.contains(e.target)) {
    const dd = document.getElementById("filter-dropdown");
    if (dd) dd.classList.add("hidden");
  }
});

const userList = amiPagedList({
  url: (page) => amiListUrl("/api/admin/users", {
    page,
    search: document.getElementById("q-user-search").value.trim(),
    role: window._activeRoleFilter,
  }),
  pager: "users-pager",
  placeholder: () => (document.getElementById("users-table-body").innerHTML = amiSkeleton("row", 5)),
  box: "users-table-body",
  render: renderUsers,
});
window.searchUsers = amiDebounce(() => userList.load(1));

function renderUsers({ items }) {
  const tbody = document.getElementById("users-table-body");
  tbody.innerHTML = "";

  if (items.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="4" class="text-center py-10 text-slate-500 italic">No users match your search or filter.</td></tr>';
    return;
  }

  amiLongList("users-table-body", items, (user) => {
    let roleBadge = "";
    if (user.role === "admin")
      roleBadge =
        '<span class="px-2 py-1 bg-red-100 text-red-700 rounded text-xs font-bold uppercase">Admin</span>';
    else if (user.role === "mentor")
      roleBadge =
        '<span class="px-2 py-1 bg-purple-100 text-purple-700 rounded text-xs font-bold uppercase">Mentor</span>';
    else
      roleBadge =
        '<span class="px-2 py-1 bg-blue-100 text-blue-700 rounded text-xs font-bold uppercase">Student</span>';

    return `
      <tr class="hover:bg-slate-50 transition-colors">
          <td class="px-6 py-4">
              <div class="flex items-center gap-3">
                  <img src="https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(user.name)}" alt="" loading="lazy" width="32" height="32" class="w-8 h-8 rounded-full bg-slate-200 object-cover">
                  <div>
                      <p class="font-bold text-slate-800">${escapeHtml(user.name)}</p>
                      <p class="text-xs text-slate-500">${escapeHtml(user.email)}</p>
                  </div>
              </div>
          </td>
          <td class="px-6 py-4">${roleBadge}</td>
          <td class="px-6 py-4 text-slate-600 text-sm">${new Date(user.created_at).toLocaleDateString()}</td>
          <td class="px-6 py-4 text-right">
              ${user.two_factor && user.id !== state.currentUser.id ? `<button type="button" class="btn btn-ghost" data-onclick="resetTwoFactor(${Number(user.id)}, ${jsArg(user.name)})">Turn off two-step sign-in</button>` : ""}
          </td>
      </tr>
    `;
  });
}

function renderCompanies() {
  const grid = document.getElementById("admin-company-grid");
  grid.innerHTML = "";

  if (state.companies.length === 0) {
    grid.innerHTML = `
          <div class="col-span-full text-center p-12 text-slate-500 bg-white rounded-2xl border border-slate-200 shadow-sm">
              <i class="fas fa-building text-4xl text-slate-300 mb-3"></i>
              <p class="font-bold">No companies configured yet.</p>
              <p class="text-sm mt-1">Click the "Add Company" button above to get started.</p>
          </div>`;
    return;
  }

  amiLongList("admin-company-grid", state.companies, (company) => {
    return `
      <div class="company-card">
          <div class="flex justify-between items-start mb-4">
              <div class="company-avatar ${escapeHtml(company.bg_color || "")} ${escapeHtml(company.text_color || "")}">
                  <i class="${escapeHtml(company.icon_class)}"></i>
              </div>
          </div>
          <h3 class="text-lg font-semibold" style="font-family:var(--font-display);color:var(--fg);">${escapeHtml(company.company_name)}</h3>
          <p class="text-fg-mute text-sm mb-4 flex-1 line-clamp-2">${escapeHtml(company.description)}</p>
          <div class="pt-4 border-t border-slate-100 flex justify-between items-center">
              <span class="text-sm font-semibold text-slate-600">Dynamic Bank</span>
              <button data-onclick="jumpToQuestions('${company.company_id}')" class="text-sm text-primary font-bold hover:underline">Manage Bank</button>
          </div>
      </div>
    `;
  });
}

function populateSelects() {
  // Populate company filters
  const qCompanyFilter = document.getElementById("q-company-filter");
  const modalQCompany = document.getElementById("modal-q-company");
  qCompanyFilter.innerHTML = "";
  modalQCompany.innerHTML = "";

  if (state.companies.length === 0) {
    qCompanyFilter.innerHTML = `<option value="">No Companies Available</option>`;
    modalQCompany.innerHTML = `<option value="">No Companies Available</option>`;
  } else {
    qCompanyFilter.innerHTML = `<option value="" disabled>Select company</option>`;
    state.companies.forEach((c) => {
      qCompanyFilter.innerHTML += `<option value="${c.company_id}">${escapeHtml(c.company_name)}</option>`;
      modalQCompany.innerHTML += `<option value="${c.company_id}">${escapeHtml(c.company_name)}</option>`;
    });
    for (const select of [qCompanyFilter, modalQCompany]) {
      select.innerHTML += '<option value="shared">All companies (shared questions)</option>';
    }
    qCompanyFilter.value = String(state.companies[0].company_id);
    modalQCompany.value = String(state.companies[0].company_id);
  }

  // Populate Mentor/Student assignments
  const mentorSelect = document.getElementById("assign-mentor-select");
  const studentSelect = document.getElementById("assign-student-select");
  mentorSelect.innerHTML =
    '<option value="" disabled selected>Select Mentor...</option>';
  studentSelect.innerHTML =
    '<option value="" disabled selected>Select Student...</option>';

  state.people.mentors.forEach((m) => {
      mentorSelect.innerHTML += `<option value="${m.id}">${escapeHtml(m.name)}</option>`;
    });
  state.people.students.forEach((s) => {
      studentSelect.innerHTML += `<option value="${s.id}">${escapeHtml(s.name)}</option>`;
    });
}

const removedQuestions = new Set(); // hidden at once; their deletion can still be undone

function renderQuestions() {
  const companyId = document.getElementById("q-company-filter").value;
  const list = document.getElementById("questions-list");
  list.innerHTML =
    '<div class="text-center py-10 text-slate-400"><i class="fas fa-spinner fa-spin text-2xl"></i></div>';

  if (!companyId) {
    list.innerHTML =
      '<div class="text-center py-8 text-slate-500 italic">Please add a company first.</div>';
    return;
  }

  // Sync modal dropdown with filter
  document.getElementById("modal-q-company").value = companyId;

  amiPart("questions-list", async () => {
    const qList = await amiGet(`/api/questions/${companyId}`);
    // Another company was chosen while this one was loading
    if (document.getElementById("q-company-filter").value !== companyId) return;
    state.questions = qList;
    document.getElementById("modal-q-topics").innerHTML = [...new Set(qList.map((q) => q.topic).filter(Boolean))]
      .map((topic) => `<option value="${escapeHtml(topic)}"></option>`).join("");
    drawQuestions();
  });
}

function drawQuestions() {
    const list = document.getElementById("questions-list");
    const qList = state.questions.filter((q) => !removedQuestions.has(q.question_id));
    if (qList.length === 0) {
      list.innerHTML =
        '<div class="text-center py-8 text-slate-500 italic">No questions here yet. Click "Add Question" to add one. Until a company has 10 of its own, its quiz is filled with shared questions.</div>';
      return;
    }

  amiLongList("questions-list", qList, (q, index) => {
      const options = [q.option_a, q.option_b, q.option_c, q.option_d];
      return `
        <div class="border border-slate-200 rounded-lg p-4">
          <div class="flex justify-between items-start gap-4">
            <div class="min-w-0 flex-1">
              <p class="text-xs font-bold text-slate-400 mb-1">Q${index + 1} · ${escapeHtml(q.topic || "General")}${q.difficulty ? " · " + escapeHtml(q.difficulty) : ""}</p>
              <p class="font-medium text-slate-800" style="white-space:pre-line;overflow-wrap:anywhere;">${escapeHtml(q.question_text)}</p>
              ${q.code ? `<pre style="margin-top:8px;padding:10px 12px;border-radius:8px;background:#0b1020;color:#dbe4ff;font:12.5px/1.6 var(--font-mono);overflow-x:auto;">${escapeHtml(q.code)}</pre>` : ""}
              <ol class="mt-2 text-sm" style="color:var(--fg-soft);">${options.map((option, i) => String(i) === q.correct_answer
                ? `<li class="text-green-600 font-semibold">${"ABCD"[i]}. ${escapeHtml(option)} <i class="fas fa-check-circle" aria-label="Correct answer"></i></li>`
                : `<li>${"ABCD"[i]}. ${escapeHtml(option)}</li>`).join("")}</ol>
              ${q.explanation ? `<p class="mt-2 text-sm" style="color:var(--fg-mute);">${escapeHtml(q.explanation)}</p>` : ""}
            </div>
            <div class="flex gap-2 text-slate-400 shrink-0">
              <button type="button" class="p-2 hover:text-primary transition" aria-label="Edit question ${index + 1}" data-onclick="openQuestionModal(${Number(q.question_id)})"><i class="fas fa-edit"></i></button>
              <button type="button" class="p-2 hover:text-danger transition" aria-label="Delete question ${index + 1}" data-onclick="deleteQuestion(${Number(q.question_id)})"><i class="fas fa-trash"></i></button>
            </div>
          </div>
        </div>`;
    });
}

const assignmentList = amiPagedList({
  url: (page) => amiListUrl("/api/admin/assignments", { page }),
  pager: "assignments-pager",
  placeholder: () => (document.getElementById("assignments-table-body").innerHTML = amiSkeleton("row", 5)),
  box: "assignments-table-body",
  render: renderAssignments,
});

function renderAssignments({ items }) {
  const tbody = document.getElementById("assignments-table-body");
  tbody.innerHTML = "";

  if (items.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="4" class="text-center py-10 text-slate-500 italic">No active mentor assignments found.</td></tr>';
    return;
  }

  items.forEach((assign) => {
    tbody.innerHTML += `
      <tr class="hover:bg-slate-50 transition-colors">
          <td class="px-6 py-4 font-bold text-purple-700"><i class="fas fa-chalkboard-teacher mr-2 text-slate-400"></i>${escapeHtml(assign.mentor_name)}</td>
          <td class="px-6 py-4 font-bold text-blue-700"><i class="fas fa-user-graduate mr-2 text-slate-400"></i>${escapeHtml(assign.student_name)}</td>
          <td class="px-6 py-4 text-slate-600 text-sm">${assign.assigned_date ? new Date(assign.assigned_date).toLocaleDateString() : "—"}</td>
          <td class="px-6 py-4 text-right">
              <button class="text-red-500 hover:text-red-700 px-3 py-1 bg-red-50 rounded hover:bg-red-100 transition text-xs font-bold uppercase tracking-wider" data-onclick="revokeAssignment(${Number(assign.assignment_id)})">Revoke</button>
          </td>
      </tr>
    `;
  });
}

function revokeAssignment(assignmentId) {
  assignmentList.remove((a) => a.assignment_id === assignmentId, {
    message: "Assignment revoked.",
    url: `${API_BASE}/api/admin/assignments/${assignmentId}`,
  });
}

// --- 4. MODALS & ACTIONS ---

function openModal(id) {
  document.getElementById(id).classList.remove("hidden");
}

function closeModal(id) {
  document.getElementById(id).classList.add("hidden");
  amiClearErrors(document.getElementById(id));
}

amiPasswordRules("add-user-password", () => ({
  name: document.getElementById("add-user-name").value,
  email: document.getElementById("add-user-email").value,
}));

async function submitUser() {
  const nameInput = document.getElementById("add-user-name").value;
  const emailInput = document.getElementById("add-user-email").value;
  const passwordInput =
    document.getElementById("add-user-password").value;
  const roleInput = document.getElementById("add-user-role").value;

  const btn = document.getElementById("submit-user-btn");
  const origText = btn.innerHTML;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';

  try {
    const response = await fetch(API_BASE + "/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: nameInput,
        email: emailInput,
        password: passwordInput,
        role: roleInput,
      }),
    });

    const data = await response.json();

    if (response.ok) {
      // Refresh the users list directly from DB to get the true ID and timestamp
      await Promise.all([refreshPeople(), userList.load(1)]);

      updateStats();
      populateSelects(); // Re-populate assignment dropdowns
      initCharts();

      showToast(
        "New user successfully added to the database!",
        "success",
      );
      closeModal("user-modal");
      document.getElementById("add-user-form").reset();
    } else {
      if (["email", "password"].includes(data.field)) amiFieldError(`add-user-${data.field}`, data.error);
      else showToast(data.error || "Failed to add user", "error");
    }
  } catch (e) {
    console.error(e);
    showToast("Server error. Could not add user.", "error");
  } finally {
    btn.innerHTML = origText;
  }
}

async function submitCompany() {
  const nameInput = document.getElementById("add-comp-name").value;
  const iconInput =
    document.getElementById("add-comp-icon").value || "fas fa-building";
  const descInput = document.getElementById("add-comp-desc").value;
  const bgInput =
    document.getElementById("add-comp-bg").value || "bg-blue-50";
  const colorInput =
    document.getElementById("add-comp-color").value || "text-blue-500";

  const btn = document.getElementById("submit-company-btn");
  const origText = btn.innerHTML;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';

  try {
    // POST to real database
    const response = await fetch(API_BASE + "/api/companies", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        company_name: nameInput,
        description: descInput,
        icon_class: iconInput,
        bg_color: bgInput,
        text_color: colorInput,
      }),
    });

    const data = await response.json();

    if (response.ok) {
      // Refresh companies list
      const compRes = await fetch(`${API_BASE}/api/companies`);
      if (compRes.ok) state.companies = await compRes.json();

      updateStats();
      renderCompanies();
      populateSelects();

      showToast("Company successfully added to database!", "success");
      closeModal("company-modal");
      document.getElementById("add-comp-form").reset();
    } else {
      showToast(data.error || "Failed to add company", "error");
    }
  } catch (e) {
    console.error(e);
    showToast("Server error. Could not add company.", "error");
  } finally {
    btn.innerHTML = origText;
  }
}

const QUESTION_FIELDS = {
  topic: "modal-q-topic", difficulty: "modal-q-difficulty", question_text: "modal-q-text", code: "modal-q-code",
  option_a: "modal-q-opt-a", option_b: "modal-q-opt-b", option_c: "modal-q-opt-c", option_d: "modal-q-opt-d",
  correct_answer: "modal-q-answer", explanation: "modal-q-explanation",
};
let editedQuestionId = null;

/** Without an id: a new question. */
function openQuestionModal(questionId = null) {
  const question = questionId ? state.questions.find((q) => q.question_id === questionId) : null;
  editedQuestionId = question ? questionId : null;
  const values = question || { difficulty: "Medium", correct_answer: "0" };
  for (const [name, id] of Object.entries(QUESTION_FIELDS)) document.getElementById(id).value = values[name] ?? "";
  document.getElementById("modal-q-company").value = document.getElementById("q-company-filter").value;
  document.getElementById("question-modal-title").innerText = question ? "Edit Question" : "Add Question to Bank";
  document.getElementById("q-submit-btn").innerText = question ? "Save Changes" : "Add Question";
  openModal("question-modal");
}

async function submitQuestion() {
  const payload = { company_id: document.getElementById("modal-q-company").value };
  for (const [name, id] of Object.entries(QUESTION_FIELDS)) payload[name] = document.getElementById(id).value;

  const btn = document.getElementById("q-submit-btn");
  const label = btn.innerText;
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  try {
    const res = await fetch(`${API_BASE}/api/questions${editedQuestionId ? "/" + editedQuestionId : ""}`, {
      method: editedQuestionId ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Please try again.");
    closeModal("question-modal");
    showToast(editedQuestionId ? "Question updated." : "Question added to the bank.", "success");
    document.getElementById("q-company-filter").value = payload.company_id;
    renderQuestions();
  } catch (err) {
    showToast("The question was not saved. " + err.message, "error");
  } finally {
    btn.disabled = false;
    btn.innerText = label;
  }
}

/** Students still see a removed question in the results of quizzes they already took. */
function deleteQuestion(questionId) {
  removedQuestions.add(questionId);
  drawQuestions();
  amiUndo({
    message: "Question removed from future quizzes.",
    url: `${API_BASE}/api/questions/${questionId}`,
    restore: () => {
      removedQuestions.delete(questionId);
      drawQuestions();
    },
  });
}

async function assignMentor() {
  const mId = document.getElementById("assign-mentor-select").value;
  const sId = document.getElementById("assign-student-select").value;

  if (!amiRequire("assign-mentor-select", "assign-student-select")) return;

  // Optimistic UI — disable the button while saving
  const submitBtn = document.querySelector(
    "#sec-mentors form button[type='submit']",
  );
  const origLabel = submitBtn ? submitBtn.innerHTML : "";
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML =
      '<i class="fas fa-spinner fa-spin mr-1"></i> Assigning...';
  }

  try {
    const res = await fetch(`${API_BASE}/api/admin/assignments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mentor_id: Number(mId),
        student_id: Number(sId),
      }),
    });

    const data = await res.json();

    if (!res.ok) {
      showToast(data.error || "Failed to assign mentor.", "error");
      return;
    }

    await assignmentList.load(1);
    showToast("Mentor assigned and saved to database!", "success");

    // Reset selects
    document.getElementById("assign-mentor-select").value = "";
    document.getElementById("assign-student-select").value = "";
  } catch (err) {
    console.error(err);
    showToast("Server error. Could not assign mentor.", "error");
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = origLabel;
    }
  }
}

/** For someone who lost both their phone and their recovery codes. */
async function resetTwoFactor(userId, name) {
  if (!confirm(`Turn off two-step sign-in for ${name}? Do this only if you are sure the request really comes from them: afterwards the password alone is enough to sign in.`)) return;
  try {
    const res = await fetch(`${API_BASE}/api/admin/users/${userId}/two-factor`, { method: "DELETE" });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Please try again.");
    showToast(`Two-step sign-in is off for ${name}.`, "success");
    userList.load();
  } catch (err) {
    showToast("Nothing was changed. " + err.message, "error");
  }
}

function jumpToQuestions(companyId) {
  navigate("questions");
  document.getElementById("q-company-filter").value = companyId;
  renderQuestions();
}

// --- 5. UTILITY & CHARTS ---

function showToast(message, type = "info") {
  const container = document.getElementById("toast-container");
  const toast = document.createElement("div");

  const colors = {
    success: "bg-green-500",
    error: "bg-red-500",
    info: "bg-indigo-500",
  };

  toast.className = `${colors[type]} text-white px-6 py-3 rounded shadow-lg fade-in flex items-center gap-3`;
  toast.innerHTML = `
          <i class="fas ${type === "success" ? "fa-check-circle" : type === "error" ? "fa-exclamation-circle" : "fa-info-circle"}"></i>
          <span class="font-medium text-sm">${escapeHtml(message)}</span>
      `;

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(-10px)";
    toast.style.transition = "all 0.3s ease";
    setTimeout(() => toast.remove(), 300);
  }, type === "error" ? 6000 : 3000);
}

async function saveProfile() {
  const name    = document.getElementById("prof-name").value.trim();
  const course  = document.getElementById("prof-course").value.trim();
  const college = document.getElementById("prof-college").value.trim();
  const phone   = document.getElementById("prof-phone").value.trim();
  const city    = document.getElementById("prof-city").value.trim();

  if (!amiRequire("prof-name")) return;

  const saveBtn = document.getElementById("profile-save-btn");
  const origHTML = saveBtn ? saveBtn.innerHTML : "";
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  }

  try {
    const res = await fetch(`${API_BASE}/api/users/${state.currentUser.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, course, college, phone, city }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Server error ${res.status}`);
    }

    const saved = await res.json();

    const updated = {
      ...state.currentUser,
      name:    saved.name,
      course:  saved.course  || "",
      college: saved.college || "",
      phone:   saved.phone   || "",
      city:    saved.city    || "",
    };
    localStorage.setItem("ami_user", JSON.stringify(updated));
    state.currentUser = updated;

    const els = {
      "profile-name-display": "innerText",
      "header-user-name":     "innerText",
      "sidebar-user-name":    "textContent",
    };
    Object.entries(els).forEach(([id, prop]) => {
      const el = document.getElementById(id);
      if (el) el[prop] = saved.name;
    });

    const avatarUrl = `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(saved.name)}`;
    ["header-avatar","profile-avatar","sidebar-avatar"].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.src = avatarUrl;
    });

    showToast("Profile saved to database!", "success");

  } catch (err) {
    showToast("Failed to save: " + err.message, "error");
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.innerHTML = origHTML;
    }
  }
}

function logout() {
  const overlay = document.createElement("div");
  overlay.id = "logout-confirm-overlay";
  overlay.style.cssText = `
    position:fixed;inset:0;z-index:99999;
    display:flex;align-items:center;justify-content:center;
    background:rgba(0,0,0,0.55);backdrop-filter:blur(4px);
    animation:fadeInOverlay 0.18s ease;
  `;
  overlay.innerHTML = `
    <div style="
      background:var(--surface);border:1px solid var(--border-strong);
      border-radius:20px;padding:32px 28px;width:320px;max-width:90vw;
      box-shadow:0 24px 60px rgba(0,0,0,0.4);
      animation:slideUpModal 0.22s cubic-bezier(0.16,1,0.3,1);
      text-align:center;
    ">
      <div style="
        width:52px;height:52px;border-radius:14px;margin:0 auto 16px;
        background:rgba(239,68,68,0.12);display:flex;align-items:center;justify-content:center;
      ">
        <i class="fas fa-sign-out-alt" style="font-size:22px;color: var(--text-bad);"></i>
      </div>
      <h3 style="font-family:var(--font-display,'Space Grotesk'),sans-serif;font-size:17px;font-weight:700;color:var(--fg);margin:0 0 8px;">End Admin Session?</h3>
      <p style="font-size:13px;color:var(--fg-mute);margin:0 0 24px;line-height:1.5;">You'll be returned to the login screen. All platform data is auto-saved.</p>
      <div style="display:flex;gap:10px;">
        <button data-onclick="removeElement('logout-confirm-overlay')"
          style="flex:1;padding:10px;border-radius:10px;border:1px solid var(--border-strong);background:var(--surface-2);color:var(--fg);font-size:14px;font-weight:600;cursor:pointer;transition:background 0.15s;"
          data-hover="surface-2">
          Cancel
        </button>
        <button data-onclick="confirmLogout()"
          style="flex:1;padding:10px;border-radius:10px;border:none;background:#ef4444;color:#fff;font-size:14px;font-weight:600;cursor:pointer;transition:background 0.15s;"
          data-hover="red-dark">
          Log Out
        </button>
      </div>
    </div>
    <style>
      @keyframes fadeInOverlay { from{opacity:0} to{opacity:1} }
      @keyframes slideUpModal  { from{opacity:0;transform:translateY(18px)} to{opacity:1;transform:translateY(0)} }
    </style>
  `;
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) overlay.remove();
  });
  document.body.appendChild(overlay);
}

function confirmLogout() {
  const overlay = document.getElementById("logout-confirm-overlay");
  if (overlay) overlay.remove();
  showToast("Ending admin session...", "info");
  window.amiLogout();
  setTimeout(() => {
    document.body.innerHTML = `<div style="height:100vh;display:flex;align-items:center;justify-content:center;background:var(--bg,#020817);"><p style="font-family:var(--font-display,'Space Grotesk'),sans-serif;font-size:18px;font-weight:600;color:var(--fg-mute,#707895);">Redirecting to login…</p></div>`;
    setTimeout(() => { window.location.href = "index.html"; }, 500);
  }, 1000);
}

function loadLatency() {
  const body = document.getElementById("latency-table-body");
  body.innerHTML = amiSkeleton("row", 3, 3);
  return amiPart("latency-table-body", async () => {
    const rows = (await amiGet("/api/admin/latency")).slice(0, 8);
    body.innerHTML = rows.map((r) => `
      <tr>
        <td class="px-4 py-3 font-mono text-xs">${escapeHtml(r.route)}</td>
        <td class="px-4 py-3 text-right">${r.requests.toLocaleString()}</td>
        <td class="px-4 py-3 text-right font-semibold ${r.slow ? "text-red-600" : ""}">${r.p95_ms.toLocaleString()} ms${r.slow ? " (slow)" : ""}</td>
      </tr>`).join("") || '<tr><td colspan="3" class="px-4 py-6 text-center text-slate-500">No requests measured yet.</td></tr>';
  });
}

let usageChartInstance = null;
let distChartInstance = null;

async function initCharts() {
  try {
    await amiCharts();
  } catch (_) {
    return; // the numbers above the charts are still there
  }

  // Usage Chart (Line)
  const usageCanvas = document.getElementById("usageChart");
  const distCanvas = document.getElementById("userDistChart");
  if (!usageCanvas || !distCanvas) return;

  const ctxUsage = usageCanvas.getContext("2d");
  if (usageChartInstance) usageChartInstance.destroy();
  usageChartInstance = new Chart(ctxUsage, {
    type: "line",
    data: {
      labels: state.stats.attempts_by_day.map((d) =>
        new Date(d.day + "T00:00:00").toLocaleDateString(undefined, { weekday: "short" })),
      datasets: [
        {
          label: "Assessments Taken",
          data: state.stats.attempts_by_day.map((d) => d.count),
          borderColor: "#4f46e5",
          backgroundColor: "rgba(79, 70, 229, 0.1)",
          tension: 0.4,
          fill: true,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
    },
  });

  // User Distribution Chart (Bar/Histogram)
  const ctxDist = distCanvas.getContext("2d");
  if (distChartInstance) distChartInstance.destroy();
  distChartInstance = new Chart(ctxDist, {
    type: "bar",
    data: {
      labels: ["Students", "Mentors", "Admins"],
      datasets: [
        {
          label: "Total Users",
          data: [
            state.stats.students,
            state.stats.mentors,
            state.stats.admins,
          ],
          backgroundColor: ["#3b82f6", "#8b5cf6", "#ef4444"],
          borderWidth: 0,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      scales: {
        y: {
          beginAtZero: true,
          ticks: { precision: 0 },
        },
      },
      plugins: {
        legend: { display: false },
      },
    },
  });
}
// ==========================================
// ADMIN: AI RESUME OCR
// ==========================================
async function loadAdminOCR() {
  const btn = document.getElementById("admin-ocr-btn");
  btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-2"></i>Loading...';
  btn.disabled = true;
  await adminOcrList.load();
  btn.innerHTML = '<i class="fas fa-robot mr-2"></i>Refresh';
  btn.disabled = false;
}

const adminOcrList = amiPagedList({
  url: (page) => amiListUrl("/api/admin/resumes-ocr", { page }),
  pager: "admin-ocr-pager",
  placeholder: () => (document.getElementById("admin-ocr-results").innerHTML = `<div class="p-6 space-y-3">${amiSkeleton("line", 4)}</div>`),
  box: "admin-ocr-results",
  render: renderAdminOCR,
});

let adminOcrRefresh = null;

function renderAdminOCR({ items: data, total, pending }) {
  const results = document.getElementById("admin-ocr-results");
  // Results appear as the server finishes them
  clearTimeout(adminOcrRefresh);
  if (pending) {
    adminOcrRefresh = setTimeout(() => {
      if (!document.getElementById("sec-ocr").classList.contains("hidden")) adminOcrList.load();
    }, 5000);
  }

    if (total === 0) {
      results.innerHTML =
        '<div class="p-12 text-center text-slate-400"><i class="fas fa-inbox text-3xl mb-3 block"></i><p>No student resumes found in the system.</p></div>';
      return;
    }

    const rows = data
      .map(
        (d) => `
      <tr class="hover:bg-slate-50 transition-colors">
        <td class="px-4 py-3 font-semibold text-slate-800 text-sm">${escapeHtml(d.student_name)}</td>
        <td class="px-4 py-3 text-xs text-slate-500">${escapeHtml(d.student_email)}</td>
        <td class="px-4 py-3 text-xs text-slate-600 max-w-[140px] truncate">${escapeHtml(d.education || "—")}</td>
        <td class="px-4 py-3 text-xs text-slate-600 max-w-[160px]">${escapeHtml(Array.isArray(d.skills) ? d.skills.slice(0, 4).join(", ") : d.skills || "—")}</td>
        <td class="px-4 py-3 text-xs text-slate-600 max-w-[140px] truncate">${escapeHtml(Array.isArray(d.projects) ? d.projects.slice(0, 2).join(", ") : "—")}</td>
        <td class="px-4 py-3 text-center">
          ${
            d.gemini_score != null
              ? `<span class="px-2 py-1 rounded-full text-xs font-bold ${d.gemini_score >= 70 ? "bg-green-100 text-green-700" : d.gemini_score >= 50 ? "bg-yellow-100 text-yellow-700" : "bg-red-100 text-red-700"}">${escapeHtml(d.gemini_score)}/100</span>`
              : '<span class="text-fg-mute text-xs">N/A</span>'
          }
        </td>
        <td class="px-4 py-3 text-center">
          <button data-onclick="adminViewResume(${Number(d.resume_id)}, ${jsArg(d.resume_name || "Resume")})"
            class="px-2 py-1 bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white rounded-lg text-xs transition flex items-center gap-1 mx-auto">
            <i class="fas fa-eye"></i> View
          </button>
        </td>
      </tr>`,
      )
      .join("");

    results.innerHTML = `
      <div class="p-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
        <div>
          <p class="text-sm font-bold text-slate-700">${total} resume${total !== 1 ? "s" : ""}</p>
          <p class="text-xs text-slate-400 mt-0.5">${pending ? `<i class="fas fa-spinner fa-spin"></i> ${pending} being analysed. This list updates by itself.` : "All analysed. New uploads are picked up when you press Refresh."}</p>
        </div>
        <button data-onclick="exportAdminOCRCSV()"
          class="px-3 py-2 bg-green-50 text-green-700 hover:bg-green-600 hover:text-white rounded-xl text-xs font-medium transition flex items-center gap-2">
          <i class="fas fa-download"></i> Export CSV
        </button>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse">
          <thead>
            <tr class="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider border-b border-slate-200">
              <th class="px-4 py-3 font-semibold">Student</th>
              <th class="px-4 py-3 font-semibold">Email</th>
              <th class="px-4 py-3 font-semibold">Education</th>
              <th class="px-4 py-3 font-semibold">Skills</th>
              <th class="px-4 py-3 font-semibold">Projects</th>
              <th class="px-4 py-3 font-semibold text-center">Ami-Bridge AI Score</th>
              <th class="px-4 py-3 font-semibold text-center">Resume</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100 text-sm">${rows}</tbody>
        </table>
      </div>`;
}

async function exportAdminOCRCSV() {
  let data;
  try {
    data = await adminOcrList.all();
  } catch (err) {
    showToast(err.message, "error");
    return;
  }
  const cols = [
    "student_name",
    "student_email",
    "education",
    "skills",
    "experience",
    "projects",
    "certifications",
    "gemini_score",
  ];
  const header = cols.join(",");
  const rows = data
    .map((d) =>
      cols
        .map((c) => {
          const v = Array.isArray(d[c]) ? d[c].join("; ") : (d[c] ?? "");
          return `"${String(v).replace(/"/g, '""')}"`;
        })
        .join(","),
    )
    .join("\n");
  const blob = new Blob([header + "\n" + rows], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "ami_bridge_resume_ocr.csv";
  a.click();
}

function adminViewResume(resumeId, name) {
  document.getElementById("admin-pdf-title").textContent =
    name || "Resume";
  document.getElementById("admin-pdf-iframe").src =
    `${API_BASE}/api/resume/${resumeId}/view`;
  document.getElementById("admin-pdf-modal").classList.remove("hidden");
  document.body.style.overflow = "hidden";
}

function adminClosePdf() {
  document.getElementById("admin-pdf-modal").classList.add("hidden");
  document.getElementById("admin-pdf-iframe").src = "";
  document.body.style.overflow = "";
}

// ==========================================
// ADMIN: BULK REGISTER VIA CSV
// ==========================================
function adminHandleCSVDrop(e) {
  e.preventDefault();
  document
    .getElementById("admin-csv-drop")
    .classList.remove("dragover");
  if (e.dataTransfer.files[0]) adminProcessCSV(e.dataTransfer.files[0]);
}

function adminHandleCSVUpload(e) {
  if (e.target.files[0]) adminProcessCSV(e.target.files[0]);
}

async function adminProcessCSV(file) {
  const div = document.getElementById("admin-bulk-result");
  div.innerHTML =
    '<div class="flex items-center gap-2 text-slate-500 text-sm p-4"><i class="fas fa-spinner fa-spin"></i> Processing CSV and registering students...</div>';
  div.classList.remove("hidden");

  const formData = new FormData();
  formData.append("csvFile", file);

  try {
    const res = await fetch(`${API_BASE}/api/admin/bulk-register`, {
      method: "POST",
      body: formData,
    });
    const data = await res.json();

    if (!res.ok) {
      div.innerHTML = `<div class="p-4 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm">
        <p class="font-bold mb-1"><i class="fas fa-exclamation-triangle mr-1"></i> Error</p>
        <p>${escapeHtml(data.error)}</p>
        ${data.hint ? `<p class="text-xs mt-1 text-red-500">${escapeHtml(data.hint)}</p>` : ""}
      </div>`;
      return;
    }

    const successList = data.details.success
      .map(
        (s) =>
          `<li class="text-green-700 text-xs py-0.5 border-b border-green-100 last:border-0">${escapeHtml(s.name)} — ${escapeHtml(s.email)}</li>`,
      )
      .join("");
    const skipList = data.details.skipped
      .map(
        (s) =>
          `<li class="text-yellow-700 text-xs py-0.5">${escapeHtml(s.email)} — ${escapeHtml(s.reason)}</li>`,
      )
      .join("");
    const failList = data.details.failed
      .map(
        (s) =>
          `<li class="text-red-700 text-xs py-0.5">${escapeHtml(s.email)} — ${escapeHtml(s.reason)}</li>`,
      )
      .join("");

    div.innerHTML = `
      <div class="space-y-4">
        <div class="grid grid-cols-3 gap-4 text-center">
          <div class="bg-green-50 border border-green-200 rounded-xl p-4">
            <p class="text-3xl font-black text-green-700">${data.created}</p>
            <p class="text-xs text-green-600 font-medium mt-1">✅ Created</p>
          </div>
          <div class="bg-yellow-50 border border-yellow-200 rounded-xl p-4">
            <p class="text-3xl font-black text-yellow-700">${data.skipped}</p>
            <p class="text-xs text-yellow-600 font-medium mt-1">⚠️ Skipped</p>
          </div>
          <div class="bg-red-50 border border-red-200 rounded-xl p-4">
            <p class="text-3xl font-black text-red-700">${data.failed}</p>
            <p class="text-xs text-red-600 font-medium mt-1">❌ Failed</p>
          </div>
        </div>
        ${
          successList
            ? `<div class="bg-green-50 border border-green-200 rounded-xl p-4">
          <p class="text-xs font-bold text-green-700 mb-2 uppercase tracking-wide">Created Students</p>
          <ul class="max-h-40 overflow-y-auto">${successList}</ul>
        </div>`
            : ""
        }
        ${
          skipList
            ? `<div class="bg-yellow-50 border border-yellow-200 rounded-xl p-3">
          <p class="text-xs font-bold text-yellow-700 mb-1">Skipped</p><ul>${skipList}</ul>
        </div>`
            : ""
        }
        ${
          failList
            ? `<div class="bg-red-50 border border-red-200 rounded-xl p-3">
          <p class="text-xs font-bold text-red-700 mb-1">Failed</p><ul>${failList}</ul>
        </div>`
            : ""
        }
      </div>`;

    showToast(
      `${data.created} students registered successfully!`,
      "success",
    );

    // Refresh user list
    await Promise.all([refreshPeople(), userList.load(1), assignmentList.load(1)]);
    updateStats();
    populateSelects();
  } catch (err) {
    div.innerHTML = `<div class="p-4 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm">Error: ${escapeHtml(err.message)}</div>`;
  }
}

function adminDownloadSampleCSV(e) {
  e.preventDefault();
  const csv =
    "name,email,password,mentor_email\nRahul Sharma,rahul@yourcollege.edu,Mango-River7!sky,mentor@yourcollege.edu\nPriya Singh,priya@yourcollege.edu,Paper#Cloud92kite,\nAmit Kumar,amit@yourcollege.edu,Lamp+Forest38tea,mentor@yourcollege.edu\n";
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = "sample_students.csv";
  a.click();
}

// Inject OCR and Bulk Register sections into main on load
(() => {
  const main = document.querySelector("main > div");
  if (!main) return;

  // --- OCR SECTION ---
  const ocrSection = document.createElement("div");
  ocrSection.id = "sec-ocr";
  ocrSection.className =
    "section-container hidden fade-in max-w-7xl mx-auto";
  ocrSection.innerHTML = `
    <div class="mb-6 flex items-center justify-between flex-wrap gap-4">
      <div>
        <h2 class="text-2xl font-bold" style="font-family:var(--font-display);letter-spacing:-0.3px;">Ami-Bridge AI Resume OCR</h2>
        <p class="text-fg-mute mt-1">Ami-Bridge AI extracts structured data from every student resume in the system.</p>
      </div>
      <button id="admin-ocr-btn" data-onclick="loadAdminOCR()"
        class="px-5 py-2.5 bg-purple-600 text-white rounded-xl font-semibold hover:bg-purple-700 transition flex items-center gap-2 shadow-sm">
        <i class="fas fa-robot"></i> Run AI Extraction
      </button>
    </div>
    <div id="admin-ocr-pager" class="ami-pager hidden"></div>
    <div id="admin-ocr-results" class="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
      <div class="p-12 text-center text-slate-400">
        <i class="fas fa-robot text-5xl mb-4 block text-slate-300"></i>
        <p class="font-semibold text-slate-500">Click "Run AI Extraction" to analyze all resumes</p>
        <p class="text-sm mt-1">Previously analyzed resumes use cached results for speed.</p>
      </div>
    </div>`;
  main.appendChild(ocrSection);

  // --- BULK REGISTER SECTION ---
  const bulkSection = document.createElement("div");
  bulkSection.id = "sec-bulkregister";
  bulkSection.className =
    "section-container hidden fade-in max-w-3xl mx-auto";
  bulkSection.innerHTML = `
    <div class="mb-6">
      <h2 class="text-2xl font-bold" style="font-family:var(--font-display);letter-spacing:-0.3px;">Bulk Register Students</h2>
      <p class="text-fg-mute mt-1">Upload a CSV to create multiple student accounts at once. Mentors can be auto-assigned.</p>
    </div>
    <div class="bg-white rounded-2xl shadow-sm border border-slate-200 p-8 space-y-6">
      <div class="csv-format-card">
        <p class="csv-format-title font-bold mb-2 flex items-center gap-2"><i class="fas fa-info-circle"></i> CSV Format</p>
        <p class="csv-format-text text-sm">Required columns: <code class="csv-format-code">name, email, password</code></p>
        <p class="csv-format-text text-sm mt-1">Optional: <code class="csv-format-code">mentor_email</code> - auto-assigns student to that mentor on creation.</p>
        <a href="#" data-onclick="adminDownloadSampleCSV(event)" class="csv-format-link inline-flex items-center gap-2 mt-3 text-sm font-semibold underline">
          <i class="fas fa-download"></i> Download Sample CSV
        </a>
      </div>
      <div id="admin-csv-drop"
        class="csv-dropzone p-12 text-center cursor-pointer"
        data-onclick="clickOn('admin-csv-input')"
        data-ondragover="dragOver(event, this)"
        data-ondragleave="dragLeave(this)"
        data-ondrop="adminHandleCSVDrop(event)">
        <i class="fas fa-file-csv text-5xl text-slate-300 mb-4 block"></i>
        <p class="font-semibold text-slate-600 text-lg">Drag & drop your CSV here</p>
        <p class="text-sm text-slate-400 mt-1">or click to browse files</p>
        <p class="text-xs text-slate-400 mt-2">Max file size: 2MB</p>
        <input type="file" id="admin-csv-input" class="hidden" accept=".csv" data-onchange="adminHandleCSVUpload(event)" />
      </div>
      <div id="admin-bulk-result" class="hidden"></div>
    </div>`;
  main.appendChild(bulkSection);

  // --- PDF VIEWER MODAL ---
  const pdfModal = document.createElement("div");
  pdfModal.id = "admin-pdf-modal";
  pdfModal.className =
    "hidden fixed inset-0 bg-black bg-opacity-75 z-50 flex items-center justify-center p-4";
  pdfModal.innerHTML = `
    <div class="bg-white rounded-2xl shadow-2xl w-full max-w-4xl h-[90vh] flex flex-col">
      <div class="flex items-center justify-between p-4 border-b border-slate-200 shrink-0">
        <h3 class="font-bold text-slate-800 flex items-center gap-2">
          <i class="fas fa-file-pdf text-red-500"></i>
          <span id="admin-pdf-title">Resume</span>
        </h3>
        <button data-onclick="adminClosePdf()" class="px-3 py-1.5 bg-red-50 hover:bg-red-500 hover:text-white text-red-600 rounded-lg text-sm flex items-center gap-2 transition">
          <i class="fas fa-times"></i> Close
        </button>
      </div>
      <div class="flex-1 overflow-hidden">
        <iframe id="admin-pdf-iframe" class="w-full h-full border-0"></iframe>
      </div>
    </div>`;
  document.body.appendChild(pdfModal);
})();
    
// ── LOCAL INTERNSHIPS ─────────────────────────────────────────────────
state.internships = [];

window.adminInternshipList = amiPagedList({
  url: (page) => amiListUrl("/api/internships", {
    page,
    search: document.getElementById("admin-intern-search").value.trim(),
    type: document.getElementById("admin-intern-filter").value,
  }),
  pager: "admin-internship-pager",
  placeholder: () => (document.getElementById("admin-internship-list").innerHTML = amiSkeleton("card", 6)),
  box: "admin-internship-list",
  render: renderAdminInternships,
});
window.searchAdminInternships = amiDebounce(() => adminInternshipList.load(1));

function renderAdminInternships({ items, total, paid, unpaid }) {
  state.internships = items;
  const list   = document.getElementById("admin-internship-list");
  const stats  = document.getElementById("admin-intern-stats");
  const isFiltered = document.getElementById("admin-intern-search").value.trim() || document.getElementById("admin-intern-filter").value !== "all";

  // Stats
  stats.classList.toggle("hidden", total === 0);
  document.getElementById("admin-stat-total").textContent = total + " listing" + (total !== 1 ? "s" : "");
  document.getElementById("admin-stat-paid").textContent = paid + " Paid";
  document.getElementById("admin-stat-unpaid").textContent = unpaid + " Unpaid";

  if (items.length === 0) {
    list.innerHTML = `<div class="intern-empty-state">
      <div class="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4" style="background:var(--surface-2);">
        <i class="fas fa-briefcase text-3xl" style="color:var(--fg-mute);opacity:0.5;"></i></div>
      <p class="font-semibold" style="color:var(--fg-soft);">${isFiltered ? "No matching internships" : "No internships yet"}</p>
      <p style="color:var(--fg-mute);font-size:13px;margin-top:4px;">${isFiltered ? "Try another search or choose All Types." : 'Click "Add Internship" to post the first listing.'}</p></div>`;
    return;
  }

  list.innerHTML = items.map(i => {
    const isPaid    = i.type === "paid";
    const badgeCls  = isPaid ? "intern-badge-paid" : "intern-badge-unpaid";
    const badgeTxt  = isPaid ? "Paid" : "Unpaid";
    const activeCls = i.is_active ? "intern-badge-active" : "intern-badge-inactive";
    const activeTxt = i.is_active ? "Active" : "Inactive";
    const stipendHtml = i.stipend
      ? `<span class="intern-meta-item"><i class="fas fa-indian-rupee-sign" style="color:#22c55e;"></i>${escapeHtml(i.stipend)}</span>`
      : "";

    return `
    <div class="intern-grid-card">
      <div class="intern-grid-card__header">
        <div class="intern-grid-card__icon">
          <i class="fas fa-building"></i>
        </div>
        <div class="intern-grid-card__badges">
          <span class="intern-badge ${badgeCls}">${badgeTxt}</span>
          <span class="intern-badge ${activeCls}">${activeTxt}</span>
        </div>
      </div>
      <div class="intern-grid-card__body">
        <h3 class="intern-grid-card__role">${escapeHtml(i.role)}</h3>
        <p class="intern-grid-card__company">${escapeHtml(i.company_name)}</p>
        <div class="intern-grid-card__meta">
          <span class="intern-meta-item"><i class="fas fa-map-marker-alt"></i>${escapeHtml(i.location)}</span>
          <span class="intern-meta-item"><i class="fas fa-clock"></i>${escapeHtml(i.duration)}</span>
          ${stipendHtml}
          <span class="intern-meta-item"><i class="fas fa-envelope"></i>${escapeHtml(i.apply_contact)}</span>
        </div>
        <p class="intern-grid-card__desc">${escapeHtml(i.description)}</p>
        ${i.requirements ? `<p class="intern-grid-card__req"><span>Req:</span> ${escapeHtml(i.requirements)}</p>` : ""}
      </div>
      <div class="intern-grid-card__footer">
        <button data-onclick="editInternship(${i.internship_id})" title="Edit" class="intern-action-btn edit">
          <i class="fas fa-edit text-sm"></i>
        </button>
        <button data-onclick="deleteInternship(${i.internship_id})" title="Delete" class="intern-action-btn delete">
          <i class="fas fa-trash-alt text-sm"></i>
        </button>
      </div>
    </div>`;
  }).join("");
}

function openInternModal(data) {
  document.getElementById("intern-edit-id").value       = data?.internship_id || "";
  document.getElementById("intern-company").value       = data?.company_name  || "";
  document.getElementById("intern-role").value          = data?.role          || "";
  document.getElementById("intern-location").value      = data?.location      || "";
  document.getElementById("intern-duration").value      = data?.duration      || "";
  document.getElementById("intern-type").value          = data?.type          || "unpaid";
  document.getElementById("intern-stipend").value       = data?.stipend       || "";
  document.getElementById("intern-desc").value          = data?.description   || "";
  document.getElementById("intern-requirements").value  = data?.requirements  || "";
  document.getElementById("intern-contact").value       = data?.apply_contact || "";
  document.getElementById("intern-modal-title").textContent = data ? "Edit Internship" : "Add Internship";
  openModal("internship-modal");
}

function editInternship(id) {
  const data = state.internships.find(i => i.internship_id === id);
  if (data) openInternModal(data);
}

async function submitInternship() {
  const id = document.getElementById("intern-edit-id").value;
  const payload = {
    company_name:  document.getElementById("intern-company").value.trim(),
    role:          document.getElementById("intern-role").value.trim(),
    location:      document.getElementById("intern-location").value.trim(),
    duration:      document.getElementById("intern-duration").value.trim(),
    type:          document.getElementById("intern-type").value,
    stipend:       document.getElementById("intern-stipend").value.trim(),
    description:   document.getElementById("intern-desc").value.trim(),
    requirements:  document.getElementById("intern-requirements").value.trim(),
    apply_contact: document.getElementById("intern-contact").value.trim(),
    is_active:     true,
  };
  if (!amiRequire("intern-company", "intern-role", "intern-location", "intern-duration", "intern-desc", "intern-contact")) return;
  const btn = document.getElementById("intern-submit-btn");
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  try {
    const url = id ? `${API_BASE}/api/internships/${id}` : `${API_BASE}/api/internships`;
    const method = id ? "PUT" : "POST";
    const res = await fetch(url, { method, headers: {"Content-Type":"application/json"}, body: JSON.stringify(payload) });
    if (!res.ok) { const e = await res.json(); throw new Error(e.error || "Save failed"); }
    await adminInternshipList.load(id ? undefined : 1);
    closeModal("internship-modal");
    showToast(id ? "Internship updated!" : "Internship added!", "success");
    addNotification(
      (id ? "Internship listing updated: " : "New internship posted: ") + payload.role + " at " + payload.company_name,
      "success", "Internship " + (id ? "Updated" : "Posted")
    );
  } catch (err) {
    showToast("Error: " + err.message, "error");
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-save"></i> Save Internship';
  }
}

function deleteInternship(id) {
  adminInternshipList.remove((i) => i.internship_id === id, {
    message: "Internship deleted.",
    url: `${API_BASE}/api/internships/${id}`,
  });
}      


// ══════════════════════════════════════════════════════════════
// NOTIFICATION SYSTEM
// ══════════════════════════════════════════════════════════════
let _notifications = [];

function toggleNotifDropdown(e) {
  e.stopPropagation();
  const dd = document.getElementById("notif-dropdown");
  const isOpen = !dd.classList.contains("hidden");
  // Close any other open dropdowns first
  document.querySelectorAll("[id$='-dropdown']").forEach(d => d.classList.add("hidden"));
  if (!isOpen) {
    dd.classList.remove("hidden");
    renderNotifications();
    // Add click-outside listener
    setTimeout(() => document.addEventListener("click", closeNotifOnOutside), 0);
  }
}

function closeNotifOnOutside(e) {
  const wrapper = document.getElementById("notif-wrapper");
  if (wrapper && !wrapper.contains(e.target)) {
    document.getElementById("notif-dropdown").classList.add("hidden");
    document.removeEventListener("click", closeNotifOnOutside);
  }
}

function addNotification(message, type = "info", title = "") {
  const icons = {
    info:    { icon: "fa-info-circle",    color: "#3B82F6" },
    success: { icon: "fa-check-circle",   color: "#22C55E" },
    warning: { icon: "fa-exclamation-triangle", color: "#F59E0B" },
    error:   { icon: "fa-times-circle",   color: "#EF4444" },
    ai:      { icon: "fa-robot",          color: "#8B5CF6" },
  };
  const meta = icons[type] || icons.info;
  const now  = new Date();
  const timeStr = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  _notifications.unshift({
    id:      Date.now(),
    title:   title || (type === "ai" ? "AI Analysis" : type.charAt(0).toUpperCase() + type.slice(1)),
    message,
    icon:    meta.icon,
    color:   meta.color,
    time:    timeStr,
    read:    false,
  });

  // Keep max 20
  if (_notifications.length > 20) _notifications = _notifications.slice(0, 20);

  updateNotifBadge();
  renderNotifications();
}

function updateNotifBadge() {
  const unread = _notifications.filter(n => !n.read).length;
  const badge  = document.getElementById("notif-badge");
  const dot    = document.getElementById("notif-indicator");
  if (unread > 0) {
    badge.textContent = unread > 9 ? "9+" : unread;
    badge.style.display = "inline-block";
    dot.style.display = "block";
  } else {
    badge.style.display = "none";
    dot.style.display = "none";
  }
}

function markAllRead() {
  _notifications.forEach(n => n.read = true);
  updateNotifBadge();
  renderNotifications();
}

function dismissNotification(id) {
  _notifications = _notifications.filter(n => n.id !== id);
  updateNotifBadge();
  renderNotifications();
}

function renderNotifications() {
  const list = document.getElementById("notif-list");
  if (!list) return;

  if (_notifications.length === 0) {
    list.innerHTML = `
      <div style="text-align:center;padding:28px 20px;color:var(--fg-mute);">
        <i class="fas fa-bell-slash" style="font-size:28px;margin-bottom:8px;display:block;opacity:0.4;"></i>
        <p style="font-size:13px;font-weight:500;">No notifications yet</p>
      </div>`;
    return;
  }

  list.innerHTML = _notifications.map(n => `
    <div data-onclick="removeElement('notif-${n.id}')" id="notif-${n.id}"
      style="
        display:flex;align-items:flex-start;gap:12px;
        padding:11px 18px;
        background:${n.read ? "transparent" : "var(--surface-2)"};
        border-left:3px solid ${n.read ? "transparent" : n.color};
        transition:background 0.15s;cursor:pointer;
      "
      data-hover="surface-2"
    >
      <div style="width:32px;height:32px;border-radius:10px;background:${n.color}18;display:flex;align-items:center;justify-content:center;flex-shrink:0;margin-top:1px;">
        <i class="fas ${n.icon}" style="font-size:13px;color:${n.color};"></i>
      </div>
      <div style="flex:1;min-width:0;">
        <p style="font-weight:600;font-size:12.5px;color:var(--fg);margin-bottom:2px;">${escapeHtml(n.title)}</p>
        <p style="font-size:12px;color:var(--fg-soft);line-height:1.4;">${escapeHtml(n.message)}</p>
        <p style="font-size:10.5px;color:var(--fg-mute);margin-top:4px;">${n.time}</p>
      </div>
      <button data-onclick="event.stopPropagation();dismissNotification(${n.id})"
        style="background:none;border:none;color:var(--fg-mute);cursor:pointer;padding:2px 4px;border-radius:4px;font-size:11px;flex-shrink:0;"
        data-hover="red-text"
        title="Dismiss">
        <i class="fas fa-times"></i>
      </button>
    </div>`).join("");

  // Mark all as read after viewing
  setTimeout(() => {
    _notifications.forEach(n => n.read = true);
    updateNotifBadge();
  }, 1500);
}


// ════════════════════════════════════════════════════════════════
// NOTIFICATION SYSTEM
// ════════════════════════════════════════════════════════════════
const _notifState = { items: [], read: new Set() };

function _buildAdminNotifications() {
  const items = [];
  const now   = Date.now();
  const companies = state.companies || [];

  // 1. Unassigned students
  const unassigned = state.stats.unassigned_students;
  if (unassigned > 0) {
    items.push({
      id: "unassigned-students",
      icon: "fa-user-clock", color: "#F59E0B", bg: "#FFFBEB",
      title: unassigned + " student" + (unassigned > 1 ? "s" : "") + " unassigned",
      body: "These students have no mentor assigned yet.",
      action: () => navigate("mentors"),
      time: new Date(now - 3600000),
    });
  }

  // 2. Total platform stats
  const { students, mentors } = state.stats;
  if (students > 0) {
    items.push({
      id: "platform-stats",
      icon: "fa-chart-bar", color: "#2563EB", bg: "#EFF6FF",
      title: "Platform summary",
      body: students + " student" + (students > 1 ? "s" : "") + " and " + mentors + " mentor" + (mentors > 1 ? "s" : "") + " registered.",
      action: () => navigate("users"),
      time: new Date(now - 7200000),
    });
  }

  // 3. No companies set up
  if (companies.length === 0) {
    items.push({
      id: "no-companies",
      icon: "fa-building", color: "#DC2626", bg: "#FEF2F2",
      title: "No companies added",
      body: "Add interview questions by creating company profiles.",
      action: () => navigate("companies"),
      time: new Date(now - 86400000),
    });
  }

  // 4. Internships
  const internships = (state.internships || []).filter(i => i.is_active);
  items.push({
    id: "internships-count",
    icon: "fa-briefcase", color: "#059669", bg: "#ECFDF5",
    title: internships.length + " active internship listing" + (internships.length !== 1 ? "s" : ""),
    body: internships.length === 0
      ? "No internships posted yet. Add some for students."
      : "Students can see and apply to these listings.",
    action: () => navigate("internships"),
    time: new Date(now - 43200000),
  });

  items.sort((a,b) => b.time - a.time);
  _notifState.items = items.slice(0, 10);
  _renderNotifDropdown();
}

function _renderNotifDropdown() {
  const list   = document.getElementById("notif-list");
  const badge  = document.getElementById("notif-badge");
  const dot    = document.getElementById("notif-indicator");
  const items  = _notifState.items;
  const unread = items.filter(i => !_notifState.read.has(i.id)).length;
  if (unread > 0) {
    badge.textContent = unread; badge.style.display = "inline-block"; dot.style.display = "block";
  } else {
    badge.style.display = "none"; dot.style.display = "none";
  }
  if (items.length === 0) {
    list.innerHTML = `<div style="text-align:center;padding:32px 20px;color:var(--fg-mute);"><i class="fas fa-bell-slash" style="font-size:32px;margin-bottom:10px;display:block;opacity:0.35;"></i><p style="font-size:13px;font-weight:600;color:var(--fg-soft);">All caught up!</p></div>`;
    return;
  }
  list.innerHTML = items.map(item => {
    const isRead = _notifState.read.has(item.id);
    return `<div data-onclick="_handleNotifClick('${item.id}')" style="padding:12px 18px;display:flex;gap:12px;align-items:flex-start;cursor:pointer;transition:background 0.15s;background:${isRead ? "transparent" : "var(--surface-2)"};border-left:3px solid ${isRead?"transparent":item.color};" data-hover="surface-2">
      <div style="width:34px;height:34px;border-radius:10px;background:${item.bg};display:flex;align-items:center;justify-content:center;flex-shrink:0;">
        <i class="fas ${item.icon}" style="font-size:13px;color:${item.color};"></i>
      </div>
      <div style="flex:1;min-width:0;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
          <p style="font-size:13px;font-weight:${isRead?"500":"700"};color:var(--fg);line-height:1.3;">${escapeHtml(item.title)}</p>
          ${!isRead?`<span style="width:7px;height:7px;border-radius:50%;background:${item.color};flex-shrink:0;margin-top:4px;"></span>`:""}
        </div>
        <p style="font-size:12px;color:var(--fg-soft);margin-top:2px;line-height:1.4;">${escapeHtml(item.body)}</p>
        <p style="font-size:11px;color:var(--fg-mute);margin-top:4px;">${_timeAgo(item.time)}</p>
      </div>
    </div>`;
  }).join("");
}
function _handleNotifClick(id) {
  _notifState.read.add(id);
  const item = _notifState.items.find(i => i.id === id);
  if (item && item.action) item.action();
  closeNotifDropdown(); _renderNotifDropdown();
}
function _timeAgo(date) {
  const d = Math.floor((Date.now()-date)/1000);
  if(d<60) return "Just now"; if(d<3600) return Math.floor(d/60)+"m ago";
  if(d<86400) return Math.floor(d/3600)+"h ago"; return Math.floor(d/86400)+"d ago";
}
function toggleNotifDropdown(e) {
  e && e.stopPropagation();
  const dd = document.getElementById("notif-dropdown");
  const isHidden = dd.classList.contains("hidden");
  dd.classList.toggle("hidden");
  if (isHidden) setTimeout(() => document.addEventListener("click", _notifOutsideClick, {once:true}), 10);
}
function closeNotifDropdown() { document.getElementById("notif-dropdown").classList.add("hidden"); }
function _notifOutsideClick(e) {
  const w = document.getElementById("notif-wrapper");
  if (w && !w.contains(e.target)) { closeNotifDropdown(); }
  else setTimeout(() => document.addEventListener("click", _notifOutsideClick, {once:true}), 10);
}
function markAllRead() { _notifState.items.forEach(i => _notifState.read.add(i.id)); _renderNotifDropdown(); }


// ── CURSOR GLOW ──────────────────────────────────────────────
(function(){
  const glow = document.getElementById("cursor-glow");
  if (!glow) return;
  let rx=0,ry=0,cx=window.innerWidth/2,cy=window.innerHeight/2;
  const lerp=(a,b,t)=>a+(b-a)*t;
  document.addEventListener("mousemove",e=>{rx=e.clientX;ry=e.clientY;});
  (function loop(){
    cx=lerp(cx,rx,.1); cy=lerp(cy,ry,.1);
    glow.style.transform=`translate3d(${cx-240}px,${cy-240}px,0)`;
    requestAnimationFrame(loop);
  })();
})();

// ── THEME TOGGLE ─────────────────────────────────────────────
// ── THEME TOGGLE ─────────────────────────────────────────────
(function(){
  const btn = document.getElementById("theme-toggle-btn");
  if (!btn) return;
  // Apply saved preference immediately (FOUC already handled inline above)
  btn.addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme") || "dark";
    const next = cur === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("ami-theme", next);
  });
})();

// ── TOPBAR SCROLL EFFECT ──────────────────────────────────────
(function(){
  const bar = document.querySelector(".dash-topbar");
  if (!bar) return;
  const content = document.querySelector(".dash-content");
  if (!content) return;
  content.addEventListener("scroll", () => {
    bar.classList.toggle("scrolled", content.scrollTop > 8);
  });
})();

// ── SCROLL REVEAL ─────────────────────────────────────────────
(function(){
  const obs = new IntersectionObserver(entries => {
    entries.forEach(e => { if(e.isIntersecting) { e.target.classList.add("in"); obs.unobserve(e.target); } });
  }, {threshold:0.08});
  document.querySelectorAll(".reveal").forEach(el => obs.observe(el));
})();

/* ── MOBILE HAMBURGER DRAWER — runs after everything else ─── */
document.addEventListener("DOMContentLoaded", function () {
  // Only activate on mobile
  function isMobile() { return window.innerWidth <= 768; }

  const sidebar = document.querySelector(".dash-side");
  const topbar  = document.querySelector(".dash-topbar");
  if (!sidebar || !topbar) return;

  /* Create overlay */
  const overlay = document.createElement("div");
  overlay.className = "mob-overlay";
  document.body.appendChild(overlay);

  /* Create hamburger */
  const ham = document.createElement("button");
  ham.className = "mob-hamburger";
  ham.setAttribute("aria-label", "Open menu");
  ham.innerHTML = '<i class="fas fa-bars"></i>';
  topbar.insertBefore(ham, topbar.firstChild);

  function openDrawer() {
    sidebar.classList.add("mob-open");
    overlay.classList.add("active");
    ham.innerHTML = '<i class="fas fa-times"></i>';
    document.body.style.overflow = "hidden";
  }

  function closeDrawer() {
    sidebar.classList.remove("mob-open");
    overlay.classList.remove("active");
    ham.innerHTML = '<i class="fas fa-bars"></i>';
    document.body.style.overflow = "";
  }

  ham.addEventListener("click", function (e) {
    e.stopPropagation();
    sidebar.classList.contains("mob-open") ? closeDrawer() : openDrawer();
  });

  overlay.addEventListener("click", closeDrawer);

  /* Close drawer when any nav button is tapped */
  sidebar.querySelectorAll("nav button, .signout-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      if (isMobile()) setTimeout(closeDrawer, 150);
    });
  });

  /* On resize back to desktop, reset everything */
  window.addEventListener("resize", function () {
    if (!isMobile()) {
      sidebar.classList.remove("mob-open");
      overlay.classList.remove("active");
      sidebar.style.transform = "";
      document.body.style.overflow = "";
    }
  });
});
