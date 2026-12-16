import type { Locator, Page } from '@playwright/test';
import { cockpitPath } from '../gate/environment';
import { idlePath } from '../gate/projectStorage';
import type { StepContext } from '../gate/types';

/*
 * Every helper is safe to call twice: pending steps start from a fresh page that
 * has only the saved session, so each step brings the UI to the state it needs.
 * Selectors use roles and labels so restyling does not break the gate.
 */

export const canvas = (page: Page): Locator => page.getByRole('img', { name: 'Visual CAD authoring canvas' });

export async function openCockpit({ page, expect }: StepContext): Promise<void> {
  if (page.url() === 'about:blank') await page.goto(cockpitPath);
  await expect(canvas(page)).toBeVisible();
}

/** Opens a `<details>` section by clicking its own summary, only if it is closed. */
async function expand(group: Locator): Promise<void> {
  if (await group.getAttribute('open') === null) await group.locator('> summary').click();
}

export const projectBrowser = (page: Page): Locator => page.getByRole('complementary', { name: 'Project and example browser' });

export async function openProjectBrowser(context: StepContext): Promise<Locator> {
  await openCockpit(context);
  const browser = projectBrowser(context.page);
  await expand(browser.getByRole('group').first());
  return browser;
}

/** Makes the journey's own assembly the active one. */
export async function openAssembly(context: StepContext): Promise<void> {
  const { memory } = context;
  if (!memory.assembly) return openCockpit(context);
  const browser = await openProjectBrowser(context);
  const selector = browser.getByRole('combobox', { name: 'Assembly' });
  // The selector only appears once a project has more than one assembly.
  // Re-selecting the active assembly would move the part selection back to its first part.
  if (await selector.count() && await selector.locator('option:checked').innerText() !== memory.assembly) {
    await selector.selectOption({ label: memory.assembly });
  }
}

export async function openAuthoringTools(context: StepContext): Promise<void> {
  await openAssembly(context);
  await expand(context.page.getByRole('group', { name: 'Visual CAD authoring tools' }));
}

export async function selectPart(context: StepContext, name: string): Promise<void> {
  await openAssembly(context);
  const solid = context.page.getByRole('button', { name: `Select ${name} geometry`, exact: true });
  await solid.press('Enter');
  await openAuthoringTools(context);
  await context.expect(context.page.getByRole('textbox', { name: 'Selected part label' })).toHaveValue(name);
}

export type Shape = 'Base' | 'Beam' | 'Joint' | 'Bracket' | 'Motor' | 'Electronics' | 'Tool';

export async function addPart(context: StepContext, shape: Shape, name: string): Promise<void> {
  const { page, expect } = context;
  await page.getByRole('region', { name: 'Create parts and equipment' })
    .getByRole('button', { name: shape, exact: true }).click();
  await labelSelectedPart(context, name);
  await expect(page.getByRole('button', { name: `Select ${name} geometry`, exact: true })).toBeVisible();
}

export async function labelSelectedPart({ page }: StepContext, name: string): Promise<void> {
  const label = page.getByRole('textbox', { name: 'Selected part label' });
  await label.fill(name);
  await label.press('Enter');
}

export async function startNewSession(context: StepContext): Promise<void> {
  const { page } = context;
  // Nothing of the old session may answer for the new one: not settings, not projects.
  // The app is left first: storage it is still saving to cannot be removed.
  await page.goto(idlePath);
  await page.evaluate(async () => {
    window.localStorage.clear();
    const origin = await navigator.storage.getDirectory() as FileSystemDirectoryHandle & { keys(): AsyncIterable<string> };
    const names: string[] = [];
    for await (const name of origin.keys()) names.push(name);
    for (const name of names) await origin.removeEntry(name, { recursive: true });
  });
  await page.goto(cockpitPath);
  await openCockpit(context);
}

export async function openMode({ page }: StepContext, mode: 'Analysis' | 'Design'): Promise<void> {
  const modes = page.getByRole('navigation', { name: 'Workspace tool modes' });
  if (!await modes.isVisible()) await page.getByText('Switch advanced workspaces').click();
  await modes.getByRole('button', { name: mode, exact: true }).click();
}
