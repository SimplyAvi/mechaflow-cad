// Driven by scripts/desktop-smoke.mjs against throwaway workspace folders: the real
// renderer, preload bridge and main-process storage, with no window shown. One run
// exports a project bundle; a second, on an empty workspace, opens it.
const fs = require('node:fs');

/** Runs in the page. `until` polls, `press` clicks an enabled button by its name. */
const helpers = `
  const until = (what, check) => new Promise((resolve, reject) => {
    const deadline = Date.now() + 15000;
    // A check may be async: wait for its answer, not for the promise.
    const poll = async () => {
      let found;
      try { found = await check(); } catch (error) { reject(error); return; }
      if (found) resolve(found);
      else if (Date.now() > deadline) reject(new Error('timed out waiting for ' + what));
      else setTimeout(poll, 50);
    };
    poll();
  });
  const label = (element) => (element.getAttribute('aria-label')
    || element.getAttribute('aria-labelledby')?.split(' ').map((id) => document.getElementById(id)?.textContent).join(' ')
    || element.textContent).trim();
  const press = async (name, scope = 'body') => (await until('button ' + name, () =>
    [...document.querySelectorAll(scope + ' button')].find((button) =>
      label(button) === name && !button.disabled && button.getAttribute('aria-disabled') !== 'true'))).click();
  const current = (project) => until('project ' + project, () =>
    document.querySelector('.project-trigger:not([aria-disabled])')?.getAttribute('aria-label') === 'Switch project, ' + project);
  const switchTo = async (project) => {
    document.querySelector('.project-trigger').click();
    await press(project, '.project-menu');
    await current(project);
  };
  const fill = (field, value) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const nameProject = async (name, submit, purpose) => {
    fill(await until('the name field', () => document.querySelector('.project-dialog input')), name);
    // Only a new project is asked what it is for.
    if (purpose) fill(document.querySelector('.project-dialog textarea'), purpose);
    await press(submit, '.project-dialog');
    await current(name);
  };
  const documents = () => [...document.querySelectorAll('.document-tab-name')].map((tab) => tab.textContent);
  const expectDocuments = (names) => until('documents ' + names.join(', '), () => documents().join('|') === names.join('|'));
  const saved = (name) => until(name + ' saved', () =>
    document.querySelector('.precision-status [role="status"]')?.textContent.startsWith('Saved ' + name + ' '));
`;

const waitForSelector = (window, selector) => window.webContents.executeJavaScript(`new Promise((resolve, reject) => {
  const deadline = Date.now() + 15000;
  const check = () => {
    if (document.querySelector(${JSON.stringify(selector)})) resolve(true);
    else if (Date.now() > deadline) reject(new Error('timed out'));
    else setTimeout(check, 100);
  };
  check();
})`).catch(() => { throw new Error(`Desktop smoke did not find ${selector}`); });

const inPage = (window, what, body) => window.webContents.executeJavaScript(`(async () => { ${helpers} ${body} return true; })()`)
  .catch((error) => { throw new Error(`Desktop smoke did not find ${what}: ${error.message}`); });

/** Save the next download to `target`, as choosing it in the save dialog would. */
const saveDownload = (window, target) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('Desktop smoke saw no download')), 15000);
  window.webContents.session.once('will-download', (_event, item) => {
    item.setSavePath(target);
    item.once('done', (_done, state) => {
      clearTimeout(timer);
      if (state === 'completed') resolve();
      else reject(new Error(`Desktop smoke download was ${state}`));
    });
  });
});

/** Open an exported bundle on a workspace that has never seen its project. */
async function openBundle(window, appName, bundle) {
  const data = fs.readFileSync(bundle).toString('base64');
  await inPage(window, 'the imported project', `
    await current('My project');
    const input = await until('the bundle input', () => document.querySelector('input[aria-label="Import project bundle file"]'));
    const bytes = Uint8Array.from(atob('${data}'), (character) => character.charCodeAt(0));
    const chosen = new DataTransfer();
    chosen.items.add(new File([bytes], 'smoke.mfbundle.json'));
    input.files = chosen.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await current('Smoke renamed');
    await expectDocuments(['Assembly 1']);
    await press('Files', '.dock-views');
    await until('the pinned part as up to date', () => [...document.querySelectorAll('.browser-reference')]
      .some((row) => row.textContent.includes('M5') && row.textContent.includes('Up to date')));
  `);
  console.log(`${appName} opened an exported bundle in a new workspace`);
}

