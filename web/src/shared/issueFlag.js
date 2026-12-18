import { callServer } from './api.js';
import { showError, showSuccess } from './feedback.js';
import { escapeHtml } from './html.js';
import { state } from './state.js';

export const ISSUE_REASONS = [
  ['missed-milestone', 'Missed milestone'],
  ['extra-work', 'Extra work required'],
  ['falling-behind', 'Falling massively behind'],
  ['other', 'Other'],
];

export function issueReasonLabel(reason) {
  const match = ISSUE_REASONS.filter(function(option) { return option[0] === reason; })[0];
  return match ? match[1] : '';
}

export function mayShowIssueFlags(home) {
  return !!(home && home.staffView && home.canFlagIssues);
}

export function issueFlagButton(options) {
  const detail = options || {};
  const student = String(detail.studentEmail || '').trim().toLowerCase();
  if (!student) return '';
  const label = detail.label || 'Flag';
  return `<button type="button" class="issue-flag" data-flag-issue data-flag-student="${escapeHtml(student)}" data-flag-name="${escapeHtml(detail.studentName || '')}" data-flag-task="${escapeHtml(detail.taskId || '')}" data-flag-milestone="${escapeHtml(detail.milestoneId || '')}" data-flag-cohort="${escapeHtml(detail.cohortId || '')}" data-flag-title="${escapeHtml(detail.title || '')}">${escapeHtml(label)}</button>`;
}

function closeIssueFlagDialog() {
  const dialog = document.getElementById('form-dialog');
  if (!dialog) return;
  dialog.hidden = true;
  dialog.innerHTML = '';
}

function reasonOptions(selected) {
  return '<option value="">Choose a reason</option>' + ISSUE_REASONS.map(function(option) {
    return `<option value="${escapeHtml(option[0])}"${option[0] === selected ? ' selected' : ''}>${escapeHtml(option[1])}</option>`;
  }).join('');
}

export function openIssueFlagDialog(detail) {
  const dialog = document.getElementById('form-dialog');
  if (!dialog) return;
  const flag = detail || {};
  const students = flag.students || [];
  const fixedStudent = String(flag.studentEmail || '').trim().toLowerCase();
  const studentField = fixedStudent
    ? `<p><strong>${escapeHtml(flag.studentName || fixedStudent)}</strong></p>`
    : `<div class="field"><label for="issue-flag-student">Student</label><select id="issue-flag-student" required>${students.map(function(student) {
      return `<option value="${escapeHtml(student.email)}">${escapeHtml(student.displayName || student.email)}</option>`;
    }).join('')}</select></div>`;
  const about = flag.title ? `<p class="muted">About ${escapeHtml(flag.title)}</p>` : '';
  dialog.hidden = false;
  dialog.innerHTML = `<div class="form-panel" role="dialog" aria-modal="true" aria-labelledby="issue-flag-title"><div class="toolbar"><h2 id="issue-flag-title">Flag student</h2><button type="button" class="button secondary" id="issue-flag-close">Close</button></div>${about}${studentField}<div class="field"><label for="issue-flag-reason">Reason</label><select id="issue-flag-reason">${reasonOptions(flag.reason || '')}</select></div><div class="field"><label for="issue-flag-note">Note</label><textarea id="issue-flag-note" maxlength="2000" required placeholder="What should the coordinator know?"></textarea></div><p class="notice error" id="issue-flag-error" hidden></p><div class="toolbar"><button type="button" class="button" id="issue-flag-save">Flag</button></div></div>`;
  document.getElementById('issue-flag-close').addEventListener('click', closeIssueFlagDialog);
  document.getElementById('issue-flag-save').addEventListener('click', function() {
    const error = document.getElementById('issue-flag-error');
    const note = document.getElementById('issue-flag-note').value.trim();
    const reason = document.getElementById('issue-flag-reason').value;
    const picker = document.getElementById('issue-flag-student');
    const studentEmail = fixedStudent || (picker ? picker.value : '');
    if (!studentEmail) {
      error.hidden = false;
      error.textContent = 'Choose a student.';
      return;
    }
    if (!note) {
      error.hidden = false;
      error.textContent = 'Write a note for this flag.';
      return;
    }
    error.hidden = true;
    const button = document.getElementById('issue-flag-save');
    button.disabled = true;
    callServer('flagStudentIssue', flag.cohortId || state.cohortId || '', studentEmail, flag.taskId || '', flag.milestoneId || '', note, state.actingAs, reason).then(function() {
      closeIssueFlagDialog();
      showSuccess('Student flagged.');
      if (flag.onSaved) flag.onSaved();
    }).catch(function(saveError) {
      button.disabled = false;
      error.hidden = false;
      error.textContent = saveError && saveError.message ? saveError.message : String(saveError);
      showError(saveError);
    });
  });
  const note = document.getElementById('issue-flag-note');
  if (note) note.focus();
}

export function bindIssueFlags(root, context) {
  if (!root || !root.querySelectorAll) return;
  const defaults = context || {};
  root.querySelectorAll('[data-flag-issue]').forEach(function(button) {
    if (button.dataset.flagBound === 'true') return;
    button.dataset.flagBound = 'true';
    button.addEventListener('click', function(event) {
      event.preventDefault();
      event.stopPropagation();
      const group = button.closest('[data-management-group]');
      openIssueFlagDialog({
        studentEmail: button.dataset.flagStudent || defaults.studentEmail || '',
        studentName: button.dataset.flagName || defaults.studentName || '',
        cohortId: button.dataset.flagCohort || defaults.cohortId || state.cohortId || '',
        taskId: button.dataset.flagTask || '',
        milestoneId: button.dataset.flagMilestone || (group ? group.dataset.managementGroup : '') || defaults.milestoneId || '',
        title: button.dataset.flagTitle || '',
        onSaved: defaults.onSaved,
      });
    });
  });
}
