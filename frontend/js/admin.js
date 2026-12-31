const $ = id => document.getElementById(id);
  let hierarchy = {};
  let records = [];

  function toast(msg, type){
    const t = $('toast');
    t.textContent = msg;
    t.className = 'toast show ' + (type || '');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.className = 'toast'; }, 3200);
  }

  function setOptions(select, placeholder, values){
    select.innerHTML = '';
    select.append(new Option(placeholder, ''));
    values.forEach(v => select.append(new Option(v.label ?? v, v.value ?? v)));
  }

  /* ----- Branch → year → semester → subject cascade ----- */
  function fillBranches(){
    setOptions($('upBranch'), 'Select branch', Object.keys(hierarchy).map(b => ({
      value: b, label: b === 'FIRST YEAR' ? 'First Year (all branches)' : b
    })));
    onBranchChange();
  }

  function onBranchChange(){
    const br = $('upBranch').value;
    const yr = $('upYear');
    if (br === 'FIRST YEAR') {
      yr.innerHTML = ''; yr.append(new Option('1st Year', '1')); yr.value = '1'; yr.disabled = false;
    } else if (br) {
      setOptions(yr, 'Select year', [{value:'2',label:'2nd Year'},{value:'3',label:'3rd Year'},{value:'4',label:'4th Year'}]);
      yr.disabled = false;
    } else {
      setOptions(yr, 'Select branch first', []);
    }
    onYearChange();
  }

  function onYearChange(){
    const br = $('upBranch').value, yr = $('upYear').value;
    const sems = (hierarchy[br] && hierarchy[br][yr]) ? Object.keys(hierarchy[br][yr]) : [];
    setOptions($('upSem'), yr ? 'Select semester' : 'Select year first', sems);
    onSemChange();
  }

  function onSemChange(){
    const br = $('upBranch').value, yr = $('upYear').value, sem = $('upSem').value;
    const subs = (hierarchy[br] && hierarchy[br][yr] && hierarchy[br][yr][sem]) || [];
    setOptions($('upSubject'), sem ? 'Select subject' : 'Select semester first', subs);
  }

  $('upBranch').addEventListener('change', onBranchChange);
  $('upYear').addEventListener('change', onYearChange);
  $('upSem').addEventListener('change', onSemChange);

  $('dropFile').addEventListener('click', () => $('upFile').click());
  $('upFile').addEventListener('change', () => {
    const f = $('upFile').files[0];
    $('fileName').textContent = f ? `${f.name} (${Math.round(f.size / 1024)} KB)` : 'No file chosen';
  });

  /* ----- Upload ----- */
  $('uploadForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const file = $('upFile').files[0];
    if (!file) { toast('Please choose a file.', 'error'); return; }

    const fd = new FormData();
    fd.append('branch', $('upBranch').value);
    fd.append('year_of_study', $('upYear').value);
    fd.append('semester', $('upSem').value);
    fd.append('subject', $('upSubject').value);
    fd.append('exam_type', $('upExam').value);
    fd.append('exam_year', $('upExamYear').value);
    fd.append('title', $('upTitle').value.trim());
    fd.append('file', file);

    const btn = $('upBtn');
    btn.disabled = true; btn.textContent = 'Uploading…';
    try {
      const res = await fetch('/api/papers', { method: 'POST', body: fd });
      const data = await res.json();
      if (data.success) {
        toast('Paper uploaded and archived.', 'success');
        e.target.reset();
        $('fileName').textContent = 'No file chosen';
        fillBranches();
        loadStats();
        loadRecords();
      } else {
        toast(data.error || 'Upload failed.', 'error');
      }
    } catch (err) {
      toast('Could not reach the server.', 'error');
    } finally {
      btn.disabled = false; btn.textContent = 'Upload paper';
    }
  });

  /* ----- Stats ----- */
  async function loadStats(){
    try {
      const d = await (await fetch('/api/stats')).json();
      if (d.success) {
        $('sPapers').textContent = d.stats.papers;
        $('sDownloads').textContent = d.stats.downloads;
        $('sUsers').textContent = d.stats.users;
        $('sAdmins').textContent = d.stats.admins;
      }
    } catch (e) { /* keep placeholders */ }
  }

  /* ----- Records ----- */
  async function loadRecords(){
    try {
      const d = await (await fetch('/api/papers')).json();
      records = d.papers || [];
      renderRecent();
      renderRecords();
    } catch (e) {
      toast('Could not load records.', 'error');
    }
  }

  function cell(text, sub){
    const td = document.createElement('td');
    td.textContent = text;
    if (sub) {
      const s = document.createElement('div');
      s.className = 'sub'; s.textContent = sub; td.appendChild(s);
    }
    return td;
  }

  function renderRecent(){
    const body = $('recentBody');
    body.innerHTML = '';
    const latest = records.slice(0, 6);
    $('recentCount').textContent = records.length ? `${records.length} total` : '';
    if (!latest.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td'); td.colSpan = 4; td.className = 'empty'; td.textContent = 'No papers yet.';
      tr.appendChild(td); body.appendChild(tr); return;
    }
    latest.forEach(p => {
      const tr = document.createElement('tr');
      tr.append(cell(p.subject, p.branch + ' · ' + p.semester), cell(p.exam_type), cell(p.exam_year), cell(String(p.download_count || 0)));
      body.appendChild(tr);
    });
  }

  function renderRecords(){
    const q = $('filter').value.trim().toLowerCase();
    const list = q ? records.filter(p =>
      [p.subject, p.branch, p.semester, p.exam_type, String(p.exam_year), p.title].join(' ').toLowerCase().includes(q)
    ) : records;

    const body = $('recBody');
    body.innerHTML = '';
    if (!list.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td'); td.colSpan = 7; td.className = 'empty';
      td.textContent = records.length ? 'No papers match this filter.' : 'No papers archived yet.';
      tr.appendChild(td); body.appendChild(tr); return;
    }

    list.forEach(p => {
      const tr = document.createElement('tr');
      tr.append(cell(String(p.id)), cell(p.subject, p.title));
      tr.append(cell(p.branch, p.semester));
      tr.append(cell(p.exam_type), cell(String(p.exam_year)), cell(String(p.download_count || 0)));

      const actTd = document.createElement('td');
      const acts = document.createElement('div'); acts.className = 'acts';
      const view = document.createElement('a');
      view.className = 'btn small'; view.textContent = 'View';
      view.href = `/api/papers/${p.id}/view`; view.target = '_blank'; view.rel = 'noopener';
      const del = document.createElement('button');
      del.className = 'btn small danger'; del.type = 'button'; del.textContent = 'Delete';
      del.addEventListener('click', () => deletePaper(p));
      acts.append(view, del); actTd.appendChild(acts); tr.appendChild(actTd);
      body.appendChild(tr);
    });
  }

  async function deletePaper(p){
    if (!confirm(`Delete "${p.subject} — ${p.exam_type} (${p.exam_year})" permanently?`)) return;
    try {
      const res = await fetch(`/api/papers/${p.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        toast('Paper deleted.', 'success');
        loadStats(); loadRecords();
      } else {
        toast(data.error || 'Could not delete.', 'error');
      }
    } catch (e) {
      toast('Could not reach the server.', 'error');
    }
  }

  $('filter').addEventListener('input', renderRecords);

  $('logoutBtn').addEventListener('click', async () => {
    try { await fetch('/api/auth/logout', { method: 'POST' }); } catch (e) {}
    location.href = '/login';
  });

  /* ----- Start: confirm admin, then load everything ----- */
  async function init(){
    try {
      const me = await (await fetch('/api/auth/me')).json();
      if (!me.authenticated || !me.user || me.user.role !== 'admin') {
        location.href = '/login';
        return;
      }
      $('who').textContent = `Signed in as ${me.user.name} · ${me.user.college_id}`;
      const h = await (await fetch('/api/hierarchy')).json();
      hierarchy = h.hierarchy || {};
      fillBranches();
      loadStats();
      loadRecords();
    } catch (e) {
      toast('Could not load the dashboard.', 'error');
    }
  }
  init();
