import { callServer } from '../shared/api.js';
import { showError, showSuccess } from '../shared/feedback.js';
import { escapeHtml } from '../shared/html.js';
import { issueReasonLabel, openIssueFlagDialog } from '../shared/issueFlag.js';
import { loadingLine } from '../shared/loading.js';
import { advanceScene, sameScene } from '../shared/scene.js';
import { state } from '../shared/state.js';
import { openStaffStudent } from './students.js';

let issueFilter = 'active';

export function issueStatusLabel(issue) {
  return issue && issue.active ? 'Active' : 'Resolved';
}

export function visibleIssues(issues, filter) {
  const mode = filter || 'active';
  return (issues || []).filter(function(issue) {
    if (mode === 'resolved') return !issue.active;
    if (mode === 'all') return true;
    return !!issue.active;
  });
}

function whenLabel(value) {
  return String(value || '').replace('T', ' ').replace(/\.\d+Z$/, ' UTC').slice(0, 16);
}

function issueContext(issue) {
  const bits = [];
  if (issue.reason) bits.push(issueReasonLabel(issue.reason));
  if (issue.milestoneTitle || issue.milestoneId) bits.push(issue.milestoneTitle || issue.milestoneId);
  if (issue.taskStatus) bits.push('Task ' + issue.taskStatus);
  if (!issue.taskId && !issue.milestoneId) bits.push('Student flag');
  return bits.filter(Boolean).join(' · ');
}

export function issuesListHtml(desk, filter) {
  const issues = visibleIssues(desk && desk.issues, filter);
  if (!issues.length) return '<div class="empty">No flagged issues in this view.</div>';
  const canPrioritize = !!(desk && desk.canPrioritize);
  return issues.map(function(issue, index) {
    const priority = canPrioritize
      ? `<div class="issue-order"><span class="issue-priority">${issue.priority ? '#' + escapeHtml(issue.priority) : 'Unordered'}</span><button type="button" class="button secondary" data-issue-up="${escapeHtml(issue.issueId)}"${index === 0 ? ' disabled' : ''}>Up</button><button type="button" class="button secondary" data-issue-down="${escapeHtml(issue.issueId)}"${index === issues.length - 1 ? ' disabled' : ''}>Down</button></div>`
      : '';
    return `<article class="issue-card${issue.active ? '' : ' is-resolved'}" data-issue="${escapeHtml(issue.issueId)}">
      <header><div><button type="button" class="link-button" data-open-student="${escapeHtml(issue.studentId)}">${escapeHtml(issue.studentName || issue.studentId)}</button><p class="muted">${escapeHtml(issueContext(issue))}</p></div><span class="chip ${issue.active ? 'bad' : 'ok'}">${issueStatusLabel(issue)}</span>${priority}</header>
      <p class="issue-note">${escapeHtml(issue.flagNote || '')}</p>
      <p class="note-meta">Flagged by ${escapeHtml(issue.flaggedByName || issue.flaggedBy || 'Staff')} (${escapeHtml(issue.flaggedByRole || 'staff')})${issue.flaggedAt ? ' · ' + escapeHtml(whenLabel(issue.flaggedAt)) : ''}</p>
      <div class="field"><label for="issue-resolution-${escapeHtml(issue.issueId)}">Resolution note</label><textarea id="issue-resolution-${escapeHtml(issue.issueId)}" data-resolution maxlength="2000">${escapeHtml(issue.resolutionNote || '')}</textarea></div>
      <div class="issue-save"><div class="field"><label for="issue-status-${escapeHtml(issue.issueId)}">Status</label><select id="issue-status-${escapeHtml(issue.issueId)}" data-issue-status><option value="open"${issue.active ? ' selected' : ''}>Active</option><option value="resolved"${issue.active ? '' : ' selected'}>Resolved</option></select></div><button type="button" class="button" data-save-issue="${escapeHtml(issue.issueId)}">Save</button></div>
      ${issue.resolutionBy ? `<p class="note-meta">Resolution note by ${escapeHtml(issue.resolutionBy)}${issue.resolutionAt ? ' · ' + escapeHtml(whenLabel(issue.resolutionAt)) : ''}</p>` : ''}
    </article>`;
  }).join('');
}

