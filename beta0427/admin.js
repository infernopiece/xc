let adminView = 'overview';
let adminSnapshot = null;
let adminRequest = 0;
let ownerControls = false;
let adminRoles = [];

async function adminPanel(view = 'overview') {
  if (!session || !admin || !ready()) return;
  closeModal();
  if (currentMode !== 'Admin') mode('Admin');
  const request = ++adminRequest;
  const account = authId(),
    profile = uid();
  ownerControls = false;
  adminRoles = [];
  adminView = view;
  adminSnapshot = null;
  $('adminPage').innerHTML =
    '<div class="admin-heading"><div><h1>Admin panel</h1></div><button class="secondary" onclick="home()">Back to Brixvo</button></div><p class="muted" role="status">Loading moderation tools…</p>';
  try {
    const snapshot = result(await db.rpc('brixvo_admin_snapshot', { actor_profile: profile }));
    if (request !== adminRequest || account !== authId() || !adminPageActive()) return;
    const owner = await db.rpc('brixvo_owner_allowed', { profile });
    const roles =
      owner.data === true && !owner.error
        ? await db.rpc('brixvo_admin_roles', { actor_profile: profile })
        : null;
    if (request !== adminRequest || account !== authId() || profile !== uid() || !adminPageActive()) return;
    ownerControls = !!roles && !roles.error;
    adminRoles = ownerControls ? roles.data || [] : [];
    adminSnapshot = snapshot;
    renderAdminPanel();
  } catch (e) {
    if (request === adminRequest && account === authId() && adminPageActive()) {
      $('adminPage').innerHTML =
        `<h1>Admin panel</h1><p class="error">${esc(e.message || 'Unable to load the admin panel.')}</p><button class="secondary" onclick="adminPanel(adminView)">Retry</button> <button class="secondary" onclick="home()">Back to Brixvo</button>`;
    }
  }
}
function setAdminView(view) {
  if (!adminSnapshot || !admin) return;
  adminView = view;
  renderAdminPanel();
}
function renderAdminContent() {
  const el = $('adminPage');
  if (!adminPageActive() || !adminSnapshot || !admin) return;
  const a = adminSnapshot;
  const tabs = [
    ['overview', 'Overview'],
    ['profiles', 'Profiles'],
    ['reports', 'Reports'],
    ['activity', 'Activity'],
  ];
  el.innerHTML = `<div class="admin-heading"><div><h1>Admin panel</h1></div><div class="admin-heading-actions"><button class="secondary" onclick="home()">Back to Brixvo</button><button class="secondary" onclick="adminPanel(adminView)">Refresh</button></div></div><div class="admin-layout"><div class="admin-tabs" role="group" aria-label="Admin sections">${tabs.map(([id, label]) => `<button class="${id === adminView ? 'selected' : ''}" aria-pressed="${id === adminView}" onclick="setAdminView('${id}')">${label}</button>`).join('')}</div><div class="admin-body"><div id="adminContent"></div><p class="error" id="adminError" role="alert"></p></div></div>`;
  const content = $('adminContent');
  if (adminView === 'overview') {
    content.innerHTML = `<div class="admin-stats">${[
      ['Profiles', a.profiles],
      ['Shared projects', a.projects],
      ['Pending reports', a.pending],
      ['Verified profiles', a.verified],
    ]
      .map(([label, value]) => `<div><small>${label}</small><strong>${esc(value)}</strong></div>`)
      .join(
        '',
      )}</div><h3>Moderation queue</h3><button class="primary" onclick="setAdminView('reports')">Review reports</button>`;
  } else if (adminView === 'profiles') {
    content.innerHTML =
      '<input class="field" id="adminSearch" placeholder="Search profiles" aria-label="Search profiles" oninput="renderAdminProfiles()"><div id="adminProfiles"></div>';
    renderAdminProfiles();
  } else if (adminView === 'reports') {
    content.innerHTML = `<h3>Pending reports</h3><p class="muted">Showing the newest 100 pending reports in each category. Reviewing a report does not remove content.</p>${(a.reports || []).map((r) => `<article class="admin-report"><div class="admin-report-meta"><strong>${r.kind === 'profile' ? 'Profile comment' : 'Project or comment'}</strong><time>${esc(new Date(r.created_at).toLocaleString())}</time></div><p>${esc(r.reason)}</p>${r.body ? `<blockquote>${esc(r.body)}</blockquote>` : ''}<div class="admin-actions">${r.profile_id ? `<button class="secondary" onclick="closeModal();creator('${r.profile_id}')">Open profile</button>` : r.project_id ? `<button class="secondary" onclick="project('${r.project_id}')">Open project</button>` : ''}<button class="secondary" onclick="adminReview('${r.kind}','${r.id}')">Mark reviewed</button></div></article>`).join('') || '<p class="empty-state">No pending reports.</p>'}`;
  } else {
    content.innerHTML = `<h3>Recent admin activity</h3>${(a.activity || []).map((r) => `<div class="admin-report"><strong>${esc(r.action)}</strong><p class="muted">${esc(new Date(r.created_at).toLocaleString())} · ${esc(r.target_id)}</p></div>`).join('') || '<p class="empty-state">No recorded actions yet.</p>'}`;
  }
}
function renderAdminProfiles() {
  if (!adminPageActive() || !adminSnapshot) return;
  const q = $('adminSearch').value.trim().toLowerCase();
  const matches = (adminSnapshot.members || []).filter((p) =>
    `${p.username} ${p.display_name || ''}`.toLowerCase().includes(q),
  );
  $('adminProfiles').innerHTML =
    `<p class="muted">${matches.length} matching profiles among the first 200 profiles (alphabetical).</p>` +
    (matches
      .map(
        (p) =>
          `<div class="admin-member"><div><strong>${esc(p.display_name || p.username)}${verifiedBadge(p)}</strong><small>@${esc(p.username)}</small></div><button class="secondary" onclick="closeModal();creator('${p.id}')">View</button><button class="secondary" onclick="adminRename('${p.id}')">Change username</button><button class="secondary" onclick="adminDisplayName('${p.id}')">Change display name</button><button class="secondary" onclick="adminVerify('${p.id}',${!p.verified})">${p.verified ? 'Remove verification' : 'Verify'}</button>${ownerControls && p.id !== uid() ? `<button class="secondary" onclick="adminRole('${p.id}',${!adminRoles.includes(p.id)})">${adminRoles.includes(p.id) ? 'Remove admin' : 'Promote to admin'}</button>` : ''}</div>`,
      )
      .join('') || '<p class="empty-state">No matching profiles.</p>');
}
async function adminMutation(name, args) {
  if (!admin || busy || !adminPageActive()) return;
  busy = true;
  const account = authId(),
    actor = uid();
  try {
    result(await db.rpc(name, { ...args, actor_profile: uid() }));
    if (account !== authId() || actor !== uid()) return;
    await refreshData();
    if (account === authId() && actor === uid() && adminPageActive()) await adminPanel(adminView);
  } catch (e) {
    if (account === authId() && $('adminError')) $('adminError').textContent = e.message || 'Action failed.';
  } finally {
    busy = false;
  }
}
function adminVerify(id, enabled) {
  if (confirm(enabled ? 'Verify this profile?' : 'Remove this profile’s verification?'))
    adminMutation('brixvo_admin_verify', { target: id, enabled });
}
function adminReview(kind, id) {
  if (confirm('Mark this report reviewed? The content will remain unchanged.'))
    adminMutation('brixvo_admin_review', { report_type: kind, target: id });
}

