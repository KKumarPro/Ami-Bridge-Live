// Inject OCR and Bulk Register sections into main dynamically
document.addEventListener("DOMContentLoaded", () => {
  const main = document.querySelector("main > div");
  if (!main) return;

  // OCR Section
  const ocrSection = document.createElement("div");
  ocrSection.id = "sec-ocr";
  ocrSection.className =
    "section-container hidden fade-in max-w-6xl mx-auto";
  ocrSection.innerHTML = `
  <div class="mb-6 flex items-center justify-between">
    <div>
      <h2 style="font-family:'Outfit',sans-serif;letter-spacing:-0.3px;" text-2xl font-bold text-slate-800" style="font-family:'Sora',sans-serif;letter-spacing:-0.3px;">Ami-Bridge AI Resume OCR</h2>
      <p class="text-fg-mute mt-1">Extract structured data from all your students' resumes using Ami-Bridge AI.</p>
    </div>
    <button data-onclick="loadOCRData()" id="ocr-run-btn"
      class="px-5 py-2.5 bg-purple-600 text-white rounded-xl font-medium hover:bg-purple-700 transition flex items-center gap-2">
      <i class="fas fa-robot"></i> Run AI Extraction
    </button>
  </div>
  <div id="ocr-pager" class="ami-pager hidden"></div>
  <div id="ocr-results" class="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
    <div class="p-10 text-center text-slate-400">
      <i class="fas fa-robot text-4xl mb-3 block text-slate-300"></i>
      <p class="font-medium">Click "Run AI Extraction" to analyze all student resumes.</p>
      <p class="text-sm mt-1">Results are cached after first run.</p>
    </div>
  </div>`;
  main.appendChild(ocrSection);

  // Bulk Register Section
  const bulkSection = document.createElement("div");
  bulkSection.id = "sec-bulkregister";
  bulkSection.className =
    "section-container hidden fade-in max-w-3xl mx-auto";
  bulkSection.innerHTML = `
  <div class="mb-6">
    <h2 style="font-family:'Outfit',sans-serif;letter-spacing:-0.3px;" text-2xl font-bold text-slate-800" style="font-family:'Sora',sans-serif;letter-spacing:-0.3px;">Bulk Register Students</h2>
    <p class="text-fg-mute mt-1">Upload a CSV file to register multiple students at once.</p>
  </div>
  <div class="bg-white rounded-xl shadow-sm border border-slate-200 p-6 space-y-5">
    <div class="csv-format-card">
      <p class="csv-format-title font-bold mb-1"><i class="fas fa-info-circle mr-1"></i> CSV Format Required</p>
      <p class="csv-format-text text-sm">Your CSV must have these columns: <code class="csv-format-code">name, email, password</code></p>
      <p class="csv-format-text text-sm mt-1">Optional: <code class="csv-format-code">mentor_email</code> - auto-assigns the student to that mentor.</p>
      <a href="#" data-onclick="downloadSampleCSV(event)" class="csv-format-link underline font-medium mt-2 inline-block">Download Sample CSV</a>
    </div>
    <div id="csv-drop-zone"
      class="csv-dropzone p-10 text-center transition-all cursor-pointer"
      data-onclick="clickOn('csv-file-input')"
      data-ondragover="dragOver(event, this)"
      data-ondragleave="dragLeave(this)"
      data-ondrop="handleCSVDrop(event)">
      <i class="fas fa-file-csv text-4xl text-slate-400 mb-3 block"></i>
      <p class="font-medium text-slate-600">Click or drag & drop CSV file</p>
      <p class="text-xs text-slate-400 mt-1">Max 2MB</p>
      <input type="file" id="csv-file-input" class="hidden" accept=".csv" data-onchange="handleCSVUpload(event)" />
    </div>
    <div id="bulk-result" class="hidden"></div>
  </div>`;
  main.appendChild(bulkSection);
});

// --- SMART API BASE ---
const API_BASE = window.AMI_API_BASE;

// --- 1. MENTOR DYNAMIC STATE ---
const state = {
  currentUser: null,
  students: [], // Assigned students
  resumes: [], // Resumes for assigned students
  feedbacks: [], // Feedback history
};

