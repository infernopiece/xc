let profileTab = 'projects';
let authMode = 'signin';
let signupPermit = null;
const avatarColors = ['#8976df', '#4c9b91', '#c57579', '#568bc9', '#b88a49', '#78828f'];
const mediaBucket = 'brixvo-profile-media';
const mediaURLs = new Map();
let mediaAccount = null;
const mediaExpiry = new Map();
let pendingMedia = {};
const cosmetics = {
  nameplate: {
    none: 'None',
    gold: 'Gold',
    lilac: 'Lilac',
    midnight: 'Midnight',
    mint: 'Mint',
    rose: 'Rose',
    frost: 'Frost',
  },
  effect: {
    none: 'None',
    stars: 'Starlight',
    snow: 'Snow',
    confetti: 'Confetti',
    aurora: 'Aurora',
    fireflies: 'Fireflies',
  },
  decoration: {
    none: 'None',
    gold: 'Gold frame',
    aurora: 'Aurora ring',
    orbit: 'Orbit',
    pixel: 'Pixel frame',
    frost: 'Frost',
  },
};
const cosmeticField = (kind) => 'profile_' + kind;
const cosmeticValue = (p, kind) =>
  Object.hasOwn(cosmetics[kind], p?.[cosmeticField(kind)]) ? p[cosmeticField(kind)] : 'none';
const canUseCosmetics = () =>
  communityProfile === uid() && communityOwner === true && Object.hasOwn(me || {}, 'profile_nameplate');
function coverImage(p) {
  const url = mediaURLs.get(p?.banner_path);
  return url
    ? `<img class="${p.banner_path.endsWith('.gif') ? 'animated-banner' : ''}" src="${esc(url)}" alt="" referrerpolicy="no-referrer">`
    : '';
}
function nameplateMarkup(p, fallback = 'Creator') {
  const name = esc(p?.display_name || p?.username || fallback),
    style = cosmeticValue(p, 'nameplate');
  return style === 'none' ? name : `<span class="nameplate nameplate-${style}">${name}</span>`;
}
function effectMarkup(style) {
  if (style === 'none') return '';
  return `<span aria-hidden="true" class="profile-effect effect-${style}">${Array.from({ length: 14 }, (_, i) => `<i style="--x:${((i * 37 + 11) % 92) + 4}%;--y:${((i * 29 + 7) % 84) + 8}%;--delay:${-i * 0.87}s;--size:${2 + (i % 4) * 2}px;--duration:${6 + (i % 5)}s;--turn:${(i * 53) % 180}deg"></i>`).join('')}</span>`;
}
const safeColor = (value, palette) => (palette.includes(value) ? value : palette[0]);

function avatarMarkup(p) {
  const url = mediaURLs.get(p?.avatar_path);
  const initial = esc((p?.display_name || p?.username || '?')[0].toUpperCase());
  const content = url ? `<img src="${esc(url)}" alt="" referrerpolicy="no-referrer">` : initial;
  const style = cosmeticValue(p, 'decoration');
  return style === 'none'
    ? content
    : `<span class="avatar-decoration decoration-${style}">${content}<i aria-hidden="true"></i></span>`;
}

function bioMarkup(value) {
  const text = String(value || '');
  const regex = /(?:https?:\/\/|www\.)[^\s<>"']+/gi;
  let output = '',
    last = 0;
  for (const match of text.matchAll(regex)) {
    output += esc(text.slice(last, match.index));
    const raw = match[0].replace(/[.,!?;:)\]]+$/, '');
    const tail = match[0].slice(raw.length);
    try {
      const url = new URL(/^www\./i.test(raw) ? 'https://' + raw : raw);
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
        throw Error('Invalid link');
      output += `<a href="${esc(url.href)}" target="_blank" rel="noopener noreferrer nofollow ugc">${esc(raw)}</a>${esc(tail)}`;
    } catch {
      output += esc(match[0]);
    }
    last = match.index + match[0].length;
  }
  return output + esc(text.slice(last));
}

async function loadProfileMedia() {
  const account = authId();
  if (mediaAccount !== account) {
    mediaURLs.clear();
    mediaExpiry.clear();
    mediaAccount = account;
  }
  const wanted = new Set(people.flatMap((p) => [p.avatar_path, p.banner_path]).filter(Boolean));
  const now = Date.now();
  for (const path of mediaURLs.keys())
    if (!wanted.has(path) || mediaExpiry.get(path) <= now) {
      mediaURLs.delete(path);
      mediaExpiry.delete(path);
    }
  const paths = [...wanted].filter((path) => !mediaURLs.has(path));
  for (let i = 0; i < paths.length; i += 100) {
    const response = await db.storage.from(mediaBucket).createSignedUrls(paths.slice(i, i + 100), 3600);
    if (authId() !== account || mediaAccount !== account) return;
    if (response.error) {
      console.warn('Profile media unavailable', response.error);
      continue;
    }
    for (const file of response.data || [])
      if (file.signedUrl) {
        mediaURLs.set(file.path, file.signedUrl);
        mediaExpiry.set(file.path, now + 50 * 60 * 1000);
      }
  }
}

function renderAccountAvatar() {
  const el = $('account');
  el.innerHTML = avatarMarkup(me);
  el.style.background = me ? safeColor(me.avatar_color, avatarColors) : '';
}

