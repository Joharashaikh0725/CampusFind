/* =====================================================================
   College Resource Hub: connected front end
   Talks to the Flask API (which stores everything in Supabase/PostgreSQL)
   ===================================================================== */
const $ = id => document.getElementById(id);
const EXAM_TYPES = ["IAE 1", "IAE 2", "END SEM"];
const CREDIT_LIMIT = 7;
let H = {};            // academic hierarchy from /api/hierarchy
let ME = null;         // signed-in user
let quota = null;      // download credits from /api/downloads/quota
let attSubjects = [];  // attendance subjects (summary) from the API
let openSubjectId = null;
let lastMarkedId = null;

/* ---------- Helpers ---------- */
async function api(url, opts = {}) {
  const o = Object.assign({ headers: {} }, opts);
  if (o.body !== undefined && !(o.body instanceof FormData)) {
    o.headers["Content-Type"] = "application/json";
    o.body = JSON.stringify(o.body);
  }
  let res;
  try { res = await fetch(url, o); }
  catch (e) { return { ok: false, status: 0, data: { error: "Cannot reach the server." } }; }
  let data = {};
  try { data = await res.json(); } catch (e) {}
  return { ok: res.ok, status: res.status, data };
}
function showToast(msg, type) {
  const t = $("toast");
  t.textContent = msg;
  t.className = "toast show " + (type || "");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => { t.className = "toast"; }, 3200);
}
function setView(v) { document.body.dataset.view = v; }
function setHeader(title, hint) { $("sectionTitle").textContent = title; $("sectionHint").textContent = hint || ""; }
function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
}
function fillSelect(sel, items, placeholder) {
  sel.innerHTML = "";
  if (placeholder !== null) sel.append(new Option(placeholder, ""));
  items.forEach(it => sel.append(new Option(it.label, it.value)));
}
function confetti(count) {
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const cs = getComputedStyle(document.documentElement);
  const colours = ["--accent", "--primary", "--accent-deep", "--surface-2"].map(v => cs.getPropertyValue(v).trim());
  for (let i = 0; i < (count || 60); i++) {
    const el = document.createElement("span");
    el.className = "confetti";
    el.style.left = Math.random() * 100 + "vw";
    el.style.background = colours[i % colours.length];
    el.style.setProperty("--dx", (Math.random() * 240 - 120) + "px");
    el.style.setProperty("--dur", (2 + Math.random() * 1.6) + "s");
    el.style.animationDelay = (Math.random() * 0.5) + "s";
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 4200);
  }
}

/* ---------- Admin dashboard ---------- */
function openAdminDashboard() {
  if (window.CRH_INLINE_ADMIN) {            // preview: the dashboard runs inside this page
    setView("admin");
    $("adminFrame").srcdoc = window.CRH_INLINE_ADMIN;
  } else {                                  // full project: the dashboard is served at /admin
    location.href = "/admin";
  }
}
window.addEventListener("message", e => {
  if (e.data === "crh-logout") logout();
});

/* ---------- Login / register ---------- */
function showAuthTab(which) {
  const isLogin = which === "login";
  $("tabLogin").classList.toggle("active", isLogin);
  $("tabRegister").classList.toggle("active", !isLogin);
  $("tabLogin").setAttribute("aria-selected", isLogin);
  $("tabRegister").setAttribute("aria-selected", !isLogin);
  $("loginForm").hidden = !isLogin;
  $("registerForm").hidden = isLogin;
  $("loginFoot").hidden = !isLogin;
  $("loginErr").textContent = "";
  $("regErr").textContent = "";
}
$("tabLogin").addEventListener("click", () => showAuthTab("login"));
$("navSignIn").addEventListener("click", () => { showAuthTab("login"); setNav("navSignIn"); });
$("navRegister").addEventListener("click", () => { showAuthTab("register"); setNav("navRegister"); });
function setNav(activeId) {
  ["navSignIn", "navRegister"].forEach(id => $(id).classList.toggle("active", id === activeId));
}
$("tabLogin").addEventListener("click", () => setNav("navSignIn"));
$("tabRegister").addEventListener("click", () => setNav("navRegister"));
$("tabRegister").addEventListener("click", () => showAuthTab("register"));

$("loginForm").addEventListener("submit", async e => {
  e.preventDefault();
  const err = $("loginErr"); err.textContent = "";
  const identifier = $("loginId").value.trim();
  const password = $("loginPwd").value;
  if (!identifier || !password) { err.textContent = "Enter your ID or email and password."; return; }
  const r = await api("/api/auth/login", { method: "POST", body: { identifier, password } });
  if (!r.ok) { err.textContent = r.data.error || "Sign in failed."; return; }
  if (r.data.user.role === "admin") { openAdminDashboard(); return; }
  e.target.reset();
  await enterStudent();
  confetti(60);
  showToast(`Signed in as ${r.data.user.name}.`);
});

