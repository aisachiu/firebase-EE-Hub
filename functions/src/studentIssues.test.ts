import assert from 'node:assert/strict';
import test from 'node:test';
import { getMyActivity, getStaffHome, getStaffStudentHome, getStudentHome } from './journey';
import { COLLECTIONS } from './schema';
import { App } from './session';
import { Store } from './store';
import {
  compareStudentIssues,
  flagStudentIssue,
  listStudentIssues,
  orderStudentIssues,
  saveStudentIssue,
  StudentIssueView,
} from './studentIssues';
import { Doc } from './util';

const SECRET = 'SECRET-FLAG-NOTE-122';
const STUDENT = 'student@vsa.example.edu';
const SECOND = 'second@vsa.example.edu';
const SUPERVISOR = 'supervisor@vsa.example.edu';
const OTHER = 'other@vsa.example.edu';
const COORDINATOR = 'coordinator@vsa.example.edu';
const LEAD = 'lead@vsa.example.edu';
const DUAL = 'dual@vsa.example.edu';

class MemoryStore {
  docs: Record<string, Record<string, Doc>> = {};
  members: Record<string, Record<string, Doc>> = {};
  audits: Doc[] = [];

  async list(name: string): Promise<Doc[]> {
    return Object.values(this.docs[name] || {}).map((row) => ({ ...row }));
  }

  async get(name: string, id: string): Promise<Doc | null> {
    const row = (this.docs[name] || {})[id];
    return row ? { ...row } : null;
  }

  async set(name: string, id: string, data: Doc): Promise<void> {
    if (!this.docs[name]) this.docs[name] = {};
    this.docs[name][id] = { ...data };
  }

  async remove(name: string, id: string): Promise<void> {
    if (this.docs[name]) delete this.docs[name][id];
  }

  async whereEqual(name: string, field: string, value: unknown): Promise<Doc[]> {
    return (await this.list(name)).filter((row) => row[field] === value);
  }

  async listMembers(cohortId: string): Promise<Doc[]> {
    return Object.values(this.members[cohortId] || {}).map((row) => ({ ...row }));
  }

  async getMember(cohortId: string, email: string): Promise<Doc | null> {
    const row = (this.members[cohortId] || {})[email];
    return row ? { ...row } : null;
  }

  async addAudit(entry: Doc): Promise<void> {
    this.audits.push(entry);
    await this.set(COLLECTIONS.auditLogs, `audit-${this.audits.length}`, entry);
  }
}

function appFor(store: MemoryStore, email: string): App {
  return { store: store as unknown as Store, email, timeZone: 'UTC' };
}

async function seed(store: MemoryStore) {
  await store.set(COLLECTIONS.cohorts, '2026', { Cohort: '2026', Status: 'Active' });
  await store.set(COLLECTIONS.phases, 'research', { phaseId: 'research', phaseTitle: 'Research', sequence: 1, active: true });
  await store.set(COLLECTIONS.milestoneTemplates, 'm3', {
    milestoneId: 'm3', milestoneTitle: 'Supervisor approval', phase: 'research', type: 'approval', mOwner: 'supervisor', offsetDays: 10, position: 1,
  });
  await store.set(COLLECTIONS.studentUsers, STUDENT, { StudentId: STUDENT, DisplayName: 'Jamie Wong' });
  await store.set(COLLECTIONS.studentUsers, SECOND, { StudentId: SECOND, DisplayName: 'Alex Student' });
  await store.set(COLLECTIONS.staffUsers, SUPERVISOR, {
    EMAIL: SUPERVISOR, DisplayName: 'Priya Shah', isStaff: true, isSupervisor: true, LeadId: LEAD,
  });
  await store.set(COLLECTIONS.staffUsers, OTHER, {
    EMAIL: OTHER, DisplayName: 'Sam Rivera', isStaff: true, isSupervisor: true,
  });
  await store.set(COLLECTIONS.staffUsers, COORDINATOR, {
    EMAIL: COORDINATOR, DisplayName: 'Alex Chen', isStaff: true, isCoordinator: true, isAdmin: true,
  });
  await store.set(COLLECTIONS.staffUsers, LEAD, {
    EMAIL: LEAD, DisplayName: 'Jordan Lee', isStaff: true, isLead: true,
  });
  await store.set(COLLECTIONS.staffUsers, DUAL, {
    EMAIL: DUAL, DisplayName: 'Casey Dual', isStaff: true, isSupervisor: true, isCoordinator: true, isAdmin: true,
  });
  store.members['2026'] = {
    [STUDENT]: { StudentId: STUDENT, 'Display Name': 'Jamie Wong', supervisorId: SUPERVISOR },
    [SECOND]: { StudentId: SECOND, 'Display Name': 'Alex Student', supervisorId: OTHER },
    [DUAL]: { StudentId: 'dual-student@vsa.example.edu', 'Display Name': 'Unused', supervisorId: DUAL },
  };
  await store.set(COLLECTIONS.studentUsers, 'dual-student@vsa.example.edu', { StudentId: 'dual-student@vsa.example.edu', DisplayName: 'Unused' });
  await store.set(COLLECTIONS.studentActionItems, 'm3-jamie', {
    TaskId: 'm3-jamie',
    cohortId: '2026',
    StudentId: STUDENT,
    CreatorType: 'System',
    TemplateId: 'm3',
    Title: 'Supervisor approval',
    Status: 'Pending',
    DueDate: '2026-12-01',
    FlagNote: SECRET,
    IssueId: 'should-not-leak',
  });
}

