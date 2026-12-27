// --- SMART API BASE ---
const API_BASE = window.AMI_API_BASE;

// --- 1. GLOBAL DYNAMIC STATE ---
const state = {
  currentUser: null,
  companies: [],
  resumes: [],
  selectedResumeId: null,
  lastUploadedResumeId: null,
  history: [],
  feedback: [],
  internships: [],
};

// --- 2. INITIALIZATION & DATA FETCHING ---

/**  Display Streak Information */
function displayStreak(streak) {
  const streakCountEl = document.getElementById("streak-count");
  if (streakCountEl && streak) {
    streakCountEl.textContent = streak.current_streak || 0;
  }
}

/** Display All Earned Badges */
function displayBadges(badges) {
  const badgesContainer = document.getElementById("badges-container");
  if (!badgesContainer) return;
  
  if (!badges || badges.length === 0) {
    badgesContainer.innerHTML = `
      <div style="text-align: center; padding: 20px; opacity: 0.5; grid-column: 1 / -1;">
        <i class="fas fa-inbox" style="font-size: 32px; margin-bottom: 8px; display: block;"></i>
        <p style="font-size: 12px;">No badges earned yet — keep practicing!</p>
      </div>`;
    return;
  }

  badgesContainer.innerHTML = badges.map((badge) => `
    <div style="text-align: center; padding: 12px; background: var(--surface-2); border-radius: 8px; border: 1px solid rgba(168, 85, 247, 0.2);" title="${escapeHtml(badge.description)}">
      <div style="font-size: 28px; margin-bottom: 6px;">
        <i class="fas ${badge.icon === 'star' ? 'fa-star' : badge.icon === 'trophy' ? 'fa-trophy' : badge.icon === 'flame' ? 'fa-fire' : badge.icon === 'award' ? 'fa-award' : badge.icon === 'lightning-fill' ? 'fa-bolt' : 'fa-badge'}" style="color: ${escapeHtml(badge.color || '#A855F7')};"></i>
      </div>
      <p style="font-size: 11px; font-weight: 700; color: var(--fg); line-height: 1.2;">${escapeHtml(badge.name)}</p>
    </div>
  `).join("");
}

/** Display Current/Latest Badge */
function displayCurrentBadge(badges) {
  const badgeNameEl = document.getElementById("current-badge-name");
  if (!badgeNameEl) return;
  
  if (!badges || badges.length === 0) {
    badgeNameEl.textContent = "None Yet";
    return;
  }

  const latestBadge = badges[0]; // Newest badge
  badgeNameEl.textContent = latestBadge.name || "Achievement";
}

/** Populate the My Profile stats strip from already-loaded state data */
function renderProfileStats() {
  const setStat = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val ?? 0;
  };
  setStat("pstat-resumes",  (state.resumes  || []).length);
  setStat("pstat-quizzes",  (state.history  || []).length);
  setStat("pstat-feedback", (state.feedback || []).length);
  // Streak and badge counts are set separately since they load async
  const streakEl = document.getElementById("streak-count");
  if (streakEl) setStat("pstat-streak", streakEl.textContent);
  const badgesContainer = document.getElementById("badges-container");
  if (badgesContainer) {
    const count = badgesContainer.querySelectorAll("[title]").length;
    setStat("pstat-badges", count);
  }
}

// --- 2. INITIALIZATION & DATA FETCHING ---
document.addEventListener("DOMContentLoaded", async () => {
  // 1. Authenticate user
  const loggedInUser = JSON.parse(localStorage.getItem("ami_user"));
  if (!loggedInUser || loggedInUser.role !== "student") {
    window.location.href = "index.html";
    return;
  }
  state.currentUser = loggedInUser;

  // 2. Set Up UI basics
  document.getElementById("header-user-name").innerText =
    loggedInUser.name;
  // Sidebar profile card
  const sidebarAvatarUrl = `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(loggedInUser.name)}`;
  document.getElementById("sidebar-user-name").textContent = loggedInUser.name;
  document.getElementById("sidebar-avatar").src = sidebarAvatarUrl;
  const wn = document.getElementById("welcome-name");
  if (wn) wn.textContent = loggedInUser.name;
  document.getElementById("profile-name-display").innerText =
    loggedInUser.name;
  document.getElementById("prof-name").value  = loggedInUser.name;
  document.getElementById("prof-email").value = loggedInUser.email;
  // Fetch fresh profile from DB so all fields always reflect DB state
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
      // Keep localStorage in sync with DB
      const synced = { ...loggedInUser, course: user.course || "", college: user.college || "", phone: user.phone || "", city: user.city || "" };
      localStorage.setItem("ami_user", JSON.stringify(synced));
      state.currentUser = synced;
    })
    .catch(() => {
      // Fallback to localStorage if offline
      document.getElementById("prof-course").value  = loggedInUser.course  || "";
      document.getElementById("prof-college").value = loggedInUser.college || "";
      document.getElementById("prof-phone").value   = loggedInUser.phone   || "";
      document.getElementById("prof-city").value    = loggedInUser.city    || "";
    });

  const avatarUrl = `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(loggedInUser.name)}`;
  document.getElementById("header-avatar").src = avatarUrl;
  document.getElementById("profile-avatar").src = avatarUrl;

  // 3. Load each part on its own, all at the same time
  const mine = `/api/student/${loggedInUser.id}`;
  const parts = [
    amiPart("company-grid", async () => {
      state.companies = await amiGet("/api/quizzes");
      window.renderQuizList?.(); // when that page was opened before the data arrived
    }),
    amiPart("history-table-body", async () => {
      state.history = await amiGet(`${mine}/attempts`);
      renderHistory();
      updateDashboardStats();
      if (!document.getElementById("sec-analytics").classList.contains("hidden")) initCharts();
    }),
    amiPart("resume-list", async () => {
      state.resumes = await amiGet(`${mine}/resumes`);
      renderResumes();
    }),
    amiPart("feedback-list", async () => {
      state.feedback = await amiGet(`${mine}/feedback`);
      renderFeedback();
    }),
    amiPart("badges-container", async () => {
      const [streak, badges] = await Promise.all([amiGet(`${mine}/streak`), amiGet(`${mine}/badges`)]);
      displayStreak(streak);
      displayBadges(badges);
      displayCurrentBadge(badges);
    }),
    internshipList.load(),
  ];
  Promise.all(parts).then(() => {
    renderProfileStats();
    _buildStudentNotifications();
  });

  // 4. Pages
  let started = false;
  amiPages({
    first: "analytics",
    titles: {
      analytics: "Performance Analytics",
      practice: "Company Interview Practice",
      resume: "Resume Management",
      history: "Assessment History",
      feedback: "Mentor Feedback",
      internships: "Local Internships",
      profile: "My Profile",
    },
    shown(page) {
      if (page === "profile") amiScript("two-factor.js").then(() => showTwoFactor(), (err) => showToast(err.message, "error"));
      if (page === "practice") loadQuiz().then(() => renderQuizList(), (err) => showToast(err.message, "error"));
      if (page === "analytics" && started) initCharts(); // the first time, when the data is there
      if (page === "internships" && started) internshipList.load();
      started = true;
    },
  });
});