function followButton(p) {
  if (isBlocked(p.id)) return '<span class="muted">Blocked</span>';
  if (!me || p.id === uid()) return '';
  const following = follows.some((f) => f.creator_id === p.id);
  return `<button class="follow-button ${following ? 'is-following' : ''}" aria-label="${following ? 'Unfollow' : 'Follow'} @${esc(p.username)}" aria-pressed="${following}" data-follow-target="${p.id}" onclick="followCreator('${p.id}')">${following ? 'Following' : '+ Follow'}</button>`;
}
function creatorTile(p) {
  return `<div class="creator-row"><button class="creator-tile" onclick="creator('${p.id}')"><span class="creator-avatar" style="--avatar:${safeColor(p.avatar_color, avatarColors)}">${avatarMarkup(p)}</span><span><strong>${nameplateMarkup(p)}${verifiedBadge(p)}</strong><small>@${esc(p.username)}</small></span></button>${followButton(p)}</div>`;
}
let creatorLimit = 12,
  creatorFilter = 'all';
function showMoreCreators() {
  creatorLimit += 12;
  renderCreators();
}
function filterCreators(value) {
  creatorFilter = value;
  creatorLimit = 12;
  renderCreators();
}
function renderCreators() {
  const el = $('creatorResults'),
    query = $('search').value.trim().toLowerCase();
  const isFollowing = currentMode === 'Following';
  const visible = currentMode === 'Explore' || isFollowing;
  const matches = people
    .filter(
      (p) =>
        p.id !== uid() &&
        !isBlocked(p.id) &&
        ((!isFollowing && creatorFilter === 'all') || follows.some((f) => f.creator_id === p.id)) &&
        (!query || `${p.username} ${p.display_name || ''}`.toLowerCase().includes(query)),
    )
    .sort((a, b) => a.username.localeCompare(b.username));
  el.hidden = !visible;
  el.innerHTML = visible
    ? `<div class="section"><h2>${isFollowing ? 'Creators you follow' : 'Creators'}</h2>${isFollowing ? '<button onclick="explore();selectSearch(&quot;creators&quot;)">Find creators</button>' : `<select class="discovery-select" aria-label="Filter creators" onchange="filterCreators(this.value)"><option value="all" ${creatorFilter === 'all' ? 'selected' : ''}>All creators</option><option value="following" ${creatorFilter === 'following' ? 'selected' : ''}>Following</option></select>`}</div><div class="creator-list">${matches.slice(0, creatorLimit).map(creatorTile).join('') || `<p class="muted directory-empty">${isFollowing || creatorFilter === 'following' ? 'No matching followed creators.' : query ? 'No matching creators.' : 'No other creators yet.'}</p>`}</div>${matches.length > creatorLimit ? `<button class="secondary creator-more" onclick="showMoreCreators()">Show more creators (${matches.length - creatorLimit})</button>` : ''}`
    : '';
}

async function copyProfileLink() {
  const row = person(creatorId);
  if (!row) return;
  const url = new URL(entityAddress('profile', row), location.origin);
  try {
    await navigator.clipboard.writeText(url.href);
    status('Profile link copied. ');
  } catch {
    show(
      `<h2>Share profile</h2><p class="muted">Copy this link. Only approved beta members can view it.</p><input class="field" readonly value="${esc(url.href)}" onclick="this.select()">`,
    );
  }
}

function lockSite() {
  signupPermit = null;
  closeAccountMenu();
  $('siteShell').hidden = true;
  $('authPage').hidden = false;
  document.body.classList.add('auth-open');
}

function showAccessFailure(step = 'profile', error = {}) {
  const code = String(error?.code || '');
  const ref = /^[A-Za-z0-9_]{3,32}$/.test(code) ? ' (' + code + ')' : '';
  const expired =
    error?.name === 'AuthSessionMissingError' ||
    [
      'token_expired',
      'invalid_token',
      'bad_jwt',
      'session_not_found',
      'refresh_token_not_found',
      'refresh_token_already_used',
    ].includes(code);
  if (expired && ['session', 'verify'].includes(step)) {
    lockSite();
    showAuth('signin', 'Your session expired. Sign in to continue.');
    return;
  }
  const reasons = {
    client: 'The sign-in component could not start. Refresh this page to reload the site.',
    session: 'Your saved session could not be read. Retry or sign in again.',
    verify: 'Brixvo could not verify this session. Check your connection and try again.',
    linked: 'Your linked profiles could not be retrieved. Retry to load them.',
    profile: 'Your profile could not be loaded. Retry before creating another profile.',
    display: 'Your account was verified, but the site could not finish loading. Refresh to retry.',
  };
  const detail = reasons[step] + ref;
  lockSite();
  authMode = 'unavailable';
  $('authContent').innerHTML =
    `<div class="auth-form-wrap"><h1>Could not load your account</h1><p class="auth-description">${detail}</p><button class="primary auth-submit" onclick="${step === 'client' ? 'location.reload()' : 'retryAccount()'}">Try again</button>${step === 'client' ? '' : '<p class="auth-alternate"><button onclick="returnToSignIn()">Sign in again</button></p>'}<p class="auth-alternate"><a href="/?signin=fresh">Sign in with a fresh session</a></p><p id="authError" class="error auth-message" role="alert"></p></div>`;
}

