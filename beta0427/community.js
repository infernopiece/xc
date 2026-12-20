let drafts = [],
  notices = [],
  admin = false,
  creationAccess = false;
async function loadAccountData() {
  const actor = uid(),
    account = authId();
  if (!session) return;
  const results = await Promise.allSettled([
    db.from('drafts').select('*').eq('owner_id', uid()).order('updated_at', { ascending: false }),
    db
      .from('notifications')
      .select('*')
      .eq('recipient_id', uid())
      .order('created_at', { ascending: false })
      .limit(100),
    db.rpc('brixvo_profile_admin_allowed', { p_profile: uid() }),
    db.rpc('brixvo_creation_allowed', { profile: uid() }),
  ]);
  if (actor !== uid() || account !== authId()) return;
  noticeRequest++;
  const r = results.map((row) => (row.status === 'fulfilled' ? row.value : { error: true }));
  if (r.some((x) => x.error)) partialData.push('account tools');
  drafts = r[0].data || [];
  notices = r[1].data || [];
  admin = !r[2].error && r[2].data === true;
  creationAccess = !r[3].error && r[3].data === true;
}
function renderDrafts() {
  let el = $('draftsPanel');
  if (!el) return;
  el.hidden = currentMode !== 'My projects' || !me;
  el.innerHTML =
    '<div class="section"><h2>Private drafts</h2>' +
    (creationAccess ? '<button class="primary" onclick="draftForm()">New draft</button>' : '') +
    '</div>' +
    (drafts
      .map(
        (d) =>
          `<div class="draftrow"><div><strong>${esc(d.title)}</strong><div class="muted">${d.published_id ? 'Shared copy exists' : d.file_path ? 'Saved to cloud' : 'No project file yet'}</div></div><button class="secondary" onclick="draftForm('${d.id}')">Edit</button><button class="secondary" onclick="publishDraft('${d.id}')" ${d.file_path ? '' : 'disabled'}>${d.published_id ? 'Update shared project' : 'Share project'}</button><button class="danger" onclick="deleteDraft('${d.id}')">Delete</button></div>`,
      )
      .join('') || '<p class="muted">No drafts yet.</p>');
}
function baseDraftForm(id) {
  if (!ready()) return;
  let d = drafts.find((x) => x.id === id);
  show(
    `<h2>${d ? 'Edit draft' : 'New private draft'}</h2><p class="muted">Save your draft privately. Export your project as an SB3 file to upload changes.</p><div class="actions"><button class="secondary" onclick="launchDraft('${d?.id || ''}')">Open TurboWarp editor ↗</button></div><form onsubmit="event.preventDefault();saveDraft('${d?.id || ''}')"><label>Title<input class="field" id="dt" required maxlength="80" value="${esc(d?.title || 'Untitled project')}"></label><label>Category<select class="field" id="dc">${categories.map((c) => `<option ${d?.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label><label>Description<textarea class="field" id="dd" maxlength="2000">${esc(d?.description)}</textarea></label><label>Project file<input class="field" type="file" id="df" accept=".sb3"></label><button class="primary">Save private draft</button></form>`,
  );
}
async function launchDraft(id) {
  let d = drafts.find((x) => x.id === id);
  let w = window.open('about:blank', '_blank');
  if (!w) return err(Error('Allow popups to open the editor.'));
  w.opener = null;
  try {
    let url = d?.file_path
      ? result(await db.storage.from(bucket).createSignedUrl(d.file_path, 300)).signedUrl
      : null;
    w.location.href = url ? twUrl('/editor', url) : 'https://turbowarp.org/editor';
  } catch (e) {
    w.close();
    err(e);
  }
}
function baseSaveDraft(id) {
  task(async () => {
    const actor = uid(),
      d = drafts.find((x) => x.id === id && x.owner_id === actor),
      file = $('df').files[0],
      title = $('dt').value.trim(),
      description = $('dd').value,
      category = $('dc').value;
    if (id && !d) throw Error('Draft not found.');
    if (!title || !categories.includes(category)) throw Error('Enter a title and category.');
    const path = file ? await uploadProjectFile(file, actor, true) : d?.file_path || null;
    if (uid() !== actor) throw Error('Profile changed.');
    const values = { title, description, category, file_path: path };
    result(
      await (
        d
          ? db.from('drafts').update(values).eq('id', id).eq('owner_id', actor)
          : db.from('drafts').insert({ ...values, owner_id: actor })
      )
        .select('id')
        .single(),
    );
    forgetDraftRecovery(id);
    if (file && d?.file_path && d.file_path !== path) {
      const removed = await db.storage.from(bucket).remove([d.file_path]);
      if (removed.error) console.warn('Draft file cleanup failed', removed.error);
    }
    closeModal();
    await refreshData();
    profile();
  });
}
function basePublishDraft(id) {
  if (!ready() || busy) return;
  const d = drafts.find((x) => x.id === id && x.owner_id === uid());
  if (!d?.file_path) return err(Error('Upload an SB3 file to this draft first.'));
  if (
    !confirm(
      d.published_id ? 'Update the shared copy of this project?' : 'Share this project with beta members?',
    )
  )
    return;
  task(async () => {
    const file = result(await db.storage.from(bucket).download(d.file_path));
    const path = await uploadProjectFile(new File([file], 'project.sb3'), uid());
    const response = await db.rpc('brixvo_publish_draft', {
      draft_id: id,
      actor_profile: uid(),
      published_path: path,
    });
    if (response.error) throw Error('Publishing was not confirmed: ' + response.error.message);
    const { project: saved } = response.data;
    // Earlier shared files are retained for version history.
    await openPublished(saved);
  });
}
function deleteDraft(id) {
  if (!confirm('Delete private draft? Published copies will remain.')) return;
  task(async () => {
    let d = drafts.find((x) => x.id === id);
    result(await db.from('drafts').delete().eq('id', id));
    if (d?.file_path) await db.storage.from(bucket).remove([d.file_path]);
    await refreshData();
  });
}
