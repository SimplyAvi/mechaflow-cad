import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { BUNDLE_EXTENSION } from '../library/bundleName';
import { downloadBundle } from '../library/bundleFiles';
import { moveFocus } from '../precision/keyboard';
import { DeleteProjectDialog } from './DeleteProjectDialog';
import { ProjectNameDialog } from './ProjectNameDialog';
import { deletedProjects, recentProjects, type ProjectEntry } from './workspace';
import type { Projects } from './useWorkspace';
import './projects.css';
import { ShareDialog } from '../measure/ShareDialog';

const ITEM = '[role="menuitem"]';

interface SwitcherProps {
  projects: Projects;
  /** Why projects cannot be switched right now. */
  blocked?: string | false;
  /** Projects holding work that exists only in this page. */
  unsaved?: ReadonlySet<string>;
  /** Put focus here on mounting: switching replaces the whole page under it. */
  focusOnMount?: boolean;
  onExplain?: (reason: string) => void;
}

/** The active project's name, and the menu to switch, create, rename, close and delete projects. */
export function ProjectSwitcher({ projects, blocked = false, unsaved, focusOnMount = false, onExplain }: SwitcherProps) {
  const { state, active, status, folder, busy, error, announcement } = projects;
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<{ kind: 'new' } | { kind: 'rename' | 'delete'; project: ProjectEntry } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const bundle = useRef<HTMLInputElement>(null);
  const menuId = useId(), reasonId = useId();

  const name = status === 'opening' ? 'Opening…' : status === 'unavailable' ? 'Not saving' : active?.name ?? 'No project';
  const reason = blocked || (busy && 'Working…') || (status === 'opening' && 'Projects are still opening.')
    || (status === 'unavailable' && !folder && 'Projects need storage, which is unavailable.');

  useEffect(() => {
    if (focusOnMount || projects.arrival) trigger.current?.focus();
  }, [focusOnMount, projects.arrival]);

  useEffect(() => {
    if (!open) return;
    // The current project first, so Enter does nothing surprising.
    (menu.current?.querySelector<HTMLElement>('[aria-current="true"]') ?? menu.current?.querySelector<HTMLElement>(ITEM))?.focus();
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', outside);
    return () => window.removeEventListener('pointerdown', outside);
  }, [open]);

  const leave = () => { setOpen(false); trigger.current?.focus(); };
  const choose = (action: () => void) => { leave(); action(); };
  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    // Letters typed in the menu are not workspace hotkeys.
    if (!event.metaKey && !event.ctrlKey) event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); leave(); return; }
    if (event.key === 'Tab') { leave(); return; }
    moveFocus(event, 'vertical', ITEM);
  };
  const item = (project: ProjectEntry) => {
    const purpose = projects.charters[project.id]?.purpose;
    const tagged = unsaved?.has(project.id);
    const key = `${menuId}-${project.id}`;
    return <button key={project.id} type="button" role="menuitem" tabIndex={-1}
      aria-current={project.id === active?.id ? 'true' : undefined}
      aria-labelledby={`${key}-name${tagged ? ` ${key}-tag` : ''}`} aria-describedby={purpose ? `${key}-purpose` : undefined}
      title={purpose}
      onClick={() => choose(() => { if (project.id !== active?.id) void projects.activate(project.id); })}>
      <span className="project-entry">
        <span id={`${key}-name`} className="project-name">{project.name}</span>
        {purpose && <span id={`${key}-purpose`} className="project-purpose">{purpose}</span>}
      </span>
      {tagged && <span id={`${key}-tag`} className="project-tag">unsaved changes</span>}
    </button>;
  };
  const action = (label: string, run: () => void, disabled: string | false = false) => <button type="button" role="menuitem" tabIndex={-1}
    aria-disabled={disabled ? true : undefined} title={disabled || undefined}
    onClick={() => { if (disabled) onExplain?.(disabled); else choose(run); }}>
    <span className="project-name">{label}</span>
  </button>;
  const openOnes = state.projects.filter(project => project.open), recent = recentProjects(state), deleted = deletedProjects(state);
  const closeDialog = () => { setDialog(null); trigger.current?.focus(); };

  return <div className="project-switcher" ref={root}>
    <button type="button" ref={trigger} className="project-trigger" aria-haspopup="menu" aria-expanded={open}
      aria-controls={open ? menuId : undefined} aria-label={`Switch project, ${name}`}
      aria-disabled={reason ? true : undefined} aria-describedby={reason ? reasonId : undefined}
      title={reason || 'Switch project'}
      onClick={() => { if (reason) onExplain?.(reason); else setOpen(value => !value); }}
      onKeyDown={event => {
        if (event.key === 'ArrowDown' && !reason) { event.preventDefault(); setOpen(true); }
      }}>
      <span className="project-caption">Project</span>
      <span className="project-current">{name}</span>
      <span className="project-chevron" aria-hidden="true" />
    </button>
    {reason && <span id={reasonId} hidden>{reason}</span>}
    {open && <div id={menuId} ref={menu} className="project-menu" role="menu" aria-label="Projects" onKeyDown={onMenuKey}>
      {openOnes.length > 0 && <div role="group" aria-label="Open projects">
        <span className="project-group" aria-hidden="true">Open</span>
        {openOnes.map(item)}
      </div>}
      {recent.length > 0 && <div role="group" aria-label="Recent projects">
        <span className="project-group" aria-hidden="true">Recent</span>
        {recent.map(item)}
      </div>}
      {deleted.length > 0 && <div role="group" aria-label="Recently deleted projects">
        <span className="project-group" aria-hidden="true">Recently deleted</span>
        {deleted.map(project => <button key={project.id} type="button" role="menuitem" tabIndex={-1}
          onClick={() => choose(() => void projects.recover(project))}>
          <span className="project-name">Restore {project.name}</span>
        </button>)}
      </div>}
      <div role="separator" />
      {status === 'ready' && action('New project…', () => setDialog({ kind: 'new' }))}
      {status === 'ready' && <button type="button" role="menuitem" tabIndex={-1} onClick={() => choose(() => bundle.current?.click())}>
        <span className="project-name">Import project bundle…</span>
      </button>}
      {folder && action('Open workspace folder…', projects.chooseFolder, Boolean(unsaved?.size) && 'Save or close your unsaved documents first.')}
      {active && <div role="group" aria-label={`Project ${active.name}`}>
        <div role="separator" />
        {action(`Export ${active.name} bundle…`, () => void projects.exportBundle(active, downloadBundle), Boolean(unsaved?.has(active.id)) && 'Save your documents before exporting.')}
        {action(`Rename ${active.name}…`, () => setDialog({ kind: 'rename', project: active }))}
        {action(`Close ${active.name}`, () => void projects.close(active))}
        {action(`Delete ${active.name}…`, () => setDialog({ kind: 'delete', project: active }))}
      </div>}
      {folder && <p className="project-folder">Workspace folder: {folder.name}</p>}
    </div>}
    {error && <div className="project-error" role="alert">
      <p>{error}</p>
      <button type="button" onClick={projects.dismissError}>Dismiss</button>
    </div>}
    <ShareDialog question={projects.sharing} onClose={projects.endSharing} />
    <span className="project-announcement" role="status">{announcement?.text}</span>
    <input ref={bundle} type="file" hidden accept={`${BUNDLE_EXTENSION},.json`} aria-label="Import project bundle file"
      onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) void projects.importBundle(file);
      }} />
    {dialog?.kind === 'new' && <ProjectNameDialog title="New project" submit="Create project" help="It starts empty, with its own documents and designs."
      askPurpose problem={projects.nameProblem}
      onSubmit={(name, purpose) => void projects.create(name, purpose.text, purpose.source, purpose.printEverything)} onClose={closeDialog} />}
    {dialog?.kind === 'rename' && <ProjectNameDialog title={`Rename ${dialog.project.name}`} submit="Rename project" initial={dialog.project.name}
      help={dialog.project.folder ? 'Its folder is renamed to match.' : 'Its files stay where they are, in the workspace folder itself.'}
      problem={name => projects.nameProblem(name, dialog.project.id)} onSubmit={name => void projects.rename(dialog.project, name)} onClose={closeDialog} />}
    {dialog?.kind === 'delete' && <DeleteProjectDialog project={dialog.project} toTrash={projects.goesToTrash(dialog.project)}
      unsaved={Boolean(unsaved?.has(dialog.project.id))} onDelete={() => void projects.remove(dialog.project)} onClose={closeDialog} />}
  </div>;
}