function showAccountSpinner() {
  $('authContent').innerHTML =
    '<span id="bootIndicator" class="boot-spinner" role="status" aria-label="Loading account"></span>';
  window.watchAccount();
}
function retryAccount() {
  if (busy) return;
  showAccountSpinner();
  task(loadSession);
}
function returnToSignIn() {
  task(async () => {
    result(await db.auth.signOut({ scope: 'local' }));
    showAuth('signin');
  });
}

function showSite() {
  if (!sessionVerified || !session || !me || me.id !== uid()) {
    showAccessFailure();
    return;
  }
  $('authPage').hidden = true;
  $('siteShell').hidden = false;
  document.body.classList.remove('auth-open');
}

function authScreen(mode, markup) {
  closeModal();
  authMode = mode;
  $('authPage').dataset.mode = mode;
  $('siteShell').hidden = true;
  $('authPage').hidden = false;
  document.body.classList.add('auth-open');
  $('authContent').innerHTML = markup;
}

function showInvite() {
  signupPermit = null;
  authScreen(
    'invite',
    `
    <div class="auth-form-wrap beta-entry">
      <h1>Enter your beta code</h1>
      <form onsubmit="event.preventDefault();submitInvite()">
        <label for="betaInvite">Beta code</label>
        <input class="field" type="password" id="betaInvite" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="64" required placeholder="Enter your code">
        <p id="authError" class="error auth-message" role="alert"></p>
        <button class="primary auth-submit" id="authSubmit" type="submit">Continue</button>
      </form>
      <p class="auth-alternate">Already have an account? <button onclick="showAuth('signin')">Sign in</button></p>
    </div>`,
  );
}

async function showEntry(openMode = 'signin') {
  showInvite();
  const field = $('betaInvite');
  if (!db) return;
  try {
    const required = result(await db.rpc('brixvo_beta_signup_required'));
    if (required === false && authMode === 'invite' && field.isConnected && !$('authSubmit').disabled) {
      showAuth(openMode, '', { mode: 'public' });
    }
  } catch {
    if (field.isConnected && !$('authSubmit').disabled)
      err(new Error('Could not check beta access. Try again.'));
  }
}

async function submitInvite() {
  if (authMode !== 'invite') return;
  const field = $('betaInvite'),
    button = $('authSubmit');
  if (!field || !button || button.disabled) return;
  const code = field.value.trim();
  const message = $('authError');
  message.textContent = '';
  if (!/^[A-Za-z0-9_-]{12,64}$/.test(code)) return err(new Error('That code isn’t valid.'));
  if (!db) return err(new Error('Unable to connect. Try again.'));
  button.disabled = true;
  button.textContent = 'Checking code…';
  const current = () => button.isConnected && authMode === 'invite';
  try {
    const response = await db.rpc('brixvo_beta_enter', { candidate: code });
    if (!current()) return;
    if (response.error) throw new Error('Could not check beta access. Please try again.');
    const entry = response.data;
    if (entry?.limited === true)
      throw new Error('Too many code attempts. Please wait a minute and try again.');
    if (entry?.valid === false) throw new Error('That code isn’t valid.');
    if (entry?.valid !== true) throw new Error('Could not check beta access. Try again.');
    if (entry.mode === 'invite' && /^[a-f0-9]{64}$/.test(entry.ticket || '')) {
      showAuth('signup', '', { mode: 'invite', ticket: entry.ticket });
    } else if (entry.mode === 'public') {
      showAuth('signup', '', { mode: 'public' });
    } else if (entry.mode === 'preview') {
      authScreen(
        'coming',
        `
        <div class="auth-form-wrap beta-coming">
          <h1>The beta is coming soon!</h1>
          <p class="auth-alternate">Already have an account? <button onclick="showAuth('signin')">Sign in</button></p>
        </div>`,
      );
    } else {
      throw new Error('Could not check beta access. Try again.');
    }
  } catch (error) {
    if (current()) message.textContent = error?.message || 'Could not check beta access. Please try again.';
  } finally {
    if (current()) {
      button.disabled = false;
      button.textContent = 'Continue';
    }
  }
}

