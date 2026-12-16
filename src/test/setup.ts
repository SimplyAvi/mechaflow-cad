import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';
import { setSolverLocation } from '../precision/sketchSolver';

// The default 1 s wait fails on a loaded machine while the app is still working.
configure({ asyncUtilTimeout: 10_000 });

// Node resolves the solver's WebAssembly beside its module; the browser build serves it as an asset.
setSolverLocation(undefined);
