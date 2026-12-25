import { Component, lazy, Suspense, type ReactNode } from 'react';
import { cockpitHref, isCockpitRoute, isPlantRoute, workspaceHref } from './precision/route';
import './precision/bootstrap.css';

// Each route is its own chunk: the cockpit loads no Three.js, and the workspace
// loads none of the cockpit's global styles.
const Workspace = lazy(() => import('./precision/PrecisionWorkspace'));
const Cockpit = lazy(() => import('./App'));
const Plant = lazy(() => import('./plant/view/PlantView'));

export class RouteBoundary extends Component<{ cockpit?: boolean; plant?: boolean; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const { cockpit, plant } = this.props;
    return <main className="workspace-bootstrap" aria-label="Workspace unavailable">
      <section role="alert">
        <h1>{plant ? 'The plant simulation could not start' : cockpit ? 'The classic cockpit could not start' : 'The 3D workspace could not start'}</h1>
        <p>Check that the local app is still running, then reload.</p>
        <button type="button" onClick={() => window.location.reload()}>Reload</button>
        <a href={cockpit || plant ? workspaceHref(window.location) : cockpitHref(window.location)}>
          {cockpit || plant ? 'Back to the 3D workspace' : 'Open the classic cockpit'}
        </a>
      </section>
    </main>;
  }
}

export default function AppRoutes({ search = window.location.search }: { search?: string }) {
  const cockpit = isCockpitRoute(search);
  const plant = isPlantRoute(search);
  return <RouteBoundary cockpit={cockpit} plant={plant}>
    <Suspense fallback={<main className="workspace-bootstrap" aria-label="Starting workspace" aria-busy="true">
      <section role="status"><h1>MechaFlow CAD</h1><p>{plant ? 'Loading the plant simulation…' : cockpit ? 'Loading the classic cockpit…' : 'Loading the 3D workspace…'}</p></section>
    </main>}>
      {plant ? <Plant /> : cockpit ? <Cockpit /> : <Workspace />}
    </Suspense>
  </RouteBoundary>;
}