function adminPageActive() {
  return currentMode === 'Admin' && !$('adminPage').hidden && !!session && admin;
}
function updateAdminPage(next) {
  const open = next === 'Admin' && !!session && admin;
  $('adminPage').hidden = !open;
  document.querySelector('main.wrap').classList.toggle('admin-view', open);
  if (!open) {
    adminRequest++;
    adminSnapshot = null;
    $('adminPage').innerHTML = '';
  }
}

function adminRename(id) {
  if (!adminPageActive() || busy) return;
  const member = adminSnapshot?.members?.find((p) => p.id === id);
  if (!member) return;
  show(
    `<div class="simple-settings"><h2>Change username</h2><p class="muted">Current username: @${esc(member.username)}</p><form id="adminRenameForm" onsubmit="event.preventDefault();submitAdminRename('${id}')"><label for="adminUsername">New username</label><input class="field" id="adminUsername" value="${esc(member.username)}" required minlength="2" maxlength="24" pattern="[A-Za-z0-9_\\-]{2,24}" autocomplete="off" spellcheck="false"><p class="muted">2–24 letters, numbers, underscores or hyphens.</p><div class="actions"><button class="primary" id="adminRenameSave" type="submit">Save username</button><button class="secondary" type="button" onclick="closeModal()">Cancel</button></div></form></div>`,
  );
  $('adminUsername').focus();
  $('adminUsername').select();
}
async function submitAdminRename(id) {
  if (!adminPageActive() || busy || !$('adminRenameForm')) return;
  const member = adminSnapshot?.members?.find((p) => p.id === id);
  if (!member) return;
  const form = $('adminRenameForm');
  const name = $('adminUsername').value.trim();
  if (!/^[A-Za-z0-9_-]{2,24}$/.test(name))
    return err(Error('Use 2–24 letters, numbers, underscores or hyphens.'));
  if (name === member.username) return closeModal();
  busy = true;
  $('adminRenameSave').disabled = true;
  const account = authId(),
    actor = uid();
  let saved = false;
  try {
    result(
      await db.rpc('brixvo_admin_rename', {
        actor_profile: uid(),
        target: id,
        new_username: name,
        expected_username: member.username,
      }),
    );
    saved = true;
    if (account !== authId() || actor !== uid()) return;
    if ($('adminRenameForm') === form) closeModal();
    await loadLinkedProfiles(uid());
    await refreshData();
    if (account === authId() && actor === uid() && adminPageActive()) await adminPanel('profiles');
  } catch (e) {
    if (account !== authId() || actor !== uid()) return;
    const message = saved
      ? 'Username saved. Refresh to see the change.'
      : e.code === '23505'
        ? 'That username is already taken.'
        : e.message || 'Unable to change username.';
    const output = $('adminRenameForm') === form ? $('dialogError') : $('adminError');
    if (output) output.textContent = message;
    else status(message);
  } finally {
    busy = false;
    if ($('adminRenameForm') === form) $('adminRenameSave').disabled = false;
  }
}

