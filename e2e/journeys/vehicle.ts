import { readFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import type { Journey, Step, StepContext } from '../gate/types';
import { parseCsv } from '../../src/csv';
import * as shared from './shared';

/* The second domain (decision D8): the same front door, part tree, proposal queue and report,
 * for a car that has to reach a speed. What can be screened says so; what cannot, says that. */

export const combustion = /combustion/i;
const electric = /electric/i;
export const sentence = 'A road car that reaches 240 km/h';
const recorded: shared.Recorded[] = [
  ['Design type', 'Car', 'Inferred'],
  ['Top speed', '240 km/h', 'You said'],
  ['Acceleration from rest', '10 s to 100 km/h', 'Assumed'],
  ['Mass budget', '1400 kg', 'Assumed'],
  ['Peak power', '100 kW', 'Assumed'],
];

/** A new car in the workspace: its requirements recorded and its part tree waiting for review. */
const startCar = async (context: StepContext, kind = combustion, statement = sentence): Promise<void> => {
  const { page } = context;
  await shared.openWorkspace(context);
  await page.getByRole('button', { name: 'New design…' }).click();
  const dialog = page.getByRole('dialog', { name: 'New design' });
  await shared.stateSentence(dialog, statement, 'Continue');
  await dialog.getByRole('radio', { name: kind }).check();
  await dialog.getByRole('button', { name: 'Create blank design' }).click();
};

const acceptTree = async ({ page }: StepContext): Promise<Locator> => {
  await page.getByRole('region', { name: /proposed (part|system) tree/i }).getByRole('button', { name: /^Accept all \d+$/ }).click();
  return shared.systemTree(page);
};

const openAnalyses = async ({ page, expect }: StepContext): Promise<Locator> => {
  await shared.ribbonTab(page, 'Analyze');
  await shared.documentCommand(page, 'Analyses').click();
  const panel = page.getByRole('region', { name: 'Analyses', exact: true });
  await expect(panel).toBeVisible();
  return panel;
};

/** The card of one analysis, found by its heading in one of the panel's lists. */
const card = ({ page }: StepContext, panel: Locator, list: 'Screening checks' | 'Not analyzed', name: string): Locator =>
  panel.getByRole('list', { name: list }).getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) });

const type = async (panel: Locator, label: string, value: string): Promise<void> => {
  const field = panel.getByRole('textbox', { name: label, exact: true });
  await field.fill(value);
  await field.press('Enter');
};

const screening: Step = {
  id: 'car.screening',
  title: 'Top speed, acceleration and mass are screened against the requirements, and answer to what is changed',
  run: async (context) => {
    const { expect } = context;
    await startCar(context);
    const panel = await openAnalyses(context);
    const speed = card(context, panel, 'Screening checks', 'Top speed');
    // Drag and rolling resistance take all of 100 kW at 207 km/h; 240 km/h takes 153 kW.
    for (const fact of ['Analytic screening', '207 km/h at best', 'Falls short', 'at least 153 kW']) await expect(speed).toContainText(fact);
    await expect(card(context, panel, 'Screening checks', 'Acceleration')).toContainText('Within reach');
    const mass = card(context, panel, 'Screening checks', 'Mass budget');
    await expect(mass).toContainText('Not judged');

    await type(panel, 'Peak power', '170');
    await expect(speed).toContainText('Within reach');
    await type(panel, 'Mass estimate', '1500');
    await expect(mass).toContainText('Over budget');
    await type(panel, 'Drag coefficient (Cd)', '0.6');
    await expect(speed).toContainText('Falls short');
    await panel.getByRole('textbox', { name: 'Why this drag coefficient (cd)' }).fill('An open, boxy body.');
    await panel.getByRole('textbox', { name: 'Why this drag coefficient (cd)' }).blur();

    await shared.saveAndReload(context);
    await openAnalyses(context);
    await expect(panel.getByRole('textbox', { name: 'Peak power', exact: true })).toHaveValue('170');
    await expect(panel.getByRole('textbox', { name: 'Drag coefficient (Cd)', exact: true })).toHaveValue('0.6');
    await expect(panel.getByRole('textbox', { name: 'Why this drag coefficient (cd)' })).toHaveValue('An open, boxy body.');
    await expect(speed).toContainText('Falls short');
    await shared.leaveForCockpit(context);
  },
};

