import { useProjectUndoKeys } from './ProjectCharter';
import { ProjectSwitcher } from './ProjectSwitcher';
import { deletedProjects, recentProjects } from './workspace';
import type { Projects } from './useWorkspace';

/** What either route shows when every project is closed. */
export function NoProject({ projects }: { projects: Projects }) {
  const recent = recentProjects(projects.state), deleted = deletedProjects(projects.state);
  useProjectUndoKeys(projects, true);

  return <main className="workspace-bootstrap no-project" aria-label="No project open">
    <section>
      <h1>No project is open</h1>
      <p>Each project keeps its own documents and designs. Closing one deletes nothing.</p>
      <ProjectSwitcher projects={projects} focusOnMount />
      {projects.folderNotice && <div role="alert">
        <p>{projects.folderNotice}</p>
        <button type="button" onClick={projects.dismissFolderNotice}>Dismiss</button>
      </div>}
      {projects.undoLabel && <p><button type="button" onClick={() => void projects.undo()}>Undo {projects.undoLabel}</button></p>}
      {recent.length > 0 && <>
        <h2>Recent projects</h2>
        <ul>{recent.slice(0, 8).map(project => <li key={project.id}>
          <button type="button" onClick={() => void projects.activate(project.id)}>Open {project.name}</button>
        </li>)}</ul>
      </>}
      {deleted.length > 0 && <>
        <h2>Recently deleted</h2>
        <ul>{deleted.slice(0, 8).map(project => <li key={project.id}>
          <button type="button" onClick={() => void projects.recover(project)}>Restore {project.name}</button>
        </li>)}</ul>
      </>}
    </section>
  </main>;
}
