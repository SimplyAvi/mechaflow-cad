import { Component, lazy, Suspense, type ReactNode } from 'react';
import { cockpitHref } from './route';
import './bootstrap.css';

// Three.js stays in this lazy chunk, so the default cockpit does not load it.
const Workspace = lazy(() => import('./PrecisionWorkspace'));

export class WorkspaceBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <main className="workspace-bootstrap" aria-label="Workspace unavailable">
      <section role="alert">
        <h1>The 3D workspace could not start</h1>
        <p>Check that the local app is still running, then reload.</p>
        <button type="button" onClick={() => window.location.reload()}>Reload</button>
        <a href={cockpitHref(window.location)}>Back to the cockpit</a>
      </section>
    </main>;
  }
}

export default function PrecisionRoute() {
  return <WorkspaceBoundary>
    <Suspense fallback={<main className="workspace-bootstrap" aria-label="Starting workspace" aria-busy="true">
      <section role="status"><h1>MechaFlow CAD</h1><p>Loading the 3D workspace…</p></section>
    </main>}>
      <Workspace />
    </Suspense>
  </WorkspaceBoundary>;
}
