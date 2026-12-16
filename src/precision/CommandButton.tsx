import { useId } from 'react';
import type { Command } from './commands';
import { ariaShortcut, shortcutText } from './keyboard';

/** One command as a button. An unavailable one stays focusable and says why.
 * `group` is where the ribbon holds it, named at the head of its tooltip. */
export function CommandButton({ command, group, onExplain, singleKeys }: { command: Command; group?: string; onExplain: (reason: string) => void; singleKeys: boolean }) {
  const id = useId();
  const { label, reason, pressed, expanded, primary, hint, run, badge } = command;
  const shortcut = command.shortcuts?.find(item => item.mod || singleKeys);
  const tip = reason || hint || (shortcut && label);
  // A ribbon command always has a tooltip, to say which group it is in. A screen reader
  // hears that from the group itself, so the description is the tip alone.
  const shown = tip || (group && label);
  return <span className="command">
    <button type="button" className={primary && !reason ? 'is-primary' : undefined}
      aria-disabled={reason ? true : undefined} aria-describedby={tip ? id : undefined}
      aria-keyshortcuts={shortcut && ariaShortcut(shortcut)}
      aria-pressed={pressed} aria-expanded={expanded}
      onClick={() => { if (reason) onExplain(reason); else run(); }}>{label}{badge && <><span className="ribbon-badge" aria-hidden="true">{badge.count}</span><span className="sr-only">, {badge.label}</span></>}</button>
    {shown && <span role="tooltip" className="command-tip">
      {group && <span className="command-group">{group}</span>}
      <span id={id}>{shown}{shortcut && <> <kbd>{shortcutText(shortcut)}</kbd></>}</span>
    </span>}
  </span>;
}
