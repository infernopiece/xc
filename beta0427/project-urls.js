const profilePublicFields =
  'id,username,display_name,bio,avatar_color,avatar_path,banner_path,profile_cover,profile_accent,profile_nameplate,profile_effect,profile_decoration,profile_comments_enabled,staff,verified,brixvo_public_number';
const basicProfileFields = 'id,username,profile_comments_enabled';
let availableProfileFields = profilePublicFields;
function missingProfileNumber(error) {
  return Boolean(
    error && ['42703', 'PGRST204'].includes(error.code) && /brixvo_public_number/i.test(error.message || ''),
  );
}
async function fetchProfileRows() {
  let fields = availableProfileFields;
  for (;;) {
    const response = await db.from('profiles').select(fields);
    if (!response.error) {
      availableProfileFields = fields;
      return response;
    }
    if (!['42703', 'PGRST204'].includes(response.error.code)) return response;
    if (missingProfileNumber(response.error) && fields.includes(',brixvo_public_number')) {
      fields = fields.replace(',brixvo_public_number', '');
    } else if (fields.includes('profile_cover')) {
      fields = basicProfileFields + (fields.includes(',brixvo_public_number') ? ',brixvo_public_number' : '');
    } else return response;
  }
}
const publicPaths = {
  project: 'projects',
  profile: 'users',
  studio: 'studios',
  comment: 'comments',
  news: 'news',
};
const publicTables = {
  project: 'projects',
  profile: 'profiles',
  studio: 'brixvo_studios',
  news: 'brixvo_announcements',
};
let applyingRoute = false,
  restoringRoute = false,
  routeTransition = 0;
let commentDestination = null,
  announcementOpen = null;

function validPublicNumber(n) {
  return Number.isInteger(n) && n > 0 && n <= 2147483647;
}
function projectNumber(p) {
  return p?.visibility === 'public' && validPublicNumber(p.brixvo_project_number)
    ? p.brixvo_project_number
    : null;
}
function entityNumber(kind, row) {
  return kind === 'project'
    ? projectNumber(row)
    : validPublicNumber(row?.brixvo_public_number)
      ? row.brixvo_public_number
      : null;
}
function entityAddress(kind, row) {
  const number = entityNumber(kind, row);
  if (number !== null) return '/' + publicPaths[kind] + '/' + number;
  return '/?' + kind + '=' + encodeURIComponent(row.id);
}
function projectAddress(p) {
  return entityAddress('project', p);
}
function readPublicRoute(url = new URL(location.href)) {
  const parts = url.pathname.split('/');
  const kind = Object.keys(publicPaths).find((key) => publicPaths[key] === parts[1]);
  if (kind) {
    const match = /^\/[a-z-]+\/([1-9][0-9]{0,9})\/?$/.exec(url.pathname);
    return match && validPublicNumber(Number(match[1]))
      ? { kind, number: Number(match[1]) }
      : { kind, invalid: true };
  }
  for (const key of ['project', 'profile', 'studio', 'news']) {
    if (url.searchParams.has(key)) return { kind: key, id: url.searchParams.get(key) };
  }
  return null;
}
function setPublicAddress(path, replace = false) {
  if (location.pathname + location.search === path) return;
  history[replace || applyingRoute ? 'replaceState' : 'pushState'](null, '', path);
}
function syncEntityAddress(kind, row, same = false) {
  const route = readPublicRoute();
  if (
    route?.kind === 'comment' &&
    commentDestination?.number === route.number &&
    commentDestination.kind === kind &&
    commentDestination.id === row.id
  ) {
    setPublicAddress('/comments/' + route.number, true);
    return;
  }
  commentDestination = null;
  setPublicAddress(entityAddress(kind, row), same);
}
function syncProjectAddress(p, same) {
  syncEntityAddress('project', p, same);
}
function duringRouteTransition(fn) {
  routeTransition++;
  try {
    return fn();
  } finally {
    routeTransition--;
  }
}
function showFromAddress(fn) {
  applyingRoute = true;
  try {
    return fn();
  } finally {
    applyingRoute = false;
  }
}
function clearProjectAddress() {
  if (restoringRoute || applyingRoute || routeTransition || !activeId) return;
  const route = readPublicRoute();
  if (route?.kind === 'project' || (route?.kind === 'comment' && commentDestination?.kind === 'project')) {
    commentDestination = null;
    setPublicAddress('/');
  }
}
function goHome() {
  if (readPublicRoute()) {
    commentDestination = null;
    setPublicAddress('/');
    closeModal();
    status('Connected · Open beta');
  }
  home();
}

