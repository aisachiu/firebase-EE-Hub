import { clampEePage, pageFromSearch } from './shared/eePage.js';
import { state } from './shared/state.js';

const SECTION_SLUGS = {
  'my-ee': 'my-ee',
  document: 'document',
  journey: 'journey',
  supervisor: 'supervisor',
  doc: 'document',
  resources: 'resources',
  'my-students': 'students',
  notes: 'notes',
  issues: 'issues',
};

const SECTION_TITLES = {
  'my-ee': 'My EE',
  document: 'My EE',
  journey: 'My EE',
  supervisor: 'My EE',
  resources: 'Resources',
  students: 'My Students',
  notes: 'Notes',
  issues: 'Issues',
};

const ADMIN_PANELS = {
  cohorts: { adminEntity: 'cohorts', title: 'Cohorts' },
  google: { adminEntity: 'driveAccount', title: 'Google account' },
  sheets: { adminEntity: 'sheetSync', title: 'Sheets' },
  students: { adminEntity: 'cohortMembers', title: 'Students in cohorts' },
  pathway: { adminEntity: 'pathway', title: 'Phases & milestones' },
  email: { adminEntity: 'emailNotifications', title: 'Email notifications' },
  server: { adminEntity: 'serverSettings', title: 'Server' },
  'student-tasks': { adminEntity: 'studentTasks', title: 'Student Tasks' },
  'student-pages': { adminEntity: 'studentPages', title: 'Student Pages' },
  'student-users': { adminEntity: 'studentUsers', title: 'Student users' },
  'staff-users': { adminEntity: 'staffUsers', staffPane: 'records', title: 'Staff users' },
  quotas: { adminEntity: 'staffUsers', staffPane: 'quotas', title: 'EE quotas' },
  subjects: { adminEntity: 'subjects', title: 'Subjects' },
  forms: { adminEntity: 'formDesigner', title: 'Milestone forms' },
  resources: { adminEntity: 'resources', title: 'Resources' },
  faqs: { adminEntity: 'faqs', title: 'FAQs' },
  assignments: { adminEntity: 'studentTasks', title: 'Student Tasks' },
};

const ALLOCATION_VIEWS = {
  dashboard: { title: 'Allocation' },
  hod: { title: 'Department' },
  tokens: { title: 'Cohort tokens' },
  settings: { title: 'Student data' },
};

function pureHod(user) {
  const permissions = (user && user.permissions) || {};
  return !!permissions.isHOD && !permissions.canAdmin;
}

let historyMode = 'replace';
let historyInstalled = false;

export function sectionTabs(user, actingAs) {
  const student = !!(user && user.role === 'student');
  const permissions = (user && user.permissions) || {};
  const tabs = student
    ? [['my-ee', 'My EE'], ['resources', 'Resources']]
    : [['students', 'My Students'], ['resources', 'Resources']];
  if (!student && (permissions.isSupervisor || permissions.canAdmin)) {
    tabs.splice(1, 0, ['notes', 'Notes'], ['issues', 'Issues']);
  }
  if (permissions.canAdmin) tabs.push(['allocation', 'Allocation'], ['admin', 'Admin']);
  else if (permissions.isHOD) tabs.push(['allocation', 'Allocation']);
  return tabs;
}

export function isHubAdmin(user) {
  const permissions = (user && user.permissions) || {};
  return !!(permissions.canAdmin || permissions.isAdmin);
}

/** Where to send the browser. Empty means stay on the current path. */
export function maintenanceTarget(settings, user, pathname) {
  if (!settings || !settings.loaded) return '';
  const path = normalizePath(pathname);
  const admin = isHubAdmin(user);
  if (!settings.maintenanceMode && path === '/maintenance') return '/';
  if (settings.maintenanceMode && admin && path === '/maintenance') return '/';
  if (settings.maintenanceMode && !admin && path !== '/maintenance') return '/maintenance';
  return '';
}

function maintenanceBlocksNavigation(appState) {
  const settings = appState && appState.serverSettings;
  if (!settings || !settings.loaded || !settings.maintenanceMode) return false;
  return !isHubAdmin(appState.user);
}

export function normalizePath(pathname) {
  let path = pathname || '/';
  try { path = decodeURI(path); } catch (error) { /* keep the raw path */ }
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  return path || '/';
}