function ids(issues: { issueId: string }[]) {
  return issues.map((issue) => issue.issueId);
}

test('active issues sort ahead of resolved ones, then by coordinator priority', () => {
  const row = (patch: Partial<StudentIssueView>): StudentIssueView => ({
    issueId: 'a',
    cohortId: '2026',
    studentId: STUDENT,
    studentName: 'Jamie',
    supervisorId: SUPERVISOR,
    taskId: '',
    milestoneId: '',
    milestoneTitle: '',
    taskTitle: '',
    taskStatus: '',
    reason: '',
    flagNote: '',
    flaggedBy: SUPERVISOR,
    flaggedByName: 'Priya',
    flaggedByRole: 'supervisor',
    flaggedAt: '2026-12-01T00:00:00.000Z',
    status: 'open',
    active: true,
    priority: 0,
    resolutionNote: '',
    resolutionBy: '',
    resolutionAt: '',
    resolvedBy: '',
    resolvedAt: '',
    ...patch,
  });
  const ordered = [
    row({ issueId: 'late', priority: 2, flaggedAt: '2026-12-02T00:00:00.000Z' }),
    row({ issueId: 'resolved', status: 'resolved', active: false, priority: 1 }),
    row({ issueId: 'first', priority: 1, flaggedAt: '2026-12-01T00:00:00.000Z' }),
    row({ issueId: 'unset', priority: 0, flaggedAt: '2026-12-03T00:00:00.000Z' }),
  ].sort(compareStudentIssues);
  assert.deepEqual(ordered.map((issue) => issue.issueId), ['first', 'late', 'unset', 'resolved']);
});

