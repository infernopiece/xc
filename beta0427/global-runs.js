let runsPlayer = null;
let inspectingRuns = null;
const globalRunEligibility = new Map();

async function projectManifest(buffer) {
  const view = new DataView(buffer),
    bytes = new Uint8Array(buffer);
  if (bytes.length < 22) return null;
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50 && i + 22 + view.getUint16(i + 20, true) === bytes.length) {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  const entries = view.getUint16(end + 10, true);
  let pos = view.getUint32(end + 16, true);
  for (let n = 0; n < entries && pos + 46 <= end; n++) {
    if (view.getUint32(pos, true) !== 0x02014b50) return null;
    const method = view.getUint16(pos + 10, true),
      packed = view.getUint32(pos + 20, true),
      size = view.getUint32(pos + 24, true),
      names = view.getUint16(pos + 28, true),
      extra = view.getUint16(pos + 30, true),
      comment = view.getUint16(pos + 32, true),
      local = view.getUint32(pos + 42, true);
    if (pos + 46 + names + extra + comment > end) return null;
    const name = new TextDecoder().decode(bytes.subarray(pos + 46, pos + 46 + names));
    if (name === 'project.json') {
      if (
        size > 2 * 1024 * 1024 ||
        local + 30 > bytes.length ||
        view.getUint32(local, true) !== 0x04034b50 ||
        view.getUint16(pos + 8, true) & 1
      )
        return null;
      const offset = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      if (offset + packed > bytes.length) return null;
      let jsonBytes = bytes.subarray(offset, offset + packed);
      if (method === 8) {
        const reader = new Blob([jsonBytes])
          .stream()
          .pipeThrough(new DecompressionStream('deflate-raw'))
          .getReader();
        const parts = [];
        let length = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          length += value.length;
          if (length > 2 * 1024 * 1024) {
            await reader.cancel();
            return null;
          }
          parts.push(value);
        }
        jsonBytes = new Uint8Array(await new Blob(parts).arrayBuffer());
      } else if (method !== 0) return null;
      if (jsonBytes.length !== size) return null;
      return JSON.parse(new TextDecoder().decode(jsonBytes));
    }
    pos += 46 + names + extra + comment;
  }
  return null;
}
function supportsGlobalRuns(project) {
  if (!Array.isArray(project?.targets) || !project.targets.every((t) => t && typeof t === 'object'))
    return false;
  const stage = project.targets.find((t) => t.isStage);
  if (stage?.variables?.brixvoRuns?.[0] !== 'Runs' || project.extensions?.length) return false;
  const changes = project.targets
    .flatMap((t) => Object.values(t.blocks || {}))
    .filter(
      (b) =>
        b?.fields?.VARIABLE?.[1] === 'brixvoRuns' &&
        ['data_changevariableby', 'data_setvariableto'].includes(b.opcode),
    );
  return (
    changes.length === 1 &&
    changes[0].opcode === 'data_changevariableby' &&
    Number(changes[0].inputs?.VALUE?.[1]?.[1]) === 1
  );
}
function runsCurrent(state) {
  return (
    state === runsPlayer &&
    state.area.isConnected &&
    $('playarea') === state.area &&
    activeId === state.id &&
    uid() === state.actor &&
    authId() === state.account
  );
}
function disposeRuns() {
  if (!runsPlayer) return;
  clearInterval(runsPlayer.poll);
  clearTimeout(runsPlayer.timeout);
  runsPlayer = null;
}
function runsSend(state, message, transfer = []) {
  state.frame.contentWindow?.postMessage(message, '*', transfer);
}
function runsFlag(state, disabled) {
  const flag = state.area.closest('.project-stage')?.querySelector('.project-flag');
  if (flag) flag.disabled = disabled;
}
function runsError(state, message) {
  if (!runsCurrent(state)) return;
  runsSend(state, { type: 'error', message });
  runsFlag(state, false);
}
async function requestRuns(state, increment) {
  const total = result(
    await db.rpc('brixvo_project_runs', {
      target_project: state.id,
      actor_profile: state.actor,
      increment_run: increment,
    }),
  );
  const value = statNumber(total);
  if (value === null) throw Error('Invalid run count.');
  return value;
}
async function startGlobalRun(state) {
  if (!runsCurrent(state) || !state.ready || state.pending) return;
  state.pending = true;
  runsFlag(state, true);
  try {
    const total = await requestRuns(state, true);
    if (!runsCurrent(state)) return;
    state.total = Math.max(state.total, total);
    runsSend(state, { type: 'run', total: state.total });
    state.started = true;
    recordRecentPlay(state.id);
  } catch (e) {
    runsError(state, e?.message || 'Could not save this run.');
  } finally {
    state.pending = false;
    if (runsCurrent(state)) runsFlag(state, false);
  }
}
async function syncGlobalRuns(state) {
  if (!runsCurrent(state)) {
    if (state === runsPlayer) disposeRuns();
    return;
  }
  if (!state.started || state.pending || state.polling || document.hidden) return;
  state.polling = true;
  try {
    const value = await requestRuns(state, false);
    if (runsCurrent(state) && !state.pending && value >= state.total) {
      state.total = value;
      runsSend(state, { type: 'sync', total: value });
    }
  } catch (e) {
    console.warn('Could not sync Runs', e);
  } finally {
    state.polling = false;
  }
}
function mountRuns(id, area, buffer) {
  disposeRuns();
  const frame = document.createElement('iframe');
  frame.title = 'Brixvo project player';
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.allow = 'autoplay; fullscreen';
  frame.referrerPolicy = 'no-referrer';
  const state = {
    id,
    area,
    frame,
    buffer,
    actor: uid(),
    account: authId(),
    ready: false,
    pending: false,
    started: false,
    total: 0,
  };
  runsPlayer = state;
  area.closest('.project-stage')?.classList.add('player-loaded', 'global-runs-player');
  runsFlag(state, true);
  frame.src = 'runs-player.html?v=beta0427';
  area.replaceChildren(frame);
  state.timeout = setTimeout(() => {
    if (runsCurrent(state) && !state.ready) {
      disposeRuns();
      area.closest('.project-stage')?.classList.remove('player-loaded', 'global-runs-player');
      area.innerHTML =
        art(get(id)) +
        `<button class="project-start" onclick="play('${id}')" aria-label="Retry project">${projectIcon('flag')}</button>`;
      runsFlag(state, false);
      err(Error('Could not load the global Runs player. Try again.'));
    }
  }, 30000);
}
window.addEventListener('message', (event) => {
  const state = runsPlayer;
  if (!state || !runsCurrent(state) || event.source !== state.frame.contentWindow || event.origin !== 'null')
    return;
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'boot' && state.buffer) {
    const buffer = state.buffer;
    state.buffer = null;
    runsSend(state, { type: 'init', buffer }, [buffer]);
  } else if (data.type === 'ready' && !state.ready) {
    clearTimeout(state.timeout);
    state.ready = true;
    startGlobalRun(state);
    state.poll = setInterval(() => syncGlobalRuns(state), 5000);
  } else if (data.type === 'failed' && !state.ready) {
    clearTimeout(state.timeout);
    disposeRuns();
    state.area.closest('.project-stage')?.classList.remove('player-loaded', 'global-runs-player');
    state.area.innerHTML =
      art(get(state.id)) +
      `<button class="project-start" onclick="play('${state.id}')" aria-label="Retry project">${projectIcon('flag')}</button>`;
    runsFlag(state, false);
    err(Error('Global Runs player could not load. Please retry.'));
  }
});
async function play(id) {
  const area = $('playarea'),
    p = get(id);
  if (!area || !p || activeId !== id) return;
  if (runsPlayer && runsCurrent(runsPlayer)) {
    startGlobalRun(runsPlayer);
    return;
  }
  const existing = area.querySelector('iframe');
  if (existing) {
    existing.src = existing.src;
    recordRecentPlay(id);
    return;
  }
  if (inspectingRuns?.area === area || playerLoads.has(area)) return;
  if (globalRunEligibility.get(p.file_path) === false) {
    embeddedPlay(id);
    return;
  }
  const token = { area };
  inspectingRuns = token;
  const actor = uid(),
    account = authId();
  const current = () =>
    inspectingRuns === token &&
    area.isConnected &&
    $('playarea') === area &&
    activeId === id &&
    actor === uid() &&
    account === authId();
  const flag = area.closest('.project-stage')?.querySelector('.project-flag');
  if (flag) flag.disabled = true;
  try {
    const file = result(await db.storage.from(bucket).download(p.file_path));
    if (!current()) return;
    const buffer = await file.arrayBuffer();
    let manifest = null;
    try {
      manifest = await projectManifest(buffer);
    } catch (e) {
      console.warn('Could not inspect project for global Runs', e);
    }
    if (!current()) return;
    if (supportsGlobalRuns(manifest)) {
      mountRuns(id, area, buffer);
      return;
    }
    if (manifest) {
      globalRunEligibility.set(p.file_path, false);
      if (globalRunEligibility.size > 64)
        globalRunEligibility.delete(globalRunEligibility.keys().next().value);
    }
    embeddedPlay(id);
  } catch (e) {
    if (current()) {
      err(e);
      if (flag) flag.disabled = false;
    }
  } finally {
    if (inspectingRuns === token) {
      inspectingRuns = null;
      if (!runsPlayer || runsPlayer.area !== area) {
        if (flag) flag.disabled = false;
      }
    }
  }
}