const loadQuiz = () => amiScript("quiz.js");
/** For the Review buttons in the history, until quiz.js brings the real one. */
window.openReview = (attemptId) =>
  loadQuiz().then(() => window.openReview(attemptId), (err) => showToast(err.message, "error"));

// --- 3. DYNAMIC UI RENDERERS (With Empty States) ---

function renderResumes() {
  const list = document.getElementById("resume-list");
  const countEl = document.getElementById("resume-count");
  list.innerHTML = "";

  if (state.resumes.length === 0) {
    if (countEl) countEl.textContent = "";
    list.innerHTML = `
      <div class="text-center p-8 border-2 border-dashed border-slate-200 rounded-xl bg-slate-50 flex flex-col items-center">
          <i class="fas fa-file-pdf text-3xl text-slate-300 mb-2"></i>
          <p class="text-fg-mute font-medium">No resumes uploaded yet.</p>
          <p class="text-fg-mute text-sm mt-1">Upload a PDF to get Ami-Bridge AI feedback</p>
      </div>`;
    return;
  }

  if (countEl)
    countEl.textContent = `${state.resumes.length} file${state.resumes.length !== 1 ? "s" : ""}`;

  amiLongList("resume-list", state.resumes, (res) => {
     // Pre-compute HTML strings to avoid nested backtick conflicts
     const targetRole = escapeHtml(res.target_role || "Web Developer");
     const scoreBadge = res.gemini_score != null
       ? '<span style="display:inline-flex;padding:2px 9px;border-radius:999px;font-size:11px;font-weight:700;' +
         (res.gemini_score >= 70
           ? 'background:rgba(34,197,94,0.15);color: var(--text-good);'
           : res.gemini_score >= 50
           ? 'background:rgba(234,179,8,0.15);color: var(--text-warn);'
           : 'background:rgba(248,113,113,0.15);color: var(--text-bad);') +
         '">Ami-Bridge AI: ' + escapeHtml(res.gemini_score) + '/100</span>'
       : '<span style="display:inline-flex;padding:2px 9px;border-radius:999px;font-size:11px;background:var(--surface-2);color:var(--fg-mute);">Not analyzed</span>';
     const atsBadge = typeof res.ats_score === "number"
       ? '<span style="display:inline-flex;padding:2px 9px;border-radius:999px;font-size:11px;font-weight:600;background:rgba(99,102,241,0.15);color: var(--text-info);">ATS: ' + res.ats_score + '/100</span>'
       : "";

     const roleBadge = '<span style="display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:999px;font-size:11px;font-weight:600;background:rgba(99,102,241,0.12);color: var(--text-info);">' +
       '<i class="fas fa-briefcase"></i> ' + targetRole + '</span>';

     const actionBtn = res.gemini_score != null
       ? `<button data-onclick="analyzeResume(${res.resume_id})"
         style="padding:5px 12px;border-radius:8px;background:rgba(168,85,247,0.12);color: var(--text-violet);border:none;cursor:pointer;font-size:12px;font-weight:600;display:flex;align-items:center;gap:5px;"
         data-hover="violet"
         title="Re-analyse with AI"><i class="fas fa-redo"></i> Re-analyse</button>`
       : `<button data-onclick="analyzeResume(${res.resume_id})"
         style="padding:5px 12px;border-radius:8px;background:rgba(245,158,11,0.12);color: var(--text-warn);border:none;cursor:pointer;font-size:12px;font-weight:600;display:flex;align-items:center;gap:5px;"
         data-hover="amber"
         title="Run AI Check"><i class="fas fa-robot"></i> AI Check</button>`;

     return `
       <div style="display:flex;align-items:center;justify-content:space-between;padding:13px 16px;border-radius:12px;border:1px solid var(--border);background:var(--surface);transition:border-color 0.2s,background 0.2s;"
         data-hover="outline">
           <div style="display:flex;align-items:center;gap:12px;min-width:0;flex:1;">
               <div style="width:40px;height:40px;border-radius:10px;background:rgba(239,68,68,0.12);color: var(--text-bad);display:flex;align-items:center;justify-content:center;font-size:18px;flex-shrink:0;">
                   <i class="fas fa-file-pdf"></i>
               </div>
               <div style="min-width:0;">
                   <p style="font-weight:600;color:var(--fg);font-size:13.5px;margin:0 0 5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(res.resume_name || res.file_name || "Resume")}</p>
                   <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                     <span style="font-size:11px;color:var(--fg-mute);">${new Date(res.upload_date).toLocaleDateString()}</span>
                     ${roleBadge}
                     ${scoreBadge}
                     ${atsBadge}
                   </div>
               </div>
           </div>
           <div style="display:flex;gap:7px;flex-shrink:0;margin-left:10px;align-items:center;">
               <button data-onclick="viewResume(${res.resume_id}, ${jsArg(res.resume_name || "Resume")})"
                 style="padding:5px 12px;border-radius:8px;background:rgba(37,99,235,0.12);color: var(--text-info);border:none;cursor:pointer;font-size:12px;font-weight:600;display:flex;align-items:center;gap:5px;"
                 data-hover="blue"
                 title="View PDF"><i class="fas fa-eye"></i> View</button>
               ${actionBtn}
               <button data-onclick="deleteResume(${res.resume_id})"
                 style="width:32px;height:32px;border-radius:8px;background:var(--surface-2);color:var(--fg-mute);border:none;cursor:pointer;display:flex;align-items:center;justify-content:center;"
                 data-hover="red"
                 title="Delete"><i class="fas fa-trash" style="font-size:11px;"></i></button>
           </div>
       </div>
     `;
   });
 }

function renderHistory() {
  const tbody = document.getElementById("history-table-body");
  tbody.innerHTML = "";

  if (state.history.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="5" class="text-center py-10 text-slate-500 italic">No assessment history found. Head to the Practice tab to take your first test!</td></tr>';
    return;
  }

  amiLongList("history-table-body", state.history, (record) => {
    const percentage = Math.round(
      (record.total_score / record.max_score) * 100,
    );
    let statusBadge =
      percentage >= 70
        ? '<span style="display:inline-flex;padding:2px 9px;border-radius:6px;font-size:11px;font-weight:700;background:rgba(34,197,94,0.15);color: var(--text-good);">Passed</span>'
        : '<span style="display:inline-flex;padding:2px 9px;border-radius:6px;font-size:11px;font-weight:700;background:rgba(248,113,113,0.15);color: var(--text-bad);">Needs Review</span>';

    return `
      <tr class="hover:bg-slate-50 transition-colors">
          <td class="px-6 py-4 text-slate-600">${new Date(record.attempt_date).toLocaleDateString()}</td>
          <td class="px-6 py-4 font-medium text-slate-800">${escapeHtml(record.company_name)}</td>
          <td class="px-6 py-4">
              <div class="flex items-center gap-2">
                  <span class="font-bold text-slate-800">${escapeHtml(record.total_score)}/${escapeHtml(record.max_score)}</span>
                  <span class="text-xs text-slate-500">(${percentage}%)</span>
              </div>
          </td>
          <td class="px-6 py-4">${statusBadge}</td>
          <td class="px-6 py-4">${record.quiz_session_id
            ? `<button type="button" class="quiz-btn" data-onclick="openReview(${Number(record.attempt_id)})">Review</button>`
            : '<span class="text-xs text-slate-500">Not available</span>'}</td>
      </tr>
    `;
  });
}

