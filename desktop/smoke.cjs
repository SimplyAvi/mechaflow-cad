// Driven by scripts/desktop-smoke.mjs against a throwaway workspace folder: the real
// renderer, preload bridge and main-process storage, with no window shown.

/** Runs in the page. `until` polls, `press` clicks an enabled button by its name. */
const helpers = `
  const until = (what, check) => new Promise((resolve, reject) => {
    const deadline = Date.now() + 15000;
    const poll = () => {
      const found = check();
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

module.exports = async function runSmoke(window, appName) {
  await waitForSelector(window, '.precision-app [role="toolbar"]');
  const viewport = await window.webContents.executeJavaScript(
    "document.querySelector('.precision-error') ? 'unavailable' : 'ready'",
  );
  console.log(`${appName} rendered the 3D workspace (viewport ${viewport})`);

  await inPage(window, 'two isolated projects', `
    await current('My project');
    await press('New part', '.precision-ribbon');
    await press('Save', '.precision-ribbon');
    await saved('Part 1');

    document.querySelector('.project-trigger').click();
    await press('New project…', '.project-menu');
    await nameProject('Smoke second', 'Create project', 'A second project for the smoke test');
    await expectDocuments([]);
    await press('New assembly', '.precision-ribbon');
    await press('Save', '.precision-ribbon');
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