export function matchPath(pathname) {
  const path = normalizePath(pathname);
  if (path === '/') return null;
  if (path === '/allocation') return { section: 'allocation', allocationView: 'dashboard' };
  if (path === '/allocation/hod') return { section: 'allocation', allocationView: 'hod' };
  if (path === '/allocation/tokens') return { section: 'allocation', allocationView: 'tokens' };
  if (path === '/allocation/settings') return { section: 'allocation', allocationView: 'settings' };
  if (path === '/admin/allocation-settings') return { section: 'allocation', allocationView: 'settings' };
  if (path === '/admin') return { section: 'admin', adminEntity: 'cohorts', panel: 'cohorts' };
  if (path.indexOf('/admin/') === 0) {
    const panel = path.slice('/admin/'.length);
    const spec = panel.indexOf('/') === -1 ? ADMIN_PANELS[panel] : null;
    if (!spec) return null;
    return { section: 'admin', adminEntity: spec.adminEntity, staffPane: spec.staffPane || '', panel: panel };
  }
  const staffStudentPrefix = '/my-students/';
  if (path.indexOf(staffStudentPrefix) === 0) {
    const slug = path.slice(staffStudentPrefix.length);
    if (!slug || slug.indexOf('/') !== -1) return null;
    return { section: 'students', studentId: studentIdFromSlug(slug) };
  }
  const section = SECTION_SLUGS[path.slice(1)];
  if (section && path.indexOf('/', 1) === -1) return { section: section };
  return null;
}

function studentIdFromSlug(slug) {
  let value = slug;
  try { value = decodeURIComponent(slug); } catch (error) { /* keep the raw slug */ }
  return String(value || '').trim().toLowerCase();
}

export function pathFromState(appState) {
  const section = appState.section;
  if (section === 'admin') {
    if (appState.adminEntity === 'staffUsers' && appState.staffPane === 'quotas') return '/admin/quotas';
    const panels = Object.keys(ADMIN_PANELS);
    for (let index = 0; index < panels.length; index += 1) {
      const panel = panels[index];
      if (panel === 'quotas') continue;
      if (ADMIN_PANELS[panel].adminEntity === appState.adminEntity) return '/admin/' + panel;
    }
    return '/admin/cohorts';
  }
  if (section === 'allocation') {
    if (appState.allocationView === 'hod' || pureHod(appState.user)) return '/allocation/hod';
    if (appState.allocationView === 'tokens') return '/allocation/tokens';
    if (appState.allocationView === 'settings') return '/allocation/settings';
    return '/allocation';
  }
  if (section === 'students') {
    if (appState.staffStudentId) return '/my-students/' + encodeURIComponent(appState.staffStudentId);
    return '/my-students';
  }
  const slugs = Object.keys(SECTION_SLUGS);
  for (let index = 0; index < slugs.length; index += 1) {
    if (SECTION_SLUGS[slugs[index]] === section) return '/' + slugs[index];
  }
  return appState.user && appState.user.role === 'student' ? '/my-ee' : '/my-students';
}

export function searchForState(appState) {
  if (!appState || !appState.user || appState.user.role !== 'student' || appState.section !== 'my-ee') return '';
  const page = clampEePage(appState.eePage);
  return page ? '?page=' + page : '';
}

export function fallbackSection(appState) {
  if (appState.user && appState.user.role === 'student') return 'my-ee';
  const tabs = sectionTabs(appState.user, appState.actingAs);
  return tabs.length ? tabs[0][0] : 'students';
}

export function titleForState(appState) {
  if (!appState.user) return 'Sign in · EE Hub';
  if (appState.section === 'admin') {
    if (appState.adminEntity === 'staffUsers' && appState.staffPane === 'quotas') return 'EE quotas · EE Hub';
    const panels = Object.keys(ADMIN_PANELS);
    for (let index = 0; index < panels.length; index += 1) {
      const panel = panels[index];
      if (panel !== 'quotas' && ADMIN_PANELS[panel].adminEntity === appState.adminEntity) return ADMIN_PANELS[panel].title + ' · EE Hub';
    }
    return 'Admin · EE Hub';
  }
  if (appState.section === 'allocation') {
    const view = ALLOCATION_VIEWS[appState.allocationView] || ALLOCATION_VIEWS.dashboard;
    return view.title + ' · EE Hub';
  }
  return (SECTION_TITLES[appState.section] || 'EE Hub') + ' · EE Hub';
}

function sectionAllowed(appState, section) {
  if (!appState.user || !section) return false;
  return sectionTabs(appState.user, appState.actingAs).some(function(tab) { return tab[0] === section; });
}

const STUDENT_PAGE = { document: 0, journey: 1, supervisor: 3 };

