import { useId } from 'react';
import type { Command } from './commands';
import { ariaShortcut, shortcutText } from './keyboard';

/** One command as a button. An unavailable one stays focusable and says why. */
export function CommandButton({ command, onExplain, singleKeys }: { command: Command; onExplain: (reason: string) => void; singleKeys: boolean }) {
  const id = useId();
  const { label, reason, pressed, expanded, primary, hint, run, badge } = command;
  const shortcut = command.shortcuts?.find(item => item.mod || singleKeys);
  const tip = reason || hint || (shortcut && label);
  return <span className="command">
    <button type="button" className={primary && !reason ? 'is-primary' : undefined}
      aria-disabled={reason ? true : undefined} aria-describedby={tip ? id : undefined}
      aria-keyshortcuts={shortcut && ariaShortcut(shortcut)}
      aria-pressed={pressed} aria-expanded={expanded}
      onClick={() => { if (reason) onExplain(reason); else run(); }}>{label}{badge && <><span className="ribbon-badge" aria-hidden="true">{badge.count}</span><span className="sr-only">, {badge.label}</span></>}</button>
    {tip && <span id={id} role="tooltip" className="command-tip">{tip}{shortcut && <> <kbd>{shortcutText(shortcut)}</kbd></>}</span>}
  </span>;
}
