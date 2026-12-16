import '@testing-library/jest-dom/vitest';
import { setSolverLocation } from '../precision/sketchSolver';

// Node resolves the solver's WebAssembly beside its module; the browser build serves it as an asset.
setSolverLocation(undefined);