const unsupported: Step = {
  id: 'car.unsupported',
  title: 'Combustion, thermal, drivetrain dynamics and crash are shown as unsupported, with no figure or verdict',
  run: async (context) => {
    const { page, expect } = context;
    await startCar(context);
    const panel = await openAnalyses(context);
    for (const name of ['Combustion', 'Emissions and fuel economy', 'Thermal and cooling', 'Drivetrain dynamics', 'Crash safety']) {
      await expect(card(context, panel, 'Not analyzed', name)).toContainText('Unsupported');
    }
    const list = panel.getByRole('list', { name: 'Not analyzed' });
    // The verdicts and results a screened check would carry.
    await expect(list).not.toContainText(/Within reach|Within budget|Falls short|Over budget|at best/);
    await expect(list.getByRole('textbox')).toHaveCount(0);
    await expect(card(context, panel, 'Not analyzed', 'Emissions and fuel economy').getByRole('link', { name: /40 CFR Part 86/ }))
      .toHaveAttribute('href', /^https:\/\/www\.ecfr\.gov\//);
    await panel.getByRole('button', { name: 'Close analyses' }).click();
    await expect(panel).toHaveCount(0);
    await expect(shared.documentCommand(page, 'Analyses')).toHaveAttribute('aria-expanded', 'false');
    await shared.leaveForCockpit(context);
  },
};

const electricCar: Step = {
  id: 'car.electric',
  title: 'An electric car gets a motor and battery instead of an engine, and its own unsupported analyses',
  run: async (context) => {
    const { page, expect } = context;
    await startCar(context, electric, 'An electric car with a top speed of 150 km/h');
    const proposed = page.getByRole('region', { name: /proposed (part|system) tree/i });
    await expect(proposed.getByRole('treeitem', { name: 'Traction battery pack', exact: true })).toBeVisible();
    await expect(proposed.getByRole('treeitem', { name: 'Engine block', exact: true })).toHaveCount(0);
    await acceptTree(context);
    const panel = await openAnalyses(context);
    await expect(card(context, panel, 'Not analyzed', 'Energy use and range')).toContainText('Unsupported');
    await expect(card(context, panel, 'Not analyzed', 'Combustion')).toHaveCount(0);
    await shared.leaveForCockpit(context);
  },
};

const partAnalyses: Step = {
  id: 'car.part-analyses',
  title: 'Each part of the tree lists the analyses that bear on it, with how far each can be trusted',
  run: async (context) => {
    const { page, expect } = context;
    await startCar(context);
    const tree = await acceptTree(context);
    await tree.getByRole('treeitem', { name: 'Engine block', exact: true }).press('Enter');
    const rows = page.getByRole('region', { name: 'Selected node' })
      .getByRole('list', { name: 'Analyses that bear on it' }).getByRole('listitem');
    await expect(rows.filter({ hasText: 'Mass budget' })).toContainText('Analytic screening');
    await expect(rows.filter({ hasText: 'Thermal and cooling' })).toContainText('Unsupported');
    await shared.leaveForCockpit(context);
  },
};

const massRollUp: Step = {
  id: 'car.mass-budget',
  title: 'The mass of a modeled part counts against the budget as soon as it is placed',
  run: async (context) => {
    const { page, expect } = context;
    // 2000 × 1000 × 300 mm of aluminum at 2700 kg/m³ is 1620 kg: a slab heavy enough to break the budget on its own.
    const slab = 'Chassis billet';
    await shared.openWorkspace(context);
    await shared.modelLink(context, { name: slab, size: [2000, 1000, 300] });
    await startCar(context);
    await shared.insertSaved(page, shared.aluminumPart(slab));
    const mass = card(context, await openAnalyses(context), 'Screening checks', 'Mass budget');
    for (const fact of ['1,620 kg already placed', 'Over budget']) await expect(mass).toContainText(fact);
    await shared.leaveForCockpit(context);
  },
};

const crossReference: Step = {
  id: 'car.cross-reference',
  title: 'An EPA emissions rule is found, linked to the design and judged with a reason that survives a reload',
  run: async (context) => {
    const { page, expect } = context;
    await startCar(context);
    const requirements = await shared.requirementList(page);
    await requirements.getByRole('button', { name: 'Link a reference to Design type' }).click();
    const panel = page.getByRole('complementary', { name: 'References' });
    await panel.getByRole('searchbox', { name: 'Search references' }).fill('emissions 86');
    const rule = 'Emissions from new and in-use highway vehicles and engines';
    await panel.getByRole('button', { name: `Link ${rule}` }).click();
    await expect(panel.getByRole('link', { name: /Official source for 40 CFR Part 86/ }))
      .toHaveAttribute('href', /^https:\/\/www\.ecfr\.gov\//);
    await panel.getByRole('combobox', { name: `Compliance with ${rule}` }).selectOption('does-not-meet');
    const reason = 'Nothing here tests emissions; a certification cycle is still needed.';
    await panel.getByRole('textbox', { name: `Reason for ${rule}` }).fill(reason);
    await panel.getByRole('button', { name: 'Record' }).click();
    const judged = requirements.getByRole('button', { name: `${rule}: Does not meet` });
    await expect(judged).toBeVisible();
    await shared.saveAndReload(context);
    await shared.showTab(page, 'Requirements');
    await judged.click();
    await expect(panel.getByRole('textbox', { name: `Reason for ${rule}` })).toHaveValue(reason);
    await shared.leaveForCockpit(context);
  },
};

const report: Step = {
  id: 'car.rationale-report',
  title: 'The rationale report carries each check, its trust level, its assumptions and what is not analyzed',
  run: async (context) => {
    const { page, expect, outputPath } = context;
    await startCar(context);
    // The report covers every design in the project, so this one gets a name to be found by.
    const car = 'Screened car';
    await shared.nameDocument(context, car);
    const panel = await openAnalyses(context);
    await type(panel, 'Mass estimate', '1350');
    await panel.getByRole('button', { name: 'Open the rationale report' }).click();
    const article = page.getByRole('article', { name: /design rationale/i });
    await expect(article.getByRole('heading', { name: 'Analyses and how far to trust them' })).toBeVisible();
    const checks = article.getByRole('table', { name: `Screening checks of ${car}`, exact: true });
    await expect(checks.getByRole('row').filter({ hasText: 'Top speed' })).toContainText('Analytic screening');
    await expect(checks.getByRole('row').filter({ hasText: 'Top speed' })).toContainText('Falls short');
    await expect(article.getByRole('table', { name: `Figures the checks of ${car} use`, exact: true }).getByRole('row').filter({ hasText: 'Mass estimate' }))
      .toContainText('You set');
    await expect(article.getByRole('table', { name: `Not analyzed for ${car}`, exact: true }).getByRole('row').filter({ hasText: 'Crash safety' }))
      .toContainText('Unsupported');

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download Markdown' }).click();
    const file = outputPath('car-design-rationale.md');
    await (await download).saveAs(file);
    const markdown = readFileSync(file, 'utf8');
    for (const part of ['## Analyses and how far to trust them', 'Analytic screening', 'Unsupported', 'https://www.ecfr.gov/']) {
      expect(markdown).toContain(part);
    }
    await page.getByRole('button', { name: 'Close report' }).click();
    await shared.leaveForCockpit(context);
  },
};

/* Taking a car's parts further: solving them, choosing how to make them and who can. */

const solverResult: Step = {
  id: 'car.solver-result',
  title: 'A highly stressed car part is solved, and its analysis is labeled a solver result',
  pending: 'F9',
  run: async (context) => {
    const { page, expect } = context;
    await startCar(context);
    const tree = await acceptTree(context);
    await tree.getByRole('treeitem', { name: 'Wheel hub', exact: true }).press('Enter');
    await expect(page.getByRole('region', { name: 'Selected node' }).getByRole('list', { name: 'Analyses that bear on it' })
      .getByRole('listitem').filter({ hasText: 'Part stress' })).toContainText('Solver result');
  },
};

const fabrication: Step = {
  id: 'car.fabrication',
  title: 'A way to make a car part is recommended with its reason and source',
  run: async (context) => {
    const { page, expect } = context;
    await startCar(context);
    const tree = await acceptTree(context);
    await tree.getByRole('treeitem', { name: 'Wheel hub', exact: true }).press('Enter');
    await page.getByRole('region', { name: 'Selected node' }).getByRole('button', { name: /recommend fabrication/i }).click();
    const advice = page.getByRole('article', { name: /forg|machin|cast/i }).first();
    await expect(advice).toContainText(/because/i);
    await expect(advice.getByRole('link', { name: /Forging/ })).toHaveAttribute('href', /^https:\/\//);
    await expect(advice).toContainText('Rule of thumb');
  },
};

const sourcing: Step = {
  id: 'car.sourcing',
  title: 'Shops that can make or supply the parts of the car are ranked',
  run: async (context) => {
    const { page, expect } = context;
    const blank = 'Hub carrier';
    await shared.openWorkspace(context);
    await shared.modelLink(context, { name: blank, size: [120, 80, 30] });
    await page.getByRole('combobox', { name: 'Manufacturing process' }).selectOption({ label: 'CNC milling' });
    await shared.saveDocumentNamed(context, blank);
    await startCar(context);
    await acceptTree(context);
    await shared.insertSaved(page, shared.aluminumPart(blank));

    await shared.documentCommand(page, 'Sourcing').click();
    const view = page.getByRole('region', { name: /sourcing/i });
    await shared.importShops(context);
    const ranked = view.getByRole('list', { name: /shops ranked/i }).getByRole('listitem');
    await expect(ranked).toHaveCount(3);
    await expect(ranked.first()).toContainText('Synthetic Mill Room');
    await expect(ranked.first()).toContainText('Can make 1 of 1 part');
    await expect(view).toContainText(/Not modeled yet, so no shop can be matched: .*Wheel hub/);
    await view.getByRole('button', { name: 'Close sourcing' }).click();
    await shared.leaveForCockpit(context);
  },
};

/* The MF-1 car in the car lab: its whole parts list, which a plant builds from, its engine and its controls. */

const carSystems = ['Body and closures', 'Suspension and steering', 'Brakes', 'Wheels and tires', 'Engine', 'Clutch, gearbox and drive shafts',
  'Fuel system', 'Exhaust and emissions', 'Cooling and climate', 'Electrical system', 'Driver and service controls', 'Interior and safety', 'Fluids'];

export type CarLabStep = 'The car and its parts' | 'Engine' | 'Drag and top speed' | 'Fuel on drive cycles' | 'Drive it' | 'Service';
export const carLabStep = (lab: Locator, step: CarLabStep): Locator => lab.getByRole('navigation', { name: 'Car lab steps' }).getByRole('button', { name: step });
export const goToStep = async ({ expect }: StepContext, lab: Locator, step: CarLabStep): Promise<void> => {
  await carLabStep(lab, step).click();
  await expect(carLabStep(lab, step)).toHaveAttribute('aria-current', 'step');
};

/** The car lab's tab among the open documents. */
export const labTab = (page: Page): Locator => page.getByRole('navigation', { name: 'Open documents' }).getByRole('button', { name: 'Car lab', exact: true });
/** Closes the car lab with its tab's close button. */
const closeCarLab = (lab: Locator): Promise<void> => lab.page().getByRole('navigation', { name: 'Open documents' }).getByRole('button', { name: 'Close Car lab' }).click();

/** The car lab opens at its first step. */
export const openCarLab = async ({ page, expect }: StepContext): Promise<Locator> => {
  await shared.ribbonTab(page, 'Analyze');
  await shared.documentCommand(page, 'Car lab').click();
  const lab = page.getByRole('region', { name: 'Car lab' });
  await expect(carLabStep(lab, 'The car and its parts')).toHaveAttribute('aria-current', 'step');
  return lab;
};

/** The figures of a list of them, by label: the figure alone, without the note under it. */
export const figuresIn = (scope: Locator): Promise<Record<string, string>> => scope.locator('dt').evaluateAll(terms => Object.fromEntries(terms.map(term =>
  [term.textContent!.trim(), term.nextElementSibling!.firstChild!.textContent!.trim()])));
/** The numbers in a figure, in the order they read: "154 N·m at 4,750 rpm" is 154 and 4750. */
const numbersIn = (shown: string): number[] => shown.replace(/,/g, '').match(/\d+(\.\d+)?/g)!.map(Number);
const numberIn = (shown: string): number => numbersIn(shown)[0];

type EngineView = 'Design sheet' | 'Cycle' | 'Curves and efficiency map';
export const engineView = (lab: Locator, view: EngineView): Locator => lab.getByRole('tablist', { name: 'Engine views' }).getByRole('tab', { name: view, exact: true });
/** A new car in the car lab, at the Engine step, on one of its views. */
const openEngineView = async (context: StepContext, view: EngineView): Promise<Locator> => {
  await startCar(context);
  const lab = await openCarLab(context);
  await goToStep(context, lab, 'Engine');
  await engineView(lab, view).click();
  await context.expect(engineView(lab, view)).toHaveAttribute('aria-selected', 'true');
  return lab;
};
/** How long a card that needs the engine's map is waited for, in ms. The map is seconds of the page's own work, and how
 * many depends on the machine, where any other wait is given 10 s. */
export const MAP_WAIT_MS = 30_000;
const simulated = async ({ expect }: StepContext, card: Locator): Promise<void> => {
  await expect(card.getByText('simulated', { exact: true })).toBeVisible();
};

interface ScreenLine { system: string; number: string; name: string; quantity: number; lineKg: number; material: string; process: string; source: string }

type TableView = 'Structured' | 'Flattened';
export const tableView = (lab: Locator, view: TableView): Locator => lab.getByRole('group', { name: 'Table view' }).getByRole('button', { name: view, exact: true });
/** The search of the parts list. Its description is the line under it that says how many lines are left and in what order. */
export const partSearch = (lab: Locator): Locator => lab.getByRole('searchbox', { name: 'Find a part, number or material' });
export const allParts = (lab: Locator): Locator => lab.getByRole('table', { name: 'All parts', exact: true });
export const partsOf = (lab: Locator, system: string): Locator => lab.getByRole('table', { name: `Parts of ${system}`, exact: true });
/** The rows of a parts table that are lines: each has cells, where the header row and an assembly's heading have none. */
export const lineRows = (table: Locator): Locator => table.getByRole('row').filter({ has: table.page().getByRole('cell') });

/** The lines of the Flattened view as they read on screen, in the order shown. */
export const flattenedLines = async (lab: Locator): Promise<ScreenLine[]> => {
  const rows = await allParts(lab).locator('tbody tr').evaluateAll(found => found.map(row => [...row.children].map(cell => (cell as HTMLElement).innerText.trim())));
  return rows.map(cells => ({ number: cells[0], name: cells[1].split('\n')[0], system: cells[2], quantity: Number(cells[3]), lineKg: Number(cells[5].replace(/,/g, '')),
    material: cells[6], process: cells[7], source: cells[8] }));
};

/** Every line of the parts list as it reads on screen: the Flattened view, which shows them all in the order of the files. */
const screenLines = async (lab: Locator): Promise<ScreenLine[]> => {
  await tableView(lab, 'Flattened').click();
  return flattenedLines(lab);
};

interface SystemRow { name: string; lines: number; pieces: number; massKg: number }
const systemRows = (lab: Locator): Locator => lab.getByRole('list', { name: 'Systems' }).getByRole('button', { expanded: false })
  .or(lab.getByRole('list', { name: 'Systems' }).getByRole('button', { expanded: true }));
export const systemRow = (lab: Locator, system: string): Locator => systemRows(lab).filter({ hasText: new RegExp(`^${system}`) });
/** The systems of the Structured view as their rows read with no search typed: a name, its lines and pieces, and its mass. */
const structuredSystems = (lab: Locator): Promise<SystemRow[]> => systemRows(lab).evaluateAll(found => found.map((row) => {
  const [name, counts, mass] = (row as HTMLElement).innerText.split('\n').map(text => text.trim()).filter(Boolean);
  const [lines, pieces] = counts.match(/\d+/g)!.map(Number);
  return { name, lines, pieces, massKg: Number(mass.replace(/,/g, '').replace(/ kg$/, '')) };
}));
// A list of terms has no role of its own to find it by.
const partTotals = (lab: Locator): Locator => lab.locator('dl[aria-label="Parts list totals"]');
const kilograms = (shown: string): number => Number(shown.replace(/,/g, '').replace(/ kg$/, ''));

const partsList: Step = {
  id: 'car.parts-list',
  title: 'The car lab’s first step lists every part of the MF-1 car, with totals that add up and its design decisions; later steps list its controls, warning lights and service points',
  run: async (context) => {
    const { page, expect } = context;
    await startCar(context);
    const lab = await openCarLab(context);
    const lines = await screenLines(lab);
    for (const line of lines) {
      expect(line.quantity, line.number).toBeGreaterThan(0);
      expect(line.lineKg, line.number).toBeGreaterThan(0);
      for (const word of [line.name, line.material, line.process]) expect(word, line.number).not.toBe('');
      expect(['Make', 'Buy'], line.number).toContain(line.source);
    }
    expect(new Set(lines.map(line => line.number)).size).toBe(lines.length);
    const totals = await figuresIn(partTotals(lab));
    expect(Number(totals.Lines)).toBe(lines.length);
    expect(Number(totals.Pieces)).toBe(lines.reduce((sum, line) => sum + line.quantity, 0));
    // Each line is shown to three figures and the total to four, so they agree to within a kilogram.
    expect(Math.abs(kilograms(totals['Curb mass']) - lines.reduce((sum, line) => sum + line.lineKg, 0))).toBeLessThan(1);

    const decisions = lab.getByRole('list', { name: 'Design decisions' }).getByRole('listitem');
    await expect(decisions.first()).toBeVisible();
    for (const decision of await decisions.all()) await expect(decision).toContainText('Also weighed: ');
    await expect(decisions.filter({ hasText: 'Drive-by-wire' })).toContainText('brake');

    await goToStep(context, lab, 'Drive it');
    const driver = lab.getByRole('list', { name: 'Driver controls' });
    for (const control of ['Accelerator pedal with two position sensors', 'Brake pedal and pedal box with brake light switch', 'Clutch pedal with position sensor',
      'Gear lever and shifter with cables', 'Steering wheel with cruise control and audio switches', 'Start button with immobilizer reader',
      'Electric parking brake switch', 'Hazard warning switch and center switches', 'Instrument cluster with warning lights and service reminder']) {
      await expect(driver.getByRole('heading', { name: control, exact: true })).toBeVisible();
    }
    const lights = lab.getByRole('table', { name: 'Warning lights' }).getByRole('row');
    await expect(lights.filter({ hasText: 'Oil pressure' }).first()).toContainText('Oil pressure switch');
    await expect(lights.filter({ hasText: 'Reduced engine power' })).toContainText('Accelerator pedal with two position sensors');
    // Every light names at least one part that turns it on.
    for (const row of (await lights.all()).slice(1)) expect((await row.getByRole('cell').last().innerText()).trim()).not.toBe('');
    await goToStep(context, lab, 'Service');
    await expect(lab.getByRole('list', { name: 'Service points' }).getByRole('heading', { name: 'On-board diagnostics connector, SAE J1962' })).toBeVisible();
    await closeCarLab(lab);
    await expect(lab).toBeHidden();
    await expect(page.getByRole('main', { name: '3D workspace' })).toBeVisible();
  },
};

const partsDownload: Step = {
  id: 'car.parts-download',
  title: 'The parts list downloads as CSV and JSON holding the same lines as the screen in the same order, with the design name and version; a download alone does not finish the first step',
  run: async (context) => {
    const { page, expect, outputPath } = context;
    await startCar(context);
    const lab = await openCarLab(context);
    const shown = await screenLines(lab);
    const save = async (button: string, file: string): Promise<string> => {
      const download = page.waitForEvent('download');
      await lab.getByRole('button', { name: button }).click();
      const saved = await download;
      expect(saved.suggestedFilename()).toBe(file);
      await saved.saveAs(outputPath(file));
      return readFileSync(outputPath(file), 'utf8');
    };

    const [header, ...rows] = parseCsv(await save('Download CSV', 'mf-1-v1-parts.csv'));
    await expect(lab.getByRole('status')).toHaveText('Downloaded mf-1-v1-parts.csv');
    const column = (name: string) => header.indexOf(name);
    expect(rows).toHaveLength(shown.length);
    rows.forEach((row, index) => {
      const line = shown[index];
      expect(row[column('Number')]).toBe(line.number);
      expect(row[column('Name')]).toBe(line.name);
      expect(row[column('System')]).toBe(line.system);
      expect(Number(row[column('Quantity')]), line.number).toBe(line.quantity);
      expect(row[column('Material')], line.number).toBe(line.material);
      // The screen reads the steps as a sentence, "Sand casting, then machining"; the file keeps each name, "Sand casting then Machining".
      expect(row[column('Process')].toLowerCase(), line.number).toBe(line.process.replace(/, then /g, ' then ').toLowerCase());
      expect(row[column('Make or buy')], line.number).toBe(line.source.toLowerCase());
      // The file keeps grams; the screen shows three figures.
      expect(Math.abs(Number(row[column('Line mass (kg)')]) - line.lineKg), line.number).toBeLessThanOrEqual(line.lineKg * 0.005);
      for (const cell of row) expect(cell, line.number).not.toMatch(/^[=+\-@]/);
    });

    const json = JSON.parse(await save('Download JSON', 'mf-1-v1-parts.json')) as {
      design: string; name: string; version: number; totals: { lines: number; pieces: number; massKg: number };
      parts: { number: string; quantity: number; lineMassKg: number }[];
    };
    expect([json.design, json.name, json.version]).toEqual(['mf1', 'MF-1', 1]);
    expect(json.parts.map(part => part.number)).toEqual(shown.map(line => line.number));
    expect(json.parts.map(part => part.quantity)).toEqual(shown.map(line => line.quantity));
    expect(json.totals.lines).toBe(shown.length);
    expect(json.totals.pieces).toBe(shown.reduce((sum, line) => sum + line.quantity, 0));
    const totals = await figuresIn(partTotals(lab));
    expect(Math.round(json.totals.massKg)).toBe(kilograms(totals['Curb mass']));
    // The step asks for a system opened and a part picked, which a download is neither of.
    await expect(carLabStep(lab, 'The car and its parts')).not.toHaveAccessibleName(/, done/);
    await closeCarLab(lab);
  },
};

const partsViews: Step = {
  id: 'car.parts-views',
  title: 'The parts list opens Structured, its thirteen systems closed, with lines, pieces and masses that add up to the totals; a system opens to its own lines under its assemblies; Flattened shows every line in one table, which a press on a column’s name sorts as numbers, turns around and lets go',
  run: async (context) => {
    const { expect } = context;
    await startCar(context);
    const lab = await openCarLab(context);
    await expect(tableView(lab, 'Structured')).toHaveAttribute('aria-pressed', 'true');
    await expect(lab.getByRole('list', { name: 'Systems' }).getByRole('button', { expanded: false })).toHaveCount(carSystems.length);
    await expect(lab.getByRole('table')).toHaveCount(0);
    const systems = await structuredSystems(lab);
    expect(systems.map(system => system.name)).toEqual(carSystems);
    const totals = await figuresIn(partTotals(lab));
    const total = Number(totals.Lines);
    expect(systems.reduce((sum, system) => sum + system.lines, 0)).toBe(total);
    expect(systems.reduce((sum, system) => sum + system.pieces, 0)).toBe(Number(totals.Pieces));
    // Each system's mass is shown to three figures: within half a kilogram for the three over 100 kg and 0.05 kg for the other ten.
    expect(Math.abs(systems.reduce((sum, system) => sum + system.massKg, 0) - kilograms(totals['Curb mass']))).toBeLessThan(3 * 0.5 + 10 * 0.05 + 0.5);
    await expect(partSearch(lab)).toHaveAccessibleDescription(`${total} lines in ${carSystems.length} systems.`);

    // The MF16 engine: 76 lines under ten assemblies, the first its block and crankshaft.
    const engine = systemRow(lab, 'Engine');
    await engine.click();
    await expect(engine).toHaveAttribute('aria-expanded', 'true');
    await expect(lab.getByRole('table')).toHaveCount(1);
    const engineLines = lineRows(partsOf(lab, 'Engine'));
    await expect(engineLines).toHaveCount(76);
    expect(systems.find(system => system.name === 'Engine')!.lines).toBe(76);
    const engineNumbers = await engineLines.evaluateAll(rows => rows.map(row => (row.firstElementChild as HTMLElement).innerText.trim()));
    expect(engineNumbers).toHaveLength(76);
    for (const number of engineNumbers) expect(number).toMatch(/^MF1-ENG-\d{3}$/);
    // An assembly's heading is a row that is all header: the lines under it have cells, and the table's own header names columns.
    const assemblies = partsOf(lab, 'Engine').getByRole('row').filter({ has: lab.page().getByRole('rowheader') }).filter({ hasNot: lab.page().getByRole('cell') });
    await expect(assemblies).toHaveCount(10);
    await expect(assemblies.first()).toHaveText('Block and crankshaft');
    await expect(assemblies.first().getByRole('rowheader', { name: 'Block and crankshaft' })).toBeVisible();
    await engine.click();
    await expect(engine).toHaveAttribute('aria-expanded', 'false');
    await expect(lab.getByRole('table')).toHaveCount(0);

    const shown = await screenLines(lab);
    await expect(tableView(lab, 'Flattened')).toHaveAttribute('aria-pressed', 'true');
    expect(shown).toHaveLength(total);
    // In the order of the files: system by system, in the order Structured lists them.
    expect(shown.map(line => line.system).filter((system, index, all) => system !== all[index - 1])).toEqual(carSystems);
    await expect(partSearch(lab)).toHaveAccessibleDescription(`${total} lines, in the order of the downloaded files.`);
    const header = allParts(lab).getByRole('columnheader', { name: /^Line/ });
    const sameLines = (lines: ScreenLine[]): void => expect(lines.map(line => line.number).sort()).toEqual(shown.map(line => line.number).sort());
    const heaviest = Math.max(...shown.map(line => line.lineKg));

    await header.getByRole('button').click();
    await expect(header).toHaveAttribute('aria-sort', 'descending');
    await expect(partSearch(lab)).toHaveAccessibleDescription(`${total} lines, sorted by line mass, largest first.`);
    const down = await flattenedLines(lab);
    sameLines(down);
    expect(down[0].lineKg).toBe(heaviest);
    // Read as text, 9.6 would come before 56; as numbers no line outweighs the one before it.
    down.forEach((line, index) => { if (index) expect(line.lineKg, line.number).toBeLessThanOrEqual(down[index - 1].lineKg); });

    await header.getByRole('button').click();
    await expect(header).toHaveAttribute('aria-sort', 'ascending');
    await expect(partSearch(lab)).toHaveAccessibleDescription(`${total} lines, sorted by line mass, smallest first.`);
    const up = await flattenedLines(lab);
    sameLines(up);
    expect(up.at(-1)!.lineKg).toBe(heaviest);
    up.forEach((line, index) => { if (index) expect(line.lineKg, line.number).toBeGreaterThanOrEqual(up[index - 1].lineKg); });

    await header.getByRole('button').click();
    await expect(header).not.toHaveAttribute('aria-sort');
    expect((await flattenedLines(lab)).map(line => line.number)).toEqual(shown.map(line => line.number));
    await closeCarLab(lab);
  },
};

const partsSearch: Step = {
  id: 'car.parts-search',
  title: 'The search of the parts list finds lines by name in any letter case, by part number and by material in both views, says how many match, lists in Structured only the systems with a match, each opened; a part picked in a system the search opened finishes the first step, and a part picked in Flattened opens its system again; the search says so when nothing matches, and its button brings every line back and puts the keyboard in the search',
  run: async (context) => {
    const { expect } = context;
    await startCar(context);
    const lab = await openCarLab(context);
    const total = Number((await figuresIn(partTotals(lab))).Lines);
    const brakes = (await structuredSystems(lab)).find(system => system.name === 'Brakes')!;
    const search = partSearch(lab);

    // A name, in capitals it is not written in: the one spark plug line, in the engine.
    await search.fill('SPARK plug');
    await expect(search).toHaveAccessibleDescription(`1 of ${total} lines matches “SPARK plug”, in 1 system.`);
    await expect(systemRows(lab)).toHaveCount(1);
    await expect(systemRow(lab, 'Engine')).toHaveAttribute('aria-expanded', 'true');
    await expect(systemRow(lab, 'Engine')).toContainText('1 of 76 lines');
    await expect(lineRows(partsOf(lab, 'Engine')).getByRole('rowheader').getByRole('button')).toHaveText(['Iridium spark plug']);
    // The search opened the engine, so a part picked in it is a system opened and a part picked: the step is done.
    const first = carLabStep(lab, 'The car and its parts');
    await expect(first).not.toHaveAccessibleName(/, done/);
    await lineRows(partsOf(lab, 'Engine')).getByRole('rowheader').getByRole('button').click();
    await expect(first).toHaveAccessibleName(/, done/);
    // A system a search opened closes and opens again.
    await systemRow(lab, 'Engine').click();
    await expect(lab.getByRole('table')).toHaveCount(0);
    await systemRow(lab, 'Engine').click();
    await expect(lineRows(partsOf(lab, 'Engine'))).toHaveCount(1);

    // A part number's start, in lower case: every brake line and no other.
    await tableView(lab, 'Flattened').click();
    await search.fill('mf1-brk');
    await expect(search).toHaveAccessibleDescription(`${brakes.lines} of ${total} lines match “mf1-brk”, in the order of the downloaded files.`);
    const byNumber = await flattenedLines(lab);
    expect(byNumber).toHaveLength(brakes.lines);
    for (const line of byNumber) expect([line.number.slice(0, 8), line.system]).toEqual(['MF1-BRK-', 'Brakes']);

    // A material that no part's name or number holds: in data/cars/mf1.json the front and rear brake discs and the
    // engine's cylinder liners are of gray cast iron, and nothing else is.
    await search.fill('Gray cast iron');
    const byMaterial = await flattenedLines(lab);
    expect(byMaterial.map(line => [line.number, line.system, line.material])).toEqual([['MF1-BRK-001', 'Brakes', 'Gray cast iron'],
      ['MF1-BRK-004', 'Brakes', 'Gray cast iron'], ['MF1-ENG-002', 'Engine', 'Gray cast iron']]);
    await expect(search).toHaveAccessibleDescription(`3 of ${total} lines match “Gray cast iron”, in the order of the downloaded files.`);
    for (const line of byMaterial) expect(`${line.number} ${line.name}`.toLowerCase(), line.number).not.toContain('gray');
    // Structured lists the two systems those lines are in, and only those, each opened to them.
    await tableView(lab, 'Structured').click();
    await expect(lab.getByRole('list', { name: 'Systems' }).getByRole('button', { expanded: true })).toHaveText([/^Brakes/, /^Engine/]);
    await expect(lab.getByRole('list', { name: 'Systems' }).getByRole('button', { expanded: false })).toHaveCount(0);
    await expect(lineRows(partsOf(lab, 'Brakes'))).toHaveCount(2);
    await expect(lineRows(partsOf(lab, 'Engine'))).toHaveCount(1);
    await expect(search).toHaveAccessibleDescription(`3 of ${total} lines match “Gray cast iron”, in 2 systems.`);
    // A system closed during the search opens again for a part picked in it in the other view, so the pick is in sight.
    await systemRow(lab, 'Engine').click();
    await expect(systemRow(lab, 'Engine')).toHaveAttribute('aria-expanded', 'false');
    await tableView(lab, 'Flattened').click();
    await allParts(lab).getByRole('button', { name: 'Cylinder liner, cast in', exact: true }).click();
    await tableView(lab, 'Structured').click();
    await expect(systemRow(lab, 'Engine')).toHaveAttribute('aria-expanded', 'true');
    await expect(partsOf(lab, 'Engine').getByRole('button', { pressed: true })).toHaveText(['Cylinder liner, cast in']);

    // Words no line has, in either view: a sentence and a way back, not an empty list or table.
    for (const view of ['Structured', 'Flattened'] as const) {
      await tableView(lab, view).click();
      await search.fill('zzz');
      await expect(search).toHaveAccessibleDescription('No line matches “zzz”.');
      await expect(lab.getByRole('table')).toHaveCount(0);
      await expect(lab.getByRole('list', { name: 'Systems' })).toHaveCount(0);
      await expect(lab.getByText('The search reads part names, part numbers and materials.')).toBeVisible();
      await lab.getByRole('button', { name: `Show all ${total} lines` }).click();
      await expect(search).toHaveValue('');
      // The button is gone with the empty result, and the keyboard is in the search rather than nowhere.
      await expect(search).toBeFocused();
    }
    await expect(lineRows(allParts(lab))).toHaveCount(total);
    // Every system is listed again, closed but for the engine, which stays open on the part picked in it.
    await tableView(lab, 'Structured').click();
    await expect(systemRows(lab)).toHaveCount(carSystems.length);
    await expect(lab.getByRole('list', { name: 'Systems' }).getByRole('button', { expanded: true })).toHaveText([/^Engine/]);
    await closeCarLab(lab);
  },
};

export const carModel = (lab: Locator): Locator => lab.getByRole('region', { name: 'Model', exact: true });
/** The blues the model draws the lit system's faces in: its top, its side and its end (carLab.css). */
const LIT_FILLS = ['rgb(106, 171, 241)', 'rgb(34, 95, 159)', 'rgb(23, 79, 138)'];
/** The system the model draws lit, with how many of its faces are in a lit blue and how many faces of anything else are.
 * Two systems lit at once would read as both names. */
const litInModel = (lab: Locator): Promise<{ system: string | null; lit: number; faces: number; elsewhere: number }> =>
  carModel(lab).getByRole('img').evaluate((drawing, fills) => {
    const groups = [...drawing.querySelectorAll('g.is-lit[data-system]')];
    const blue = (face: Element): boolean => fills.includes(getComputedStyle(face).fill);
    const faces = groups.flatMap(group => [...group.querySelectorAll('polygon')]);
    return { system: groups.length ? [...new Set(groups.map(group => group.getAttribute('data-system')))].join(' and ') : null,
      lit: faces.filter(blue).length, faces: faces.length,
      elsewhere: [...drawing.querySelectorAll('polygon')].filter(face => !faces.includes(face) && blue(face)).length };
  }, LIT_FILLS);
/** Where the model's faces are drawn, which a turn changes. */
const modelFaces = (lab: Locator): Promise<string> => carModel(lab).getByRole('img').evaluate(drawing => [...drawing.querySelectorAll('polygon')].map(face => face.getAttribute('points')).join(' '));

const partsModel: Step = {
  id: 'car.parts-model',
  title: 'A part picked by pointer or keyboard is marked, and the model under the steps names its system, the part, its pieces and their mass and draws that system lit; words selected in a line by a drag do not let it go; another pick moves the light; a body part lights the body’s skin; the pick stays through a change of view; the model turns by a drag and, 15° a press, by its slider; opening a system and picking a part finishes the first step',
  run: async (context) => {
    const { page, expect } = context;
    await startCar(context);
    const lab = await openCarLab(context);
    const model = carModel(lab), drawing = model.getByRole('img');
    const first = carLabStep(lab, 'The car and its parts');
    await expect(drawing).toHaveAccessibleName('The MF-1 as a see-through sketch');
    await expect(model).toContainText('Pick a part in the parts list of step 1 to light its system here.');
    expect(await litInModel(lab)).toEqual({ system: null, lit: 0, faces: 0, elsewhere: 0 });

    // A system opened is half of what the step asks for.
    await systemRow(lab, 'Engine').click();
    await expect(first).not.toHaveAccessibleName(/, done/);
    // By pointer, anywhere on the line: here its part number.
    const plug = lineRows(partsOf(lab, 'Engine')).filter({ hasText: 'Iridium spark plug' });
    await plug.getByRole('cell', { name: 'MF1-ENG-062' }).click();
    await expect(plug.getByRole('button', { name: 'Iridium spark plug' })).toHaveAttribute('aria-pressed', 'true');
    await expect(first).toHaveAccessibleName(/, done/);
    await expect(drawing).toHaveAccessibleName('The MF-1 as a see-through sketch, with Engine lit');
    await expect(model.getByText('Engine', { exact: true })).toBeVisible();
    // Four plugs of 0.04 kg each (data/cars/mf1.json): the mass is the line's, and says so.
    await expect(model.getByText('Iridium spark plug, 4 pieces, 160 g in all', { exact: true })).toBeVisible();
    const engine = await litInModel(lab);
    expect([engine.system, engine.elsewhere]).toEqual(['engine', 0]);
    // The engine is two blocks, its block and its head, and each shows three faces from where the model starts.
    expect(engine.faces).toBe(2 * 3);
    expect(engine.lit).toBe(engine.faces);

    // A drag over a line's words selects them to copy. The click that ends it is not a second press, so the line stays picked.
    const words = (await plug.getByText('Lights the mixture. Changed at its service interval.').boundingBox())!;
    await page.mouse.move(words.x + 2, words.y + 4);
    await page.mouse.down();
    await page.mouse.move(words.x + words.width - 2, words.y + 4, { steps: 4 });
    await page.mouse.up();
    expect(await page.evaluate(() => String(getSelection()))).toContain('Lights the mixture');
    await expect(plug.getByRole('button', { name: 'Iridium spark plug' })).toHaveAttribute('aria-pressed', 'true');

    // The pick stays in the other view, where the keyboard picks a brake line.
    await tableView(lab, 'Flattened').click();
    await expect(allParts(lab).getByRole('button', { pressed: true })).toHaveText(['Iridium spark plug']);
    const disc = allParts(lab).getByRole('button', { name: /^Front brake disc/ });
    await disc.focus();
    await page.keyboard.press('Enter');
    await expect(allParts(lab).getByRole('button', { pressed: true })).toHaveText([/^Front brake disc/]);
    await expect(drawing).toHaveAccessibleName('The MF-1 as a see-through sketch, with Brakes lit');
    await expect(model.getByText('Brakes', { exact: true })).toBeVisible();
    // Two discs of 6.2 kg each.
    await expect(model.getByText('Front brake disc, 280 by 25 mm, ventilated, 2 pieces, 12.4 kg in all', { exact: true })).toBeVisible();
    await expect(model).not.toContainText('Iridium spark plug');
    const brakes = await litInModel(lab);
    expect([brakes.system, brakes.elsewhere]).toEqual(['brakes', 0]);
    expect(brakes.lit).toBeGreaterThan(0);
    // Back in Structured the brake line's system is open with the line marked, and the engine's line is not.
    await tableView(lab, 'Structured').click();
    await expect(partsOf(lab, 'Brakes').getByRole('button', { pressed: true })).toHaveText([/^Front brake disc/]);
    await expect(partsOf(lab, 'Engine').getByRole('button', { pressed: true })).toHaveCount(0);

    // A drag to the right turns the model, and the same drag back turns it to where it was.
    const slider = model.getByRole('slider', { name: 'Turn the model' });
    // The model starts 40° round from side on.
    await expect(slider).toHaveAttribute('aria-valuetext', '40°');
    const start = { turn: '40°', faces: await modelFaces(lab) };
    const box = (await drawing.boundingBox())!;
    const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const drag = async (from: number, to: number): Promise<void> => {
      await page.mouse.move(middle.x + from, middle.y);
      await page.mouse.down();
      await page.mouse.move(middle.x + to, middle.y, { steps: 4 });
      await page.mouse.up();
    };
    await drag(0, 60);
    await expect(slider).not.toHaveAttribute('aria-valuetext', start.turn);
    expect(await modelFaces(lab)).not.toBe(start.faces);
    await drag(60, 0);
    await expect(slider).toHaveAttribute('aria-valuetext', start.turn);
    expect(await modelFaces(lab)).toBe(start.faces);
    // The slider turns it from the keyboard, 15° a press from wherever it stands, and the lit system stays lit through the turn.
    await slider.focus();
    await page.keyboard.press('ArrowRight');
    await expect(slider).toHaveAttribute('aria-valuetext', '55°');
    await expect(slider).toHaveValue('55');
    expect(await modelFaces(lab)).not.toBe(start.faces);
    expect((await litInModel(lab)).system).toBe('brakes');

    // The pick and its light are still there on another step and back.
    await goToStep(context, lab, 'Engine');
    await expect(drawing).toHaveAccessibleName('The MF-1 as a see-through sketch, with Brakes lit');
    await goToStep(context, lab, 'The car and its parts');
    await expect(partsOf(lab, 'Brakes').getByRole('button', { pressed: true })).toHaveText([/^Front brake disc/]);
    // Pressed again, the line is let go and nothing is lit; the step stays done.
    await partsOf(lab, 'Brakes').getByRole('button', { pressed: true }).click();
    await expect(drawing).toHaveAccessibleName('The MF-1 as a see-through sketch');
    expect((await litInModel(lab)).system).toBeNull();
    await expect(first).toHaveAccessibleName(/, done/);

    // The body has no block of its own in the model: a body part lights the skin, and no block.
    await systemRow(lab, 'Body and closures').click();
    await partsOf(lab, 'Body and closures').getByRole('button', { name: 'Windshield', exact: true }).click();
    await expect(drawing).toHaveAccessibleName('The MF-1 as a see-through sketch, with Body and closures lit');
    // One windshield of 13.5 kg.
    await expect(model.getByText('Windshield, 13.5 kg', { exact: true })).toBeVisible();
    const body = await litInModel(lab);
    expect([body.system, body.elsewhere]).toEqual(['body', 0]);
    expect(body.lit).toBeGreaterThan(0);
    expect(body.lit).toBe(body.faces);
    await closeCarLab(lab);
  },
};

const engineSheet: Step = {
  id: 'car.engine-sheet',
  title: 'Next leads to the engine step, which shows the MF16 design, what follows from its geometry, its valve timing as the cams turn, and its parts in assemblies',
  run: async (context) => {
    const { expect } = context;
    await startCar(context);
    const lab = await openCarLab(context);
    await lab.getByRole('button', { name: 'Next: Engine' }).click();
    await expect(carLabStep(lab, 'Engine')).toHaveAttribute('aria-current', 'step');
    await expect(lab.getByRole('heading', { name: 'Engine', exact: true, level: 3 })).toBeFocused();
    await expect(carLabStep(lab, 'Engine')).not.toHaveAccessibleName(/, done/);
    const figures = await figuresIn(lab);
    // Bore 79 mm and stroke 81.5 mm: four cylinders of π/4 × 79² × 81.5 mm³ make 1,598 cm³.
    expect(figures).toMatchObject({
      Cylinders: '4', Bore: '79 mm', Stroke: '81.5 mm', Displacement: '1,598 cm³', 'Connecting rod': '131 mm', 'Compression ratio': '11.5 to 1',
      'Firing order': '1-3-4-2', Valves: '4 a cylinder', 'Intake valves': '30 mm', 'Exhaust valves': '25 mm', 'Intake runners': '600 mm long',
      Redline: '6,500 rpm',
      // 2 × 81.5 mm × 6,500 / 60 s.
      'Mean piston speed at the redline': '17.7 m/s',
    });
    expect(figures.Fuel).toContain('E10 gasoline');

    const timing = lab.getByRole('figure', { name: /Intake open/ });
    await expect(timing.getByRole('img')).toHaveAccessibleName(/intake opens 5° before top dead center and closes 55° after bottom dead center/);
    await expect(timing.locator('strong')).toHaveText('10°');
    await timing.getByRole('slider', { name: /Intake cam advance/ }).fill('50');
    await timing.getByRole('slider', { name: /Exhaust cam retard/ }).fill('40');
    // Intake opens 5 + 50° before top center, exhaust closes 5 + 40° after it.
    await expect(timing.locator('strong')).toHaveText('100°');
    await expect(timing.getByRole('img')).toHaveAccessibleName(/intake opens 55° before top dead center and closes 5° after bottom dead center/);
    // Turning the cams by hand does not finish the step: the simulation sets them by engine speed, and the step is finished on the efficiency map.
    await expect(carLabStep(lab, 'Engine')).not.toHaveAccessibleName(/, done/);

    const assemblies = lab.getByRole('table', { name: 'Engine assemblies' });
    const named = await assemblies.locator('tbody th').allTextContents();
    expect(named).toEqual(['Block and crankshaft', 'Pistons and connecting rods', 'Cylinder head and valves', 'Timing drive', 'Lubrication', 'Engine cooling',
      'Air intake', 'Fuel injection, ignition and engine control', 'Alternator, starter and belt', 'Mounts and covers']);
    const inAssemblies = Number(await assemblies.locator('tfoot td').first().textContent());

    // Next and Back walk the step's three views before they leave it, and the arrow keys move along the views as along any tabs.
    await expect(engineView(lab, 'Design sheet')).toHaveAttribute('aria-selected', 'true');
    await lab.getByRole('button', { name: 'Next: Cycle' }).click();
    await expect(engineView(lab, 'Cycle')).toHaveAttribute('aria-selected', 'true');
    await expect(lab.getByRole('heading', { name: 'Engine', exact: true, level: 3 })).toBeFocused();
    await expect(lab.getByRole('button', { name: 'Next: Curves and efficiency map' })).toBeVisible();
    await engineView(lab, 'Cycle').press('ArrowRight');
    await expect(engineView(lab, 'Curves and efficiency map')).toBeFocused();
    await expect(engineView(lab, 'Curves and efficiency map')).toHaveAttribute('aria-selected', 'true');
    await expect(lab.getByRole('button', { name: 'Next: Drag and top speed' })).toBeVisible();
    await engineView(lab, 'Curves and efficiency map').press('Home');
    await expect(engineView(lab, 'Design sheet')).toHaveAttribute('aria-selected', 'true');

    await lab.getByRole('button', { name: 'Back' }).click();
    await expect(carLabStep(lab, 'The car and its parts')).toHaveAttribute('aria-current', 'step');
    const engineLines = (await screenLines(lab)).filter(line => line.system === 'Engine');
    expect(inAssemblies).toBe(engineLines.length);
    await closeCarLab(lab);
  },
};

interface WindowSize { width: number; height: number }
const phone: WindowSize = { width: 390, height: 844 };
/** A 10.9-inch iPad's window held upright. */
const tablet: WindowSize = { width: 820, height: 1180 };

/** A new car's car lab at one of its steps in a window of this size; the window gets its size back after. */
const inWindow = async (context: StepContext, size: WindowSize, step: CarLabStep, run: (lab: Locator) => Promise<void>): Promise<void> => {
  const { page } = context;
  const full = page.viewportSize()!;
  try {
    await page.setViewportSize(size);
    await startCar(context);
    const lab = await openCarLab(context);
    await goToStep(context, lab, step);
    await run(lab);
    await closeCarLab(lab);
  } finally {
    await page.setViewportSize(full);
  }
};

/** Each of these rows of a table of this many columns shows its cells, which span them all, whole inside the window,
 * and neither the table's frame nor anything around it, up to the page, holds more than its own width, so nothing
 * hides sideways. */
const expectWholeInWindow = async ({ expect }: StepContext, table: Locator, rows: Locator, columns: number): Promise<void> => {
  // Whole inside the window counts what the table's frame cuts off, so a column that runs past the frame fails here.
  for (const row of await rows.all()) {
    // Centered, because a row brought only to the page's edge can lose a fraction of a pixel of its height there.
    await row.evaluate((found) => found.scrollIntoView({ block: 'center' }));
    const cells = await row.getByRole('columnheader').or(row.getByRole('rowheader')).or(row.getByRole('cell')).all();
    let spanned = 0;
    for (const cell of cells) {
      spanned += await cell.evaluate((found) => (found as HTMLTableCellElement).colSpan);
      await expect(cell).toBeInViewport({ ratio: 1 });
    }
    expect(spanned).toBe(columns);
  }
  expect(await sidewaysScroll(table)).toEqual([]);
};

/** Each box from the table's frame up to the page that holds more than its own width, so part of it hides sideways. */
const sidewaysScroll = (table: Locator): Promise<string[]> => table.evaluate((found) => {
  const scrolling: string[] = [];
  for (let box = found.parentElement; box; box = box.parentElement) {
    if (box.scrollWidth > box.clientWidth) scrolling.push(`${box.tagName.toLowerCase()} holds ${box.scrollWidth} px in ${box.clientWidth} px`);
  }
  return scrolling;
});

const engineSheetNarrow: Step = {
  id: 'car.engine-sheet-narrow',
  title: 'In a window 390 px wide, the engine step’s assemblies table shows the lines, pieces and mass beside every assembly, with nothing to scroll sideways',
  run: (context) => inWindow(context, phone, 'Engine', async (lab) => {
    const assemblies = lab.getByRole('table', { name: 'Engine assemblies' });
    await context.expect(assemblies.getByRole('columnheader')).toHaveText(['Assembly', 'Lines', 'Pieces', /^Mass/]);
    await expectWholeInWindow(context, assemblies, assemblies.getByRole('row'), 4);
  }),
};

const partColumns = ['Number', 'Quantity', 'Each (kg)', 'Line (kg)', 'Material', 'How it is made', 'Make or buy'];
/** A parts table in a window too narrow for its columns: each of these lines shows its cells whole in the window, the
 * part's name first and every other cell under its column's name. */
const expectLinesStacked = async (context: StepContext, table: Locator, lines: Locator, columns: string[]): Promise<void> => {
  await context.expect(lines).not.toHaveCount(0);
  await expectWholeInWindow(context, table, lines, columns.length + 1);
  for (const line of await lines.all()) {
    await context.expect(line.getByRole('cell')).toHaveText(columns.map(column => new RegExp(`^${column.replace(/[()]/g, '\\$&')}\\n\\S`, 'i')), { useInnerText: true });
  }
};

const partsNarrow: Step = {
  id: 'car.parts-narrow',
  title: 'In a window 390 px wide, the parts list’s view buttons, search and sort buttons sit whole in the window, each line shows every cell under its column’s name, and the model stays in sight with the steps while the list scrolls and gives its room to the page on every other step; in no window from 390 px up does either view hide anything behind a sideways scroll',
  run: (context) => inWindow(context, phone, 'The car and its parts', async (lab) => {
    const { page, expect } = context;
    const whole = async (control: Locator): Promise<void> => {
      await control.evaluate(found => found.scrollIntoView({ block: 'center' }));
      await expect(control).toBeInViewport({ ratio: 1 });
    };
    for (const control of [tableView(lab, 'Structured'), tableView(lab, 'Flattened'), partSearch(lab)]) await whole(control);
    // Three lines in two systems, so every line here is looked at.
    await partSearch(lab).fill('coil');
    for (const system of ['Suspension and steering', 'Engine']) {
      await whole(systemRow(lab, system));
      await expectLinesStacked(context, partsOf(lab, system), lineRows(partsOf(lab, system)), partColumns);
    }
    // The model keeps its place under the steps while the page behind it has scrolled down to the engine's line.
    const model = carModel(lab);
    await lineRows(partsOf(lab, 'Engine')).click();
    await expect(model.getByRole('img')).toHaveAccessibleName('The MF-1 as a see-through sketch, with Engine lit');
    for (const part of [model.getByRole('img'), model.getByRole('slider', { name: 'Turn the model' }), model.getByText('Pencil ignition coil')]) await expect(part).toBeInViewport({ ratio: 1 });
    // On another step the model answers to nothing on the page, and a phone has no room to spare for it.
    await goToStep(context, lab, 'Engine');
    await expect(model).toBeHidden();
    await goToStep(context, lab, 'The car and its parts');
    await expect(model.getByRole('img')).toBeVisible();

    await tableView(lab, 'Flattened').click();
    const sorts = allParts(lab).getByRole('columnheader').getByRole('button');
    await expect(sorts).toHaveCount(partColumns.length + 2);
    for (const sort of await sorts.all()) await whole(sort);
    await allParts(lab).getByRole('columnheader', { name: /^Line/ }).getByRole('button').click();
    await expect(allParts(lab).getByRole('columnheader', { name: /^Line/ })).toHaveAttribute('aria-sort', 'descending');
    await expectLinesStacked(context, allParts(lab), lineRows(allParts(lab)), ['Number', 'System', ...partColumns.slice(1)]);

    // Every line again, in each view, with the engine's 76 lines open in Structured. From 1,464 px the page is as wide
    // as its 1,180 px column, so a wider window gives the list no more room.
    await partSearch(lab).fill('');
    const widths = [390, 600, 760, 800, 834, 1024, 1280];
    for (let width = 761; width <= 1464; width += 37) widths.push(width);
    for (const view of ['Flattened', 'Structured'] as const) {
      await page.setViewportSize(phone);
      await whole(tableView(lab, view));
      await tableView(lab, view).click();
      const table = view === 'Flattened' ? allParts(lab) : partsOf(lab, 'Engine');
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        expect(await sidewaysScroll(table), `${view} in a window ${width} px wide`).toEqual([]);
        expect(await sidewaysScroll(tableView(lab, view)), `the view buttons in a window ${width} px wide`).toEqual([]);
      }
    }
    await page.setViewportSize(phone);
  }),
};

const lightColumns = ['What it means', 'What the driver does', 'Turned on by'];
const warningLights = (lab: Locator): Locator => lab.getByRole('table', { name: 'Warning lights' });
/** The Warning lights table keeps its four column headers for screen readers, while on screen each light shows its four
 * cells whole in the window and each text cell under its column's name, the header row being out of sight. */
const expectLightsStacked = async (context: StepContext, lab: Locator): Promise<void> => {
  const { expect } = context;
  const lights = warningLights(lab);
  await expect(lights.getByRole('columnheader')).toHaveText(['Light', ...lightColumns]);
  const rows = lights.getByRole('row').filter({ has: lab.page().getByRole('rowheader') });
  await expect(rows).not.toHaveCount(0);
  await expectWholeInWindow(context, lights, rows, 4);
  // Each cell's first line is its column's name, which the stylesheet sets in capitals.
  for (const row of await rows.all()) {
    await expect(row.getByRole('cell')).toHaveText(lightColumns.map(column => new RegExp(`^${column}\\n\\S`, 'i')), { useInnerText: true });
  }
};

const warningLightsNarrow: Step = {
  id: 'car.warning-lights-narrow',
  title: 'In a window 390 px wide, the Drive step’s warning lights each show what they mean, what the driver does and the parts that turn them on, each under its column’s name, with nothing to scroll sideways',
  run: (context) => inWindow(context, phone, 'Drive it', lab => expectLightsStacked(context, lab)),
};

const warningLightsTablet: Step = {
  id: 'car.warning-lights-tablet',
  title: 'Beside the step rail, in an iPad’s window held upright, 820 px wide, each warning light on the Drive step shows what it means, what the driver does and the parts that turn it on, each under its column’s name, and no window from 761 px up, 800 px and an 11-inch iPad Pro’s 834 px among them, hides a column behind a sideways scroll',
  run: (context) => inWindow(context, tablet, 'Drive it', async (lab) => {
    const { page, expect } = context;
    await expectLightsStacked(context, lab);
    // 761 px is the narrowest window with the step rail beside the page. From 1,464 px the page is as wide as its
    // 1,180 px column, so a wider window gives the table no more room.
    const widths = [800, 834];
    for (let width = 761; width <= 1464; width += 20) widths.push(width);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      expect(await sidewaysScroll(warningLights(lab)), `a window ${width} px wide`).toEqual([]);
    }
  }),
};

interface CurveRow { rpm: number; torqueNm: number; powerKw: number }

const engineSimulation: Step = {
  id: 'car.engine-simulation',
  title: 'The engine step shows the simulated full-load torque and power curves beside their targets, read alike by pointer and keyboard up to the redline, and an efficiency map whose operating point stops at the full-load line, idle and the redline and finishes the step at the best point',
  run: async (context) => {
    const { page, expect } = context;
    const lab = await openEngineView(context, 'Curves and efficiency map');
    const curves = lab.getByRole('region', { name: 'Full-load torque and power', exact: true });
    const map = lab.getByRole('region', { name: 'Efficiency map', exact: true });
    // The engine is simulated when the step opens; the cards take the progress bar's place once every speed is in.
    await expect(map).toBeVisible({ timeout: MAP_WAIT_MS });
    await simulated(context, curves);
    await simulated(context, map);

    await curves.getByText('The curves as a table').click();
    const table: CurveRow[] = await curves.getByRole('table', { name: 'Full-load torque and power' }).locator('tbody tr').evaluateAll(rows => rows.map(row => {
      const [rpm, torqueNm, powerKw] = Array.from(row.children, cell => Number(cell.textContent!.replace(/,/g, '')));
      return { rpm, torqueNm, powerKw };
    }));
    // Every 250 rpm from idle at 750 rpm to the redline at 6,500 rpm, and nothing past it.
    expect(table.map(row => row.rpm)).toEqual(Array.from({ length: 24 }, (_, index) => 750 + 250 * index));
    // Power is torque times speed: N·m × rpm × 2π / 60,000 is kW. The table shows torque to four figures and power to
    // three, so each is rounded by 0.05 at most.
    for (const row of table) expect(Math.abs(row.powerKw - row.torqueNm * row.rpm * 2 * Math.PI / 60_000), `${row.rpm} rpm`).toBeLessThanOrEqual(0.1);

    // Each peak is the highest row of its column, named with its speed beside the target the engine was laid out to.
    const peaks = curves.locator('dl[aria-label="Peaks beside their targets"]');
    const named = await figuresIn(peaks);
    const highest = (of: 'torqueNm' | 'powerKw'): CurveRow => table.reduce((top, row) => (row[of] > top[of] ? row : top));
    expect(named['Peak torque']).toMatch(/^\d+ N·m at [\d,]+ rpm$/);
    expect(numbersIn(named['Peak torque'])[1]).toBe(highest('torqueNm').rpm);
    expect(Math.abs(numberIn(named['Peak torque']) - highest('torqueNm').torqueNm)).toBeLessThanOrEqual(0.55);
    expect(named['Peak power']).toMatch(/^[\d.]+ kW at [\d,]+ rpm$/);
    expect(numbersIn(named['Peak power'])[1]).toBe(highest('powerKw').rpm);
    expect(Math.abs(numberIn(named['Peak power']) - highest('powerKw').powerKw)).toBeLessThanOrEqual(0.55);
    await expect(peaks).toContainText('The target was 155 N·m near 4,000 rpm.');
    await expect(peaks).toContainText('The target was 88 kW near 6,000 rpm.');
    const torqueChart = curves.getByRole('img', { name: /^Torque at full load/ });
    await expect(torqueChart).toHaveAccessibleName(`Torque at full load from 750 rpm to 6,500 rpm: it peaks at ${named['Peak torque']}.`);
    await expect(curves.getByRole('img', { name: /^Power at full load/ })).toHaveAccessibleName(`Power at full load from 750 rpm to 6,500 rpm: it peaks at ${named['Peak power']}.`);

    // Pointing at a curve reads the simulated speed nearest the pointer, and the slider reads the same speed from the keyboard.
    const read = (): Promise<Record<string, string>> => figuresIn(curves.locator('dl[aria-label="The curves at one speed"]'));
    const speedToRead = curves.getByRole('slider', { name: /^Engine speed to read/ });
    const rowOf = (shown: Record<string, string>): CurveRow => {
      const row = table.find(item => item.rpm === numberIn(shown['Engine speed']))!;
      // The reading shows three figures, so its torque is rounded by up to 0.5 N·m, and the table shows four. Power has
      // three figures in both.
      expect(Math.abs(numberIn(shown.Torque) - row.torqueNm), shown['Engine speed']).toBeLessThanOrEqual(0.55);
      expect(Math.abs(numberIn(shown.Power) - row.powerKw), shown['Engine speed']).toBeLessThanOrEqual(0.06);
      // Held back by the knock limit, the spark can come after top dead center: it is named so, never as a negative angle before it.
      expect(shown.Spark, shown['Engine speed']).toMatch(/^(\d+° (before|after)|at) top dead center$/);
      return row;
    };
    const fromKeyboard = async (rpm: number): Promise<Record<string, string>> => {
      await speedToRead.press('Home');
      await expect(speedToRead).toHaveAttribute('aria-valuetext', '750 rpm');
      for (let at = 750; at < rpm; at += 250) await speedToRead.press('ArrowRight');
      return read();
    };
    expect((await read())['Engine speed']).toBe('2,000 rpm');
    expect(rowOf(await fromKeyboard(750)).rpm).toBe(750);
    const chart = (await torqueChart.boundingBox())!;
    await torqueChart.hover({ position: { x: chart.width / 2, y: chart.height / 2 } });
    await expect(speedToRead).not.toHaveAttribute('aria-valuetext', '750 rpm');
    const pointedMiddle = await read();
    // Halfway across the chart is halfway between idle and the redline.
    expect(rowOf(pointedMiddle).rpm).toBeGreaterThan(3000);
    expect(rowOf(pointedMiddle).rpm).toBeLessThan(4250);
    expect(await fromKeyboard(rowOf(pointedMiddle).rpm)).toEqual(pointedMiddle);
    // The right-hand edge of the chart is the redline, and neither the pointer nor the keyboard reads past it.
    await torqueChart.hover({ position: { x: chart.width - 16, y: chart.height / 2 } });
    await expect(speedToRead).toHaveAttribute('aria-valuetext', '6,500 rpm');
    const pointedRedline = await read();
    expect(rowOf(pointedRedline).rpm).toBe(6500);
    expect(await fromKeyboard(6500)).toEqual(pointedRedline);
    await speedToRead.press('ArrowRight');
    await expect(speedToRead).toHaveAttribute('aria-valuetext', '6,500 rpm');

    // The operating point on the map. E10 gasoline holds 41.3 MJ in a kilogram and a liter of it weighs 0.745 kg (data/cars/mf1.json).
    const point = (): Promise<Record<string, string>> => figuresIn(map.locator('dl[aria-label="The engine at the operating point"]'));
    const consistent = (shown: Record<string, string>): number => {
      const rpm = numberIn(shown['Engine speed']), torque = numberIn(shown.Torque), fuel = numberIn(shown['Fuel for each kWh']);
      // A kWh is 3.6 MJ, so the share of the fuel's energy that becomes work is 3,600 / (g/kWh × 41.3 MJ/kg).
      expect(Math.abs(numberIn(shown['Brake efficiency']) - 3600 / (fuel * 41.3) * 100), shown['Engine speed']).toBeLessThanOrEqual(0.15);
      const power = torque * rpm * 2 * Math.PI / 60_000;
      expect(Math.abs(numberIn(shown.Power) / power - 1), shown['Engine speed']).toBeLessThanOrEqual(0.01);
      // kW × g/kWh is grams an hour.
      expect(Math.abs(numberIn(shown['Fuel flow']) / (power * fuel / 1000 / 0.745) - 1), shown['Engine speed']).toBeLessThanOrEqual(0.015);
      return numberIn(shown['Brake efficiency']);
    };
    const start = await point();
    expect([start['Engine speed'], start.Torque]).toEqual(['2,000 rpm', '50 N·m']);
    consistent(start);

    const mapSpeed = map.getByRole('slider', { name: /^Engine speed/ });
    const mapTorque = map.getByRole('slider', { name: /^Torque/ });
    const onTheLine = async (speed: string, row: CurveRow): Promise<Record<string, string>> => {
      await expect(mapSpeed).toHaveAttribute('aria-valuetext', speed);
      await expect(mapTorque).toHaveAttribute('aria-valuetext', /, full load$/);
      const shown = await point();
      expect(shown['Engine speed']).toBe(speed);
      expect(shown.Load).toBe('100 %');
      expect(Math.abs(numberIn(shown.Torque) - row.torqueNm), speed).toBeLessThanOrEqual(0.55);
      await expect(map.getByText('on the full-load line', { exact: true })).toBeVisible();
      consistent(shown);
      return shown;
    };
    // From the keyboard: past idle the point stops at idle, past the redline at the redline, and above the full-load line on it.
    await mapSpeed.press('Home');
    await mapSpeed.press('ArrowLeft');
    await mapTorque.press('End');
    const idleByKeys = await onTheLine('750 rpm', table[0]);
    await mapSpeed.press('End');
    await mapSpeed.press('ArrowRight');
    await mapTorque.press('End');
    const redlineByKeys = await onTheLine('6,500 rpm', table[table.length - 1]);

    // Dragged from light load in the middle of the map up and out past its left edge, then its right: the same two points.
    const field = map.getByRole('img', { name: /^Efficiency map/ });
    await field.scrollIntoViewIfNeeded();
    const area = (await field.boundingBox())!;
    const drag = async (toX: number): Promise<void> => {
      await page.mouse.move(area.x + area.width / 2, area.y + area.height - 50);
      await page.mouse.down();
      await expect(mapTorque).not.toHaveAttribute('aria-valuetext', /, full load$/);
      expect((await point()).Load).not.toBe('100 %');
      await page.mouse.move(toX, area.y + 4);
      await page.mouse.up();
    };
    await drag(area.x - 40);
    expect(await onTheLine('750 rpm', table[0])).toEqual(idleByKeys);
    await drag(area.x + area.width + 40);
    expect(await onTheLine('6,500 rpm', table[table.length - 1])).toEqual(redlineByKeys);

    // The best point is named beside its target. It lies on the full-load line, and bringing the point there finishes the step.
    const best = map.locator('dl[aria-label="Best point beside its target"]');
    await expect(best).toContainText('on the full-load line. The target was 36 %.');
    const [bestEfficiency, bestRpm] = numbersIn((await figuresIn(best))['Best point']);
    for (const shown of [start, idleByKeys, redlineByKeys]) expect(numberIn(shown['Brake efficiency'])).toBeLessThan(bestEfficiency);
    await mapTorque.press('Home');
    await mapSpeed.fill(String(bestRpm));
    expect((await point()).Torque).toBe('5 N·m');
    await expect(carLabStep(lab, 'Engine')).not.toHaveAccessibleName(/, done/);
    await mapTorque.press('End');
    const found = await onTheLine(`${bestRpm.toLocaleString('en-US')} rpm`, table.find(row => row.rpm === bestRpm)!);
    expect(numberIn(found['Brake efficiency'])).toBe(bestEfficiency);
    await expect(carLabStep(lab, 'Engine')).toHaveAccessibleName(/, done/);

    // A fault this view had: the torque slider moves in whole newton meters, the browser rounds it to its nearest notch
    // and reports that back, and where full-load torque rounds down that pulled the point off the line. So End has to
    // hold the line at every simulated speed, whichever way its torque rounds.
    for (const row of table) {
      await mapSpeed.fill(String(row.rpm));
      await mapTorque.press('End');
      await onTheLine(`${row.rpm.toLocaleString('en-US')} rpm`, row);
    }
    await closeCarLab(lab);
  },
};

const engineCycle: Step = {
  id: 'car.engine-cycle',
  title: 'The engine step follows one cylinder through its four strokes at a chosen speed and load: its peak pressure, its mean effective pressures and where the fuel’s energy goes, still adding up at idle speed and the lightest load',
  run: async (context) => {
    const { expect } = context;
    const lab = await openEngineView(context, 'Cycle');
    const pressure = lab.getByRole('region', { name: 'Cylinder pressure over the four strokes', exact: true });
    await simulated(context, pressure);
    await simulated(context, lab.getByRole('region', { name: 'Pressure against volume', exact: true }));
    await expect(lab.getByRole('tabpanel')).not.toContainText(/measured/i);

    const speed = lab.getByRole('slider', { name: /^Engine speed/ });
    const load = lab.getByRole('slider', { name: /^Load/ });
    await expect(speed).toHaveAttribute('aria-valuetext', '2,000 rpm');
    await expect(load).toHaveAttribute('aria-valuetext', '30 % of full-load torque');
    const instant = (): Promise<Record<string, string>> => figuresIn(pressure.locator('dl[aria-label="The cylinder at one instant"]'));

    /** What the cycle on screen gives, checked against itself, and the share of the fuel's energy that goes to pumping. */
    const cycleShown = async (): Promise<{ gives: Record<string, string>; pumping: number }> => {
      const gives = await figuresIn(lab.locator('dl[aria-label="What this cycle gives"]'));
      const pressures = await figuresIn(lab.locator('dl[aria-label="Mean effective pressures"]'));
      const [piston, pumping, friction, crankshaft] = ['On the piston', 'Pumping', 'Friction', 'At the crankshaft'].map(name => numberIn(pressures[name]));
      for (const each of [piston, pumping, friction, crankshaft]) expect(each).toBeGreaterThan(0);
      // What reaches the crankshaft is the work on the piston less pumping and friction; each is shown to three figures.
      expect(Math.abs(crankshaft - (piston - pumping - friction))).toBeLessThanOrEqual(0.02);
      // Torque is that pressure × displacement / 4π: a bar on 1,598 cm³ over the two turns of a cycle is 12.72 N·m.
      expect(Math.abs(numberIn(gives.Torque) - crankshaft * 12.716)).toBeLessThanOrEqual(0.15);

      const rows = await lab.getByRole('table', { name: 'Where the fuel’s energy goes' }).locator('tbody tr').evaluateAll(list =>
        list.map(row => [row.children[0].textContent!.trim(), row.children[1].textContent!.trim()]));
      expect(rows.map(([name]) => name)).toEqual(['Crankshaft', 'Friction', 'Pumping', 'Coolant', 'Exhaust', 'Unburned fuel']);
      const shares = rows.map(([, share]) => numberIn(share));
      for (const share of shares) expect(share).toBeGreaterThan(0);
      // Counted in tenths of a percent, so the sum is exact.
      expect(shares.reduce((sum, share) => sum + Math.round(share * 10), 0)).toBe(1000);
      // The crankshaft's share of the fuel's energy is the brake efficiency.
      expect(rows[0][1]).toBe(gives['Brake efficiency']);
      return { gives, pumping: shares[2] };
    };

    const light = await cycleShown();
    // The reading starts at the peak, which the chart names with its angle.
    const atPeak = await instant();
    expect(atPeak.Pressure).toBe(light.gives['Peak pressure']);
    expect(atPeak['Crank angle']).toMatch(/^\d+° after firing top dead center$/);
    await expect(pressure.getByRole('img', { name: /^Cylinder pressure/ }))
      .toHaveAccessibleName(`Cylinder pressure over the four strokes at 2,000 rpm: it peaks at ${light.gives['Peak pressure']}, ${atPeak['Crank angle']}.`);

    // Read from the keyboard at the start of the intake stroke: the piston is at the top, with the clearance volume above it,
    // 399.5 cm³ a cylinder / (11.5 − 1) = 38 cm³, and the pressure is far under the peak.
    const angle = pressure.getByRole('slider', { name: /^Crank angle to read/ });
    await angle.press('Home');
    await expect(angle).toHaveAttribute('aria-valuetext', '360° before firing top dead center');
    const atStart = await instant();
    expect(atStart['Volume above the piston']).toBe('38 cm³');
    expect(numberIn(atStart.Pressure)).toBeLessThan(numberIn(light.gives['Peak pressure']) / 5);
    // Pointing at the right-hand end of the chart reads the last degrees of the exhaust stroke.
    const chart = (await pressure.getByRole('img', { name: /^Cylinder pressure/ }).boundingBox())!;
    await pressure.getByRole('img', { name: /^Cylinder pressure/ }).hover({ position: { x: chart.width - 14, y: chart.height / 3 } });
    await expect(angle).toHaveAttribute('aria-valuetext', /^35\d° after firing top dead center$/);
    expect((await instant())['Crank angle']).toMatch(/^35\d° after firing top dead center$/);

    // Idle speed at the lightest load: the cycle still closes, and the throttle makes pumping a larger share than before.
    await speed.press('Home');
    await load.press('Home');
    await expect(speed).toHaveAttribute('aria-valuetext', '750 rpm');
    await expect(load).toHaveAttribute('aria-valuetext', '10 % of full-load torque');
    await expect(lab.locator('[aria-busy="true"]')).toHaveCount(0);
    await expect(pressure.getByRole('img', { name: /^Cylinder pressure over the four strokes at 750 rpm/ })).toBeVisible();
    const idle = await cycleShown();
    expect(idle.pumping).toBeGreaterThan(light.pumping);
    expect(numberIn(idle.gives.Torque)).toBeLessThan(numberIn(light.gives.Torque));
    await expect(lab.getByRole('tabpanel')).not.toContainText(/measured/i);
    await closeCarLab(lab);
  },
};

/* Step 3 of the car lab, built from the ask to "simulate the drag and top speed in each gear" and the design approved
 * for it: a drag build-up by body feature with a roof spoiler to tilt, and each gear's power against the road's with a
 * 6th gear to regear. The figures these steps expect are worked out in their comments from data/cars/mf1.json and the
 * method and sources in docs/car-figures.md. */

export const dragCard = (lab: Locator): Locator => lab.getByRole('region', { name: 'Drag build-up', exact: true });
export const gearCard = (lab: Locator): Locator => lab.getByRole('region', { name: 'Power in each gear', exact: true });
/** The car lab of the car on the page, at its Drag and top speed step. */
const openDragStep = async (context: StepContext): Promise<Locator> => {
  const lab = await openCarLab(context);
  await goToStep(context, lab, 'Drag and top speed');
  return lab;
};
/** A figure that may be taken off: the build-up writes a share that lowers the drag with a minus sign. */
const signed = (shown: string): number => Number(shown.replace('−', '-'));
/** Counted in ten-thousandths, the shares of a drag coefficient add up exactly. */
const tenThousandths = (shares: readonly number[]): number => shares.reduce((sum, share) => sum + Math.round(share * 1e4), 0);

const dragBuildUp: Step = {
  id: 'car.drag-build-up',
  title: 'The drag step builds the drag coefficient up from each feature of the body in bars that add up to it, beside its target, picks a feature from its bar or from the side view, and tilts the roof spoiler alike by pointer and keyboard',
  run: async (context) => {
    const { page, expect } = context;
    await startCar(context);
    const lab = await openDragStep(context);
    const drag = dragCard(lab);
    await simulated(context, drag);

    const bars = drag.getByRole('list', { name: 'Drag coefficient by feature' });
    const shares = async (): Promise<Record<string, number>> => Object.fromEntries(await bars.getByRole('button').evaluateAll(list =>
      list.map(bar => [bar.children[0].textContent!, Number(bar.children[2].textContent)])));
    const total = async (): Promise<number> => Number(await bars.getByRole('listitem').filter({ hasText: 'MF-1, all together' }).locator('span').last().textContent());
    const car = (): Promise<Record<string, string>> => figuresIn(drag.locator('dl[aria-label="The car’s drag"]'));
    const picked = (): Promise<Record<string, string>> => figuresIn(drag.locator('dl[aria-label="The feature picked"]'));

    // Each point a zone of the body is rated adds 0.0095. The MF-1's front is rated 2 and 3, its cowl and windscreen 1, 3
    // and 1, its roof 1, its floor 1, its skin 4 and its cooling air 2.
    const designed = await shares();
    expect(Object.keys(designed)).toEqual(['Front end', 'Cowl and windscreen', 'Roof', 'Rear end', 'Underbody', 'Surface and mirrors', 'Cooling air', 'Wheels and arches', 'Lift']);
    expect(designed).toMatchObject({ 'Front end': 0.0475, 'Cowl and windscreen': 0.0475, Roof: 0.0095, Underbody: 0.0095, 'Surface and mirrors': 0.038, 'Cooling air': 0.019 });
    // The rear end is rated 4 and 1, less the 0.00795 a roof spoiler in line with the roof saves: 0.03955. Four wheels the
    // fenders leave open at the side come to 0.08975 on 205/55 R16 tires, and a lift coefficient of 0.32 adds 0.00358.
    expect(Math.abs(designed['Rear end'] - 0.03955)).toBeLessThanOrEqual(0.0001);
    expect(Math.abs(designed['Wheels and arches'] - 0.08975)).toBeLessThanOrEqual(0.0001);
    expect(Math.abs(designed.Lift - 0.00358)).toBeLessThanOrEqual(0.0001);
    expect(await total()).toBe(0.3039);
    expect(tenThousandths(Object.values(designed))).toBe(3039);

    // The car's drag follows from that coefficient: times the 2.21 m² frontal area it is 0.672 m² of drag area, which
    // ½ × 1.1575 kg/m³ of air × (120 km/h = 33.33 m/s)² pushes on with 432 N, and 432 N at 33.33 m/s is 14.4 kW.
    const start = await car();
    expect(start).toMatchObject({ 'Drag coefficient': '0.304', 'Roof spoiler': 'in line with the roof', 'Frontal area': '2.21 m²', 'Drag area': '0.672 m²', 'Air drag at 120 km/h': '432 N', 'Power it takes': '14.4 kW' });
    const target = drag.locator('dl[aria-label="Drag coefficient beside its target"]');
    await expect(target).toContainText('The target was 0.29.');
    await expect(target).toContainText('nothing here was measured in a wind tunnel');

    // From the keyboard first, with the pointer still on the rail: reaching a bar picks its feature.
    expect((await picked()).Feature).toBe('Wheels and arches');
    const front = bars.getByRole('button', { name: /^Front end/ });
    await front.focus();
    await expect(front).toHaveAttribute('aria-pressed', 'true');
    expect(await picked()).toMatchObject({ Feature: 'Front end', 'Its drag coefficient': '0.0475', 'Front, seen from above': 'Well-rounded', 'Front, seen from the side': 'Medium height, rounded, sloping up' });

    // The roof spoiler from the keyboard. Tilted up 15° it adds 11 % of the 0.265 of the body it was studied on, where in
    // line with the roof it took off 3 %: 0.0371 more, on the rear end's bar alone.
    const side = drag.getByRole('img', { name: /^The MF-1 from the side/ });
    const spoiler = drag.getByRole('slider', { name: /^Roof spoiler angle/ });
    await expect(spoiler).toHaveAttribute('aria-valuetext', 'in line with the roof');
    await expect(drag).toContainText('The spoiler’s effect is an estimate: what a study of a roof spoiler on a simplified hatchback body found in line with the roof, at 5° and at 15° (Cheng and Mansor, 2017), with straight lines between.');
    await spoiler.press('End');
    await expect(spoiler).toHaveAttribute('aria-valuetext', 'tilted up 15° from the line of the roof');
    await spoiler.press('ArrowRight');
    await expect(spoiler).toHaveAttribute('aria-valuetext', 'tilted up 15° from the line of the roof');
    const tilted = { car: await car(), shares: await shares(), picked: await picked() };
    expect(tilted.car).toMatchObject({ 'Drag coefficient': '0.341', 'Roof spoiler': 'tilted up 15°' });
    expect(tilted.picked).toMatchObject({ Feature: 'Rear end', 'Roof spoiler': 'Tilted up 15°' });
    expect(Math.abs(tilted.shares['Rear end'] - 0.07665)).toBeLessThanOrEqual(0.0001);
    expect(tenThousandths(Object.values(tilted.shares))).toBe(3410);
    expect(await total()).toBe(0.341);
    for (const feature of ['Front end', 'Cowl and windscreen', 'Roof', 'Underbody', 'Surface and mirrors', 'Cooling air']) expect(tilted.shares[feature], feature).toBe(designed[feature]);
    await expect(side).toHaveAccessibleName(/Its roof spoiler is tilted up 15°\.$/);
    await spoiler.press('Home');
    expect(await car()).toEqual(start);

    // The same build-up as a table: every rated line is its rating times 0.0095, and the lines add up to the total, each
    // rounded by half a ten-thousandth at most.
    await drag.getByText('The build-up as a table').click();
    const lines = await drag.getByRole('table', { name: 'Drag build-up' }).locator('tbody tr').evaluateAll(rows => rows.map(row => Array.from(row.children, cell => cell.textContent!.trim())));
    expect(lines.filter(line => line[3] !== '–')).toHaveLength(11);
    for (const [, what, , rating, share] of lines) if (rating !== '–') expect(Math.abs(Number(share) - Number(rating) * 0.0095), what).toBeLessThanOrEqual(0.00005);
    expect(lines.find(line => line[1] === 'Rear window and tail')).toEqual(['Rear end', 'Rear window and tail', 'Hatchback, 40° to 90°', '4', '0.0380']);
    expect(lines.find(line => line[1] === 'Roof spoiler')).toEqual(['Rear end', 'Roof spoiler', 'In line with the roof', '–', '−0.0080']);
    expect(Math.abs(lines.reduce((sum, line) => sum + signed(line[4]), 0) - 0.3039)).toBeLessThanOrEqual(lines.length * 0.00005 + 0.00005);

    // Pointing at the car picks the feature under the pointer. The side view is to scale inside a 10 px margin: the front
    // axle is 880 mm back along the 4,300 mm car, and the wheel's center is the tire's 316 mm radius above the road, which
    // is drawn 8 px above the picture's foot.
    await side.scrollIntoViewIfNeeded();
    const view = (await side.boundingBox())!;
    const scale = (view.width - 20) / 4300;
    await page.mouse.move(view.x + 10 + 880 * scale, view.y + view.height - 8 - 316 * scale);
    await expect(bars.getByRole('button', { name: /^Wheels and arches/ })).toHaveAttribute('aria-pressed', 'true');
    expect((await picked()).Feature).toBe('Wheels and arches');

    // The same by pointer. The spoiler's orange tip sits at the rear edge of the roof, 85 % of the way back along the car
    // and at its top, 36 px under the picture's head. A short pull up tilts it part of the way; a pull to the head of
    // the picture stops at 15°, and pulling back down ends in line with the roof.
    const tip = { x: view.x + 10 + 0.85 * 4300 * scale + 6, y: view.y + 36 };
    await page.mouse.move(tip.x, tip.y);
    await page.mouse.down();
    await page.mouse.move(tip.x, tip.y - 10, { steps: 3 });
    await expect(spoiler).toHaveAttribute('aria-valuetext', /^tilted up \d+° from the line of the roof$/);
    const partWay = numberIn((await car())['Drag coefficient']);
    expect(partWay).toBeGreaterThan(0.304);
    expect(partWay).toBeLessThan(0.341);
    await page.mouse.move(tip.x, tip.y - 33, { steps: 5 });
    await page.mouse.up();
    await expect(spoiler).toHaveAttribute('aria-valuetext', 'tilted up 15° from the line of the roof');
    expect({ car: await car(), shares: await shares(), picked: await picked() }).toEqual(tilted);
    await page.mouse.move(tip.x, tip.y);
    await page.mouse.down();
    await page.mouse.move(tip.x, tip.y + 40, { steps: 5 });
    await page.mouse.up();
    await expect(spoiler).toHaveAttribute('aria-valuetext', 'in line with the roof');
    expect(await car()).toEqual(start);
    expect(await shares()).toEqual(designed);
    await closeCarLab(lab);
  },
};

const topSpeed: Step = {
  id: 'car.top-speed',
  title: 'The drag step sets each gear’s power at the wheels against the power the road takes: a top speed for every gear with what stops it, the car’s top speed and its gear, and a 6th gear regeared alike by pointer and keyboard, which finishes the step; in US units it reads miles an hour and the time to 60 mph',
  run: async (context) => {
    const { page, expect } = context;
    const reading = (lab: Locator): Promise<Record<string, string>> => figuresIn(gearCard(lab).locator('dl[aria-label="Top speed and 6th gear"]'));

    // In US customary first, on a page that has simulated nothing yet: the drag build-up needs no engine and is there at
    // once, while each gear's power waits for the engine's simulation and says how far it has come. Nothing is simulated
    // before the step is first opened, so the progress is on the page from that press until the map is in.
    await startCar(context);
    const system = page.getByRole('combobox', { name: 'Unit system' });
    await system.selectOption({ label: 'US customary' });
    const inUs = await openDragStep(context);
    await expect(dragCard(inUs)).toBeVisible();
    await expect(inUs.getByRole('progressbar', { name: 'Engine speeds simulated' })).toBeVisible();
    await expect(gearCard(inUs)).toBeVisible({ timeout: MAP_WAIT_MS });
    const us = await reading(inUs);
    expect(Object.keys(us)).toEqual(['Top speed', '6th gear ratio', 'Top speed in 6th', 'Engine speed at 60 mph in 6th', 'Engine speed at 75 mph in 6th', '0 to 60 mph']);
    expect(us['Top speed']).toMatch(/^\d+ mph in 5th$/);
    // 60 mph is 26.82 m/s: × 0.69 × 4.06 over the tire's 0.31 m is 242.4 rad/s, 2,315 rpm.
    expect(Math.abs(numberIn(us['Engine speed at 60 mph in 6th']) - 2314.7)).toBeLessThanOrEqual(1);
    // 60 mph is 3.44 km/h short of 100 km/h, which 3rd takes 0.6 s over: 10.6 s where 100 km/h takes 11.2 s.
    expect(us['0 to 60 mph']).toBe('10.6 s');
    // 1.1575 kg/m³ of air is 1.1575 × 0.3048³ m³ in a cubic foot ÷ 0.4536 kg in a pound = 0.0723 lb/ft³.
    await expect(gearCard(inUs)).toContainText('the air is the engine’s test air, 0.0723 lb/ft³.');
    await closeCarLab(inUs);
    await system.selectOption({ label: 'Metric' });
    await expect(system).toHaveValue('metric');

    const lab = await openDragStep(context);
    const gears = gearCard(lab);
    await expect(gears).toBeVisible();
    await simulated(context, gears);
    const start = await reading(lab);
    await expect(gears).toContainText('the air is the engine’s test air, 1.16 kg/m³.');
    await expect(gears).toContainText('The gears drive the front wheels through a 4.06 final drive; reverse is 3.7.');
    await expect(gears).toContainText('The 205/55 R16 91V tires roll on a 310 mm radius, with a rolling resistance of 0.007.');

    // Every gear in the table. 6,500 rpm is 680.68 rad/s, 211.01 m/s at the tread of a 0.31 m tire, over the gear's ratio
    // times the 4.06 final drive: no gear goes faster than that, and a gear the redline stops goes exactly that fast.
    await gears.getByText('Each gear as a table').click();
    const table = await gears.getByRole('table', { name: 'Top speed in each gear' }).locator('tbody tr').evaluateAll(rows => rows.map(row => {
      const [gear, ratio, , top, rpm, stoppedBy] = Array.from(row.children, cell => cell.textContent!.trim().replace(/,/g, ''));
      return { gear, ratio: Number(ratio), top: Number(top), rpm: Number(rpm), stoppedBy };
    }));
    expect(table.map(row => [row.gear, row.ratio])).toEqual([['1st', 3.77], ['2nd', 2.05], ['3rd', 1.37], ['4th', 1.04], ['5th', 0.84], ['6th', 0.69]]);
    const atRedline = (ratio: number): number => 6500 * 2 * Math.PI / 60 * 0.31 / (ratio * 4.06) * 3.6;
    for (const row of table) {
      if (row.stoppedBy === 'the redline') {
        expect(row.rpm, row.gear).toBe(6500);
        expect(Math.abs(row.top - atRedline(row.ratio)), row.gear).toBeLessThanOrEqual(0.06);
      } else {
        expect(row.stoppedBy, row.gear).toBe('the road taking all the power');
        expect(row.rpm, row.gear).toBeLessThan(6500);
        // Its speed is still its engine speed through the gearing.
        expect(Math.abs(row.top - atRedline(row.ratio) * row.rpm / 6500), row.gear).toBeLessThanOrEqual(0.15);
      }
    }
    // 49.6, 91.3, 136.6 and 179.9 km/h at the redline in 1st to 4th; 5th and 6th are too tall to reach it.
    expect(table.map(row => row.stoppedBy === 'the redline')).toEqual([true, true, true, true, false, false]);
    expect(table.slice(0, 4).map(row => Math.round(row.top * 10) / 10)).toEqual([49.6, 91.3, 136.6, 179.9]);

    // The car's top speed is its fastest gear's, named with the gear, on the chart and in the rail.
    const fastest = table.reduce((best, row) => (row.top > best.top ? row : best));
    expect(fastest.gear).toBe('5th');
    expect(start['Top speed']).toMatch(/^\d+ km\/h in 5th$/);
    expect(Math.abs(numberIn(start['Top speed']) - fastest.top)).toBeLessThanOrEqual(0.55);
    // A mile is 1.609344 km.
    expect(Math.abs(numberIn(us['Top speed']) - fastest.top / 1.609344)).toBeLessThanOrEqual(0.55);
    const chart = gears.getByRole('img', { name: /^Power at the wheels in each of 6 gears/ });
    await expect(chart).toHaveAccessibleName(new RegExp(`the car’s is ${start['Top speed'].replace('/', '\\/')}\\.$`));
    await expect(carLabStep(lab, 'Drag and top speed')).toContainText(`Cd 0.304, ${start['Top speed'].replace(' in 5th', '')}`);

    // 6th as designed: 100 km/h is 27.78 m/s, × 0.69 × 4.06 over 0.31 m is 251.0 rad/s, 2,397 rpm, and 120 km/h is 2,876.5.
    expect(start['6th gear ratio']).toBe('0.69');
    expect(Math.abs(numberIn(start['Top speed in 6th']) - table[5].top)).toBeLessThanOrEqual(0.55);
    expect(start['Engine speed at 100 km/h in 6th']).toBe('2,397 rpm');
    expect(Math.abs(numberIn(start['Engine speed at 120 km/h in 6th']) - 2876.5)).toBeLessThanOrEqual(1);
    // From rest, 2nd runs out at 91 km/h, so 100 km/h comes in 3rd: 2.36 s slipping the clutch at the grip limit, 1.15 s
    // more in 1st, 5.07 s in 2nd, 1.60 s in 3rd and two half-second gear changes come to 11.2 s.
    expect(start['0 to 100 km/h']).toBe('11.2 s');
    await expect(gears.locator('dl[aria-label="Top speed and 6th gear"]')).toContainText('through 1st, 2nd and 3rd');

    // Regearing 6th from the keyboard, between the tallest the chart holds and a step under 5th's 0.84. A taller 6th
    // turns the engine slower at the same speed, in proportion: 2,876.5 × 0.60 / 0.69 = 2,501 rpm at 120 km/h.
    const sixth = gears.getByRole('slider', { name: /^6th gear ratio/ });
    await expect(sixth).toHaveAttribute('aria-valuetext', '0.69 to 1');
    await expect(carLabStep(lab, 'Drag and top speed')).not.toHaveAccessibleName(/, done/);
    await sixth.press('Home');
    await sixth.press('ArrowLeft');
    await expect(sixth).toHaveAttribute('aria-valuetext', '0.60 to 1');
    await expect(carLabStep(lab, 'Drag and top speed')).toHaveAccessibleName(/, done/);
    const tall = await reading(lab);
    expect(tall['6th gear ratio']).toBe('0.60');
    expect(Math.abs(numberIn(tall['Engine speed at 120 km/h in 6th']) - 2501.3)).toBeLessThanOrEqual(1);
    expect(numberIn(tall['Top speed in 6th'])).toBeLessThan(numberIn(start['Top speed in 6th']));
    expect(tall['Top speed']).toBe(start['Top speed']);
    await sixth.press('End');
    await sixth.press('ArrowRight');
    await expect(sixth).toHaveAttribute('aria-valuetext', '0.83 to 1');
    const short = await reading(lab);
    expect(numberIn(short['Top speed in 6th'])).toBeGreaterThan(numberIn(start['Top speed in 6th']));

    // The same by pointer: the orange peak of 6th goes where the pointer is, read off the chart's own speed scale. The
    // engine's power peaks at 6,250 rpm, 202.9 m/s at the tread, so a peak at 250 km/h (69.44 m/s) takes an overall ratio
    // of 2.922, a 6th of 0.72. Past the ends of the scale the ratio stops where the keyboard stopped.
    await chart.scrollIntoViewIfNeeded();
    const plot = (await chart.boundingBox())!;
    const at = async (kmh: number): Promise<number> => {
      const tick = (await chart.getByText(String(kmh), { exact: true }).boundingBox())!;
      return tick.x + tick.width / 2;
    };
    await page.mouse.move(await at(250), plot.y + plot.height / 2);
    await page.mouse.down();
    await expect(sixth).toHaveAttribute('aria-valuetext', '0.72 to 1');
    await page.mouse.move(plot.x + plot.width + 40, plot.y + plot.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect(sixth).toHaveAttribute('aria-valuetext', '0.60 to 1');
    expect(await reading(lab)).toEqual(tall);
    await page.mouse.move(await at(250), plot.y + plot.height / 2);
    await page.mouse.down();
    await page.mouse.move(await at(150), plot.y + plot.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect(sixth).toHaveAttribute('aria-valuetext', '0.83 to 1');
    expect(await reading(lab)).toEqual(short);

    await lab.getByRole('button', { name: 'Next: Fuel on drive cycles' }).click();
    await expect(carLabStep(lab, 'Fuel on drive cycles')).toHaveAttribute('aria-current', 'step');
    await closeCarLab(lab);
  },
};

/* Fuel on drive cycles. */

type CycleName = 'WLTC class 3b' | 'EPA city (UDDS)' | 'EPA highway (HWFET)';
export const cycleButton = (lab: Locator, name: CycleName): Locator =>
  lab.getByRole('group', { name: 'Drive cycle' }).getByRole('button', { name: new RegExp(`^${name.replace(/[()]/g, '\\$&')}`) });
export const traceCard = (lab: Locator): Locator => lab.getByRole('region', { name: 'Speed and fuel over the cycle', exact: true });
export const cycleMapCard = (lab: Locator): Locator => lab.getByRole('region', { name: 'Where the cycle runs the engine', exact: true });
export const fuelFigures = (lab: Locator, name: CycleName): Locator => lab.locator(`dl[aria-label="Fuel on the ${name}"]`);
/** The note under each figure of a list, by label: "42.6 mpg" under "5.5 L/100 km". */
const notesIn = (scope: Locator): Promise<Record<string, string>> => scope.locator('dt').evaluateAll(terms => Object.fromEntries(terms.map(term =>
  [term.textContent!.trim(), term.nextElementSibling!.querySelector('span')?.textContent?.trim() ?? ''])));
/** What a figure shown to its last decimal place can be: "1.25 L" is 1.245 L to 1.255 L. */
const shownRange = (shown: string): [number, number] => {
  const [figure] = shown.replace(/,/g, '').match(/\d+(\.\d+)?/)!;
  const half = 0.5 * 10 ** -(figure.split('.')[1]?.length ?? 0);
  return [Number(figure) - half, Number(figure) + half];
};
// A US gallon is 3.785411784 L and a mile 1.609344 km, so x L/100 km is 100 × 3.785411784 / 1.609344 / x mpg.
const MILE_KM = 1.609344;
const GALLON_L = 3.785411784;
const MPG_LITERS = 100 * GALLON_L / MILE_KM;
/** Carbon dioxide from a liter of the MF-1's E10 gasoline, g: 0.745 kg/L × 82.9 % carbon × 44.009 / 12.011 (data/cars/mf1.json). */
const CO2_G_PER_L = 2262.9;
/** Each cycle's length as published: UN GTR No. 15, table A1/12, 23,266 m; the EPA's 7.45 and 10.26 miles. */
const CYCLE_KM: Record<CycleName, number> = { 'WLTC class 3b': 23.266, 'EPA city (UDDS)': 7.45 * MILE_KM, 'EPA highway (HWFET)': 10.26 * MILE_KM };

/** A cycle's figures in metric: fuel use, carbon dioxide and range agree with the fuel the cycle took over its length,
 * to the places each is shown to. */
const fuelAgrees = async (context: StepContext, lab: Locator, name: CycleName): Promise<Record<string, string>> => {
  const { expect } = context;
  const within = (value: number, [low, high]: readonly [number, number], what: string): void => {
    expect(value >= low && value <= high, `${name}, ${what}: ${value} is outside ${low} to ${high}`).toBe(true);
  };
  const figures = await figuresIn(fuelFigures(lab, name));
  const notes = await notesIn(fuelFigures(lab, name));
  expect(Object.keys(figures)).toEqual(['Fuel use', 'Carbon dioxide', 'Range on a full tank', 'Fuel for the cycle']);
  expect(figures['Fuel use']).toMatch(/^\d+\.\d L\/100 km$/);
  expect(figures['Carbon dioxide']).toMatch(/^\d+ g\/km$/);
  expect(notes['Range on a full tank']).toBe('on 50 L');
  const [lowL, highL] = shownRange(figures['Fuel for the cycle']);
  const per100: [number, number] = [lowL / CYCLE_KM[name] * 100, highL / CYCLE_KM[name] * 100];
  within(numberIn(figures['Fuel use']), [per100[0] - 0.05, per100[1] + 0.05], 'fuel use');
  within(numberIn(notes['Fuel use']), [MPG_LITERS / per100[1] - 0.05, MPG_LITERS / per100[0] + 0.05], 'mpg');
  within(numberIn(figures['Carbon dioxide']), [CO2_G_PER_L * per100[0] / 100 - 0.5, CO2_G_PER_L * per100[1] / 100 + 0.5], 'carbon dioxide');
  within(numberIn(figures['Range on a full tank']), [50 / per100[1] * 100 - 0.5, 50 / per100[0] * 100 + 0.5], 'range');
  return { ...figures, mpg: notes['Fuel use'] };
};

const fuelCycles: Step = {
  id: 'car.fuel-cycles',
  title: 'The fuel step drives the WLTC, EPA city and EPA highway cycles as published, each with fuel use, carbon dioxide and range that agree with the fuel it took, the WLTC in its four phases, and an EPA combined figure of 55 % city and 45 % highway once both are driven, which finishes the step; in US units it reads mpg, g/mi and miles',
  run: async (context) => {
    const { page, expect } = context;

    // In US customary first, on a page that has simulated nothing yet: the speed to drive is there at once, while the
    // fuel waits for the engine's simulation and says how far it has come.
    await startCar(context);
    const system = page.getByRole('combobox', { name: 'Unit system' });
    await system.selectOption({ label: 'US customary' });
    const inUs = await openCarLab(context);
    await goToStep(context, inUs, 'Fuel on drive cycles');
    await expect(inUs.getByRole('progressbar', { name: 'Engine speeds simulated' })).toBeVisible();
    await expect(traceCard(inUs).getByRole('img', { name: /^WLTC class 3b: the speed to drive at each second for 1,800 s, up to 81\.6 mph, in 4 phases/ })).toBeVisible();
    await expect(fuelFigures(inUs, 'WLTC class 3b')).toBeVisible({ timeout: MAP_WAIT_MS });
    const us = await figuresIn(fuelFigures(inUs, 'WLTC class 3b'));
    const usNotes = await notesIn(fuelFigures(inUs, 'WLTC class 3b'));
    expect(us['Fuel use']).toMatch(/^\d+\.\d mpg$/);
    expect(us['Carbon dioxide']).toMatch(/^\d+ g\/mi$/);
    expect(us['Range on a full tank']).toMatch(/^\d+ mi$/);
    expect(us['Fuel for the cycle']).toMatch(/^[\d.]+ gal$/);
    // 23,266 m is 14.46 miles, and the 50 L tank 13.2 gallons.
    await expect(inUs).toContainText('WLTC class 3b: 1,800 s over 14.46 mi');
    expect(usNotes['Range on a full tank']).toBe('on 13.2 gal');
    await closeCarLab(inUs);
    await system.selectOption({ label: 'Metric' });
    await expect(system).toHaveValue('metric');

    const lab = await openCarLab(context);
    await goToStep(context, lab, 'Fuel on drive cycles');
    await expect(cycleButton(lab, 'WLTC class 3b')).toHaveAttribute('aria-pressed', 'true');
    await simulated(context, traceCard(lab));
    await expect(lab).toContainText('WLTC class 3b: 1,800 s over 23.27 km, a speed for each second as published in UN GTR No. 15');
    const wltc = await fuelAgrees(context, lab, 'WLTC class 3b');
    // What the step works out is marked simulated, as a card's figures are: the fuel figures here and both tables below.
    const marked = (name: string): Locator => lab.locator('header').filter({ has: page.getByRole('heading', { name, exact: true }) });
    await simulated(context, marked('Fuel on the WLTC class 3b'));
    // The same figures in US units: the mpg read there is the note here, and the rest are the metric ones converted.
    expect(us['Fuel use']).toBe(wltc.mpg);
    expect(Math.abs(numberIn(us['Carbon dioxide']) - numberIn(wltc['Carbon dioxide']) * MILE_KM)).toBeLessThanOrEqual(0.5 * MILE_KM + 0.5);
    expect(Math.abs(numberIn(us['Range on a full tank']) - numberIn(wltc['Range on a full tank']) / MILE_KM)).toBeLessThanOrEqual(0.5 / MILE_KM + 0.5);
    expect(Math.abs(numberIn(us['Fuel for the cycle']) - numberIn(wltc['Fuel for the cycle']) / GALLON_L)).toBeLessThanOrEqual(0.005 / GALLON_L + 0.0005);
    await expect(carLabStep(lab, 'Fuel on drive cycles')).toContainText(`${wltc['Fuel use']} on the WLTC`);
    const tryThis = lab.getByRole('complementary', { name: 'Try this' });
    await expect(tryThis).toContainText(`The WLTC takes ${wltc['Fuel use']}, ${wltc['Carbon dioxide']} of carbon dioxide and ${wltc['Range on a full tank']} on a full tank.`);

    // The WLTC's phases as table A1/12 publishes them: 589, 433, 455 and 323 s over 3,095, 4,756, 7,162 and 8,254 m, up
    // to 56.5, 76.6, 97.4 and 131.3 km/h. Their fuel, each over its own length, comes to the whole cycle's.
    // Read as drawn: each cell also holds its column's name, which shows only when the row is a block.
    const phases = await lab.getByRole('table', { name: 'Each phase of the WLTC class 3b' }).locator('tbody tr').evaluateAll(rows => rows.map(row => {
      const [name, time, length, top, fuel] = Array.from(row.children, cell => (cell as HTMLElement).innerText.trim());
      return { name, time, km: Number(length.replace(' km', '')), top, fuel: Number(fuel.replace(' L/100 km', '')) };
    }));
    expect(phases.map(phase => [phase.name, phase.time, phase.top])).toEqual([
      ['Low', '589 s', '56.5 km/h'], ['Medium', '433 s', '76.6 km/h'], ['High', '455 s', '97.4 km/h'], ['Extra High', '323 s', '131.3 km/h'],
    ]);
    [3.095, 4.756, 7.162, 8.254].forEach((km, index) => expect(Math.abs(phases[index].km - km), phases[index].name).toBeLessThanOrEqual(0.0055));
    const byLength = phases.reduce((sum, phase) => sum + phase.fuel * phase.km, 0) / phases.reduce((sum, phase) => sum + phase.km, 0);
    expect(Math.abs(byLength - numberIn(wltc['Fuel use']))).toBeLessThanOrEqual(0.1);

    // The other two cycles wait to be driven, and so does the combined figure; driving both finishes the step.
    const results = lab.getByRole('table', { name: 'The three cycles side by side' });
    await simulated(context, marked('The three cycles side by side'));
    await simulated(context, marked('Each phase of the WLTC class 3b'));
    const row = (name: string): Locator => results.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) });
    await expect(row('EPA city (UDDS)')).toContainText('Not driven yet: choose it above.');
    const combinedRow = results.locator('tfoot tr');
    await expect(combinedRow.getByRole('rowheader')).toHaveText('EPA combined55 % city, 45 % highway');
    await expect(combinedRow).toContainText('Drive EPA city and EPA highway to combine them.');
    await expect(carLabStep(lab, 'Fuel on drive cycles')).not.toHaveAccessibleName(/, done/);
    await cycleButton(lab, 'EPA city (UDDS)').click();
    await expect(cycleButton(lab, 'EPA city (UDDS)')).toHaveAttribute('aria-pressed', 'true');
    await expect(lab).toContainText('EPA city (UDDS): 1,369 s over 11.99 km, a speed for each second as published in US EPA');
    const city = await fuelAgrees(context, lab, 'EPA city (UDDS)');
    await expect(carLabStep(lab, 'Fuel on drive cycles')).not.toHaveAccessibleName(/, done/);
    await cycleButton(lab, 'EPA highway (HWFET)').click();
    await expect(lab).toContainText('EPA highway (HWFET): 765 s over 16.51 km, a speed for each second as published in US EPA');
    const highway = await fuelAgrees(context, lab, 'EPA highway (HWFET)');
    await expect(carLabStep(lab, 'Fuel on drive cycles')).toHaveAccessibleName(/, done/);
    // No phases of its own: the EPA highway cycle is one run.
    await expect(lab.getByRole('table', { name: /^Each phase of/ })).toHaveCount(0);

    for (const [name, figures] of [['WLTC class 3b', wltc], ['EPA city (UDDS)', city], ['EPA highway (HWFET)', highway]] as const) {
      await expect(row(name).getByRole('cell')).toHaveText([/ km$/, / s$/, / km\/h$/, figures['Fuel use'], figures['Carbon dioxide'], figures['Range on a full tank']], { useInnerText: true });
    }
    // By distance, as the EPA weighs them: each of the two is rounded to 0.05 L/100 km, and so is the combined figure.
    const combined = await combinedRow.getByRole('cell').allInnerTexts();
    expect(Math.abs(numberIn(combined[1]) - (0.55 * numberIn(city['Fuel use']) + 0.45 * numberIn(highway['Fuel use'])))).toBeLessThanOrEqual(0.1);
    expect(Math.abs(numberIn(combined[2]) - (0.55 * numberIn(city['Carbon dioxide']) + 0.45 * numberIn(highway['Carbon dioxide'])))).toBeLessThanOrEqual(1);
    await expect(tryThis).toContainText(`Choose EPA city, then EPA highway: ${city['Fuel use']} and ${highway['Fuel use']}, ${combined[1]} combined.`);

    await lab.getByRole('button', { name: 'Next: Drive it' }).click();
    await expect(carLabStep(lab, 'Drive it')).toHaveAttribute('aria-current', 'step');
    await closeCarLab(lab);

    // The EPA cycles in US customary, over the miles the EPA publishes, each in the mpg its metric figures gave as a note.
    await system.selectOption({ label: 'US customary' });
    const epaInUs = await openCarLab(context);
    await goToStep(context, epaInUs, 'Fuel on drive cycles');
    for (const [name, line, metric] of [
      ['EPA city (UDDS)', 'EPA city (UDDS): 1,369 s over 7.45 mi', city],
      ['EPA highway (HWFET)', 'EPA highway (HWFET): 765 s over 10.26 mi', highway],
    ] as const) {
      await cycleButton(epaInUs, name).click();
      await expect(epaInUs).toContainText(line);
      await expect(fuelFigures(epaInUs, name)).toBeVisible({ timeout: MAP_WAIT_MS });
      const figures = await figuresIn(fuelFigures(epaInUs, name));
      expect(figures['Fuel use']).toBe(metric.mpg);
      expect(figures['Carbon dioxide']).toMatch(/^\d+ g\/mi$/);
      expect(figures['Range on a full tank']).toMatch(/^\d+ mi$/);
    }
    await closeCarLab(epaInUs);
    // The project keeps its unit system for the steps after this one, once the footer says it is written.
    await system.selectOption({ label: 'Metric' });
    await expect(page.getByRole('contentinfo')).toContainText('Showing metric units.');
  },
};

