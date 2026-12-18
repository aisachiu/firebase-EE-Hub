import { callServer, dispatchServer } from '../shared/api.js';
import { showError } from '../shared/feedback.js';
import { escapeHtml } from '../shared/html.js';
import { bindIssueFlags, issueFlagButton, mayShowIssueFlags } from '../shared/issueFlag.js';
import { loadingLine } from '../shared/loading.js';
import { state } from '../shared/state.js';
import { requestPush } from '../router.js';
import { renderShell } from '../navigation.js';

export function loadStudentHome() {
  if (state.studentHome) return Promise.resolve(state.studentHome);
  if (!state.studentHomeRequest) {
    state.studentHomeRequest = dispatchServer('getStudentHome', []).then(function(home) {
      state.studentHome = home;
      return home;
    }).finally(function() {
      state.studentHomeRequest = null;
    });
  }
  return state.studentHomeRequest;
}

let repaintImpl = null;

export function setStudentRepaint(fn) {
  repaintImpl = fn;
}

export function paintStudentPage(home) {
  if (repaintImpl) {
    repaintImpl(home);
    return;
  }
  const main = document.getElementById('main');
  if (main) main.innerHTML = loadingLine('Loading your EE...');
}

const SECTION_PAGE = { document: 0, 'my-ee': 0, journey: 1, calendar: 2, supervisor: 3, chat: 4 };

/** Students change route. Journey, document, and supervisor open the matching My EE page. */
export function openStudentSection(section) {
  const page = Object.prototype.hasOwnProperty.call(SECTION_PAGE, section) ? SECTION_PAGE[section] : null;
  if (state.user && state.user.role !== 'student') {
    state.staffPreviewView = page === null ? section : String(page);
    if (repaintImpl && state.staffStudentHome) repaintImpl(state.staffStudentHome);
    return;
  }
  if (!requestPush()) return;
  state.studentFocus = '';
  if (page === null) {
    state.section = section;
    state.view = section;
  } else {
    state.eePage = page;
    state.section = 'my-ee';
    state.view = 'my-ee';
  }
  renderShell();
}

export function renderStudentView() {
  openStudentSection('journey');
}

export function nextIncomplete(home) {
  const byTemplate = {};
  (home.actionItems || []).forEach(function(item) {
    if (item.CreatorType === 'System') byTemplate[item.TemplateId] = item;
  });
  for (let index = 0; index < home.templates.length; index++) {
    const template = home.templates[index];
    const item = byTemplate[template.milestoneId];
    if (!item || item.Status !== 'Completed') return { template: template, item: item || null };
  }
  return null;
}

export function systemItemFor(home, milestoneId) {
  return (home.actionItems || []).filter(function(entry) {
    return entry.CreatorType === 'System' && entry.TemplateId === milestoneId;
  })[0] || null;
}

export function milestonePhaseId(template, item) {
  return (item && item.PhaseId) || (template && template.phase) || '';
}

export function milestoneTitleText(template, item) {
  return (item && item.Title) || (template && template.title) || (template && template.milestoneId) || 'Milestone';
}

export function milestoneDescriptionText(template, item) {
  if (item) return item.Description || '';
  return (template && template.description) || '';
}

export function pencilIcon() {
  return '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M11.2 1.6 14.4 4.8 5.2 14H2v-3.2zM3.1 11.9l.3 1.7 1.7.3 6.7-6.7-2-2z"/></svg>';
}

export function milestoneEditButton(home, item, title, template) {
  if (!home || !home.canUpdateMilestones) return '';
  const taskId = item && item.TaskId ? item.TaskId : '';
  const milestoneId = (template && template.milestoneId) || (item && item.TemplateId) || '';
  if (!taskId && !milestoneId) return '';
  return `<button type="button" class="icon-button" data-edit-milestone="${escapeHtml(taskId)}" data-milestone-id="${escapeHtml(milestoneId)}" aria-label="${escapeHtml('Edit ' + title)}">${pencilIcon()}</button>`;
}

