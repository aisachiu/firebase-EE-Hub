import { actionStudentId, actionTemplateId, creatorKind } from './actionIdentifiers';
import { HubUser, normalizeStaffView } from './permissions';
import { identityAliases, readRoster, readTemplates, staffStudentContext } from './roster';
import { COLLECTIONS } from './schema';
import { App, audited, deny, requireStaff } from './session';
import { Doc, HubError, normalizeEmail, nowIso, shortId, text } from './util';

/** Keys that belong on a student issue and must not ride along on a task a student can read. */
export const STUDENT_ISSUE_LEAK_KEYS = [
  'IssueId',
  'issueId',
  'FlagNote',
  'flagNote',
  'FlaggedBy',
  'flaggedBy',
  'FlaggedByRole',
  'flaggedByRole',
  'FlaggedAt',
  'flaggedAt',
  'ResolutionNote',
  'resolutionNote',
  'ResolutionBy',
  'resolutionBy',
  'ResolutionAt',
  'resolutionAt',
  'ResolvedBy',
  'resolvedBy',
  'ResolvedAt',
  'resolvedAt',
  'IssueReason',
  'issueReason',
  'IssuePriority',
  'issuePriority',
  'canFlagIssues',
  'studentIssues',
];

const NOTE_LIMIT = 2000;
const REASONS = new Set(['', 'missed-milestone', 'extra-work', 'falling-behind', 'other']);

export interface StudentIssueView {
  issueId: string;
  cohortId: string;
  studentId: string;
  studentName: string;
  supervisorId: string;
  taskId: string;
  milestoneId: string;
  milestoneTitle: string;
  taskTitle: string;
  taskStatus: string;
  reason: string;
  flagNote: string;
  flaggedBy: string;
  flaggedByName: string;
  flaggedByRole: string;
  flaggedAt: string;
  status: 'open' | 'resolved';
  active: boolean;
  priority: number;
  resolutionNote: string;
  resolutionBy: string;
  resolutionAt: string;
  resolvedBy: string;
  resolvedAt: string;
}

export type IssueScope = 'supervisor' | 'coordinator';

export function stripStudentIssueFields<T extends Doc>(record: T): T {
  const next = { ...record };
  STUDENT_ISSUE_LEAK_KEYS.forEach((key) => {
    delete next[key];
  });
  return next;
}

export function issueScope(user: HubUser, viewAs: unknown): IssueScope | null {
  if (!user || user.role !== 'staff') return null;
  const view = normalizeStaffView(user, viewAs);
  if (view === 'coordinator') return 'coordinator';
  if (view === 'supervisor' && user.permissions?.isSupervisor) return 'supervisor';
  if (view === 'staff' || view === 'lead') {
    if (user.permissions?.canAdmin) return 'coordinator';
    if (user.permissions?.isSupervisor) return 'supervisor';
  }
  return null;
}

export function compareStudentIssues(left: StudentIssueView, right: StudentIssueView): number {
  if (left.active !== right.active) return left.active ? -1 : 1;
  const leftPriority = left.priority > 0 ? left.priority : Number.MAX_SAFE_INTEGER;
  const rightPriority = right.priority > 0 ? right.priority : Number.MAX_SAFE_INTEGER;
  if (leftPriority !== rightPriority) return leftPriority - rightPriority;
  const flagged = right.flaggedAt.localeCompare(left.flaggedAt);
  if (flagged) return flagged;
  return left.issueId.localeCompare(right.issueId);
}

function noteText(value: unknown, label: string, required: boolean): string {
  const note = text(value);
  if (required && !note) throw new HubError(`Write a ${label} for this flag.`);
  if (note.length > NOTE_LIMIT) throw new HubError(`The ${label} must be ${NOTE_LIMIT} characters or fewer.`);
  return note;
}

function reasonCode(value: unknown): string {
  const reason = text(value);
  if (!REASONS.has(reason)) throw new HubError('Choose a flag reason.');
  return reason;
}

function statusCode(value: unknown): 'open' | 'resolved' {
  const raw = text(value).toLowerCase();
  if (raw === 'resolved' || raw === 'closed' || raw === 'inactive') return 'resolved';
  if (raw === 'open' || raw === 'active') return 'open';
  throw new HubError('Status must be active or resolved.');
}

function priorityNumber(value: unknown): number {
  if (value === '' || value === null || value === undefined) return 0;
  const priority = Number(value);
  if (!Number.isInteger(priority) || priority < 0 || priority > 9999) {
    throw new HubError('Priority must be a whole number from 0 to 9999.');
  }
  return priority;
}

async function requireIssueScope(app: App, operation: string, viewAs: unknown): Promise<{ user: HubUser; scope: IssueScope }> {
  const user = await requireStaff(app, operation);
  const scope = issueScope(user, viewAs);
  if (!scope) return deny(app, user, operation, 'Staff access required.');
  return { user, scope };
}