function showAuth(mode = 'signin', message = '', permit = null) {
  const signup = mode === 'signup';
  if (
    signup &&
    (!permit ||
      (permit.mode !== 'public' && (permit.mode !== 'invite' || !/^[a-f0-9]{64}$/.test(permit.ticket || ''))))
  ) {
    showEntry('signup');
    return;
  }
  signupPermit = signup ? permit : null;
  authScreen(
    mode,
    `
    <div class="auth-form-wrap">
      <h1>${signup ? 'Create your account' : 'Sign in'}</h1>
      ${signup && permit?.mode === 'invite' ? '<p class="auth-description">You’re invited to the Brixvo beta.</p>' : ''}

      <form id="authForm" onsubmit="event.preventDefault();submitAuth()">
        <label for="email">Email address</label>
        <input class="field" type="email" id="email" autocomplete="email" required placeholder="you@example.com">
        <label for="password">Password</label>
        <div class="password-wrap"><input class="field" type="password" id="password" autocomplete="${signup ? 'new-password' : 'current-password'}" ${signup ? 'minlength="8"' : ''} required placeholder="${signup ? 'At least 8 characters' : 'Enter your password'}"><button type="button" class="password-toggle" onclick="togglePassword()" aria-label="Show password">Show</button></div>
        ${signup ? '<label for="confirmPassword">Confirm password</label><input class="field" type="password" id="confirmPassword" autocomplete="new-password" minlength="8" required placeholder="Re-enter your password">' : ''}
        <p id="authError" class="error auth-message" role="alert"></p>
        <p id="authNotice" class="auth-notice" role="status">${esc(message)}</p>
        <button class="primary auth-submit" id="authSubmit" type="submit">${signup ? 'Create account' : 'Sign in'}</button>
      </form>
      <p class="auth-alternate">${signup ? 'Already have an account?' : 'New to Brixvo?'} <button onclick="${signup ? "showAuth('signin')" : "showEntry('signup')"}">${signup ? 'Sign in' : 'Get started'}</button></p>
      ${signup && permit?.mode === 'invite' ? '<p class="auth-alternate"><button onclick="showEntry(\'signup\')">Use another beta code</button></p>' : ''}
    </div>`,
  );
}

function togglePassword() {
  const input = $('password');
  const button = document.querySelector('.password-toggle');
  input.type = input.type === 'password' ? 'text' : 'password';
  button.textContent = input.type === 'password' ? 'Show' : 'Hide';
  button.setAttribute('aria-label', button.textContent + ' password');
}

async function submitAuth() {
  if (!['signin', 'signup'].includes(authMode)) return;
  if (busy) return err(new Error('Account access is still loading. Please try again.'));
  const signup = authMode === 'signup',
    permit = signupPermit;
  if (signup && !permit) {
    await showEntry('signup');
    return;
  }
  const email = $('email').value.trim();
  const password = $('password').value;
  $('authError').textContent = '';
  $('authNotice').textContent = '';
  if (!db) return err(new Error('Unable to connect. Refresh and try again.'));
  if (signup && password !== $('confirmPassword').value) return err(new Error('Passwords do not match.'));
  const button = $('authSubmit');
  button.disabled = true;
  await task(async () => {
    if (signup) {
      const data = result(
        await db.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: location.origin + '/',
            ...(permit.mode === 'invite' ? { data: { brixvo_beta_ticket: permit.ticket } } : {}),
          },
        }),
      );
      if (!data.session) {
        showAuth(
          'signin',
          'Check your email for a confirmation link, then sign in. If you already have an account, sign in instead.',
        );
        return;
      }
    } else {
      result(await db.auth.signInWithPassword({ email, password }));
    }
    await loadSession();
  });
  button.disabled = false;
}

function showOnboarding() {
  closeModal();
  $('siteShell').hidden = true;
  $('authPage').hidden = false;
  document.body.classList.add('auth-open');
  $('authContent').innerHTML =
    `<div class="auth-form-wrap"><h1>Set up your profile</h1><p class="auth-description">Choose a username.</p><form onsubmit="event.preventDefault();saveProfile(true)"><label for="username">Username</label><input id="username" class="field" required maxlength="24" minlength="2" placeholder="Your username" autocomplete="username"><label for="bio">About you <span class="muted">(optional)</span></label><textarea id="bio" class="field" maxlength="500" rows="4" placeholder="What do you like to create?"></textarea><p class="muted">Avoid your real name, contact details and other personal information.</p><p id="authError" class="error" role="alert"></p><button class="primary auth-submit" type="submit">Create profile</button></form><button class="secondary auth-signout" onclick="signOut()">Sign out</button></div>`;
}

function signOut() {
  task(async () => {
    result(await db.auth.signOut());
    resetProfileData();
    closeModal();
    await loadSession();
  });
}

function myProfile() {
  if (!ready()) return;
  creator(uid());
}

function creator(id) {
  if (!ready() || !person(id)) return;
  closeModal();
  if (
    creatorId !== id &&
    /^(You are now following |Unfollowed |Profile saved\.)/.test($('status').textContent)
  )
    status('Connected · Open beta');
  creatorId = id;
  profileTab = 'projects';
  mode('Creator');
  window.scrollTo(0, 0);
}

function changeTab(tab) {
  if (tab === 'favorites' && creatorId !== uid()) return;
  profileTab = tab;
  category = 'All';
  $('search').value = '';
  render();
}

