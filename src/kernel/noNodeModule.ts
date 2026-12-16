/* Stands in for `node:module` in the browser build (see vite.config.ts). */
export const createRequire = (): never => { throw Error('node:module is not available in a browser.'); };
