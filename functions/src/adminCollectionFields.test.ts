import assert from 'node:assert/strict';
import test from 'node:test';
import { createStudentUsersFromCohort, saveAdminRecord, saveCohortMember } from './admin';
import { APP_TABLES, adminSchema, isAdminEditorField } from './schema';
import { App } from './session';
import { saveStudentTask } from './studentTasks';
import { Store } from './store';
import { Doc } from './util';

const ADMIN = 'admin@vsa.example.edu';
const STUDENT = 'jamie@vsa.example.edu';

class MemoryStore {
  docs: Record<string, Record<string, Doc>> = {};
  members: Record<string, Record<string, Doc>> = {};

  async list(name: string): Promise<Doc[]> {
    return Object.values(this.docs[name] || {}).map((row) => ({ ...row }));
  }

  async get(name: string, id: string): Promise<Doc | null> {
    const row = (this.docs[name] || {})[id];
    return row ? { ...row } : null;
  }

  async set(name: string, id: string, data: Doc): Promise<void> {
    (this.docs[name] ||= {})[id] = { ...data };
  }

  async remove(name: string, id: string): Promise<void> {
    delete (this.docs[name] || {})[id];
  }

  async getMember(cohortId: string, email: string): Promise<Doc | null> {
    const row = (this.members[cohortId] || {})[email];
    return row ? { ...row } : null;
  }

  async setMember(cohortId: string, email: string, data: Doc): Promise<void> {
    (this.members[cohortId] ||= {})[email] = { ...data };
  }

  async listMembers(cohortId: string): Promise<Doc[]> {
    return Object.values(this.members[cohortId] || {}).map((row) => ({ ...row }));
  }

  async addAudit(): Promise<void> {}
}

function appFor(store: MemoryStore): App {
  return { store: store as unknown as Store, email: ADMIN, timeZone: 'UTC' };
}

function member(extra: Doc = {}): Doc {
  return {
    StudentId: STUDENT,
    'Display Name': 'Jamie Wong',
    'Student Number': '20260001',
    'Student Email': 'jamie.mail@vsa.example.edu',
    'Year Group': 12,
    subject: 'History',
    ...extra,
  };
}

async function seed(store: MemoryStore) {
  await store.set('staffUsers', ADMIN, { EMAIL: ADMIN, DisplayName: 'Alex Admin', isStaff: true, isAdmin: true });
  await store.set('cohorts', '2026', {
    Cohort: '2026',
    SheetName: 'COHORT: 2026',
    Status: 'Active',
    DriveRootFolderId: 'folder-1',
    FolderPrefix: 'EE ',
    FolderSuffix: ' draft',
    EEDocTemplateId: 'template-1',
    PlanAnchor: '2026-11-15',
    PathwaySeeded: true,
    customFlag: 'keep-cohort',
  });
  await store.set('studentUsers', STUDENT, {
    StudentId: STUDENT,
    DisplayName: 'Jamie Wong',
    Cohort: '2026',
    subject: 'History',
    interdisciplinary: false,
    profileNote: 'keep-user',
  });
  await store.setMember('2026', STUDENT, member({
    interdisciplinary: false,
    interdisciplinarySubject: '',
    EEFolder: 'https://drive.google.com/drive/folders/keep',
    importedNote: 'keep-member',
  }));
}

test('admin schemas expose stored fields unless they are explicitly read-only', () => {
  const members = adminSchema('cohortMembers', []);
  const users = adminSchema('studentUsers', []);
  const cohorts = adminSchema('cohorts', []);
  const tasks = adminSchema('studentActionItems', []);
  const memberInter = members.fields.find((field) => field.name === 'interdisciplinary');
  const memberSecond = members.fields.find((field) => field.name === 'interdisciplinarySubject');
  const userSubject = users.fields.find((field) => field.name === 'subject');
  const userInter = users.fields.find((field) => field.name === 'interdisciplinary');
  const userSecond = users.fields.find((field) => field.name === 'interdisciplinarySubject');
  assert.equal(memberInter?.type, 'checkbox');
  assert.equal(memberInter?.label, 'Interdisciplinary EE');
  assert.equal(memberInter?.readOnly, undefined);
  assert.equal(memberInter?.form, undefined);
  assert.equal(memberSecond?.type, 'text');
  assert.equal(memberSecond?.label, 'Second subject');
  assert.equal(userSubject?.label, 'EE subject');
  assert.equal(userSubject?.readOnly, undefined);
  assert.equal(userInter?.type, 'checkbox');
  assert.equal(userSecond?.label, 'Second subject');
  ['DriveRootFolderId', 'FolderPrefix', 'FolderSuffix', 'EEDocTemplateId'].forEach((name) => {
    const field = cohorts.fields.find((item) => item.name === name);
    assert.equal(field?.readOnly, true, name);
  });
  assert.equal(cohorts.fields.find((field) => field.name === 'SheetName')?.readOnly, undefined);
  ['TaskId', 'cohortId', 'LastUpdated', 'CreatedBy', 'UpdatedBy'].forEach((name) => {
    assert.equal(tasks.fields.find((field) => field.name === name)?.readOnly, true, name);
  });
  Object.entries(APP_TABLES).forEach(([, table]) => {
    table.fields.forEach((field) => {
      const exposed = isAdminEditorField(field);
      assert.equal(exposed, field.readOnly !== true);
      if (field.name === 'interdisciplinary' || field.name === 'interdisciplinarySubject' || (field.name === 'subject' && field.label === 'EE subject')) {
        assert.equal(exposed, true);
      }
    });
  });
});

