import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { PROJECT_CHANNEL, registerProjectIPC } from '../desktop/project-ipc.mjs';

class MockWindow extends EventEmitter {
  #webContents = new EventEmitter();
  destroyed = false;

  constructor() {
    super();
    this.#webContents.mainFrame = { url: 'http://127.0.0.1:64712/' };
    this.#webContents.isDestroyed = () => this.destroyed;
  }

  get webContents() {
    if (this.destroyed) throw new TypeError('Object has been destroyed');
    return this.#webContents;
  }
}

const makeIPC = () => {
  const handlers = new Map();
  const ipcMain = {
    handle: (channel, handler) => handlers.set(channel, handler),
    removeHandler: channel => handlers.delete(channel),
  };
  const window = new MockWindow();
  const projectIPC = registerProjectIPC({
    ipcMain,
    dialog: {},
    window,
    workspaceRoot: undefined,
    desktopUrl: 'http://127.0.0.1:64712/',
  });
  return { handlers, window, projectIPC };
};

describe('desktop project IPC lifecycle', () => {
  it('is safe when explicit disposal is followed by the closed event', () => {
    const { handlers, window, projectIPC } = makeIPC();

    expect(handlers.has(PROJECT_CHANNEL)).toBe(true);
    expect(() => projectIPC.dispose()).not.toThrow();
    expect(() => projectIPC.dispose()).not.toThrow();
    expect(() => window.emit('closed')).not.toThrow();
    expect(handlers.has(PROJECT_CHANNEL)).toBe(false);
    expect(window.webContents.listenerCount('did-start-navigation')).toBe(0);
  });

  it('does not touch destroyed webContents when closed disposes the bridge', () => {
    const { handlers, window } = makeIPC();

    window.destroyed = true;
    expect(() => window.emit('closed')).not.toThrow();
    expect(handlers.has(PROJECT_CHANNEL)).toBe(false);
  });
});