async function cohortIssues(app: App, cohortId: string): Promise<Doc[]> {
  const rows = await app.store.list(COLLECTIONS.studentIssues);
  return rows.filter((row) => text(row.cohortId) === cohortId && text(row.IssueId));
}

async function presentIssues(app: App, cohortId: string, rows: Doc[]): Promise<StudentIssueView[]> {
  const roster = await readRoster(app, cohortId);
  const byStudent: Record<string, { name: string; supervisorId: string }> = {};
  roster.forEach((student) => {
    byStudent[student.email] = { name: student.displayName || student.email, supervisorId: student.supervisorId || '' };
  });
  const names: Record<string, string> = {};
  (await app.store.list(COLLECTIONS.staffUsers)).forEach((row) => {
    const email = normalizeEmail(row.EMAIL);
    if (email) names[email] = text(row.DisplayName) || email;
  });
  const titles: Record<string, string> = {};
  (await readTemplates(app, cohortId)).forEach((template) => {
    if (template.milestoneId) titles[template.milestoneId] = template.title || template.milestoneId;
  });
  const tasks: Record<string, Doc> = {};
  (await app.store.list(COLLECTIONS.studentActionItems)).forEach((item) => {
    const taskId = text(item.TaskId);
    if (taskId) tasks[taskId] = item;
  });
  return rows
    .filter((row) => byStudent[normalizeEmail(row.StudentId)])
    .map((row) => {
      const studentId = normalizeEmail(row.StudentId);
      const student = byStudent[studentId];
      const taskId = text(row.TaskId);
      const task = taskId ? tasks[taskId] : null;
      const milestoneId = text(row.MilestoneId) || (task ? actionTemplateId(task) : '');
      const flaggedBy = normalizeEmail(row.FlaggedBy);
      const status = text(row.Status).toLowerCase() === 'resolved' ? 'resolved' : 'open';
      return {
        issueId: text(row.IssueId),
        cohortId,
        studentId,
        studentName: student.name,
        supervisorId: student.supervisorId,
        taskId,
        milestoneId,
        milestoneTitle: titles[milestoneId] || '',
        taskTitle: task ? text(task.Title) : '',
        taskStatus: task ? text(task.Status) || 'Pending' : '',
        reason: text(row.IssueReason),
        flagNote: text(row.FlagNote),
        flaggedBy,
        flaggedByName: names[flaggedBy] || flaggedBy,
        flaggedByRole: text(row.FlaggedByRole),
        flaggedAt: text(row.FlaggedAt),
        status,
        active: status === 'open',
        priority: Number(row.Priority) > 0 ? Number(row.Priority) : 0,
        resolutionNote: text(row.ResolutionNote),
        resolutionBy: normalizeEmail(row.ResolutionBy),
        resolutionAt: text(row.ResolutionAt),
        resolvedBy: normalizeEmail(row.ResolvedBy),
        resolvedAt: text(row.ResolvedAt),
      } satisfies StudentIssueView;
    })
    .sort(compareStudentIssues);
}

function visibleToSupervisor(issues: StudentIssueView[], supervisorId: string): StudentIssueView[] {
  const supervisor = normalizeEmail(supervisorId);
  return issues.filter((issue) => normalizeEmail(issue.supervisorId) === supervisor);
}

async function resolveCohort(app: App, cohortId: unknown): Promise<string> {
  const requested = text(cohortId);
  if (requested) {
    const { requireCohort } = await import('./roster');
    const cohort = await requireCohort(app, requested);
    return cohort.id;
  }
  const { listCohorts } = await import('./roster');
  const cohorts = await listCohorts(app);
  if (!cohorts.length) return '';
  return cohorts[0].id;
}

export async function listStudentIssues(app: App, cohortId: unknown, viewAs: unknown) {
  const { user, scope } = await requireIssueScope(app, 'LIST_STUDENT_ISSUES', viewAs);
  const cohort = await resolveCohort(app, cohortId);
  if (!cohort) return { cohortId: '', viewAs: scope, canPrioritize: scope === 'coordinator', canFlag: true, students: [], issues: [] };
  const roster = await readRoster(app, cohort);
  const issues = await presentIssues(app, cohort, await cohortIssues(app, cohort));
  const visible = scope === 'supervisor' ? visibleToSupervisor(issues, user.email) : issues;
  const students = roster
    .filter((student) => scope === 'coordinator' || normalizeEmail(student.supervisorId) === user.email)
    .map((student) => ({ email: student.email, displayName: student.displayName || student.email, supervisorId: student.supervisorId || '' }))
    .sort((left, right) => left.displayName.localeCompare(right.displayName));
  return {
    cohortId: cohort,
    viewAs: scope,
    canPrioritize: scope === 'coordinator',
    canFlag: true,
    students,
    issues: visible,
  };
}