function renderProfileContent() {
  const box = $('profilebox');
  const isProfile = currentMode === 'Creator' && person(creatorId);
  document.querySelector('main.wrap').classList.toggle('profile-view', !!isProfile);
  if (!isProfile) {
    box.innerHTML = '';
    $('projectHeading').hidden = false;
    $('filters').hidden = false;
    return;
  }
  const p = person(creatorId),
    own = p.id === uid(),
    linked = linkedProfiles.some((profile) => profile.id === p.id);
  const shared = projects.filter((project) => project.owner_id === p.id && (own || listed(project)));
  $('projectHeading').hidden = true;
  $('filters').hidden = true;
  box.innerHTML = `<section class="profile-page profile-cover-page">
    <div class="profile-main" style="--profile-accent:${safeColor(p.profile_accent, avatarColors)}">
      <div class="profile-cover-art cover-custom" aria-hidden="true">${coverImage(p)}</div>
      <div class="profile-cover-card">${effectMarkup(cosmeticValue(p, 'effect'))}
        <div class="profile-identity"><div class="profile-photo-wrap"><div class="profile-avatar" style="--avatar:${safeColor(p.avatar_color, avatarColors)}">${avatarMarkup(p)}</div>${own ? '<button class="profile-photo-edit" onclick="editProfilePhoto()" aria-label="Change profile picture" title="Change profile picture">'+photoIcon()+'</button>' : ''}</div><div><h1>${nameplateMarkup(p)}${verifiedBadge({ ...p, staff: false })}</h1><p class="profile-handle">@${esc(p.username)}${p.staff === true ? `<span class="team-label">${staffShield()}Brixvo Team</span>` : ''}</p></div></div>
        <div class="profile-actions">${own ? '<button class="secondary" onclick="settings()">Edit profile</button>' : followButton(p) + (linked ? `<button class="secondary" onclick="switchProfile('${p.id}')">Switch profile</button>` : '')}<details class="profile-more"><summary aria-label="More profile actions" title="More actions">···</summary><div><button onclick="this.closest('details').open=false;copyProfileLink()">Share profile</button>${own ? '<button onclick="this.closest(\'details\').open=false;accountSettings()">Account settings</button>' : ''}</div></details></div>
        <div class="profile-bio"><h2>About me</h2>${p.bio ? `<p>${bioMarkup(p.bio)}</p>` : own ? '<button class="profile-add-bio" onclick="settings()">Add a bio</button>' : '<p class="muted">No bio</p>'}</div>
      </div>
      <div class="profile-cover-side">
        ${own && Object.hasOwn(p, 'banner_path') ? '<button class="cover-edit-button" onclick="editProfileCover()" aria-label="Edit cover">Edit cover</button>' : ''}
        <div class="profile-stats"><div><strong>${shared.length}</strong><span>${shared.length === 1 ? 'project' : 'projects'}</span></div>${own ? `<button class="profile-follow-stat" onclick="showProfileConnections('followers')"><strong id="profileFollowerCount">—</strong><span>Followers</span></button><button class="profile-follow-stat" onclick="showProfileConnections('following')"><strong id="profileFollowingCount">${follows.length}</strong><span>Following</span></button>` : `<div><strong id="profileFollowerCount">—</strong><span>Followers</span></div><div><strong id="profileFollowingCount">—</strong><span>Following</span></div>`}</div>
      </div>
    </div>
    <div class="profile-tabs"><button class="${profileTab === 'projects' ? 'active' : ''}" aria-pressed="${profileTab === 'projects'}" onclick="setProfileTab('projects')">Projects</button>${own ? `<button class="${profileTab === 'favorites' ? 'active' : ''}" onclick="setProfileTab('favorites')" aria-pressed="${profileTab === 'favorites'}">Favorites</button><button onclick="profile()">My projects</button>` : ''}<button onclick="$('profileComments').scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})">Comments</button></div>
  </section>`;
  if (db && session) refreshProfileCounts(p.id, $('profileFollowerCount'), $('profileFollowingCount'));
  const empty = $('grid').querySelector('.empty-state');
  if (empty)
    empty.innerHTML = `<strong>${profileTab === 'favorites' ? 'No favorites yet.' : 'No projects yet.'}</strong>${profileTab === 'favorites' ? '<button class="secondary" onclick="explore()">Explore projects</button>' : ''}`;
}

function swatchesFor(name, palette, chosen) {
  return `<div class="color-options">${palette.map((color, index) => `<label class="color-option" title="Color ${index + 1}"><input type="radio" name="${name}" value="${color}" ${color === chosen ? 'checked' : ''} onchange="previewProfile()" aria-label="Color ${index + 1}"><span style="--swatch:${color}"></span></label>`).join('')}</div>`;
}

function photoIcon() {
  return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 5-5 4 4 4-5 5 6"/></svg>';
}

function coverPickerMarkup(p) {
  return `<fieldset class="cover-picker"><legend>Banner image</legend><button type="button" class="banner-image-preview cover-custom media-preview-button" id="bannerPreview" style="--profile-accent:${safeColor(p.profile_accent, avatarColors)}" onclick="$('bannerFile').click()" aria-label="Choose banner image">${coverImage(p)}<span class="media-preview-icon">${photoIcon()}</span></button><div class="banner-upload"><button type="button" class="secondary" onclick="$('bannerFile').click()">Change banner</button><button type="button" class="text-action muted" onclick="removeProfileMedia('banner')">Remove</button><input id="bannerFile" type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onchange="chooseProfileMedia('banner',this)"></div></fieldset>`;
}
function cosmeticPickerMarkup(p) {
  const labels = { nameplate: 'Nameplates', effect: 'Profile effects', decoration: 'Avatar decorations' };
  const avatar = (sample) =>
    `<span class="cosmetic-avatar" style="--avatar:${safeColor(p.avatar_color, avatarColors)}">${avatarMarkup(sample)}</span>`;
  return `<section class="cosmetics-section" id="profileCosmetics"><h3>Cosmetics</h3>${Object.entries(
    cosmetics,
  )
    .map(
      ([kind, options]) =>
        `<fieldset class="cosmetic-picker picker-${kind}"><legend>${labels[kind]}</legend><div class="cosmetic-options">${Object.entries(
          options,
        )
          .map(([style, label]) => {
            const sample = { ...p, [cosmeticField(kind)]: style };
            const preview =
              kind === 'nameplate'
                ? `<div class="plate-preview">${nameplateMarkup(sample)}${verifiedBadge({ ...p, staff: false })}</div>`
                : kind === 'effect'
                  ? `<div class="effect-preview" style="--profile-accent:${safeColor(p.profile_accent, avatarColors)}"><div class="effect-preview-cover">${coverImage(p)}</div>${effectMarkup(style)}<div class="effect-preview-person">${avatar(p)}<strong>${nameplateMarkup(p)}</strong></div></div>`
                  : avatar(sample);
            return `<label class="cosmetic-option"><input type="radio" name="cosmetic-${kind}" value="${style}" ${cosmeticValue(p, kind) === style ? 'checked' : ''}><span class="cosmetic-sample">${preview}</span><span class="cosmetic-label">${label}<span class="cosmetic-selected" aria-hidden="true">✓</span></span></label>`;
          })
          .join('')}</div></fieldset>`,
    )
    .join('')}</section>`;
}