function rememberStaffStudent(appState, studentId) {
  const next = studentId || '';
  if ((appState.staffStudentId || '') !== next) {
    appState.staffStudentHome = null;
    appState.notesOpen = false;
  }
  appState.staffStudentId = next;
}

export function applyRoute(route, appState) {
  const student = !!(appState.user && appState.user.role === 'student');
  if (student && route && Object.prototype.hasOwnProperty.call(STUDENT_PAGE, route.section)) {
    appState.section = 'my-ee';
    appState.view = 'my-ee';
    appState.studentFocus = '';
    appState.eePage = STUDENT_PAGE[route.section];
    return;
  }
  const allowed = route && sectionAllowed(appState, route.section);
  if (!allowed) {
    const section = fallbackSection(appState);
    appState.section = section;
    appState.view = section;
    appState.studentFocus = '';
    rememberStaffStudent(appState, '');
    return;
  }
  appState.section = route.section;
  appState.view = route.section;
  appState.studentFocus = '';
  rememberStaffStudent(appState, route.section === 'students' ? (route.studentId || '') : '');
  if (route.section === 'admin') {
    appState.adminEntity = route.adminEntity;
    if (route.panel === 'quotas') appState.staffPane = 'quotas';
    else if (route.panel === 'staff-users') appState.staffPane = 'records';
  }
  if (route.section === 'allocation') {
    const requested = route.allocationView || 'dashboard';
    appState.allocationView = pureHod(appState.user) ? 'hod' : requested;
  }
}

export function applyLocation() {
  const route = matchPath(window.location.pathname);
  applyRoute(route, state);
  if (state.section !== 'my-ee') return;
  const fromQuery = pageFromSearch(window.location.search);
  if (fromQuery !== null) state.eePage = fromQuery;
  else if (!route || route.section === 'my-ee') state.eePage = 0;
}

export const PROVISIONING_LEAVE_WARNING = 'Google Workspace provisioning is currently in progress. Leaving this page will stop the process. Are you sure you want to leave?';

let beforeUnloadInstalled = false;

export function provisioningBeforeUnload(event) {
  if (!state.isProvisioning) return;
  if (event) {
    event.preventDefault();
    event.returnValue = PROVISIONING_LEAVE_WARNING;
  }
  return PROVISIONING_LEAVE_WARNING;
}

export function installProvisioningLeaveGuard() {
  if (beforeUnloadInstalled) return;
  const host = globalThis.window;
  if (!host || typeof host.addEventListener !== 'function') return;
  beforeUnloadInstalled = true;
  host.addEventListener('beforeunload', provisioningBeforeUnload);
}

function dismissProvisioningModal() {
  const doc = globalThis.document;
  if (!doc || typeof doc.getElementById !== 'function') return;
  const modal = doc.getElementById('provision-modal');
  if (!modal) return;
  modal.hidden = true;
  modal.innerHTML = '';
  modal.onclick = null;
}

export function confirmProvisioningLeave() {
  if (!state.isProvisioning) return true;
  const ask = globalThis.confirm;
  if (typeof ask !== 'function') return true;
  if (!ask(PROVISIONING_LEAVE_WARNING)) return false;
  state.provisionRun += 1;
  state.isProvisioning = false;
  state.driveBusy = false;
  dismissProvisioningModal();
  return true;
}

export function requestPush() {
  if (!confirmProvisioningLeave()) return false;
  historyMode = 'push';
  return true;
}

export function syncHistory() {
  if (!state.user) return;
  const path = pathFromState(state);
  const title = titleForState(state);
  document.title = title;
  const search = searchForState(state);
  const next = path + search + window.location.hash;
  const current = window.location.pathname + window.location.search + window.location.hash;
  if (next !== current) {
    const data = { eeHub: path };
    if (historyMode === 'push') window.history.pushState(data, '', next);
    else window.history.replaceState(data, '', next);
  }
  historyMode = 'replace';
}

export function installHistory(onNavigate) {
  if (historyInstalled) return;
  historyInstalled = true;
  installProvisioningLeaveGuard();
  window.addEventListener('popstate', function() {
    if (state.user && !confirmProvisioningLeave()) {
      const path = pathFromState(state);
      window.history.pushState({ eeHub: path }, '', path + searchForState(state) + window.location.hash);
      return;
    }
    historyMode = 'pop';
    if (state.user && !maintenanceBlocksNavigation(state)) applyLocation();
    onNavigate();
  });
}