// --- 2. INITIALIZATION & DATA FETCHING ---
document.addEventListener("DOMContentLoaded", async () => {
  // 1. Authenticate user
  const loggedInUser = JSON.parse(localStorage.getItem("ami_user"));
  if (!loggedInUser || loggedInUser.role !== "mentor") {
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

  // 3. Load the students with their resumes and feedback
  amiPart("mentee-grid", async () => {
    const { students, resumes, feedback } = await amiGet(`/api/mentor/${loggedInUser.id}/overview`);
    state.students = students.map((s) => ({
      id: Number(s.student_id),
      name: s.name,
      email: s.email,
      course: "Candidate",
      avatar: s.name,
      performance: "Evaluating",
      statusColor: "text-blue-500",
    }));
    const nameOf = new Map(state.students.map((s) => [s.id, s.name]));
    state.resumes = resumes.map((r) => ({
      id: r.resume_id,
      studentId: Number(r.student_id),
      studentName: nameOf.get(Number(r.student_id)),
      fileName: r.resume_name || "Resume",
      targetRole: r.target_role || "Web Developer",
      gemini_score: r.gemini_score,
      date: r.upload_date,
      status: r.status || "Pending Review",
    }));
    state.feedbacks = feedback.map((f) => ({
      id: f.feedback_id,
      studentId: Number(f.student_id),
      studentName: nameOf.get(Number(f.student_id)),
      type: f.feedback_type,
      text: f.feedback_text,
      date: f.feedback_date,
    }));
    renderAssignedStudents();
    populateStudentDropdowns();
    amiPart("resumes-table-body", renderResumes);
    amiPart(null, renderFeedbacks);
    renderMentorProfileStats();
    _buildMentorNotifications();
  });

  // 4. Pages
  amiPages({
    first: "assigned",
    titles: {
      assigned: "Assigned Students",
      performance: "Student Performance Review",
      resumes: "Resume Review Portal",
      internships: "Local Internships",
      feedback: "Mentor Feedback System",
      ocr: "Ami-Bridge AI OCR",
      bulkregister: "Bulk Register Students",
      profile: "My Profile",
    },
    shown(page) {
      if (page === "profile") amiScript("two-factor.js").then(() => showTwoFactor(), (err) => showToast(err.message, "error"));
      if (page === "internships") mentorInternshipList.load();
    },
  });
});

/** Populate the My Profile stats strip from already-loaded state data */
function renderMentorProfileStats() {
  const setStat = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val ?? 0;
  };
  setStat("pstat-students", (state.students || []).length);
  setStat("pstat-resumes-reviewed", (state.resumes || []).filter(r => r.status === "Reviewed").length);
  setStat("pstat-feedback", (state.feedbacks || []).length);
}

// --- 3. DYNAMIC UI RENDERERS (With Empty States) ---

function renderAssignedStudents() {
  const grid = document.getElementById("mentee-grid");
  grid.innerHTML = "";

  if (state.students.length === 0) {
    grid.innerHTML = `
              <div class="col-span-full text-center p-12 text-slate-500 bg-white rounded-2xl border border-slate-200 shadow-sm">
                  <i class="fas fa-user-graduate text-4xl text-slate-300 mb-3"></i>
                  <p class="font-bold">No students assigned yet.</p>
                  <p class="text-sm mt-1">When an admin assigns mentees to you, they will appear here.</p>
              </div>`;
    return;
  }

  amiLongList("mentee-grid", state.students, (student) => {
    return `
              <div class="bg-white rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col hover:shadow-md transition-shadow">
                  <div class="flex items-center gap-4 mb-4 border-b border-slate-100 pb-4">
                      <div class="w-14 h-14 rounded-full bg-slate-200 border-2 border-primary overflow-hidden shrink-0">
                          <img src="https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(student.avatar)}" class="w-full h-full object-cover">
                      </div>
                      <div>
                          <h3 class="text-lg font-bold text-slate-800 leading-tight">${escapeHtml(student.name)}</h3>
                          <p class="text-fg-mute text-xs mt-1"><i class="fas fa-envelope mr-1"></i>${escapeHtml(student.email)}</p>
                      </div>
                  </div>
                  <div class="flex-1 space-y-2 mb-6">
                      <div class="flex justify-between text-sm">
                          <span class="">Course</span>
                          <span class="font-medium text-slate-800">${escapeHtml(student.course)}</span>
                      </div>
                      <div class="flex justify-between text-sm">
                          <span class="">Performance</span>
                          <span class="font-bold ${student.statusColor}">${escapeHtml(student.performance)}</span>
                      </div>
                  </div>
                  <div class="student-card-actions">
                      <button data-onclick="jumpToPerformance('${student.id}')" style="flex:1;padding:8px;text-align:center;font-size:13px;font-weight:600;border-radius:8px;background:var(--surface-2);color:var(--fg);border:1px solid var(--border);cursor:pointer;" data-hover="surface">View Stats</button>
                      <button data-onclick="jumpToFeedback('${student.id}')" style="flex:1;padding:8px;text-align:center;font-size:13px;font-weight:600;border-radius:8px;background:#047857;color:#fff;border:none;cursor:pointer;" data-hover="green-dark">Feedback</button>
                  </div>
              </div>
          `;
  });
}

function populateStudentDropdowns() {
  const perfSelect = document.getElementById("perf-student-select");
  const fbSelect = document.getElementById("fb-student-select");

  perfSelect.innerHTML =
    '<option value="" disabled selected>Select a student...</option>';
  fbSelect.innerHTML =
    '<option value="" disabled selected>Select a student...</option>';

  state.students.forEach((s) => {
    const opt = `<option value="${s.id}">${escapeHtml(s.name)}</option>`;
    perfSelect.innerHTML += opt;
    fbSelect.innerHTML += opt;
  });
}

