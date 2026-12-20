let creationRequest = 0;
async function creationAllowed() {
  if (!session || !uid()) return false;
  const account = authId(),
    profile = uid();
  const r = await db.rpc('brixvo_creation_allowed', { profile });
  return !r.error && r.data === true && account === authId() && profile === uid();
}
async function create(id) {
  if (!ready()) return;
  if (id) {
    if (await creationAllowed()) baseUploadForm(id);
    else err(Error('Project creation is not available yet.'));
    return;
  }
  closeModal();
  mode('Create');
  const request = creationRequest;
  $('createPage').innerHTML =
    `<div class="create-landing"><div class="create-symbol" aria-hidden="true"><img src="assets/logo.png" alt=""></div><div class="create-copy"><h1>Create projects</h1><p>Build a game or animation in TurboWarp. Choose File → Save to your computer to keep your .sb3 file. During beta, only the official Brixvo profile can publish here.</p></div><div id="creationActions"><a class="primary editor-link" href="https://turbowarp.org/editor" target="_blank" rel="noopener noreferrer">Open TurboWarp ↗</a><button class="secondary" onclick="explore()">Explore projects</button></div></div>`;
  const allowed = await creationAllowed();
  if (request !== creationRequest || currentMode !== 'Create') return;
  if (allowed) {
    $('createPage').querySelector('.create-copy p').textContent =
      'Upload a Scratch project or save a private draft.';
    $('creationActions').innerHTML =
      '<div class="create-owner-tools"><span>Project tools</span><div><button class="primary" onclick="openOwnerUpload()">Upload project</button><button class="secondary" onclick="draftForm()">New private draft</button></div></div>';
  }
}
async function openOwnerUpload() {
  if (await creationAllowed()) baseUploadForm();
}
async function draftForm(id) {
  if (await creationAllowed()) {
    baseDraftForm(id);
    if ($('dt')) attachDraftRecovery(id);
  } else create();
}
async function saveProject(id) {
  if (await creationAllowed()) baseSaveProject(id);
  else err(Error('Project creation is not available yet.'));
}
async function saveDraft(id) {
  if (await creationAllowed()) baseSaveDraft(id);
  else err(Error('Project creation is not available yet.'));
}
async function publishDraft(id) {
  if (await creationAllowed()) basePublishDraft(id);
  else err(Error('Project creation is not available yet.'));
}