/** Each cell of each of these rows matches its pattern or, given a column's name, shows that name on its first line,
 * which the stylesheet sets in capitals. */
const expectLabeled = async ({ expect }: StepContext, rows: Locator, cells: readonly (string | RegExp)[]): Promise<void> => {
  for (const row of await rows.all()) {
    await expect(row.getByRole('cell')).toHaveText(cells.map(cell => typeof cell === 'string' ? new RegExp(`^${cell}\\n\\S`, 'i') : cell), { useInnerText: true });
  }
};

const fuelTablesNarrow: Step = {
  id: 'car.fuel-tables-narrow',
  title: 'In a window 390 px wide, each cycle and each of the WLTC’s phases in the fuel step’s tables, the EPA combined figure included, is a block with each figure whole in the window under its column’s name, and no window tried from 390 px to 1,464 px wide, an iPad’s 820 px and 834 px among them, hides part of either table behind a sideways scroll',
  run: (context) => inWindow(context, phone, 'Fuel on drive cycles', async (lab) => {
    const { page, expect } = context;
    await expect(fuelFigures(lab, 'WLTC class 3b')).toBeVisible({ timeout: MAP_WAIT_MS });
    // Driving the two EPA cycles fills every row of the first table and its combined figure; back on the WLTC, the
    // second table shows its four phases.
    for (const name of ['EPA city (UDDS)', 'EPA highway (HWFET)', 'WLTC class 3b'] as const) {
      await cycleButton(lab, name).click();
      await expect(fuelFigures(lab, name)).toBeVisible();
    }
    const figures = ['Fuel use', 'Carbon dioxide'];
    const results = lab.getByRole('table', { name: 'The three cycles side by side' });
    const resultColumns = ['Length', 'Time', 'Average speed', ...figures, 'Range on a full tank'];
    await expect(results.getByRole('columnheader')).toHaveText(['Cycle', ...resultColumns]);
    const cycles = results.locator('tbody').getByRole('row');
    await expect(cycles.getByRole('rowheader')).toHaveText(['WLTC class 3b', 'EPA city (UDDS)', 'EPA highway (HWFET)']);
    await expectWholeInWindow(context, results, results.getByRole('row').filter({ has: page.getByRole('rowheader') }), 7);
    await expectLabeled(context, cycles, resultColumns);
    await expectLabeled(context, results.locator('tfoot').getByRole('row'), [/^By distance, as the EPA weighs them$/, ...figures, 'Range on a full tank']);

    const phases = lab.getByRole('table', { name: 'Each phase of the WLTC class 3b' });
    const phaseColumns = ['Time', 'Length', 'Top speed', ...figures];
    await expect(phases.getByRole('columnheader')).toHaveText(['Phase', ...phaseColumns]);
    const rows = phases.getByRole('row').filter({ has: page.getByRole('rowheader') });
    await expect(rows.getByRole('rowheader')).toHaveText(['Low', 'Medium', 'High', 'Extra High']);
    await expectWholeInWindow(context, phases, rows, 6);
    await expectLabeled(context, rows, phaseColumns);

    // 761 px is the narrowest window with the step rail beside the page, at 1,024 px the tables have just the room to
    // show their columns, and from 1,464 px the page is as wide as its 1,180 px column, so a wider window gives them no
    // more room.
    const widths = [761, 820, 834, 1024];
    for (let width = 390; width <= 1464; width += 40) widths.push(width);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      for (const table of [results, phases]) expect(await sidewaysScroll(table), `${await table.getAttribute('aria-label')} in a window ${width} px wide`).toEqual([]);
    }
  }),
};