function renderResumes() {
  const tbody = document.getElementById("resumes-table-body");
  tbody.innerHTML = "";

  if (state.resumes.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="5" class="text-center py-10 text-slate-500 italic">No resumes pending review from your mentees.</td></tr>';
    return;
  }

  amiLongList("resumes-table-body", state.resumes, (res) => {
    const safeRole = escapeHtml(res.targetRole || "Web Developer");
    const scoreHTML =
      res.gemini_score != null
        ? `<span class="px-2 py-1 rounded text-xs font-bold ${res.gemini_score >= 70 ? "bg-green-100 text-green-700" : res.gemini_score >= 50 ? "bg-yellow-100 text-yellow-700" : "bg-red-100 text-red-700"}">${escapeHtml(res.gemini_score)}/100</span>`
        : `<span class="px-2 py-1 bg-orange-100 text-orange-700 rounded text-xs font-bold">Pending</span>`;

    return `
      <tr class="hover:bg-slate-50 transition-colors">
        <td class="px-6 py-4 font-bold text-slate-800">${escapeHtml(res.studentName)}</td>
        <td class="px-6 py-4">
          <div class="flex items-center gap-2 text-blue-600 mb-1">
            <i class="fas fa-file-pdf text-red-500"></i>
            <span class="font-medium text-sm">${escapeHtml(res.fileName)}</span>
          </div>
          <span class="inline-flex items-center gap-1 px-2 py-0.5 bg-indigo-50 text-indigo-700 rounded-full text-xs font-medium">
            <i class="fas fa-briefcase"></i>${safeRole}
          </span>
        </td>
        <td class="px-6 py-4 text-slate-600 text-sm">${new Date(res.date).toLocaleDateString()}</td>
        <td class="px-6 py-4">${scoreHTML}</td>
        <td class="px-6 py-4 text-right flex items-center justify-end gap-1">
          <button data-onclick="viewResumeInline(${res.id}, ${jsArg(res.fileName)})"
            class="px-2 py-1.5 bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white rounded-lg text-xs transition" title="View PDF">
            <i class="fas fa-eye"></i>
          </button>
          <button data-onclick="openResumeReviewModal('${res.id}', '${res.studentId}', ${jsArg(res.studentName)}, ${jsArg(res.fileName)}, ${jsArg(res.targetRole || "Web Developer")})"
            class="px-2 py-1.5 bg-green-50 text-green-600 hover:bg-green-600 hover:text-white rounded-lg text-xs transition" title="Give Feedback">
            <i class="fas fa-comment-medical"></i>
          </button>
        </td>
      </tr>`;
  });
}

function renderFeedbacks() {
  const list = document.getElementById("feedback-history-list");
  list.innerHTML = "";

  if (state.feedbacks.length === 0) {
    list.innerHTML = `
              <div class="text-center p-10 border-2 border-dashed border-slate-200 rounded-xl bg-slate-50 flex flex-col items-center">
                  <i class="fas fa-comment-slash text-3xl text-slate-300 mb-3"></i>
                  <p class="text-fg-mute font-medium">You haven't sent any feedback yet.</p>
              </div>`;
    return;
  }

  amiLongList("feedback-history-list", state.feedbacks, (fb) => {
    return `
              <div class="border border-slate-200 rounded-lg p-4 hover:bg-slate-50 transition">
                  <div class="flex justify-between items-start mb-2">
                      <div>
                          <span class="font-bold text-slate-800">To: ${escapeHtml(fb.studentName)}</span>
                          <span class="ml-2 px-2 py-0.5 bg-purple-50 text-primary rounded text-xs font-semibold border border-purple-100">${escapeHtml(fb.type)}</span>
                      </div>
                      <span class="text-xs text-slate-400"><i class="far fa-clock mr-1"></i>${new Date(fb.date).toLocaleDateString()}</span>
                  </div>
                  <p class="text-fg-soft text-sm leading-relaxed">${escapeHtml(fb.text)}</p>
              </div>
          `;
  });
}

// --- 4. LOGIC & ACTIONS ---

function loadStudentPerformance() {
  const studentId = document.getElementById("perf-student-select").value;
  if (!studentId) return;

  document.getElementById("performance-empty").classList.add("hidden");
  document
    .getElementById("performance-content")
    .classList.remove("hidden");

  const tbody = document.getElementById("perf-history-body");
  tbody.innerHTML =
    '<tr><td colspan="3" class="text-center py-4 text-slate-400"><i class="fas fa-spinner fa-spin text-xl"></i> Loading...</td></tr>';

  return amiPart("perf-history-body", async () => {
    const history = await amiGet(`/api/student/${studentId}/attempts`);
    if (document.getElementById("perf-student-select").value === studentId) drawPerformance(history);
  });
}

function drawPerformance(history) {
  const tbody = document.getElementById("perf-history-body");
  let totalScore = 0;
  let totalMax = 0;
  let highest = 0;

  document.getElementById("perf-total-attempts").innerText =
    history.length;
  tbody.innerHTML = "";

  if (history.length === 0) {
    document.getElementById("perf-avg-accuracy").innerText = "0%";
    document.getElementById("perf-high-score").innerText = "0%";
    tbody.innerHTML =
      '<tr><td colspan="3" class="text-center py-6 text-slate-500 italic">No assessment data available.</td></tr>';
  } else {
    history.forEach((h) => {
      totalScore += h.total_score;
      totalMax += h.max_score;
      highest = Math.max(highest, Math.round((h.total_score / h.max_score) * 100));
    });
    amiLongList("perf-history-body", history, (h) => {
      const percentage = Math.round((h.total_score / h.max_score) * 100);
      let colorClass =
        percentage >= 70 ? "text-green-600" : "text-orange-500";

      return `
                  <tr>
                      <td class="px-6 py-4 text-slate-600">${new Date(h.attempt_date).toLocaleDateString()}</td>
                      <td class="px-6 py-4 font-medium text-slate-800">${escapeHtml(h.company_name)}</td>
                      <td class="px-6 py-4 font-bold ${colorClass}">${escapeHtml(h.total_score)}/${escapeHtml(h.max_score)} (${percentage}%)</td>
                  </tr>
              `;
    });

    const avg = Math.round((totalScore / totalMax) * 100);
    document.getElementById("perf-avg-accuracy").innerText = avg + "%";
    document.getElementById("perf-high-score").innerText = highest + "%";
  }

  // Draw Chart
  drawStudentChart(history);
}