export async function openIssueCounts(app: App, cohortId: string): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  (await presentIssues(app, cohortId, await cohortIssues(app, cohortId))).forEach((issue) => {
    if (!issue.active) return;
    counts[issue.studentId] = (counts[issue.studentId] || 0) + 1;
  });
  return counts;
}

export async function studentIssueViews(app: App, cohortId: string, studentEmail: string): Promise<StudentIssueView[]> {
  const email = normalizeEmail(studentEmail);
  const issues = await presentIssues(app, cohortId, await cohortIssues(app, cohortId));
  return issues.filter((issue) => issue.studentId === email);
}

async function linkedTask(app: App, cohortId: string, roster: { email?: string; studentEmail?: string }, studentEmail: string, taskId: string, milestoneId: string) {
  const aliases = identityAliases(roster, studentEmail);
  if (taskId) {
    const task = await app.store.get(COLLECTIONS.studentActionItems, taskId);
    if (!task) throw new HubError('That milestone task was not found.');
    if (!aliases.includes(actionStudentId(task))) throw new HubError('That task belongs to another student.');
    const taskCohort = text(task.cohortId);
    if (taskCohort && taskCohort !== cohortId) throw new HubError('That task is in another cohort.');
    const templateId = actionTemplateId(task);
    if (milestoneId && templateId && milestoneId !== templateId) throw new HubError('That task is for a different milestone.');
    return { taskId, milestoneId: templateId || milestoneId };
  }
  if (!milestoneId) return { taskId: '', milestoneId: '' };
  const templates = await readTemplates(app, cohortId);
  if (!templates.some((template) => template.milestoneId === milestoneId)) throw new HubError('That milestone was not found.');
  const tasks = await app.store.list(COLLECTIONS.studentActionItems);
  const match = tasks.find((item) => {
    if (!aliases.includes(actionStudentId(item))) return false;
    if (actionTemplateId(item) !== milestoneId || creatorKind(item) !== 'System') return false;
    const taskCohort = text(item.cohortId);
    return !taskCohort || taskCohort === cohortId;
  });
  return { taskId: match ? text(match.TaskId) : '', milestoneId };
}

export async function flagStudentIssue(app: App, cohortId: unknown, studentEmail: unknown, taskId: unknown, milestoneId: unknown, note: unknown, viewAs: unknown, reason?: unknown) {
  const { user, scope } = await requireIssueScope(app, 'FLAG_STUDENT_ISSUE', viewAs);
  const flagNote = noteText(note, 'note', true);
  const issueReason = reasonCode(reason);
  const cohort = text(cohortId);
  if (!cohort) throw new HubError('Choose a cohort.');
  const context = await staffStudentContext(app, user, text(studentEmail), cohort, 'FLAG_STUDENT_ISSUE', scope);
  if (scope === 'supervisor' && normalizeEmail(context.roster.supervisorId) !== user.email) {
    return deny(app, user, 'FLAG_STUDENT_ISSUE', 'Staff access required.');
  }
  const link = await linkedTask(app, context.roster.cohortId, context.roster, context.email, text(taskId), text(milestoneId));
  const issueId = shortId('ISS_');
  const flaggedAt = nowIso();
  const record: Doc = {
    IssueId: issueId,
    cohortId: context.roster.cohortId,
    StudentId: context.email,
    TaskId: link.taskId,
    MilestoneId: link.milestoneId,
    IssueReason: issueReason,
    FlagNote: flagNote,
    FlaggedBy: user.email,
    FlaggedByRole: scope,
    FlaggedAt: flaggedAt,
    Status: 'open',
    Priority: 0,
    ResolutionNote: '',
    ResolutionBy: '',
    ResolutionAt: '',
    ResolvedBy: '',
    ResolvedAt: '',
  };
  return audited(app, user, 'FLAG_STUDENT_ISSUE', {
    issueId,
    cohortId: record.cohortId,
    studentId: context.email,
    taskId: link.taskId,
    milestoneId: link.milestoneId,
  }, async () => {
    await app.store.set(COLLECTIONS.studentIssues, issueId, record);
    return {
      issueId,
      studentId: context.email,
      taskId: link.taskId,
      milestoneId: link.milestoneId,
      flagNote,
      flaggedBy: user.email,
      flaggedByRole: scope,
      flaggedAt,
      status: 'open' as const,
      active: true,
    };
  });
}

async function loadIssue(app: App, issueId: string): Promise<Doc> {
  const id = text(issueId);
  if (!id) throw new HubError('Choose an issue.');
  const current = await app.store.get(COLLECTIONS.studentIssues, id);
  if (!current || text(current.IssueId) !== id) throw new HubError('That issue was not found.');
  return current;
}

