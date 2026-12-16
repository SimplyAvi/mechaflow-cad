import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';

// The default 1 s wait fails on a loaded machine while the app is still working.
configure({ asyncUtilTimeout: 10_000 });