const publicRouteMode = mode;
mode = function (next) {
  if (!restoringRoute && !applyingRoute && !routeTransition && session && me && readPublicRoute()) {
    ++directRequest;
    commentDestination = null;
    setPublicAddress('/');
  }
  publicRouteMode(next);
};
const publicRouteCreator = creator;
creator = function (id) {
  const row = person(id);
  if (!row || !ready()) return;
  duringRouteTransition(() => publicRouteCreator(id));
  syncEntityAddress('profile', row);
};
const publicRouteStudio = studioPage;
studioPage = function (id) {
  const row = studioRows.find((s) => s.id === id && !isBlocked(s.owner_id));
  if (!row || !ready()) return;
  duringRouteTransition(() => {
    closeModal();
    publicRouteStudio(id);
  });
  syncEntityAddress('studio', row);
};

function displayNews(row) {
  if (!ready() || isBlocked(row.author_id)) return;
  duringRouteTransition(() => {
    closeModal();
    announcementOpen = row.id;
    mode('Announcements');
  });
  syncEntityAddress('news', row);
}
function openNews(id) {
  const row = announcementRows.find((x) => x.id === id);
  if (row) displayNews(row);
  else openPublicRoute({ kind: 'news', id }, false);
}
async function copyPublicAddress(path) {
  const url = new URL(path, location.origin).href;
  try {
    await navigator.clipboard.writeText(url);
    status('Link copied.');
  } catch {
    show(
      `<h2>Share link</h2><input class="field" aria-label="Share link" readonly value="${esc(url)}" onclick="this.select()">`,
    );
  }
}
function copyNewsLink(id) {
  const row = announcementRows.find((x) => x.id === id);
  if (row) copyPublicAddress(entityAddress('news', row));
}
function copyCommentLink(number) {
  if (validPublicNumber(number)) copyPublicAddress('/comments/' + number);
}

async function findPublicEntity(kind, route) {
  let query = db.from(publicTables[kind]).select(kind === 'profile' ? availableProfileFields : '*');
  if (route.number !== undefined) {
    query = query.eq(kind === 'project' ? 'brixvo_project_number' : 'brixvo_public_number', route.number);
    if (kind === 'project') query = query.eq('visibility', 'public');
  } else query = query.eq('id', route.id);
  const response = await query.maybeSingle();
  if (kind === 'profile' && missingProfileNumber(response.error)) {
    if (route.number !== undefined) throw Error('Numbered profile links are not available yet.');
    return result(await db.from('profiles').select(basicProfileFields).eq('id', route.id).maybeSingle());
  }
  if (
    route.number !== undefined &&
    response.error &&
    ['42703', 'PGRST204'].includes(response.error.code) &&
    /brixvo_(?:project|public)_number/i.test(response.error.message || '')
  ) {
    throw Error('Numbered links are not available yet. Ask the Brixvo team for a new link.');
  }
  return result(response);
}