function editCosmetics() {
  if (!canUseCosmetics()) return;
  settings();
  $('profileAppearance').open = true;
  $('profileCosmetics').scrollIntoView({ block: 'start' });
}

function settings() {
  if (!ready()) return;
  pendingMedia = {};
  show(`<div class="edit-profile"><h2>Edit profile</h2>
    <div class="edit-preview" id="editPreview" style="--avatar:${safeColor(me.avatar_color, avatarColors)}">
      <div class="edit-media-row"><button type="button" class="edit-avatar media-preview-button" id="editInitial" onclick="$('avatarFile').click()" aria-label="Choose profile picture">${avatarMarkup(me)}</button><div class="edit-media-label"><strong>Profile picture</strong><button type="button" class="secondary" onclick="$('avatarFile').click()">Change photo</button><button class="text-action muted" onclick="removeProfileMedia('avatar')">Remove</button><input id="avatarFile" type="file" accept="image/png,image/jpeg,image/webp" hidden onchange="chooseProfileMedia('avatar',this)"></div></div>
      ${Object.hasOwn(me, 'banner_path') ? coverPickerMarkup(me) : ''}
    </div><p id="mediaError" class="error" role="alert"></p>
    <form onsubmit="event.preventDefault();saveProfile(false)">
      <label for="displayName">Display name</label><input class="field" id="displayName" maxlength="40" value="${esc(me.display_name)}" oninput="previewProfile()" placeholder="Optional">
      <label for="username">Username</label><input class="field" id="username" maxlength="24" minlength="2" required value="${esc(me.username)}" oninput="previewProfile()">
      <label for="bio">Bio</label><textarea class="field" id="bio" maxlength="500" rows="3" oninput="updateBioPreview()" placeholder="Write a bio or add a link">${esc(me.bio)}</textarea><div class="bio-counter"><span><span id="bioCount">${(me.bio || '').length}</span>/500</span></div>
      <details class="edit-options" id="profileAppearance"><summary>Appearance</summary><fieldset><legend>Avatar color</legend>${swatchesFor('avatarColor', avatarColors, safeColor(me.avatar_color, avatarColors))}</fieldset><fieldset><legend>Profile accent</legend>${swatchesFor('profileAccent', avatarColors, safeColor(me.profile_accent, avatarColors))}</fieldset>${canUseCosmetics() ? cosmeticPickerMarkup(me) : ''}<div id="bioPreview" class="bio-preview">${bioMarkup(me.bio) || 'No bio'}</div></details>
      <div class="actions edit-actions"><button type="button" class="secondary" onclick="closeModal()">Cancel</button><button class="primary" id="saveProfileButton" type="submit">Save changes</button></div>
    </form></div>`);
}

function editProfilePhoto() {
  settings();
  $('avatarFile')?.click();
}

function editProfileCover() {
  settings();
  $('bannerPreview')?.scrollIntoView({ block: 'nearest' });
  $('bannerFile')?.click();
}

function updateBioPreview() {
  $('bioCount').textContent = $('bio').value.length;
  $('bioPreview').innerHTML = bioMarkup($('bio').value) || 'No bio';
}

function previewProfile() {
  const options = $('bannerPreview');
  if (options)
    options.style.setProperty(
      '--profile-accent',
      document.querySelector('input[name="profileAccent"]:checked').value,
    );
  $('editPreview').style.setProperty(
    '--avatar',
    document.querySelector('input[name="avatarColor"]:checked').value,
  );
  if (!$('editInitial').querySelector('img'))
    $('editInitial').textContent = (
      $('displayName').value.trim()[0] ||
      $('username').value.trim()[0] ||
      '?'
    ).toUpperCase();
}