test('saving a cohort student persists interdisciplinary fields, syncs the student user, and keeps unshown fields', async () => {
  const store = new MemoryStore();
  await seed(store);
  const app = appFor(store);
  await saveCohortMember(app, '2026', member({
    interdisciplinary: true,
    interdisciplinarySubject: 'Theatre',
    subject: 'History',
  }), STUDENT);
  const saved = await store.getMember('2026', STUDENT);
  assert.equal(saved?.interdisciplinary, true);
  assert.equal(saved?.interdisciplinarySubject, 'Theatre');
  assert.equal(saved?.subject, 'History');
  assert.equal(saved?.EEFolder, 'https://drive.google.com/drive/folders/keep');
  assert.equal(saved?.importedNote, 'keep-member');
  const user = await store.get('studentUsers', STUDENT);
  assert.equal(user?.interdisciplinary, true);
  assert.equal(user?.interdisciplinarySubject, 'Theatre');
  assert.equal(user?.subject, 'History');
  assert.equal(user?.profileNote, 'keep-user');

  await saveCohortMember(app, '2026', member({ 'Display Name': 'Jamie W.' }), STUDENT);
  const kept = await store.getMember('2026', STUDENT);
  assert.equal(kept?.['Display Name'], 'Jamie W.');
  assert.equal(kept?.interdisciplinary, true);
  assert.equal(kept?.interdisciplinarySubject, 'Theatre');
  assert.equal(kept?.EEFolder, 'https://drive.google.com/drive/folders/keep');
  assert.equal(kept?.importedNote, 'keep-member');
  assert.equal((await store.get('studentUsers', STUDENT))?.interdisciplinary, true);
  assert.equal((await store.get('studentUsers', STUDENT))?.profileNote, 'keep-user');

  await saveCohortMember(app, '2026', member({
    interdisciplinary: false,
    interdisciplinarySubject: '',
  }), STUDENT);
  assert.equal((await store.getMember('2026', STUDENT))?.interdisciplinary, false);
  assert.equal((await store.getMember('2026', STUDENT))?.interdisciplinarySubject, '');
  assert.equal((await store.get('studentUsers', STUDENT))?.interdisciplinary, false);
  assert.equal((await store.get('studentUsers', STUDENT))?.interdisciplinarySubject, '');
  assert.equal((await store.get('studentUsers', STUDENT))?.profileNote, 'keep-user');
});

test('saving a student user persists interdisciplinary fields without rewriting the cohort student or dropping unshown fields', async () => {
  const store = new MemoryStore();
  await seed(store);
  const app = appFor(store);
  await saveAdminRecord(app, 'studentUsers', {
    StudentId: STUDENT,
    DisplayName: 'Jamie Wong',
    Cohort: '2026',
    subject: 'World Studies',
    interdisciplinary: true,
    interdisciplinarySubject: 'Biology',
    'Student Number': '20260001',
    'Student Email': 'jamie.mail@vsa.example.edu',
  }, STUDENT);
  const user = await store.get('studentUsers', STUDENT);
  assert.equal(user?.subject, 'World Studies');
  assert.equal(user?.interdisciplinary, true);
  assert.equal(user?.interdisciplinarySubject, 'Biology');
  assert.equal(user?.profileNote, 'keep-user');
  const roster = await store.getMember('2026', STUDENT);
  assert.equal(roster?.interdisciplinary, false);
  assert.equal(roster?.subject, 'History');
  assert.equal(roster?.importedNote, 'keep-member');

  await saveAdminRecord(app, 'studentUsers', {
    StudentId: STUDENT,
    DisplayName: 'Jamie Updated',
    Cohort: '2026',
    'Student Number': '20260001',
    'Student Email': 'jamie.mail@vsa.example.edu',
  }, STUDENT);
  const kept = await store.get('studentUsers', STUDENT);
  assert.equal(kept?.DisplayName, 'Jamie Updated');
  assert.equal(kept?.subject, 'World Studies');
  assert.equal(kept?.interdisciplinary, true);
  assert.equal(kept?.interdisciplinarySubject, 'Biology');
  assert.equal(kept?.profileNote, 'keep-user');
  assert.equal((await store.getMember('2026', STUDENT))?.subject, 'History');
});