const fuelMap: Step = {
  id: 'car.fuel-map',
  title: 'The fuel step draws each second the engine drives the wheels as a dot on the efficiency map: the second being read, picked alike by dragging the speed trace, by its slider and by pointing at a dot, one beside the shift-up line included, is lit on the map, and the shift-up speed, dragged on the map or moved by its slider, moves the dots to higher engine speeds and raises the fuel the WLTC takes',
  run: async (context) => {
    const { page, expect } = context;
    await startCar(context);
    const lab = await openCarLab(context);
    await goToStep(context, lab, 'Fuel on drive cycles');
    const trace = traceCard(lab), onMap = cycleMapCard(lab);
    await expect(onMap).toBeVisible({ timeout: MAP_WAIT_MS });
    await simulated(context, onMap);
    const time = trace.getByRole('slider', { name: /^Time to read/ });
    const read = (): Promise<Record<string, string>> => figuresIn(trace.locator('dl[aria-label="The second being read"]'));
    const field = onMap.getByRole('img', { name: /^Efficiency map with a dot/ });
    const dots = field.locator('g.car-lab-seconds > circle');
    const ofMap = (): Promise<Record<string, string>> => figuresIn(onMap.locator('dl[aria-label="The cycle on the map"]'));
    /** The map names the second being read where the engine drives the wheels, at that second's speed and torque. */
    const litAt = async (second: Record<string, string>): Promise<void> => {
      await expect(field).toHaveAccessibleName(second['The car'].startsWith('Driving') || second['The car'].startsWith('Pulling')
        ? new RegExp(`The second being read, ${second.Time}, is at ${second['Engine speed']} and ${second.Torque}\\.$`)
        : new RegExp(`At ${second.Time} the engine is not driving the wheels\\.$`));
    };

    // A dot for each second the engine drives the wheels, which the map's figures count.
    const pulling = numberIn((await ofMap())['Engine pulling']);
    await expect(dots).toHaveCount(pulling);
    await expect(field).toHaveAccessibleName(new RegExp(`^Efficiency map with a dot for each of the ${pulling.toLocaleString('en-US')} seconds of the WLTC class 3b the engine drives the wheels\\. The car shifts up from 1,438 rpm\\.`));

    // The cursor starts at the WLTC's top speed: from 131.3 km/h at 1,724 s to 131.2 km/h, in 6th at a mean 131.25 km/h,
    // 0.69 × 4.06 × 131.25 / 3.6 / 0.31 = 329.5 rad/s, 3,146 rpm.
    await expect(time).toHaveAttribute('aria-valuetext', '1,724 s, Extra High phase');
    const top = await read();
    expect(top).toMatchObject({ Time: '1,724 s', Speed: '131 km/h', 'The car': 'Driving in 6th', 'Engine speed': '3,146 rpm' });
    await litAt(top);
    await expect(lab.getByRole('complementary', { name: 'Try this' })).toContainText(`at 1,724 s: 131 km/h in 6th at 3,146 rpm, burning ${top['Fuel flow']}.`);

    // From the keyboard: the cycle starts standing still, and the cursor stops a second short of its end.
    await time.press('Home');
    await expect(time).toHaveAttribute('aria-valuetext', '0 s, Low phase');
    const standing = await read();
    expect(standing).toMatchObject({ Time: '0 s', Speed: '0 km/h', 'The car': 'Standing, the engine idling', 'Engine speed': '750 rpm', Torque: 'none' });
    await litAt(standing);
    await time.press('End');
    await time.press('ArrowRight');
    await expect(time).toHaveAttribute('aria-valuetext', '1,799 s, Extra High phase');

    // Dragged along the speed trace, the cursor follows the pointer on the chart's own time scale.
    const speedChart = trace.getByRole('img', { name: /^WLTC class 3b: the speed to drive/ });
    const flowChart = trace.getByRole('img', { name: /^The fuel the engine burns each second/ });
    await speedChart.scrollIntoViewIfNeeded();
    const chart = (await speedChart.boundingBox())!;
    const atTime = async (label: string): Promise<number> => {
      const tick = (await flowChart.getByText(label, { exact: true }).boundingBox())!;
      return tick.x + tick.width / 2;
    };
    await page.mouse.move(await atTime('600'), chart.y + chart.height / 2);
    await page.mouse.down();
    await expect(time).toHaveAttribute('aria-valuetext', /^(599|600) s, Medium phase$/);
    await page.mouse.move(await atTime('1,200'), chart.y + chart.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect(time).toHaveAttribute('aria-valuetext', /^1,(199|200) s, High phase$/);
    const dragged = await read();
    expect(dragged.Time).toMatch(/^1,(199|200) s$/);
    await litAt(dragged);
    await time.press('ArrowRight');
    expect((await read()).Time).toBe(`${(numberIn(dragged.Time) + 1).toLocaleString('en-US')} s`);

    // Pointing at a dot reads that second: the lit point is drawn where the dot is. The dot furthest right is the
    // highest engine speed the cycle runs at.
    await field.scrollIntoViewIfNeeded();
    const centers = await dots.evaluateAll(found => found.map(dot => {
      const box = dot.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    }));
    const furthest = centers.reduce((best, dot) => (dot.x > best.x ? dot : best));
    await page.mouse.move(furthest.x, furthest.y);
    await page.mouse.down();
    await page.mouse.up();
    const lit = (await field.locator('circle.car-lab-point').boundingBox())!;
    expect(Math.abs(lit.x + lit.width / 2 - furthest.x)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(lit.y + lit.height / 2 - furthest.y)).toBeLessThanOrEqual(0.5);
    const pointed = await read();
    expect(pointed['The car']).toMatch(/^Driving in /);
    await litAt(pointed);
    await expect(time).toHaveAttribute('aria-valuetext', new RegExp(`^${pointed.Time}`));

    // Steady cruising runs the engine just above the shift-up speed, under the dashed line's grab strip, 8 px either side
    // of it: 50 km/h in 5th is 1,459 rpm, against a line at 1,437.5 rpm. A press there that does not move reads the dot
    // under it and leaves the line where it was.
    const shiftUp = onMap.getByRole('slider', { name: /^Shift up from/ });
    const fuelUse = async (): Promise<string> => (await figuresIn(fuelFigures(lab, 'WLTC class 3b')))['Fuel use'];
    const dashed = async (): Promise<number> => {
      const box = (await field.locator('line.car-lab-reference').boundingBox())!;
      return box.x + box.width / 2;
    };
    const lineX = await dashed();
    const cruising = centers.filter(dot => dot.x > lineX + 1 && dot.x < lineX + 8).sort((a, b) => a.x - b.x)[0]!;
    expect(cruising, 'a dot under the strip, right of the line').toBeDefined();
    const beforeFuel = await fuelUse();
    await page.mouse.move(cruising.x, cruising.y);
    await page.mouse.down();
    await page.mouse.up();
    const litCruising = (await field.locator('circle.car-lab-point').boundingBox())!;
    expect(Math.abs(litCruising.x + litCruising.width / 2 - cruising.x)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(litCruising.y + litCruising.height / 2 - cruising.y)).toBeLessThanOrEqual(0.5);
    await litAt(await read());
    await expect(shiftUp).toHaveAttribute('aria-valuetext', '1,438 rpm, the rule’s least');
    expect(await dashed()).toBe(lineX);
    expect(await fuelUse()).toBe(beforeFuel);

    // Shifting up later, from the slider's keys: 17 steps of 62.5 rpm from the rule's least, 1,437.5 rpm, is 2,500 rpm.
    // The engine then turns faster for the same speed, so the dots move right and the WLTC takes more fuel, as Try
    // this says it will.
    const meanX = (): Promise<number> => dots.evaluateAll(found => found.reduce((sum, dot) => sum + Number(dot.getAttribute('cx')), 0) / found.length);
    await expect(shiftUp).toHaveAttribute('aria-valuetext', '1,438 rpm, the rule’s least');
    const asDesigned = { fuel: await fuelUse(), x: await meanX() };
    for (let step = 0; step < 17; step++) await shiftUp.press('ArrowRight');
    await expect(shiftUp).toHaveAttribute('aria-valuetext', '2,500 rpm');
    expect(await ofMap()).toMatchObject({ 'Shift up from': '2,500 rpm' });
    const later = await fuelUse();
    expect(numberIn(later)).toBeGreaterThan(numberIn(asDesigned.fuel));
    expect(await meanX()).toBeGreaterThan(asDesigned.x);
    await expect(lab.getByRole('complementary', { name: 'Try this' })).toContainText(`the dots move right, and the WLTC takes ${later}.`);
    await expect(field).toHaveAccessibleName(/The car shifts up from 2,500 rpm\./);

    // The same by pointer: the dashed line goes where it is dragged, read off the map's own speed scale, and stops at the
    // rule's least and at 3,000 rpm past the ends.
    const atRpm = async (label: string): Promise<number> => {
      const tick = (await field.getByText(label, { exact: true }).boundingBox())!;
      return tick.x + tick.width / 2;
    };
    const area = (await field.boundingBox())!;
    const dragLine = async (toX: number): Promise<void> => {
      await page.mouse.move(await dashed(), area.y + area.height / 2);
      await page.mouse.down();
      await page.mouse.move(toX, area.y + area.height / 2, { steps: 4 });
      await page.mouse.up();
    };
    await dragLine(await atRpm('2,000'));
    await expect(shiftUp).toHaveAttribute('aria-valuetext', '2,000 rpm');
    await dragLine(area.x + area.width + 40);
    await expect(shiftUp).toHaveAttribute('aria-valuetext', '3,000 rpm');
    await dragLine(area.x - 40);
    await expect(shiftUp).toHaveAttribute('aria-valuetext', '1,438 rpm, the rule’s least');
    expect(await fuelUse()).toBe(asDesigned.fuel);
    await closeCarLab(lab);
  },
};

export const vehicle: Journey = {
  id: 'car',
  title: 'Car that has to reach a top speed',
  steps: [
    shared.openAndState('car', sentence, [/240 km\/h top speed/], combustion, recorded),
    shared.askKind('car', 'A car', [combustion, electric]),
    shared.blankProject('car'),
    // A car asks the most requirements, so it is the tallest card.
    shared.intentCardFits('car', 'A road car, 300 kg payload, top speed 240 km/h', combustion),
    shared.workspaceIntent('car', sentence, combustion, recorded),
    shared.decompose('car', sentence, combustion, 'Engine', ['Body shell', 'Wheel rim', 'Tire', 'Differential', 'Engine block']),
    screening,
    unsupported,
    electricCar,
    partAnalyses,
    massRollUp,
    crossReference,
    report,
    solverResult,
    fabrication,
    sourcing,
    shared.threeStarts('car'),
    shared.layoutMachine('car'),
    shared.fullyDefine('car'),
    shared.lineDimensions('car'),
    shared.ownDesign('car'),
    shared.optionalPurpose('car'),
    shared.loft('car', 'Body shell'),
  ],
};

/* Driving the car from the Drive it step. */

export const cluster = (lab: Locator): Locator => lab.getByRole('region', { name: 'Instrument cluster' });
/** The cluster's readout by its terms: speed, cruise control, gear, engine speed, fuel use now and coolant. */
const readout = (lab: Locator): Promise<Record<string, string>> => lab.locator('dl[aria-label="Cluster readout"] > div').evaluateAll(items =>
  Object.fromEntries(items.map(item => [item.querySelector('dt')!.textContent!.trim(), item.querySelector('dd')!.textContent!.trim()])));
export const reading = async (lab: Locator, term: string): Promise<string> => (await readout(lab))[term]!;
/** The speed the cluster reads, in its own unit. */
const speedOf = async (lab: Locator): Promise<number> => numberIn(await reading(lab, 'Speed'));
/** The lights on the cluster that are on or flashing, each as "Oil pressure, on". */
export const litLights = async (lab: Locator): Promise<string[]> => (await lab.getByRole('list', { name: 'Lights on the cluster' }).getByRole('listitem').allTextContents())
  .filter(text => !text.endsWith(', off'));
export const pedal = (lab: Locator, name: 'Clutch' | 'Brake' | 'Accelerator'): Locator => lab.getByRole('slider', { name });
const gearButton = (lab: Locator, name: string): Locator => lab.getByRole('group', { name: 'Gear lever' }).getByRole('button', { name, exact: true });
export const cruiseButton = (lab: Locator, name: 'CRUISE' | 'SET −' | 'RES +' | 'CANCEL'): Locator => lab.getByRole('group', { name: 'Cruise control' }).getByRole('button', { name, exact: true });
export const clockButton = (lab: Locator, name: 'Paused' | 'Real time' | '10×' | '60×'): Locator => lab.getByRole('group', { name: 'Clock' }).getByRole('button', { name, exact: true });
export const faultButton = (lab: Locator, name: RegExp): Locator => lab.getByRole('region', { name: 'Inject a fault' }).getByRole('button', { name });
export const controllerLog = (lab: Locator): Locator => lab.getByRole('log', { name: 'What the engine controller did' }).getByRole('listitem');
export const storedCodes = (lab: Locator): Locator => lab.getByRole('list', { name: 'Stored trouble codes' }).getByRole('listitem');
/** What a refused move says beside the controls. */
const controlsNotice = (lab: Locator): Locator => lab.getByRole('region', { name: 'Controls' }).getByRole('status');
export const going = (lab: Locator): Locator => lab.locator('.car-lab-going');
/** How long a drive's clock is given to reach a state, in ms: seconds of simulated driving at 60 times real time, or a few at 10 times. */
export const DRIVE_WAIT_MS = 15_000;

/** A new car's lab open at the Drive it step, the drive cruising once the engine's map is in. */
const openDrive = async (context: StepContext): Promise<Locator> => {
  await startCar(context);
  const lab = await openCarLab(context);
  await goToStep(context, lab, 'Drive it');
  await context.expect(cluster(lab)).toBeVisible({ timeout: MAP_WAIT_MS });
  return lab;
};

/** Each light lit is one the part that finds the fault can turn on, as the Warning lights table names its parts. */
const litByPart = async ({ expect }: StepContext, lab: Locator, part: string): Promise<void> => {
  const table = warningLights(lab);
  for (const lit of await litLights(lab)) {
    const name = lit.replace(/, (on|flashing)$/, '');
    if (name === 'Cruise') continue;
    const row = table.getByRole('row').filter({ has: lab.page().getByRole('rowheader', { name: new RegExp(`^${name}`) }) });
    await expect(row.getByRole('cell').last(), name).toContainText(part);
  }
};

const driveCruise: Step = {
  id: 'car.drive-cruise',
  title: 'The Drive it step waits for the engine’s simulation, then cruises at 100 km/h in 6th on cruise control with no warning light; the brake and the clutch cancel it and RES + brings the car back, SET − and RES + move the set speed a km/h or a mile an hour at a press and refuse to go under 30 km/h, the accelerator speeds the car past the set speed and lets it come back, held with the brake it is overridden, and in US units the cluster reads mph, °F and mpg',
  run: async (context) => {
    const { page, expect } = context;

    // In US customary first, on a page that has simulated nothing yet: the step shows how far the engine's simulation
    // has come and no figure of the drive until the cluster can show them all.
    await startCar(context);
    const system = page.getByRole('combobox', { name: 'Unit system' });
    await system.selectOption({ label: 'US customary' });
    const inUs = await openCarLab(context);
    await goToStep(context, inUs, 'Drive it');
    await expect(inUs.getByRole('progressbar', { name: 'Engine speeds simulated' })).toBeVisible();
    await expect(cluster(inUs)).toHaveCount(0);
    await expect(cluster(inUs)).toBeVisible({ timeout: MAP_WAIT_MS });
    await clockButton(inUs, 'Paused').click();
    // 100 km/h is 62.14 mph; cruise control sets whole miles an hour from there.
    expect(await readout(inUs)).toMatchObject({ Speed: '62 mph', 'Cruise control': 'Cruise 62', Gear: '6' });
    expect(await reading(inUs, 'Now')).toMatch(/^\d+\.\d mpg$/);
    expect(await reading(inUs, 'Coolant')).toMatch(/^\d+ °F$/);
    await cruiseButton(inUs, 'RES +').click();
    await expect.poll(() => reading(inUs, 'Cruise control')).toBe('Cruise 63');
    await expect(controllerLog(inUs).first()).toContainText('Cruise set to 63 mph');
    await cruiseButton(inUs, 'SET −').click();
    await cruiseButton(inUs, 'SET −').click();
    await expect.poll(() => reading(inUs, 'Cruise control')).toBe('Cruise 61');
    await closeCarLab(inUs);
    await system.selectOption({ label: 'Metric' });
    await expect(page.getByRole('contentinfo')).toContainText('Showing metric units.');

    // Metric, the map already simulated: cruising at 100 km/h in 6th, the engine's speed what "What is going on" rounds.
    const lab = await openCarLab(context);
    await goToStep(context, lab, 'Drive it');
    await expect(cluster(lab)).toBeVisible();
    for (const card of ['Controls', 'Inject a fault', 'What the engine controller did']) await simulated(context, lab.getByRole('region', { name: card }));
    const cruising = await readout(lab);
    expect(cruising).toMatchObject({ Speed: '100 km/h', 'Cruise control': 'Cruise 100', Gear: '6' });
    await expect(going(lab)).toContainText(`cruise control is holding 100 km/h in 6th at about ${(Math.round(numberIn(cruising['Engine speed']) / 100) * 100).toLocaleString('en-US')} rpm.`);
    expect(await litLights(lab)).toEqual(['Cruise, on']);
    await expect(cluster(lab).getByRole('img', { name: /^Rev counter: [\d,]+ rpm, redline 6,500 rpm$/ })).toBeVisible();
    // The driver controls and the warning lights the step listed before are still there under the drive.
    await expect(lab.getByRole('list', { name: 'Driver controls' })).toBeVisible();
    await expect(warningLights(lab)).toBeVisible();

    // The brake cancels cruise control, which keeps 100 km/h to go back to; RES + goes back to it.
    await clockButton(lab, '10×').click();
    await pedal(lab, 'Brake').press('PageUp');
    await expect(pedal(lab, 'Brake')).toHaveAttribute('aria-valuetext', '25 % pressed');
    await expect.poll(() => reading(lab, 'Cruise control')).toBe('Set 100');
    await expect(controllerLog(lab).first()).toContainText('Cruise cancelledbrake pressed');
    await expect.poll(() => speedOf(lab), { timeout: DRIVE_WAIT_MS }).toBeLessThanOrEqual(90);
    await pedal(lab, 'Brake').press('Home');
    await cruiseButton(lab, 'RES +').click();
    await expect(controllerLog(lab).first()).toContainText('Cruise holding 100 km/h again');
    await expect.poll(() => speedOf(lab), { timeout: DRIVE_WAIT_MS }).toBe(100);
    expect(await litLights(lab)).toEqual(['Cruise, on']);

    // The accelerator takes the car past the set speed with cruise control still holding; let go, the car comes back.
    for (let press = 0; press < 3; press++) await pedal(lab, 'Accelerator').press('PageUp');
    await expect.poll(() => speedOf(lab), { timeout: DRIVE_WAIT_MS }).toBeGreaterThanOrEqual(105);
    expect(await reading(lab, 'Cruise control')).toBe('Cruise 100');
    await pedal(lab, 'Accelerator').press('Home');
    await expect.poll(() => speedOf(lab), { timeout: DRIVE_WAIT_MS }).toBe(100);
    expect(await reading(lab, 'Cruise control')).toBe('Cruise 100');

    // SET − and RES + move the set speed a km/h at a press while it holds.
    await cruiseButton(lab, 'RES +').click();
    await expect.poll(() => reading(lab, 'Cruise control')).toBe('Cruise 101');
    await cruiseButton(lab, 'SET −').click();
    await cruiseButton(lab, 'SET −').click();
    await expect.poll(() => reading(lab, 'Cruise control')).toBe('Cruise 99');
    await expect(controllerLog(lab).first()).toContainText('Cruise set to 99 km/h');

    // The clutch cancels it too, and so does CANCEL.
    await pedal(lab, 'Clutch').press('PageUp');
    await expect.poll(() => reading(lab, 'Cruise control')).toBe('Set 99');
    await expect(controllerLog(lab).first()).toContainText('Cruise cancelledclutch pressed');
    await pedal(lab, 'Clutch').press('Home');
    await cruiseButton(lab, 'RES +').click();
    await expect.poll(() => reading(lab, 'Cruise control')).toBe('Cruise 99');
    await cruiseButton(lab, 'CANCEL').click();
    await expect.poll(() => reading(lab, 'Cruise control')).toBe('Set 99');
    await expect(controllerLog(lab).first()).toContainText('Cruise cancelledCANCEL pressed');

    // Accelerator and brake held together for a second: the brake wins and the controller cuts the engine's torque.
    await pedal(lab, 'Accelerator').press('PageUp');
    await pedal(lab, 'Brake').press('PageUp');
    await expect(controllerLog(lab).filter({ hasText: 'Engine torque cut' })).toContainText('brake and accelerator held together for 1 s', { timeout: DRIVE_WAIT_MS });
    await pedal(lab, 'Brake').press('Home');
    await pedal(lab, 'Accelerator').press('Home');

    // Held still, SET − steps the set speed down to 30 km/h and no lower: 99 − 69 presses.
    await cruiseButton(lab, 'RES +').click();
    await clockButton(lab, 'Paused').click();
    for (let press = 0; press < 69; press++) await cruiseButton(lab, 'SET −').click();
    await expect.poll(() => reading(lab, 'Cruise control')).toBe('Cruise 30');
    await cruiseButton(lab, 'SET −').click();
    await expect(controlsNotice(lab)).toHaveText('Cruise control holds no speed under 30 km/h.');
    expect(await reading(lab, 'Cruise control')).toBe('Cruise 30');
    await closeCarLab(lab);
  },
};

const driveTakeover: Step = {
  id: 'car.drive-takeover',
  title: 'The automatic run drives the WLTC from standing, moving the pedals and the gear lever itself within 3 km/h of the cycle’s speed, until the driver presses the accelerator and takes over, which the controller’s log records; a warning light alone leaves the step unticked, and taking over after one finishes it, with Next leading to Service',
  run: async (context) => {
    const { expect } = context;
    const lab = await openDrive(context);
    await expect(carLabStep(lab, 'Drive it')).not.toHaveAccessibleName(/, done/);

    // A warning light on its own: low oil pressure lights the red light while cruising, and the step stays unticked.
    await faultButton(lab, /^Low oil pressure/).click();
    await expect.poll(() => litLights(lab), { timeout: DRIVE_WAIT_MS }).toContain('Oil pressure, on');
    await faultButton(lab, /^Low oil pressure/).click();
    await expect(faultButton(lab, /^Low oil pressure/)).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => litLights(lab), { timeout: DRIVE_WAIT_MS }).not.toContain('Oil pressure, on');
    await expect(carLabStep(lab, 'Drive it')).not.toHaveAccessibleName(/, done/);

    // The automatic run starts standing in neutral and drives the cycle in the fuel step's gears.
    await clockButton(lab, '60×').click();
    await lab.getByRole('button', { name: 'Run WLTC automatically' }).click();
    await expect(lab.getByRole('button', { name: 'Run WLTC automatically' })).toBeDisabled();
    await expect(controllerLog(lab).first()).toContainText('Automatic run starteddriving the WLTC class 3b in the gears of the fuel step');
    await expect(going(lab)).toContainText(/the automatic run is driving the WLTC class 3b: [\d,]+ of 1,800 s/);
    // Under way, it presses the accelerator and puts the lever into a gear on its own.
    await expect.poll(() => pedal(lab, 'Accelerator').getAttribute('aria-valuenow').then(Number), { timeout: DRIVE_WAIT_MS }).toBeGreaterThan(0);
    await expect(lab.getByRole('group', { name: 'Gear lever' }).getByRole('button', { pressed: true })).not.toHaveAccessibleName('Gear N, neutral', { timeout: DRIVE_WAIT_MS });
    const cycleSecond = async (): Promise<number> => numberIn((await going(lab).textContent())!.split('WLTC class 3b: ')[1]!);
    await expect.poll(cycleSecond, { timeout: DRIVE_WAIT_MS }).toBeGreaterThanOrEqual(200);
    const behind = lab.getByRole('region', { name: 'Controls' }).getByText(/of the WLTC, at most [\d.]+ km\/h off its speed so far\.$/);
    expect(numberIn((await behind.textContent())!.split('at most ')[1]!)).toBeLessThanOrEqual(3);

    // The driver presses the accelerator: the run stops and the log says when and how fast.
    await pedal(lab, 'Accelerator').press('PageUp');
    const tookOver = controllerLog(lab).filter({ hasText: 'Driver took over' });
    await expect(tookOver).toContainText(/accelerator pressed [\d,]+ s into the WLTC, at \d+ km\/h/);
    await expect(going(lab)).not.toContainText('automatic run');
    await expect(lab.getByRole('button', { name: 'Run WLTC automatically' })).toBeEnabled();
    await expect(carLabStep(lab, 'Drive it')).toHaveAccessibleName(/, done/);
    await pedal(lab, 'Accelerator').press('Home');

    await lab.getByRole('button', { name: 'Next: Service' }).click();
    await expect(carLabStep(lab, 'Service')).toHaveAttribute('aria-current', 'step');
    await closeCarLab(lab);
  },
};

