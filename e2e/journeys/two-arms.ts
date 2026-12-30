import type { Journey } from '../gate/types';
import { newDesign, openWorkspace } from './shared';

/**
 * A design for both arms: one person, a left arm taken from simulated arm 12 and a right arm from simulated arm 06, each
 * with its own sizes, so the arm assist standard run on each arm gives each its own design code. Choosing the arm in the
 * panel works the standard on that arm without losing what the other arm was given.
 */
export const twoArmsJourney: Journey = {
  id: 'two-arms',
  title: 'One design for both arms of a person: a simulated arm for each, and the arm assist standard run on each arm with its own sizes',
  steps: [{
    id: 'two-arms.both',
    title: 'A design for both arms takes a simulated left arm and a simulated right arm, and the arm assist standard gives each arm its own design code, which stays with it when the other arm is worked and after the design is saved and opened again',
    run: async (context) => {
      const { page, expect } = context;
      await openWorkspace(context);
      const dialog = await newDesign(context);
      await dialog.getByRole('button', { name: 'Design for a person' }).click();
      for (const region of ['Shoulder', 'Upper arm', 'Elbow', 'Forearm', 'Hand and fingers']) await dialog.getByRole('button', { name: region, exact: true }).click();
      await dialog.getByRole('button', { name: 'Continue' }).click();
      // The side control is the measure page's own pattern, with a third choice: both arms.
      const arms = dialog.getByRole('group', { name: 'Which arms?' });
      await expect(arms.getByRole('radio')).toHaveCount(3);
      await arms.getByRole('radio', { name: 'Both' }).check();
      await expect(dialog.getByRole('heading', { level: 3 })).toHaveText('Both-side shoulder, upper arm, elbow, forearm and hand and fingers');
      await dialog.getByRole('button', { name: 'Try a simulated arm' }).click();
      const samples = page.getByRole('dialog', { name: 'Try with a sample arm' });
      await samples.getByRole('button', { name: /^Sample arm 12:/ }).click();
      // The second arm is asked for once the first is taken.
      await expect(samples).toBeVisible();
      await samples.getByRole('button', { name: /^Sample arm 06:/ }).click();

      const panel = page.getByRole('complementary', { name: 'Arm assist standard' });
      const title = panel.getByRole('heading', { level: 3 });
      const which = panel.getByRole('group', { name: 'Which arm' });
      await expect(which.getByRole('radio')).toHaveCount(2);
      const code = async (side: 'Left' | 'Right'): Promise<string> => {
        await which.getByRole('radio', { name: side }).check();
        await expect(which.getByRole('radio', { name: side })).toBeChecked();
        const rail = panel.getByRole('navigation', { name: 'Steps of the standard' });
        await rail.getByRole('button', { name: /^Step 9:/ }).click();
        await expect(title).toHaveText('Pass or fail, design code and parts');
        return (await panel.getByText(/^AS1-[0-9A-F]{4}-[0-9A-F]{4}$/).textContent())!;
      };
      const draw = async (side: 'Left' | 'Right'): Promise<void> => {
        await which.getByRole('radio', { name: side }).check();
        await panel.getByRole('button', { name: /^Draw the arm( again to these sizes)?$/ }).click();
        await expect(title).toHaveText('What the arm can lift');
      };
      await draw('Left');
      await draw('Right');
      const left = await code('Left');
      const right = await code('Right');
      expect(left, 'each arm has a design code of its own').not.toBe(right);
      expect(await code('Left'), 'the left arm keeps its code while the right arm is worked').toBe(left);
      await page.screenshot({ path: context.outputPath('two-arms-standard.png') });

      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
      await page.reload();
      await page.getByRole('button', { name: /^Both-side shoulder/ }).first().click();
      await page.getByRole('button', { name: 'Arm standard', exact: true }).click();
      await expect(panel).toBeVisible();
      await expect(which.getByRole('radio')).toHaveCount(2);
      expect(await code('Right'), 'the right arm\'s code is the same after the design is saved and opened again').toBe(right);
      expect(await code('Left')).toBe(left);
    },
  }],
};
