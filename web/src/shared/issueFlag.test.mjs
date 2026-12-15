import assert from 'node:assert/strict';
import test from 'node:test';
import { issueFlagButton, mayShowIssueFlags } from './issueFlag.js';

test('flag controls stay off student views and carry the task link for staff', () => {
  assert.equal(mayShowIssueFlags({ staffView: false, canFlagIssues: true }), false);
  assert.equal(mayShowIssueFlags({ staffView: true, canFlagIssues: false }), false);
  assert.equal(mayShowIssueFlags({ staffView: true, canFlagIssues: true }), true);
  assert.equal(issueFlagButton({}), '');
  const button = issueFlagButton({
    studentEmail: 'Jamie@school.edu',
    taskId: 'task-1',
    milestoneId: 'm3',
    cohortId: '2026',
    title: 'Supervisor approval',
    label: 'Flag',
  });
  assert.match(button, /data-flag-issue/);
  assert.match(button, /data-flag-student="jamie@school.edu"/);
  assert.match(button, /data-flag-task="task-1"/);
  assert.match(button, /data-flag-milestone="m3"/);
  assert.match(button, /data-flag-cohort="2026"/);
  assert.match(button, />Flag</);
});