async function submitFeedback() {
  const studentId = document.getElementById("fb-student-select").value;
  const type = document.getElementById("fb-type-select").value;
  const message = document.getElementById("fb-message").value;
  if (!amiRequire("fb-student-select", "fb-message")) return;
  const studentName =
    state.students.find((s) => s.id == studentId)?.name || "Student";
  try {
    const res = await fetch(`${API_BASE}/api/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        student_id: studentId,
        feedback_type: type,
        feedback_text: message,
      }),
    });
    if (!res.ok) throw new Error("Failed");
    state.feedbacks.unshift({
      id: "f" + Date.now(),
      studentId,
      studentName,
      type,
      text: message,
      date: new Date().toISOString().split("T")[0],
    });
    renderFeedbacks();
    showToast("Feedback saved to database!", "success");
    document.getElementById("fb-message").value = "";
    document.getElementById("fb-student-select").value = "";
  } catch (err) {
    showToast("Error: " + err.message, "error");
  }
}

async function submitResumeFeedback() {
  const studentId = document.getElementById("modal-student-id").value;
  const studentName =
    document.getElementById("modal-student-name").innerText;
  const message = document.getElementById("modal-feedback-text").value;
  const resumeId = document.getElementById("modal-resume-id").value;
  if (!amiRequire("modal-feedback-text")) return;
  try {
    const res = await fetch(`${API_BASE}/api/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        student_id: studentId,
        feedback_type: "Resume",
        feedback_text: message,
      }),
    });
    if (!res.ok) throw new Error("Failed");
    const idx = state.resumes.findIndex(
      (r) => String(r.id) === String(resumeId),
    );
    if (idx > -1) {
      state.resumes[idx].status = "Reviewed";
      renderResumes();
    }
    state.feedbacks.unshift({
      id: "f" + Date.now(),
      studentId,
      studentName,
      type: "Resume",
      text: message,
      date: new Date().toISOString().split("T")[0],
    });
    renderFeedbacks();
    showToast("Resume feedback saved!", "success");
    closeModal("resume-modal");
  } catch (err) {
    showToast("Error: " + err.message, "error");
  }
}

async function getAiSuggestion() {
  const resumeId = document.getElementById("modal-resume-id").value;
  const focus = document.getElementById("ai-focus-select").value;
  const loader = document.getElementById("ai-suggest-loader");
  const btn = document.getElementById("ai-suggest-btn");
  if (!resumeId) {
    showToast("No resume selected.", "error");
    return;
  }
  loader.classList.remove("hidden");
  btn.disabled = true;
  try {
    const res = await fetch(
      `${API_BASE}/api/resume/${resumeId}/mentor-ai-suggest`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          focus_area: focus,
        }),
      },
    );
    if (!res.ok) throw new Error((await res.json()).error || "AI failed");
    const data = await res.json();
    document.getElementById("modal-feedback-text").value =
      data.suggestion;
    showToast("Ami-Bridge AI drafted feedback!", "success");
  } catch (err) {
    showToast("AI failed: " + err.message, "error");
  } finally {
    loader.classList.add("hidden");
    btn.disabled = false;
  }
}

function viewResumeInline(resumeId, name) {
  document.getElementById("pdf-viewer-title").textContent =
    name || "Resume";
  document.getElementById("pdf-viewer-iframe").src =
    `${API_BASE}/api/resume/${resumeId}/view`;
  document.getElementById("pdf-viewer-modal").classList.remove("hidden");
  document.body.style.overflow = "hidden";
}

function viewResumeFromModal() {
  const id = document.getElementById("modal-resume-id").value;
  const name = document.getElementById("modal-resume-name").innerText;
  if (id) viewResumeInline(id, name);
}

function closePdfViewer() {
  document.getElementById("pdf-viewer-modal").classList.add("hidden");
  document.getElementById("pdf-viewer-iframe").src = "";
  document.body.style.overflow = "";
}

async function loadOCRData() {
  const btn = document.getElementById("ocr-run-btn");
  const results = document.getElementById("ocr-results");
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading...';
  btn.disabled = true;
  await ocrList.load();
  btn.innerHTML = '<i class="fas fa-robot"></i> Refresh';
  btn.disabled = false;
}

const ocrList = amiPagedList({
  url: (page) => amiListUrl(`/api/mentor/${state.currentUser.id}/resumes-ocr`, { page }),
  pager: "ocr-pager",
  placeholder: () => (document.getElementById("ocr-results").innerHTML = `<div class="p-6 space-y-3">${amiSkeleton("line", 4)}</div>`),
  box: "ocr-results",
  render: renderOCR,
});

let ocrRefresh = null;