export function staffStudentBar(home) {
  if (!home || !home.staffView) return '';
  const flag = mayShowIssueFlags(home) ? issueFlagButton({
    studentEmail: home.email,
    studentName: home.displayName,
    cohortId: home.cohort,
    title: home.displayName,
    label: 'Flag student',
  }) : '';
  return `<button type="button" class="link-button back" id="staff-back">← My Students</button>
    <p class="muted">${escapeHtml(home.hrm || '')}${home.studentNumber ? ' · Student Number ' + escapeHtml(home.studentNumber) : ''}${home.viewLabel ? ' · ' + escapeHtml(home.viewLabel) : ''}</p>${flag}`;
}

export function bindStaffStudentChrome() {
  const back = document.getElementById('staff-back');
  if (back) back.addEventListener('click', function() {
    if (!requestPush()) return;
    state.staffStudent = null;
    state.staffStudentHome = null;
    state.staffStudentChat = null;
    state.staffStudentId = '';
    state.notesOpen = false;
    state.staffPreviewView = '0';
    renderShell();
  });
  bindIssueFlags(document.getElementById('main'), {
    onSaved: function() {
      const home = state.staffStudentHome;
      if (!home || !home.staffView) return;
      callServer('getStaffStudentHome', home.email, home.cohort || state.cohortId, state.actingAs).then(function(fresh) {
        state.staffStudentHome = fresh;
        paintStudentPage(fresh);
      }).catch(showError);
    },
  });
}

export function renderUnreadNotices(chats) {
  const items = chats || [];
  if (!items.length) return '';
  return `<section class="notice-list" aria-label="Unread messages"><h2>Unread messages</h2><ul>${items.map(function(chat) {
    const detail = chat.displayName || '';
    const key = chat.studentEmail || '';
    return `<li><button type="button" data-open-unread="${escapeHtml(key)}" data-unread-cohort="${escapeHtml(chat.cohortId || '')}"><strong>${escapeHtml(chat.title || 'Chat')}</strong>${detail ? `<span class="muted">${escapeHtml(detail)}</span>` : ''}</button></li>`;
  }).join('')}</ul></section>`;
}

export function bindUnreadNotices(main, staff) {
  main.querySelectorAll('[data-open-unread]').forEach(function(button) {
    button.addEventListener('click', function() {
      if (!requestPush()) return;
      state.focusTicket = '';
      state.studentFocus = '';
      if (staff) {
        const email = String(button.dataset.openUnread || '').trim().toLowerCase();
        const cohort = button.dataset.unreadCohort || '';
        state.staffStudent = null;
        state.staffStudentHome = null;
        state.staffStudentChat = null;
        if (state.staffStudentId !== email) state.notesOpen = false;
        state.staffStudentId = email;
        if (cohort) state.cohortId = cohort;
        state.section = 'students';
        state.view = 'students';
        state.staffPane = 'home';
        state.staffPreviewView = '4';
        renderShell();
        return;
      }
      state.section = 'my-ee';
      state.view = 'my-ee';
      state.eePage = 4;
      renderShell();
    });
  });
}

export function formButton(home, next) {
  if (home.staffView) {
    if (!next || !next.template) return '';
    if (next.template.type === 'form') return `<button type="button" class="button secondary" data-view-response="${escapeHtml(next.template.milestoneId)}">View form</button>`;
    if (next.item && next.item.canUpdate) return '<button type="button" class="button secondary" data-go-journey>Open journey</button>';
    return '<p>Waiting on ' + escapeHtml(next.template.mOwner) + '.</p>';
  }
  if (!next || !next.item || next.template.mOwner !== 'student') return next && next.template ? '<p>Waiting on ' + escapeHtml(next.template.mOwner) + '.</p>' : '';
  if (next.template.type === 'form') {
    if (home.publishedForms && home.publishedForms[next.template.milestoneId]) {
      const closed = next.item && next.item.formOpen === false;
      return `<button type="button" class="button" data-open-form="${escapeHtml(next.template.milestoneId)}">${closed ? 'View form' : 'Open form'}</button>`;
    }
    return '<p>Your coordinator has not published this form yet.</p>';
  }
  return '<button type="button" class="button secondary" data-go-journey>Open journey</button>';
}
