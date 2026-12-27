import { expect, test } from '@playwright/test';
import { startBackend } from './gate/backend';
import { workspacePath } from './gate/environment';

declare global {
  interface Window {
    rewriting?: boolean;
    /** The storage path of each file written again, in the order it happened. */
    rewritten?: string[];
  }
}

/**
 * While `window.rewriting` is set, the first time the page takes each stored file, the same file is written again with
 * the bytes it holds before the page reads it: another write landing between taking a file and reading it, with no
 * waiting on chance. Chromium then refuses the file taken first, as it would after any other write of the page.
 */
const rewriteOnTake = () => {
  const take = FileSystemFileHandle.prototype.getFile;
  FileSystemFileHandle.prototype.getFile = async function (this: FileSystemFileHandle) {
    const file = await take.call(this);
    if (!window.rewriting || !file.size) return file;
    const path = (await (await navigator.storage.getDirectory()).resolve(this))?.join('/') ?? this.name;
    if (window.rewritten?.includes(path)) return file;
    window.rewritten = [...window.rewritten ?? [], path];
    const bytes = await (await take.call(this)).arrayBuffer();
    const writer = await this.createWritable();
    await writer.write(bytes);
    await writer.close();
    return file;
  };
};

/**
 * Save failed in a design journey in CI with "Could not save Elbow. The requested file could not be read, typically due
 * to permission problems that have occurred after a reference to a file was acquired.", Chromium's refusal of a stored
 * file written again between the page taking it and reading it. Saving must carry on with what that write left.
 */
test('Save keeps working when another write lands between taking a project file and reading it', async ({ page }, testInfo) => {
  const stop = await startBackend(testInfo.outputPath('api-artifacts'));
  try {
    page.setDefaultTimeout(10_000);
    await page.addInitScript(rewriteOnTake);
    await page.goto(workspacePath);
    await page.getByRole('button', { name: 'New part' }).first().click();
    const title = page.getByRole('textbox', { name: 'Document name' });
    // Every project file is reached through the workspace index, which says where the project's folder is. The first
    // save makes the saved index; the second reads it back, with the revision before.
    const reached = [/\/workspace\.mfworkspace\.json$/, /\/project\.mfproject\.json$/, /\/versions\/\w{64}\/\w{64}\.mfpart\.json$/];
    const saves = [
      { name: 'Elbow', revision: 1, files: reached },
      { name: 'Elbow B', revision: 2, files: [...reached, /\/documents\/index\.json$/] },
    ];
    for (const { name, revision, files } of saves) {
      await title.fill(name);
      await title.press('Enter');
      await page.evaluate(() => { window.rewritten = []; window.rewriting = true; });
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByRole('status').filter({ hasText: `Saved ${name} · revision ${revision}` })).toBeVisible();
      await expect(page.getByRole('alert')).toHaveCount(0);
      const rewritten = await page.evaluate(() => { window.rewriting = false; return window.rewritten ?? []; });
      expect(rewritten, 'files written again while Save read them').toEqual(expect.arrayContaining(files.map(file => expect.stringMatching(file))));
    }

    await page.reload();
    await expect(title).toHaveValue('Elbow B');
    const document = page.getByRole('region', { name: 'Active document' });
    await expect(document).toContainText('revision 2');
    await expect(document).toContainText('Saved');
  } finally {
    await stop();
  }
});
