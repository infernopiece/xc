const listed = (p) => p?.visibility !== 'unlisted';
const projectStats = new Map();
let recentPlayIds = [],
  launchScope = '',
  statsRequest = 0,
  directRequest = 0;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function brixvoFetch(input, options = {}) {
  const controller = new AbortController();
  const abort = () => controller.abort(options.signal?.reason);
  if (options.signal?.aborted) abort();
  else options.signal?.addEventListener('abort', abort, { once: true });
  const url = new URL(typeof input === 'string' ? input : input.url || input, location.href);
  const optionalRead =
    (options.method || 'GET').toUpperCase() === 'GET' &&
    url.pathname.startsWith('/rest/v1/') &&
    !url.pathname.endsWith('/profiles');
  const timer = setTimeout(
    () => controller.abort(),
    optionalRead && document.getElementById('bootIndicator') && !document.getElementById('authPage').hidden
      ? 5000
      : 20000,
  );
  return fetch(input, { ...options, signal: controller.signal }).finally(() => {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', abort);
  });
}
function currentScope() {
  return session && me ? authId() + ':' + uid() : '';
}
function resetLaunchScope() {
  const scope = currentScope();
  if (scope === launchScope) return;
  launchScope = scope;
  recentPlayIds = [];
  projectStats.clear();
  projectViewCounts.clear();
  statsRequest++;
  directRequest++;
}
function trendScore(p) {
  return projectStats.get(p.id)?.recent_viewers || 0;
}
function statNumber(value) {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^\d+$/.test(value)
        ? Number(value)
        : NaN;
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}
function displayStat(value) {
  return statNumber(value)?.toLocaleString() ?? '—';
}
async function fetchStats(ids, scope = currentScope()) {
  const unique = [...new Set(ids)].filter((id) => uuidPattern.test(id));
  for (let i = 0; i < unique.length; i += 100) {
    const rows = result(await db.rpc('brixvo04_stats', { actor: uid(), targets: unique.slice(i, i + 100) }));
    if (!scope || scope !== currentScope()) return;
    for (const row of rows || []) {
      projectStats.set(row.project_id, row);
      const n = statNumber(row.views);
      if (n !== null)
        projectViewCounts.set(row.project_id, Math.max(n, projectViewCounts.get(row.project_id) ?? 0));
    }
  }
}
async function fetchReferencedProjects(ids, scope) {
  const missing = [...new Set(ids)].filter((id) => uuidPattern.test(id) && !get(id));
  for (let i = 0; i < missing.length; i += 100) {
    const rows = result(
      await db
        .from('projects')
        .select('*')
        .in('id', missing.slice(i, i + 100)),
    );
    if (!scope || scope !== currentScope()) return;
    for (const p of rows || []) if (!get(p.id) && !isBlocked(p.owner_id)) projects.push(p);
  }
}
async function loadLaunchData() {
  resetLaunchScope();
  const scope = currentScope(),
    actor = uid(),
    request = ++statsRequest;
  if (!scope) return;
  const current = () => scope === currentScope() && request === statsRequest;
  const history = async () => {
    const rows = result(
      await db
        .from('brixvo_recent_plays')
        .select('project_id')
        .eq('profile_id', actor)
        .order('played_at', { ascending: false })
        .limit(100),
    );
    if (!current()) return;
    recentPlayIds = (rows || []).map((r) => r.project_id);
    const favorites = reactions
      .filter((r) => r.user_id === actor && r.kind === 'favorite')
      .map((r) => r.project_id);
    await fetchReferencedProjects([...recentPlayIds, ...favorites, ...(activeId ? [activeId] : [])], scope);
  };
  const results = await Promise.allSettled([
    history(),
    fetchStats(
      visibleProjects()
        .slice(0, 300)
        .map((p) => p.id),
      scope,
    ),
  ]);
  if (!current()) return;
  render();
  const failures = results.filter((r) => r.status === 'rejected');
  if (failures.length) {
    status('Some project statistics or history could not load. Use Refresh to retry.');
  }
}
async function refreshData() {
  const actor = uid(),
    account = authId();
  const valid = () => session && actor === uid() && account === authId();
  await loadCoreData();
  if (!valid() || !me) return;
  globalThis.accountStage?.('account tools and community data');
  await Promise.all([loadAccountData(), loadCommunity(false)]);
  if (!valid()) return;
  globalThis.accountStage?.('featured projects');
  await loadFeatured();
  if (!valid()) return;
  globalThis.accountStage?.('project history and statistics');
  await loadLaunchData();
  if (valid()) {
    updateMessageBadge();
    if (partialData.length) status('Could not load ' + partialData.join(', ') + '. Retry to refresh.');
  }
}

