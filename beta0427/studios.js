const studioTabs = ['Projects', 'Comments', 'Curators', 'Activity'];
let studioTab = 'Projects',
  studioRequest = 0;
function renderStudio(s) {
  const own = s.owner_id === uid();
  const cover = validProjectThumbnail(s.cover_image) ? s.cover_image : 'assets/hero-illustration.svg';
  $('communityPage').innerHTML =
    `<button class="text-action" onclick="communityPage('Studios')">← All studios</button>
 <div class="studio-layout">
 <aside><h1>${esc(s.title)}</h1><img class="studio-art" alt="" src="${cover}">
 <button class="text-action" onclick="creator('${s.owner_id}')">@${esc(person(s.owner_id)?.username || 'Creator')}</button>
 <p class="studio-description">${esc(s.description)}</p>
 <div class="community-actions"><button class="secondary" onclick="shareStudio()">Share link</button>
 ${own ? `<button class="secondary" onclick="studioForm('${s.id}')">Edit studio</button><button class="danger" onclick="deleteStudio('${s.id}')">Delete</button>` : `<button class="text-action" onclick="safetyReport('studio','${s.id}')">Report studio</button>`}</div></aside>
 <section><div class="studio-tabs" role="group" aria-label="Studio sections">${studioTabs.map((t) => `<button class="chip" onclick="selectStudioTab('${t}')">${t}</button>`).join('')}</div>
 <div id="studioPanel" aria-live="polite"></div></section></div>`;
  selectStudioTab(studioTab);
}
async function selectStudioTab(tab) {
  const panel = $('studioPanel'),
    studio = studioOpen,
    actor = uid(),
    s = studioRows.find((r) => r.id === studio);
  if (!s || !panel || !studioTabs.includes(tab)) return;
  const request = ++studioRequest,
    own = s.owner_id === actor;
  const valid = () =>
    panel.isConnected &&
    request === studioRequest &&
    actor === uid() &&
    studio === studioOpen &&
    currentMode === 'Studios';
  studioTab = tab;
  document.querySelectorAll('.studio-tabs button').forEach((button) => {
    const selected = button.textContent === tab;
    button.setAttribute('aria-pressed', String(selected));
    button.classList.toggle('active', selected);
  });
  panel.innerHTML = '<p class="muted">Loading…</p>';
  const query = (table) =>
    db
      .from('brixvo_' + table)
      .select('*')
      .eq('studio_id', studio);
  const recent = (table) => query(table).order('created_at', { ascending: false }).limit(100);
  const name = (id) =>
    `<button class="text-action" onclick="creator('${id}')">@${esc(person(id)?.username || 'Creator')}</button>`;
  const action = (command, id, label) =>
    `<button class="text-action" onclick="changeStudio('${studio}','${command}','${id}')">${label}</button>`;
  let tools = '',
    body = '';
  try {
    if (tab === 'Projects' || tab === 'Curators') {
      const curators = result(await query('curators'));
      if (!valid()) return;
      const ids = [s.owner_id, ...curators.map((c) => c.profile_id)];
      if (tab === 'Projects') {
        const items = result(await query('studio_projects').order('created_at', { ascending: false }));
        if (!valid()) return;
        await fetchReferencedProjects(
          items.map((i) => i.project_id),
          currentScope(),
        );
        if (!valid()) return;
        studioItems = studioItems.filter((i) => i.studio_id !== studio).concat(items);
        const manage = ids.includes(actor);
        if (manage) tools = `<button class="primary" onclick="studioAdd('${studio}')">Add project</button>`;
        const cards = items
          .map((i) => get(i.project_id))
          .filter((p) => p?.visibility === 'public' && !isBlocked(p.owner_id));
        body = cards.length
          ? `<div class="studio-project-grid">${cards.map((p) => `<div>${card(p)}${manage ? action('remove', p.id, 'Remove from studio') : ''}</div>`).join('')}</div>`
          : communityEmpty('No projects yet.');
      } else {
        if (own)
          tools = `<form class="curator-search" onsubmit="event.preventDefault();appointCurator('${studio}',this.elements.username.value)"><input name="username" required class="field" aria-label="Curator username" placeholder="@username"><button class="primary">Add curator</button></form>`;
        body = ids
          .filter((id) => !isBlocked(id) || own)
          .map(
            (id) =>
              `<div class="studio-member"><span class="creator-avatar" style="--avatar:${safeColor(person(id)?.avatar_color, avatarColors)}">${avatarMarkup(person(id))}</span>${name(id)}<small>${id === s.owner_id ? 'Owner' : 'Curator'}</small>${own && id !== actor ? action('dismiss', id, 'Remove') : ''}</div>`,
          )
          .join('');
      }
    } else {
      const discussion = tab === 'Comments';
      const rows = result(await recent(discussion ? 'studio_comments' : 'studio_activity'));
      if (!valid()) return;
      if (discussion)
        tools = `<form onsubmit="event.preventDefault();changeStudio('${studio}','comment',null,this.elements.message.value)"><textarea required maxlength="500" class="field" name="message" aria-label="Studio comment" placeholder="Write a comment…"></textarea><button class="primary">Post comment</button></form>`;
      else rows.push({ actor_id: s.owner_id, created_at: s.created_at, action: 'create' });
      const verbs = {
        appoint: 'added a curator',
        dismiss: 'removed a curator',
        add: 'added a project',
        remove: 'removed a project',
        comment: 'posted a comment',
        delete: 'removed a comment',
        create: 'created the studio',
      };
      body =
        rows
          .filter((r) => !isBlocked(r.actor_id || r.user_id))
          .map(
            (r) =>
              `<article class="studio-event">${name(r.actor_id || r.user_id)} ${discussion ? '' : esc(verbs[r.action])} <small class="muted">${esc(discussion ? commentTime(r.created_at) : new Date(r.created_at).toLocaleString())}</small>${discussion ? `<p>${esc(r.body)}</p>${own || actor === r.user_id ? action('delete', r.id, 'Delete') : ''}` : ''}</article>`,
          )
          .join('') || communityEmpty('No comments yet.');
    }
    if (valid())
      panel.innerHTML = `<h2>${tab}</h2>${tools}<p class="error" role="alert" id="studioError"></p>${body}`;
  } catch (error) {
    if (valid())
      panel.innerHTML = `<p class="error">${esc(error.message)}</p><button class="secondary" onclick="selectStudioTab(studioTab)">Retry</button>`;
  }
}
async function appointCurator(studio, value) {
  const actor = uid();
  try {
    const row = result(
      await db.from('profiles').select('id').eq('username', value.trim().replace(/^@/, '')).maybeSingle(),
    );
    if (actor !== uid() || studioOpen !== studio) return;
    if (!row) throw Error('Enter the exact username.');
    changeStudio(studio, 'appoint', row.id);
  } catch (error) {
    if ($('studioError')) $('studioError').textContent = error.message;
  }
}
function changeStudio(studio, command, target = null, content = null) {
  task(async () => {
    const actor = uid(),
      tab = studioTab;
    if (studio !== studioOpen || currentMode !== 'Studios') return;
    try {
      if (command === 'comment' && !content.trim()) throw Error('Write a comment first.');
      result(await db.rpc('brixvo_studio_change', { actor, studio, command, target, content }));
      if (actor !== uid() || studio !== studioOpen || currentMode !== 'Studios') return;
      if (command === 'add') closeModal();
      if (tab === studioTab) await selectStudioTab(tab);
    } catch (error) {
      if (command === 'add' || !$('studioError')) throw error;
      $('studioError').textContent = error.message;
    }
  });
}