$("registerForm").addEventListener("submit", async e => {
  e.preventDefault();
  const err = $("regErr"); err.textContent = "";
  const body = {
    name: $("regName").value.trim(),
    college_name: $("regCollege").value.trim(),
    college_id: $("regCollegeId").value.trim(),
    branch: $("regBranch").value,
    email: $("regEmail").value.trim(),
    password: $("regPwd").value
  };
  if (!body.name || !body.college_name || !body.college_id || !body.branch || !body.email || !body.password) { err.textContent = "Please fill in every field."; return; }
  if (body.password.length < 6) { err.textContent = "Password must be at least 6 characters."; return; }
  if (body.password !== $("regConfirm").value) { err.textContent = "Passwords do not match."; return; }
  const r = await api("/api/auth/register", { method: "POST", body });
  if (!r.ok) { err.textContent = r.data.error || "Could not create the account."; return; }
  e.target.reset();
  await enterStudent();
  confetti(60);
  showToast(`Account created. Welcome, ${body.name}!`);
});

async function logout() {
  await api("/api/auth/logout", { method: "POST" });
  ME = null; quota = null; attSubjects = []; openSubjectId = null;
  applyBrand();
  const frame = $("adminFrame"); if (frame) frame.removeAttribute("srcdoc");
  setView("login");
  showAuthTab("login");
  showToast("You have been signed out.");
}
$("logoutBtn").addEventListener("click", logout);
$("sfLogout").addEventListener("click", logout);

/* ---------- College brand: logo circle + name, and the student's name in the top bar ---------- */
function initialsOf(name) {
  const skip = new Set(["of", "and", "the", "for", "in", "at", "&"]);
  return name.split(/\s+/).filter(w => w && !skip.has(w.toLowerCase())).map(w => w[0]).join("").slice(0, 5).toUpperCase();
}
function applyBrand() {
  const college = ME && ME.college_name ? ME.college_name : "";
  $("logoMark").textContent = college ? initialsOf(college) : "CRH";
  $("logoLink").title = college || "College Resource Hub";
  $("brandName").textContent = college || "College Resource Hub";
  const signedIn = !!(ME && ME.role === "student");
  $("heroHint").hidden = !(signedIn && !college);
  $("heroHint").textContent = "Add your college name in My profile and it will show in the logo circle.";
  $("authUser").style.display = signedIn ? "flex" : "none";
  $("tabProfile").hidden = !signedIn;
  $("heroName").textContent = signedIn ? `Hi, ${ME.name}` : "Find your question papers";
  $("whoName").textContent = signedIn ? ME.name : "";
}

/* ---------- My profile (same details as registration) ---------- */
function populateProfile() {
  if (!ME) return;
  fillSelect($("pfBranch"), Object.keys(H).filter(b => b !== "FIRST YEAR").map(b => ({ value: b, label: b })), null);
  $("pfName").value = ME.name || "";
  $("pfCollege").value = ME.college_name || "";
  $("pfCollegeId").value = ME.college_id || "";
  $("pfBranch").value = ME.branch || "";
  $("pfEmail").value = ME.email || "";
  $("pfCurPwd").value = ""; $("pfNewPwd").value = ""; $("pfConfirmPwd").value = "";
  $("pfErr").textContent = ""; $("pfOk").textContent = "";
}
$("profileForm").addEventListener("submit", async e => {
  e.preventDefault();
  const err = $("pfErr"), ok = $("pfOk");
  err.textContent = ""; ok.textContent = "";
  const body = {
    name: $("pfName").value.trim(),
    college_name: $("pfCollege").value.trim(),
    college_id: $("pfCollegeId").value.trim(),
    email: $("pfEmail").value.trim(),
    branch: $("pfBranch").value,
    current_password: $("pfCurPwd").value,
    new_password: $("pfNewPwd").value
  };
  if (!body.name || !body.college_name || !body.college_id || !body.email || !body.branch) { err.textContent = "Please fill in every field."; return; }
  if (body.new_password) {
    if (body.new_password.length < 6) { err.textContent = "New password must be at least 6 characters."; return; }
    if (body.new_password !== $("pfConfirmPwd").value) { err.textContent = "New passwords do not match."; return; }
    if (!body.current_password) { err.textContent = "Enter your current password to set a new one."; return; }
  }
  const r = await api("/api/auth/profile", { method: "PUT", body });
  if (!r.ok) { err.textContent = r.data.error || "Could not save your profile."; return; }
  ME = r.data.user;
  applyBrand();
  populateProfile();
  ok.textContent = "Profile updated successfully.";
  showToast("Profile updated.", "success");
});

/* ---------- Student portal ---------- */
async function enterStudent() {
  const r = await api("/api/auth/me");
  if (!r.data.authenticated || !r.data.user) { setView("login"); return; }
  ME = r.data.user;
  if (ME.role === "admin") { openAdminDashboard(); return; }
  setView("student");
  applyBrand();
  $("heroName").textContent = `Hi, ${ME.name}`;
  path = [];
  render();
  await refreshQuota();
  renderList();
}

async function refreshQuota() {
  const r = await api("/api/downloads/quota");
  if (r.ok) quota = r.data;
  renderCredits();
}
function renderCredits() {
  if (!quota) return;
  $("heroCredits").textContent = quota.unlimited ? "∞" : `${quota.remaining}/${quota.limit}`;
  const pct = quota.unlimited ? 100 : Math.round((quota.remaining / quota.limit) * 100);
  $("credRing").style.setProperty("--p", pct);
}
setInterval(() => { if (ME) refreshQuota(); }, 30000);