function renderFeedback() {
  const list = document.getElementById("feedback-list");
  list.innerHTML = "";

  if (state.feedback.length === 0) {
    list.innerHTML = `
          <div class="text-center p-10 border-2 border-dashed border-slate-200 rounded-xl bg-slate-50 flex flex-col items-center">
              <div class="w-12 h-12 bg-white rounded-full flex items-center justify-center shadow-sm mb-3">
                  <i class="fas fa-comment-dots text-2xl text-slate-300"></i>
              </div>
              <p class="text-fg-mute font-medium">No mentor feedback yet.</p>
          </div>`;
    return;
  }

  amiLongList("feedback-list", state.feedback, (fb) => {
    return `
      <div class="panel-card p-6 flex gap-4">
          <div class="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-xl text-slate-500 shrink-0">
              <i class="fas fa-user-tie"></i>
          </div>
          <div>
              <div class="flex items-center gap-3 mb-1">
                  <h4 class="font-bold text-slate-800">${escapeHtml(fb.mentor_name)}</h4>
                  <span style="display:inline-flex;padding:2px 9px;border-radius:6px;font-size:11px;font-weight:600;background:rgba(37,99,235,0.12);color: var(--text-info);">${escapeHtml(fb.feedback_type)}</span>
                  <span class="text-xs text-slate-400"><i class="far fa-clock mr-1"></i>${new Date(fb.feedback_date).toLocaleDateString()}</span>
              </div>
              <p class="text-fg-soft text-sm leading-relaxed mt-2">${escapeHtml(fb.feedback_text)}</p>
          </div>
      </div>
    `;
  });
}

function updateDashboardStats() {
  document.getElementById("stat-total-attempts").innerText =
    state.history.length;

  if (state.history.length > 0) {
    let totalScore = 0;
    let totalMax = 0;
    let highest = 0;

    state.history.forEach((h) => {
      totalScore += h.total_score;
      totalMax += h.max_score;
      highest = Math.max(highest, Math.round((h.total_score / h.max_score) * 100));
    });

    const avg = Math.round((totalScore / totalMax) * 100);
    document.getElementById("stat-avg-accuracy").innerText = avg + "%";
    document.getElementById("stat-high-score").innerText = highest + "%";
  } else {
    document.getElementById("stat-avg-accuracy").innerText = "0%";
    document.getElementById("stat-high-score").innerText = "0%";
  }
}

// --- 5. UTILITY & ACTIONS ---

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
    // Send all fields to the backend — DB is the source of truth
    const res = await fetch(`${API_BASE}/api/users/${state.currentUser.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, course, college, phone, city }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Server error ${res.status}`);
    }

    // DB returns the saved row — use it as ground truth
    const saved = await res.json();

    // Update localStorage from the DB response (not from form fields)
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

    // Refresh UI elements that show the user's name
    const els = {
      "profile-name-display": "innerText",
      "header-user-name":     "innerText",
      "sidebar-user-name":    "textContent",
      "welcome-name":         "textContent",
    };
    Object.entries(els).forEach(([id, prop]) => {
      const el = document.getElementById(id);
      if (el) el[prop] = saved.name;
    });

    // Refresh avatars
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

function handleDrop(event) {
  event.preventDefault();
  document
    .getElementById("upload-drop-zone")
    .classList.remove("border-blue-400", "bg-blue-50");
  const file = event.dataTransfer.files[0];
  if (file) processResumeFile(file);
}

function handleFileUpload(event) {
  const file = event.target.files[0];
  if (file) processResumeFile(file);
  // Reset input so same file can be re-selected if needed
  event.target.value = "";
}

function processResumeFile(file) {
  // Validate type — PDF only
  const isValidType =
    file.type === "application/pdf" ||
    file.name.toLowerCase().endsWith(".pdf");
  if (!isValidType) {
    showUploadError("Only PDF files are allowed. Please select a .pdf file.");
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    showUploadError("File is too large. Maximum size is 5MB.");
    return;
  }

  const prog    = document.getElementById("upload-progress");
  const bar     = document.getElementById("upload-bar");
  const pct     = document.getElementById("upload-pct");
  const fname   = document.getElementById("upload-filename");
  const statusTxt = document.getElementById("upload-status-text");
  const banner  = document.getElementById("upload-success-banner");

  // Reset UI
  banner.classList.add("hidden");
  prog.classList.remove("hidden");
  fname.textContent = file.name;
  bar.style.width = "0%";
  pct.textContent = "0%";
  statusTxt.textContent = "Uploading...";
  bar.classList.remove("bg-red-500", "bg-amber-500");
  bar.classList.add("bg-blue-500");

  const formData = new FormData();
  formData.append("resume", file);

  const xhr = new XMLHttpRequest();

  xhr.upload.addEventListener("progress", (e) => {
    if (e.lengthComputable) {
      const p = Math.round((e.loaded / e.total) * 100);
      bar.style.width = p + "%";
      pct.textContent = p + "%";
    }
  });

  xhr.addEventListener("load", async () => {
    if (xhr.status >= 200 && xhr.status < 300) {
      bar.style.width = "100%";
      pct.textContent = "100%";

      let newResume;
      try {
        newResume = JSON.parse(xhr.responseText);
      } catch (e) {
        showUploadError("Server returned an unexpected response.");
        return;
      }
      newResume.gemini_score = null;
      newResume.ats_score = null;
      state.resumes.unshift(newResume);
      state.lastUploadedResumeId = newResume.resume_id;
      state.selectedResumeId = newResume.resume_id;
      renderResumes();
      document.getElementById("ai-score-card").classList.add("hidden");
      document.getElementById("ai-feedback-panel").classList.add("hidden");

      bar.classList.remove("bg-blue-500");
      bar.classList.add("bg-green-500");
      statusTxt.textContent = "✅ Resume uploaded. Enter role and click Analyze Resume.";
      document.getElementById("upload-success-name").textContent = file.name;
      banner.classList.remove("hidden");
      showToast("Resume uploaded. Now type role and click Analyze Resume.", "success");
      setTimeout(() => { prog.classList.add("hidden"); bar.style.width = "0%"; }, 2200);

    } else {
      let errMsg = "Upload failed.";
      try { errMsg = JSON.parse(xhr.responseText).error || errMsg; } catch (e) {}
      showUploadError(errMsg);
    }
  });

  xhr.addEventListener("error", () => {
    showUploadError("Network error — make sure the server is running on port 5000.");
  });
  xhr.addEventListener("timeout", () => {
    showUploadError("Upload timed out. Please retry (network/server may be slow).");
  });

  // Allow slower networks/dev machines.
  xhr.timeout = 120000;
  xhr.open("POST", `${API_BASE}/api/student/${state.currentUser.id}/resumes`);
  xhr.withCredentials = true;
  xhr.setRequestHeader("X-Requested-With", "ami-bridge");
  xhr.setRequestHeader("Idempotency-Key", amiIdempotencyKey(`resume:${file.name}:${file.size}:${file.lastModified}`));
  xhr.send(formData);
}