function pageIntro(desk) {
  if (desk && desk.viewAs === 'coordinator') return 'Every flagged student in this cohort. Move issues up or down to choose the order you will work through.';
  return 'Flagged issues for your own students.';
}

export function issuesPageHtml(desk) {
  const filter = issueFilter;
  return `<div class="page-head"><div><p class="eyebrow">Staff</p><h1>Issues</h1><p class="lede">${escapeHtml(pageIntro(desk))}</p></div><div class="page-actions"><button type="button" class="button" id="flag-student">Flag a student</button></div></div>
    <div class="toolbar" role="group" aria-label="Issue status"><button type="button" data-issue-filter="active" aria-pressed="${filter === 'active' ? 'true' : 'false'}">Active</button><button type="button" data-issue-filter="resolved" aria-pressed="${filter === 'resolved' ? 'true' : 'false'}">Resolved</button><button type="button" data-issue-filter="all" aria-pressed="${filter === 'all' ? 'true' : 'false'}">All</button></div>
    <div class="issue-list">${issuesListHtml(desk, filter)}</div>`;
}

function paintIssues(main, desk) {
  if (desk && desk.cohortId) state.cohortId = desk.cohortId;
  main.innerHTML = issuesPageHtml(desk);
  bindIssues(main, desk);
}

function reloadIssues() {
  const main = document.getElementById('main');
  if (main && state.section === 'issues') renderStaffIssues();
}

function moveIssue(desk, issueId, direction) {
  const issues = visibleIssues(desk.issues, issueFilter);
  const ids = issues.map(function(issue) { return issue.issueId; });
  const index = ids.indexOf(issueId);
  const next = index + direction;
  if (index < 0 || next < 0 || next >= ids.length) return;
  const swap = ids[index];
  ids[index] = ids[next];
  ids[next] = swap;
  callServer('orderStudentIssues', desk.cohortId, ids, state.actingAs).then(function() {
    showSuccess('Issue order saved.');
    reloadIssues();
  }).catch(showError);
}

function bindIssues(main, desk) {
  main.querySelectorAll('[data-issue-filter]').forEach(function(button) {
    button.addEventListener('click', function() {
      issueFilter = button.dataset.issueFilter || 'active';
      paintIssues(main, desk);
    });
  });
  main.querySelectorAll('[data-open-student]').forEach(function(button) {
    button.addEventListener('click', function() { openStaffStudent(button.dataset.openStudent); });
  });
  const flag = document.getElementById('flag-student');
  if (flag) flag.addEventListener('click', function() {
    openIssueFlagDialog({
      cohortId: desk.cohortId || state.cohortId,
      students: desk.students || [],
      onSaved: reloadIssues,
    });
  });
  main.querySelectorAll('[data-save-issue]').forEach(function(button) {
    button.addEventListener('click', function() {
      const card = button.closest('[data-issue]');
      if (!card) return;
      const note = card.querySelector('[data-resolution]');
      const status = card.querySelector('[data-issue-status]');
      button.disabled = true;
      callServer('saveStudentIssue', button.dataset.saveIssue, {
        resolutionNote: note ? note.value : '',
        status: status ? status.value : 'open',
      }, state.actingAs).then(function() {
        showSuccess('Issue saved.');
        reloadIssues();
      }).catch(function(error) {
        button.disabled = false;
        showError(error);
      });
    });
  });
  main.querySelectorAll('[data-issue-up]').forEach(function(button) {
    button.addEventListener('click', function() { moveIssue(desk, button.dataset.issueUp, -1); });
  });
  main.querySelectorAll('[data-issue-down]').forEach(function(button) {
    button.addEventListener('click', function() { moveIssue(desk, button.dataset.issueDown, 1); });
  });
}

export function renderStaffIssues() {
  advanceScene();
  const main = document.getElementById('main');
  const scene = state.scene;
  main.innerHTML = loadingLine('Loading issues...');
  callServer('listStudentIssues', state.cohortId || '', state.actingAs).then(function(desk) {
    if (!sameScene(scene) || state.section !== 'issues') return;
    paintIssues(document.getElementById('main') || main, desk);
  }).catch(function(error) {
    if (!sameScene(scene)) return;
    showError(error);
    const target = document.getElementById('main');
    if (target) target.innerHTML = '<p class="notice error">' + escapeHtml(error && error.message ? error.message : error) + '</p>';
  });
}
