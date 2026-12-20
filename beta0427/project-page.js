const projectViewRequests = new Map();
const projectViewCounts = new Map();
function validProjectThumbnail(value) {
  return (
    typeof value === 'string' &&
    /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value) &&
    value.length <= 350000
  );
}
function leaveProjectLayout() {
  inspectingRuns = null;
  disposeRuns();
  document.body.classList.remove('project-page-open');
  const modal = $('modal');
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', 'Project or settings');
}
const projectIcon = (name) => {
  const paths = {
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    heart: '<path d="M20 5a5 5 0 0 0-8 1 5 5 0 0 0-8-1c-4 4 1 9 8 15 7-6 12-11 8-15Z"/>',
    star: '<path d="m12 3 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1Z"/>',
    flag: '<path d="M5 21V3m0 2c5-5 9 5 15 0v11c-6 5-10-5-15 0"/>',
    expand: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
    more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  };
  return `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
};
function renderProjectPage(id) {
  const p = get(id);
  if (!p || isBlocked(p.owner_id)) return;
  rememberProjectOrigin();
  const own = p.owner_id === uid(),
    owner = person(p.owner_id),
    same = activeId === id && document.body.classList.contains('project-page-open');
  const editor = same ? $('modal').querySelector('.inline-reply') : null;
  const y = same ? window.scrollY : 0;
  const pendingComment = same ? $('comment')?.value : null;
  const related = projects
    .filter((x) => x.id !== id && listed(x) && !isBlocked(x.owner_id))
    .sort((a, b) => Number(b.category === p.category) - Number(a.category === p.category))
    .slice(0, 4);
  const collections = listed(p)
    ? studioRows.filter(
        (s) => !isBlocked(s.owner_id) && studioItems.some((i) => i.studio_id === s.id && i.project_id === id),
      )
    : [];
  const favorites =
    projectStats.get(id)?.favorites ??
    reactions.filter((r) => r.project_id === id && r.kind === 'favorite').length;
  const views = projectViewCounts.get(id);
  const page = `<button class="text-action browse-back" onclick="returnToBrowse()">← Back to ${esc(currentMode === 'Creator' ? 'profile' : currentMode)}</button><div class="project-page-grid"><section class="project-main"><div class="project-stage"><div class="project-stage-bar"><button class="project-flag" onclick="play('${id}')" title="Start project" aria-label="Start project">${projectIcon('flag')}</button><button class="project-stage-full" onclick="fullscreenProject()" title="Fullscreen" aria-label="Fullscreen">${projectIcon('expand')}</button></div><div class="player" id="playarea">${art(p)}<button class="project-start" onclick="play('${id}')" aria-label="Play project">${projectIcon('flag')}</button></div></div><div class="project-meta"><button class="project-creator" onclick="creator('${p.owner_id}')"><span class="creator-avatar" style="--avatar:${safeColor(owner?.avatar_color, avatarColors)}">${avatarMarkup(owner)}</span><strong>${esc(owner?.display_name || owner?.username || 'Creator')}</strong>${verifiedBadge(owner)}</button><span id="projectFollow">${owner ? followButton(owner) : ''}</span><div class="project-metrics"><span class="project-view-pill" title="Project views">${projectIcon('eye')} <span id="projectViews">${views === undefined ? '…' : views.toLocaleString()}</span></span><div class="project-reactions"><button class="${has(id, 'like') ? 'selected' : ''}" aria-label="Like project" aria-pressed="${has(id, 'like')}" onclick="react('${id}','like')">${projectIcon('heart')} ${count(id)}</button><button class="${has(id, 'favorite') ? 'selected' : ''}" aria-label="Favorite project" aria-pressed="${has(id, 'favorite')}" onclick="react('${id}','favorite')">${projectIcon('star')} ${favorites}</button></div><details class="project-more"><summary aria-label="More project options">${projectIcon('more')}</summary><div><button onclick="shareProjectLink('${id}')">Share link</button><button onclick="downloadProject('${id}')">Download .sb3</button><button onclick="report('${id}','project')">Report</button>${own ? `<button onclick="removeProject('${id}')">Delete project</button>` : ''}</div></details></div></div><section class="project-details"><div id="featureSlot">${featureControls(p)}</div><div class="project-title-row"><h1>${esc(p.title)}</h1><div class="project-owner-actions">${own ? `<button class="secondary" onclick="create('${id}')">Edit project</button><button class="secondary" onclick="editProjectThumbnail('${id}')">Thumbnail</button>` : ''}<button class="primary" onclick="seeProjectInside('${id}')">See inside</button></div></div><span class="project-category">${esc(p.category)}</span>${!listed(p) ? '<span class="project-visibility">Unlisted</span>' : ''}${p.remix_credit ? `<p class="remix-credit">Remixed from ${esc(p.remix_credit)} ${p.remix_of ? `<button class="text-action" onclick="openProjectById('${p.remix_of}')">View original</button>` : ''}</p>` : ''}<div class="project-extra-actions">${own ? `<button class="secondary" onclick="showVersionHistory('${id}')">Version history</button>` : ''}${creationAccess ? `<button class="secondary" onclick="remixProject('${id}')">Remix</button>` : ''}</div><h3>About this project</h3><p class="project-description">${esc(p.description) || 'No description yet.'}</p></section><section class="project-comments"><h2>Comments</h2><textarea class="field" maxlength="500" id="comment" placeholder="Write a comment" aria-label="Write a comment"></textarea><button class="primary" onclick="post('${id}')">Post comment</button><div class="project-threads">${projectThreads(id)}</div></section></section><aside class="project-related"><div class="next-heading"><h2>More like this</h2>${related.length ? '<button class="text-action" onclick="nextRelated()">Try another</button>' : ''}</div>${related.length ? related.map(card).join('') : '<p class="muted">No related projects yet.</p>'}<h2>Featured in studios</h2>${collections.length ? collections.map((s) => `<button class="project-studio-link" onclick="studioPage('${s.id}')">${esc(s.title)}</button>`).join('') : '<p class="muted">Not in any studios yet.</p>'}</aside></div>`;
  if (same) {
    const template = document.createElement('template');
    template.innerHTML = page;
    for (const selector of ['.project-meta', '.project-details', '.project-comments', '.project-related']) {
      const current = $('modal').querySelector(selector),
        next = template.content.querySelector(selector);
      if (current && next) current.replaceWith(next);
    }
  } else show(page);
  activeId = id;
  syncProjectAddress(p, same);
  document.body.classList.add('project-page-open');
  document.body.style.overflow = '';
  $('modal').setAttribute('role', 'main');
  $('modal').removeAttribute('aria-modal');
  $('modal').setAttribute('aria-label', p.title);
  if (editor) $(editor.dataset.anchor)?.after(editor);
  if (same) {
    if (pendingComment && $('comment')) $('comment').value = pendingComment;
    window.scrollTo(0, y);
  } else {
    window.scrollTo(0, 0);
    $('modal').querySelector('.project-flag')?.focus({ preventScroll: true });
  }
  revealRequestedComment('project', id);
  if (!same) loadProjectThreads(id);
  if (!same || !projectViewCounts.has(id)) loadProjectViews(id);
}
let projectThreadRequest = 0;
async function loadProjectThreads(id) {
  const scope = currentScope(),
    request = ++projectThreadRequest;
  try {
    const rows = result(
      await db
        .from('comments')
        .select('*')
        .eq('project_id', id)
        .order('created_at', { ascending: false })
        .limit(1000),
    );
    const panel = $('modal').querySelector('.project-threads');
    if (
      scope !== currentScope() ||
      activeId !== id ||
      request !== projectThreadRequest ||
      !panel?.isConnected
    )
      return;
    const route = readPublicRoute();
    if (route?.kind === 'comment') {
      const selected = comments.find((c) => c.project_id === id && c.brixvo_public_number === route.number);
      for (const row of comments.filter(
        (c) => selected && c.project_id === id && (c.id === selected.id || c.id === selected.parent_id),
      )) {
        if (!rows.some((c) => c.id === row.id)) rows.push(row);
      }
    }
    const combined = [...comments.filter((c) => c.project_id !== id), ...rows];
    comments = combined.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    const focused = panel.querySelector('.comment-highlight')?.id;
    const editor = panel.querySelector('.inline-reply');
    panel.innerHTML = projectThreads(id);
    if (editor) $(editor.dataset.anchor)?.after(editor);
    revealRequestedComment('project', id);
    if (focused) document.getElementById(focused)?.classList.add('comment-highlight');
  } catch (error) {
    const panel = $('modal').querySelector('.project-threads');
    if (
      scope === currentScope() &&
      activeId === id &&
      request === projectThreadRequest &&
      panel?.isConnected
    ) {
      panel.querySelector('.project-thread-error')?.remove();
      panel.insertAdjacentHTML(
        'afterbegin',
        '<p class="error project-thread-error">Could not load all comments. <button class="text-action" onclick="loadProjectThreads(\'' +
          id +
          '\')">Retry</button></p>',
      );
    }
  }
}
async function loadProjectViews(id) {
  const actor = uid(),
    account = authId(),
    key = account + ':' + actor + ':' + id;
  if (!actor || projectViewRequests.has(key)) return;
  projectViewRequests.set(key, true);
  try {
    const value = result(await db.rpc('brixvo04_view', { actor, target: id }));
    if (actor !== uid() || account !== authId()) return;
    const total = statNumber(value);
    if (total === null) throw Error('Invalid view count.');
    projectViewCounts.set(id, total);
    if (activeId === id && $('projectViews')) $('projectViews').textContent = total.toLocaleString();
    try {
      await fetchStats([id], currentScope());
      if (actor === uid() && account === authId() && activeId === id && $('projectViews'))
        $('projectViews').textContent = displayStat(projectViewCounts.get(id));
    } catch (e) {
      console.warn('Project statistics unavailable', e);
    }
  } catch (e) {
    if (actor === uid() && account === authId() && activeId === id && $('projectViews')) {
      $('projectViews').textContent = '—';
      $('projectViews').title = 'View count unavailable';
    }
  } finally {
    projectViewRequests.delete(key);
  }
}
function fullscreenProject() {
  const el = document.querySelector('.project-stage');
  if (!el) return;
  if (document.fullscreenElement) document.exitFullscreen().catch(err);
  else if (el.requestFullscreen) el.requestFullscreen().catch(err);
}
async function seeProjectInside(id) {
  const tab = window.open('about:blank', '_blank');
  if (!tab) {
    err(Error('Allow pop-ups to open the editor.'));
    return;
  }
  tab.opener = null;
  try {
    tab.location.href = twUrl('/editor', await signed(id));
  } catch (e) {
    tab.close();
    err(e);
  }
}
function editProjectThumbnail(id) {
  const p = get(id);
  if (!p || p.owner_id !== uid()) return;
  show(
    `<h2>Change thumbnail</h2><div class="project-thumb-preview">${art(p)}</div><form onsubmit="event.preventDefault();saveProjectThumbnail('${id}')"><label>Choose a picture<input type="file" id="thumbnailFile" class="field" accept="image/png,image/jpeg,image/webp" required></label><p class="muted">Images are cropped to 16:10.</p><div class="actions"><button class="primary" type="submit">Save thumbnail</button><button class="secondary" type="button" onclick="saveProjectThumbnail('${id}',true)">Reset</button><button class="secondary" type="button" onclick="project('${id}')">Cancel</button></div></form>`,
  );
}
function saveProjectThumbnail(id, reset = false) {
  task(async () => {
    const p = get(id),
      actor = uid();
    if (!p || p.owner_id !== actor) throw Error('You cannot edit this project.');
    let thumbnail = null;
    if (!reset) thumbnail = await makeCover($('thumbnailFile')?.files[0]);
    if (uid() !== actor) throw Error('Account changed.');
    const saved = result(
      await db
        .from('projects')
        .update({ thumbnail_data: thumbnail })
        .eq('id', id)
        .eq('owner_id', actor)
        .select('id,thumbnail_data')
        .single(),
    );
    p.thumbnail_data = saved.thumbnail_data;
    await refreshData();
    render();
    project(id);
  });
}

async function makeCover(file) {
  let thumbnail;
  if (!file || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024)
    throw Error('Choose a PNG, JPEG or WebP under 10 MB.');
  const image = await createImageBitmap(file);
  try {
    if (!image.width || !image.height || image.width * image.height > 40000000)
      throw Error('Image dimensions are too large.');
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 400;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 640, 400);
    const scale = Math.max(640 / image.width, 400 / image.height);
    ctx.drawImage(
      image,
      (640 - image.width * scale) / 2,
      (400 - image.height * scale) / 2,
      image.width * scale,
      image.height * scale,
    );
    for (const quality of [0.82, 0.65, 0.45]) {
      thumbnail = canvas.toDataURL('image/jpeg', quality);
      if (validProjectThumbnail(thumbnail)) break;
    }
    if (!validProjectThumbnail(thumbnail)) throw Error('Thumbnail is too large.');
  } finally {
    image.close();
  }
  return thumbnail;
}