function renderOCR({ items: data, total, pending }) {
  const results = document.getElementById("ocr-results");
  // Results appear as the server finishes them
  clearTimeout(ocrRefresh);
  if (pending) {
    ocrRefresh = setTimeout(() => {
      if (!document.getElementById("sec-ocr").classList.contains("hidden")) ocrList.load();
    }, 5000);
  }
    if (total === 0) {
      results.innerHTML =
        '<div class="p-10 text-center text-slate-400">No resumes found for your students.</div>';
    } else {
      const rows = data
        .map(
          (d) => `<tr class="hover:bg-slate-50">
        <td class="px-4 py-3 font-semibold text-slate-800 text-sm">${escapeHtml(d.student_name)}</td>
        <td class="px-4 py-3 text-xs text-slate-500">${escapeHtml(d.student_email)}</td>
        <td class="px-4 py-3 text-xs text-indigo-700 font-medium">${escapeHtml(d.target_role || "Web Developer")}</td>
        <td class="px-4 py-3 text-xs text-slate-600">${escapeHtml(d.education || "—")}</td>
        <td class="px-4 py-3 text-xs text-slate-600">${escapeHtml(Array.isArray(d.skills) ? d.skills.slice(0, 4).join(", ") : d.skills || "—")}</td>
        <td class="px-4 py-3 text-center">${d.gemini_score != null ? `<span class="px-2 py-1 rounded-full text-xs font-bold ${d.gemini_score >= 70 ? "bg-green-100 text-green-700" : d.gemini_score >= 50 ? "bg-yellow-100 text-yellow-700" : "bg-red-100 text-red-700"}">${escapeHtml(d.gemini_score)}/100</span>` : "<span class='text-slate-400 text-xs'>N/A</span>"}</td>
        <td class="px-4 py-3 text-center"><button data-onclick="viewResumeInline(${Number(d.resume_id)}, ${jsArg(d.resume_name)})" class="px-2 py-1 bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white rounded text-xs transition"><i class="fas fa-eye"></i></button></td>
      </tr>`,
        )
        .join("");
      results.innerHTML = `<div class="p-4 border-b flex justify-between items-center"><p class="text-sm font-semibold text-slate-700">${total} resume(s)${pending ? ` · <i class="fas fa-spinner fa-spin"></i> ${pending} being analysed` : ""}</p>
        <button data-onclick="exportOCRCSV()" class="px-3 py-1.5 bg-green-50 text-green-700 hover:bg-green-600 hover:text-white rounded-lg text-xs font-medium transition"><i class="fas fa-download mr-1"></i>Export CSV</button></div>
        <div class="overflow-x-auto"><table class="w-full text-left"><thead><tr class="bg-slate-50 text-slate-500 text-xs uppercase">
          <th class="px-4 py-3">Name</th><th class="px-4 py-3">Email</th><th class="px-4 py-3">Target Role</th>
          <th class="px-4 py-3">Education</th><th class="px-4 py-3">Skills</th><th class="px-4 py-3 text-center">Score</th><th class="px-4 py-3 text-center">PDF</th>
        </tr></thead><tbody class="divide-y divide-slate-100">${rows}</tbody></table></div>`;
    }
}

async function exportOCRCSV() {
  let data;
  try {
    data = await ocrList.all();
  } catch (err) {
    showToast(err.message, "error");
    return;
  }
  if (data.length === 0) return;
  const cols = [
    "student_name",
    "student_email",
    "target_role",
    "education",
    "skills",
    "experience",
    "gemini_score",
  ];
  const csv = [
    cols.join(","),
    ...data.map((d) =>
      cols
        .map(
          (c) =>
            `"${String(Array.isArray(d[c]) ? d[c].join("; ") : d[c] || "").replace(/"/g, '""')}"`,
        )
        .join(","),
    ),
  ].join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = "mentor_ocr.csv";
  a.click();
}

function handleCSVDrop(e) {
  e.preventDefault();
  document
    .getElementById("csv-drop-zone")
    .classList.remove("dragover");
  if (e.dataTransfer.files[0]) processCSVFile(e.dataTransfer.files[0]);
}
function handleCSVUpload(e) {
  if (e.target.files[0]) processCSVFile(e.target.files[0]);
}