/* ---------- Archive: browse by year, branch, semester, subject, exam ---------- */
let path = [];
function go(entry) { path.push(entry); render(); window.scrollTo({ top: 0, behavior: "smooth" }); }
function jumpTo(i) { path = path.slice(0, i + 1); render(); }
function home() { path = []; render(); }
function back() { path.pop(); render(); }

function renderCrumbs() {
  const box = $("crumbs");
  box.innerHTML = "";
  const trail = [{ label: "Home" }, ...path];
  trail.forEach((step, i) => {
    const isLast = i === trail.length - 1;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "crumb" + (isLast ? " current" : "");
    b.textContent = step.label;
    b.disabled = isLast;
    b.addEventListener("click", () => (i === 0 ? home() : jumpTo(i - 1)));
    box.append(b);
    if (!isLast) { const s = document.createElement("span"); s.className = "crumb-sep"; s.textContent = "›"; box.append(s); }
  });
}

function makeCard(item, onClick) {
  const card = document.createElement("button");
  card.className = "card";
  card.type = "button";
  card.innerHTML = `
    <div class="card-top">
      <span class="card-num"></span>
      <span class="card-arrow" aria-hidden="true">→</span>
    </div>
    <div class="card-title"></div>
    <div class="card-meta"></div>`;
  card.querySelector(".card-num").textContent = item.num;
  card.querySelector(".card-title").textContent = item.title;
  card.querySelector(".card-meta").textContent = item.meta || "";
  card.addEventListener("click", onClick);
  return card;
}

function renderCards(title, hint, items) {
  setHeader(title, hint);
  const grid = document.createElement("div");
  grid.className = "grid";
  items.forEach((it, i) => grid.append(makeCard({ num: String(i + 1).padStart(2, "0"), title: it.title, meta: it.meta }, it.onClick)));
  $("content").append(grid);
}

function render() {
  renderCrumbs();
  $("backBtn").disabled = path.length === 0;
  const content = $("content");
  content.innerHTML = "";
  const scr = path.length ? path[path.length - 1] : { screen: "home" };

  if (scr.screen === "home") {
    return renderCards("Select your year", "Start with your year of study to find question papers.", [
      { title: "First Year", meta: "Semester 1 · Semester 2", onClick: () => go({ screen: "fySems", label: "First Year" }) },
      { title: "Second / Third / Fourth Year", meta: "Select branch first", onClick: () => go({ screen: "branches", label: "Other Years" }) }
    ]);
  }
  if (scr.screen === "fySems") {
    const sems = Object.keys((H["FIRST YEAR"] || {})["1"] || {});
    return renderCards("First Year", "Pick a semester", sems.map(s => ({
      title: s, meta: `${(H["FIRST YEAR"]["1"][s] || []).length} subjects`,
      onClick: () => go({ screen: "subjects", label: s, branch: "FIRST YEAR", sem: s })
    })));
  }
  if (scr.screen === "branches") {
    return renderCards("Select branch", "Choose your branch", Object.keys(H).filter(b => b !== "FIRST YEAR").map(b => ({
      title: b, meta: "2nd · 3rd · 4th year", onClick: () => go({ screen: "years", label: b, branch: b })
    })));
  }
  if (scr.screen === "years") {
    const names = { 2: "Second Year", 3: "Third Year", 4: "Fourth Year" };
    return renderCards(`${scr.branch} — year`, "Select your year", Object.keys(H[scr.branch] || {}).map(y => ({
      title: names[y] || `Year ${y}`, meta: "Select semester",
      onClick: () => go({ screen: "sems", label: names[y] || `Year ${y}`, branch: scr.branch, year: y })
    })));
  }
  if (scr.screen === "sems") {
    return renderCards(`${scr.branch} · ${scr.label}`, "Select semester", Object.keys((H[scr.branch] || {})[scr.year] || {}).map(s => ({
      title: s, meta: `${H[scr.branch][scr.year][s].length} subjects`,
      onClick: () => go({ screen: "subjects", label: s, branch: scr.branch, year: scr.year, sem: s })
    })));
  }
  if (scr.screen === "subjects") {
    const list = scr.year
      ? H[scr.branch][scr.year][scr.sem]
      : H[scr.branch]["1"][scr.sem];
    return renderCards(`${scr.branch} · ${scr.sem}`, "Choose a subject", list.map(s => ({
      title: s, meta: "Previous year papers",
      onClick: () => go({ screen: "exams", label: s, branch: scr.branch, sem: scr.sem, subject: s })
    })));
  }
  if (scr.screen === "exams") {
    return renderCards(scr.subject, "Choose an exam", EXAM_TYPES.map(e => ({
      title: e, meta: "View archived papers",
      onClick: () => go({ screen: "papers", label: e, branch: scr.branch, sem: scr.sem, subject: scr.subject, exam: e })
    })));
  }
  if (scr.screen === "papers") return renderPapers(scr);
}

