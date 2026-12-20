let studioRows = [],
  studioItems = [],
  announcementRows = [],
  blockedIds = new Set(),
  communityProfile = null,
  communityError = '',
  studioOpen = null,
  communityOwner = false,
  communityLoaded = false,
  communityRequest = 0;
let studioMineOnly = false;
const communityModes = ['Studios', 'Activity', 'Announcements'];
const isBlocked = (id) => communityProfile === uid() && blockedIds.has(id);
const communityEmpty = (message) => `<div class="community-empty"><p>${esc(message)}</p></div>`;
function communityErrorText(e) {
  return e?.message || String(e);
}
async function loadCommunity(renderPage = true) {
  const actor = uid();
  if (!session || !actor || !me) return;
  const request = ++communityRequest;
  if (communityProfile !== actor) {
    communityProfile = actor;
    studioRows = [];
    studioItems = [];
    announcementRows = [];
    blockedIds = new Set();
    communityOwner = false;
    communityLoaded = false;
    communityError = '';
    studioMineOnly = false;
    studioOpen = null;
    announcementOpen = null;
  }
  try {
    const responses = await Promise.all([
      db.from('brixvo_studios').select('*').order('created_at', { ascending: false }).limit(100),
      db.from('brixvo_studio_projects').select('*').limit(1000),
      db.from('brixvo_announcements').select('*').order('created_at', { ascending: false }).limit(50),
      db.from('brixvo_blocks').select('blocked_id').eq('blocker_id', actor),
      db.rpc('brixvo_owner_allowed', { profile: actor }),
    ]);
    if (actor !== uid() || !session || request !== communityRequest) return;
    const [s, items, a, b, o] = responses.map(result);
    const selectedNews = currentMode === 'Announcements' ? announcementOpen : null;
    const selectedStudio = currentMode === 'Studios' ? studioOpen : null;
    if (selectedNews && !a.some((row) => row.id === selectedNews)) {
      const row = result(
        await db.from('brixvo_announcements').select('*').eq('id', selectedNews).maybeSingle(),
      );
      if (row) a.push(row);
    }
    if (selectedStudio && !s.some((row) => row.id === selectedStudio)) {
      const row = result(await db.from('brixvo_studios').select('*').eq('id', selectedStudio).maybeSingle());
      if (row) {
        s.push(row);
        const members =
          result(
            await db.from('brixvo_studio_projects').select('*').eq('studio_id', selectedStudio).limit(1000),
          ) || [];
        items.push(
          ...members.filter(
            (member) =>
              !items.some(
                (item) => item.studio_id === member.studio_id && item.project_id === member.project_id,
              ),
          ),
        );
      }
    }
    if (actor !== uid() || !session || request !== communityRequest) return;
    studioRows = s || [];
    studioItems = items || [];
    announcementRows = a || [];
    blockedIds = new Set((b || []).map((r) => r.blocked_id));
    communityOwner = o === true;
    communityError = '';
    communityLoaded = true;
  } catch (e) {
    if (actor !== uid() || request !== communityRequest) return;
    communityError = communityErrorText(e);
    communityLoaded = false;
  }
  if (renderPage) renderCommunity();
}
function communityPage(next) {
  if (!ready()) return;
  closeModal();
  studioOpen = null;
  announcementOpen = null;
  studioMineOnly = false;
  mode(next);
  loadCommunity();
}
function studioPage(id) {
  studioTab = 'Projects';
  studioOpen = id;
  mode('Studios');
}
function studioCard(s) {
  const p = person(s.owner_id);
  const members = studioItems.filter(
    (i) =>
      i.studio_id === s.id &&
      get(i.project_id) &&
      listed(get(i.project_id)) &&
      !isBlocked(get(i.project_id).owner_id),
  );
  return `<article class="studio-tile"><button class="studio-cover" onclick="studioPage('${s.id}')" aria-label="Open ${esc(s.title)}">${validProjectThumbnail(s.cover_image) ? `<img class="studio-art" src="${s.cover_image}" alt="">` : `<svg viewBox="0 0 48 48"  width="42" height="42" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linejoin="round"><rect x="8" y="13" width="32" height="27" rx="5"/><path d="M15 13V9h18v4M17 23h14M17 29h9"/></svg>`}</button><div class="studio-text"><button class="studio-title" onclick="studioPage('${s.id}')">${esc(s.title)}</button><small>${members.length} ${members.length === 1 ? 'project' : 'projects'} · @${esc(p?.username || 'Creator')}</small>${s.description ? `<p>${esc(s.description)}</p>` : ''}</div></article>`;
}
function announcementCard(a, detail = false) {
  const p = person(a.author_id);
  return `<article class="announcement-card"><div class="announcement-meta"><span class="announcement-label">Brixvo news</span><time>${esc(new Date(a.created_at).toLocaleDateString())}</time></div><h3>${esc(a.title)}</h3><p>${esc(a.body)}</p><small class="muted">@${esc(p?.username || 'Brixvo')}</small><div class="community-actions">${detail ? `<button class="text-action" onclick="copyNewsLink('${a.id}')">Share link</button>` : `<button class="text-action" onclick="openNews('${a.id}')">Read more</button>`}${communityOwner ? `<button class="text-action danger" onclick="deleteAnnouncement('${a.id}')">Remove</button>` : ''}</div></article>`;
}
function activityEntries() {
  const followed = new Set(follows.map((f) => f.creator_id));
  const shared = projects
    .filter((p) => listed(p) && followed.has(p.owner_id) && !isBlocked(p.owner_id))
    .map((p) => ({ id: p.id, owner: p.owner_id, title: p.title, date: p.created_at, kind: 'project' }));
  const studios =
    communityProfile === uid() && communityLoaded
      ? studioRows
          .filter((s) => followed.has(s.owner_id) && !isBlocked(s.owner_id))
          .map((s) => ({ id: s.id, owner: s.owner_id, title: s.title, date: s.created_at, kind: 'studio' }))
      : [];
  return [...shared, ...studios].sort((a, b) => new Date(b.date) - new Date(a.date));
}
function activityMarkup(compact = false) {
  const entries = activityEntries().slice(0, compact ? 5 : 50);
  if (!entries.length)
    return compact
      ? '<div class="front-empty"><p>Updates from creators you follow will appear here.</p><button class="text-action" onclick="explore();selectSearch(&quot;creators&quot;)">Find creators</button></div>'
      : '<div class="community-empty"><h3>No new activity</h3><button class="secondary" onclick="explore();selectSearch(&quot;creators&quot;)">Find creators</button></div>';
  return entries
    .map((e) => {
      const p = person(e.owner),
        user = esc(p?.username || 'Creator'),
        title = esc(e.title),
        avatar = avatarMarkup(p),
        color = safeColor(p?.avatar_color, avatarColors);
      const studio = e.kind === 'studio',
        action = studio ? 'created a studio' : 'shared a project',
        open = studio ? 'studioPage' : 'project',
        date = esc(new Date(e.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
      const avatarHtml = `<span class="creator-avatar" style="--avatar:${color}">${avatar}</span>`;
      return compact
        ? `<article class="home-activity-item">${avatarHtml}<div><p><button class="home-activity-link" onclick="creator('${e.owner}')">@${user}</button> ${action} <button class="home-activity-link" onclick="${open}('${e.id}')">${title}</button></p><time>${date}</time></div></article>`
        : `<div class="community-event">${avatarHtml}<div><button class="text-action" onclick="creator('${e.owner}')">@${user}</button><p>${studio ? 'Created' : 'Shared'} ${title}</p><small>${esc(new Date(e.date).toLocaleDateString())}</small></div><button class="secondary" onclick="${open}('${e.id}')">${studio ? 'View studio' : 'View project'}</button></div>`;
    })
    .join('');
}
function renderCommunity() {
  const page = $('communityPage'),
    active = communityModes.includes(currentMode);
  page.hidden = !active;
  document.querySelectorAll('[data-community]').forEach((b) => {
    const selected = b.dataset.community === currentMode;
    b.classList.toggle('active', selected);
    if (selected) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  const valid = communityProfile === uid() && !!me;
  if (currentMode === 'Home') {
    const state = valid && communityLoaded ? 'ready' : valid && communityError ? 'error' : 'loading';
    const news = state === 'ready' ? announcementRows.filter((a) => !isBlocked(a.author_id)).slice(0, 3) : [];
    const unavailable =
      state === 'error'
        ? '<div class="front-empty"><p>Could not load this section.</p><button class="text-action" onclick="loadCommunity()">Try again</button></div>'
        : '<p class="front-empty" role="status">Loading…</p>';
    $('homeActivity').innerHTML = valid ? activityMarkup(true) : unavailable;
    $('homeNews').innerHTML =
      state !== 'ready'
        ? unavailable
        : news
            .map((a) => {
              const image = mediaURLs.get(person(a.author_id)?.avatar_path) || 'assets/logo.png';
              return `<article class="front-news-item"><img class="front-news-image" src="${esc(image)}" alt="" width="44" height="44" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='assets/logo.png'"><div><button class="front-news-title" onclick="openNews('${a.id}')">${esc(a.title)}</button><time>${esc(new Date(a.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))}</time><p>${esc(a.body)}</p></div></article>`;
            })
            .join('') || '<p class="front-empty">No announcements yet.</p>';
  }
  if (!active) return;
  $('grid').hidden = true;
  $('projectHeading').hidden = true;
  $('filters').hidden = true;
  $('creatorResults').hidden = true;
  $('draftsPanel').hidden = true;
  if (!valid || !communityLoaded) {
    page.innerHTML = `<div class="community-heading"><h1>${esc(currentMode)}</h1></div>${communityError && valid ? `<p class="error">${esc(communityError)}</p><button class="secondary" onclick="loadCommunity()">Try again</button>` : '<p class="muted">Loading…</p>'}`;
    return;
  }
  if (currentMode === 'Activity') {
    page.innerHTML = `<div class="community-heading"><div><h1>Activity</h1></div><button class="secondary" onclick="refresh()">Refresh</button></div><div class="community-events">${activityMarkup()}</div>`;
    return;
  }
  if (currentMode === 'Announcements') {
    const entries = announcementRows.filter((a) => !isBlocked(a.author_id)),
      article = entries.find((a) => a.id === announcementOpen);
    if (article) {
      page.innerHTML = `<button class="text-action" onclick="communityPage('Announcements')">← All news</button><div class="announcements-list">${announcementCard(article, true)}</div>`;
      return;
    }
    page.innerHTML = `<div class="community-heading"><div><h1>Announcements</h1></div>${communityOwner ? '<button class="primary" onclick="announcementForm()">New announcement</button>' : ''}</div><div class="announcements-list">${entries.map((a) => announcementCard(a)).join('') || communityEmpty('No announcements yet.')}</div>`;
    return;
  }
  const s = studioRows.find((s) => s.id === studioOpen && !isBlocked(s.owner_id));
  if (s) {
    renderStudio(s);
    return;
  }
  page.innerHTML = `<div class="community-heading"><div><h1>Studios</h1></div><button class="primary" onclick="studioForm()">+ New studio</button></div><div class="community-tabs"><button class="chip ${studioMineOnly ? '' : 'active'}" aria-pressed="${!studioMineOnly}" id="studioAll" onclick="filterStudios(false)">All studios</button><button class="chip ${studioMineOnly ? 'active' : ''}" aria-pressed="${studioMineOnly}" id="studioMine" onclick="filterStudios(true)">My studios</button></div><div class="studio-grid" id="studioGrid"></div>`;
  addStudioSearch();
}
function filterStudios(own) {
  studioMineOnly = own;
  renderCommunity();
}
function studioForm(id) {
  if (!ready()) return;
  const s = studioRows.find((x) => x.id === id);
  if (s && s.owner_id !== uid()) return;
  show(
    `<h2>${s ? 'Edit studio' : 'New studio'}</h2><form onsubmit="event.preventDefault();saveStudio('${s?.id || ''}')"><label>Cover image<input id="studioCover" class="field" type="file" accept="image/png,image/jpeg,image/webp"></label><label>Studio name<input id="studioTitle" class="field" maxlength="60" required value="${esc(s?.title)}"></label><label>Description<textarea id="studioDescription" class="field" maxlength="500" rows="3">${esc(s?.description)}</textarea></label><button class="primary">${s ? 'Save changes' : 'Create studio'}</button></form>`,
  );
}
function saveStudio(id) {
  task(async () => {
    const actor = uid(),
      title = $('studioTitle').value.trim(),
      description = $('studioDescription').value.trim();
    if (!title) throw Error('Enter a studio name.');
    const values = { title, description };
    const file = $('studioCover').files[0];
    if (file) values.cover_image = await makeCover(file);
    if (actor !== uid()) return;
    const s = result(
      await (
        id
          ? db.from('brixvo_studios').update(values).eq('id', id).eq('owner_id', actor)
          : db.from('brixvo_studios').insert({ ...values, owner_id: actor })
      )
        .select('*')
        .single(),
    );
    if (actor !== uid()) return;
    closeModal();
    await loadCommunity(false);
    if (actor !== uid()) return;
    if (!studioRows.some((row) => row.id === s.id)) studioRows.push(s);
    studioPage(s.id);
  });
}
function deleteStudio(id) {
  if (!confirm('Delete this studio? Its projects will not be deleted.')) return;
  task(async () => {
    result(await db.from('brixvo_studios').delete().eq('id', id).eq('owner_id', uid()).select('id').single());
    studioOpen = null;
    communityPage('Studios');
  });
}
function studioAdd(id) {
  const s = studioRows.find((s) => s.id === id && studioOpen === id);
  if (!s) return;
  const available = projects.filter(
    (p) =>
      p.visibility === 'public' &&
      !isBlocked(p.owner_id) &&
      !studioItems.some((i) => i.studio_id === id && i.project_id === p.id),
  );
  show(
    `<h2>Add projects</h2>${available.length ? `<form onsubmit="event.preventDefault();addStudioProject('${id}')"><select id="studioProject" class="field">${available.map((p) => `<option value="${p.id}">${esc(p.title)}</option>`).join('')}</select><button class="primary">Add project</button></form>` : communityEmpty('No more shared projects to add.')}`,
  );
}
function addStudioProject(id) {
  changeStudio(id, 'add', $('studioProject').value);
}
function announcementForm() {
  if (!communityOwner || communityProfile !== uid()) return;
  show(
    `<h2>New announcement</h2><form onsubmit="event.preventDefault();saveAnnouncement()"><label>Title<input id="announcementTitle" class="field" maxlength="100" required></label><label>Message<textarea id="announcementBody" class="field" maxlength="1500" rows="5" required></textarea></label><button class="primary">Publish</button></form>`,
  );
}
function saveAnnouncement() {
  task(async () => {
    if (!communityOwner || communityProfile !== uid()) throw Error('Owner access required.');
    const title = $('announcementTitle').value.trim(),
      body = $('announcementBody').value.trim();
    if (!title || !body) throw Error('Enter a title and message.');
    result(await db.from('brixvo_announcements').insert({ author_id: uid(), title, body }));
    closeModal();
    await loadCommunity();
  });
}
function deleteAnnouncement(id) {
  if (!confirm('Remove this announcement?')) return;
  task(async () => {
    result(await db.from('brixvo_announcements').delete().eq('id', id).select('id').single());
    announcementOpen = null;
    communityPage('Announcements');
  });
}
function safetyReport(kind, id) {
  if (!ready()) return;
  show(
    `<h2>Report ${kind === 'studio' ? 'studio' : 'profile'}</h2><p class="muted">Reports go to the moderation team. Please don’t include personal information.</p><form onsubmit="event.preventDefault();sendSafetyReport('${kind}','${id}')"><label>Reason<select class="field" id="safetyReason"><option>Bullying or harassment</option><option>Inappropriate content</option><option>Personal information</option><option>Spam or impersonation</option><option>Other</option></select></label><label>Details (optional)<textarea class="field" id="safetyDetails" maxlength="420" rows="3"></textarea></label><button class="primary">Send report</button></form>`,
  );
}
function sendSafetyReport(kind, id) {
  task(async () => {
    result(
      await db.from('brixvo_safety_reports').insert({
        reporter_id: uid(),
        [kind === 'studio' ? 'studio_id' : 'profile_id']: id,
        reason: $('safetyReason').value + ': ' + $('safetyDetails').value.trim(),
      }),
    );
    show(
      '<h2>Report sent</h2><p class="muted">The moderation team will review it.</p><button class="primary" onclick="closeModal()">Done</button>',
    );
  });
}
function toggleBlock(id) {
  const blocked = isBlocked(id);
  if (
    !confirm(
      blocked
        ? 'Unblock this creator?'
        : 'Block this creator? You will unfollow each other and new direct interactions will be restricted.',
    )
  )
    return;
  task(async () => {
    const actor = uid();
    result(await db.rpc('brixvo_set_block', { actor_profile: actor, target: id, enabled: !blocked }));
    if (actor !== uid()) return;
    closeModal();
    commentProfile = null;
    await refreshData();
    if (currentMode === 'Creator') render();
    status(blocked ? 'Creator unblocked.' : 'Creator blocked.');
  });
}
async function privacySettings() {
  if (!ready()) return;
  const actor = uid();
  if (!communityLoaded || communityProfile !== actor) {
    show('<h2>Privacy &amp; safety</h2><p class="muted">Loading…</p>');
    const panel = $('modal').firstElementChild;
    await loadCommunity();
    if (actor !== uid() || !panel?.isConnected) return;
    if (!communityLoaded) {
      show(
        '<h2>Privacy &amp; safety</h2><p class="error">Could not load privacy settings.</p><button class="secondary" onclick="privacySettings()">Try again</button>',
      );
      return;
    }
  }
  show(
    `<h2>Privacy & safety</h2><div class="privacy-row"><div><strong>Profile comments</strong><p class="muted">Choose whether other creators can post on your profile.</p></div><button class="secondary" onclick="setPrivacyComments(${me.profile_comments_enabled === false})">${me.profile_comments_enabled === false ? 'Turn on' : 'Turn off'}</button></div><h3>Blocked creators</h3><p class="muted">Blocking prevents new follows, comments on each other’s content, and direct replies. Public profiles and existing posts may still be visible.</p>${
      [...blockedIds]
        .filter(() => communityProfile === uid())
        .map(
          (id) =>
            `<div class="privacy-row"><strong>@${esc(person(id)?.username || 'Creator')}</strong><button class="secondary" onclick="toggleBlock('${id}')">Unblock</button></div>`,
        )
        .join('') || '<p class="muted">No blocked creators.</p>'
    }<p class="safety-note">Keep your real name, school, address and contact details private.</p>`,
  );
}
function setPrivacyComments(enabled) {
  task(async () => {
    result(await db.rpc('brixvo_set_profile_comments', { actor_profile: uid(), enabled }));
    commentProfile = null;
    await refreshData();
    privacySettings();
  });
}
async function showSafetyQueue() {
  if (!admin || !ready()) return;
  const actor = uid();
  try {
    const rows = result(await db.rpc('brixvo_safety_queue', { actor_profile: actor }));
    if (actor !== uid() || !admin) return;
    show(
      `<h2>Profile & studio reports</h2>${rows.map((r) => `<article class="admin-report"><strong>${r.profile_id ? 'Profile' : 'Studio'} report</strong><p>${esc(r.reason)}</p><small class="muted">${esc(new Date(r.created_at).toLocaleString())}</small><div class="actions">${r.profile_id ? `<button class="secondary" onclick="creator('${r.profile_id}')">View profile</button>` : `<button class="secondary" onclick="closeModal();studioPage('${r.studio_id}')">View studio</button>`}<button class="secondary" onclick="reviewSafety('${r.id}',false)">Mark reviewed</button>${r.studio_id ? `<button class="danger" onclick="reviewSafety('${r.id}',true)">Remove studio</button>` : ''}</div></article>`).join('') || communityEmpty('No pending reports.')}`,
    );
  } catch (e) {
    err(e);
  }
}
function reviewSafety(id, remove) {
  if (remove && !confirm('Remove this studio? Its projects will remain.')) return;
  task(async () => {
    result(await db.rpc('brixvo_safety_review', { actor_profile: uid(), target: id, remove_studio: remove }));
    await loadCommunity();
    await showSafetyQueue();
  });
}
function renderProfile() {
  renderProfileContent();
  const p = currentMode === 'Creator' && person(creatorId);
  if (!p) return;
  const main = $('profilebox').querySelector('.profile-main');
  if (main) main.style.setProperty('--profile-accent', safeColor(p.profile_accent, avatarColors));
  const menu = $('profilebox').querySelector('.profile-more>div');
  if (menu) {
    if (p.id !== uid())
      menu.insertAdjacentHTML(
        'beforeend',
        `<button onclick="toggleBlock('${p.id}')">${isBlocked(p.id) ? 'Unblock creator' : 'Block creator'}</button><button onclick="safetyReport('profile','${p.id}')">Report profile</button>`,
      );
    else
      menu.insertAdjacentHTML(
        'beforeend',
        '<button onclick="privacySettings()">Privacy &amp; safety</button>',
      );
  }
}
function renderProfileComments() {
  renderProfileDiscussion();
  if (currentMode === 'Creator' && isBlocked(creatorId) && $('profileCommentForm')) {
    $('profileCommentForm').hidden = true;
    $('profileCommentClosed').hidden = false;
    $('profileCommentClosed').textContent = 'Comments are unavailable for this creator.';
  }
}
function renderAdminPanel() {
  renderAdminContent();
  if (admin && $('adminContent') && adminView === 'reports')
    $('adminContent').insertAdjacentHTML(
      'afterbegin',
      '<div class="community-actions safety-queue"><button class="primary" onclick="showSafetyQueue()">Profile &amp; studio reports</button></div>',
    );
}
