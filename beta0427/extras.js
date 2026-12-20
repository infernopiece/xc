function shareStudio() {
  const studio = studioRows.find((s) => s.id === studioOpen && !isBlocked(s.owner_id));
  if (!studio || !ready()) return;
  const url = new URL(entityAddress('studio', studio), location.origin);
  show(
    `<h2>Share studio</h2><label>Studio link<input id="studioShareUrl" class="field" readonly value="${esc(url.href)}" onclick="this.select()"></label><button class="primary" onclick="copyStudioLink()">Copy link</button><p id="studioCopyStatus" class="muted" role="status"></p>`,
  );
}
async function copyStudioLink() {
  const field = $('studioShareUrl'),
    message = $('studioCopyStatus');
  if (!field || !message) return;
  try {
    await navigator.clipboard.writeText(field.value);
    message.textContent = 'Link copied.';
  } catch {
    field.focus();
    field.select();
    message.textContent = 'Copy the selected link.';
  }
}
async function toggleNoticeRead(id) {
  const n = notices.find((row) => row.id === id && !isBlocked(row.actor_id));
  if (!n || busy || !ready()) return;
  const actor = uid(),
    epoch = messageEpoch,
    next = n.read_at ? null : new Date().toISOString();
  await task(async () => {
    noticeRequest++;
    result(
      await db
        .from('notifications')
        .update({ read_at: next })
        .eq('recipient_id', actor)
        .eq('id', id)
        .select('id')
        .single(),
    );
    if (actor !== uid() || epoch !== messageEpoch) return;
    noticeRequest++;
    const row = notices.find((r) => r.id === id);
    if (row) row.read_at = next;
    renderMessages();
    updateMessageBadge();
  });
}
function reducedMotion() {
  try {
    return localStorage.getItem('brixvoReduceMotion') === 'true';
  } catch {
    return false;
  }
}
function applyMotionPreference() {
  document.documentElement.classList.toggle('reduce-motion', reducedMotion());
}
function setMotionPreference(value) {
  try {
    localStorage.setItem('brixvoReduceMotion', String(value));
    applyMotionPreference();
  } catch {
    document.documentElement.classList.toggle('reduce-motion', value);
  }
}
applyMotionPreference();
function accountSettings() {
  showAccountSettings();
  if (admin && featuredIssue)
    $('modal')
      .querySelector('.simple-settings')
      ?.insertAdjacentHTML(
        'afterbegin',
        `<p role="status">${esc(featuredIssue)} <button class="text-action" onclick="closeModal();retryFeatured()">Retry</button></p>`,
      );
  $('modal')
    .querySelector('.simple-settings')
    ?.insertAdjacentHTML(
      'beforeend',
      `<div class="account-setting-row"><div><strong>Christmas theme</strong><small class="muted setting-caption">String lights and the Christmas logo</small></div><input type="checkbox" class="motion-toggle" aria-label="Christmas theme" ${document.documentElement.classList.contains('christmas') ? 'checked' : ''} onchange="setChristmas(this.checked)"></div><div class="account-setting-row"><div><strong>Reduce motion</strong><small class="muted setting-caption">Pause effects and hide GIF banners on this device.</small></div><input class="motion-toggle" type="checkbox" aria-label="Reduce motion" ${document.documentElement.classList.contains('reduce-motion') ? 'checked' : ''} onchange="setMotionPreference(this.checked)"></div><div class="account-setting-row"><strong>Keyboard shortcuts</strong><button class="secondary" onclick="keyboardHelp()">View</button></div><div class="account-setting-row"><strong>Licenses &amp; attribution</strong><a class="text-action" href="assets/artwork-credits.txt" target="_blank" rel="noopener noreferrer">View</a></div>`,
    );
}
function keyboardHelp() {
  show(
    '<h2>Keyboard shortcuts</h2><dl class="shortcut-list"><div><dt>Search Brixvo</dt><dd><kbd>Ctrl / ⌘</kbd> <kbd>K</kbd></dd></div><div><dt>Close dialog or menu</dt><dd><kbd>Esc</kbd></dd></div><div><dt>Move between controls</dt><dd><kbd>Tab</kbd></dd></div><div><dt>Open focused project</dt><dd><kbd>Enter</kbd></dd></div></dl><button class="secondary" onclick="accountSettings()">Back to settings</button>',
  );
}
