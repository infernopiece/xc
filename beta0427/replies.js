const commentClock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
function commentTime(value) {
  const stamp = new Date(value);
  return Number.isNaN(stamp.getTime()) ? '' : commentClock.format(stamp);
}
let requestedComment = null;
const publicCommentTable = (type) => (type === 'profile' ? 'profile_comments' : 'comments');
async function findPublicComment(type, id) {
  return result(await db.from(publicCommentTable(type)).select('*').eq('id', id).maybeSingle());
}
function projectThreads(id) {
  const p = get(id),
    rows = comments.filter((c) => c.project_id === id && !isBlocked(c.user_id));
  const markup = (c) =>
    `<article class="profile-comment-row" id="public-comment-${c.id}"><button class="creator-avatar" style="--avatar:${safeColor(person(c.user_id)?.avatar_color, avatarColors)}" onclick="creator('${c.user_id}')" aria-label="View author">${avatarMarkup(person(c.user_id))}</button><div class="profile-comment-content"><div class="profile-comment-author"><button onclick="creator('${c.user_id}')">@${esc(person(c.user_id)?.username || 'Creator')}${verifiedBadge(person(c.user_id))}</button><time>${esc(commentTime(c.created_at))}</time></div><p>${esc(c.body)}</p><div class="profile-comment-tools"><button onclick="openPublicReply('project','${c.id}')">Reply</button><button onclick="report('${c.id}','comment')">Report</button>${p.visibility === 'public' && validPublicNumber(c.brixvo_public_number) ? `<button onclick="copyCommentLink(${c.brixvo_public_number})">Copy link</button>` : ''}${c.user_id === uid() || p.owner_id === uid() ? `<button onclick="deleteComment('${c.id}','${id}')">Delete</button>` : ''}</div></div></article>`;
  return (
    rows
      .filter((c) => !c.parent_id)
      .map(
        (c) =>
          `<div class="comment-thread">${markup(c)}<div class="thread-replies">${rows
            .filter((r) => r.parent_id === c.id)

            .map(markup)
            .join('')}</div></div>`,
      )
      .join('') || '<p class="muted">No comments yet.</p>'
  );
}
function openPublicReply(type, id) {
  if (!ready()) return;
  const anchor = $('public-comment-' + id);
  if (!anchor || isBlocked(type === 'profile' ? creatorId : get(activeId)?.owner_id)) return;
  if (type === 'profile' && person(creatorId)?.profile_comments_enabled === false) return;
  const prior = document.querySelector('.inline-reply');
  if (prior?.dataset.anchor === anchor.id) {
    prior.querySelector('textarea').focus();
    return;
  }
  if (
    prior &&
    (prior.dataset.sending ||
      (prior.querySelector('textarea').value && !confirm('Discard your draft reply?')))
  )
    return;
  prior?.remove();
  const form = document.createElement('form');
  form.className = 'inline-reply';
  form.dataset.anchor = anchor.id;
  form.innerHTML = `<span class="creator-avatar" style="--avatar:${safeColor(me.avatar_color, avatarColors)}">${avatarMarkup(me)}</span>
 <div><textarea class="field" aria-label="Write a reply" placeholder="Write a reply…" maxlength="500" rows="3" required></textarea>
 <div class="reply-actions"><output class="muted">500 left</output><button type="button" class="text-action">Cancel</button><button class="primary" disabled>Reply</button></div>
 <div role="alert" class="error"></div></div>`;
  anchor.after(form);
  const field = form.querySelector('textarea'),
    [cancel, submit] = form.querySelectorAll('button'),
    actor = uid();
  cancel.onclick = () => {
    form.remove();
    anchor.querySelector('.profile-comment-tools button')?.focus();
  };
  field.oninput = () => {
    form.querySelector('output').textContent = 500 - field.value.length + ' left';
    submit.disabled = !field.value.trim();
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (actor !== uid() || submit.disabled || !field.value.trim()) return;
    submit.disabled = cancel.disabled = field.disabled = true;
    form.dataset.sending = 'true';
    try {
      const row = await findPublicComment(type, id);
      if (actor !== uid() || !form.isConnected) return;
      if (!row || isBlocked(row.user_id)) throw Error('Comment unavailable.');
      const newId = result(
        await db.rpc('brixvo_reply_public_comment', {
          comment_type: type,
          reply_target: id,
          content: field.value.trim(),
          actor_profile: actor,
        }),
      );
      if (actor !== uid() || !form.isConnected) return;
      form.remove();
      requestedComment = {
        type,
        location: row.profile_id || row.project_id,
        id: newId,
        root: row.parent_id || id,
      };
      if (type === 'profile') await loadProfileComments();
      else await loadProjectThreads(row.project_id);
    } catch (error) {
      delete form.dataset.sending;
      submit.disabled = cancel.disabled = field.disabled = false;
      form.querySelector('[role=alert]').textContent = error.message || 'Could not send your reply.';
      field.focus();
    }
  };
  field.focus();
}
async function replyFromMessage(id) {
  const notice = notices.find((x) => x.id === id);
  if (!notice) return;
  try {
    await openNoticeThread(notice, true);
  } catch (error) {
    err(error);
  }
}
async function openNoticeThread(n, reply = false) {
  const type = n.profile_comment_id ? 'profile' : 'project',
    id = n.profile_comment_id || n.project_comment_id;
  const user = uid(),
    row = await findPublicComment(type, id);
  if (uid() !== user) return;
  if (!row || isBlocked(row.user_id)) throw Error('This comment is no longer available.');
  requestedComment = {
    type,
    location: type === 'profile' ? row.profile_id : row.project_id,
    id,
    root: row.parent_id || row.id,
  };
  if (type === 'profile') {
    creator(row.profile_id);
    await loadProfileComments();
  } else {
    await fetchReferencedProjects([row.project_id], currentScope());
    if (user !== uid()) return;
    project(row.project_id);
    await loadProjectThreads(row.project_id);
  }
  if (reply && user === uid()) openPublicReply(type, id);
}
function revealRequestedComment(type, location) {
  if (requestedComment?.type !== type || requestedComment.location !== location) return;
  const el = $('public-comment-' + requestedComment.id) || $('public-comment-' + requestedComment.root);
  requestedComment = null;
  if (el) {
    el.classList.add('comment-highlight');
    el.scrollIntoView({ block: 'center', behavior: 'auto' });
  } else if (type === 'profile') $('profileComments').scrollIntoView({ block: 'start' });
}