const driveFaults: Step = {
  id: 'car.drive-faults',
  title: 'Each of the Drive it step’s four faults, set off while cruising, lights only lights its detecting part can turn on and stores its code: overheating limits torque at 112 °C and lights the red engine temperature light at 120 °C, low oil pressure lights the red oil light, a misfire on cylinder 3 flashes the check engine light until its fuel is cut, and a failed pedal sensor reduces power and turns cruise control off once the accelerator is pressed',
  run: async (context) => {
    const { expect } = context;
    const lab = await openDrive(context);
    await clockButton(lab, '60×').click();
    const codes = (): Promise<string[]> => storedCodes(lab).locator('.car-lab-code').allTextContents();
    const message = cluster(lab).getByRole('status');

    // Overheating: the thermostat stuck shut, the coolant climbs past the torque limit and then the red light.
    // Power reduced shows for the 48 s from 112 °C to 120 °C, and the repair is the log's newest line for about 15 s:
    // under a second each at 60 times, so the clock slows to 10 times at 105 °C, read a tenth of a second apart.
    await faultButton(lab, /^Overheating P0217$/).click();
    await expect(faultButton(lab, /^Overheating/)).toHaveAttribute('aria-pressed', 'true');
    await expect(controllerLog(lab).first()).toContainText('Fault set off: OverheatingThe thermostat sticks shut');
    await expect.poll(async () => numberIn(await reading(lab, 'Coolant')), { timeout: DRIVE_WAIT_MS, intervals: [100] }).toBeGreaterThanOrEqual(105);
    await clockButton(lab, '10×').click();
    await expect(controllerLog(lab).filter({ hasText: 'Fan on full, torque limited to 50 %' })).toContainText(/coolant 112 °C, over the 112 °C limit; code P0217 stored/, { timeout: DRIVE_WAIT_MS });
    await expect(message).toHaveText('Engine hot: power reduced');
    await expect.poll(() => litLights(lab), { timeout: DRIVE_WAIT_MS }).toEqual(expect.arrayContaining(['Check engine, on', 'Engine temperature, on']));
    await expect(message).toHaveText('Engine hot: stop safely');
    expect(numberIn(await reading(lab, 'Coolant'))).toBeGreaterThanOrEqual(120);
    expect(await codes()).toEqual(['P0217']);
    await litByPart(context, lab, 'Coolant temperature sensor');
    await faultButton(lab, /^Overheating/).click();
    await expect(controllerLog(lab).first()).toContainText('Fault repaired: Overheating');

    // Low oil pressure: a worn pump, the red light at once and the code after two seconds of it.
    await lab.getByRole('button', { name: 'Stop and reset' }).click();
    await expect.poll(codes).toEqual([]);
    await expect.poll(() => litLights(lab)).toEqual(['Cruise, on']);
    await faultButton(lab, /^Low oil pressure P0524$/).click();
    await expect.poll(() => litLights(lab), { timeout: DRIVE_WAIT_MS }).toContain('Oil pressure, on');
    await expect(message).toHaveText('Oil pressure low: stop the engine');
    await expect(controllerLog(lab).filter({ hasText: 'Oil pressure light on, code P0524 stored' })).toContainText(/0\.\d+ bar at [\d,]+ rpm, under the 0\.5 bar the switch closes at/, { timeout: DRIVE_WAIT_MS });
    expect(await codes()).toEqual(['P0524']);
    await litByPart(context, lab, 'Oil pressure switch');

    // A misfire on cylinder 3: the light flashes once the monitor has counted it, and holds once the fuel is cut.
    // It flashes for 200 revolutions, five seconds at about 2,400 rpm in real time: at 10 times it is gone in half a
    // second, which a poll reading the cluster a second apart can step over (CI run 52238046384).
    await lab.getByRole('button', { name: 'Stop and reset' }).click();
    await clockButton(lab, 'Real time').click();
    await faultButton(lab, /^Misfire, cylinder 3 P0303$/).click();
    await expect.poll(() => litLights(lab), { timeout: DRIVE_WAIT_MS }).toContain('Check engine, flashing');
    await expect(controllerLog(lab).filter({ hasText: 'Check engine light flashing, code P0303 stored' })).toContainText('cylinder 3 has not fired for 200 revolutions');
    await litByPart(context, lab, 'Crankshaft position sensor');
    await clockButton(lab, '10×').click();
    await expect(controllerLog(lab).filter({ hasText: 'Fuel to cylinder 3 cut' })).toHaveCount(1, { timeout: DRIVE_WAIT_MS });
    await expect.poll(() => litLights(lab)).toContain('Check engine, on');
    expect(await codes()).toEqual(['P0303']);
    // Cruise control makes up for the dead cylinder and holds its speed.
    await expect.poll(() => speedOf(lab), { timeout: DRIVE_WAIT_MS }).toBe(100);

    // A failed pedal sensor shows only once the pedal is pressed far enough for the two sensors to disagree.
    await lab.getByRole('button', { name: 'Stop and reset' }).click();
    await faultButton(lab, /^Failed pedal sensor P2138$/).click();
    await expect.poll(() => litLights(lab)).toEqual(['Cruise, on']);
    await pedal(lab, 'Accelerator').press('PageUp');
    await expect.poll(() => litLights(lab), { timeout: DRIVE_WAIT_MS }).toEqual(['Check engine, on', 'Reduced engine power, on']);
    await expect(controllerLog(lab).filter({ hasText: 'Power reduced, code P2138 stored' })).toContainText('torque held to 25 % and cruise control off');
    await expect(message).toHaveText('Pedal fault: power reduced');
    expect(await reading(lab, 'Cruise control')).toBe('Cruise off');
    await cruiseButton(lab, 'CRUISE').click();
    await expect(controlsNotice(lab)).toHaveText('Cruise control is off while the accelerator pedal’s sensors disagree (P2138).');
    expect(await codes()).toEqual(['P2138']);
    await litByPart(context, lab, 'Accelerator pedal with two position sensors');
    await closeCarLab(lab);
  },
};