function showUploadError(msg) {
  const prog = document.getElementById("upload-progress");
  const bar = document.getElementById("upload-bar");
  const statusTxt = document.getElementById("upload-status-text");
  bar.classList.remove("bg-blue-500");
  bar.classList.add("bg-red-500");
  bar.style.width = "100%";
  statusTxt.textContent = "❌ " + msg;
  showToast(msg, "error");
  setTimeout(() => {
    prog.classList.add("hidden");
    bar.style.width = "0%";
  }, 4000);
}

// Opens PDF inside the inline viewer panel on the same page
function openInlinePdf(url, name) {
  const viewer = document.getElementById("inline-pdf-viewer");
  const frame = document.getElementById("inline-pdf-frame");
  const title = document.getElementById("inline-pdf-title");
  const dlLink = document.getElementById("inline-pdf-download");

  title.textContent = name || "Resume Preview";
  dlLink.href = url;
  dlLink.download = name || "resume.pdf";
  frame.src = url;

  viewer.classList.remove("hidden");

  // Smooth scroll down to the viewer
  setTimeout(() => {
    viewer.scrollIntoView({ behavior: "smooth", block: "start" });
  }, 100);
}

function closeInlinePdf() {
  const viewer = document.getElementById("inline-pdf-viewer");
  const frame = document.getElementById("inline-pdf-frame");
  viewer.classList.add("hidden");
  // Clear src to stop loading / free memory
  frame.src = "";
}

function viewResume(resumeId, name) {
  state.selectedResumeId = resumeId;
  // ── Always sync score card to the resume being viewed ──────────────
  const scoreCard   = document.getElementById("ai-score-card");
  const scoreDisp   = document.getElementById("ai-score-display");
  const atsDisp     = document.getElementById("ai-ats-score");
  const targetRoleDisp = document.getElementById("ai-target-role");
  const summaryDisp = document.getElementById("ai-summary-short");
  const feedPanel   = document.getElementById("ai-feedback-panel");

  // Look up this resume in local state for its cached score
  const resume = state.resumes.find(r => r.resume_id === resumeId);
  const targetRole = resume?.target_role || "Web Developer";
  const roleInput = document.getElementById("target-role-input");
  if (roleInput) roleInput.value = targetRole;

  if (resume && resume.gemini_score != null) {
    // Show the cached score for THIS resume
    const score     = resume.gemini_score;
    const atsScore  = typeof resume.ats_score === "number" ? resume.ats_score : null;
    const scoreColor = score >= 75 ? "text-green-300"
      : score >= 50 ? "text-yellow-300"
      : "text-red-300";
    scoreDisp.className   = "text-5xl font-black mb-1 " + scoreColor;
    scoreDisp.textContent = score;
    atsDisp.textContent   = atsScore != null ? atsScore : "--";
    targetRoleDisp.textContent = targetRole;
    summaryDisp.textContent = atsScore != null
      ? "Role-based ATS score loaded for this resume."
      : "Role-based score loaded. Click Re-analyse for detailed feedback.";
    scoreCard.classList.remove("hidden");
  } else {
    // No score for this resume — hide the score card completely
    scoreCard.classList.add("hidden");
    scoreDisp.textContent = "--";
    scoreDisp.className   = "text-5xl font-black mb-1 text-white";
    atsDisp.textContent   = "--";
    targetRoleDisp.textContent = targetRole || "--";
    summaryDisp.textContent = "";
  }

  // Always hide the detailed feedback panel when switching resumes
  // (it belongs to whichever resume was last deeply analyzed)
  if (feedPanel) feedPanel.classList.add("hidden");

  // Open the PDF viewer
  const url = `${API_BASE}/api/resume/${resumeId}/view`;
  openInlinePdf(url, name);
}

function closePdfViewer() {
  closeInlinePdf();
}

function analyzeSelectedResume() {
  const targetId =
    state.selectedResumeId ||
    state.lastUploadedResumeId ||
    state.resumes?.[0]?.resume_id;
  if (!targetId) {
    showToast("Upload a resume first, then run analysis.", "error");
    return;
  }
  analyzeResume(targetId);
}

// The server analyses in the background. This asks for the result until it is ready.
async function waitForAnalysis(resumeId) {
  const giveUpAt = Date.now() + 4 * 60 * 1000;
  while (Date.now() < giveUpAt) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const res = await fetch(`${API_BASE}/api/resume/${resumeId}/ai-feedback`);
    if (!res.ok) throw new Error("Could not read the result. Please try again.");
    const data = await res.json();
    if (data.status !== "queued" && data.status !== "running") return data;
  }
  throw new Error("This is taking longer than usual. Please check back in a few minutes.");
}

