const $ = (id) => document.getElementById(id),
  esc = (s) =>
    String(s ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
const categories = ['Games', 'Animations', 'Art', 'Music', 'Experiments'];
let db,
  session = null,
  sessionVerified = false,
  me = null,
  projects = [],
  people = [],
  reactions = [],
  comments = [],
  follows = [],
  currentMode = 'Home',
  category = 'All',
  creatorId = null,
  activeId = null,
  busy = false;
const bucket = 'brixora-projects';
const cfg = window.BRIXORA_CONFIG || {};

function status(s) {
  $('status').textContent = s;
  $('status').hidden = s === 'Connected · Open beta';
  const retry = $('connectionRetry');
  if (retry)
    retry.hidden = !/could not load|unavailable|failed to fetch|network|connection|timeout|aborted/i.test(s);
}
let dialogReturnFocus = null;
function showDialog(html) {
  $('profileCropDialog')?.close();
  directRequest++;
  leaveProjectLayout();
  if (!$('overlay').classList.contains('open')) dialogReturnFocus = document.activeElement;
  $('modal').innerHTML =
    '<button class="close" aria-label="Close dialog" onclick="closeModal()">×</button>' +
    html +
    '<p id="dialogError" class="error" role="alert"></p>';
  $('overlay').classList.add('open');
  document.body.style.overflow = 'hidden';
  $('modal').querySelector('.close').focus({ preventScroll: true });
}
function closeModal() {
  $('profileCropDialog')?.close();
  directRequest++;
  clearProjectAddress();
  leaveProjectLayout();
  $('overlay').classList.remove('open');
  $('modal').innerHTML = '';
  document.body.style.overflow = '';
  activeId = null;
  if (dialogReturnFocus?.isConnected) dialogReturnFocus.focus({ preventScroll: true });
  dialogReturnFocus = null;
}
function err(e) {
  const text = e?.message || String(e);
  if (!$('authPage').hidden && $('authError')) $('authError').textContent = text;
  else if ($('dialogError')) $('dialogError').textContent = text;
  else status(text);
}
async function task(fn) {
  if (busy) return;
  busy = true;
  try {
    await fn();
  } catch (e) {
    err(e);
  } finally {
    busy = false;
  }
}
function result(r) {
  if (r.error) throw r.error;
  return r.data;
}
let activeProfileId = null,
  linkedProfiles = [];
const authId = () => session?.user.id;
const uid = () => activeProfileId || authId();
function ready() {
  if (!db) {
    status('Connection unavailable. Refresh and try again.');
    return false;
  }
  if (!session || !sessionVerified) {
    showAuth('signin');
    return false;
  }
  if (!me) {
    showOnboarding();
    return false;
  }
  return true;
}
function person(id) {
  return people.find((p) => p.id === id);
}
let staffIconSerial = 0;
function staffShield() {
  const id = `staff-icon-${++staffIconSerial}`;
  const outline =
    'M12 1.25C14.8 3.1 17.7 4.15 20.6 4.8Q21.6 5 21.6 6.1V11.3C21.6 16.6 18.1 20.7 12.7 22.8Q12 23.1 11.3 22.8C5.9 20.7 2.4 16.6 2.4 11.3V6.1Q2.4 5 3.4 4.8C6.3 4.15 9.2 3.1 12 1.25Z';
  return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><defs><linearGradient id="${id}-gold" x1="0" y1="0" x2="0.85" y2="1"><stop stop-color="#ffebaf"/><stop offset=".42" stop-color="#f5ca68"/><stop offset="1" stop-color="#d69b39"/></linearGradient><clipPath id="${id}-clip"><path d="${outline}"/></clipPath></defs><path d="${outline}" fill="url(#${id}-gold)" stroke="#b7822e" stroke-width=".75"/><path d="M12 3.7C14.5 5.1 17.1 6 19.3 6.5V11.3C19.3 15.6 16.5 19 12 20.9C7.5 19 4.7 15.6 4.7 11.3V6.5C6.9 6 9.5 5.1 12 3.7Z" fill="none" stroke="#fff2c5" stroke-opacity=".82" stroke-width=".8"/><path d="M12 5.9C12.85 9.15 14.05 10.35 17.25 11.2C14.05 12.05 12.85 13.25 12 16.5C11.15 13.25 9.95 12.05 6.75 11.2C9.95 10.35 11.15 9.15 12 5.9Z" fill="#684116"/><g clip-path="url(#${id}-clip)"><path class="staff-sweep" d="M-12 0H-7L-19 24H-24Z" fill="#fff8d9" opacity=".48"/></g></svg>`;
}
function verifiedBadge(p) {
  const check =
    p?.verified === true
      ? '<span class="verified-badge" role="img" aria-label="Verified" title="Verified"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 1.2C12.71 1.2 13.38 1.82 13.88 2.54C14.38 3.25 14.74 3.93 15.25 4.15C15.77 4.36 16.5 4.13 17.36 3.98C18.22 3.83 19.14 3.86 19.64 4.36C20.14 4.86 20.17 5.78 20.02 6.64C19.87 7.5 19.64 8.23 19.85 8.75C20.07 9.26 20.75 9.62 21.46 10.12C22.18 10.62 22.8 11.29 22.8 12C22.8 12.71 22.18 13.38 21.46 13.88C20.75 14.38 20.07 14.74 19.85 15.25C19.64 15.77 19.87 16.5 20.02 17.36C20.17 18.22 20.14 19.14 19.64 19.64C19.14 20.14 18.22 20.17 17.36 20.02C16.5 19.87 15.77 19.64 15.25 19.85C14.74 20.07 14.38 20.75 13.88 21.46C13.38 22.18 12.71 22.8 12 22.8C11.29 22.8 10.62 22.18 10.12 21.46C9.62 20.75 9.26 20.07 8.75 19.85C8.23 19.64 7.5 19.87 6.64 20.02C5.78 20.17 4.86 20.14 4.36 19.64C3.86 19.14 3.83 18.22 3.98 17.36C4.13 16.5 4.36 15.77 4.15 15.25C3.93 14.74 3.25 14.38 2.54 13.88C1.82 13.38 1.2 12.71 1.2 12C1.2 11.29 1.82 10.62 2.54 10.12C3.25 9.62 3.93 9.26 4.15 8.75C4.36 8.23 4.13 7.5 3.98 6.64C3.83 5.78 3.86 4.86 4.36 4.36C4.86 3.86 5.78 3.83 6.64 3.98C7.5 4.13 8.23 4.36 8.75 4.15C9.26 3.93 9.62 3.25 10.12 2.54C10.62 1.82 11.29 1.2 12 1.2Z"/><path d="m7.5 12 3 3 6-6" fill="none" stroke="white" stroke-width="2.35" stroke-linecap="round" stroke-linejoin="round"/></svg></span>'
      : '';
  const staff =
    p?.staff === true
      ? `<span class="staff-badge" role="img" aria-label="Brixvo Team" title="Brixvo Team">${staffShield()}</span>`
      : '';
  return check + staff;
}
function get(id) {
  return projects.find((p) => p.id === id);
}
function has(id, kind) {
  return reactions.some((r) => r.project_id === id && r.user_id === uid() && r.kind === kind);
}
function count(id) {
  const total = projectStats.get(id)?.likes;
  return total == null
    ? reactions.filter((r) => r.project_id === id && r.kind === 'like').length
    : Number(total);
}
const categoryIcons = {
  Games: '<rect x="132" y="82" width="56" height="36" rx="12"/><path d="M142 100h14m-7-7v14m21-8h1m7 5h1"/>',
  Animations: '<rect x="134" y="76" width="52" height="48" rx="5"/><path d="m153 90 16 10-16 10z"/>',
  Art: '<path d="M160 76a24 24 0 1 0 0 48c5 0 7-4 4-8s0-8 5-8h5c13 0 13-32-14-32zM147 94h1m12-7h1m12 7h1m-26 14h1"/>',
  Music:
    '<path d="M153 112V83l29-6v28m-29-14 29-6"/><ellipse cx="145" cy="113" rx="8" ry="5"/><ellipse cx="174" cy="106" rx="8" ry="5"/>',
  Experiments: '<path d="M151 76h18m-14 0v17l-16 23q-3 8 6 8h30q9 0 6-8l-16-23V76m-18 30h26"/>',
};
const categoryScenes = {
  Games:
    '<rect width="320" height="200" fill="#463197"/><circle cx="230" cy="68" r="40" fill="#ffce80"/><path fill="#8868dc" d="M0 125h24v-20h32V82h29v21h34v22h51v-12h43V99h32v18h39V92h36v108H0Z"/><path fill="#281e62" d="M0 154h54v-14h44v22h50v-16h42v-14h50v24h45v-20h35v64H0Z"/><path fill="#e5dbff" d="M43 45h5v5h-5zm59-18h4v4h-4zm70 11h6v6h-6zm119 17h5v5h-5z"/>',
  Animations:
    '<rect width="320" height="200" fill="#a13a64"/><path fill="#d95b7b" d="M0 110 320 0v200H0Z"/><path fill="#ffb47e" d="M0 185 320 75v125H0Z"/><g fill="#752652" transform="rotate(-15 160 100)"><rect x="54" y="43" width="94" height="104" rx="14"/><rect x="176" y="43" width="94" height="104" rx="14"/></g><rect x="106" y="40" width="108" height="120" rx="15" fill="#ffc3b1"/><rect x="112" y="46" width="96" height="108" rx="11" fill="#a13a64"/>',
  Art: '<rect width="320" height="200" fill="#186155"/><circle cx="265" cy="44" r="106" fill="#67c4aa"/><path d="M-24 195Q50 22 158 110T330 100" fill="none" stroke="#e8cf7e" stroke-width="68"/><path d="M0 110Q52 72 109 156T300 162V200H0" fill="#30947c"/><circle cx="160" cy="100" r="53" fill="#155249"/>',
  Music:
    '<rect width="320" height="200" fill="#1e477e"/><g fill="none" stroke="#58bce6" stroke-width="7" stroke-linecap="round">' +
    Array.from({ length: 29 }, (_, i) => {
      const x = 6 + i * 11,
        h = 10 + Math.round(48 * Math.abs(Math.sin(i * 0.45) * Math.cos(i * 0.23)));
      return `<path d="M${x} ${100 - h}v${2 * h}"/>`;
    }).join('') +
    '</g><circle cx="160" cy="100" r="59" fill="#122d60" stroke="#9ee1ff" stroke-width="2"/><circle cx="160" cy="100" r="48" fill="none" stroke="#3267a5" stroke-width="3"/>',
  Experiments:
    '<rect width="320" height="200" fill="#34285e"/><g fill="none" stroke="#b390ff" stroke-width="3" transform="rotate(-22 160 100)"><ellipse cx="160" cy="100" rx="145" ry="47"/><ellipse cx="160" cy="100" rx="99" ry="70" stroke="#8264dc"/><circle cx="160" cy="100" r="52" fill="#6344a9" stroke="none"/><circle cx="258" cy="66" r="12" fill="#f7cf70" stroke="none"/><circle cx="63" cy="112" r="9" fill="#84ece0" stroke="none"/></g>',
};
function placeholderArtwork(category) {
  const key = Object.hasOwn(categoryScenes, category) ? category : 'Experiments';
  return `<svg class="thumb" viewBox="0 0 320 200" aria-hidden="true">${categoryScenes[key]}<g transform="translate(160 100) scale(1.38) translate(-160 -100)" fill="none" stroke="white" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${categoryIcons[key]}</g></svg>`;
}
function replaceProjectThumbnail(image) {
  image.outerHTML = placeholderArtwork(image.dataset.category);
}
function art(p) {
  if (validProjectThumbnail(p.thumbnail_data))
    return `<img class="thumb" src="${esc(p.thumbnail_data)}" data-category="${esc(p.category)}" alt="" width="640" height="400" loading="lazy" decoding="async" onerror="replaceProjectThumbnail(this)">`;
  return placeholderArtwork(p.category);
}
function projectCardMarkup(p) {
  return `<article class="card" tabindex="0" onclick="project('${p.id}')" onkeydown="if(event.key==='Enter'&&event.target===this)project('${p.id}')">${art(p)}<div class="info"><strong>${esc(p.title)}</strong><button class="side-link" onclick="event.stopPropagation();creator('${p.owner_id}')">@${esc(person(p.owner_id)?.username || 'creator')}${verifiedBadge(person(p.owner_id))}</button><div class="stats"><button class="heart ${has(p.id, 'like') ? 'on' : ''}" aria-label="${has(p.id, 'like') ? 'Unlike project' : 'Like project'}" aria-pressed="${has(p.id, 'like')}" onclick="event.stopPropagation();like('${p.id}')">${has(p.id, 'like') ? '♥' : '♡'} ${count(p.id)}</button><span>${esc(p.category)}</span></div></div></article>`;
}
function renderProjectCards(element, list, empty = '') {
  const bridge = window.BrixvoCards;
  if (!bridge || !list.length) {
    bridge?.clear(element);
    element.innerHTML = list.map(card).join('') || empty;
    return;
  }
  const cards = list.map((p) => {
    const owner = person(p.owner_id);
    return {
      id: p.id,
      ownerId: p.owner_id,
      title: String(p.title ?? ''),
      category: String(p.category ?? ''),
      creatorName: owner?.username || 'creator',
      badgeMarkup: verifiedBadge(owner),
      artworkMarkup: placeholderArtwork(p.category).replace(/^<svg[^>]*>|<\/svg>$/g, ''),
      thumbnail: validProjectThumbnail(p.thumbnail_data) ? p.thumbnail_data : null,
      liked: has(p.id, 'like'),
      saved: has(p.id, 'favorite'),
      canSave: !!me,
      likes: count(p.id),
    };
  });
  bridge.render(element, cards, {
    open: project,
    creator,
    like,
    save: (id) => react(id, 'favorite'),
  });
}
function render() {
  const q = $('search').value.trim().toLowerCase();
  let list = projects.filter(
    (p) =>
      !isBlocked(p.owner_id) &&
      (listed(p) || (p.owner_id === uid() && ['My projects', 'Creator'].includes(currentMode))) &&
      (category === 'All' || p.category === category) &&
      [p.title, person(p.owner_id)?.username].join(' ').toLowerCase().includes(q),
  );
  switch (currentMode) {
    case 'My projects':
      list = list.filter((p) => p.owner_id === uid());
      break;
    case 'Creator':
      list =
        profileTab === 'favorites' && creatorId === uid()
          ? projects.filter((p) => !isBlocked(p.owner_id) && has(p.id, 'favorite'))
          : list.filter((p) => p.owner_id === creatorId);
      break;
    case 'Following':
      list = list.filter((p) => follows.some((f) => f.creator_id === p.owner_id));
      break;
    case 'Liked projects':
      list = list.filter((p) => has(p.id, 'like'));
      break;
    case 'Favorites':
      list = list.filter((p) => has(p.id, 'favorite'));
      break;
    case 'Commented projects':
      list = list.filter((p) => comments.some((c) => c.project_id === p.id && c.user_id === uid()));
      break;
  }
  const projectModes = [
    'My projects',
    'Creator',
    'Following',
    'Liked projects',
    'Favorites',
    'Commented projects',
  ];
  $('filters').innerHTML = ['All', ...categories]
    .map(
      (c) =>
        `<button class="chip ${category === c ? 'active' : ''}" aria-pressed="${category === c}" onclick="category='${c}';render()">${c}</button>`,
    )
    .join('');
  if (currentMode !== 'Explore')
    renderProjectCards($('grid'), projectModes.includes(currentMode) ? list : [],
      projectModes.includes(currentMode) ? '<div class="empty-state">No projects yet.</div>' : '');
  else if (searchKind !== 'projects') renderProjectCards($('grid'), []);
  renderProfile();
  renderProfileComments();
  renderAccountAvatar();
  renderCreators();
  renderHomeExtras();
  renderCommunity();
  renderDiscovery();
  renderDrafts();
  const special = ['Messages', 'Admin', 'Create', 'Library', ...communityModes].includes(currentMode);
  $('grid').hidden = special || (currentMode === 'Explore' && searchKind !== 'projects');
  $('projectHeading').hidden = special || currentMode === 'Creator' || currentMode === 'Home';
  if (special) {
    $('filters').hidden = true;
    $('creatorResults').hidden = true;
    $('draftsPanel').hidden = true;
  }
  $('accountname').innerHTML =
    '<span class="account-label">' + nameplateMarkup(me, 'Sign in') + '</span>' + verifiedBadge(me);
}
function mode(m) {
  if (document.body.classList.contains('project-page-open')) closeModal();
  closeAccountMenu();
  const key = m + (m === 'Creator' ? ':' + creatorId : '');
  if (key !== pageKey) {
    pageKey = key;
    window.scrollTo(0, 0);
  }
  messageEpoch++;
  creationRequest++;
  $('createPage').hidden = m !== 'Create';
  document.querySelector('main.wrap').classList.toggle('create-view', m === 'Create');
  $('messagesPage').hidden = m !== 'Messages';
  $('messagesButton').classList.toggle('active', m === 'Messages');
  if (m === 'Messages') $('messagesButton').setAttribute('aria-current', 'page');
  else $('messagesButton').removeAttribute('aria-current');
  updateAdminPage(m);
  if (
    currentMode !== m &&
    /^(You are now following |Unfollowed |Switched profile\.|Profile saved\.|Project shared with beta members\.)/.test(
      $('status').textContent,
    )
  )
    status('Connected · Open beta');
  if (m === 'Explore' && currentMode !== 'Explore') searchKind = 'projects';
  currentMode = m;
  category = 'All';
  $('search').value = '';
  $('profilebox').innerHTML = '';
  $('hero').style.display = m === 'Home' ? 'grid' : 'none';
  $('heading').textContent = m === 'Home' ? 'Community projects' : m;
  $('projectHeading').querySelector('button').hidden = m !== 'Home';
  document.querySelectorAll('nav button[data-mode]').forEach((b) => {
    const selected = b.dataset.mode === m;
    b.classList.toggle('active', selected);
    if (selected) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  render();
}
function home() {
  mode('Home');
}
function explore() {
  mode('Explore');
}
function profile() {
  if (ready()) mode('My projects');
}
function searchProjects() {
  creatorLimit = 12;
  const q = $('search').value;
  if (currentMode !== 'Explore') {
    mode('Explore');
    $('search').value = q;
  }
  render();
}
let partialData = [];
async function optionalRead(label, request) {
  try {
    const response = await request;
    if (response.error) throw response.error;
    return response;
  } catch {
    partialData.push(label);
    return { data: [] };
  }
}
async function loadCoreData() {
  if (!session) return;
  const actor = uid(),
    account = authId();
  projectThreadRequest++;
  partialData = [];
  const results = await Promise.all([
    fetchProfileRows(),
    optionalRead(
      'projects',
      db
        .from('projects')
        .select('*')
        .eq('visibility', 'public')
        .order('created_at', { ascending: false })
        .limit(1000),
    ),
    optionalRead('reactions', db.from('reactions').select('*').limit(1000)),
    optionalRead(
      'comments',
      db.from('comments').select('*').order('created_at', { ascending: false }).limit(1000),
    ),
    optionalRead('following', db.from('follows').select('*').eq('user_id', actor)),
    optionalRead(
      'your projects',
      db
        .from('projects')
        .select('*')
        .eq('owner_id', actor)
        .order('created_at', { ascending: false })
        .limit(1000),
    ),
  ]);
  if (actor !== uid() || account !== authId()) return;
  const [profiles, shared, reacts, threads, following, own] = results.map(result);
  if (!profiles.some((p) => p.id === actor) && linkedProfiles.some((p) => p.id === actor)) {
    const profile = await findPublicEntity('profile', { id: actor });
    if (actor !== uid() || account !== authId()) return;
    if (!profile) throw Error('Linked profile unavailable');
    profiles.push(profile);
  }
  const opened = activeId;
  const referenced = [];
  if (opened && !shared.some((p) => p.id === opened) && !own.some((p) => p.id === opened)) {
    const row = result(await db.from('projects').select('*').eq('id', opened).maybeSingle());
    if (actor !== uid() || account !== authId()) return;
    if (row) referenced.push(row);
    else if (activeId === opened) closeModal();
  }
  if (opened && activeId === opened && [...shared, ...own, ...referenced].some((p) => p.id === opened)) {
    const threadRows = result(
      await db
        .from('comments')
        .select('*')
        .eq('project_id', opened)
        .order('created_at', { ascending: false })
        .limit(1000),
    );
    if (actor !== uid() || account !== authId()) return;
    const combined = [...threads.filter((c) => c.project_id !== opened), ...threadRows];
    threads.splice(0, threads.length, ...combined);
  }
  people = profiles;
  projects = [...new Map([...shared, ...own, ...referenced].map((p) => [p.id, p])).values()].sort(
    (a, b) => new Date(b.created_at) - new Date(a.created_at),
  );
  reactions = reacts;
  comments = threads.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  follows = following;
  me = person(actor);
  try {
    await loadProfileMedia();
  } catch {
    partialData.push('profile images');
  }
  if (actor !== uid() || account !== authId()) return;
  status(me ? 'Connected · Open beta' : 'Choose a username. Do not share personal information.');
  if (!me) showOnboarding();
}
function refresh() {
  task(async () => {
    if (!db || !session || !me) {
      location.reload();
      return;
    }
    await refreshData();
  });
}
async function loadSession() {
  lockSite();
  sessionVerified = false;
  session = null;
  activeProfileId = null;
  linkedProfiles = [];
  me = null;
  people = [];
  projects = [];
  reactions = [];
  comments = [];
  follows = [];
  drafts = [];
  notices = [];
  admin = false;
  creationAccess = false;
  mediaURLs.clear();
  mediaExpiry.clear();
  mediaAccount = null;
  $('account').style.background = '';
  resetMessages();
  let step = 'session';
  try {
    home();
    if ($('authForm')) showAccountSpinner();
    globalThis.accountStage?.('your saved session');
    let stored = result(await db.auth.getSession()).session;
    if (!stored) {
      status('Sign in or enter your beta code.');
      await showEntry();
      return;
    }
    step = 'verify';
    globalThis.accountStage?.('account verification');
    const accountId = stored.user.id;
    let verification = await db.auth.getUser(stored.access_token);
    if (
      stored.refresh_token &&
      ['invalid_token', 'bad_jwt', 'token_expired'].includes(verification.error?.code)
    ) {
      stored = result(await db.auth.refreshSession()).session;
      if (!stored || stored.user.id !== accountId) throw Error('Account changed.');
      verification = await db.auth.getUser(stored.access_token);
    }
    const user = result(verification).user;
    if (!user || user.id !== stored.user.id) throw Error('Account could not be verified.');
    session = { ...stored, user };
    sessionVerified = true;
    step = 'linked';
    globalThis.accountStage?.('linked profiles');
    await loadLinkedProfiles();
    step = 'profile';
    globalThis.accountStage?.('your profile and projects');
    await refreshData();
    if (me) {
      step = 'display';
      showSite();
      try {
        await openCurrentLocation();
      } catch {
        status('This page could not load. Try opening it again.');
      }
    }
  } catch (error) {
    sessionVerified = false;
    session = null;
    me = null;
    linkedProfiles = [];
    people = [];
    projects = [];
    comments = [];
    reactions = [];
    follows = [];
    admin = false;
    creationAccess = false;
    showAccessFailure(step, error);
  }
}
function toggleTheme() {
  document.body.classList.toggle('dark');
  try {
    localStorage.setItem('brixoraTheme', document.body.classList.contains('dark') ? 'dark' : 'light');
  } catch {}
}
async function refreshProfileCounts(profile, followerCount, followingCount) {
  try {
    const counts = result(await db.rpc('brixvo04_follow_counts', { target: profile }));
    if (!counts || counts.followers == null || counts.following == null) throw Error('Counts unavailable.');
    if (followerCount?.isConnected) followerCount.textContent = String(counts.followers);
    if (followingCount?.isConnected) followingCount.textContent = String(counts.following);
  } catch (error) {
    for (const element of [followerCount, followingCount])
      if (element?.isConnected) {
        element.textContent = '—';
        element.title = 'Follow count unavailable';
      }
  }
}
async function showProfileConnections(kind) {
  if (
    !ready() ||
    currentMode !== 'Creator' ||
    creatorId !== uid() ||
    !['followers', 'following'].includes(kind)
  )
    return;
  const actor = uid(),
    incoming = kind === 'followers',
    title = incoming ? 'Followers' : 'Following';
  show(`<h2>${title}</h2><div id="profileConnections"><p class="muted">Loading…</p></div>`);
  const panel = $('profileConnections');
  try {
    const rows = result(await db.rpc('brixvo04_connections', { actor, incoming }));
    if (!panel.isConnected || uid() !== actor) return;
    const ids = [...new Set(rows.map((row) => row.profile_id))];
    const creators = ids.map(person).filter(Boolean);
    panel.innerHTML = creators.length
      ? `<div class="creator-list profile-connection-list">${creators.map((p) => `<button class="creator-tile" onclick="closeModal();creator('${p.id}')"><span class="creator-avatar" style="--avatar:${safeColor(p.avatar_color, avatarColors)}">${avatarMarkup(p)}</span><span><strong>${nameplateMarkup(p)}${verifiedBadge(p)}</strong><small>@${esc(p.username)}</small></span></button>`).join('')}</div>${rows.length === 100 ? '<p class="muted">Showing up to 100 creators.</p>' : ''}`
      : `<p class="muted">${incoming ? 'No followers yet.' : 'You haven’t followed anyone yet.'}</p>`;
  } catch (error) {
    if (panel.isConnected) panel.textContent = 'Could not load this list. Please try again.';
  }
}
function followCreator(id) {
  if (!ready() || busy || !person(id) || id === uid() || isBlocked(id)) return;
  const actor = uid(),
    remove = follows.some((f) => f.creator_id === id);
  return task(async () => {
    const buttons = [...document.querySelectorAll('[data-follow-target]')].filter(
      (b) => b.dataset.followTarget === id,
    );
    buttons.forEach((b) => {
      b.disabled = true;
      b.setAttribute('aria-busy', 'true');
    });
    try {
      const request = remove
        ? db.from('follows').delete().eq('user_id', actor).eq('creator_id', id)
        : db.from('follows').insert({ user_id: actor, creator_id: id });
      const response = await request;
      if (response.error && (remove || response.error.code !== '23505')) throw response.error;
      const rows = result(await db.from('follows').select('*').eq('user_id', actor));
      if (uid() !== actor) return;
      follows = rows || [];
      render();
      if (activeId && get(activeId)?.owner_id === id && $('projectFollow'))
        $('projectFollow').innerHTML = followButton(person(id));
      if (follows.some((f) => f.creator_id === id) === remove)
        throw Error('The follow change was not saved.');
      status(
        remove
          ? 'Unfollowed @' + person(id).username + '.'
          : 'You are now following @' + person(id).username + '.',
      );
    } catch (error) {
      const code = error?.code ? ` (${error.code})` : '';
      status(`Could not ${remove ? 'unfollow' : 'follow'}: ${error?.message || String(error)}${code}`);
    } finally {
      buttons.forEach((b) => {
        b.disabled = false;
        b.removeAttribute('aria-busy');
      });
    }
  });
}
function react(id, kind) {
  if (!ready() || !get(id) || isBlocked(get(id).owner_id) || !['like', 'favorite'].includes(kind)) return;
  task(async () => {
    result(
      await (has(id, kind)
        ? db.from('reactions').delete().eq('user_id', uid()).eq('project_id', id).eq('kind', kind)
        : db.from('reactions').insert({ user_id: uid(), project_id: id, kind })),
    );
    await refreshData();
    if (activeId === id) project(id);
  });
}
function like(id) {
  react(id, 'like');
}

function post(id) {
  if (!ready()) return;
  task(async () => {
    let body = $('comment').value.trim();
    if (!body) return;
    result(await db.from('comments').insert({ project_id: id, user_id: uid(), body }));
    await refreshData();
    project(id);
  });
}
function deleteComment(cid, id) {
  if (!confirm('Delete this comment? Deleting a thread starter also removes its replies.')) return;
  task(async () => {
    result(await db.from('comments').delete().eq('id', cid));
    await refreshData();
    project(id);
  });
}
function report(id, kind) {
  if (!ready()) return;
  show(
    `<h2>Report ${kind}</h2><p class="muted">Reports go to the moderation team.</p><textarea id="reason" class="field" maxlength="500" placeholder="Explain the problem (do not include private information)"></textarea><button class="primary" onclick="sendReport('${id}','${kind}')">Submit report</button>`,
  );
}
function sendReport(id, kind) {
  task(async () => {
    let reason = $('reason').value.trim();
    if (!reason) throw Error('Enter a reason.');
    result(
      await db
        .from('reports')
        .insert({ user_id: uid(), [kind === 'project' ? 'project_id' : 'comment_id']: id, reason }),
    );
    show('<h2>Report submitted</h2><p>The moderation team will review it.</p>');
  });
}
async function signed(id) {
  let p = get(id);
  if (!p) throw Error('Project not found.');
  return result(await db.storage.from(bucket).createSignedUrl(p.file_path, 300)).signedUrl;
}
function twUrl(path, url) {
  let u = new URL(path, 'https://turbowarp.org');
  u.searchParams.set('project_url', url);
  return u.href;
}
const playerLoads = new WeakMap();
function embeddedPlay(id) {
  const area = $('playarea');
  if (!area || activeId !== id || area.querySelector('iframe') || playerLoads.has(area)) return;
  const token = {};
  playerLoads.set(area, token);
  (async () => {
    try {
      let url = await signed(id);
      if (activeId !== id || $('playarea') !== area || playerLoads.get(area) !== token) return;
      $('playarea').nextElementSibling?.classList.contains('project-player-link') &&
        $('playarea').nextElementSibling.remove();
      let iframe = document.createElement('iframe');
      iframe.title = 'TurboWarp project player';
      const embed = new URL(twUrl('/embed', url));
      embed.searchParams.set('autoplay', '');
      iframe.src = embed.href;
      iframe.allow = 'fullscreen; autoplay';
      iframe.referrerPolicy = 'no-referrer';
      area.replaceChildren(iframe);
      recordRecentPlay(id);
      area.closest('.project-stage')?.classList.add('player-loaded');
      const link = document.createElement('a');
      link.className = 'secondary project-player-link';
      link.href = twUrl('/', url);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Open player in TurboWarp ↗';
      area.after(link);
    } catch (e) {
      if (area.isConnected) err(e);
    } finally {
      if (playerLoads.get(area) === token) playerLoads.delete(area);
    }
  })();
}
function downloadProject(id) {
  task(async () => {
    let p = get(id);
    const file = result(await db.storage.from(bucket).download(p.file_path));
    let a = document.createElement('a');
    let url = URL.createObjectURL(file);
    a.href = url;
    a.download = p.title + '.sb3';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  });
}
function baseUploadForm(id) {
  if (!ready()) return;
  let p = get(id);
  if (id && (!p || p.owner_id !== uid())) return;
  show(
    `<h2>${p ? 'Update project' : 'Upload a project'}</h2><p class="muted">Upload an SB3 file exported from your editor.</p><div class="actions"><a href="https://turbowarp.org/editor" target="_blank" rel="noopener noreferrer" class="secondary">Open TurboWarp ↗</a></div><form onsubmit="event.preventDefault();saveProject('${p?.id || ''}')"><label>Title<input class="field" id="name" required maxlength="80" value="${esc(p?.title)}"></label><label>Category<select class="field" id="cat">${categories.map((c) => `<option ${p?.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label><label>Description<textarea class="field" maxlength="2000" id="description">${esc(p?.description)}</textarea></label><label>Visibility<select class="field" id="projectVisibility"><option value="public" ${p?.visibility !== 'unlisted' ? 'selected' : ''}>Listed in discovery</option><option value="unlisted" ${p?.visibility === 'unlisted' ? 'selected' : ''}>Unlisted (link access, not private)</option></select></label><label>Project file (.sb3, max 10 MB)<input class="field" type="file" accept=".sb3" id="file" ${p ? '' : 'required'}></label><div class="actions"><button class="primary" type="submit">${p ? 'Save changes' : 'Share project'}</button>${p ? '' : '<button type="button" class="secondary" onclick="draftForm()">Create private draft instead</button>'}</div></form>`,
  );
}
async function uploadProjectFile(file, owner, draft = false) {
  if (!file || !/\.sb3$/i.test(file.name) || file.size > 10485760 || file.size < 4)
    throw Error('Choose an SB3 file under 10 MB.');
  const bytes = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (bytes.join(',') !== '80,75,3,4') throw Error('This file is not an SB3 archive.');
  const path = owner + (draft ? '/drafts/' : '/') + crypto.randomUUID() + '.sb3';
  const upload = await db.storage
    .from(bucket)
    .upload(path, file, { contentType: 'application/octet-stream', upsert: false });
  if (upload.error) throw Error('Project upload failed: ' + upload.error.message);
  return path;
}
async function openPublished(saved) {
  const index = projects.findIndex((p) => p.id === saved.id);
  if (index < 0) projects.unshift(saved);
  else projects[index] = saved;
  closeModal();
  try {
    await refreshData();
  } catch (e) {
    console.warn('Project saved; refresh failed', e);
  }
  home();
  if (get(saved.id)) project(saved.id);
  status(saved.visibility === 'unlisted' ? 'Unlisted project saved.' : 'Project shared with beta members.');
}
function baseSaveProject(id) {
  if (!ready() || busy) return;
  task(async () => {
    const p = id ? get(id) : null,
      owner = uid();
    if (id && (!p || p.owner_id !== owner)) throw Error('Project not available.');
    const file = $('file').files[0],
      title = $('name').value.trim();
    const description = $('description').value,
      category = $('cat').value;
    if (!title) throw Error('Enter a title.');
    if (!categories.includes(category)) throw Error('Choose a category.');
    const visibility = $('projectVisibility').value;
    const path = file ? await uploadProjectFile(file, owner) : p?.file_path;
    if (uid() !== owner) throw Error('Profile changed.');
    if (!path) throw Error('Choose a project file.');
    const values = { title, description, category, file_path: path, visibility };
    const response = await (
      p
        ? db.from('projects').update(values).eq('id', id).eq('owner_id', owner)
        : db.from('projects').insert({ ...values, owner_id: owner })
    )
      .select()
      .single();
    if (response.error) throw Error('Project was not confirmed as saved: ' + response.error.message);
    // Earlier files are retained by the version-history trigger.
    await openPublished(response.data);
  });
}
function shareProjectLink(id) {
  if (!get(id)) return;
  const url = new URL(projectAddress(get(id)), location.origin);
  show(
    `<h2>Share project</h2><p class="muted">Anyone signed in to Brixvo can open this link.</p><div class="project-share-link"><input id="projectShareUrl" class="field" readonly aria-label="Project link" value="${esc(url.href)}"><button class="primary" onclick="copyProjectLink()">Copy link</button></div><div class="actions"><button class="secondary" onclick="project('${id}')">Back to project</button></div>`,
  );
}
async function copyProjectLink() {
  const field = $('projectShareUrl');
  field.focus();
  field.select();
  try {
    await navigator.clipboard.writeText(field.value);
    $('dialogError').textContent = 'Link copied.';
  } catch {
    $('dialogError').textContent = 'Press Ctrl+C or use your device’s copy command.';
  }
}
function removeProject(id) {
  if (!confirm('Delete this project, its comments, and its version history?')) return;
  task(async () => {
    const p = get(id),
      actor = uid();
    if (!p || p.owner_id !== actor) throw Error('Project unavailable.');
    const versions = result(
      await db.from('brixvo_project_versions').select('file_path').eq('project_id', id),
    );
    result(await db.from('projects').delete().eq('id', id).eq('owner_id', actor).select('id').single());
    const paths = [...new Set([p.file_path, ...versions.map((v) => v.file_path)])];
    for (let i = 0; i < paths.length; i += 100) {
      const cleanup = await db.storage.from(bucket).remove(paths.slice(i, i + 100));
      if (cleanup.error) console.warn('Project file cleanup failed', cleanup.error);
    }
    closeModal();
    await refreshData();
    profile();
  });
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && e.target.closest?.('.inline-reply')) {
    e.target.closest('.inline-reply').querySelector('button[type=button]').click();
    return;
  }
  if (e.key === 'Escape' && $('overlay').classList.contains('open')) closeModal();
  if (
    e.key === 'Tab' &&
    $('overlay').classList.contains('open') &&
    !document.body.classList.contains('project-page-open')
  ) {
    const items = [
      ...$('modal').querySelectorAll(
        'button:not(:disabled),a[href],input:not(:disabled),textarea:not(:disabled),select:not(:disabled),summary,[tabindex="0"]',
      ),
    ].filter((el) => el.getClientRects().length);
    if (
      items.length &&
      ((e.shiftKey && document.activeElement === items[0]) ||
        (!e.shiftKey && document.activeElement === items.at(-1)))
    ) {
      e.preventDefault();
      items[e.shiftKey ? items.length - 1 : 0].focus();
    }
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    closeModal();
    $('search').focus();
  }
});
function initializeBeta() {
  lockSite();
  render();
  if (
    /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(cfg.url || '') &&
    /^sb_publishable_/.test(cfg.key || '') &&
    window.supabase
  ) {
    try {
      const fresh = new URLSearchParams(location.search).get('signin') === 'fresh';
      let recovery = fresh ? 'brixvo-tab-' + crypto.randomUUID() : null;
      let storage;
      try {
        storage = window.sessionStorage;
        if (fresh) {
          const old = storage.getItem('brixvo.recovery');
          if (old?.startsWith('brixvo-tab-')) storage.removeItem(old);
          storage.setItem('brixvo.recovery', recovery);
        }
        recovery = recovery || storage.getItem('brixvo.recovery');
      } catch {
        storage = undefined;
      }
      const options = { global: { fetch: brixvoFetch } };
      if (recovery) {
        options.auth = {
          storageKey: recovery,
          storage,
          persistSession: !!storage,
          detectSessionInUrl: false,
        };
      }
      db = window.supabase.createClient(cfg.url, cfg.key, options);
      if (fresh) {
        history.replaceState(null, '', '/');
        showAuth('signin', 'Fresh session. Your saved sign-in is unchanged.');
        return;
      }
    } catch {
      showAccessFailure('client');
      return;
    }
    task(loadSession);
  } else showAccessFailure('client');
}