const driveManual: Step = {
  id: 'car.drive-manual',
  title: 'Driving by hand from standing: the clutch dragged down and the lever dragged through the gate into 1st, the car pulls away as the clutch comes up; the lever refuses a gear with the clutch up and says why, stopping in gear stalls the engine and lights the oil and charging lights, Start works only with the clutch down, and the clutch let out with no accelerator only creeps',
  run: async (context) => {
    const { page, expect } = context;
    const lab = await openDrive(context);
    // The automatic run stands the car in neutral with the engine idling; pressing the clutch takes it over at once.
    await lab.getByRole('button', { name: 'Run WLTC automatically' }).click();
    await clockButton(lab, '10×').click();

    // Drag the clutch pedal all the way down, as a foot would.
    const clutch = (await pedal(lab, 'Clutch').boundingBox())!;
    await page.mouse.move(clutch.x + clutch.width / 2, clutch.y + 10);
    await page.mouse.down();
    await page.mouse.move(clutch.x + clutch.width / 2, clutch.y + clutch.height + 20, { steps: 5 });
    await page.mouse.up();
    await expect(pedal(lab, 'Clutch')).toHaveAttribute('aria-valuetext', '100 % pressed');
    await expect(controllerLog(lab).filter({ hasText: 'Driver took over' })).toContainText('clutch pressed');
    expect(await readout(lab)).toMatchObject({ Speed: '0 km/h', Gear: 'N' });

    // Drag the knob from neutral along the gate and up into 1st: where 1st sits on the gate is where its label is.
    const gate = lab.locator('.car-lab-gate > svg');
    const knob = (await gate.locator('.car-lab-gate-knob').boundingBox())!;
    const first = (await gearButton(lab, 'Gear 1').boundingBox())!;
    const middleY = knob.y + knob.height / 2;
    await page.mouse.move(knob.x + knob.width / 2, middleY);
    await page.mouse.down();
    await page.mouse.move(first.x + first.width / 2, middleY, { steps: 4 });
    await page.mouse.move(first.x + first.width / 2, first.y + first.height + 4, { steps: 4 });
    await page.mouse.up();
    await expect(gearButton(lab, 'Gear 1')).toHaveAttribute('aria-pressed', 'true');
    expect(await reading(lab, 'Gear')).toBe('1');

    // A little accelerator, and the clutch let up a step at a time: the car pulls away in 1st.
    await pedal(lab, 'Accelerator').press('PageUp');
    for (let press = 0; press < 20; press++) await pedal(lab, 'Clutch').press('ArrowDown');
    await expect(pedal(lab, 'Clutch')).toHaveAttribute('aria-valuetext', '0 % pressed');
    await expect.poll(() => speedOf(lab), { timeout: DRIVE_WAIT_MS }).toBeGreaterThanOrEqual(10);
    expect(await reading(lab, 'Gear')).toBe('1');

    // With the clutch up the lever does not go into 2nd, and says why.
    await gearButton(lab, 'Gear 2').click();
    await expect(controlsNotice(lab)).toHaveText('Press the clutch past 90 % to move the lever into 2nd.');
    await expect(gearButton(lab, 'Gear 1')).toHaveAttribute('aria-pressed', 'true');

    // Braking firmly to a stop in gear with the clutch up stalls the engine: the oil pressure and charging lights come
    // on. A light brake is not enough, since the idle speed governor may open the throttle as far as full load.
    await pedal(lab, 'Accelerator').press('Home');
    for (let press = 0; press < 3; press++) await pedal(lab, 'Brake').press('PageUp');
    await expect(pedal(lab, 'Brake')).toHaveAttribute('aria-valuetext', '75 % pressed');
    await expect(controllerLog(lab).filter({ hasText: 'Engine stalled' })).toContainText('engine speed fell under 400 rpm', { timeout: DRIVE_WAIT_MS });
    await expect(cluster(lab).getByRole('status')).toHaveText('Engine stalled: clutch down, then Start');
    await expect.poll(() => litLights(lab)).toEqual(expect.arrayContaining(['Oil pressure, on', 'Battery charging, on']));
    await expect.poll(() => speedOf(lab), { timeout: DRIVE_WAIT_MS }).toBe(0);

    // Start works only with the clutch down.
    await lab.getByRole('button', { name: 'Start engine' }).click();
    await expect(controlsNotice(lab)).toHaveText('Press the clutch past 90 % to start the engine.');
    await pedal(lab, 'Clutch').press('End');
    await lab.getByRole('button', { name: 'Start engine' }).click();
    await expect(controllerLog(lab).first()).toContainText('Engine startedStart pressed with the clutch down');
    await expect(lab.getByRole('button', { name: 'Engine running' })).toBeDisabled();
    await expect.poll(() => litLights(lab)).toEqual([]);

    // The clutch let out at once in 1st with the brake off and no accelerator: the idle speed governor holds the engine
    // and the car creeps at walking pace, no faster.
    await pedal(lab, 'Brake').press('Home');
    await pedal(lab, 'Clutch').press('Home');
    await clockButton(lab, 'Real time').click();
    await page.waitForTimeout(1500);
    expect(await speedOf(lab)).toBeLessThanOrEqual(6);
    await closeCarLab(lab);
  },
};

const driveStall: Step = {
  id: 'car.drive-stall',
  title: 'Braking the cruising car to a stop in 6th stalls the engine and the set speed stays: after Start with the clutch down the cluster still reads Set 100, and RES + is refused for the clutch, not as if cruise control were off',
  run: async (context) => {
    const { expect } = context;
    const lab = await openDrive(context);
    await clockButton(lab, '10×').click();
    // The brake cancels cruise control; held down in 6th with the clutch up the engine falls under 400 rpm.
    for (let press = 0; press < 4; press++) await pedal(lab, 'Brake').press('PageUp');
    await expect(controllerLog(lab).filter({ hasText: 'Engine stalled' })).toContainText('engine speed fell under 400 rpm', { timeout: DRIVE_WAIT_MS });
    await expect.poll(() => speedOf(lab), { timeout: DRIVE_WAIT_MS }).toBe(0);
    expect(await reading(lab, 'Cruise control')).toBe('Set 100');

    await pedal(lab, 'Brake').press('Home');
    await pedal(lab, 'Clutch').press('End');
    await lab.getByRole('button', { name: 'Start engine' }).click();
    await expect(controllerLog(lab).first()).toContainText('Engine startedStart pressed with the clutch down');
    expect(await reading(lab, 'Cruise control')).toBe('Set 100');
    // Cruise control still has 100 km/h to go back to: RES + is refused only for the clutch held down.
    await cruiseButton(lab, 'RES +').click();
    await expect(controlsNotice(lab)).toHaveText('Let the clutch out first.');
    await closeCarLab(lab);
  },
};

const driveNarrow: Step = {
  id: 'car.drive-narrow',
  title: 'In a window 390 px wide, every control of the Drive it step, the pedals, the gear lever, the cruise control and clock buttons, the automatic run and the faults, sits whole in the window, and no window tried from 390 px to 1,464 px wide, an iPad’s 820 px and 834 px among them, hides part of the cluster, the controls, the faults or the log behind a sideways scroll',
  run: (context) => inWindow(context, phone, 'Drive it', async (lab) => {
    const { page, expect } = context;
    await expect(cluster(lab)).toBeVisible({ timeout: MAP_WAIT_MS });
    const controls = [
      pedal(lab, 'Clutch'), pedal(lab, 'Brake'), pedal(lab, 'Accelerator'),
      ...['Gear R, reverse', 'Gear 1', 'Gear 2', 'Gear 3', 'Gear 4', 'Gear 5', 'Gear 6', 'Gear N, neutral'].map(name => gearButton(lab, name)),
      lab.locator('.car-lab-gate > svg'),
      ...(['CRUISE', 'SET −', 'RES +', 'CANCEL'] as const).map(name => cruiseButton(lab, name)),
      lab.getByRole('button', { name: 'Run WLTC automatically' }), lab.getByRole('button', { name: 'Stop and reset' }),
      ...(['Paused', 'Real time', '10×', '60×'] as const).map(name => clockButton(lab, name)),
      ...[/^Overheating/, /^Low oil pressure/, /^Misfire/, /^Failed pedal sensor/].map(name => faultButton(lab, name)),
      cluster(lab).getByRole('img', { name: /^Rev counter/ }), cluster(lab).getByRole('img', { name: /^Speedometer/ }),
    ];
    for (const control of controls) {
      await control.evaluate((found) => found.scrollIntoView({ block: 'center' }));
      await expect(control).toBeInViewport({ ratio: 1 });
    }
    const parts = [cluster(lab), lab.locator('.car-lab-gate'), lab.getByRole('region', { name: 'Inject a fault' }), lab.getByRole('log', { name: 'What the engine controller did' })];
    const widths = [820, 834];
    for (let width = 390; width <= 1464; width += 20) widths.push(width);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      for (const part of parts) expect(await sidewaysScroll(part), `a window ${width} px wide`).toEqual([]);
    }
  }),
};

/* Servicing the car from the Service step, which reads the drive of the Drive it step. */

const troubleCodes = (lab: Locator): Locator => lab.getByRole('region', { name: 'Trouble codes', exact: true });
export const codesRead = (lab: Locator): Locator => lab.getByRole('list', { name: 'Trouble codes read' }).getByRole('listitem');
const controllerStatus = (lab: Locator): Promise<Record<string, string>> => figuresIn(lab.locator('dl[aria-label="Engine controller status"]'));
export const freezeFrame = (lab: Locator): Locator => lab.locator('dl[aria-label="Freeze frame"]');
export const clearCodes = (lab: Locator): Locator => troubleCodes(lab).getByRole('button', { name: 'Clear codes' });
export const clearedNote = (lab: Locator): Locator => troubleCodes(lab).getByRole('status');
const liveData = (lab: Locator): Locator => lab.getByRole('region', { name: 'Live data', exact: true });
/** The scan tool's live data by name, the standard and the maker's own together: the figure alone, without its note. */
const liveFigures = async (lab: Locator): Promise<Record<string, string>> => ({
  ...await figuresIn(lab.locator('dl[aria-label="Standard live data"]')),
  ...await figuresIn(lab.locator('dl[aria-label="The maker’s live data"]')),
});
const live = async (lab: Locator, name: string): Promise<string> => (await liveFigures(lab))[name]!;
export const schedule = (lab: Locator): Locator => lab.getByRole('region', { name: 'Maintenance schedule', exact: true });
export const odometer = (lab: Locator): Locator => schedule(lab).getByRole('slider', { name: /^Odometer/ });
/** The next visit's figures by name, each as "45,000 km — in 5,000 km": the figure, then its note when it has one. */
export const nextVisit = (lab: Locator): Promise<Record<string, string>> => lab.locator('dl[aria-label="Next service visit"] > div').evaluateAll(items =>
  Object.fromEntries(items.map(item => {
    const figure = item.querySelector('dd')!;
    const note = figure.querySelector('span')?.textContent?.trim();
    return [item.querySelector('dt')!.textContent!.trim(), `${figure.firstChild!.textContent!.trim()}${note ? ` — ${note}` : ''}`];
  })));
const visitLines = (lab: Locator, heading: string): Promise<string[]> => schedule(lab).getByRole('list', { name: heading }).getByRole('listitem').allTextContents();
const scheduleRow = (lab: Locator, name: string): Locator => schedule(lab).getByRole('list', { name: 'Maintenance schedule' }).getByRole('listitem')
  .filter({ has: lab.page().locator('strong', { hasText: new RegExp(`^${name}$`) }) });
/** The four lines the MF-1's schedule, the Kia Gamma 1.6 MPI's, calls in every 15,000 km for: the oil replaced and the
 * air filter, the brake fluid and the every-visit checks inspected. */
const EVERY_VISIT = 'Brakes, tires, steering, suspension, exhaust, battery and air conditioning';

/** A new car's drive with a misfire on cylinder 3 stored, read in the Service step, and the drive time at which Drive
 * it's controller log says the code was stored. */
const misfireInService = async (context: StepContext): Promise<{ lab: Locator; loggedAt: string }> => {
  const { expect } = context;
  const lab = await openDrive(context);
  await faultButton(lab, /^Misfire, cylinder 3 P0303$/).click();
  // The monitor counts 200 revolutions, about 5 s at 2,400 rpm in real time.
  await expect(storedCodes(lab)).toContainText(['P0303'], { timeout: DRIVE_WAIT_MS });
  const loggedAt = (await controllerLog(lab).filter({ hasText: 'code P0303 stored' }).locator('.car-lab-log-time').textContent())!;
  await goToStep(context, lab, 'Service');
  return { lab, loggedAt };
};

const serviceCodes: Step = {
  id: 'car.service-codes',
  title: 'The Service step reads the code a misfire set off in Drive it stored, its likely cause, the part to replace and the freeze frame kept with it; Clear codes before the repair turns the check engine light off only until the misfire monitor stores the code again, while replacing the ignition coil and then clearing the code keeps it away, empties Drive it’s stored codes and finishes the step',
  run: async (context) => {
    const { expect } = context;
    const { lab, loggedAt } = await misfireInService(context);
    await expect(carLabStep(lab, 'Service')).not.toHaveAccessibleName(/, done/);
    for (const card of ['Trouble codes', 'Live data', 'Maintenance schedule']) await simulated(context, lab.getByRole('region', { name: card, exact: true }));
    await expect(going(lab)).toContainText(/the scan tool is reading the drive from Drive it, at \d+ km\/h in 6th: one code stored, P0303, and the check engine light (flashing|on)\./);

    // The code, what likely caused it and the part a technician replaces, and the light it keeps on.
    expect((await controllerStatus(lab))['Check engine light']).toMatch(/^(flashing|on)$/);
    expect((await controllerStatus(lab))['Stored codes']).toBe('1');
    await expect(codesRead(lab)).toHaveCount(1);
    const code = codesRead(lab).first();
    await expect(code).toContainText('P0303 Cylinder 3 misfire detected');
    await expect(code).toContainText('Likely cause: the ignition coil of cylinder 3 has failed, so that cylinder does not fire.');
    const storedAt = (await code.textContent())!.match(/Stored ([\d,]+ s) into the drive/)![1];
    expect(storedAt).toBe(loggedAt);

    // The freeze frame is the engine the moment the code was stored: cruising at 100 km/h in 6th, 2,397 rpm, which the
    // dead cylinder has pulled down a little, and warm.
    await expect(troubleCodes(lab)).toContainText(`The engine as it was when P0303 was stored, ${storedAt} into the drive.`);
    const frame = await figuresIn(freezeFrame(lab));
    expect(numberIn(frame['Engine speed'])).toBeGreaterThan(2300);
    expect(numberIn(frame['Engine speed'])).toBeLessThanOrEqual(2397);
    expect(numberIn(frame['Vehicle speed'])).toBeGreaterThanOrEqual(97);
    expect(numberIn(frame['Vehicle speed'])).toBeLessThanOrEqual(100);
    expect(numberIn(frame['Coolant temperature'])).toBeGreaterThanOrEqual(89);
    expect(numberIn(frame['Coolant temperature'])).toBeLessThanOrEqual(92);
    expect(frame['Calculated load']).toMatch(/^\d+ %$/);

    // Cleared before the repair: the light goes off, then the monitor finds the misfire again and stores the code.
    await clearCodes(lab).click();
    await expect(clearedNote(lab)).toHaveText(/^Cleared P0303, [\d,]+ s into the drive\. P0303 will come back: its fault is still there for the monitor to find\. Replace the part, then clear the code again\.$/);
    expect(await controllerStatus(lab)).toMatchObject({ 'Check engine light': 'off', 'Stored codes': '0' });
    await expect(codesRead(lab)).toHaveCount(0);
    await expect(troubleCodes(lab)).toContainText('None: the controller keeps one with the first code it stores.');
    // With nothing left to clear the button says so, and keeps the focus its press gave it.
    await expect(clearCodes(lab)).toBeDisabled();
    await expect(clearCodes(lab)).toBeFocused();
    await clockButton(lab, '10×').click();
    await expect(codesRead(lab)).toHaveCount(1, { timeout: DRIVE_WAIT_MS });
    await expect(codesRead(lab).first()).toContainText('P0303');
    expect((await controllerStatus(lab))['Check engine light']).toMatch(/^(flashing|on)$/);
    await expect(carLabStep(lab, 'Service')).not.toHaveAccessibleName(/, done/);

    // Repaired, the code stays stored until it is cleared, and the focus moves on to Clear codes; cleared, it stays away.
    await codesRead(lab).first().getByRole('button', { name: 'Install a new pencil ignition coil' }).click();
    await expect(codesRead(lab).first()).toContainText('Repaired: the pencil ignition coil is new. Clear codes to erase the code.');
    await expect(clearCodes(lab)).toBeFocused();
    expect((await controllerStatus(lab))['Check engine light']).toBe('on');
    await clearCodes(lab).click();
    await expect(clearedNote(lab)).toHaveText(/^Cleared P0303, [\d,]+ s into the drive\. Its fault is repaired, so it stays cleared\.$/);
    await expect(carLabStep(lab, 'Service')).toHaveAccessibleName(/, done/);
    await clockButton(lab, '60×').click();
    const time = async (): Promise<number> => numberIn((await liveData(lab).getByText(/^Drive time/).textContent())!);
    const cleared = await time();
    await expect.poll(time, { timeout: DRIVE_WAIT_MS }).toBeGreaterThanOrEqual(cleared + 60);
    expect(await controllerStatus(lab)).toMatchObject({ 'Check engine light': 'off', 'Stored codes': '0' });

    // Drive it reads the same drive: no codes stored, no check engine light, and the log says what Service did.
    await goToStep(context, lab, 'Drive it');
    await expect(storedCodes(lab)).toHaveCount(0);
    await expect(lab.getByRole('region', { name: 'What the engine controller did' })).toContainText('None yet.');
    expect(await litLights(lab)).not.toContainEqual(expect.stringMatching(/^Check engine/));
    await expect(controllerLog(lab).filter({ hasText: 'Trouble codes cleared: P0303' }).first()).toContainText('Clear codes pressed in Service: the check engine light goes off and each monitor starts again');
    await expect(controllerLog(lab).filter({ hasText: 'Fault repaired: Misfire, cylinder 3' })).toContainText('its code stays stored until Clear codes in Service, or Stop and reset, erases it');
    await closeCarLab(lab);
  },
};