async function processCSVFile(file) {
  const div = document.getElementById("bulk-result");
  div.innerHTML =
    '<div class="text-sm text-slate-500 flex items-center gap-2"><i class="fas fa-spinner fa-spin"></i> Registering students...</div>';
  div.classList.remove("hidden");
  const fd = new FormData();
  fd.append("csvFile", file);
  try {
    const res = await fetch(`${API_BASE}/api/admin/bulk-register`, {
      method: "POST",
      body: fd,
    });
    const data = await res.json();
    if (!res.ok) {
      div.innerHTML = `<div class="p-4 bg-red-50 border border-red-200 rounded-xl text-red-700 text-sm">${escapeHtml(data.error)}<br><span class="text-xs">${escapeHtml(data.hint || "")}</span></div>`;
      return;
    }
    const sl = data.details.success
      .map(
        (s) =>
          `<li class="text-green-700 text-xs">${escapeHtml(s.name)} (${escapeHtml(s.email)})</li>`,
      )
      .join("");
    const kl = data.details.skipped
      .map((s) => `<li class="text-yellow-700 text-xs">${escapeHtml(s.email)}</li>`)
      .join("");
    div.innerHTML = `<div style="display:flex;gap:10px;margin-bottom:12px;flex-wrap:wrap;">
      <div style="flex:1;min-width:80px;background:rgba(34,197,94,0.1);border:1px solid rgba(34,197,94,0.25);border-radius:12px;padding:12px;text-align:center;"><p style="font-size:28px;font-weight:900;color:#22c55e;margin:0 0 4px;">${data.created}</p><p style="font-size:11px;color:#16a34a;font-weight:600;">Created</p></div>
      <div style="flex:1;min-width:80px;background:rgba(234,179,8,0.1);border:1px solid rgba(234,179,8,0.25);border-radius:12px;padding:12px;text-align:center;"><p style="font-size:28px;font-weight:900;color:#eab308;margin:0 0 4px;">${data.skipped}</p><p style="font-size:11px;color:#ca8a04;font-weight:600;">Skipped</p></div>
      <div style="flex:1;min-width:80px;background:rgba(239,68,68,0.1);border:1px solid rgba(239,68,68,0.25);border-radius:12px;padding:12px;text-align:center;"><p style="font-size:28px;font-weight:900;color:#ef4444;margin:0 0 4px;">${data.failed}</p><p style="font-size:11px;color:#dc2626;font-weight:600;">Failed</p></div>
    </div>${sl ? `<div style="background:rgba(34,197,94,0.08);border-radius:12px;padding:12px;font-size:12px;margin-bottom:8px;"><p style="font-weight:700;color:#22c55e;margin:0 0 6px;">✅ Created</p><ul style="margin:0;padding-left:16px;color:var(--fg-soft);">${sl}</ul></div>` : ""}
    ${kl ? `<div style="background:rgba(234,179,8,0.08);border-radius:12px;padding:12px;font-size:12px;"><p style="font-weight:700;color:#eab308;margin:0 0 6px;">⚠️ Skipped</p><ul style="margin:0;padding-left:16px;color:var(--fg-soft);">${kl}</ul></div>` : ""}`;
    showToast(`${data.created} students registered!`, "success");
  } catch (err) {
    div.innerHTML = `<div class="p-4 bg-red-50 rounded-xl text-red-700 text-sm">${escapeHtml(err.message)}</div>`;
  }
}

function downloadSampleCSV(e) {
  e.preventDefault();
  const csv =
    "name,email,password,mentor_email\nRahul Sharma,rahul@yourcollege.edu,Mango-River7!sky,mentor@yourcollege.edu\nPriya Singh,priya@yourcollege.edu,Paper#Cloud92kite,\n";
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = "sample_students.csv";
  a.click();
}

// --- 5. HELPERS & MODALS ---

function jumpToPerformance(studentId) {
  navigate("performance");
  document.getElementById("perf-student-select").value = studentId;
  loadStudentPerformance();
}

function jumpToFeedback(studentId) {
  navigate("feedback");
  document.getElementById("fb-student-select").value = studentId;
}

function openResumeReviewModal(
  resumeId,
  studentId,
  studentName,
  fileName,
  targetRole,
) {
  document.getElementById("modal-resume-name").innerText = fileName;
  document.getElementById("modal-student-name").innerText = studentName;
  document.getElementById("modal-target-role").innerText =
    targetRole || "Web Developer";
  document.getElementById("modal-target-role-input").value =
    targetRole || "Web Developer";
  document.getElementById("modal-student-id").value = studentId;
  document.getElementById("modal-resume-id").value = resumeId;
  document.getElementById("modal-feedback-text").value = "";
  document.getElementById("resume-modal").classList.remove("hidden");
}

function openModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove("hidden");
  // Prevent background scrolling while modal is open
  document.body.style.overflow = "hidden";
}

function closeModal(id) {
  document.getElementById(id).classList.add("hidden");
  amiClearErrors(document.getElementById(id));
  document.body.style.overflow = "";
}

