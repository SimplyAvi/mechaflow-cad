// Sandbox-compatible: Electron is the only preload dependency.
const { contextBridge, ipcRenderer } = require('electron');
const invoke = async (request) => {
  const response = await ipcRenderer.invoke('mechaflow:project', request);
  if (!response.ok) throw new Error(response.message);
  return response.value;
};
contextBridge.exposeInMainWorld('mechaflowProject', Object.freeze({
  currentProject: () => invoke({ operation: 'currentProject' }),
  read: (context, project, path) => invoke({ operation: 'read', context, project, path }),
  write: (context, project, path, bytes, expected) => invoke({ operation: 'write', context, project, path, bytes, expected }),
  chooseWorkspace: (context) => invoke({ operation: 'chooseWorkspace', context }),
  moveProject: (context, from, to) => invoke({ operation: 'moveProject', context, from, to }),
  trashProject: (context, project) => invoke({ operation: 'trashProject', context, project }),
  importFromDevice: (context) => invoke({ operation: 'import', context }),
  relinkFromDevice: (context, sha256) => invoke({ operation: 'relink', context, sha256 }),
  exportToDevice: (context, filename, bytes) => invoke({ operation: 'export', context, filename, bytes }),
}));