const serviceLiveData: Step = {
  id: 'car.service-live-data',
  title: 'Opened first, the Service step shows how far the engine’s simulation has come and the maintenance schedule at once, then a new car’s drive with no code stored and the scan tool’s live data on the drive’s one clock, which stands still while another step is open: paused, its engine speed, vehicle speed and coolant agree with Drive it’s cluster, overheating raises the coolant and turns the fan on, a new thermostat fitted with the coolant still over 112 °C does not keep its code cleared, a failed pedal sensor reads a quarter of the first sensor’s volts where a healthy one reads half, and a misfire stores no code until its monitor has counted, the count climbing to 200 and stopping',
  run: async (context) => {
    const { page, expect } = context;
    await startCar(context);
    const lab = await openCarLab(context);
    await goToStep(context, lab, 'Service');
    await expect(lab.getByRole('progressbar', { name: 'Engine speeds simulated' })).toBeVisible();
    await expect(liveData(lab)).toHaveCount(0);
    await expect(schedule(lab)).toBeVisible();
    await expect(liveData(lab)).toBeVisible({ timeout: MAP_WAIT_MS });
    expect(await controllerStatus(lab)).toMatchObject({ 'Check engine light': 'off', 'Stored codes': '0' });
    await expect(troubleCodes(lab)).toContainText('No codes stored.');

    // One clock: at 10× the drive's time moves about ten seconds a second while Service is open, where a second clock
    // would make it twenty, and it stands still while a step that does not read the drive is open. Frames longer than
    // the clock's 0.1 s are cut short, so a slow runner reads less than ten.
    await clockButton(lab, '10×').click();
    const rate = await liveData(lab).evaluate(async card => {
      const read = (): number => Number(/Drive time ([\d,]+) s/.exec(card.textContent!)![1].replaceAll(',', ''));
      const [from, started] = [read(), performance.now()];
      await new Promise(done => setTimeout(done, 3000));
      return (read() - from) / ((performance.now() - started) / 1000);
    });
    expect(rate).toBeGreaterThan(5);
    expect(rate).toBeLessThan(15);
    const driveSeconds = async (): Promise<number> => numberIn((await liveData(lab).getByText(/^Drive time/).textContent())!);
    const left = await driveSeconds();
    await goToStep(context, lab, 'The car and its parts');
    // Two seconds away would be 20 s of drive time with the clock running.
    await page.waitForTimeout(2000);
    await goToStep(context, lab, 'Service');
    expect(await driveSeconds() - left).toBeLessThan(5);

    // Paused, the scan tool and the cluster read the same moment of the one drive.
    await clockButton(lab, 'Paused').click();
    const read = await liveFigures(lab);
    expect(read).toMatchObject({ 'Vehicle speed': '100 km/h', 'Fuel tank level': '100 %', 'Pedal sensor 1': '0.50 V', 'Pedal sensor 2': '0.25 V', 'Cylinder 3 misfires': '0', 'Cooling fan': 'off' });
    expect(read['Calculated load']).toMatch(/^\d+ %$/);
    await goToStep(context, lab, 'Drive it');
    await expect(clockButton(lab, 'Paused')).toHaveAttribute('aria-pressed', 'true');
    const cruising = await readout(lab);
    expect(cruising['Engine speed']).toBe(read['Engine speed']);
    expect(cruising.Speed).toBe(read['Vehicle speed']);
    expect(Math.abs(numberIn(cruising.Coolant) - numberIn(read['Coolant temperature']))).toBeLessThanOrEqual(0.5);

    // Overheating: the coolant climbs and the fan comes on, read from Service.
    await faultButton(lab, /^Overheating P0217$/).click();
    await goToStep(context, lab, 'Service');
    await clockButton(lab, '60×').click();
    await expect.poll(async () => numberIn(await live(lab, 'Coolant temperature')), { timeout: DRIVE_WAIT_MS }).toBeGreaterThanOrEqual(105);
    await expect.poll(() => live(lab, 'Cooling fan'), { timeout: DRIVE_WAIT_MS }).toBe('on');

    // A new thermostat fitted while the coolant is still over 112 °C, the overheating code comes back as soon as it is
    // cleared, and the step says to let the engine cool first.
    await expect(codesRead(lab)).toContainText(['P0217'], { timeout: DRIVE_WAIT_MS });
    await clockButton(lab, 'Paused').click();
    expect(numberIn(await live(lab, 'Coolant temperature'))).toBeGreaterThanOrEqual(112);
    await codesRead(lab).first().getByRole('button', { name: 'Install a new map-controlled thermostat with housing' }).click();
    await clearCodes(lab).click();
    await expect(clearedNote(lab)).toHaveText(/^Cleared P0217, [\d,]+ s into the drive\. P0217 will come back: the thermostat is new, but the coolant is still over 112 °C\. Let it cool, then clear the code again\.$/);
    await clockButton(lab, 'Real time').click();
    await expect(codesRead(lab)).toContainText(['P0217']);
    await expect(carLabStep(lab, 'Service')).not.toHaveAccessibleName(/, done/);

    // A quarter pressed, the first sensor reads 0.5 + 4 × 0.25 = 1.50 V; a healthy second reads half that, 0.75 V, and
    // the failed one half again, 0.375 V, shown to two places.
    await goToStep(context, lab, 'Drive it');
    await lab.getByRole('button', { name: 'Stop and reset' }).click();
    await faultButton(lab, /^Failed pedal sensor P2138$/).click();
    await pedal(lab, 'Accelerator').press('PageUp');
    await expect(pedal(lab, 'Accelerator')).toHaveAttribute('aria-valuetext', '25 % pressed');
    await goToStep(context, lab, 'Service');
    await clockButton(lab, 'Paused').click();
    expect(await live(lab, 'Pedal sensor 1')).toBe('1.50 V');
    expect(await live(lab, 'Pedal sensor 2')).toBe('0.38 V');
    await expect(codesRead(lab)).toContainText(['P2138']);

    // A misfire: the count climbs one each second revolution until the controller cuts the cylinder's fuel at 400.
    await goToStep(context, lab, 'Drive it');
    await lab.getByRole('button', { name: 'Stop and reset' }).click();
    await faultButton(lab, /^Misfire, cylinder 3 P0303$/).click();
    await goToStep(context, lab, 'Service');
    // In real time the monitor's 200 revolutions take about 5 s: the misfires are counted at once, and no code stored yet.
    await clockButton(lab, 'Real time').click();
    await expect.poll(async () => numberIn(await live(lab, 'Cylinder 3 misfires')), { timeout: DRIVE_WAIT_MS }).toBeGreaterThan(0);
    await expect(codesRead(lab)).toHaveCount(0);
    await clockButton(lab, '10×').click();
    await expect.poll(() => live(lab, 'Cylinder 3 misfires'), { timeout: DRIVE_WAIT_MS }).toBe('200');
    await clockButton(lab, '60×').click();
    const time = async (): Promise<number> => numberIn((await liveData(lab).getByText(/^Drive time/).textContent())!);
    const cut = await time();
    await expect.poll(time, { timeout: DRIVE_WAIT_MS }).toBeGreaterThanOrEqual(cut + 30);
    expect(await live(lab, 'Cylinder 3 misfires')).toBe('200');
    await closeCarLab(lab);
  },
};

const serviceSchedule: Step = {
  id: 'car.service-schedule',
  title: 'The Service step’s maintenance schedule, the Kia Gamma 1.6 MPI’s, calls a new car in at 15,000 km; dragging its odometer line to 40,000 km brings the next visit to 45,000 km, which replaces the oil and the air filter, the slider’s arrow keys move it 1,000 km a press to the 60,000 km visit, which replaces four parts and inspects seven, dragged past either end of the chart it stops at 240,000 km and at 0 km, and in US units it reads miles',
  run: async (context) => {
    const { page, expect } = context;
    await startCar(context);
    const lab = await openCarLab(context);
    await goToStep(context, lab, 'Service');
    await simulated(context, schedule(lab));

    // Every line of the schedule, in words, and the two with none.
    await expect(schedule(lab).getByRole('list', { name: 'Maintenance schedule' }).getByRole('listitem')).toHaveCount(16);
    await expect(scheduleRow(lab, 'Engine oil and filter')).toContainText('Replace every 15,000 km or 12 months');
    await expect(scheduleRow(lab, 'Air filter')).toContainText('Inspect every 15,000 km or 12 months; replace every 45,000 km or 36 months');
    await expect(scheduleRow(lab, 'Coolant')).toContainText('Replace first at 210,000 km or 120 months, then every 30,000 km or 24 months');
    await expect(scheduleRow(lab, 'Spark plugs')).toContainText('Replace every 60,000 km');
    await expect(scheduleRow(lab, 'Timing chain')).toContainText('No scheduled service');
    await expect(schedule(lab)).toContainText('Driven 15,000 km a year, the two come together, but for the coolant’s first change, due at 120 months, about 150,000 km, before its 210,000 km.');

    // A new car's first visit.
    await expect(odometer(lab)).toHaveAttribute('aria-valuetext', '0 km');
    expect(await nextVisit(lab)).toEqual({ 'Next visit': '15,000 km — in 15,000 km', 'The visit after': '30,000 km' });
    expect(await visitLines(lab, 'Replace at 15,000 km')).toEqual(['Engine oil and filter']);
    expect(await visitLines(lab, 'Inspect at 15,000 km')).toEqual(['Air filter', 'Brake and clutch fluid', EVERY_VISIT]);

    // Dragged along the chart to 40,000 km, a sixth of its 240,000 km. The lab shows under the ribbon, where the chart
    // starts below the window.
    await schedule(lab).locator('.car-lab-schedule-drag').scrollIntoViewIfNeeded();
    const area = (await schedule(lab).locator('.car-lab-schedule-drag').boundingBox())!;
    const xAt = (km: number): number => area.x + area.width * km / 240_000;
    await page.mouse.move(xAt(10_000), area.y + 40);
    await page.mouse.down();
    await page.mouse.move(xAt(40_000), area.y + 60, { steps: 6 });
    await page.mouse.up();
    await expect(odometer(lab)).toHaveAttribute('aria-valuetext', '40,000 km');
    await expect(schedule(lab)).toContainText('Odometer, 40,000 km');
    const line = (await schedule(lab).locator('.car-lab-schedule-odometer').boundingBox())!;
    expect(Math.abs(line.x + line.width / 2 - xAt(40_000))).toBeLessThanOrEqual(2);
    expect(await nextVisit(lab)).toEqual({ 'Next visit': '45,000 km — in 5,000 km', 'The visit after': '60,000 km' });
    expect(await visitLines(lab, 'Replace at 45,000 km')).toEqual(['Engine oil and filter', 'Air filter']);
    expect(await visitLines(lab, 'Inspect at 45,000 km')).toEqual(['Brake and clutch fluid', EVERY_VISIT]);

    // The slider's keys: five presses to the visit itself, which is due, and one more to the next.
    for (let press = 0; press < 5; press++) await odometer(lab).press('ArrowRight');
    expect((await nextVisit(lab))['Next visit']).toBe('45,000 km — due now');
    await odometer(lab).press('ArrowRight');
    await expect(odometer(lab)).toHaveAttribute('aria-valuetext', '46,000 km');
    expect(await nextVisit(lab)).toEqual({ 'Next visit': '60,000 km — in 14,000 km', 'The visit after': '75,000 km' });
    expect(await visitLines(lab, 'Replace at 60,000 km')).toEqual(['Engine oil and filter', 'Brake and clutch fluid', 'Cabin air filter', 'Spark plugs']);
    expect(await visitLines(lab, 'Inspect at 60,000 km')).toEqual(['Air filter', 'Radiator, coolant hoses and water pump', 'Crankcase ventilation hoses', 'Drive shafts and their boots',
      'Parking brake', 'Fuel lines, vapor hoses and filler cap', EVERY_VISIT]);
    await odometer(lab).press('Home');
    expect((await nextVisit(lab))['Next visit']).toBe('15,000 km — in 15,000 km');

    // Dragged on past either end of the chart, the odometer stops at its end: 240,000 km, then 0 km. The slider's keys
    // scrolled the chart's top above the window, so it is found again and pressed near its foot, above the slider.
    const chart = (await schedule(lab).locator('.car-lab-schedule-drag').boundingBox())!;
    const chartAt = (km: number): number => chart.x + chart.width * km / 240_000;
    const foot = chart.y + chart.height - 20;
    const lineAt = async (): Promise<number> => {
      const box = (await schedule(lab).locator('.car-lab-schedule-odometer').boundingBox())!;
      return box.x + box.width / 2;
    };
    await page.mouse.move(chartAt(200_000), foot);
    await page.mouse.down();
    await page.mouse.move(chart.x + chart.width + 30, foot, { steps: 6 });
    await expect(odometer(lab)).toHaveAttribute('aria-valuetext', '240,000 km');
    expect(Math.abs(await lineAt() - chartAt(240_000))).toBeLessThanOrEqual(2);
    await page.mouse.move(chart.x - 30, foot, { steps: 12 });
    await page.mouse.up();
    await expect(odometer(lab)).toHaveAttribute('aria-valuetext', '0 km');
    expect(Math.abs(await lineAt() - chartAt(0))).toBeLessThanOrEqual(2);
    expect((await nextVisit(lab))['Next visit']).toBe('15,000 km — in 15,000 km');
    await closeCarLab(lab);

    // In US units, in miles: 15,000 km is 9,321 mi, and 25,000 mi is 40,234 km, so the next visit is 45,000 km, 27,962 mi.
    const system = page.getByRole('combobox', { name: 'Unit system' });
    await system.selectOption({ label: 'US customary' });
    const inUs = await openCarLab(context);
    await goToStep(context, inUs, 'Service');
    await expect(scheduleRow(inUs, 'Engine oil and filter')).toContainText('Replace every 9,321 mi or 12 months');
    expect((await nextVisit(inUs))['Next visit']).toBe('9,321 mi — in 9,321 mi');
    await odometer(inUs).fill('25000');
    await expect(odometer(inUs)).toHaveAttribute('aria-valuetext', '25,000 mi');
    expect(await nextVisit(inUs)).toEqual({ 'Next visit': '27,962 mi — in 2,962 mi', 'The visit after': '37,282 mi' });
    await closeCarLab(inUs);
    await system.selectOption({ label: 'Metric' });
    await expect(page.getByRole('contentinfo')).toContainText('Showing metric units.');
  },
};

const serviceNarrow: Step = {
  id: 'car.service-narrow',
  title: 'In a window 390 px wide, every control of the Service step, the part to replace, Clear codes, the clock buttons, the odometer’s slider and each line of the schedule, sits whole in the window, and no window tried from 390 px to 1,464 px wide, an iPad’s 820 px and 834 px among them, hides part of the trouble codes, the live data or the schedule behind a sideways scroll',
  run: (context) => inWindow(context, phone, 'Drive it', async (lab) => {
    const { page, expect } = context;
    await expect(cluster(lab)).toBeVisible({ timeout: MAP_WAIT_MS });
    await faultButton(lab, /^Misfire, cylinder 3 P0303$/).click();
    await expect(storedCodes(lab)).toContainText(['P0303'], { timeout: DRIVE_WAIT_MS });
    await goToStep(context, lab, 'Service');
    const controls = [
      codesRead(lab).first().getByRole('button', { name: 'Install a new pencil ignition coil' }), clearCodes(lab),
      ...(['Paused', 'Real time', '10×', '60×'] as const).map(name => clockButton(lab, name)),
      odometer(lab),
      ...await schedule(lab).getByRole('list', { name: 'Maintenance schedule' }).getByRole('listitem').all(),
    ];
    for (const control of controls) {
      await control.evaluate((found) => found.scrollIntoView({ block: 'center' }));
      await expect(control).toBeInViewport({ ratio: 1 });
    }
    const parts = [troubleCodes(lab), liveData(lab), schedule(lab)];
    const widths = [820, 834];
    for (let width = 390; width <= 1464; width += 20) widths.push(width);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      for (const part of parts) expect(await sidewaysScroll(part), `a window ${width} px wide`).toEqual([]);
    }
  }),
};

/**
 * The MF-1 car in the car lab, which CI runs as a job of its own so the car journey keeps its room. Every step here
 * starts its own car, so none needs what another journey left behind.
 */
export const carLab: Journey = {
  id: 'car-lab',
  title: 'MF-1 car in the car lab: parts list, download, engine, drag, top speed and fuel on drive cycles',
  steps: [partsList, partsDownload, engineSheet, engineSheetNarrow, warningLightsNarrow, warningLightsTablet, engineSimulation, engineCycle, dragBuildUp, topSpeed, fuelCycles, fuelMap, fuelTablesNarrow],
};

/** The parts list's views, its search and the model that answers a pick, a job of its own beside the car lab's so each
 * keeps its room. */
export const carParts: Journey = {
  id: 'car-parts',
  title: 'MF-1 car in the car lab: the parts list as Structured and Flattened, its search, and the model that lights the system of a picked part',
  steps: [partsViews, partsSearch, partsModel, partsNarrow],
};

/** Driving the MF-1 from the car lab's Drive it step, a job of its own beside the car lab's so each keeps its room. */
export const carDrive: Journey = {
  id: 'car-drive',
  title: 'MF-1 car in the car lab: driving it with cruise control, the automatic run, a take over and four faults',
  steps: [driveCruise, driveTakeover, driveFaults, driveManual, driveNarrow],
};

/** A stall in the Drive it step and the set speed it keeps, a job of its own because the drive's five steps fill theirs. */
export const carDriveStall: Journey = {
  id: 'car-drive-stall',
  title: 'MF-1 car in the car lab: stalling the cruising car and restarting it with cruise control still holding its set speed',
  steps: [driveStall],
};

/** Servicing the MF-1 from the car lab's Service step, a job of its own beside the drive's so each keeps its room. */
export const carService: Journey = {
  id: 'car-service',
  title: 'MF-1 car in the car lab: reading and clearing its trouble codes, its live data and its maintenance schedule',
  steps: [serviceCodes, serviceLiveData, serviceSchedule, serviceNarrow],
};

/* The car lab in a document tab of its own beside the design's, with a ribbon tab of its own commands, its line in the
 * status bar, and Try this items that tick themselves once what they ask is done, built from the approved design for
 * the lab's tab and guide. */

export const documentStrip = (page: Page): Locator => page.getByRole('navigation', { name: 'Open documents' });
/** The tab of the car the steps start, named from the sentence it was asked with. */
const carTab = (page: Page): Locator => documentStrip(page).getByRole('button', { name: /^Road car\b.*, Assembly/ });
export const ribbonTabs = (page: Page): Locator => page.getByRole('toolbar', { name: 'CAD commands' }).getByRole('tab');
const workspace = (page: Page): Locator => page.getByRole('main', { name: '3D workspace' });
/** The lab's line in the status bar, an item at a time, shown or not. */
export const labLine = (page: Page): Locator => page.getByRole('contentinfo').locator('.car-lab-status-line > span');
export const tryList = (lab: Locator): Locator => lab.getByRole('complementary', { name: 'Try this' });
export const tryItems = (lab: Locator): Locator => tryList(lab).getByRole('listitem');
/** Text as a regular expression that matches it alone. */
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** What a Try this item says, without its number or the word Done a screen reader hears once it is ticked. */
const trySays = async (lab: Locator, position: number): Promise<string> =>
  (await tryItems(lab).nth(position).locator(':scope > span').nth(1).textContent())!.replace(/ Done\.$/, '');

/** Each Try this item of the step shown is ticked or not, in the order listed: a ticked item reads Done to a screen
 * reader and shows a check mark where its number was, and the list and the status line count them. */
export const expectTicked = async ({ page, expect }: StepContext, lab: Locator, expected: boolean[]): Promise<void> => {
  const items = tryItems(lab);
  await expect(items).toHaveCount(expected.length);
  await expect.poll(async () => (await items.allTextContents()).map(text => text.endsWith(' Done.'))).toEqual(expected);
  for (const [position, done] of expected.entries()) {
    const mark = items.nth(position).locator('.car-lab-try-mark');
    if (done) await expect(mark.locator('svg')).toHaveCount(1);
    else await expect(mark).toHaveText(String(position + 1));
  }
  const count = `${expected.filter(Boolean).length} of ${expected.length} done`;
  await expect(tryList(lab).getByText(/^\d+ of \d+ done$/)).toHaveText(count);
  await expect(labLine(page).filter({ hasText: /^Try this: / })).toHaveText(`Try this: ${count}`);
};

const labTabStep: Step = {
  id: 'car.lab-tab',
  title: 'Car lab opens in a document tab of its own beside the design’s, filling the workspace; the design’s tab brings the 3D workspace back and the lab’s tab the lab as it was left, scrolled where it was, its drive waiting meanwhile; Car lab pressed again shows the same tab, neither the design’s keys nor Escape reach past the lab, closing its tab leaves the 3D workspace with the focus, and closing the design’s tab while the lab is shown leaves the focus in the lab',
  run: async (context) => {
    const { page, expect } = context;
    await startCar(context);
    const lab = await openCarLab(context);
    await expect(documentStrip(page).getByRole('listitem')).toHaveCount(2);
    await expect(labTab(page)).toHaveAttribute('aria-current', 'page');
    await expect(carTab(page)).not.toHaveAttribute('aria-current');
    await expect(lab).toBeFocused();
    // The lab takes the 3D workspace's place: the window's width, from under the tabs to the status bar.
    await expect(workspace(page)).toBeHidden();
    const box = (await lab.boundingBox())!, strip = (await documentStrip(page).boundingBox())!, bar = (await page.getByRole('contentinfo').boundingBox())!;
    expect([box.x, box.width]).toEqual([0, page.viewportSize()!.width]);
    expect(box.y).toBeGreaterThanOrEqual(strip.y + strip.height);
    expect(box.y + box.height).toBeCloseTo(bar.y, 0);

    // Left with a search typed, a part picked and the engine's Cycle view open.
    await partSearch(lab).fill('coil');
    await lineRows(partsOf(lab, 'Engine')).first().click();
    await expect(carModel(lab).getByRole('img')).toHaveAccessibleName('The MF-1 as a see-through sketch, with Engine lit');
    await goToStep(context, lab, 'Engine');
    await engineView(lab, 'Cycle').click();
    const stepPage = lab.locator('.car-lab-page');
    await stepPage.evaluate(element => element.scrollTo({ top: 300 }));
    await expect.poll(() => stepPage.evaluate(element => element.scrollTop)).toBe(300);

    // The design's tab shows the design, with its tree, and keeps the lab's tab.
    await carTab(page).click();
    await expect(lab).toBeHidden();
    await expect(workspace(page)).toBeVisible();
    await expect(carTab(page)).toHaveAttribute('aria-current', 'page');
    await expect(labTab(page)).not.toHaveAttribute('aria-current');
    const tree = page.getByRole('complementary', { name: 'Model' });
    await expect(tree).toBeVisible();

    // The lab's tab shows it as it was left, scrolled where it was.
    await labTab(page).click();
    await expect(lab).toBeVisible();
    expect(await stepPage.evaluate(element => element.scrollTop)).toBe(300);
    await expect(carLabStep(lab, 'Engine')).toHaveAttribute('aria-current', 'step');
    await expect(engineView(lab, 'Cycle')).toHaveAttribute('aria-selected', 'true');
    await goToStep(context, lab, 'The car and its parts');
    await expect(partSearch(lab)).toHaveValue('coil');
    await expect(carModel(lab).getByRole('img')).toHaveAccessibleName('The MF-1 as a see-through sketch, with Engine lit');

    // The design's keys stay with the design: T would close its tree. Escape leaves the lab open.
    await lab.focus();
    for (const key of ['t', 'Escape']) await page.keyboard.press(key);
    await expect(lab).toBeVisible();
    await expect(labTab(page)).toHaveAttribute('aria-current', 'page');

    // The drive waits while the lab's tab is not the one shown, and goes on when it is again.
    await goToStep(context, lab, 'Drive it');
    await expect(cluster(lab)).toBeVisible({ timeout: MAP_WAIT_MS });
    await clockButton(lab, '60×').click();
    // Read while the lab is hidden as well.
    const driveTime = page.getByRole('region', { name: 'Car lab', includeHidden: true }).getByText(/^Drive time [\d,]+ s$/);
    const seconds = async (): Promise<number> => numberIn((await driveTime.textContent())!);
    await expect.poll(seconds, { timeout: DRIVE_WAIT_MS }).toBeGreaterThan(0);
    await carTab(page).click();
    await expect(tree).toBeVisible();
    const left = await seconds();
    // A second here is a minute of the drive at 60 times, were its clock still running.
    await page.waitForTimeout(1000);
    expect(await seconds()).toBe(left);
    await labTab(page).click();
    await expect.poll(seconds, { timeout: DRIVE_WAIT_MS }).toBeGreaterThan(left);

    // Car lab pressed on the design's Analyze tab shows the one lab, as it was.
    await carTab(page).click();
    await shared.ribbonTab(page, 'Analyze');
    await shared.documentCommand(page, 'Car lab').click();
    await expect(documentStrip(page).getByRole('listitem')).toHaveCount(2);
    await expect(labTab(page)).toHaveAttribute('aria-current', 'page');
    await expect(carLabStep(lab, 'Drive it')).toHaveAttribute('aria-current', 'step');

    // Closed, the lab's tab is gone and the focus is in the 3D workspace; opened again, the lab starts afresh.
    await closeCarLab(lab);
    await expect(lab).toBeHidden();
    await expect(documentStrip(page).getByRole('listitem')).toHaveCount(1);
    await expect(workspace(page)).toBeVisible();
    await expect(page.getByRole('application', { name: '3D viewport' })).toBeFocused();
    const again = await openCarLab(context);
    await expect(partSearch(again)).toHaveValue('');

    // The design's tab closed while the lab is shown leaves the focus in the lab, not on the hidden design's viewport.
    await documentStrip(page).getByRole('button', { name: 'Close Road car', exact: true }).click();
    await page.getByRole('dialog', { name: 'Close without saving?' }).getByRole('button', { name: 'Discard changes' }).click();
    await expect(documentStrip(page).getByRole('listitem')).toHaveCount(1);
    await expect(again).toBeFocused();
    await closeCarLab(again);
  },
};

