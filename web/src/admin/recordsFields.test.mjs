import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createServer } from 'vite';

function installDocument() {
  const dialog = {
    hidden: true,
    dataset: {},
    innerHTML: '',
    onclick: null,
    querySelectorAll() { return []; },
    querySelector() { return null; },
  };
  const previous = globalThis.document;
  globalThis.document = {
    activeElement: null,
    body: {},
    getElementById(id) { return id === 'form-dialog' ? dialog : null; },
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    contains() { return false; },
  };
  return {
    dialog,
    restore() {
      if (previous === undefined) delete globalThis.document;
      else globalThis.document = previous;
    },
  };
}

test('cohort student and student user editors include interdisciplinary fields and skip read-only fields', async () => {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
  try {
    const records = await server.ssrLoadModule('/src/admin/records.js');
    const schemaMod = await server.ssrLoadModule('/../functions/src/schema.ts');
    const stateMod = await server.ssrLoadModule('/src/shared/state.js');
    const state = stateMod.state;

    function openRecord(entity, record, extraFields) {
      const schema = schemaMod.adminSchema(entity, []);
      if (extraFields) schema.fields = schema.fields.concat(extraFields);
      const previousEntity = state.adminEntity;
      const previousData = state.adminData;
      const previousEditing = state.editingRecord;
      const previousKey = state.originalKey;
      state.adminEntity = entity;
      state.adminData = { schema, records: record ? [record] : [] };
      const dom = installDocument();
      try {
        records.openEditor(record || null);
        return dom.dialog.innerHTML;
      } finally {
        dom.restore();
        state.adminEntity = previousEntity;
        state.adminData = previousData;
        state.editingRecord = previousEditing;
        state.originalKey = previousKey;
      }
    }

    const member = openRecord('cohortMembers', {
      StudentId: 'jamie@vsa.example.edu',
      'Display Name': 'Jamie Wong',
      subject: 'History',
      interdisciplinary: true,
      interdisciplinarySubject: 'Theatre',
    }, [{ name: 'laterNote', type: 'text', label: 'Later note', form: false }]);
    assert.match(member, /data-field="interdisciplinary"/);
    assert.match(member, /Interdisciplinary EE/);
    assert.match(member, /type="checkbox"[^>]*data-field="interdisciplinary"[^>]*checked/);
    assert.match(member, /data-field="interdisciplinarySubject"/);
    assert.match(member, /Second subject/);
    assert.match(member, /value="Theatre"/);
    assert.match(member, /EE subject/);
    assert.match(member, /data-field="subject"/);
    assert.match(member, /data-field="laterNote"/);
    assert.match(member, /Later note/);
    assert.equal(schemaMod.isAdminEditorField(schemaMod.fieldConfig('cohortMembers', 'interdisciplinary')), true);
    assert.equal(schemaMod.isAdminEditorField(schemaMod.fieldConfig('studentUsers', 'subject')), true);

    const user = openRecord('studentUsers', {
      StudentId: 'jamie@vsa.example.edu',
      DisplayName: 'Jamie Wong',
      subject: 'History',
      interdisciplinary: false,
      interdisciplinarySubject: 'Art',
    });
    assert.match(user, /data-field="subject"/);
    assert.match(user, /EE subject/);
    assert.match(user, /value="History"/);
    assert.match(user, /data-field="interdisciplinary"/);
    assert.match(user, /Interdisciplinary EE/);
    assert.doesNotMatch(user, /data-field="interdisciplinary"[^>]*checked/);
    assert.match(user, /data-field="interdisciplinarySubject"/);
    assert.match(user, /value="Art"/);

    const cohort = openRecord('cohorts', {
      Cohort: '2026',
      SheetName: 'COHORT: 2026',
      Status: 'Active',
      DriveRootFolderId: 'folder-1',
      FolderPrefix: 'EE ',
    });
    assert.match(cohort, /data-field="SheetName"[^>]*disabled/);
    assert.match(cohort, /data-field="Status"/);
    assert.doesNotMatch(cohort, /data-field="DriveRootFolderId"/);
    assert.doesNotMatch(cohort, /data-field="FolderPrefix"/);
    assert.doesNotMatch(cohort, /data-field="FolderSuffix"/);
    assert.doesNotMatch(cohort, /data-field="EEDocTemplateId"/);

    const resource = openRecord('resources', { 'Resource ID': 'res-1', Title: 'Guide' }, [
      { name: 'Shelf code', type: 'text', label: 'Shelf code' },
      { name: 'Internal tally', type: 'number', label: 'Internal tally', readOnly: true },
    ]);
    assert.match(resource, /data-field="Title"/);
    assert.match(resource, /data-field="Shelf code"/);
    assert.match(resource, /Shelf code/);
    assert.doesNotMatch(resource, /data-field="Internal tally"/);
    assert.match(resource, /data-field="Resource ID"/);

    const pathway = fs.readFileSync(new URL('./pathway.js', import.meta.url), 'utf8');
    ['phases', 'milestoneTemplates'].forEach(function(entity) {
      schemaMod.APP_TABLES[entity].fields.filter(function(field) { return schemaMod.isAdminEditorField(field); }).forEach(function(field) {
        assert.match(pathway, new RegExp(field.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      });
    });
  } finally {
    await server.close();
  }
});
