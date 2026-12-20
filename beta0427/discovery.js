let libraryTab = 'favorites',
  exploreOrder = 'newest',
  studioQuery = '',
  libraryProfile = null;
function historyKey() {
  return authId() + ':' + uid();
}
function historyIds() {
  return recentPlayIds;
}
function visibleProjects() {
  return projects.filter((p) => listed(p) && !isBlocked(p.owner_id));
}
function orderedProjects(list, order) {
  return [...list].sort((a, b) =>
    order === 'trending'
      ? trendScore(b) - trendScore(a) || new Date(b.created_at) - new Date(a.created_at)
      : order === 'title'
        ? String(a.title).localeCompare(String(b.title))
        : order === 'oldest'
          ? new Date(a.created_at) - new Date(b.created_at)
          : new Date(b.created_at) - new Date(a.created_at),
  );
}
function exploreMatches() {
  const query = $('search').value.trim().toLowerCase();
  const candidates = visibleProjects().filter(
    (p) =>
      (category === 'All' || p.category === category) &&
      [p.title, p.description, person(p.owner_id)?.username, person(p.owner_id)?.display_name]
        .join(' ')
        .toLowerCase()
        .includes(query),
  );
  return exploreOrder === 'personal' ? personalPicks(candidates) : orderedProjects(candidates, exploreOrder);
}
function setExploreOrder(value) {
  if (['newest', 'oldest', 'title', 'trending', 'personal'].includes(value)) {
    exploreOrder = value;
    renderDiscovery();
  }
}
function surpriseProject() {
  const list = exploreMatches().filter((p) => p.id !== activeId);
  if (list.length) project(list[Math.floor(Math.random() * list.length)].id);
}
function openLibrary() {
  if (!ready()) return;
  closeModal();
  mode('Library');
}
function setLibraryTab(tab) {
  if (['favorites', 'likes', 'recent'].includes(tab)) {
    libraryTab = tab;
    renderDiscovery();
  }
}
function clearHistory() {
  clearRecentPlays();
}
function project(id) {
  const p = get(id);
  if (p && !isBlocked(p.owner_id)) renderProjectPage(id);
  else if (!p) openProjectById(id);
}
function card(p) {
  const saved = has(p.id, 'favorite');
  const html = projectCardMarkup(p);
  if (!me) return html;
  return html.replace(
    '<div class="stats">',
    `<div class="stats"><button class="save-project ${saved ? 'saved' : ''}" type="button" aria-label="${saved ? 'Remove from favorites' : 'Save to favorites'}" aria-pressed="${saved}" title="${saved ? 'Remove from favorites' : 'Save to favorites'}" onclick="event.stopPropagation();react('${p.id}','favorite')"><svg viewBox="0 0 24 24" width="18" height="18" fill="${saved ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z"/></svg></button>`,
  );
}
function renderDiscovery() {
  const actor = me ? historyKey() : null;
  if (libraryProfile !== actor) {
    $('libraryPage').replaceChildren();
    libraryProfile = actor;
    libraryTab = 'favorites';
    studioQuery = '';
    exploreOrder = 'newest';
  }
  const library = $('libraryPage'),
    tools = $('exploreTools');
  library.hidden = currentMode !== 'Library';
  tools.hidden = currentMode !== 'Explore';
  $('searchTabs').hidden = currentMode !== 'Explore';
  if (currentMode === 'Explore') {
    renderSearchTabs();
    if (searchKind !== 'projects') {
      tools.hidden = true;
      tools.innerHTML = '';
      return;
    }
    const list = exploreMatches();
    tools.innerHTML = `<div class="discovery-summary"><strong>${list.length} ${list.length === 1 ? 'project' : 'projects'}</strong></div><div class="discovery-actions"><label for="projectSort" class="muted">Sort by</label><select id="projectSort" class="discovery-select" onchange="setExploreOrder(this.value)"><option value="personal" ${exploreOrder === 'personal' ? 'selected' : ''}>For you</option><option value="newest"  ${exploreOrder === 'newest' ? 'selected' : ''}>Newest</option><option value="oldest" ${exploreOrder === 'oldest' ? 'selected' : ''}>Oldest</option><option value="trending" ${exploreOrder === 'trending' ? 'selected' : ''}>Trending this week</option><option value="title" ${exploreOrder === 'title' ? 'selected' : ''}>Name A–Z</option></select><button class="secondary" onclick="surpriseProject()" ${list.length ? '' : 'disabled'}>Surprise me</button></div>`;
    if (exploreOrder === 'personal')
      tools.insertAdjacentHTML(
        'beforeend',
        '<small class="recommend-note">Based on your follows, likes, favorites and recently played projects.</small>',
      );
    renderProjectCards($('grid'), list,
      '<div class="community-empty"><p>No projects match these filters.</p><button class="secondary" onclick="resetExplore()">Browse all projects</button></div>');
  } else tools.innerHTML = '';
  if (currentMode === 'Library') {
    $('grid').hidden = true;
    $('projectHeading').hidden = true;
    $('filters').hidden = true;
    $('creatorResults').hidden = true;
    $('draftsPanel').hidden = true;
    const all = projects.filter((p) => !isBlocked(p.owner_id)),
      saved = all.filter((p) => has(p.id, 'favorite')),
      liked = all.filter((p) => has(p.id, 'like')),
      recent = historyIds()
        .map((id) => all.find((p) => p.id === id))
        .filter(Boolean);
    const entries = libraryTab === 'favorites' ? saved : libraryTab === 'likes' ? liked : recent;
    const tabs = [
      ['favorites', 'Favorites', saved.length],
      ['likes', 'Liked', liked.length],
      ['recent', 'Recently played', recent.length],
    ];
    const priorQuery = $('libraryFilter')?.value || '';
    library.innerHTML = `<div class="community-heading"><h1>Library</h1><button class="secondary" onclick="explore()">Explore projects</button></div><div class="community-tabs">${tabs.map(([key, label, n]) => `<button class="chip ${libraryTab === key ? 'active' : ''}" aria-pressed="${libraryTab === key}" onclick="setLibraryTab('${key}')">${label} <span class="tab-count">${n}</span></button>`).join('')}</div>${libraryTab === 'recent' ? `<div class="discovery-history"><span class="muted">Saved to this profile. Player starts are recorded when the player opens.</span><button class="text-action" onclick="clearHistory()" ${recent.length ? '' : 'disabled'}>Clear history</button></div>` : ''}${entries.length ? '<input id="libraryFilter" class="field" type="search" aria-label="Filter library" placeholder="Filter by title, creator or category" oninput="filterLibrary(this.value)"><p class="muted" id="libraryNoMatch" hidden>No matches in this list.</p>' : ''}<div class="grid library-grid">${entries.map(card).join('') || communityEmpty(libraryTab === 'favorites' ? 'No favorites yet.' : libraryTab === 'likes' ? 'No liked projects yet.' : 'No recently played projects.')}</div>`;
    if ($('libraryFilter')) {
      $('libraryFilter').value = priorQuery;
      filterLibrary(priorQuery);
    }
  } else library.innerHTML = '';
}

function applyStudioSearch() {
  const grid = $('studioGrid');
  if (!grid) return;
  const q = studioQuery.trim().toLowerCase();
  const list = studioRows.filter(
    (s) =>
      !isBlocked(s.owner_id) &&
      (!studioMineOnly || s.owner_id === uid()) &&
      [s.title, s.description, person(s.owner_id)?.username].join(' ').toLowerCase().includes(q),
  );
  grid.innerHTML =
    list.map(studioCard).join('') || communityEmpty(q ? 'No matching studios.' : 'No studios yet.');
}
function searchStudios(value) {
  studioQuery = value;
  applyStudioSearch();
}
function addStudioSearch() {
  const grid = $('studioGrid');
  if (currentMode !== 'Studios' || !grid) return;
  grid.insertAdjacentHTML(
    'beforebegin',
    `<div class="studio-search"><input id="studioSearch" class="field" type="search" maxlength="100" aria-label="Search studios" placeholder="Search studios" value="${esc(studioQuery)}" oninput="searchStudios(this.value)"></div>`,
  );
  applyStudioSearch();
}