async function renderPapers(scr) {
  setHeader(`${scr.exam} — archived papers`, scr.subject);
  const q = new URLSearchParams({ branch: scr.branch, semester: scr.sem, subject: scr.subject, exam_type: scr.exam });
  const r = await api(`/api/papers?${q.toString()}`);
  const list = (r.data && r.data.papers) || [];
  const box = document.createElement("div");
  box.className = "paper-list";
  if (!list.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "No papers archived yet for this exam.";
    box.append(empty);
  }
  list.forEach(p => {
    const row = document.createElement("div");
    row.className = "paper";
    row.innerHTML = `
      <div class="paper-info">
        <div class="paper-year"></div>
        <div class="paper-tag"></div>
      </div>
      <div class="paper-actions">
        <button class="btn" type="button" data-a="view">View</button>
        <button class="btn primary" type="button" data-a="download">Download</button>
      </div>`;
    row.querySelector(".paper-year").textContent = `${p.exam_type} — ${p.exam_year}`;
    row.querySelector(".paper-tag").textContent = p.title || p.subject;
    row.querySelector('[data-a="view"]').addEventListener("click", () => window.open(`/api/papers/${p.id}/view`, "_blank", "noopener"));
    row.querySelector('[data-a="download"]').addEventListener("click", () => downloadPaper(p.id, `${p.subject} — ${p.exam_type} (${p.exam_year})`));
    box.append(row);
  });
  if (!r.ok && r.status !== 0) showToast(r.data.error || "Could not load papers.", "error");
  $("content").append(box);
}

async function downloadPaper(id, label) {
  const res = await fetch(`/api/papers/${id}/download`);
  if (!res.ok) {
    let msg = "Download failed.";
    try { msg = (await res.json()).error || msg; } catch (e) {}
    showToast(msg, "error");
    refreshQuota();
    return;
  }
  const blob = await res.blob();
  const cd = res.headers.get("Content-Disposition") || "";
  const m = cd.match(/filename="?([^";]+)"?/);
  saveBlob(blob, m ? m[1] : `paper_${id}.pdf`);
  await refreshQuota();
  showToast(quota && !quota.unlimited ? `Downloading ${label}. ${quota.remaining} of ${quota.limit} credits left.` : `Downloading ${label}.`);
}

$("backBtn").addEventListener("click", back);
$("logoHome").addEventListener("click", () => { document.querySelector('.hub-tab[data-tab="archive"]').click(); home(); window.scrollTo({ top: 0, behavior: "smooth" }); });

/* ---------- Tabs ---------- */
function activateTab(name) {
  document.querySelectorAll(".hub-tab").forEach(b => b.classList.toggle("active", b.dataset.tab === name));
  $("panelArchive").classList.toggle("active", name === "archive");
  $("panelTools").classList.toggle("active", name === "tools");
  $("panelAttend").classList.toggle("active", name === "attend");
  $("panelProfile").classList.toggle("active", name === "profile");
  if (name === "profile") populateProfile();
  window.scrollTo({ top: 0, behavior: "smooth" });
  if (name === "attend") { if (openSubjectId) renderDetail(); else renderList(); }
}
document.querySelectorAll(".hub-tab").forEach(b => b.addEventListener("click", () => activateTab(b.dataset.tab)));
document.querySelectorAll("[data-goto]").forEach(b => b.addEventListener("click", () => activateTab(b.dataset.goto)));
$("sfTop").addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));

/* ---------- Student PDF toolkit (runs in the browser) ---------- */
document.querySelectorAll(".sub-tab").forEach(btn => btn.addEventListener("click", () => {
  document.querySelectorAll(".sub-tab").forEach(b => b.classList.toggle("active", b === btn));
  const map = { merge: "paneMerge", photo: "panePhoto", text: "paneText" };
  Object.entries(map).forEach(([k, id]) => $(id).classList.toggle("active", k === btn.dataset.sub));
}));
function ensurePdfName(n) { n = (n || "output").trim() || "output"; return n.toLowerCase().endsWith(".pdf") ? n : n + ".pdf"; }

let mergeFiles = [];
$("mergeDrop").addEventListener("click", () => $("mergeInput").click());
$("mergeInput").addEventListener("change", e => { mergeFiles.push(...Array.from(e.target.files)); e.target.value = ""; renderMerge(); });
function renderMerge() {
  const box = $("mergeList"); box.innerHTML = "";
  mergeFiles.forEach((f, i) => {
    const row = document.createElement("div"); row.className = "list-item";
    const s = document.createElement("span"); s.textContent = `${i + 1}. ${f.name}`;
    const b = document.createElement("button"); b.type = "button"; b.textContent = "×";
    b.addEventListener("click", () => { mergeFiles.splice(i, 1); renderMerge(); });
    row.append(s, b); box.append(row);
  });
}
$("mergeRun").addEventListener("click", async () => {
  if (mergeFiles.length < 2) { showToast("Choose at least 2 PDF files.", "error"); return; }
  try {
    const out = await PDFLib.PDFDocument.create();
    for (const f of mergeFiles) {
      const doc = await PDFLib.PDFDocument.load(await f.arrayBuffer());
      (await out.copyPages(doc, doc.getPageIndices())).forEach(p => out.addPage(p));
    }
    saveBlob(new Blob([await out.save()], { type: "application/pdf" }), ensurePdfName($("mergeName").value));
    showToast("Merged PDF downloaded.", "success");
  } catch (e) { showToast("Could not merge. Check that every file is a valid PDF.", "error"); }
});

