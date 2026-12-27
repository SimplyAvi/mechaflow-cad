import { expect, test } from '@playwright/test';

test('a journey still running when its run is cancelled', async ({ request }) => {
  test.setTimeout(60_000);
  expect((await request.get('/')).ok()).toBe(true);
  console.log('held: the web server answered');
  await new Promise(() => {});
});
