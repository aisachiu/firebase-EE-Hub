import assert from 'node:assert/strict';
import test from 'node:test';
import { issuesListHtml, visibleIssues } from './issues.js';

const own = {
  issueId: 'iss-own',
  studentId: 'jamie@school.edu',
  studentName: 'Jamie Wong',
  milestoneTitle: 'Supervisor approval',
  taskStatus: 'Pending',
  taskId: 'task-1',
  milestoneId: 'm3',
  reason: 'missed-milestone',
  flagNote: 'Missed the approval meeting.',
  flaggedBy: 'supervisor@school.edu',
  flaggedByName: 'Priya Shah',
  flaggedByRole: 'supervisor',
  flaggedAt: '2026-12-01T09:30:00.000Z',
  active: true,
  priority: 2,
  resolutionNote: '',
};
const other = {
  ...own,
  issueId: 'iss-other',
  studentId: 'alex@school.edu',
  studentName: 'Alex Student',
  flagNote: 'Extra chapter required.',
  flaggedByRole: 'coordinator',
  flaggedByName: 'Alex Chen',
  priority: 1,
  active: true,
};
const resolved = {
  ...own,
  issueId: 'iss-done',
  active: false,
  priority: 3,
  resolutionNote: 'Caught up.',
  resolutionBy: 'supervisor@school.edu',
};

test('the issues list keeps coordinator order and hides reorder controls from a supervisor', () => {
  const coordinator = issuesListHtml({ canPrioritize: true, issues: [other, own, resolved] }, 'active');
  assert.ok(coordinator.indexOf('data-issue="iss-other"') < coordinator.indexOf('data-issue="iss-own"'));
  assert.match(coordinator, /data-issue-up="iss-other"/);
  assert.match(coordinator, /data-issue-down="iss-own"/);
  assert.equal(coordinator.includes('iss-done'), false);
  assert.match(coordinator, /Missed the approval meeting/);
  assert.match(coordinator, /Flagged by Priya Shah \(supervisor\)/);
  assert.match(coordinator, /2026-12-01 09:30/);
  const supervisor = issuesListHtml({ canPrioritize: false, issues: [own] }, 'all');
  assert.equal(supervisor.includes('data-issue-up'), false);
  assert.equal(supervisor.includes('data-issue-down'), false);
  assert.match(supervisor, /Resolution note/);
  assert.match(supervisor, /data-issue-status/);
});

test('status filters separate active and resolved issues', () => {
  assert.deepEqual(visibleIssues([own, resolved], 'active').map((issue) => issue.issueId), ['iss-own']);
  assert.deepEqual(visibleIssues([own, resolved], 'resolved').map((issue) => issue.issueId), ['iss-done']);
  const all = issuesListHtml({ canPrioritize: true, issues: [resolved] }, 'resolved');
  assert.match(all, /Caught up/);
  assert.match(all, /Resolution note by supervisor@school.edu/);
});
