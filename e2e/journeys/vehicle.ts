import { readFileSync } from 'node:fs';
import type { Locator } from '@playwright/test';
import type { Journey, Step, StepContext } from '../gate/types';
import { parseCsv } from '../../src/csv';
import * as shared from './shared';

/* The second domain (decision D8): the same front door, part tree, proposal queue and report,
 * for a car that has to reach a speed. What can be screened says so; what cannot, says that. */

const combustion = /combustion/i;
const electric = /electric/i;
const sentence = 'A road car that reaches 240 km/h';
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
    // 2000 × 1000 × 300 mm of aluminum at 2700 kg/m³ is 1620 kg.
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

/* What the plan still has to build before a car's parts can be taken further. */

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

type CarLabStep = 'The car and its parts' | 'Engine' | 'Drive it' | 'Service';
const carLabStep = (lab: Locator, step: CarLabStep): Locator => lab.getByRole('navigation', { name: 'Car lab steps' }).getByRole('button', { name: step });
const goToStep = async ({ expect }: StepContext, lab: Locator, step: CarLabStep): Promise<void> => {
  await carLabStep(lab, step).click();
  await expect(carLabStep(lab, step)).toHaveAttribute('aria-current', 'step');
};

/** The car lab opens at its first step. */
const openCarLab = async ({ page, expect }: StepContext): Promise<Locator> => {
  await shared.ribbonTab(page, 'Analyze');
  await shared.documentCommand(page, 'Car lab').click();
  const lab = page.getByRole('region', { name: 'Car lab' });
  await expect(carLabStep(lab, 'The car and its parts')).toHaveAttribute('aria-current', 'step');
  return lab;
};

/** The figures of a list of them, by label: the figure alone, without the note under it. */
const figuresIn = (scope: Locator): Promise<Record<string, string>> => scope.locator('dt').evaluateAll(terms => Object.fromEntries(terms.map(term =>
  [term.textContent!.trim(), term.nextElementSibling!.firstChild!.textContent!.trim()])));
/** The numbers in a figure, in the order they read: "154 N·m at 4,750 rpm" is 154 and 4750. */
const numbersIn = (shown: string): number[] => shown.replace(/,/g, '').match(/\d+(\.\d+)?/g)!.map(Number);
const numberIn = (shown: string): number => numbersIn(shown)[0];

type EngineView = 'Design sheet' | 'Cycle' | 'Curves and efficiency map';
const engineView = (lab: Locator, view: EngineView): Locator => lab.getByRole('tablist', { name: 'Engine views' }).getByRole('tab', { name: view, exact: true });
/** A new car in the car lab, at the Engine step, on one of its views. */
const openEngineView = async (context: StepContext, view: EngineView): Promise<Locator> => {
  await startCar(context);
  const lab = await openCarLab(context);
  await goToStep(context, lab, 'Engine');
  await engineView(lab, view).click();
  await context.expect(engineView(lab, view)).toHaveAttribute('aria-selected', 'true');
  return lab;
};
const simulated = async ({ expect }: StepContext, card: Locator): Promise<void> => {
  await expect(card.getByText('simulated', { exact: true })).toBeVisible();
};

interface ScreenLine { system: string; number: string; name: string; quantity: number; lineKg: number; material: string; process: string; source: string }

/** Every line of the parts list as it reads on screen, system by system. */
const screenLines = async (lab: Locator): Promise<ScreenLine[]> => {
  const lines: ScreenLine[] = [];
  for (const system of carSystems) {
    const rows = await lab.getByRole('table', { name: `Parts of ${system}`, exact: true }).locator('tbody tr').evaluateAll(found =>
      found.map(row => [...row.children].map(cell => (cell as HTMLElement).innerText.trim())));
    // A row of one cell names the assembly the rows under it belong to.
    for (const cells of rows.filter(row => row.length > 1)) {
      lines.push({ system, number: cells[0], name: cells[1].split('\n')[0], quantity: Number(cells[2]), lineKg: Number(cells[4].replace(/,/g, '')),
        material: cells[5], process: cells[6], source: cells[7] });
    }
  }
  return lines;
};
// A list of terms has no role of its own to find it by.
const partTotals = (lab: Locator): Locator => lab.locator('dl[aria-label="Parts list totals"]');
const kilograms = (shown: string): number => Number(shown.replace(/,/g, '').replace(/ kg$/, ''));

const partsList: Step = {
  id: 'car.parts-list',
  title: 'The car lab’s first step lists every part of the MF-1 car by system, with totals that add up and its design decisions; later steps list its controls, warning lights and service points',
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
    await lab.getByRole('button', { name: 'Close car lab' }).click();
    await expect(lab).toBeHidden();
    await expect(page.getByRole('main', { name: '3D workspace' })).toBeVisible();
  },
};

const partsDownload: Step = {
  id: 'car.parts-download',
  title: 'The parts list downloads as CSV and JSON holding the same lines as the screen, with the design name and version, which finishes the first step',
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
    // Downloading the list is what finishes the first step.
    await expect(carLabStep(lab, 'The car and its parts')).toHaveAccessibleName(/, done/);
    await lab.getByRole('button', { name: 'Close car lab' }).click();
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
    await lab.getByRole('button', { name: 'Close car lab' }).click();
  },
};

