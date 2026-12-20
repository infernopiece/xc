function profilePreference(id) {
  try {
    const key = 'brixvo.activeProfile.' + authId();
    if (id) localStorage.setItem(key, id);
    else return localStorage.getItem(key);
  } catch {
    return null;
  }
}

async function loadLinkedProfiles(preferred) {
  linkedProfiles = result(await db.rpc('brixvo_my_profiles')) || [];
  const chosen = preferred || profilePreference();
  activeProfileId = linkedProfiles.find((p) => p.id === chosen)?.id || linkedProfiles[0]?.id || null;
  if (activeProfileId) profilePreference(activeProfileId);
}

function closeAccountMenu(restoreFocus = false) {
  $('accountMenu').hidden = true;
  $('accountToggle').setAttribute('aria-expanded', 'false');
  if (restoreFocus && !$('siteShell').hidden) $('accountToggle').focus();
}
function renderAccountMenu() {
  $('accountMenu').innerHTML =
    `<div class="account-menu-label">Your profiles <span>${linkedProfiles.length}/3</span></div><div class="account-menu-profiles">${linkedProfiles.map((p) => `<button class="linked-row" onclick="closeAccountMenu();switchProfile('${p.id}')" ${p.id === uid() ? 'aria-current="true"' : ''}><span class="creator-avatar" style="--avatar:${safeColor(p.avatar_color, avatarColors)}">${avatarMarkup(person(p.id) || p)}</span><span class="linked-name"><strong>${nameplateMarkup(person(p.id) || p)}${verifiedBadge(person(p.id) || p)}</strong><small>@${esc(p.username)}</small></span><span class="linked-current">${p.id === uid() ? '✓' : ''}</span></button>`).join('')}</div><button class="menu-action" onclick="closeAccountMenu();newLinkedProfile()" ${linkedProfiles.length >= 3 ? 'disabled' : ''}>＋ Create another profile</button><div class="account-menu-actions"><button class="menu-action" onclick="closeAccountMenu();myProfile()">View profile</button><button class="menu-action" onclick="closeAccountMenu();creatorDashboard()">Creator dashboard</button><button class="menu-action" onclick="closeAccountMenu();accountSettings()">Settings</button>${canUseCosmetics() ? '<button class="menu-action" onclick="closeAccountMenu();editCosmetics()">Cosmetics</button>' : ''}${admin ? '<button class="menu-action" onclick="closeAccountMenu();adminPanel()">Admin panel</button>' : ''}<button class="menu-action" onclick="toggleTheme();renderAccountMenu()">${document.body.classList.contains('dark') ? 'Light' : 'Dark'} mode</button><button class="menu-action danger" onclick="closeAccountMenu();signOut()">Sign out</button></div>`;
}
function openAccountSwitcher() {
  if (!ready() || busy) return;
  if (!$('accountMenu').hidden) {
    closeAccountMenu(true);
    return;
  }
  closeModal();
  renderAccountMenu();
  $('accountMenu').hidden = false;
  $('accountToggle').setAttribute('aria-expanded', 'true');
}
document.addEventListener('pointerdown', (event) => {
  if (!$('accountDropdown').contains(event.target)) closeAccountMenu();
});
document.addEventListener('focusin', (event) => {
  if (!$('accountDropdown').contains(event.target)) closeAccountMenu();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !$('accountMenu').hidden) closeAccountMenu(true);
});

async function activateProfile(id) {
  resetProfileData();
  creatorLimit = 12;
  creatorFilter = 'all';
  await loadLinkedProfiles(id);
  if (activeProfileId !== id) throw Error('Profile not available.');
  closeAccountMenu();
  closeModal();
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
  pendingMedia = {};
  creatorId = null;
  commentRequest++;
  resetMessages();
  home();
  await refreshData();
  showSite();
  myProfile();
}

let profileSwitching = false;
async function withProfileTransition(id) {
  const oldId = uid();
  const account = authId();
  const p = person(id) || linkedProfiles.find((item) => item.id === id);
  const layer = $('profileTransition');

  const shell = $('siteShell');
  profileSwitching = true;
  closeAccountMenu();
  closeModal();
  $('switchAvatar').innerHTML = avatarMarkup(p);
  $('switchAvatar').style.background = safeColor(p?.avatar_color, avatarColors);
  $('switchName').textContent = p?.display_name || p?.username || 'Your new profile';
  $('switchHandle').textContent = p?.username ? '@' + p.username : '';
  shell.inert = true;
  layer.hidden = false;
  layer.classList.remove('switch-out');
  try {
    await activateProfile(id);
  } catch (error) {
    if (authId() === account && uid() !== oldId) {
      try {
        await activateProfile(oldId);
      } catch {
        await loadSession();
      }
    }
    throw error;
  } finally {
    layer.hidden = true;
    layer.classList.remove('switch-out');
    shell.inert = false;
    profileSwitching = false;
    if (!shell.hidden) $('accountToggle').focus({ preventScroll: true });
  }
}
function switchProfile(id) {
  if (busy || !linkedProfiles.some((p) => p.id === id)) return;
  if (id === uid()) {
    myProfile();
    return;
  }
  task(async () => {
    await withProfileTransition(id);
    status('Switched profile.');
  });
}