module.exports = async function runSmoke(window, appName, { packaged = false } = {}) {
  await waitForSelector(window, '.precision-app [role="toolbar"]');
  if (process.env.MECHAFLOW_SMOKE_IMPORT) return openBundle(window, appName, process.env.MECHAFLOW_SMOKE_IMPORT);
  const viewport = await window.webContents.executeJavaScript(
    "document.querySelector('.precision-error') ? 'unavailable' : 'ready'",
  );
  console.log(`${appName} rendered the 3D workspace (viewport ${viewport})`);

  // The window's own solver client, built with the launch token, must reach the solver the launcher
  // started, and the same address without the token must be refused.
  if (process.env.MECHAFLOW_SMOKE_SOLVER === 'started') {
    await inPage(window, 'the solver with the launch token', `
      const { createSolverApi, solverBaseUrl, SolverUnreachable } = await import('/src/solver/api.ts');
      // The launcher opens the window without waiting for the solver, so ask until it answers.
      const answered = async () => {
        try { return await createSolverApi().status(); } catch (error) {
          if (!(error instanceof SolverUnreachable)) throw error;
          return null;
        }
      };
      const status = await until('the solver to answer', answered);
      if (!status || typeof status !== 'object') throw new Error('the solver status was empty');
      const refused = await fetch(solverBaseUrl() + '/api/solver/status');
      if (refused.status !== 401) throw new Error('the solver answered ' + refused.status + ' without the token');
    `);
    console.log(`${appName} reached the solver with the launch token and was refused without it`);
  } else if (process.env.CI && !packaged) {
    // CI installs the backend, so a launcher that started no solver there is a fault. The installed
    // app has no launcher and carries no solver, so there is nothing for it to have started.
    throw new Error('The launcher did not start the solver, so the launch token was not exercised. Install the backend with: pip install -e .');
  }

  await inPage(window, 'two isolated projects', `
    await current('My project');
    await press('New part', '.precision-commands');
    await press('Save', '.precision-commands');
    await saved('Part 1');

    document.querySelector('.project-trigger').click();
    await press('New project…', '.project-menu');
    await nameProject('Smoke second', 'Create project', 'A second project for the smoke test');
    await expectDocuments([]);
    await press('New assembly', '.precision-commands');
    await press('Save', '.precision-commands');
    await saved('Assembly 1');

    await switchTo('My project');
    await expectDocuments(['Part 1']);
    await switchTo('Smoke second');
    await expectDocuments(['Assembly 1']);
  `);
  await inPage(window, 'the renamed project', `
    document.querySelector('.project-trigger').click();
    await press('Rename Smoke second…', '.project-menu');
    await nameProject('Smoke renamed', 'Rename project');
    await expectDocuments(['Assembly 1']);
    await switchTo('My project');
    await switchTo('Smoke renamed');
    await expectDocuments(['Assembly 1']);
  `);
  console.log(`${appName} renamed a project and kept its documents`);
  await inPage(window, 'a standard part in the assembly', `
    await press('Standard parts', '.precision-commands');
    fill(await until('the part search', () => document.querySelector('.parts-find input')), 'M5 × 16 socket');
    (await until('the screw', () => document.querySelector('.parts-list [role="option"]'))).click();
    await press('Insert', '.parts-insert');
    await press('Place', '.placement-bar');
    await press('Save', '.precision-commands');
    await saved('Assembly 1');
  `);
  if (process.env.MECHAFLOW_SMOKE_EXPORT) {
    const download = saveDownload(window, process.env.MECHAFLOW_SMOKE_EXPORT);
    await inPage(window, 'the export command', `
      document.querySelector('.project-trigger').click();
      await press('Export Smoke renamed bundle…', '.project-menu');
    `);
    await download;
    console.log(`${appName} exported the project as a bundle`);
  }
  // The folder remembers which project was active and what it holds.
  await new Promise((resolve) => { window.webContents.once('did-finish-load', resolve); window.webContents.reload(); });
  await waitForSelector(window, '.precision-app [role="toolbar"]');
  await inPage(window, 'the reopened project', `
    await current('Smoke renamed');
    await expectDocuments(['Assembly 1']);
  `);
  console.log(`${appName} opened a workspace with two projects and kept them apart`);

  const cockpit = await window.webContents.executeJavaScript(
    "[...document.querySelectorAll('.precision-app a')].find((link) => link.textContent === 'Classic cockpit').href",
  );
  await window.loadURL(cockpit);
  await waitForSelector(window, '.workspace-topbar');
  await inPage(window, 'the active project in the cockpit', "await current('Smoke renamed');");
  console.log(`${appName} rendered the classic cockpit`);
};