function adminDisplayName(id) {
  if (!adminPageActive() || busy) return;
  const member = adminSnapshot?.members?.find((p) => p.id === id);
  if (!member) return;
  show(
    `<h2>Change display name</h2><p class="muted">@${esc(member.username)}</p><form onsubmit="event.preventDefault();submitAdminDisplayName('${id}')"><label>Display name<input class="field" id="adminDisplayNameInput" maxlength="40" value="${esc(member.display_name || '')}"></label><div class="actions"><button class="primary" type="submit">Save display name</button><button class="secondary" type="button" onclick="closeModal()">Cancel</button></div></form>`,
  );
}
async function submitAdminDisplayName(id) {
  if (!adminPageActive() || busy || !$('adminDisplayNameInput')) return;
  const name = $('adminDisplayNameInput').value.trim();
  busy = true;
  const account = authId(),
    actor = uid();
  try {
    result(await db.rpc('brixvo_admin_display_name', { actor_profile: uid(), target: id, new_name: name }));
    if (account !== authId() || actor !== uid()) return;
    closeModal();
    await loadLinkedProfiles(uid());
    await refreshData();
    if (account === authId() && actor === uid() && adminPageActive()) await adminPanel('profiles');
  } catch (e) {
    if (account === authId()) err(e);
  } finally {
    busy = false;
  }
}

function adminRole(id, enabled) {
  if (!ownerControls || !adminPageActive()) return;
  if (
    confirm(
      enabled
        ? 'Grant administrator access to this profile?'
        : 'Remove administrator access from this profile?',
    )
  )
    adminMutation('brixvo_set_admin', { actor_profile: uid(), target: id, enabled });
}
