/* Playwright's video has no mouse pointer, and its clicks jump. This draws a pointer
 * that glides, rings each click, and moves it to a control before the control is used. */
import type { BrowserContext, Locator, Page } from '@playwright/test';

export async function showPointer(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = `
        #film-pointer { position: fixed; left: 720px; top: 450px; width: 22px; height: 30px; pointer-events: none; z-index: 2147483646; transition: left .35s ease-in-out, top .35s ease-in-out; }
        .film-ring { position: fixed; width: 44px; height: 44px; margin: -22px; border: 3px solid #c32a1b; border-radius: 50%; pointer-events: none; z-index: 2147483645; animation: film-ring .6s ease-out forwards; }
        @keyframes film-ring { from { transform: scale(.3); opacity: 1; } to { transform: scale(1.2); opacity: 0; } }`;
      const pointer = document.createElement('div');
      pointer.id = 'film-pointer';
      pointer.innerHTML = '<svg viewBox="0 0 22 30" width="22" height="30"><path d="M1 1 L1 23 L7 18 L11 28 L15 26 L11 17 L20 17 Z" fill="#111" stroke="#fff" stroke-width="1.6"/></svg>';
      // A dialog sits in the browser's top layer, above anything on the page, so the
      // pointer goes inside whichever one is open.
      const home = (): Element => [...document.querySelectorAll('dialog:modal')].at(-1) ?? document.body;
      const place = () => { if (pointer.parentElement !== home()) home().append(pointer); };
      document.head.append(style);
      document.body.append(pointer);
      new MutationObserver(place).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
      addEventListener('mousemove', (event) => { place(); pointer.style.left = `${event.clientX}px`; pointer.style.top = `${event.clientY}px`; }, true);
      addEventListener('mousedown', (event) => {
        const ring = document.createElement('div');
        ring.className = 'film-ring';
        ring.style.left = `${event.clientX}px`;
        ring.style.top = `${event.clientY}px`;
        home().append(ring);
        setTimeout(() => ring.remove(), 700);
      }, true);
    });
  });
}

type Action = 'click' | 'check' | 'selectOption' | 'press' | 'fill' | 'hover';

let glide = 420;

/** Repetitive work, such as drawing a second bar the same way, is filmed at a quicker pace. */
export const quicken = (quick: boolean): void => {
  glide = quick ? 100 : 420;
};

/** Locator prototypes already made to glide. Every page's locators share one prototype, and a run that films several
 * shorts calls glideBeforeActions once a page: wrapping it again would walk the pointer to a control once for each
 * earlier short, so the last short of a series fell seconds behind its words. */
const gliding = new WeakSet<object>();

/** Makes every locator action, the shared journey helpers' included, walk the pointer there first. */
export function glideBeforeActions(page: Page): void {
  const prototype = Object.getPrototypeOf(page.locator('body')) as Record<Action, (this: Locator, ...args: unknown[]) => Promise<unknown>>;
  if (gliding.has(prototype)) return;
  gliding.add(prototype);
  for (const action of ['click', 'check', 'selectOption', 'press', 'fill', 'hover'] as const) {
    const original = prototype[action];
    prototype[action] = async function (this: Locator, ...args: unknown[]) {
      await this.waitFor({ state: 'visible' }).catch(() => undefined);
      await this.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => undefined);
      const box = await this.boundingBox({ timeout: 2000 }).catch(() => null);
      if (box) {
        await this.page().mouse.move(box.x + Math.min(box.width / 2, 160), box.y + box.height / 2);
        await this.page().waitForTimeout(glide);
      }
      return original.apply(this, args);
    };
  }
}