test('a flag stores the note, author, and time, and links the milestone task', async () => {
  const store = new MemoryStore();
  await seed(store);
  const supervisor = appFor(store, SUPERVISOR);
  const flagged = await flagStudentIssue(supervisor, '2026', STUDENT, 'm3-jamie', 'm3', SECRET, 'supervisor', 'missed-milestone');
  assert.equal(flagged.flagNote, SECRET);
  assert.equal(flagged.flaggedBy, SUPERVISOR);
  assert.equal(flagged.flaggedByRole, 'supervisor');
  assert.match(flagged.flaggedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(flagged.taskId, 'm3-jamie');
  assert.equal(flagged.milestoneId, 'm3');
  assert.equal(flagged.status, 'open');
  assert.equal(flagged.active, true);
  const stored = await store.get(COLLECTIONS.studentIssues, flagged.issueId);
  assert.equal(stored?.FlagNote, SECRET);
  assert.equal(stored?.FlaggedBy, SUPERVISOR);
  assert.equal(stored?.FlaggedAt, flagged.flaggedAt);
  assert.equal(stored?.TaskId, 'm3-jamie');
  assert.equal(stored?.MilestoneId, 'm3');
  assert.equal(stored?.Status, 'open');

  const behind = await flagStudentIssue(supervisor, '2026', STUDENT, '', '', 'Falling massively behind.', 'supervisor', 'falling-behind');
  assert.equal(behind.taskId, '');
  assert.equal(behind.milestoneId, '');
  const listed = await listStudentIssues(supervisor, '2026', 'supervisor');
  const row = listed.issues.find((issue) => issue.issueId === flagged.issueId);
  assert.equal(row?.flaggedByName, 'Priya Shah');
  assert.equal(row?.taskStatus, 'Pending');
  assert.equal(row?.milestoneTitle, 'Supervisor approval');
  assert.equal(row?.reason, 'missed-milestone');
  assert.equal(listed.issues.some((issue) => issue.studentId === SECOND), false);
});

test('supervisors see only their students and coordinators order the whole cohort', async () => {
  const store = new MemoryStore();
  await seed(store);
  const supervisor = appFor(store, SUPERVISOR);
  const other = appFor(store, OTHER);
  const coordinator = appFor(store, COORDINATOR);
  const dual = appFor(store, DUAL);
  const own = await flagStudentIssue(supervisor, '2026', STUDENT, 'm3-jamie', '', 'Missed the approval.', 'supervisor', 'missed-milestone');
  const theirs = await flagStudentIssue(other, '2026', SECOND, '', '', 'Extra draft required.', 'supervisor', 'extra-work');
  const third = await flagStudentIssue(coordinator, '2026', STUDENT, '', '', 'Needs a meeting.', 'coordinator', 'other');

  const supervisorList = await listStudentIssues(supervisor, '2026', 'supervisor');
  assert.deepEqual(supervisorList.issues.map((issue) => issue.issueId).sort(), [own.issueId, third.issueId].sort());
  assert.equal(supervisorList.canPrioritize, false);
  assert.equal(supervisorList.students.some((student) => student.email === SECOND), false);

  const otherList = await listStudentIssues(other, '2026', 'supervisor');
  assert.deepEqual(ids(otherList.issues), [theirs.issueId]);

  const cohort = await listStudentIssues(coordinator, '2026', 'coordinator');
  assert.equal(cohort.issues.length, 3);
  assert.equal(cohort.canPrioritize, true);
  assert.equal(cohort.students.length, 3);

  await assert.rejects(orderStudentIssues(supervisor, '2026', [own.issueId, theirs.issueId, third.issueId], 'supervisor'), /Access denied/);
  await orderStudentIssues(coordinator, '2026', [theirs.issueId, own.issueId, third.issueId], 'coordinator');
  const ordered = await listStudentIssues(coordinator, '2026', 'coordinator');
  assert.deepEqual(ids(ordered.issues), [theirs.issueId, own.issueId, third.issueId]);
  assert.deepEqual(ordered.issues.map((issue) => issue.priority), [1, 2, 3]);

  const asSupervisor = await listStudentIssues(dual, '2026', 'supervisor');
  assert.equal(asSupervisor.issues.length, 0);
  assert.equal(asSupervisor.canPrioritize, false);
  const asCoordinator = await listStudentIssues(dual, '2026', 'coordinator');
  assert.equal(asCoordinator.issues.length, 3);
  assert.equal(asCoordinator.canPrioritize, true);

  await assert.rejects(flagStudentIssue(supervisor, '2026', SECOND, '', '', 'Not my student.', 'supervisor'), /Access denied/);
  await assert.rejects(listStudentIssues(appFor(store, LEAD), '2026', 'lead'), /Access denied/);
});

test('the supervisor or the coordinator can save a resolution note', async () => {
  const store = new MemoryStore();
  await seed(store);
  const supervisor = appFor(store, SUPERVISOR);
  const coordinator = appFor(store, COORDINATOR);
  const other = appFor(store, OTHER);
  const flagged = await flagStudentIssue(supervisor, '2026', STUDENT, '', '', 'Missed a milestone.', 'supervisor');
  const resolved = await saveStudentIssue(supervisor, flagged.issueId, {
    resolutionNote: 'Caught up after the meeting.',
    status: 'resolved',
  }, 'supervisor');
  assert.equal(resolved.resolutionNote, 'Caught up after the meeting.');
  assert.equal(resolved.resolutionBy, SUPERVISOR);
  assert.match(resolved.resolutionAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(resolved.status, 'resolved');
  assert.equal(resolved.active, false);
  assert.equal(resolved.resolvedBy, SUPERVISOR);
  const stored = await store.get(COLLECTIONS.studentIssues, flagged.issueId);
  assert.equal(stored?.ResolutionNote, 'Caught up after the meeting.');
  assert.equal(stored?.FlagNote, 'Missed a milestone.');
  assert.equal(stored?.FlaggedBy, SUPERVISOR);

  const reopened = await saveStudentIssue(coordinator, flagged.issueId, {
    resolutionNote: 'Still needs the extra chapter.',
    status: 'active',
  }, 'coordinator');
  assert.equal(reopened.status, 'open');
  assert.equal(reopened.active, true);
  assert.equal(reopened.resolutionNote, 'Still needs the extra chapter.');
  assert.equal(reopened.resolutionBy, COORDINATOR);
  assert.equal(reopened.resolvedAt, '');

  await assert.rejects(saveStudentIssue(other, flagged.issueId, { resolutionNote: 'Nope.' }, 'supervisor'), /Access denied/);
  await assert.rejects(saveStudentIssue(supervisor, flagged.issueId, { priority: 1 }, 'supervisor'), /Access denied/);
  const prioritized = await saveStudentIssue(coordinator, flagged.issueId, { priority: 4 }, 'coordinator');
  assert.equal(prioritized.priority, 4);
});

test('student views and student APIs do not expose issues', async () => {
  const store = new MemoryStore();
  await seed(store);
  const supervisor = appFor(store, SUPERVISOR);
  const student = appFor(store, STUDENT);
  const coordinator = appFor(store, COORDINATOR);
  const lead = appFor(store, LEAD);
  const flagged = await flagStudentIssue(supervisor, '2026', STUDENT, 'm3-jamie', 'm3', SECRET, 'supervisor', 'missed-milestone');
  await store.set(COLLECTIONS.auditLogs, 'planted', {
    Timestamp: '2026-12-15T00:00:00.000Z',
    User: STUDENT,
    Action: 'FLAG_STUDENT_ISSUE_SUCCEEDED',
    Payload: JSON.stringify({ flagNote: SECRET, note: SECRET, issueId: flagged.issueId }),
  });
  await store.set(COLLECTIONS.auditLogs, 'ordinary', {
    Timestamp: '2026-12-16T00:00:00.000Z',
    User: STUDENT,
    Action: 'LOGIN_SUCCESS',
    Payload: '{}',
  });

  const home = await getStudentHome(student);
  const homeJson = JSON.stringify(home);
  assert.equal(homeJson.includes(SECRET), false);
  assert.equal(homeJson.includes(flagged.issueId), false);
  assert.equal(Object.prototype.hasOwnProperty.call(home, 'issues'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(home, 'canFlagIssues'), false);
  const task = home.actionItems.find((item) => item.TaskId === 'm3-jamie');
  assert.ok(task);
  assert.equal(Object.prototype.hasOwnProperty.call(task, 'FlagNote'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(task, 'IssueId'), false);
  assert.equal(task.Title, 'Supervisor approval');

  const activity = await getMyActivity(student);
  const activityJson = JSON.stringify(activity);
  assert.equal(activityJson.includes(SECRET), false);
  assert.equal(activityJson.includes(flagged.issueId), false);
  assert.equal(activity.entries.some((entry) => entry.action === 'LOGIN_SUCCESS'), true);
  assert.equal(activity.entries.some((entry) => String(entry.action).includes('STUDENT_ISSUE')), false);

  await assert.rejects(listStudentIssues(student, '2026', 'student'), /Access denied/);
  await assert.rejects(flagStudentIssue(student, '2026', STUDENT, '', '', 'I should not flag myself.', 'student'), /Access denied/);
  await assert.rejects(saveStudentIssue(student, flagged.issueId, { resolutionNote: 'no' }, 'student'), /Access denied/);
  await assert.rejects(orderStudentIssues(student, '2026', [flagged.issueId], 'student'), /Access denied/);
  await assert.rejects(getStaffHome(student, '2026', 'supervisor'), /Access denied/);
  await assert.rejects(getStaffStudentHome(student, STUDENT, '2026', 'supervisor'), /Access denied/);

  const staffHome = await getStaffStudentHome(coordinator, STUDENT, '2026', 'coordinator');
  assert.equal(staffHome.canFlagIssues, true);
  assert.equal(staffHome.issues.some((issue) => issue.flagNote === SECRET), true);
  assert.equal(staffHome.actionItems.some((item) => Object.prototype.hasOwnProperty.call(item, 'FlagNote')), false);

  const leadHome = await getStaffStudentHome(lead, STUDENT, '2026', 'lead');
  assert.equal(leadHome.canFlagIssues, false);
  assert.equal(leadHome.issues.length, 0);
  assert.equal(JSON.stringify(leadHome).includes(SECRET), false);

  const roster = await getStaffHome(supervisor, '2026', 'supervisor');
  const jamie = roster.students.find((row) => row.email === STUDENT);
  assert.equal(jamie?.openIssueCount, 1);
  assert.equal(roster.canFlagIssues, true);
  assert.equal(JSON.stringify(roster).includes(SECRET), false);
  const leadRoster = await getStaffHome(lead, '2026', 'lead');
  assert.equal(leadRoster.canFlagIssues, false);
  assert.equal(leadRoster.students.every((row) => row.openIssueCount === undefined), true);
});
