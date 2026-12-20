let commentRequest = 0;
let commentPageSize = 20;
let commentProfile = null;
let commentUser = null;

function renderProfileDiscussion() {
  const section = $('profileComments');
  const p = currentMode === 'Creator' && person(creatorId);
  if (!p || !uid()) {
    section.hidden = true;
    section.innerHTML = '';
    commentProfile = commentUser = null;
    commentRequest++;
    return;
  }
  section.hidden = false;
  if (commentProfile === p.id && commentUser === uid() && $('profileCommentList')) return;
  commentProfile = p.id;
  commentUser = uid();
  commentPageSize = 20;
  const enabled = p.profile_comments_enabled !== false;
  section.innerHTML = `<div class="profile-comment-heading"><h2>Comments</h2>${p.id === uid() ? `<button id="profileCommentToggle" class="secondary" onclick="toggleProfileComments()">${enabled ? 'Close comments' : 'Open comments'}</button>` : ''}</div><form id="profileCommentForm" ${enabled ? '' : 'hidden'} onsubmit="event.preventDefault();postProfileComment()"><textarea id="profileCommentBody" class="field" maxlength="500" rows="3" required aria-label="Write a public comment" placeholder="Write a public comment..." oninput="$('profileCommentCount').textContent=this.value.length+'/500'"></textarea><div class="profile-comment-actions"><span id="profileCommentCount" class="muted">0/500</span><button id="profileCommentPost" class="primary" type="submit">Post comment</button></div></form><p id="profileCommentClosed" class="muted" ${enabled ? 'hidden' : ''}>New comments are closed.</p><p id="profileCommentError" class="error" role="status"></p><div id="profileCommentList" aria-label="Public profile comments"><p class="muted">Loading comments…</p></div><button id="profileCommentMore" class="secondary" hidden onclick="commentPageSize+=20;loadProfileComments()">Load more</button>`;
  loadProfileComments();
}
function isCurrentCommentPage(target, user) {
  return currentMode === 'Creator' && creatorId === target && uid() === user && $('profileCommentList');
}
function profileCommentError(error) {
  const el = $('profileCommentError');
  if (el) el.textContent = error?.message || String(error);
}
async function loadProfileComments() {
  const target = creatorId,
    user = uid(),
    request = ++commentRequest;
  if (!isCurrentCommentPage(target, user)) return;
  try {
    const rows = result(
      await db
        .from('profile_comments')
        .select('*')
        .eq('profile_id', target)
        .is('parent_id', null)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(commentPageSize + 1),
    );
    if (request !== commentRequest || !isCurrentCommentPage(target, user)) return;
    const roots = rows.slice(0, commentPageSize).filter((c) => !isBlocked(c.user_id));
    if (
      requestedComment?.type === 'profile' &&
      requestedComment.location === target &&
      !roots.some((c) => c.id === requestedComment.root)
    ) {
      const root = await findPublicComment('profile', requestedComment.root);
      if (root?.profile_id === target && !isBlocked(root.user_id) && !root.parent_id) roots.unshift(root);
    }
    const replies = roots.length
      ? result(
          await db
            .from('profile_comments')
            .select('*')
            .eq('profile_id', target)
            .in(
              'parent_id',
              roots.map((c) => c.id),
            )
            .order('created_at', { ascending: true })
            .limit(500),
        )
      : [];
    if (
      requestedComment?.type === 'profile' &&
      requestedComment.location === target &&
      requestedComment.id !== requestedComment.root &&
      !replies.some((c) => c.id === requestedComment.id)
    ) {
      const reply = await findPublicComment('profile', requestedComment.id);
      if (reply?.profile_id === target && roots.some((root) => root.id === reply.parent_id))
        replies.push(reply);
    }
    if (request !== commentRequest || !isCurrentCommentPage(target, user)) return;
    const rowMarkup = (c) => {
      const p = person(c.user_id);
      const remove = c.user_id === user || target === user || admin;
      return `<article class="profile-comment-row" id="public-comment-${c.id}"><button class="creator-avatar" style="--avatar:${safeColor(p?.avatar_color, avatarColors)}" aria-label="View author" onclick="creator('${c.user_id}')">${avatarMarkup(p)}</button><div class="profile-comment-content"><div class="profile-comment-author"><button onclick="creator('${c.user_id}')">${nameplateMarkup(p)}${verifiedBadge(p)}</button><time datetime="${esc(c.created_at)}">${esc(commentTime(c.created_at))}</time></div><p>${esc(c.body)}</p><div class="profile-comment-tools">${person(target)?.profile_comments_enabled !== false ? `<button onclick="openPublicReply('profile','${c.id}')">Reply</button>` : ''}${c.user_id !== user ? `<button onclick="reportProfileComment('${c.id}')">Report</button>` : ''}${validPublicNumber(c.brixvo_public_number) ? `<button onclick="copyCommentLink(${c.brixvo_public_number})">Copy link</button>` : ''}${remove ? `<button onclick="deleteProfileComment('${c.id}')">Delete</button>` : ''}</div></div></article>`;
    };
    $('profileCommentList').innerHTML =
      roots
        .map(
          (c) =>
            `<div class="comment-thread">${rowMarkup(c)}<div class="thread-replies">${replies
              .filter((r) => r.parent_id === c.id && !isBlocked(r.user_id))
              .map(rowMarkup)
              .join('')}</div></div>`,
        )
        .join('') || '<p class="muted">No comments yet.</p>';
    if (replies.length === 500)
      $('profileCommentList').insertAdjacentHTML(
        'beforeend',
        '<p class="muted">Some older replies are not shown.</p>',
      );
    $('profileCommentMore').hidden = rows.length <= commentPageSize;
    $('profileCommentError').textContent = '';
    revealRequestedComment('profile', target);
  } catch (error) {
    if (request === commentRequest && isCurrentCommentPage(target, user)) {
      $('profileCommentList').textContent = '';
      profileCommentError(error);
    }
  }
}
async function postProfileComment() {
  if (!ready() || busy || currentMode !== 'Creator') return;
  const target = creatorId,
    user = uid(),
    input = $('profileCommentBody'),
    body = input.value.trim();
  if (!body || body.length > 500) return;
  const button = $('profileCommentPost');
  button.disabled = true;
  busy = true;
  try {
    result(await db.rpc('brixvo_post_profile_comment', { target, content: body, actor_profile: user }));
    if (isCurrentCommentPage(target, user)) {
      input.value = '';
      $('profileCommentCount').textContent = '0/500';
      await loadProfileComments();
    }
  } catch (error) {
    if (isCurrentCommentPage(target, user)) profileCommentError(error);
  } finally {
    busy = false;
    button.disabled = false;
  }
}
async function toggleProfileComments() {
  if (!ready() || busy || creatorId !== uid()) return;
  const p = person(creatorId),
    target = p.id,
    user = uid();
  const enabled = p.profile_comments_enabled === false;
  busy = true;
  try {
    result(await db.rpc('brixvo_set_profile_comments', { enabled, actor_profile: user }));
    p.profile_comments_enabled = enabled;
    if (isCurrentCommentPage(target, user)) {
      $('profileCommentForm').hidden = !enabled;
      $('profileCommentClosed').hidden = enabled;
      $('profileCommentToggle').textContent = enabled ? 'Close comments' : 'Open comments';
      $('profileCommentError').textContent = '';
    }
  } catch (error) {
    if (isCurrentCommentPage(target, user)) profileCommentError(error);
  } finally {
    busy = false;
  }
}
function deleteProfileComment(id) {
  if (!ready() || !confirm('Delete this public comment? Deleting a thread starter also removes its replies.'))
    return;
  const target = creatorId,
    user = uid();
  task(async () => {
    if (admin)
      result(await db.rpc('brixvo_admin_delete_profile_comment', { actor_profile: user, target: id }));
    else result(await db.from('profile_comments').delete().eq('id', id).select('id').single());
    if (isCurrentCommentPage(target, user)) await loadProfileComments();
  });
}
function reportProfileComment(id) {
  if (!ready()) return;
  show(
    `<h2>Report comment</h2><p class="muted">Reports are sent to moderators. Do not include personal information.</p><form onsubmit="event.preventDefault();sendProfileCommentReport('${id}')"><label for="profileReportReason">Reason</label><textarea id="profileReportReason" class="field" maxlength="500" required></textarea><button class="primary">Submit report</button></form>`,
  );
}
function sendProfileCommentReport(id) {
  task(async () => {
    const explanation = $('profileReportReason').value.trim();
    if (!explanation) throw Error('Enter a reason.');
    result(await db.rpc('brixvo_report_profile_comment', { target: id, explanation, actor_profile: uid() }));
    show('<h2>Report submitted</h2><p>Thank you. A moderator can review your report.</p>');
  });
}