/** The lab's commands on the ribbon, by group. */
const LAB_COMMANDS = { Guide: ['Steps', 'Restart'], Export: ['Parts CSV', 'Parts JSON'], Rationale: ['Decisions'] } as const;
const labCommand = (page: Page, name: string): Locator => shared.documentCommand(page, name);

const labRibbon: Step = {
  id: 'car.lab-ribbon',
  title: 'While the lab’s tab is shown the ribbon has one tab, Car lab, with Steps, Restart, Parts CSV, Parts JSON and Decisions, each an icon with its label: Steps hides and shows the steps, the two exports download the same files as the step’s own buttons, Decisions opens the design decisions of step 1, and Restart starts the lab over with no step done and no Try this item ticked; the design’s tab brings its own ribbon tabs back, at the one picked before',
  run: async (context) => {
    const { page, expect, outputPath } = context;
    await startCar(context);
    const lab = await openCarLab(context);
    await expect(ribbonTabs(page)).toHaveText(['Car lab']);
    // Pressed, the lab's one tab leaves the design's Analyze tab, which opened the lab, as the design's pick.
    await ribbonTabs(page).first().click();
    const toolbar = page.getByRole('toolbar', { name: 'CAD commands' });
    for (const [group, names] of Object.entries(LAB_COMMANDS)) {
      await expect(toolbar.getByRole('group', { name: group }).getByRole('button')).toHaveText([...names]);
      for (const name of names) await expect(labCommand(page, name).locator('svg'), name).toHaveCount(1);
    }

    // Steps hides the step rail, and the model with it, and shows them again.
    const rail = lab.getByRole('navigation', { name: 'Car lab steps' });
    await expect(labCommand(page, 'Steps')).toHaveAttribute('aria-pressed', 'true');
    await labCommand(page, 'Steps').click();
    await expect(rail).toBeHidden();
    await expect(carModel(lab)).toBeHidden();
    await expect(labCommand(page, 'Steps')).toHaveAttribute('aria-pressed', 'false');
    await labCommand(page, 'Steps').click();
    await expect(rail).toBeVisible();
    await expect(labCommand(page, 'Steps')).toHaveAttribute('aria-pressed', 'true');

    // Each export is the very file the step's own button downloads.
    const saved = async (button: Locator, file: string, as: string): Promise<string> => {
      const download = page.waitForEvent('download');
      await button.click();
      const done = await download;
      expect(done.suggestedFilename()).toBe(file);
      await done.saveAs(outputPath(as));
      return readFileSync(outputPath(as), 'utf8');
    };
    for (const [command, button, file] of [['Parts CSV', 'Download CSV', 'mf-1-v1-parts.csv'], ['Parts JSON', 'Download JSON', 'mf-1-v1-parts.json']] as const) {
      const fromRibbon = await saved(labCommand(page, command), file, `ribbon-${file}`);
      await expect(lab.getByRole('status')).toHaveText(`Downloaded ${file}`);
      expect(fromRibbon).toBe(await saved(lab.getByRole('button', { name: button }), file, `step-${file}`));
    }

    // Decisions, from another step: step 1, at its decisions, the first one's summary taking the focus.
    await goToStep(context, lab, 'Drag and top speed');
    await labCommand(page, 'Decisions').click();
    await expect(carLabStep(lab, 'The car and its parts')).toHaveAttribute('aria-current', 'step');
    const decisions = lab.getByRole('list', { name: 'Design decisions' });
    await expect(decisions.getByRole('listitem').first().locator('summary')).toBeFocused();
    await expect(decisions).toBeInViewport();

    // Restart, with the first step done and three of its items ticked, the download among them.
    await decisions.getByRole('listitem').first().locator('summary').click();
    await systemRow(lab, 'Engine').click();
    await lineRows(partsOf(lab, 'Engine')).first().click();
    await expect(carLabStep(lab, 'The car and its parts')).toHaveAccessibleName(/, done/);
    await expectTicked(context, lab, [true, true, false, false, true]);
    await goToStep(context, lab, 'Engine');
    await labCommand(page, 'Restart').click();
    await expect(carLabStep(lab, 'The car and its parts')).toHaveAttribute('aria-current', 'step');
    await expect(carLabStep(lab, 'The car and its parts')).not.toHaveAccessibleName(/, done/);
    await expectTicked(context, lab, [false, false, false, false, false]);
    await expect(labLine(page).filter({ hasText: /steps done$/ })).toHaveText('0 of 6 steps done');
    await expect(carModel(lab)).toContainText('Pick a part in the parts list of step 1 to light its system here.');

    // The design's tab has the design's ribbon tabs, without the lab's.
    await carTab(page).click();
    await expect(ribbonTabs(page)).toHaveText(['Assembly', /^Analyze/]);
    await expect(ribbonTabs(page).nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(labCommand(page, 'Steps')).toHaveCount(0);
    await labTab(page).click();
    await expect(ribbonTabs(page)).toHaveText(['Car lab']);
    await closeCarLab(lab);
  },
};

const labStatus: Step = {
  id: 'car.lab-status',
  title: 'While the lab’s tab is shown the status bar names its step out of six, the steps done, the step’s Try this items ticked, that every figure is simulated and the design’s name and version, and keeps the units, following each change; the design’s tab brings back the design’s own line',
  run: async (context) => {
    const { page, expect } = context;
    await startCar(context);
    const lab = await openCarLab(context);
    await expect(labLine(page)).toHaveText(['Car lab · step 1 of 6: The car and its parts', '0 of 6 steps done', 'Try this: 0 of 5 done',
      'All figures simulated', 'MF-1 compact hatchback, version 1']);
    await expect(page.locator('#viewport-instructions')).toHaveCount(0);

    // The Engine step counts the Try this items of the view shown, and its simulation's progress shows until the map is in.
    await goToStep(context, lab, 'Engine');
    await expect(labLine(page).first()).toHaveText('Car lab · step 2 of 6: Engine');
    await expect(labLine(page).filter({ hasText: /^Try this/ })).toHaveText('Try this: 0 of 2 done');
    await lab.getByRole('figure', { name: /Intake open/ }).getByRole('slider', { name: /Intake cam advance/ }).fill('50');
    await expect(labLine(page).filter({ hasText: /^Try this/ })).toHaveText('Try this: 1 of 2 done');
    await engineView(lab, 'Curves and efficiency map').click();
    await expect(lab.getByRole('region', { name: 'Efficiency map', exact: true })).toBeVisible({ timeout: MAP_WAIT_MS });
    await expect(labLine(page).filter({ hasText: /^Simulating the engine/ })).toHaveCount(0);
    await expect(labLine(page).filter({ hasText: /^Try this/ })).toHaveText('Try this: 0 of 3 done');

    // A step done counts at once.
    await goToStep(context, lab, 'The car and its parts');
    await systemRow(lab, 'Brakes').click();
    await lineRows(partsOf(lab, 'Brakes')).first().click();
    await expect(labLine(page).filter({ hasText: /steps done$/ })).toHaveText('1 of 6 steps done');

    // The units stay beside the lab's line, and the lab follows them.
    const system = page.getByRole('combobox', { name: 'Unit system' });
    await system.selectOption({ label: 'US customary' });
    await expect(lab).toContainText(/\d lb/);
    await expect(labLine(page).first()).toHaveText('Car lab · step 1 of 6: The car and its parts');
    await system.selectOption({ label: 'Metric' });

    await carTab(page).click();
    await expect(labLine(page)).toHaveCount(0);
    await expect(page.locator('#viewport-instructions')).toBeVisible();
    await labTab(page).click();
    await closeCarLab(lab);
  },
};

/** Chromium takes the focus from a button that turns disabled only after its next style update, not at once, so the
 * focus is read two frames on: read sooner, it is still on a button that is about to drop it. */
const afterTwoFrames = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

const labFocus: Step = {
  id: 'car.lab-focus',
  title: 'Pressed from the keyboard, Run WLTC automatically and Start engine keep the focus once they no longer act, marked unavailable to a screen reader: pressed again they do nothing, and Tab goes on to the next control in the lab, Stop and reset after the automatic run and CRUISE after the engine',
  run: async (context) => {
    const { page, expect } = context;
    const lab = await openDrive(context);

    const automatic = lab.getByRole('button', { name: 'Run WLTC automatically' });
    const runsStarted = controllerLog(lab).filter({ hasText: 'Automatic run started' });
    await automatic.focus();
    await page.keyboard.press('Enter');
    await expect(runsStarted).toHaveCount(1);
    await afterTwoFrames(page);
    await expect(automatic).toBeFocused();
    await expect(automatic).toBeDisabled();
    // Pressed again, it would start the run over from standing.
    await page.keyboard.press('Enter');
    await afterTwoFrames(page);
    await expect(runsStarted).toHaveCount(1);
    await page.keyboard.press('Tab');
    await expect(lab.getByRole('button', { name: 'Stop and reset' })).toBeFocused();

    // Stalled: the clutch takes the car over, and let up in 1st with the brake down the engine stops.
    await pedal(lab, 'Clutch').press('End');
    await pedal(lab, 'Brake').press('End');
    await gearButton(lab, 'Gear 1').click();
    await pedal(lab, 'Clutch').press('Home');
    await expect(controllerLog(lab).filter({ hasText: 'Engine stalled' })).toHaveCount(1, { timeout: DRIVE_WAIT_MS });
    await pedal(lab, 'Clutch').press('End');

    const enginesStarted = controllerLog(lab).filter({ hasText: 'Engine started' });
    await lab.getByRole('button', { name: 'Start engine' }).focus();
    await page.keyboard.press('Enter');
    await expect(enginesStarted).toHaveCount(1);
    await afterTwoFrames(page);
    const running = lab.getByRole('button', { name: 'Engine running' });
    await expect(running).toBeFocused();
    await expect(running).toBeDisabled();
    await page.keyboard.press('Enter');
    await afterTwoFrames(page);
    await expect(enginesStarted).toHaveCount(1);
    await page.keyboard.press('Tab');
    await expect(cruiseButton(lab, 'CRUISE')).toBeFocused();
    await closeCarLab(lab);
  },
};

const tryCar: Step = {
  id: 'car.try-car',
  title: 'Each of the first step’s five Try this items ticks itself once what it asks is done, and not before: a design decision opened, a line of the Engine system picked, Flattened sorted heaviest line first, the suggested search typed, which leaves the lines it says, and the list downloaded; the ticks stay through the other steps',
  run: async (context) => {
    const { expect } = context;
    await startCar(context);
    const lab = await openCarLab(context);
    await expectTicked(context, lab, [false, false, false, false, false]);

    await lab.getByRole('list', { name: 'Design decisions' }).getByRole('listitem').first().locator('summary').click();
    await expectTicked(context, lab, [true, false, false, false, false]);
    // A line picked in another system is not the Engine's.
    await systemRow(lab, 'Brakes').click();
    await lineRows(partsOf(lab, 'Brakes')).first().click();
    await expectTicked(context, lab, [true, false, false, false, false]);
    await systemRow(lab, 'Engine').click();
    await lineRows(partsOf(lab, 'Engine')).nth(3).click();
    await expectTicked(context, lab, [true, true, false, false, false]);

    await tableView(lab, 'Flattened').click();
    const lineSort = allParts(lab).getByRole('columnheader', { name: /^Line/ });
    await lineSort.getByRole('button').click();
    await expect(lineSort).toHaveAttribute('aria-sort', 'descending');
    await expectTicked(context, lab, [true, true, true, false, false]);
    const heaviest = (await flattenedLines(lab))[0];
    expect((await trySays(lab, 2)).toLowerCase()).toContain(`the heaviest line, ${heaviest.name.toLowerCase()} at `);

    // Part of the word is not the search it suggests; the whole word leaves the lines it says.
    await partSearch(lab).fill('alumin');
    await expectTicked(context, lab, [true, true, true, false, false]);
    await partSearch(lab).fill('aluminum');
    await expectTicked(context, lab, [true, true, true, true, false]);
    const [left] = numbersIn((await trySays(lab, 3)).split(': ')[1]!);
    await expect(lineRows(allParts(lab))).toHaveCount(left);

    const download = context.page.waitForEvent('download');
    await lab.getByRole('button', { name: 'Download JSON' }).click();
    await download;
    await expectTicked(context, lab, [true, true, true, true, true]);

    await goToStep(context, lab, 'Service');
    await goToStep(context, lab, 'The car and its parts');
    await expectTicked(context, lab, [true, true, true, true, true]);
    await closeCarLab(lab);
  },
};

const tryEngine: Step = {
  id: 'car.try-engine',
  title: 'The engine step’s Try this items tick themselves once done in each view: both cams turned their furthest on the design sheet, idle and full load on the cycle, and on the curves and map the torque peak read, the best point found and the cruising point the operating point starts at reached again, which the start alone does not tick',
  run: async (context) => {
    const { expect } = context;
    await startCar(context);
    const lab = await openCarLab(context);
    await goToStep(context, lab, 'Engine');

    // The exhaust cam alone is the second item's half, and ticks nothing; the intake cam then ticks both.
    const timing = lab.getByRole('figure', { name: /Intake open/ });
    await expectTicked(context, lab, [false, false]);
    await timing.getByRole('slider', { name: /Exhaust cam retard/ }).fill('40');
    await expectTicked(context, lab, [false, false]);
    await timing.getByRole('slider', { name: /Intake cam advance/ }).fill('50');
    await expectTicked(context, lab, [true, true]);
    await expect(timing.locator('strong')).toHaveText(`${numbersIn((await trySays(lab, 1)).split('overlap is ')[1]!)[0]}°`);

    await engineView(lab, 'Cycle').click();
    const speed = lab.getByRole('slider', { name: /^Engine speed/ });
    const load = lab.getByRole('slider', { name: /^Load/ });
    await expectTicked(context, lab, [false, false]);
    await speed.press('Home');
    await expectTicked(context, lab, [false, false]);
    await load.press('Home');
    await expectTicked(context, lab, [true, false]);
    await speed.fill('2500');
    await expectTicked(context, lab, [true, false]);
    await load.press('End');
    await expect(load).toHaveAttribute('aria-valuetext', '100 % of full-load torque');
    await expectTicked(context, lab, [true, true]);

    await engineView(lab, 'Curves and efficiency map').click();
    const curves = lab.getByRole('region', { name: 'Full-load torque and power', exact: true });
    const map = lab.getByRole('region', { name: 'Efficiency map', exact: true });
    await expect(map).toBeVisible({ timeout: MAP_WAIT_MS });
    // The operating point starts where the third item asks it moved to, and is not ticked for being there.
    await expectTicked(context, lab, [false, false, false]);
    const [peakRpm] = numbersIn(await trySays(lab, 0));
    // The reading moves a simulated speed a press.
    const toRead = curves.getByRole('slider', { name: /^Engine speed to read/ });
    const peakText = `${peakRpm.toLocaleString('en-US')} rpm`;
    await toRead.press('Home');
    await expectTicked(context, lab, [false, false, false]);
    for (let press = 0; press < 30 && await toRead.getAttribute('aria-valuetext') !== peakText; press++) await toRead.press('ArrowRight');
    await expect(toRead).toHaveAttribute('aria-valuetext', peakText);
    await expect(curves.locator('dl[aria-label="Peaks beside their targets"]')).toContainText(peakText);
    await expectTicked(context, lab, [true, false, false]);

    const mapSpeed = map.getByRole('slider', { name: /^Engine speed/ });
    const mapTorque = map.getByRole('slider', { name: /^Torque/ });
    const [bestRpm] = numbersIn((await trySays(lab, 1)).split('full-load line at ')[1]!);
    await mapSpeed.fill(String(bestRpm));
    await mapTorque.press('End');
    await expectTicked(context, lab, [true, true, false]);
    await expect(carLabStep(lab, 'Engine')).toHaveAccessibleName(/, done/);
    await mapSpeed.fill('2000');
    await mapTorque.fill('50');
    await expectTicked(context, lab, [true, true, true]);
    const efficiency = (await figuresIn(map.locator('dl[aria-label="The engine at the operating point"]')))['Brake efficiency'];
    expect(await trySays(lab, 2)).toContain(`efficiency falls to ${efficiency}.`);

    // Each view keeps its ticks.
    await engineView(lab, 'Design sheet').click();
    await expectTicked(context, lab, [true, true]);
    await closeCarLab(lab);
  },
};

const tryRoad: Step = {
  id: 'car.try-road',
  title: 'The drag and fuel steps’ Try this items tick themselves once done: the largest feature of the drag build-up pointed at, which starts picked without ticking, the roof spoiler tilted up its furthest and 6th regeared its tallest; a second of the WLTC read other than its peak, EPA city and EPA highway both driven, and the shift-up line moved to 2,500 rpm',
  run: async (context) => {
    const { expect } = context;
    await startCar(context);
    const lab = await openDragStep(context);
    const drag = dragCard(lab);
    await expect(gearCard(lab)).toBeVisible({ timeout: MAP_WAIT_MS });
    await expectTicked(context, lab, [false, false, false]);
    const largest = (await trySays(lab, 0)).match(/^Point at (.+) in the drag build-up/)![1];
    const bars = drag.getByRole('list', { name: 'Drag coefficient by feature' });
    await expect(bars.getByRole('button', { name: new RegExp(`^${escaped(largest)}`) })).toHaveAttribute('aria-pressed', 'true');
    await bars.getByRole('button').filter({ hasNotText: largest }).first().focus();
    await expectTicked(context, lab, [false, false, false]);
    await bars.getByRole('button', { name: new RegExp(`^${escaped(largest)}`) }).focus();
    await expectTicked(context, lab, [true, false, false]);
    await drag.getByRole('slider', { name: /^Roof spoiler angle/ }).press('End');
    await expectTicked(context, lab, [true, true, false]);
    const sixth = gearCard(lab).getByRole('slider', { name: /^6th gear ratio/ });
    await sixth.press('ArrowLeft');
    await expectTicked(context, lab, [true, true, false]);
    await sixth.press('Home');
    await expect(sixth).toHaveAttribute('aria-valuetext', '0.60 to 1');
    await expectTicked(context, lab, [true, true, true]);

    await goToStep(context, lab, 'Fuel on drive cycles');
    await expect(cycleMapCard(lab)).toBeVisible({ timeout: MAP_WAIT_MS });
    await expectTicked(context, lab, [false, false, false]);
    await traceCard(lab).getByRole('slider', { name: /^Time to read/ }).press('ArrowRight');
    await expectTicked(context, lab, [true, false, false]);
    await cycleButton(lab, 'EPA city (UDDS)').click();
    await expectTicked(context, lab, [true, false, false]);
    await cycleButton(lab, 'EPA highway (HWFET)').click();
    await expectTicked(context, lab, [true, true, false]);
    const shiftUp = cycleMapCard(lab).getByRole('slider', { name: /^Shift up from/ });
    for (let step = 0; step < 16; step++) await shiftUp.press('ArrowRight');
    await expectTicked(context, lab, [true, true, false]);
    await shiftUp.press('ArrowRight');
    await expect(shiftUp).toHaveAttribute('aria-valuetext', '2,500 rpm');
    await expectTicked(context, lab, [true, true, true]);
    await closeCarLab(lab);
  },
};

const tryDrive: Step = {
  id: 'car.try-drive',
  title: 'The Drive it and Service steps’ Try this items tick themselves from what the drive does: cruise control resumed after the brake cancelled it, the red coolant light lit by overheating, the automatic run taken over with the accelerator; the misfire’s code read in Service, cleared before the repair and stored again, cleared for good after it, and the odometer dragged to the visit it names',
  run: async (context) => {
    const { expect } = context;
    const lab = await openDrive(context);
    await expectTicked(context, lab, [false, false, false]);

    // Cancelled alone is half of the first item.
    await clockButton(lab, '10×').click();
    await pedal(lab, 'Brake').press('PageUp');
    await expect.poll(() => reading(lab, 'Cruise control')).toBe('Set 100');
    await pedal(lab, 'Brake').press('Home');
    await expectTicked(context, lab, [false, false, false]);
    await cruiseButton(lab, 'RES +').click();
    await expectTicked(context, lab, [true, false, false]);

    // Overheating while cruising, at 60 times real time until the red light, then repaired.
    await clockButton(lab, '60×').click();
    await faultButton(lab, /^Overheating P0217$/).click();
    await expect.poll(() => litLights(lab), { timeout: DRIVE_WAIT_MS }).toContain('Engine temperature, on');
    await expectTicked(context, lab, [true, false, true]);
    await faultButton(lab, /^Overheating/).click();

    // The automatic run is the second item only once the driver takes over.
    await lab.getByRole('button', { name: 'Stop and reset' }).click();
    await lab.getByRole('button', { name: 'Run WLTC automatically' }).click();
    await expect.poll(() => pedal(lab, 'Accelerator').getAttribute('aria-valuenow').then(Number), { timeout: DRIVE_WAIT_MS }).toBeGreaterThan(0);
    await expectTicked(context, lab, [true, false, true]);
    await pedal(lab, 'Accelerator').press('PageUp');
    await expect(controllerLog(lab).filter({ hasText: 'Driver took over' })).toHaveCount(1);
    await expectTicked(context, lab, [true, true, true]);
    await expect(carLabStep(lab, 'Drive it')).toHaveAccessibleName(/, done/);

    // The misfire's code, set off in Drive it at ten times real time, is the first item of Service once it is read there.
    await lab.getByRole('button', { name: 'Stop and reset' }).click();
    await expect.poll(() => storedCodes(lab).count()).toBe(0);
    await clockButton(lab, '10×').click();
    await faultButton(lab, /^Misfire, cylinder 3 P0303$/).click();
    await expect(storedCodes(lab)).toContainText(['P0303'], { timeout: DRIVE_WAIT_MS });
    await goToStep(context, lab, 'Service');
    await expectTicked(context, lab, [true, false, false, false]);
    // Paused, so the misfire monitor cannot store the code again before the clear is read.
    await clockButton(lab, 'Paused').click();
    await clearCodes(lab).click();
    await expectTicked(context, lab, [true, false, false, false]);
    await clockButton(lab, '10×').click();
    await expect(codesRead(lab)).toHaveCount(1, { timeout: DRIVE_WAIT_MS });
    await expectTicked(context, lab, [true, true, false, false]);
    await codesRead(lab).first().getByRole('button', { name: 'Install a new pencil ignition coil' }).click();
    await expectTicked(context, lab, [true, true, false, false]);
    await clearCodes(lab).click();
    await expectTicked(context, lab, [true, true, true, false]);
    await odometer(lab).fill('40000');
    await expect(odometer(lab)).toHaveAttribute('aria-valuetext', '40,000 km');
    await expectTicked(context, lab, [true, true, true, true]);
    await expect(carLabStep(lab, 'Service')).toHaveAccessibleName(/, done/);

    await goToStep(context, lab, 'Drive it');
    await expectTicked(context, lab, [true, true, true]);
    await closeCarLab(lab);
  },
};

/** The items of the lab's status line that are shown but cut short by its end, or that reach past the window. In a
 * window wider than 760 px the line is one line cut short where the bar has no room, as the design's is, and the step,
 * the steps done and the Try this count come first so that what is cut is only what the lab's page also says. */
const labLineCut = (page: Page): Promise<string[]> => page.locator('.car-lab-status-slot').evaluate((slot) => {
  const edge = Math.min(slot.getBoundingClientRect().right, window.innerWidth);
  const kept = [...slot.querySelectorAll<HTMLElement>('.car-lab-status-line > span')].slice(0, 3).filter(item => getComputedStyle(item).display !== 'none');
  return kept.filter(item => item.getBoundingClientRect().right > edge + 0.5).map(item => item.textContent!);
});

const labNarrow: Step = {
  id: 'car.lab-narrow',
  title: 'In a window 390 px wide the design’s tab and the lab’s, the Car lab ribbon tab and each of its commands, the status line’s step and Try this count and each Try this item of every step and view sit whole in the window, with nothing in the lab to scroll sideways; in windows from 390 px to 1,464 px wide the status line keeps its step, the steps done and the Try this count whole',
  run: async (context) => {
    const { page, expect } = context;
    const full = page.viewportSize()!;
    try {
      await page.setViewportSize(phone);
      await startCar(context);
      const lab = await openCarLab(context);
      // Brought to the middle of what scrolls it: brought to its nearest edge, a scroll of whole pixels can leave part of one
      // of its own past it.
      const whole = async (control: Locator): Promise<void> => {
        await control.evaluate(found => found.scrollIntoView({ block: 'center', inline: 'center' }));
        await expect(control).toBeInViewport({ ratio: 1 });
      };
      // The documents strip and the ribbon each scroll sideways on their own, as they do for a design.
      for (const control of [carTab(page), labTab(page), documentStrip(page).getByRole('button', { name: 'Close Car lab' }), ribbonTabs(page).first()]) await whole(control);
      for (const name of Object.values(LAB_COMMANDS).flat()) await whole(labCommand(page, name));

      const everyItemWhole = async (where: string): Promise<void> => {
        await expect(labLine(page).first()).toHaveText(where);
        expect(await labLineCut(page), where).toEqual([]);
        for (const shown of [labLine(page).first(), labLine(page).filter({ hasText: /^Try this/ })]) await expect(shown).toBeInViewport({ ratio: 1 });
        const items = await tryItems(lab).all();
        for (const item of items) await whole(item);
        if (items.length) expect(await sidewaysScroll(items[0]), where).toEqual([]);
      };
      const steps: [CarLabStep, number][] = [['The car and its parts', 1], ['Engine', 2], ['Drag and top speed', 3], ['Fuel on drive cycles', 4], ['Drive it', 5], ['Service', 6]];
      for (const [step, number] of steps) {
        await goToStep(context, lab, step);
        if (step !== 'Engine') {
          await everyItemWhole(`Car lab · step ${number} of 6: ${step}`);
          continue;
        }
        for (const view of ['Design sheet', 'Cycle', 'Curves and efficiency map'] as const) {
          await engineView(lab, view).click();
          if (view === 'Curves and efficiency map') await expect(lab.getByRole('region', { name: 'Efficiency map', exact: true })).toBeVisible({ timeout: MAP_WAIT_MS });
          await everyItemWhole('Car lab · step 2 of 6: Engine');
        }
      }

      // The longest step name, at every width up to where the bar has room for the whole line.
      await goToStep(context, lab, 'Fuel on drive cycles');
      const widths = [390, 600, 760];
      for (let width = 761; width <= 1464; width += 37) widths.push(width);
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        expect(await labLineCut(page), `a window ${width} px wide`).toEqual([]);
      }
      await page.setViewportSize(phone);
      await closeCarLab(lab);
    } finally {
      await page.setViewportSize(full);
    }
  },
};

/** The car lab's own tab, ribbon tab and status line, the focus its controls keep, and the Try this items of its six steps,
 * a job of its own beside the car lab's so each keeps its room. */
export const carGuide: Journey = {
  id: 'car-guide',
  title: 'MF-1 car in the car lab: its document tab, its ribbon tab, its status line, the focus a pressed control keeps and the Try this items of each step ticking themselves',
  steps: [labTabStep, labRibbon, labStatus, labFocus, tryCar, tryEngine, tryRoad, tryDrive, labNarrow],
};