async function resizeProfileImage(file, kind, save) {
  if (kind === 'banner' && file.type === 'image/gif') {
    if (file.size < 14 || file.size > 2 * 1024 * 1024) throw Error('GIFs must be under 2 MB.');
    const bytes = new Uint8Array(await file.slice(0, 10).arrayBuffer());
    if (!['GIF87a', 'GIF89a'].includes(String.fromCharCode(...bytes.slice(0, 6))))
      throw Error('Invalid GIF.');
    const w = bytes[6] + bytes[7] * 256,
      h = bytes[8] + bytes[9] * 256;
    if (!w || !h || w > 1920 || h > 1080) throw Error('GIF dimensions must be at most 1920 × 1080.');
    const bitmap = await createImageBitmap(file);
    bitmap.close();
    return file;
  }
  if (
    !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
    file.size > 8 * 1024 * 1024 ||
    !file.size
  )
    throw Error('Choose a PNG, JPG or WebP image under 8 MB.');
  const bitmap = await createImageBitmap(file);
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 40000000)
      throw Error('Image dimensions are too large.');
    if ($('saveProfileButton') !== save) return null;
    return await cropProfileImage(bitmap, kind);
  } finally {
    bitmap.close();
  }
}

function profileCropRect(width, height, aspect, zoom, x, y) {
  const cropWidth = Math.min(width, height * aspect) / zoom;
  const cropHeight = cropWidth / aspect;
  return [(width - cropWidth) * x, (height - cropHeight) * y, cropWidth, cropHeight];
}

function cropProfileImage(bitmap, kind) {
  const banner = kind === 'banner';
  const [width, height] = banner ? [1440, 480] : [384, 384];
  const dialog = document.createElement('dialog');
  dialog.id = 'profileCropDialog';
  dialog.className = 'profile-crop-dialog';
  dialog.setAttribute('aria-labelledby', 'cropTitle');
  dialog.innerHTML = `<h2 id="cropTitle">${banner ? 'Crop banner' : 'Crop profile picture'}</h2><div class="crop-stage ${banner ? 'crop-banner' : 'crop-avatar'}"><canvas width="${width}" height="${height}" role="img" aria-label="Image crop preview"></canvas></div><div class="crop-controls"><label>Zoom <input type="range" min="1" max="4" step="0.01" value="1" data-crop="zoom"></label><label>Horizontal <input type="range" min="0" max="1" step="0.01" value="0.5" data-crop="x"></label><label>Vertical <input type="range" min="0" max="1" step="0.01" value="0.5" data-crop="y"></label></div><p class="error" role="alert"></p><div class="crop-actions"><button type="button" class="text-action" data-reset>Reset</button><button type="button" class="secondary" data-cancel>Cancel</button><button type="button" class="primary" data-apply>Use image</button></div>`;
  const canvas = dialog.querySelector('canvas'), ctx = canvas.getContext('2d');
  const axis = Object.fromEntries([...dialog.querySelectorAll('[data-crop]')].map(el => [el.dataset.crop, el]));
  const apply = dialog.querySelector('[data-apply]');
  const clamp = n => Math.max(0, Math.min(1, n));
  let rect, drag = null, output = null, closed = false;
  const draw = () => {
    rect = profileCropRect(bitmap.width, bitmap.height, width / height, +axis.zoom.value, +axis.x.value, +axis.y.value);
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(bitmap, ...rect, 0, 0, width, height);
  };
  return new Promise((resolve, reject) => {
    const finish = () => {
      if (closed) return;
      closed = true;
      dialog.remove();
      resolve(output);
    };
    dialog.addEventListener('close', finish, { once: true });
    dialog.addEventListener('keydown', event => event.stopPropagation());
    for (const el of Object.values(axis)) el.addEventListener('input', draw);
    dialog.querySelector('[data-reset]').onclick = () => {
      axis.zoom.value = '1';
      axis.x.value = axis.y.value = '0.5';
      draw();
    };
    dialog.querySelector('[data-cancel]').onclick = () => dialog.close();
    canvas.addEventListener('pointerdown', event => {
      if (event.button !== 0 || apply.disabled) return;
      const bounds = canvas.getBoundingClientRect();
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, sx: +axis.x.value, sy: +axis.y.value, w: bounds.width, h: bounds.height };
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', event => {
      if (!drag || drag.id !== event.pointerId) return;
      const dx = bitmap.width - rect[2], dy = bitmap.height - rect[3];
      if (dx > 0) axis.x.value = clamp(drag.sx - (event.clientX - drag.x) * rect[2] / drag.w / dx);
      if (dy > 0) axis.y.value = clamp(drag.sy - (event.clientY - drag.y) * rect[3] / drag.h / dy);
      draw();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, () => { drag = null; });
    apply.onclick = async () => {
      apply.disabled = true;
      for (const el of Object.values(axis)) el.disabled = true;
      dialog.querySelector('[data-reset]').disabled = true;
      try {
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.86));
        if (closed) return;
        if (!blob || blob.type !== 'image/webp' || blob.size > 2 * 1024 * 1024) throw Error('Unable to prepare this image. Try another one.');
        output = blob;
        dialog.close();
      } catch (error) {
        if (closed) return;
        dialog.querySelector('.error').textContent = error.message;
        apply.disabled = false;
        for (const el of Object.values(axis)) el.disabled = false;
        dialog.querySelector('[data-reset]').disabled = false;
      }
    };
    try {
      draw();
      $('modal').append(dialog);
      dialog.showModal();
    } catch (error) {
      dialog.remove();
      reject(error);
    }
  });
}