/** A new car's car lab at one of its steps in a window 390 by 844, a phone's; the window gets its size back after. */
const inPhoneWindow = async (context: StepContext, step: CarLabStep, run: (lab: Locator) => Promise<void>): Promise<void> => {
  const { page } = context;
  const full = page.viewportSize()!;
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await startCar(context);
    const lab = await openCarLab(context);
    await goToStep(context, lab, step);
    await run(lab);
    await lab.getByRole('button', { name: 'Close car lab' }).click();
  } finally {
    await page.setViewportSize(full);
  }
};

/** Each of these rows of a four-column table shows all four of its cells whole inside the window, and neither the
 * table's frame nor anything around it, up to the page, holds more than its own width, so nothing hides sideways. */
const expectWholeInWindow = async ({ expect }: StepContext, table: Locator, rows: Locator): Promise<void> => {
  // Whole inside the window counts what the table's frame cuts off, so a column that runs past the frame fails here.
  for (const row of await rows.all()) {
    // Centered, because a row brought only to the page's edge can lose a fraction of a pixel of its height there.
    await row.evaluate((found) => found.scrollIntoView({ block: 'center' }));
    const cells = await row.getByRole('columnheader').or(row.getByRole('rowheader')).or(row.getByRole('cell')).all();
    expect(cells).toHaveLength(4);
    for (const cell of cells) await expect(cell).toBeInViewport({ ratio: 1 });
  }
  expect(await table.evaluate((found) => {
    const scrolling: string[] = [];
    for (let box = found.parentElement; box; box = box.parentElement) {
      if (box.scrollWidth > box.clientWidth) scrolling.push(`${box.tagName.toLowerCase()} holds ${box.scrollWidth} px in ${box.clientWidth} px`);
    }
    return scrolling;
  })).toEqual([]);
};

const engineSheetNarrow: Step = {
  id: 'car.engine-sheet-narrow',
  title: 'In a window 390 px wide, the engine step’s assemblies table shows the lines, pieces and mass beside every assembly, with nothing to scroll sideways',
  run: (context) => inPhoneWindow(context, 'Engine', async (lab) => {
    const assemblies = lab.getByRole('table', { name: 'Engine assemblies' });
    await context.expect(assemblies.getByRole('columnheader')).toHaveText(['Assembly', 'Lines', 'Pieces', /^Mass/]);
    await expectWholeInWindow(context, assemblies, assemblies.getByRole('row'));
  }),
};

const warningLightsNarrow: Step = {
  id: 'car.warning-lights-narrow',
  title: 'In a window 390 px wide, the Drive step’s warning lights each show what they mean, what the driver does and the parts that turn them on, each under its column’s name, with nothing to scroll sideways',
  run: (context) => inPhoneWindow(context, 'Drive it', async (lab) => {
    const { expect } = context;
    const columns = ['What it means', 'What the driver does', 'Turned on by'];
    const lights = lab.getByRole('table', { name: 'Warning lights' });
    await expect(lights.getByRole('columnheader')).toHaveText(['Light', ...columns]);
    // The header row is out of sight at this width: each light's cells carry their column's name instead.
    const rows = lights.getByRole('row').filter({ has: lab.page().getByRole('rowheader') });
    await expect(rows).not.toHaveCount(0);
    await expectWholeInWindow(context, lights, rows);
    // Each cell's first line is its column's name, which the stylesheet sets in capitals.
    for (const row of await rows.all()) {
      await expect(row.getByRole('cell')).toHaveText(columns.map(column => new RegExp(`^${column}\\n\\S`, 'i')), { useInnerText: true });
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
    await expect(map).toBeVisible({ timeout: 30_000 });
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
    const pointedMiddle = await read();
    // Halfway across the chart is halfway between idle and the redline.
    expect(rowOf(pointedMiddle).rpm).toBeGreaterThan(3000);
    expect(rowOf(pointedMiddle).rpm).toBeLessThan(4250);
    expect(await fromKeyboard(rowOf(pointedMiddle).rpm)).toEqual(pointedMiddle);
    // The right-hand edge of the chart is the redline, and neither the pointer nor the keyboard reads past it.
    await torqueChart.hover({ position: { x: chart.width - 16, y: chart.height / 2 } });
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
    await lab.getByRole('button', { name: 'Close car lab' }).click();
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
    await lab.getByRole('button', { name: 'Close car lab' }).click();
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

/**
 * The MF-1 car in the car lab, which CI runs as a job of its own so the car journey keeps its room. Every step here
 * starts its own car, so none needs what another journey left behind.
 */
export const carLab: Journey = {
  id: 'car-lab',
  title: 'MF-1 car in the car lab: parts list, download and engine',
  steps: [partsList, partsDownload, engineSheet, engineSheetNarrow, warningLightsNarrow, engineSimulation, engineCycle],
};
