let unreadOnly = false;
let noticeCategory = 'All';
let messageEpoch = 0;
let noticeRequest = 0;
let backgroundNoticePending = false;
function resetMessages() {
  messageEpoch++;
  unreadOnly = false;
  noticeCategory = 'All';
  $('messagesPage').innerHTML = '';
  updateMessageBadge();
}
function updateMessageBadge() {
  const badge = $('messageBadge');
  if (!badge) return;
  const count = notices.filter((n) => !n.read_at && !isBlocked(n.actor_id)).length;
  badge.hidden = !count;
  badge.textContent = count >= 100 ? '99+' : count;
  $('messagesButton').setAttribute('aria-label', count ? `Notifications, ${count} unread` : 'Notifications');
}
function openMessages() {
  if (!ready()) return;
  closeModal();
  mode('Messages');
  unreadOnly = false;
  noticeCategory = 'All';
  $('messagesPage').innerHTML =
    `<div class="message-heading"><h1>Notifications</h1><div class="message-tools"><button class="secondary" onclick="refreshMessages()">Refresh</button><button class="secondary" onclick="markAllMessages()">Mark all read</button></div></div><div class="message-filters"><button id="allMessages" class="chip active" onclick="filterMessages(false)">All</button><button id="unreadMessages" class="chip" onclick="filterMessages(true)">Unread</button><select class="field notice-select" aria-label="Notification category" onchange="noticeCategory=this.value;renderMessages()"><option>All</option><option>Follows</option><option>Likes</option><option>Comments & replies</option></select></div><p id="messageError" class="error" role="status"></p><div id="messageList" class="notice-list" aria-label="Activity messages"></div>`;
  renderMessages();
  refreshMessages();
}
function filterMessages(unread) {
  unreadOnly = unread;
  renderMessages();
}
function renderMessages() {
  if (currentMode !== 'Messages' || !$('messageList')) return;
  $('allMessages').classList.toggle('active', !unreadOnly);
  $('unreadMessages').classList.toggle('active', unreadOnly);
  $('allMessages').setAttribute('aria-pressed', String(!unreadOnly));
  $('unreadMessages').setAttribute('aria-pressed', String(unreadOnly));
  const rows = notices.filter(
    (n) =>
      !isBlocked(n.actor_id) &&
      (!unreadOnly || !n.read_at) &&
      (noticeCategory === 'All' ||
        (noticeCategory === 'Follows'
          ? n.kind === 'follow'
          : noticeCategory === 'Likes'
            ? n.kind === 'like'
            : n.kind.includes('comment') || n.kind.includes('reply'))),
  );
  $('messageList').innerHTML =
    rows
      .map((n) => {
        const p = person(n.actor_id),
          projectTitle = get(n.project_id)?.title;
        const action =
          n.kind === 'profile_reply' || n.kind === 'project_reply'
            ? 'replied to your comment'
            : n.kind === 'follow'
              ? 'followed you'
              : n.kind === 'like'
                ? 'liked your project'
                : n.kind === 'profile_comment'
                  ? 'commented on your profile'
                  : 'commented on your project';
        return `<div class="notice-item"><button class="notice-row ${n.read_at ? 'is-read' : ''}" onclick="readMessage('${n.id}')"><span class="creator-avatar" style="--avatar:${safeColor(p?.avatar_color, avatarColors)}">${p ? avatarMarkup(p) : '?'}</span><span class="notice-copy"><strong>${nameplateMarkup(p)}${verifiedBadge(p)}</strong> ${action}${projectTitle ? ` · ${esc(projectTitle)}` : ''}<small>${esc(n.project_comment_id || n.profile_comment_id ? commentTime(n.created_at) : new Date(n.created_at).toLocaleString())}</small></span><span class="notice-dot" aria-label="${n.read_at ? 'Read' : 'Unread'}"></span></button><div class="notice-actions"><button class="text-action notice-state" onclick="toggleNoticeRead('${n.id}')">${n.read_at ? 'Mark unread' : 'Mark read'}</button>${n.profile_comment_id || n.project_comment_id ? `<button class="notice-reply secondary" onclick="replyFromMessage('${n.id}')">Reply</button>` : ''}</div></div>`;
      })
      .join('') ||
    `<p class="notice-empty">${unreadOnly ? 'No unread notifications.' : 'No notifications.'}</p>`;
  updateMessageBadge();
}
async function refreshMessages() {
  if (!session || !me || !uid()) return;
  const epoch = messageEpoch,
    user = uid(),
    request = ++noticeRequest;
  try {
    const rows = result(
      await db
        .from('notifications')
        .select('*')
        .eq('recipient_id', user)
        .order('created_at', { ascending: false })
        .limit(100),
    );
    if (epoch !== messageEpoch || uid() !== user || request !== noticeRequest) return;
    notices = rows || [];
    if ($('messageError')) $('messageError').textContent = '';
    updateMessageBadge();
    renderMessages();
  } catch (e) {
    if (epoch === messageEpoch && uid() === user && request === noticeRequest && $('messageError'))
      $('messageError').textContent = e.message || String(e);
  }
}
async function refreshNotificationsInBackground() {
  if (document.hidden || busy || !session || !me || backgroundNoticePending) return;
  backgroundNoticePending = true;
  try {
    await refreshMessages();
  } finally {
    backgroundNoticePending = false;
  }
}
setInterval(refreshNotificationsInBackground, 15000);
window.addEventListener('focus', refreshNotificationsInBackground);
document.addEventListener('visibilitychange', refreshNotificationsInBackground);
async function readMessage(id) {
  const n = notices.find((row) => row.id === id && !isBlocked(row.actor_id));
  if (!n || busy) return;
  const epoch = messageEpoch,
    user = uid();
  await task(async () => {
    if (!n.read_at) {
      noticeRequest++;
      const now = new Date().toISOString();
      result(
        await db
          .from('notifications')
          .update({ read_at: now })
          .eq('recipient_id', user)
          .eq('id', id)
          .select('id')
          .single(),
      );
      if (epoch !== messageEpoch || uid() !== user) return;
      noticeRequest++;
      const current = notices.find((row) => row.id === id);
      if (current) current.read_at = now;
      renderMessages();
    }
    if (n.profile_comment_id || n.project_comment_id) {
      await openNoticeThread(n);
    } else if (n.kind === 'profile_comment') {
      creator(user);
      $('profileComments').scrollIntoView({ block: 'start' });
    } else if (n.project_id) await openProjectById(n.project_id);
    else if (person(n.actor_id)) creator(n.actor_id);
  });
}
async function markAllMessages() {
  if (!ready() || busy) return;
  const epoch = messageEpoch,
    user = uid();
  await task(async () => {
    noticeRequest++;
    result(
      await db
        .from('notifications')
        .update({ read_at: new Date().toISOString() })
        .eq('recipient_id', user)
        .is('read_at', null),
    );
    if (epoch === messageEpoch && uid() === user) await refreshMessages();
  });
}