function showToast(message, type = "info") {
  const container = document.getElementById("toast-container");
  const toast = document.createElement("div");

  const colors = {
    success: "bg-green-500",
    error: "bg-red-500",
    info: "bg-primary",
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
      <h3 style="font-family:var(--font-display,'Space Grotesk'),sans-serif;font-size:17px;font-weight:700;color:var(--fg);margin:0 0 8px;">Log out?</h3>
      <p style="font-size:13px;color:var(--fg-mute);margin:0 0 24px;line-height:1.5;">You'll be returned to the login screen. Any unsaved progress will remain intact.</p>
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
  showToast("Logging out...", "info");
  window.amiLogout();
  setTimeout(() => {
    document.body.innerHTML = `<div style="height:100vh;display:flex;align-items:center;justify-content:center;background:var(--bg,#020817);"><p style="font-family:var(--font-display,'Space Grotesk'),sans-serif;font-size:18px;font-weight:600;color:var(--fg-mute,#707895);">Redirecting to login…</p></div>`;
    setTimeout(() => { window.location.href = "index.html"; }, 500);
  }, 1000);
}


// --- 6. CHARTS ---

let studentChartInstance = null;

async function drawStudentChart(historyData) {
  try {
    await amiCharts();
  } catch (_) {
    return; // the numbers above the chart are still there
  }
  const ctx = document
    .getElementById("studentTrendChart")
    .getContext("2d");

  if (studentChartInstance) studentChartInstance.destroy();

  if (historyData.length === 0) {
    // Empty state chart
    studentChartInstance = new Chart(ctx, {
      type: "line",
      data: { labels: ["No Data"], datasets: [{ data: [] }] },
      options: {
        responsive: true,
        animation: false,
        scales: { y: { display: false }, x: { display: false } },
        plugins: { legend: { display: false } },
      },
    });
    return;
  }

  const chronologicalHistory = [...historyData].reverse();
  const labels = chronologicalHistory.map((h) =>
    new Date(h.attempt_date).toLocaleDateString(),
  );
  const scores = chronologicalHistory.map((h) =>
    Math.round((h.total_score / h.max_score) * 100),
  ); // Percentage

  studentChartInstance = new Chart(ctx, {
    type: "line",
    data: {
      labels: labels,
      datasets: [
        {
          label: "Accuracy %",
          data: scores,
          borderColor: "#7c3aed", // Mentor violet
          backgroundColor: "rgba(124, 58, 237, 0.1)",
          tension: 0.4,
          fill: true,
          pointBackgroundColor: "#7c3aed",
          pointRadius: 4,
        },
      ],
    },
    options: {
      responsive: true,
      animation: false,
      scales: { y: { beginAtZero: true, max: 100 } },
      plugins: { legend: { display: false } },
    },
  });
}
    
// ── LOCAL INTERNSHIPS ─────────────────────────────────────────────────
let _mentorInternships = [];

window.mentorInternshipList = amiPagedList({
  url: (page) => amiListUrl("/api/internships", {
    page,
    search: document.getElementById("mentor-intern-search").value.trim(),
    type: document.getElementById("mentor-intern-filter").value,
  }),
  pager: "mentor-internship-pager",
  placeholder: () => (document.getElementById("mentor-internship-list").innerHTML = amiSkeleton("card", 6)),
  box: "mentor-internship-list",
  render: renderMentorInternships,
});
window.searchMentorInternships = amiDebounce(() => mentorInternshipList.load(1));

function renderMentorInternships({ items, total, paid, unpaid }) {
  _mentorInternships = items;
  const list   = document.getElementById("mentor-internship-list");
  const stats  = document.getElementById("mentor-intern-stats");
  const isFiltered = document.getElementById("mentor-intern-search").value.trim() || document.getElementById("mentor-intern-filter").value !== "all";

  stats.classList.toggle("hidden", total === 0);
  document.getElementById("mentor-stat-total").textContent = total + " listing" + (total !== 1 ? "s" : "");
  document.getElementById("mentor-stat-paid").textContent = paid + " Paid";
  document.getElementById("mentor-stat-unpaid").textContent = unpaid + " Unpaid";

  if (items.length === 0) {
    list.innerHTML = `<div class="intern-empty-state">
      <div class="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4" style="background:var(--surface-2);">
        <i class="fas fa-briefcase text-3xl" style="color:var(--fg-mute);opacity:0.5;"></i></div>
      <p class="font-semibold" style="color:var(--fg-soft);">${isFiltered ? "No matching internships" : "No internships yet"}</p>
      <p style="color:var(--fg-mute);font-size:13px;margin-top:4px;">${isFiltered ? "Try another search or choose All Types." : 'Click "Add Internship" to post the first listing for your students.'}</p></div>`;
    return;
  }

  list.innerHTML = items.map(i => {
    const isPaid    = i.type === "paid";
    const badgeCls  = isPaid ? "intern-badge-paid" : "intern-badge-unpaid";
    const badgeTxt  = isPaid ? "Paid" : "Unpaid";
    const stipend   = i.stipend
      ? `<span class="intern-meta-item"><i class="fas fa-indian-rupee-sign" style="color:#22c55e;"></i>${escapeHtml(i.stipend)}</span>`
      : "";

    return `
    <div class="intern-grid-card">
      <div class="intern-grid-card__header">
        <div class="intern-grid-card__icon" style="background:rgba(168,85,247,0.12);">
          <i class="fas fa-building" style="color:#a855f7;"></i>
        </div>
        <div class="intern-grid-card__badges">
          <span class="intern-badge ${badgeCls}">${badgeTxt}</span>
        </div>
      </div>
      <div class="intern-grid-card__body">
        <h3 class="intern-grid-card__role">${escapeHtml(i.role)}</h3>
        <p class="intern-grid-card__company" style="color:#a855f7;">${escapeHtml(i.company_name)}</p>
        <div class="intern-grid-card__meta">
          <span class="intern-meta-item"><i class="fas fa-map-marker-alt"></i>${escapeHtml(i.location)}</span>
          <span class="intern-meta-item"><i class="fas fa-clock"></i>${escapeHtml(i.duration)}</span>
          ${stipend}
          <span class="intern-meta-item"><i class="fas fa-envelope"></i>${escapeHtml(i.apply_contact)}</span>
        </div>
        <p class="intern-grid-card__desc">${escapeHtml(i.description)}</p>
        ${i.requirements ? `<p class="intern-grid-card__req"><span>Req:</span> ${escapeHtml(i.requirements)}</p>` : ""}
      </div>
      <div class="intern-grid-card__footer">
        <button data-onclick="editMentorInternship(${i.internship_id})" title="Edit" class="intern-action-btn edit">
          <i class="fas fa-edit text-sm"></i>
        </button>
        <button data-onclick="deleteMentorInternship(${i.internship_id})" title="Delete" class="intern-action-btn delete">
          <i class="fas fa-trash-alt text-sm"></i>
        </button>
      </div>
    </div>`;
  }).join("");
}

function openMentorInternModal(data) {
  document.getElementById("mentor-intern-edit-id").value       = data?.internship_id || "";
  document.getElementById("mentor-intern-company").value       = data?.company_name  || "";
  document.getElementById("mentor-intern-role").value          = data?.role          || "";
  document.getElementById("mentor-intern-location").value      = data?.location      || "";
  document.getElementById("mentor-intern-duration").value      = data?.duration      || "";
  document.getElementById("mentor-intern-type").value          = data?.type          || "unpaid";
  document.getElementById("mentor-intern-stipend").value       = data?.stipend       || "";
  document.getElementById("mentor-intern-desc").value          = data?.description   || "";
  document.getElementById("mentor-intern-requirements").value  = data?.requirements  || "";
  document.getElementById("mentor-intern-contact").value       = data?.apply_contact || "";
  document.getElementById("mentor-intern-modal-title").textContent = data ? "Edit Internship" : "Add Internship";
  openModal("mentor-internship-modal");
}

function editMentorInternship(id) {
  const data = _mentorInternships.find(i => i.internship_id === id);
  if (data) openMentorInternModal(data);
}

async function submitMentorInternship() {
  const id = document.getElementById("mentor-intern-edit-id").value;
  const payload = {
    company_name:  document.getElementById("mentor-intern-company").value.trim(),
    role:          document.getElementById("mentor-intern-role").value.trim(),
    location:      document.getElementById("mentor-intern-location").value.trim(),
    duration:      document.getElementById("mentor-intern-duration").value.trim(),
    type:          document.getElementById("mentor-intern-type").value,
    stipend:       document.getElementById("mentor-intern-stipend").value.trim(),
    description:   document.getElementById("mentor-intern-desc").value.trim(),
    requirements:  document.getElementById("mentor-intern-requirements").value.trim(),
    apply_contact: document.getElementById("mentor-intern-contact").value.trim(),
    is_active:     true,
  };
  if (!amiRequire("mentor-intern-company", "mentor-intern-role", "mentor-intern-location", "mentor-intern-duration", "mentor-intern-desc", "mentor-intern-contact")) return;
  const btn = document.getElementById("mentor-intern-submit-btn");
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Saving...';
  try {
    const url = id ? `${API_BASE}/api/internships/${id}` : `${API_BASE}/api/internships`;
    const method = id ? "PUT" : "POST";
    const res = await fetch(url, { method, headers:{"Content-Type":"application/json"}, body: JSON.stringify(payload) });
    if (!res.ok) { const e = await res.json(); throw new Error(e.error||"Save failed"); }
    await mentorInternshipList.load(id ? undefined : 1);
    closeModal("mentor-internship-modal");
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

function deleteMentorInternship(id) {
  mentorInternshipList.remove((i) => i.internship_id === id, {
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

function _buildMentorNotifications() {
  const items   = [];
  const now     = Date.now();
  const students = state.students || [];

  // 1. Students with unanalyzed resumes
  const needReview = students.filter(s => s.resume_count > 0 && !s.has_feedback);
  if (needReview.length > 0) {
    items.push({
      id: "pending-review",
      icon: "fa-file-circle-check", color: "#F59E0B", bg: "#FFFBEB",
      title: needReview.length + " resume" + (needReview.length>1?"s":"") + " need your review",
      body: "Students are waiting for your feedback.",
      action: () => navigate("resumes"),
      time: new Date(now - 3600000),
    });
  }

  // 2. Assigned students count
  if (students.length > 0) {
    items.push({
      id: "assigned-count",
      icon: "fa-users", color: "#7C3AED", bg: "#F5F3FF",
      title: students.length + " student" + (students.length>1?"s":"") + " assigned to you",
      body: "Track their progress and provide guidance.",
      action: () => navigate("assigned"),
      time: new Date(now - 7200000),
    });
  } else {
    items.push({
      id: "no-students",
      icon: "fa-user-slash", color: "#64748B", bg: "#F8FAFC",
      title: "No students assigned yet",
      body: "An admin will assign students to you soon.",
      action: () => navigate("assigned"),
      time: new Date(now - 7200000),
    });
  }

  // 3. Internships posted
  const internships = (_mentorInternships || []).filter(i => i.is_active !== false);
  if (internships.length === 0) {
    items.push({
      id: "no-internships",
      icon: "fa-briefcase", color: "#059669", bg: "#ECFDF5",
      title: "No internships posted",
      body: "Post local internship opportunities for your students.",
      action: () => navigate("internships"),
      time: new Date(now - 43200000),
    });
  } else {
    items.push({
      id: "internships-posted",
      icon: "fa-briefcase", color: "#059669", bg: "#ECFDF5",
      title: internships.length + " internship listing" + (internships.length>1?"s":"") + " active",
      body: "Students can see and apply to your listings.",
      action: () => navigate("internships"),
      time: new Date(now - 43200000),
    });
  }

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
        <p style="font-size:12px;color: var(--fg-mute);margin-top:2px;line-height:1.4;">${escapeHtml(item.body)}</p>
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