function newLinkedProfile() {
  if (!ready() || busy || linkedProfiles.length >= 3) return;
  show(
    `<h2>Create a profile</h2><p class="muted">Use your existing email and password. Each profile has its own username and projects. All profiles follow the same moderation rules.</p><form onsubmit="event.preventDefault();createLinkedProfile()"><label for="linkedUsername">Username</label><input id="linkedUsername" class="field" required minlength="2" maxlength="24" autocomplete="off" placeholder="Choose a username"><label for="linkedBio">Bio (optional)</label><textarea id="linkedBio" class="field" maxlength="500" rows="3" placeholder="Avoid sharing personal information"></textarea><div class="actions"><button type="button" class="secondary" onclick="openAccountSwitcher()">Cancel</button><button type="submit" class="primary">Create profile</button></div></form>`,
  );
}

function createLinkedProfile() {
  if (!ready() || busy) return;
  task(async () => {
    const username = $('linkedUsername').value.trim();
    if (!/^[A-Za-z0-9_-]{2,24}$/.test(username))
      throw Error('Use 2–24 letters, numbers, underscores or hyphens.');
    const id = result(
      await db.rpc('brixvo_create_profile', { new_username: username, new_bio: $('linkedBio').value.trim() }),
    );
    await activateProfile(id);
    status('Profile created.');
  });
}

let pageKey = '';
let authKey = '';
function enterView(element, distance = 6) {
  if (!element || element.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  element.getAnimations().forEach((animation) => {
    if (animation.id === 'brixvo-enter') animation.cancel();
  });
  const animation = element.animate(
    [
      { opacity: 0.65, transform: `translateY(${distance}px)` },
      { opacity: 1, transform: 'translateY(0)' },
    ],
    { duration: 180, easing: 'cubic-bezier(.2,.7,.2,1)' },
  );
  animation.id = 'brixvo-enter';
}
function renderHomeExtras() {
  const isHome = currentMode === 'Home';
  document.querySelector('main.wrap').classList.toggle('home-view', isHome);
  $('grid').classList.toggle('home-shelf', isHome);
  if (currentMode === 'Following') {
    $('heading').textContent = 'Following';
    $('filters').hidden = true;
  }
  const navigation = document.querySelector('.header-navigation');
  const header = document.querySelector('.site-header');
  const destination = isHome ? $('landingNav') : header;
  if (navigation.parentElement !== destination) destination.append(navigation);
  header.classList.toggle('landing-header', isHome);
  if (!isHome) return;
  $('filters').hidden = true;
  const available = orderedProjects(visibleProjects(), 'newest');
  renderWelcome(available);
  renderFeatured();
  const pinned = new Set(featureScope === currentScope() ? featureIds : []);
  const others = available.filter((p) => !pinned.has(p.id));
  const newest = others.slice(0, 12);
  $('recent').hidden = !newest.length && !!available.length;
  renderProjectCards($('recentGrid'), newest, '<p class="front-empty">No projects have been shared yet.</p>');
  const picks = orderedProjects(
    available.filter((p) => trendScore(p) > 0),
    'trending',
  ).slice(0, 12);
  $('homeDiscover').hidden =
    !picks.length ||
    picks.every((p, i) => p.id === newest[i]?.id) ||
    picks.every((p, i) => p.id === featureIds[i] && featureScope === currentScope());
  renderProjectCards($('popularGrid'), picks, '<p class="front-empty">Trending projects will appear here as the community plays them.</p>');
  const played = historyIds()
    .map((id) => available.find((p) => p.id === id))
    .filter(Boolean)
    .slice(0, 12);
  $('homePlayed').hidden = !played.length;
  renderProjectCards($('homePlayedGrid'), played);
  $('heading').textContent = 'Community projects';
  refreshShelfControls();
}

const renderAuth = showAuth;
showAuth = function (next = 'signin', message = '', permit = null) {
  const changed = authKey !== next || $('authPage').hidden;
  closeAccountMenu();
  renderAuth(next, message, permit);
  authKey = next;
  if (changed) enterView($('authContent'));
};
const onboarding = showOnboarding;
showOnboarding = function () {
  onboarding();
  if (authKey !== 'onboarding') enterView($('authContent'));
  authKey = 'onboarding';
};
const revealSite = showSite;
showSite = function () {
  const wasHidden = $('siteShell').hidden;
  revealSite();
  if (wasHidden) enterView(document.querySelector('main.wrap'));
};
function show(html) {
  const wasOpen = $('overlay').classList.contains('open');
  closeAccountMenu();
  showDialog(html);
  enterView($('modal'), wasOpen ? 3 : 8);
}
function setProfileTab(tab) {
  const before = profileTab;
  changeTab(tab);
  if (before !== profileTab) enterView($('grid'), 4);
}

function scrollHomeShelf(id, direction) {
  const track = $(id);
  if (track)
    track.scrollBy({
      left: direction * track.clientWidth,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
}
