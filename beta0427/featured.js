let featuredIssue = '';
let featureScope = '',
  featureIds = [],
  featureRequest = 0;
async function loadFeatured() {
  const scope = currentScope(),
    request = ++featureRequest;
  featureScope = '';
  featuredIssue = '';
  featureIds = [];
  if (!scope) return;
  try {
    const rows = result(await db.from('brixvo_featured').select('project_id').order('position'));
    const ids = rows.map((row) => row.project_id);
    await fetchReferencedProjects(ids, scope);
    if (scope !== currentScope() || request !== featureRequest) return;
    featureScope = scope;
    featureIds = ids;
  } catch (error) {
    if (scope !== currentScope() || request !== featureRequest || !admin) return;
    const code = String(error?.code || '');
    featuredIssue = ['42P01', 'PGRST205', '42703', 'PGRST204'].includes(code)
      ? 'Featured projects need the Supabase setup script.'
      : code === '42501'
        ? 'Featured projects need database read access. Check the Supabase setup.'
        : 'Featured projects could not load. Retry when connected.';
    if (/^(PGRST[0-9]{3}|[0-9A-Z]{5})$/.test(code)) featuredIssue += ' (' + code + ')';
  }
}
async function retryFeatured() {
  const scope = currentScope();
  await loadFeatured();
  if (!scope || scope !== currentScope()) return;
  if (currentMode === 'Home') renderHomeExtras();
  if (activeId && $('featureSlot') && get(activeId))
    $('featureSlot').innerHTML = featureControls(get(activeId));
}
function renderFeatured() {
  const cards =
    featureScope && featureScope === currentScope()
      ? featureIds.map(get).filter((p) => p?.visibility === 'public' && !isBlocked(p.owner_id))
      : [];
  $('featured').hidden = !cards.length;
  renderProjectCards($('featuredGrid'), cards);
}
function featureControls(p) {
  if (admin && featuredIssue && p.visibility === 'public')
    return `<div role="status" class="muted">${esc(featuredIssue)} <button class="text-action" onclick="retryFeatured()">Retry</button></div>`;
  if (!admin || !featureScope || featureScope !== currentScope() || p.visibility !== 'public') return '';
  const i = featureIds.indexOf(p.id);
  const button = (command, label, disabled = false) =>
    `<button class="secondary" onclick="changeFeature('${p.id}','${command}')" ${disabled ? 'disabled' : ''}>${label}</button>`;
  return `<div class="feature-controls">${i < 0 ? button('add', 'Feature project') : `<strong>Featured #${i + 1}</strong>${button('up', 'Move earlier', i === 0)}${button('down', 'Move later', i === featureIds.length - 1)}${button('remove', 'Unfeature')}`}</div>`;
}
function changeFeature(id, command) {
  task(async () => {
    const scope = currentScope();
    result(await db.rpc('brixvo_feature', { actor: uid(), target: id, command }));
    if (scope !== currentScope()) return;
    await loadFeatured();
    if (scope !== currentScope()) return;
    if (currentMode === 'Home') renderHomeExtras();
    if (activeId === id) {
      const slot = $('featureSlot');
      if (slot) slot.innerHTML = featureControls(get(id)) || 'Refresh to check the featured list.';
    }
  });
}