function setBannerPreview(img) {
  const preview = $('bannerPreview');
  preview.replaceChildren();
  if (img) preview.append(img);
  const icon = document.createElement('span');
  icon.className = 'media-preview-icon';
  icon.innerHTML = photoIcon();
  preview.append(icon);
}

async function chooseProfileMedia(kind, input) {
  const file = input.files[0];
  input.value = '';
  if (!file || busy || !input.isConnected) return;
  const save = $('saveProfileButton');
  if (save.disabled) return;
  save.disabled = true;
  $('mediaError').textContent = '';
  try {
    const blob = await resizeProfileImage(file, kind, save);
    if (!blob || $('saveProfileButton') !== save) return;
    pendingMedia[kind] = blob;
    const img = document.createElement('img');
    img.alt = '';
    const url = URL.createObjectURL(blob);
    img.onload = img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
    if (kind === 'banner') {
      if (blob.type === 'image/gif') img.classList.add('animated-banner');
      setBannerPreview(img);
    } else $('editInitial').replaceChildren(img);
  } catch (e) {
    if ($('saveProfileButton') === save) $('mediaError').textContent = e.message || 'Could not open this image.';
  } finally {
    save.disabled = false;
  }
}

function removeProfileMedia(kind) {
  if (busy || $('saveProfileButton').disabled) return;
  pendingMedia[kind] = null;
  if (kind === 'banner') setBannerPreview(null);
  else {
    $('editInitial').replaceChildren();
    previewProfile();
  }
}

function saveProfile(onboarding) {
  if (!session || busy || (!onboarding && $('saveProfileButton')?.disabled)) return;
  task(async () => {
    const username = $('username').value.trim();
    if (!/^[A-Za-z0-9_-]{2,24}$/.test(username))
      throw new Error('Use 2–24 letters, numbers, underscores or hyphens.');
    if (onboarding) {
      const id = result(
        await db.rpc('brixvo_create_profile', { new_username: username, new_bio: $('bio').value.trim() }),
      );
      await loadLinkedProfiles(id);
      await refreshData();
      showSite();
      if (readPublicRoute()) await openCurrentLocation();
      else myProfile();
      return;
    }
    const actor = uid();
    const values = { username, bio: $('bio').value.trim() };
    const added = [],
      replaced = [];
    const media = { ...pendingMedia };
    const save = $('saveProfileButton');
    if (save) save.disabled = true;
    try {
      if (!onboarding) {
        values.display_name = $('displayName').value.trim();
        values.profile_accent = document.querySelector('input[name="profileAccent"]:checked').value;
        if ('banner' in media && Object.hasOwn(me, 'profile_cover'))
          values.profile_cover = media.banner ? 'custom' : 'plain';
        if (canUseCosmetics())
          for (const kind of Object.keys(cosmetics)) {
            const selected = document.querySelector(`input[name="cosmetic-${kind}"]:checked`);
            if (selected && Object.hasOwn(cosmetics[kind], selected.value))
              values[cosmeticField(kind)] = selected.value;
          }
        values.avatar_color = document.querySelector('input[name="avatarColor"]:checked').value;
        for (const kind of ['avatar', 'banner']) {
          if (!(kind in media)) continue;
          const field = kind + '_path';
          if (me[field]) replaced.push(me[field]);
          values[field] = null;
          if (media[kind]) {
            const contentType = media[kind].type;
            const path =
              actor +
              '/' +
              kind +
              '-' +
              crypto.randomUUID() +
              (contentType === 'image/gif' ? '.gif' : '.webp');
            result(
              await db.storage.from(mediaBucket).upload(path, media[kind], { contentType, upsert: false }),
            );
            added.push(path);
            values[field] = path;
          }
        }
      }
      result(await db.from('profiles').update(values).eq('id', actor).select('id').single());
    } catch (e) {
      if (added.length) await db.storage.from(mediaBucket).remove(added);
      if (save) save.disabled = false;
      throw e;
    }
    if (replaced.length) {
      const cleanup = await db.storage.from(mediaBucket).remove(replaced);
      if (cleanup.error) console.warn('Old profile media cleanup failed', cleanup.error);
    }
    pendingMedia = {};
    await loadLinkedProfiles(uid());
    closeModal();
    await refreshData();
    showSite();
    myProfile();
    status('Profile saved.');
  });
}

function showAccountSettings() {
  if (!ready()) return;
  show(
    `<div class="simple-settings"><h2>Account</h2><div class="account-setting-row"><strong>Profiles</strong><button class="secondary" onclick="openAccountSwitcher()">Switch profile</button></div><div class="account-setting-row"><strong>Privacy &amp; safety</strong><button class="secondary" onclick="privacySettings()">Manage</button></div><div class="account-setting-row"><strong>Appearance</strong><button class="secondary" onclick="toggleTheme();this.textContent=document.body.classList.contains('dark')?'Dark':'Light'">${document.body.classList.contains('dark') ? 'Dark' : 'Light'}</button></div>${admin ? '<div class="account-setting-row"><strong>Moderation</strong><button class="secondary" onclick="adminPanel()">Admin panel</button></div>' : ''}<div class="account-setting-row"><button class="text-action danger" onclick="signOut()">Sign out</button></div></div>`,
  );
}