async function mayUpdateIssue(app: App, user: HubUser, scope: IssueScope, current: Doc, operation: string): Promise<{ studentId: string; supervisorId: string }> {
  const cohortId = text(current.cohortId);
  const studentId = normalizeEmail(current.StudentId);
  const roster = (await readRoster(app, cohortId)).find((student) => student.email === studentId);
  if (!roster) throw new HubError('Student is not in the selected cohort.');
  if (scope === 'coordinator') return { studentId, supervisorId: roster.supervisorId || '' };
  if (scope === 'supervisor' && normalizeEmail(roster.supervisorId) === user.email) {
    return { studentId, supervisorId: roster.supervisorId || '' };
  }
  return deny(app, user, operation, 'Staff access required.');
}

export async function saveStudentIssue(app: App, issueId: unknown, patch: unknown, viewAs: unknown) {
  const { user, scope } = await requireIssueScope(app, 'SAVE_STUDENT_ISSUE', viewAs);
  const current = await loadIssue(app, text(issueId));
  await mayUpdateIssue(app, user, scope, current, 'SAVE_STUDENT_ISSUE');
  const incoming = patch && typeof patch === 'object' ? patch as Doc : {};
  const hasStatus = Object.prototype.hasOwnProperty.call(incoming, 'status');
  const hasNote = Object.prototype.hasOwnProperty.call(incoming, 'resolutionNote');
  const hasPriority = Object.prototype.hasOwnProperty.call(incoming, 'priority');
  if (!hasStatus && !hasNote && !hasPriority) throw new HubError('Nothing to save.');
  if (hasPriority && scope !== 'coordinator') return deny(app, user, 'SAVE_STUDENT_ISSUE', 'Staff access required.');
  const next: Doc = { ...current };
  const now = nowIso();
  if (hasNote) {
    next.ResolutionNote = noteText(incoming.resolutionNote, 'resolution note', false);
    next.ResolutionBy = user.email;
    next.ResolutionAt = now;
  }
  if (hasStatus) {
    const status = statusCode(incoming.status);
    next.Status = status;
    if (status === 'resolved') {
      next.ResolvedBy = user.email;
      next.ResolvedAt = now;
    } else {
      next.ResolvedBy = '';
      next.ResolvedAt = '';
    }
  }
  if (hasPriority) next.Priority = priorityNumber(incoming.priority);
  return audited(app, user, 'SAVE_STUDENT_ISSUE', {
    issueId: text(current.IssueId),
    cohortId: text(current.cohortId),
    studentId: normalizeEmail(current.StudentId),
    status: text(next.Status),
    priority: Number(next.Priority) || 0,
  }, async () => {
    await app.store.set(COLLECTIONS.studentIssues, text(current.IssueId), next);
    return {
      issueId: text(current.IssueId),
      status: text(next.Status) === 'resolved' ? 'resolved' as const : 'open' as const,
      active: text(next.Status) !== 'resolved',
      resolutionNote: text(next.ResolutionNote),
      resolutionBy: normalizeEmail(next.ResolutionBy),
      resolutionAt: text(next.ResolutionAt),
      resolvedBy: normalizeEmail(next.ResolvedBy),
      resolvedAt: text(next.ResolvedAt),
      priority: Number(next.Priority) || 0,
    };
  });
}

export async function orderStudentIssues(app: App, cohortId: unknown, issueIds: unknown, viewAs: unknown) {
  const { user, scope } = await requireIssueScope(app, 'ORDER_STUDENT_ISSUES', viewAs);
  if (scope !== 'coordinator') return deny(app, user, 'ORDER_STUDENT_ISSUES', 'Staff access required.');
  const cohort = text(cohortId);
  if (!cohort) throw new HubError('Choose a cohort.');
  const { requireCohort } = await import('./roster');
  await requireCohort(app, cohort);
  if (!Array.isArray(issueIds) || !issueIds.length) throw new HubError('Choose the issue order.');
  const ordered = issueIds.map((id) => text(id)).filter(Boolean);
  if (new Set(ordered).size !== ordered.length) throw new HubError('Issue order has a duplicate.');
  const rows = await cohortIssues(app, cohort);
  const byId: Record<string, Doc> = {};
  rows.forEach((row) => { byId[text(row.IssueId)] = row; });
  const chosen = ordered.map((id) => {
    const row = byId[id];
    if (!row) throw new HubError('That issue is not in this cohort.');
    return row;
  });
  return audited(app, user, 'ORDER_STUDENT_ISSUES', { cohortId: cohort, issueIds: ordered }, async () => {
    for (let index = 0; index < chosen.length; index += 1) {
      const row = chosen[index];
      await app.store.set(COLLECTIONS.studentIssues, text(row.IssueId), { ...row, Priority: index + 1 });
    }
    return { cohortId: cohort, issueIds: ordered };
  });
}