test('saving a cohort keeps drive settings, the pathway anchor, and other unshown fields', async () => {
  const store = new MemoryStore();
  await seed(store);
  const app = appFor(store);
  await saveAdminRecord(app, 'cohorts', {
    Cohort: '2026',
    Status: 'Inactive',
    SheetName: 'COHORT: ignored',
    DriveRootFolderId: 'evil',
    FolderPrefix: 'nope',
  }, '2026');
  const cohort = await store.get('cohorts', '2026');
  assert.equal(cohort?.Status, 'Inactive');
  assert.equal(cohort?.SheetName, 'COHORT: 2026');
  assert.equal(cohort?.DriveRootFolderId, 'folder-1');
  assert.equal(cohort?.FolderPrefix, 'EE ');
  assert.equal(cohort?.FolderSuffix, ' draft');
  assert.equal(cohort?.EEDocTemplateId, 'template-1');
  assert.equal(cohort?.PlanAnchor, '2026-11-15');
  assert.equal(cohort?.PathwaySeeded, true);
  assert.equal(cohort?.customFlag, 'keep-cohort');
});

test('creating a student user from a cohort copies interdisciplinary fields and does not overwrite an existing flag', async () => {
  const store = new MemoryStore();
  await seed(store);
  const app = appFor(store);
  await store.setMember('2026', STUDENT, member({ interdisciplinary: true, interdisciplinarySubject: 'Theatre' }));
  const other = 'new@vsa.example.edu';
  await store.setMember('2026', other, member({
    StudentId: other,
    'Display Name': 'New Student',
    'Student Number': '20260002',
    'Student Email': 'new.mail@vsa.example.edu',
    interdisciplinary: true,
    interdisciplinarySubject: 'Art',
  }));
  const created = await createStudentUsersFromCohort(app, '2026', [other, STUDENT]);
  assert.equal(created.created, 1);
  assert.equal(created.alreadyExists, 1);
  const fresh = await store.get('studentUsers', other);
  assert.equal(fresh?.subject, 'History');
  assert.equal(fresh?.interdisciplinary, true);
  assert.equal(fresh?.interdisciplinarySubject, 'Art');
  const existing = await store.get('studentUsers', STUDENT);
  assert.equal(existing?.interdisciplinary, false);
  assert.equal(existing?.profileNote, 'keep-user');
  assert.equal(existing?.interdisciplinarySubject, 'Theatre');
});

test('a student task save ignores client values for server-owned fields and keeps an unshown note', async () => {
  const store = new MemoryStore();
  await seed(store);
  const app = appFor(store);
  const created = await saveStudentTask(app, '2026', {
    StudentId: STUDENT,
    CreatorType: 'Student',
    Title: 'Check sources',
    Status: 'Pending',
    TaskId: 'forged',
    cohortId: '2027',
    CreatedBy: 'other@vsa.example.edu',
    UpdatedBy: 'other@vsa.example.edu',
    LastUpdated: '2000-01-01T00:00:00.000Z',
    privateNote: 'keep-task',
  }, '');
  const stored = await store.get('studentActionItems', String(created.key));
  assert.notEqual(stored?.TaskId, 'forged');
  assert.equal(stored?.cohortId, '2026');
  assert.equal(stored?.CreatedBy, ADMIN);
  assert.equal(stored?.UpdatedBy, ADMIN);
  assert.notEqual(stored?.LastUpdated, '2000-01-01T00:00:00.000Z');
  assert.equal(stored?.privateNote, 'keep-task');
  await saveStudentTask(app, '2026', {
    StudentId: STUDENT,
    CreatorType: 'Student',
    Title: 'Check sources again',
    Status: 'Pending',
  }, created.key);
  const kept = await store.get('studentActionItems', String(created.key));
  assert.equal(kept?.Title, 'Check sources again');
  assert.equal(kept?.privateNote, 'keep-task');
  assert.equal(kept?.CreatedBy, ADMIN);
});