async function openProjectById(id) {
  if (!ready() || !uuidPattern.test(id)) {
    status('That project is not available.');
    return;
  }
  const scope = currentScope(),
    request = ++directRequest;
  try {
    let p = get(id);
    if (!p) {
      p = result(await db.from('projects').select('*').eq('id', id).maybeSingle());
      if (request !== directRequest || scope !== currentScope()) return;
      if (!p || isBlocked(p.owner_id)) throw Error('Project unavailable.');
      projects.push(p);
    }
    if (isBlocked(p.owner_id)) throw Error('Project unavailable.');
    project(id);
  } catch (e) {
    if (scope === currentScope() && request === directRequest) status(e.message || 'Project unavailable.');
  }
}
async function recordRecentPlay(id) {
  const scope = currentScope(),
    actor = uid();
  if (!scope) return;
  try {
    result(await db.rpc('brixvo04_recent', { actor, target: id }));
    if (scope !== currentScope()) return;
    recentPlayIds = [id, ...recentPlayIds.filter((x) => x !== id)].slice(0, 100);
    if (currentMode === 'Home') renderHomeExtras();
    if (currentMode === 'Library') renderDiscovery();
  } catch (e) {
    if (scope === currentScope()) console.warn('Could not save recent play', e);
  }
}
function clearRecentPlays() {
  if (!ready() || !confirm('Clear recently played projects for this profile?')) return;
  task(async () => {
    const scope = currentScope();
    result(await db.from('brixvo_recent_plays').delete().eq('profile_id', uid()));
    if (scope === currentScope()) {
      recentPlayIds = [];
      renderDiscovery();
    }
  });
}
async function creatorDashboard() {
  if (!ready()) return;
  const scope = currentScope(),
    owned = projects.filter((p) => p.owner_id === uid());
  show(
    '<h2>Creator dashboard</h2><p class="muted">Views count at most once per signed-in account, per project, every 30 minutes. Global runs are available for supported projects.</p><div id="dashboardStats" role="status">Loading statistics…</div>',
  );
  const panel = $('dashboardStats');
  try {
    await fetchStats(
      owned.map((p) => p.id),
      scope,
    );
    if (!panel.isConnected || scope !== currentScope()) return;
    const rows = owned.map((p) => ({ p, s: projectStats.get(p.id) }));
    panel.innerHTML = rows.length
      ? `<div class="creator-stat-summary"><strong>${owned.length}</strong> ${owned.length === 1 ? 'project' : 'projects'} in this profile</div><div class="creator-stat-table"><table><thead><tr><th>Project</th><th>Views</th><th>Runs</th><th>Likes</th></tr></thead><tbody>${rows.map(({ p, s }) => `<tr><th><button class="text-action" onclick="openProjectById('${p.id}')">${esc(p.title)}</button>${!listed(p) ? '<small>Unlisted</small>' : ''}</th><td>${displayStat(s?.views)}</td><td>${displayStat(s?.runs)}</td><td>${displayStat(s?.likes)}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="muted">No shared projects yet. Private drafts are in My projects.</p>';
  } catch (e) {
    if (panel.isConnected && scope === currentScope())
      panel.innerHTML = `<p class="error">${esc(e.message || 'Could not load statistics.')}</p><button class="secondary" onclick="creatorDashboard()">Retry</button>`;
  }
}
function remixProject(id) {
  const p = get(id);
  if (!p || !ready() || busy) return;
  if (!confirm('Create an unlisted remix copy? The original creator will be credited automatically.')) return;
  task(async () => {
    const actor = uid(),
      scope = currentScope();
    if (!(await creationAllowed()))
      throw Error('Remixing is limited to the official profile during this beta.');
    if (scope !== currentScope()) return;
    const file = result(await db.storage.from(bucket).download(p.file_path));
    const path = await uploadProjectFile(new File([file], 'remix.sb3'), actor);
    if (scope !== currentScope()) throw Error('Profile changed.');
    const saved = result(await db.rpc('brixvo04_remix', { actor, source_id: id, new_path: path }));
    await openPublished(saved);
  });
}
async function showVersionHistory(id) {
  const p = get(id);
  if (!p || p.owner_id !== uid()) return;
  const scope = currentScope();
  show(
    `<h2>Version history</h2><p class="muted">Previous SB3 files saved after this update. Restoring a version makes a new copy and preserves the current version.</p><div id="versionList" role="status">Loading versions…</div><button class="secondary" onclick="project('${id}')">Back to project</button>`,
  );
  const panel = $('versionList');
  try {
    const rows = result(
      await db
        .from('brixvo_project_versions')
        .select('id,title,saved_at')
        .eq('project_id', id)
        .order('saved_at', { ascending: false })
        .limit(100),
    );
    if (!panel.isConnected || scope !== currentScope()) return;
    panel.innerHTML = rows.length
      ? rows
          .map(
            (v) =>
              `<div class="version-row"><div><strong>${esc(v.title)}</strong><small>${esc(new Date(v.saved_at).toLocaleString())}</small></div><button class="secondary" onclick="restoreVersion('${id}','${v.id}')">Restore</button></div>`,
          )
          .join('')
      : '<p class="muted">No earlier versions saved yet.</p>';
  } catch (e) {
    if (panel.isConnected)
      panel.innerHTML = `<p class="error">${esc(e.message || 'Could not load versions.')}</p><button class="secondary" onclick="showVersionHistory('${id}')">Retry</button>`;
  }
}
function restoreVersion(id, version) {
  const p = get(id);
  if (
    !p ||
    p.owner_id !== uid() ||
    !ready() ||
    !confirm('Restore this earlier project file and its title, category, and description?')
  )
    return;
  task(async () => {
    const actor = uid(),
      scope = currentScope();
    if (!(await creationAllowed())) throw Error('Project creation is restricted.');
    const v = result(
      await db.from('brixvo_project_versions').select('*').eq('project_id', id).eq('id', version).single(),
    );
    const blob = result(await db.storage.from(bucket).download(v.file_path));
    const path = await uploadProjectFile(new File([blob], 'version.sb3'), actor);
    if (scope !== currentScope()) throw Error('Profile changed.');
    const saved = result(
      await db
        .from('projects')
        .update({ file_path: path, title: v.title, description: v.description, category: v.category })
        .eq('id', id)
        .eq('owner_id', actor)
        .select()
        .single(),
    );
    await openPublished(saved);
  });
}
// Draft recovery deliberately excludes files and credentials. TurboWarp edits must be exported separately.
function draftRecoveryKey(id) {
  return 'brixvo:draft-recovery:' + authId() + ':' + uid() + ':' + (id || 'new');
}
function attachDraftRecovery(id) {
  const title = $('dt'),
    description = $('dd'),
    category = $('dc');
  if (!title || !description || !category) return;
  const form = title.closest('form'),
    key = draftRecoveryKey(id);
  let prior = null;
  try {
    prior = JSON.parse(localStorage.getItem(key) || 'null');
  } catch {}
  const label = document.createElement('p');
  label.className = 'muted draft-recovery';
  label.setAttribute('role', 'status');
  label.textContent =
    'Title, category and description are saved for recovery on this device. Project files are not automatically saved.';
  form.append(label);
  if (
    prior &&
    typeof prior.title === 'string' &&
    typeof prior.description === 'string' &&
    categories.includes(prior.category)
  ) {
    const recover = document.createElement('button');
    recover.type = 'button';
    recover.className = 'secondary';
    recover.textContent = 'Recover unsaved text';
    recover.onclick = () => {
      title.value = prior.title;
      description.value = prior.description;
      category.value = prior.category;
      recover.remove();
      label.textContent = 'Recovered unsaved text. Save the draft to sync it.';
    };
    form.insertBefore(recover, form.firstChild);
  }
  form.addEventListener('input', () => {
    try {
      localStorage.setItem(
        key,
        JSON.stringify({
          title: title.value.slice(0, 80),
          description: description.value.slice(0, 2000),
          category: category.value,
        }),
      );
      label.textContent = 'Text recovery saved on this device.';
    } catch {
      label.textContent = 'Text recovery unavailable; save the draft manually.';
    }
  });
}
function forgetDraftRecovery(id) {
  try {
    localStorage.removeItem(draftRecoveryKey(id));
  } catch {}
}

function resetProfileData() {
  launchScope = '';
  recentPlayIds = [];
  libraryProfile = null;
  studioQuery = '';
  projectStats.clear();
  projectViewCounts.clear();
  featureScope = '';
  featureIds = [];
  requestedComment = null;
  statsRequest++;
  directRequest++;
  featureRequest++;
  studioRequest++;
}
