let searchKind = 'projects';
function personalPicks(items) {
  const followed = new Set(follows.map((row) => row.creator_id));
  const played = new Set(historyIds());
  const interests = new Map();
  const saved = new Set(
    reactions
      .filter((r) => r.user_id === uid() && ['favorite', 'like'].includes(r.kind))
      .map((r) => r.project_id),
  );
  for (const p of projects) {
    if (p.visibility !== 'public' || isBlocked(p.owner_id)) continue;
    const weight = Number(played.has(p.id)) + 2 * Number(saved.has(p.id));
    if (weight) interests.set(p.category, (interests.get(p.category) || 0) + weight);
  }
  const score = (p) =>
    4 * Number(followed.has(p.owner_id)) +
    Math.min(3, interests.get(p.category) || 0) -
    6 * Number(played.has(p.id)) -
    3 * Number(p.owner_id === uid());
  return orderedProjects(items, 'newest').sort((a, b) => score(b) - score(a));
}
function browseTopic(topic) {
  mode('Explore');
  category = categories.includes(topic) ? topic : 'All';
  exploreOrder = topic === 'For you' ? 'personal' : 'newest';
  render();
}
function resetExplore() {
  browseTopic('All');
}
function selectSearch(kind) {
  searchKind = kind;
  creatorLimit = 12;
  creatorFilter = 'all';
  render();
}
function renderSearchTabs() {
  const q = $('search').value.trim().toLowerCase();
  const studios = studioRows.filter(
    (s) =>
      !isBlocked(s.owner_id) &&
      [s.title, s.description, person(s.owner_id)?.username].join(' ').toLowerCase().includes(q),
  );
  const tools = $('searchTabs');
  tools.innerHTML =
    '<div role="group" aria-label="Search in">' +
    ['Projects', 'Creators', 'Studios']
      .map((label) => {
        const key = label.toLowerCase();
        return `<button aria-pressed="${searchKind === key}" onclick="selectSearch('${key}')">${label}</button>`;
      })
      .join('') +
    '</div>';
  $('creatorResults').hidden = searchKind !== 'creators';
  $('filters').hidden = searchKind !== 'projects';
  if (searchKind === 'studios') {
    const list = document.createElement('div');
    list.className = 'studio-grid';
    list.innerHTML =
      studios.map(studioCard).join('') ||
      communityEmpty(
        communityLoaded ? 'No matching studios.' : 'Studios are unavailable. Refresh to try again.',
      );
    tools.append(list);
  }
}
function renderWelcome(available) {
  const last = historyIds()
    .map(get)
    .find((p) => p?.visibility === 'public' && !isBlocked(p.owner_id));
  const username = me?.display_name || me?.username;
  $('homeGreeting').textContent = username ? 'Hey, ' + username + '!' : 'Welcome to Brixvo';
  $('homeIntro').textContent = last
    ? 'Last played · ' + last.title
    : 'Find a new project to play, or start one of your own.';
  const primary = last
    ? `<button class="landing-primary" onclick="project('${last.id}')">Play again</button>`
    : '<button class="landing-primary" onclick="explore()">Explore projects</button>';
  const random = available.length
    ? '<button class="landing-secondary" onclick="discoverRandom()">Surprise me</button>'
    : '<button class="landing-secondary" onclick="create()">Start creating</button>';
  $('homeActions').innerHTML = primary + random;
  $('quickTopics').innerHTML = ['For you', ...categories]
    .map(
      (name, i) =>
        `<button onclick="browseTopic('${name}')"><svg width="20" height="18" viewBox="125 72 70 56" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${i ? categoryIcons[name] : '<path d="M160 75l7 17 19 8-19 7-7 18-7-18-19-7 19-8z"/>'}</svg>${name}</button>`,
    )
    .join('');
}
function discoverRandom() {
  const list = visibleProjects();
  const unseen = list.filter((p) => !historyIds().includes(p.id) && p.owner_id !== uid());
  const pool = unseen.length ? unseen : list;
  if (pool.length) project(pool[Math.floor(Math.random() * pool.length)].id);
}
function nextRelated() {
  const current = get(activeId);
  if (!current) return;
  const others = personalPicks(visibleProjects().filter((p) => p.id !== current.id));
  const next =
    others.find((p) => p.category === current.category && !historyIds().includes(p.id)) || others[0];
  if (next) project(next.id);
}
function syncShelf(track) {
  const [left, right] = track.parentElement.querySelectorAll('.shelf-arrow');
  if (!left || !right) return;
  const end = track.scrollWidth - track.clientWidth;
  left.disabled = track.scrollLeft <= 1;
  right.disabled = track.scrollLeft >= end - 1;
  track.parentElement.classList.toggle('fits', end <= 1);
}
function refreshShelfControls() {
  requestAnimationFrame(() => {
    if (currentMode === 'Home') document.querySelectorAll('#hero .front-track').forEach(syncShelf);
  });
}
const shelfObserver = new ResizeObserver((entries) => entries.forEach((entry) => syncShelf(entry.target)));
document.querySelectorAll('#hero .front-track').forEach((track) => {
  shelfObserver.observe(track);
  track.addEventListener('scroll', () => syncShelf(track), { passive: true });
});

let projectOrigin = null;
function rememberProjectOrigin() {
  if (document.body.classList.contains('project-page-open')) return;
  projectOrigin = { scope: currentScope(), y: window.scrollY, focus: document.activeElement };
}
function returnToBrowse() {
  const origin = projectOrigin;
  closeModal();
  if (!origin || origin.scope !== currentScope()) return;
  if (currentMode === 'Studios' && studioOpen) {
    const s = studioRows.find((item) => item.id === studioOpen);
    if (s) syncEntityAddress('studio', s);
  } else if (currentMode === 'Creator' && person(creatorId)) syncEntityAddress('profile', person(creatorId));
  if (origin.focus?.isConnected) origin.focus.focus({ preventScroll: true });
  window.scrollTo(0, origin.y);
}
function filterLibrary(value) {
  const query = value.trim().toLowerCase();
  let shown = 0;
  for (const tile of document.querySelectorAll('#libraryPage .library-grid .card')) {
    const matches = [...tile.querySelectorAll('strong,.side-link,.stats span')]
      .map((el) => el.textContent)
      .join(' ')
      .toLowerCase()
      .includes(query);
    tile.hidden = !matches;
    if (matches) shown++;
  }
  $('libraryNoMatch').hidden = !!shown || !query;
}