async function openPublicRoute(route, replace = true) {
  if (!route || !ready()) return;
  if (route.invalid || (route.id !== undefined && !uuidPattern.test(route.id))) {
    status('That page is not available.');
    return;
  }
  const scope = currentScope(),
    request = ++directRequest;
  const current = () => request === directRequest && scope === currentScope();
  const present = (fn) => (replace ? showFromAddress(fn) : fn());
  try {
    if (route.kind === 'comment') {
      await openCommentRoute(route.number, current, present);
      return;
    }
    const row = await findPublicEntity(route.kind, route);
    if (!current()) return;
    if (
      !row ||
      (route.number !== undefined && entityNumber(route.kind, row) !== route.number) ||
      (route.kind === 'profile' ? isBlocked(row.id) : isBlocked(row.owner_id || row.author_id))
    )
      throw Error('That page is not available.');
    if (route.kind === 'project') {
      projects = [...projects.filter((p) => p.id !== row.id), row];
      present(() => project(row.id));
    } else if (route.kind === 'profile') {
      people = [...people.filter((p) => p.id !== row.id), row];
      await loadProfileMedia();
      if (current()) present(() => creator(row.id));
    } else if (route.kind === 'studio') {
      const items = result(
        await db.from('brixvo_studio_projects').select('*').eq('studio_id', row.id).limit(1000),
      );
      if (!current()) return;
      await fetchReferencedProjects(
        items.map((i) => i.project_id),
        scope,
      );
      if (!current()) return;
      studioRows = [...studioRows.filter((s) => s.id !== row.id), row];
      studioItems = [...studioItems.filter((i) => i.studio_id !== row.id), ...items];
      present(() => studioPage(row.id));
    } else if (route.kind === 'news') {
      announcementRows = [...announcementRows.filter((a) => a.id !== row.id), row];
      present(() => displayNews(row));
    }
  } catch (error) {
    if (current()) status(error.message || 'That page is not available.');
  }
}

async function openCommentRoute(number, current, present) {
  if (!validPublicNumber(number)) throw Error('That comment is not available.');
  const responses = await Promise.all(
    ['comments', 'profile_comments'].map((table) =>
      db.from(table).select('*').eq('brixvo_public_number', number).maybeSingle(),
    ),
  );
  if (!current()) return;
  const [projectComment, profileComment] = responses.map(result);
  if (Boolean(projectComment) === Boolean(profileComment)) throw Error('That comment is not available.');
  const row = projectComment || profileComment;
  const kind = projectComment ? 'project' : 'profile';
  const type = kind === 'project' ? 'project' : 'profile';
  const parentId = projectComment ? row.project_id : row.profile_id;
  let parent = await findPublicEntity(kind, { id: parentId });
  if (!current()) return;
  if (
    !parent ||
    isBlocked(row.user_id) ||
    (kind === 'project' && (parent.visibility !== 'public' || isBlocked(parent.owner_id))) ||
    (kind === 'profile' && isBlocked(parent.id))
  )
    throw Error('That comment is not available.');
  const root = row.parent_id ? await findPublicComment(type, row.parent_id) : row;
  if (!current()) return;
  if (
    !root ||
    isBlocked(root.user_id) ||
    (kind === 'project' ? root.project_id !== parentId : root.profile_id !== parentId)
  )
    throw Error('That comment is not available.');
  const setComment = () => {
    commentDestination = { number, kind, id: parentId };
    requestedComment = { type, location: parentId, id: row.id, root: root.id };
  };
  if (kind === 'project') {
    setComment();
    projects = [...projects.filter((p) => p.id !== parentId), parent];
    comments = [
      ...comments.filter((c) => c.id !== row.id && c.id !== root.id),
      root,
      ...(root.id === row.id ? [] : [row]),
    ];
    present(() => project(parentId));
  } else {
    people = [...people.filter((p) => p.id !== parentId), parent];
    await loadProfileMedia();
    if (!current()) return;
    setComment();
    present(() => creator(parentId));
    await loadProfileComments();
  }
}
async function openCurrentLocation() {
  const route = readPublicRoute();
  if (route) return openPublicRoute(route);
}
window.addEventListener('popstate', () => {
  if (!session || !me) return;
  ++directRequest;
  restoringRoute = true;
  try {
    commentDestination = null;
    closeModal();
    home();
  } finally {
    restoringRoute = false;
  }
  status('Connected · Open beta');
  openCurrentLocation();
});