let photos = [];
$("photoDrop").addEventListener("click", () => $("photoInput").click());
$("photoInput").addEventListener("change", e => {
  Array.from(e.target.files).forEach(f => {
    const r = new FileReader();
    r.onload = ev => { photos.push({ data: ev.target.result }); renderPhotos(); };
    r.readAsDataURL(f);
  });
  e.target.value = "";
});
function renderPhotos() {
  const box = $("photoThumbs"); box.innerHTML = "";
  photos.forEach((p, i) => {
    const img = document.createElement("img"); img.src = p.data; img.alt = `Page ${i + 1}`;
    box.append(img);
  });
}
$("photoRun").addEventListener("click", () => {
  if (!photos.length) { showToast("Choose at least one photo.", "error"); return; }
  try {
    const pdf = new window.jspdf.jsPDF({ unit: "pt", format: "a4" });
    const W = pdf.internal.pageSize.getWidth(), Hh = pdf.internal.pageSize.getHeight(), m = 24;
    photos.forEach((p, i) => {
      if (i > 0) pdf.addPage();
      const props = pdf.getImageProperties(p.data);
      const ratio = Math.min((W - 2 * m) / props.width, (Hh - 2 * m) / props.height);
      const w = props.width * ratio, h = props.height * ratio;
      pdf.addImage(p.data, "JPEG", (W - w) / 2, (Hh - h) / 2, w, h);
    });
    pdf.save(ensurePdfName($("photoName").value));
    showToast("PDF downloaded.", "success");
  } catch (e) { showToast("Could not convert these images.", "error"); }
});
$("textRun").addEventListener("click", () => {
  const body = $("textBody").value.trim();
  if (!body) { showToast("Type some notes first.", "error"); return; }
  const title = $("textTitle").value.trim() || "Notes";
  try {
    const pdf = new window.jspdf.jsPDF({ unit: "pt", format: "a4" });
    const W = pdf.internal.pageSize.getWidth(), Hh = pdf.internal.pageSize.getHeight(), m = 42;
    let y = 56;
    pdf.setFont("helvetica", "bold"); pdf.setFontSize(18); pdf.text(title, m, y); y += 20;
    pdf.setFont("helvetica", "normal"); pdf.setFontSize(11);
    pdf.splitTextToSize(body, W - 2 * m).forEach(line => {
      if (y > Hh - m) { pdf.addPage(); y = m; }
      pdf.text(line, m, y); y += 16;
    });
    pdf.save(ensurePdfName(title.replace(/\s+/g, "_")));
    showToast("Notes PDF downloaded.", "success");
  } catch (e) { showToast("Could not create the PDF.", "error"); }
});

/* ---------- Attendance (saved to the database per student) ---------- */
const RING_MINI = 2 * Math.PI * 32, RING_BIG = 2 * Math.PI * 90;
const STATUS_COLOUR = { safe: "var(--primary)", warn: "var(--accent-deep)", danger: "var(--primary-dark)", idle: "var(--accent)" };
const STATUS_LABEL = { safe: "Safe", warn: "Borderline", danger: "At risk", idle: "No lectures" };

function getTarget() { return parseInt($("aTarget").value, 10) || 75; }
function statusOf(p, total, target) { if (!total) return "idle"; if (p >= target) return "safe"; if (p >= 65) return "warn"; return "danger"; }
function needToReach(a, t, target) {
  if (!t || (a / t) * 100 >= target) return 0;
  let k = 0; while (((a + k) / (t + k)) * 100 < target && k < 100000) k++; return k;
}
function canMiss(a, t, target) {
  if (!t || (a / t) * 100 < target) return 0;
  let x = 0; while ((a / (t + x + 1)) * 100 >= target && x < 100000) x++; return x;
}
function hintFor(a, t, target) {
  if (!t) return "No lectures yet. Tap + Present or − Absent to log your first class.";
  if ((a / t) * 100 >= target) return `You are safe. You can miss ${canMiss(a, t, target)} more lecture(s) and stay at ${target}%.`;
  return `Attend ${needToReach(a, t, target)} lecture(s) in a row to reach ${target}%.`;
}
function fmtDate(iso) { return new Date(iso).toLocaleString([], { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }); }

async function loadSubjects() {
  const r = await api("/api/attendance/subjects");
  attSubjects = r.ok ? (r.data.subjects || []) : [];
  return r;
}

async function renderList() {
  if (!ME || ME.role !== "student") return;
  await loadSubjects();
  const target = getTarget();
  $("aTargetVal").textContent = target + "%";
  const grid = $("subjGrid");
  grid.innerHTML = "";
  attSubjects.forEach((s, i) => {
    const st = statusOf(s.percent, s.total, target);
    const card = document.createElement("div");
    card.className = "subj-card " + st;
    card.style.animationDelay = (i * 0.06) + "s";
    if (s.id === lastMarkedId) card.classList.add("bump");
    card.innerHTML = `
      <div class="mini">
        <svg viewBox="0 0 80 80" aria-hidden="true">
          <circle class="mb" cx="40" cy="40" r="32"></circle>
          <circle class="mf" cx="40" cy="40" r="32" style="stroke:${STATUS_COLOUR[st]}"></circle>
        </svg>
        <div class="mt">${s.total ? s.percent + "%" : "—"}</div>
      </div>
      <div class="sc-name"></div>
      <div class="sc-counts">${s.attended} attended · ${s.missed} missed<br>${s.total} lectures</div>
      <span class="sc-pill ${st}">${STATUS_LABEL[st]}</span>
      <div class="sc-acts">
        <button class="att" type="button">+1 Attended</button>
        <button class="mis" type="button">+1 Missed</button>
      </div>
      <button class="sc-view" type="button">View log →</button>`;
    card.querySelector(".sc-name").textContent = s.name;
    card.querySelector(".att").addEventListener("click", () => quickMark(s.id, "present"));
    card.querySelector(".mis").addEventListener("click", () => quickMark(s.id, "absent"));
    card.querySelector(".sc-view").addEventListener("click", () => openSubject(s.id));
    grid.append(card);
    requestAnimationFrame(() => {
      card.querySelector(".mf").style.strokeDashoffset = RING_MINI - (s.total ? s.percent / 100 : 0) * RING_MINI;
      countUp(card.querySelector(".mt"), s.total ? s.percent : 0, 900);
    });
  });
  $("subjEmpty").hidden = attSubjects.length > 0;
  lastMarkedId = null;
}