async function analyzeResume(resumeId) {
  const resume = state.resumes.find((item) => item.resume_id === resumeId);
  if (!resume) {
    showToast("Please select a valid resume to analyze.", "error");
    return;
  }
  state.selectedResumeId = resumeId;
  const roleInput = document.getElementById("target-role-input");
  const typedRole = (roleInput?.value || "").trim().replace(/\s+/g, " ");
  if (!typedRole) {
    roleInput?.classList.add("border-red-400");
    roleInput?.focus();
    showToast("Type the target role first, then click Analyze Resume.", "error");
    return;
  }
  roleInput?.classList.remove("border-red-400");
  const targetRole = typedRole;
  if (roleInput) roleInput.value = targetRole;
  showToast("Analyzing resume with AI... This may take a moment.", "info");

  // ── Reset score card immediately so stale data from previous resume is cleared ──
  const scoreCard = document.getElementById("ai-score-card");
  scoreCard.classList.add("hidden");
  document.getElementById("ai-score-display").textContent = "--";
  document.getElementById("ai-score-display").className = "text-5xl font-black mb-1 text-white";
  document.getElementById("ai-ats-score").textContent = "--";
  document.getElementById("ai-target-role").textContent = "--";
  document.getElementById("ai-summary-short").textContent = "";

  const panel = document.getElementById("ai-feedback-panel");
  const feedbackContent = document.getElementById("ai-feedback-content");
  feedbackContent.innerHTML = `
    <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;padding:48px 20px;">
      <i class="fas fa-spinner fa-spin" style="font-size:36px;color:#a855f7;margin-bottom:16px;"></i>
      <p style="font-size:14px;font-weight:600;color:var(--fg);margin:0 0 6px;">Reading your resume...</p>
      <p style="font-size:12px;color:var(--fg-mute);margin:0;text-align:center;">Ami-Bridge AI is analysing every section in detail for ${escapeHtml(targetRole)}</p>
    </div>`;
  panel.classList.remove("hidden");
  panel.scrollIntoView({ behavior: "smooth", block: "nearest" });

  try {
    const res = await fetch(
      `${API_BASE}/api/resume/${resumeId}/analyze`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target_role: targetRole }),
      },
    );

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || "Analysis failed");
    }

    const data = await waitForAnalysis(resumeId);
    if (state.selectedResumeId !== resumeId) return; // another resume is open now

    if (data.status === "not_resume") {
      feedbackContent.innerHTML = `
        <div style="padding:24px;background:rgba(245,158,11,0.1);border:1px solid rgba(245,158,11,0.3);border-radius:14px;text-align:center;">
          <i class="fas fa-file-circle-exclamation" style="color:#f59e0b;font-size:36px;margin-bottom:12px;display:block;"></i>
          <p style="font-weight:700;color:var(--fg);font-size:15px;margin:0 0 6px;">Not a Resume</p>
          <p style="font-size:13px;color:var(--fg-soft);margin:0 0 10px;">${escapeHtml(data.message || "The uploaded PDF does not appear to be a resume or CV.")}</p>
          <p style="font-size:12px;color:var(--fg-mute);margin:0;">Please upload your actual resume/CV in PDF format.</p>
        </div>`;
      showToast("Document rejected — does not appear to be a resume.", "error");
      return;
    }

    if (data.status !== "done") {
      const isImageErr = (data.message || "").toLowerCase().includes("scanned");
      feedbackContent.innerHTML = `
        <div style="padding:24px;border-radius:14px;text-align:center;background:${isImageErr ? "rgba(234,88,12,0.1)" : "var(--surface-2)"};border:1px solid ${isImageErr ? "rgba(234,88,12,0.3)" : "var(--border)"};">
          <i class="fas ${isImageErr ? "fa-image" : "fa-clock"}" style="font-size:36px;color:${isImageErr ? "#f97316" : "var(--fg-mute)"};margin-bottom:12px;display:block;"></i>
          <p style="font-weight:700;color:var(--fg);font-size:15px;margin:0 0 8px;">
            ${isImageErr ? "Image PDF Analysis Failed" : "Ami-Bridge AI Temporarily Unavailable"}
          </p>
          <p style="font-size:13px;color:var(--fg-soft);line-height:1.55;max-width:360px;margin:0 auto 16px;">${escapeHtml(data.message || "The analysis could not be completed.")}</p>
          <div style="display:flex;gap:10px;justify-content:center;">
            <button data-onclick="analyzeResume(${resumeId})"
              style="padding:8px 16px;background:#7c3aed;color:#fff;border:none;border-radius:8px;font-size:13px;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:6px;">
              <i class="fas fa-redo"></i> Try Again
            </button>
          </div>
        </div>`;
      showToast(isImageErr ? "Image PDF analysis failed — please try again." : "AI service busy — please try again.", "error");
      return;
    }

    // Update gemini_score in local state
    const r = state.resumes.find((r) => r.resume_id === resumeId);
    if (r) {
      r.gemini_score = data.score;
      r.ats_score = data.ats_score ?? null;
      r.target_role = data.target_role || targetRole || r.target_role || "Web Developer";
      renderResumes();
    }

    // ── Score card ────────────────────────────────────────────────────
    const score = data.score ?? null;
    const atsScore = data.ats_score ?? null;
    const scoreColor = score == null ? "text-white"
      : score >= 75 ? "text-green-300"
      : score >= 50 ? "text-yellow-300"
      : "text-red-300";

    document.getElementById("ai-score-display").className = "text-5xl font-black mb-1 " + scoreColor;
    document.getElementById("ai-score-display").textContent = score ?? "--";
    document.getElementById("ai-ats-score").textContent = atsScore != null ? atsScore : "--";
    document.getElementById("ai-target-role").textContent = data.target_role || r?.target_role || "Web Developer";
    document.getElementById("ai-summary-short").textContent = data.summary || "";
    scoreCard.classList.remove("hidden");

    // ── Feedback panel ────────────────────────────────────────────────
    const strengths = (data.strengths || []).map((s) =>
      `<li style="display:flex;gap:8px;align-items:flex-start;margin-bottom:8px;">
        <i class="fas fa-check-circle" style="color:#22c55e;margin-top:3px;flex-shrink:0;font-size:13px;"></i>
        <span style="font-size:13px;color:var(--fg);line-height:1.55;">${escapeHtml(s)}</span>
      </li>`).join("");

    const improvements = (data.improvements || []).map((imp) =>
      `<li style="display:flex;gap:8px;align-items:flex-start;margin-bottom:8px;">
        <i class="fas fa-times-circle" style="color: var(--text-bad);margin-top:3px;flex-shrink:0;font-size:13px;"></i>
        <span style="font-size:13px;color:var(--fg);line-height:1.55;">${escapeHtml(imp)}</span>
      </li>`).join("");

    const keywords = (data.keywords_missing || []).map((k) =>
      `<span style="display:inline-flex;padding:4px 11px;background:var(--surface-2);color:var(--fg);border:1px solid var(--border);border-radius:999px;font-size:11.5px;font-weight:600;">${escapeHtml(k)}</span>`
    ).join("");

    const sectionIcons = {
      contact: "fa-address-card", education: "fa-graduation-cap",
      skills: "fa-code", experience: "fa-briefcase", projects: "fa-rocket",
    };
    const sections = data.sections_feedback || {};
    const sectionsHTML = Object.entries(sections).map(([key, val]) =>
      `<div style="display:flex;gap:12px;padding:12px 14px;background:var(--surface-2);border-radius:12px;border:1px solid var(--border);margin-bottom:8px;">
        <div style="width:28px;height:28px;border-radius:8px;background:rgba(168,85,247,0.15);display:flex;align-items:center;justify-content:center;flex-shrink:0;margin-top:2px;">
          <i class="fas ${sectionIcons[key] || "fa-file-alt"}" style="color:#a855f7;font-size:11px;"></i>
        </div>
        <div style="flex:1;min-width:0;">
          <p style="font-size:10.5px;font-weight:700;color:var(--fg-mute);text-transform:uppercase;letter-spacing:0.06em;margin:0 0 4px;">${escapeHtml(key)}</p>
          <p style="font-size:13px;color:var(--fg);line-height:1.55;margin:0;">${escapeHtml(val)}</p>
        </div>
      </div>`).join("");

    feedbackContent.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:16px;">

        <!-- Summary -->
        <div style="padding:16px;background:rgba(99,102,241,0.1);border:1px solid rgba(99,102,241,0.25);border-radius:14px;">
          <p style="font-size:11px;font-weight:700;color: var(--text-info);text-transform:uppercase;letter-spacing:0.07em;margin:0 0 8px;display:flex;align-items:center;gap:6px;">
            <i class="fas fa-robot"></i> Ami-Bridge AI Summary
          </p>
          <p style="font-size:13px;color:var(--fg);line-height:1.6;margin:0;">${escapeHtml(data.summary || "No summary available.")}</p>
        </div>

        <!-- Pros & Cons -->
        <div class="ai-feedback-grid" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
          <div style="background:rgba(34,197,94,0.08);border:1px solid rgba(34,197,94,0.25);border-radius:14px;padding:16px;">
            <p style="font-size:11px;font-weight:700;color: var(--text-good);text-transform:uppercase;letter-spacing:0.07em;margin:0 0 12px;display:flex;align-items:center;gap:6px;">
              <i class="fas fa-thumbs-up"></i> Pros
            </p>
            <ul style="margin:0;padding:0;list-style:none;">
              ${strengths || "<li style='font-size:13px;color:var(--fg-mute);font-style:italic;'>No strengths identified</li>"}
            </ul>
          </div>
          <div style="background:rgba(248,113,113,0.08);border:1px solid rgba(248,113,113,0.25);border-radius:14px;padding:16px;">
            <p style="font-size:11px;font-weight:700;color: var(--text-bad);text-transform:uppercase;letter-spacing:0.07em;margin:0 0 12px;display:flex;align-items:center;gap:6px;">
              <i class="fas fa-thumbs-down"></i> Cons
            </p>
            <ul style="margin:0;padding:0;list-style:none;">
              ${improvements || "<li style='font-size:13px;color:var(--fg-mute);font-style:italic;'>No issues found</li>"}
            </ul>
          </div>
        </div>

        <!-- Missing ATS Keywords -->
        ${keywords ? `
        <div>
          <p style="font-size:11px;font-weight:700;color:var(--fg-mute);text-transform:uppercase;letter-spacing:0.07em;margin:0 0 10px;display:flex;align-items:center;gap:6px;">
            <i class="fas fa-tags" style="color:var(--fg-mute);"></i> Missing ATS Keywords
          </p>
          <div style="display:flex;flex-wrap:wrap;gap:7px;">${keywords}</div>
        </div>` : ""}

        <!-- Section Feedback -->
        ${sectionsHTML ? `
        <div>
          <p style="font-size:11px;font-weight:700;color:var(--fg-mute);text-transform:uppercase;letter-spacing:0.07em;margin:0 0 10px;display:flex;align-items:center;gap:6px;">
            <i class="fas fa-list-check" style="color:var(--fg-mute);"></i> Section Feedback
          </p>
          <div>${sectionsHTML}</div>
        </div>` : ""}

      </div>`;

    panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
    showToast("Ami-Bridge AI analysis complete!", "success");
    addNotification(
      "Resume scored " + (score ?? "--") + "/100. View your detailed feedback below.",
      "ai", "AI Analysis Complete"
    );
  } catch (err) {
    feedbackContent.innerHTML = `
      <div style="padding:24px;text-align:center;">
        <i class="fas fa-exclamation-triangle" style="font-size:28px;color: var(--text-bad);margin-bottom:10px;display:block;"></i>
        <p style="font-size:13px;font-weight:600;color:var(--fg);margin:0;">${escapeHtml(err.message)}</p>
      </div>`;
    showToast("Analysis error: " + err.message, "error");
  }
}

function deleteResume(id) {
  const resume = state.resumes.find((r) => r.resume_id === id);
  state.resumes = state.resumes.filter((r) => r !== resume);
  renderResumes();
  amiUndo({
    message: "Resume deleted.",
    url: `${API_BASE}/api/resume/${id}`,
    restore: () => {
      state.resumes = [...state.resumes, resume].sort((a, b) => new Date(b.upload_date) - new Date(a.upload_date));
      renderResumes();
    },
    done: () => {
    // If the deleted resume was selected / being viewed, hide the score card
    if (state.selectedResumeId === id || state.lastUploadedResumeId === id) {
      const scoreCard = document.getElementById("ai-score-card");
      if (scoreCard) scoreCard.classList.add("hidden");
      const scoreDisp = document.getElementById("ai-score-display");
      if (scoreDisp) scoreDisp.textContent = "--";
      state.selectedResumeId = null;
      state.lastUploadedResumeId = null;
    }
    // If no resumes remain, always hide the score card
    if (state.resumes.length === 0) {
      const scoreCard = document.getElementById("ai-score-card");
      if (scoreCard) scoreCard.classList.add("hidden");
    }
    },
  });
}

// Custom Toast Notification
function showToast(message, type = "info") {
  const container = document.getElementById("toast-container");
  const toast = document.createElement("div");

  const colors = {
    success: "bg-green-500",
    error: "bg-red-500",
    info: "bg-blue-500",
  };

  toast.className = `${colors[type]} text-white px-5 py-3.5 rounded-2xl fade-in flex items-center gap-3`;
  toast.style.minWidth = "280px";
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

function logout() {
  // Show custom confirmation modal instead of browser confirm()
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
  // Close on backdrop click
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

// --- 6. CHART.JS INTEGRATION ---
let trendChartInstance = null;
let companyChartInstance = null;

async function initCharts() {
  try {
    await amiCharts();
  } catch (_) {
    return; // the numbers above the charts are still there
  }
  const axisColor = "rgba(166,174,200,.75)";
  const gridColor = "rgba(255,255,255,.08)";

  // Prevent drawing charts if history is empty
  if (state.history.length === 0) {
    const noDataCanvas1 = document
      .getElementById("trendChart")
      .getContext("2d");
    const noDataCanvas2 = document
      .getElementById("companyChart")
      .getContext("2d");

    if (trendChartInstance) trendChartInstance.destroy();
    if (companyChartInstance) companyChartInstance.destroy();

    trendChartInstance = new Chart(noDataCanvas1, {
      type: "line",
      data: { labels: ["No Data"], datasets: [{ data: [] }] },
      options: {
        plugins: { legend: { display: false } },
        scales: { y: { display: false }, x: { display: false } },
      },
    });
    companyChartInstance = new Chart(noDataCanvas2, {
      type: "bar",
      data: { labels: ["No Data"], datasets: [{ data: [] }] },
      options: {
        plugins: { legend: { display: false } },
        scales: { y: { display: false }, x: { display: false } },
      },
    });
    return;
  }

  // Prepare Data from History
  // Reverse it back for chronological chart display
  const chronologicalHistory = [...state.history].reverse();
  const labels = chronologicalHistory.map((h) =>
    new Date(h.attempt_date).toLocaleDateString(),
  );
  const scores = chronologicalHistory.map((h) =>
    Math.round((h.total_score / h.max_score) * 100),
  );

  const companyCounts = {};
  state.history.forEach((h) => {
    companyCounts[h.company_name] =
      (companyCounts[h.company_name] || 0) + 1;
  });

  // Trend Chart
  const ctxTrend = document.getElementById("trendChart").getContext("2d");
  if (trendChartInstance) trendChartInstance.destroy();
  trendChartInstance = new Chart(ctxTrend, {
    type: "line",
    data: {
      labels: labels,
      datasets: [
        {
          label: "Accuracy %",
          data: scores,
          borderColor: "#2563eb",
          backgroundColor: "rgba(37, 99, 235, 0.1)",
          tension: 0.4,
          fill: true,
        },
      ],
    },
    options: {
      responsive: true,
      plugins: {
        legend: { labels: { color: axisColor } },
      },
      scales: {
        y: {
          beginAtZero: true,
          max: 100,
          ticks: { color: axisColor },
          grid: { color: gridColor },
        },
        x: {
          ticks: { color: axisColor, maxRotation: 0, autoSkip: true },
          grid: { color: "rgba(255,255,255,.04)" },
        },
      },
    },
  });

  // Company Chart
  const ctxComp = document
    .getElementById("companyChart")
    .getContext("2d");
  if (companyChartInstance) companyChartInstance.destroy();
  companyChartInstance = new Chart(ctxComp, {
    type: "bar",
    data: {
      labels: Object.keys(companyCounts),
      datasets: [
        {
          label: "Attempts",
          data: Object.values(companyCounts),
          backgroundColor: [
            "#ef4444",
            "#f97316",
            "#3b82f6",
            "#8b5cf6",
            "#10b981",
          ],
        },
      ],
    },
    options: {
      responsive: true,
      plugins: { legend: { display: false } },
      scales: {
        y: {
          beginAtZero: true,
          ticks: { stepSize: 1, color: axisColor },
          grid: { color: gridColor },
        },
        x: {
          ticks: { color: axisColor },
          grid: { color: "rgba(255,255,255,.04)" },
        },
      },
    },
  });
}
    
// ── LOCAL INTERNSHIPS ─────────────────────────────────────────────────
function buildInternshipMailto(internship) {
  const email = String(internship.apply_contact || "").trim();
  if (!email) return "";
  const subject = encodeURIComponent(`Application for ${internship.role} Internship`);
  const applicant = (state.currentUser && state.currentUser.name) ? state.currentUser.name : "Student";
  const body = encodeURIComponent(
    `Hello ${internship.company_name} team,\n\nI would like to apply for the ${internship.role} internship.\n\nRegards,\n${applicant}`
  );
  return `mailto:${email}?subject=${subject}&body=${body}`;
}

function handleInternshipApply(event, hasEmail) {
  if (hasEmail) return;
  event.preventDefault();
  showToast("Application email is missing for this listing.", "error");
}

window.internshipList = amiPagedList({
  url: (page) => amiListUrl("/api/internships", {
    page,
    search: document.getElementById("intern-search").value.trim(),
    type: document.getElementById("intern-filter-type").value,
  }),
  pager: "internship-pager",
  placeholder: () => (document.getElementById("internship-grid").innerHTML = amiSkeleton("card", 6)),
  box: "internship-grid",
  render: renderInternships,
});
window.searchInternships = amiDebounce(() => internshipList.load(1));

function renderInternships({ items, total, paid, unpaid }) {
  state.internships = items;
  const grid    = document.getElementById("internship-grid");
  const statsBar= document.getElementById("intern-stats-bar");
  const isFiltered = document.getElementById("intern-search").value.trim() || document.getElementById("intern-filter-type").value !== "all";

  // Stats bar
  statsBar.classList.toggle("hidden", total === 0);
  document.getElementById("intern-stat-total").textContent = total + " listing" + (total !== 1 ? "s" : "");
  document.getElementById("intern-stat-paid").textContent = paid + " Paid";
  document.getElementById("intern-stat-unpaid").textContent = unpaid + " Unpaid";

  if (items.length === 0) {
    grid.innerHTML = `
      <div class="col-span-full">
        <div class="text-center py-16 bg-white rounded-2xl border border-dashed border-slate-300">
          <div class="w-16 h-16 bg-slate-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <i class="fas fa-briefcase text-3xl text-slate-300"></i>
          </div>
          <p class="font-semibold text-slate-600">No internships found</p>
          <p class="text-fg-mute text-sm mt-1">${isFiltered ? "Try another search or choose All Types." : "Check back later — mentors and admins add listings regularly."}</p>
        </div>
      </div>`;
    return;
  }

  grid.innerHTML = items.map(i => {
    const isPaid     = i.type === "paid";
    const badgeCls   = isPaid ? "intern-badge-paid" : "intern-badge-unpaid";
    const badgeTxt   = isPaid ? "Paid" : "Unpaid";
    const applyColor = isPaid
      ? "background:#166534;color:#fff;"
      : "background:#854d0e;color:#fff;";
    const mailto     = buildInternshipMailto(i);
    const hasEmail   = Boolean(mailto);
    const emailText  = (i.apply_contact || "").trim() || "No email";

    return `<div class="intern-card">
      <!-- Top: role + badge -->
      <div class="flex items-start justify-between gap-3">
        <div class="flex-1 min-w-0">
          <h3 class="font-bold text-slate-800 text-base leading-snug truncate">${escapeHtml(i.role)}</h3>
          <p class="text-sm font-semibold text-primary mt-0.5 truncate">${escapeHtml(i.company_name)}</p>
        </div>
        <span class="intern-badge ${badgeCls} shrink-0">${badgeTxt}</span>
      </div>

      <!-- Meta row -->
      <div class="intern-meta">
        <span><i class="fas fa-map-marker-alt text-primary/60"></i>${escapeHtml(i.location)}</span>
        <span><i class="fas fa-clock text-primary/60"></i>${escapeHtml(i.duration)}</span>
        ${i.stipend ? `<span><i class="fas fa-indian-rupee-sign text-green-500"></i>${escapeHtml(i.stipend)}</span>` : ""}
      </div>

      <!-- Description -->
      <p class="text-sm text-slate-600 leading-relaxed line-clamp-3">${escapeHtml(i.description)}</p>

      <!-- Requirements -->
      ${i.requirements ? `<div class="intern-req"><strong>Requirements</strong>${escapeHtml(i.requirements)}</div>` : ""}

      <!-- Apply CTA -->
      <a href="${hasEmail ? escapeHtml(mailto) : "#"}"
        class="intern-apply-btn ${hasEmail ? "" : "disabled"}"
        data-onclick="handleInternshipApply(event, ${hasEmail})"
        style="${applyColor}">
        <i class="fas fa-envelope"></i>
        <span>${hasEmail ? "Send Application Email" : "Email Unavailable"}</span>
        <span class="intern-apply-email">${escapeHtml(emailText)}</span>
      </a>
    </div>`;
  }).join("");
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

function _buildStudentNotifications() {
  const items = [];
  const now   = Date.now();

  // 1. Unanalyzed resumes
  (state.resumes || []).forEach(r => {
    if (!r.gemini_score) {
      const role = r.target_role || "Web Developer";
      items.push({
        id:   "resume-unanalyzed-" + r.resume_id,
        icon: "fa-robot",
        color:"#8B5CF6",
        bg:   "#F5F3FF",
        title:"Resume needs AI check",
        body: (r.resume_name || "Your resume") + " has not been analysed yet for " + role + ".",
        action: () => { navigate("resume"); },
        time:  r.upload_date ? new Date(r.upload_date) : new Date(now - 3600000),
      });
    }
  });

  // 2. Low score warning (< 50)
  (state.resumes || []).forEach(r => {
    if (r.gemini_score != null && r.gemini_score < 50) {
      const role = r.target_role || "Web Developer";
      items.push({
        id:   "resume-low-" + r.resume_id,
        icon: "fa-triangle-exclamation",
        color:"#DC2626",
        bg:   "#FEF2F2",
        title:"Low AI score detected",
        body: (r.resume_name || "A resume") + " scored " + r.gemini_score + "/100 for " + role + ". Improve it!",
        action: () => { navigate("resume"); },
        time:  new Date(now - 7200000),
      });
    }
  });

  // 3. New mentor feedback
  (state.feedback || []).forEach((fb, i) => {
    items.push({
      id:   "feedback-" + i,
      icon: "fa-comment-dots",
      color:"#2563EB",
      bg:   "#EFF6FF",
      title:"Mentor feedback received",
      body: (fb.mentor_name || "Your mentor") + " left feedback on your resume.",
      action: () => { navigate("feedback"); },
      time:  fb.created_at ? new Date(fb.created_at) : new Date(now - 86400000),
    });
  });

  // 4. Available internships
  const active = (state.internships || []).filter(i => i.is_active !== false);
  if (active.length > 0) {
    items.push({
      id:   "internships-available",
      icon: "fa-briefcase",
      color:"#059669",
      bg:   "#ECFDF5",
      title: active.length + " internship" + (active.length > 1 ? "s" : "") + " available",
      body: "Local companies are looking for interns. Check them out!",
      action: () => { navigate("internships"); },
      time: new Date(now - 43200000),
    });
  }

  // 5. Practice encouragement if no attempts
  if ((state.history || []).length === 0) {
    items.push({
      id:   "practice-start",
      icon: "fa-laptop-code",
      color:"#F59E0B",
      bg:   "#FFFBEB",
      title:"Start practising!",
      body: "You haven't attempted any mock interviews yet. Practice makes perfect.",
      action: () => { navigate("practice"); },
      time: new Date(now - 172800000),
    });
  }

  // Sort newest first, cap at 10
  items.sort((a, b) => b.time - a.time);
  _notifState.items = items.slice(0, 10);
  _renderNotifDropdown();
}

function _renderNotifDropdown() {
  const list    = document.getElementById("notif-list");
  const badge   = document.getElementById("notif-badge");
  const dot     = document.getElementById("notif-indicator");
  const items   = _notifState.items;
  const unread  = items.filter(i => !_notifState.read.has(i.id)).length;

  // Update badge + dot
  if (unread > 0) {
    badge.textContent = unread;
    badge.style.display = "inline-block";
    dot.style.display   = "block";
  } else {
    badge.style.display = "none";
    dot.style.display   = "none";
  }

  if (items.length === 0) {
    list.innerHTML = `
      <div style="text-align:center;padding:32px 20px;color:var(--fg-mute);">
        <i class="fas fa-bell-slash" style="font-size:32px;margin-bottom:10px;display:block;opacity:0.35;"></i>
        <p style="font-size:13px;font-weight:600;color: var(--fg-mute);">All caught up!</p>
        <p style="font-size:12px;margin-top:4px;">No new notifications.</p>
      </div>`;
    return;
  }

  list.innerHTML = items.map(item => {
    const isRead = _notifState.read.has(item.id);
    const timeAgo = _timeAgo(item.time);
    return `<div data-onclick="_handleNotifClick('${item.id}')" style="
        padding:12px 18px;display:flex;gap:12px;align-items:flex-start;
        cursor:pointer;transition:background 0.15s;
        background:${isRead ? "transparent" : "var(--surface-2)"};
        border-left:3px solid ${isRead ? "transparent" : item.color};
      "
      data-hover="surface-2"
    >
      <div style="width:34px;height:34px;border-radius:10px;background:${item.bg};
        display:flex;align-items:center;justify-content:center;flex-shrink:0;">
        <i class="fas ${item.icon}" style="font-size:13px;color:${item.color};"></i>
      </div>
      <div style="flex:1;min-width:0;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
          <p style="font-size:13px;font-weight:${isRead ? "500" : "700"};color:var(--fg);line-height:1.3;">${escapeHtml(item.title)}</p>
          ${!isRead ? `<span style="width:7px;height:7px;border-radius:50%;background:${item.color};flex-shrink:0;margin-top:4px;"></span>` : ""}
        </div>
        <p style="font-size:12px;color:var(--fg-soft);margin-top:2px;line-height:1.4;">${escapeHtml(item.body)}</p>
        <p style="font-size:11px;color:var(--fg-mute);margin-top:4px;">${timeAgo}</p>
      </div>
    </div>`;
  }).join("");
}

function _handleNotifClick(id) {
  _notifState.read.add(id);
  const item = _notifState.items.find(i => i.id === id);
  if (item && item.action) item.action();
  closeNotifDropdown();
  _renderNotifDropdown();
}

function _timeAgo(date) {
  const diff = Math.floor((Date.now() - date) / 1000);
  if (diff < 60)    return "Just now";
  if (diff < 3600)  return Math.floor(diff/60) + "m ago";
  if (diff < 86400) return Math.floor(diff/3600) + "h ago";
  return Math.floor(diff/86400) + "d ago";
}

function toggleNotifDropdown(e) {
  e && e.stopPropagation();
  const dd = document.getElementById("notif-dropdown");
  const isHidden = dd.classList.contains("hidden");
  dd.classList.toggle("hidden");
  if (isHidden) {
    // Mark open — schedule close on outside click
    setTimeout(() => {
      document.addEventListener("click", _notifOutsideClick, { once: true });
    }, 10);
  }
}

function closeNotifDropdown() {
  document.getElementById("notif-dropdown").classList.add("hidden");
}

function _notifOutsideClick(e) {
  const wrapper = document.getElementById("notif-wrapper");
  if (wrapper && !wrapper.contains(e.target)) {
    closeNotifDropdown();
  } else {
    // Click was inside — re-attach listener
    setTimeout(() => {
      document.addEventListener("click", _notifOutsideClick, { once: true });
    }, 10);
  }
}

function markAllRead() {
  _notifState.items.forEach(i => _notifState.read.add(i.id));
  _renderNotifDropdown();
}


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
