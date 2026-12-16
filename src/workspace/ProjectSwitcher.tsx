import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { moveFocus } from '../precision/keyboard';
import { NewProjectDialog } from './NewProjectDialog';
import { recentProjects, type ProjectEntry } from './workspace';
import type { Projects } from './useWorkspace';
import './projects.css';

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

/** The active project's name, and the menu to switch, create and close projects. */
export function ProjectSwitcher({ projects, blocked = false, unsaved, focusOnMount = false, onExplain }: SwitcherProps) {
  const { state, active, status, folder, busy, error, announcement } = projects;
  const [open, setOpen] = useState(false);
  const [naming, setNaming] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId(), reasonId = useId();

  const name = status === 'opening' ? 'Opening…' : status === 'unavailable' ? 'Not saving' : active?.name ?? 'No project';
  const reason = blocked || (busy && 'Working…') || (status === 'opening' && 'Projects are still opening.')
    || (status === 'unavailable' && !folder && 'Projects need storage, which is unavailable.');

  useEffect(() => {
    if (focusOnMount) trigger.current?.focus();
  }, [focusOnMount]);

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
  const item = (project: ProjectEntry) => <button key={project.id} type="button" role="menuitem" tabIndex={-1}
    aria-current={project.id === active?.id ? 'true' : undefined}
    onClick={() => choose(() => { if (project.id !== active?.id) void projects.activate(project.id); })}>
    <span className="project-name">{project.name}</span>
    {unsaved?.has(project.id) && <span className="project-tag">unsaved changes</span>}
  </button>;
  const action = (label: string, run: () => void, disabled: string | false = false) => <button type="button" role="menuitem" tabIndex={-1}
    aria-disabled={disabled ? true : undefined} title={disabled || undefined}
    onClick={() => { if (disabled) onExplain?.(disabled); else choose(run); }}>
    <span className="project-name">{label}</span>
  </button>;
  const openOnes = state.projects.filter(project => project.open), recent = recentProjects(state);
  const chooseFolder = () => {
    void folder!.choose().then(chosen => { if (chosen) window.location.reload(); }, cause => onExplain?.(String(cause)));
  };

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
      <div role="separator" />
      {status === 'ready' && action('New project…', () => setNaming(true))}
      {active && action(`Close ${active.name}`, () => void projects.close(active))}
      {folder && action('Open workspace folder…', chooseFolder, Boolean(unsaved?.size) && 'Save or close your unsaved documents first.')}
      {folder && <p className="project-folder">Workspace folder: {folder.name}</p>}
    </div>}
    {status === 'ready' && error && <div className="project-error" role="alert">
      <p>{error}</p>
      <button type="button" onClick={projects.dismissError}>Dismiss</button>
    </div>}
    <span className="project-announcement" role="status">{announcement?.text}</span>
    {naming && <NewProjectDialog projects={projects} onClose={() => { setNaming(false); trigger.current?.focus(); }} />}
  </div>;
}