function countUp(el, to, ms) {
  if (!el) return;
  if (!to) { el.textContent = el.textContent === "—" ? "—" : "0%"; return; }
  const start = performance.now();
  const step = now => {
    const t = Math.min(1, (now - start) / ms);
    el.textContent = (Math.round(to * (1 - Math.pow(1 - t, 3)) * 10) / 10) + "%";
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

async function quickMark(id, status) {
  const r = await api(`/api/attendance/subjects/${id}/entries`, { method: "POST", body: { status } });
  if (!r.ok) { showToast(r.data.error || "Could not save.", "error"); return; }
  lastMarkedId = id;
  await renderList();
  if (status === "present") confetti(14);
  showToast(status === "present" ? `+1 attended in ${r.data.subject.name}.` : `+1 missed in ${r.data.subject.name}.`);
}

function openSubject(id) {
  openSubjectId = id;
  $("attList").hidden = true;
  $("attDetail").hidden = false;
  renderDetail();
  window.scrollTo({ top: 0, behavior: "smooth" });
}
async function closeSubject() {
  openSubjectId = null;
  $("attDetail").hidden = true;
  $("attList").hidden = false;
  await renderList();
}

async function renderDetail() {
  const r = await api(`/api/attendance/subjects/${openSubjectId}`);
  if (!r.ok) { closeSubject(); return; }
  const s = r.data.subject, target = getTarget();
  const st = statusOf(s.percent, s.total, target);
  $("dName").textContent = s.name;
  const pill = $("dPill"); pill.className = "sc-pill " + st; pill.textContent = STATUS_LABEL[st];
  $("dVal").textContent = (s.total ? s.percent : 0) + "%";
  $("dCap").textContent = `${s.attended} of ${s.total} lectures`;
  const ring = $("dRingBar");
  ring.style.stroke = STATUS_COLOUR[st];
  requestAnimationFrame(() => { ring.style.strokeDashoffset = RING_BIG - (s.total ? s.percent / 100 : 0) * RING_BIG; });
  $("dHint").textContent = hintFor(s.attended, s.total, target);
  $("dTargetTxt").textContent = `Target ${target}%`;

  const log = $("dLog"); log.innerHTML = "";
  $("dLogCount").textContent = `${r.data.entries.length} logged`;
  if (s.opening.total) {
    const row = document.createElement("div"); row.className = "log-item";
    row.innerHTML = `<div class="log-main"><div class="log-title"></div><div class="log-date">Opening balance</div></div><span class="log-chip open">Opening</span>`;
    row.querySelector(".log-title").textContent = `${s.opening.attended} of ${s.opening.total} before tracking`;
    log.append(row);
  }
  if (!r.data.entries.length) {
    const d = document.createElement("div"); d.className = "log-empty"; d.textContent = "No entries yet."; log.append(d);
  }
  r.data.entries.forEach(en => {
    const row = document.createElement("div"); row.className = "log-item";
    row.innerHTML = `<div class="log-main"><div class="log-title"></div><div class="log-date"></div></div>
      <span class="log-chip ${en.status}"></span><button class="log-del" type="button" title="Remove this entry">✕</button>`;
    row.querySelector(".log-title").textContent = en.status === "present" ? "Present" : "Absent";
    row.querySelector(".log-date").textContent = fmtDate(en.created_at);
    row.querySelector(".log-chip").textContent = en.status === "present" ? "Present" : "Absent";
    row.querySelector(".log-del").addEventListener("click", async () => {
      const d = await api(`/api/attendance/entries/${en.id}`, { method: "DELETE" });
      if (d.ok) { showToast("Entry removed."); renderDetail(); }
    });
    log.append(row);
  });
}

async function markSubject(status) {
  const r = await api(`/api/attendance/subjects/${openSubjectId}/entries`, { method: "POST", body: { status } });
  if (!r.ok) { showToast(r.data.error || "Could not save.", "error"); return; }
  await renderDetail();
  const ring = $("bigRing"); ring.classList.remove("bump"); void ring.offsetWidth; ring.classList.add("bump");
  showToast(status === "present" ? `Marked present in ${r.data.subject.name}.` : `Marked absent in ${r.data.subject.name}.`);
}
$("dPresent").addEventListener("click", () => markSubject("present"));
$("dAbsent").addEventListener("click", () => markSubject("absent"));
$("attBack").addEventListener("click", closeSubject);
$("dDelete").addEventListener("click", async () => {
  const s = attSubjects.find(x => x.id === openSubjectId);
  if (!confirm(`Delete ${s ? s.name : "this subject"} and its whole log?`)) return;
  const r = await api(`/api/attendance/subjects/${openSubjectId}`, { method: "DELETE" });
  if (r.ok) { showToast("Subject deleted."); closeSubject(); }
});

$("aTarget").value = localStorage.getItem("crh_target_v1") || "75";
$("aTarget").addEventListener("input", () => {
  localStorage.setItem("crh_target_v1", $("aTarget").value);
  if (openSubjectId) renderDetail(); else renderList();
});

/* Add subject */
function openSubj() { $("subjModal").classList.add("open"); $("subjErr").textContent = ""; setTimeout(() => $("subjName").focus(), 50); }
function closeSubjModal() { $("subjModal").classList.remove("open"); }
$("addSubjBtn").addEventListener("click", openSubj);
$("subjClose").addEventListener("click", closeSubjModal);
$("subjModal").addEventListener("click", e => { if (e.target.id === "subjModal") closeSubjModal(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") closeSubjModal(); });
$("subjForm").addEventListener("submit", async e => {
  e.preventDefault();
  const err = $("subjErr"); err.textContent = "";
  const body = {
    name: $("subjName").value.trim(),
    attended: parseInt($("subjAtt").value, 10) || 0,
    total: parseInt($("subjTot").value, 10) || 0
  };
  if (!body.name) { err.textContent = "Enter a subject name."; return; }
  const r = await api("/api/attendance/subjects", { method: "POST", body });
  if (!r.ok) { err.textContent = r.data.error || "Could not add the subject."; return; }
  e.target.reset(); $("subjAtt").value = 0; $("subjTot").value = 0;
  closeSubjModal();
  await renderList();
  showToast(`Added ${body.name}. Tap it to start marking.`);
});

/* Subject suggestions from the curriculum */
function buildSubjectList() {
  const set = new Set();
  Object.values(H).forEach(yrs => Object.values(yrs).forEach(sems => Object.values(sems).forEach(list => list.forEach(x => set.add(x)))));
  const dl = $("subjList"); dl.innerHTML = "";
  [...set].sort().forEach(x => { const o = document.createElement("option"); o.value = x; dl.append(o); });
}

/* Register: branch list (students) */
function fillRegisterBranches() {
  fillSelect($("regBranch"), Object.keys(H).filter(b => b !== "FIRST YEAR").map(b => ({ value: b, label: b })), "Select your branch");
}

/* ---------- Colour themes: one click = next colour + falling paper ---------- */
const THEMES = [
  { id: "dusty", name: "Dusty Pink", swatch: ["#EBD8D0", "#3A2418", "#B98A7E"] },
  { id: "baby", name: "Baby Blue", swatch: ["#F3EAD3", "#2F4A5E", "#8FB3C9"] },
  { id: "magenta", name: "Viva Magenta", swatch: ["#D9C2AE", "#5A1E2E", "#C77A8C"] },
  { id: "latte", name: "Latte", swatch: ["#CDBBAA", "#3E2E26", "#B39382"] },
  { id: "forest", name: "Forest Sage", swatch: ["#E4EBDD", "#2E4A3A", "#8FB08C"] },
  { id: "ocean", name: "Ocean Teal", swatch: ["#F2E9D8", "#104E5C", "#58AAB0"] },
  { id: "sunset", name: "Sunset", swatch: ["#F6DCCB", "#7A2E1E", "#E8845F"] },
  { id: "lavender", name: "Lavender", swatch: ["#E6DDF2", "#4A2C60", "#AA8CD6"] },
  { id: "rosegold", name: "Rose Gold", swatch: ["#F3DCD6", "#6E3A3E", "#D9A08F"] },
];

function applyTheme(id, save = true) {
  const t = THEMES.find(x => x.id === id) || THEMES[0];
  const root = document.documentElement;
  root.classList.add("theme-anim");
  root.dataset.theme = t.id;
  $("themeName").textContent = t.name;
  setTimeout(() => root.classList.remove("theme-anim"), 900);
  const frame = $("adminFrame");
  if (frame && frame.contentWindow) frame.contentWindow.postMessage({ crhTheme: t.id }, "*");
  if (save) { try { localStorage.setItem("crh_proto_theme_v1", t.id); } catch (e) {} }
}

function nextTheme() {
  const current = document.documentElement.dataset.theme || "dusty";
  const i = THEMES.findIndex(t => t.id === current);
  return THEMES[(i + 1) % THEMES.length];
}

function firecracker(x, y) {
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const cs = getComputedStyle(document.documentElement);
  const colours = ["--accent", "--primary", "--accent-deep", "--surface-2", "--cream"].map(v => cs.getPropertyValue(v).trim());
  const ring = document.createElement("span");
  ring.className = "boom";
  ring.style.left = x + "px";
  ring.style.top = y + "px";
  document.body.appendChild(ring);
  setTimeout(() => ring.remove(), 700);
  for (let i = 0; i < 34; i++) {
    const s = document.createElement("span");
    s.className = "spark";
    const angle = (Math.PI * 2 * i) / 34 + Math.random() * 0.25;
    const dist = 60 + Math.random() * 90;
    s.style.left = (x - 4) + "px";
    s.style.top = (y - 4) + "px";
    s.style.background = colours[i % colours.length];
    s.style.setProperty("--dx", (Math.cos(angle) * dist).toFixed(1) + "px");
    s.style.setProperty("--dy", (Math.sin(angle) * dist).toFixed(1) + "px");
    s.style.width = s.style.height = (5 + Math.random() * 6) + "px";
    document.body.appendChild(s);
    setTimeout(() => s.remove(), 1000);
  }
}

function paperRain(count) {
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const cs = getComputedStyle(document.documentElement);
  const colours = ["--accent", "--primary", "--accent-deep", "--surface-2", "--cream", "--accent"].map(v => cs.getPropertyValue(v).trim());
  for (let n = 0; n < count; n++) {
    const bit = document.createElement("span");
    bit.className = "paper-bit";
    const dur = 3.2 + Math.random() * 2.4;          // seconds to fall
    const delay = Math.random() * 0.9;              // staggered start
    bit.style.left = (Math.random() * 100) + "vw";
    bit.style.setProperty("--dx", (Math.random() * 180 - 90).toFixed(0) + "px");
    bit.style.setProperty("--sway", (30 + Math.random() * 60).toFixed(0) + "px");
    bit.style.setProperty("--spin", (360 + Math.random() * 540).toFixed(0) + "deg");
    bit.style.setProperty("--dur", dur.toFixed(2) + "s");
    bit.style.setProperty("--delay", delay.toFixed(2) + "s");
    const piece = document.createElement("i");
    piece.style.background = colours[n % colours.length];
    piece.style.animationDuration = (0.2 + Math.random() * 0.5).toFixed(2) + "s";
    bit.append(piece);
    document.body.appendChild(bit);
    // remove only after the piece has finished falling
    setTimeout(() => bit.remove(), (dur + delay) * 1000 + 400);
  }
}

$("themeFab").addEventListener("click", e => {
  const t = nextTheme();
  applyTheme(t.id);
  const r = e.currentTarget.getBoundingClientRect();
  firecracker(r.left + r.width / 2, r.top + r.height / 2);
  paperRain(90);
});

/* ---------- Dynamic effects ---------- */
(function () {
  const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const root = document.documentElement;
  if (!reduce) {
    window.addEventListener("pointermove", e => {
      root.style.setProperty("--mx", e.clientX + "px");
      root.style.setProperty("--my", e.clientY + "px");
      const card = e.target.closest && e.target.closest(".card");
      document.querySelectorAll(".card[data-tilt]").forEach(c => { if (c !== card) { c.style.setProperty("--rx", "0deg"); c.style.setProperty("--ry", "0deg"); } });
      if (!card) return;
      card.dataset.tilt = "1";
      const r = card.getBoundingClientRect();
      card.style.setProperty("--ry", (((e.clientX - r.left) / r.width - 0.5) * 12).toFixed(2) + "deg");
      card.style.setProperty("--rx", (-((e.clientY - r.top) / r.height - 0.5) * 12).toFixed(2) + "deg");
    }, { passive: true });
  }
  document.addEventListener("pointerdown", e => {
    const b = e.target.closest(".btn, .btn-sm, .auth-btn, .login-btn, .btn-full, .sub-tab, .hub-tab, .sf-top, .sc-acts button, .sc-view, .mark-btns button");
    if (!b || reduce) return;
    const r = b.getBoundingClientRect();
    const s = document.createElement("span");
    s.className = "ripple";
    const size = Math.max(r.width, r.height);
    s.style.width = s.style.height = size + "px";
    s.style.left = (e.clientX - r.left - size / 2) + "px";
    s.style.top = (e.clientY - r.top - size / 2) + "px";
    b.appendChild(s);
    setTimeout(() => s.remove(), 750);
  });
  const hero = document.querySelector(".hero");
  if (hero && !reduce) {
    [["o1", 3, 0], ["o2", 3, 0]].forEach(([cls]) => {
      const orbit = document.createElement("div");
      orbit.className = "orbit " + cls;
      const count = cls === "o1" ? 2 : 3;
      for (let i = 0; i < count; i++) {
        const arm = document.createElement("div");
        arm.className = "arm";
        arm.style.transform = `rotate(${(360 / count) * i}deg)`;
        const dot = document.createElement("i");
        dot.className = "dot";
        arm.append(dot);
        orbit.append(arm);
      }
      hero.append(orbit);
    });
    for (let i = 0; i < 16; i++) {
      const p = document.createElement("span");
      p.className = "particle";
      const size = 4 + Math.random() * 10;
      p.style.width = p.style.height = size + "px";
      p.style.left = (Math.random() * 100) + "%";
      p.style.animationDuration = (6 + Math.random() * 7) + "s";
      p.style.animationDelay = (-Math.random() * 10) + "s";
      hero.appendChild(p);
    }
  }
})();

/* ---------- Start ---------- */
async function init() {
  const h = await api("/api/hierarchy");
  H = (h.data && h.data.hierarchy) || {};
  fillRegisterBranches();
  buildSubjectList();
  const me = await api("/api/auth/me");
  if (me.data && me.data.authenticated && me.data.user) {
    if (me.data.user.role === "admin") { openAdminDashboard(); return; }
    await enterStudent();
  } else {
    setView("login");
  }
  let t = "dusty";
  try { t = localStorage.getItem("crh_proto_theme_v1") || "dusty"; } catch (e) {}
  applyTheme(t, false);
}
init();
