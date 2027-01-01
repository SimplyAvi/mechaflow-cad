/* Where a design starts: who it is for first, a person or standard robotics. A person goes on to the body
 * outline. Standard robotics keeps the four equal ways in, and below them the optional sentence that suggests
 * requirements and a starter. Nothing here has to be answered to begin. */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { templateChoices } from '../workspace/charter';
import { PersonStart, type SizeHow } from '../body/PersonStart';
import type { PersonBrief } from './documents';
import { SuitStart } from '../suit/SuitStart';
import type { SuitConfig } from '../suit/core';
import type { WearerId } from '../measure/hips/design';
import './start.css';

export type StarterChoice = (typeof templateChoices)[number];

const glyphs = {
  // A profile with its corner points, as a sketch shows them.
  sketch: <><path d="M5 7h14v10H5z" /><path d="M3 5h4v4H3zM17 15h4v4h-4z" /></>,
  // Links and the joints between them.
  layout: <><circle cx="5" cy="18" r="2" /><circle cx="10" cy="7" r="2" /><circle cx="19" cy="12" r="2" /><path d="M5.8 16.2 9.2 8.8M11.8 7.9l5.4 3.2" /></>,
  // Parts already made, ready to take.
  starter: <><path d="M4 13h7v7H4zM13 13h7v7h-7zM8.5 4h7v7h-7z" /></>,
  // A length of tape, marked off.
  measure: <><path d="M3 8h18v8H3z" /><path d="M7 8v4M11 8v3M15 8v4M19 8v3" /></>,
  // A standing figure: head, body, arms and legs.
  person: <><circle cx="12" cy="4.5" r="2" /><path d="M12 7v7M6 9.5l6-1.5 6 1.5M12 14l-3.5 7M12 14l3.5 7" /></>,
  // A robot arm: base, two links and a gripper.
  // A figure in a harness: straps over the shoulders, a band and a belt.
  suit: <><circle cx="12" cy="4" r="2" /><path d="M8 8h8l1 8H7zM10 8l-1 8M14 8l1 8M7.5 12h9M9 16l-1 5M15 16l1 5" /></>,
  robot: <><path d="M4 20h9" /><path d="M8.5 20v-5l5-6" /><circle cx="8.5" cy="15" r="1.4" /><circle cx="13.5" cy="9" r="1.4" /><path d="M13.5 9l5-3M18.5 6l2 .8M18.5 6l.8 2" /></>,
};

function Choice({ glyph, title, hint, onClick, buttonRef, way }: {
  glyph: keyof typeof glyphs; title: string; hint: string; onClick: () => void; buttonRef?: React.Ref<HTMLButtonElement>; way?: string;
}) {
  const id = useId();
  return <li>
    <button type="button" ref={buttonRef} data-way={way} className="start-choice" aria-labelledby={`${id}-title`} aria-describedby={`${id}-hint`} onClick={onClick}>
      <svg viewBox="0 0 24 24" aria-hidden="true">{glyphs[glyph]}</svg>
      <span id={`${id}-title`} className="start-title">{title}</span>
      <span id={`${id}-hint`} className="start-hint">{hint}</span>
    </button>
  </li>;
}

export function StartChoices({ onSketch, onLayout, onStarter, onMeasure, onPerson, onSuit, suggested, describe }: {
  onSketch: () => void;
  onLayout: () => void;
  onStarter: (starter: StarterChoice) => void;
  onMeasure: () => void;
  /** A design for a person: the part of their body picked on the outline, and how their size is to be taken. */
  onPerson: (person: PersonBrief, how: SizeHow) => void;
  /** A suit for a person: the limbs that need help, and the simulated wearer it is sized on. */
  onSuit: (config: SuitConfig, wearer: WearerId) => void;
  /** Starters the project's purpose points at. */
  suggested: ReadonlySet<string>;
  /** "What are you building?", for those who would rather say it. */
  describe: ReactNode;
}) {
  const id = useId();
  const [way, setWay] = useState<'person' | 'suit' | 'robotics' | null>(null);
  const [choosing, setChoosing] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const wasChoosing = useRef(false);
  const top = useRef<HTMLDivElement>(null);
  const lastWay = useRef<'person' | 'suit' | 'robotics' | null>(null);

  // Choosing who it is for replaces what is on screen, so focus goes to the first thing there; on the way back, to the choice it came from.
  useEffect(() => {
    if (way === 'robotics') top.current?.querySelector<HTMLElement>('ul[aria-label="Ways to start"] button')?.focus();
    else if (way === null && lastWay.current) top.current?.querySelector<HTMLElement>(`[data-way="${lastWay.current}"]`)?.focus();
    lastWay.current = way ?? lastWay.current;
  }, [way]);

  // Keyboard users land on a starter, and on the way back on the button that listed them.
  useEffect(() => {
    if (choosing) list.current?.querySelector<HTMLElement>('button')?.focus();
    else if (wasChoosing.current) trigger.current?.focus();
    wasChoosing.current = choosing;
  }, [choosing]);

  if (choosing) return <div ref={list} className="start start-starters" role="group" aria-labelledby={`${id}-starters`}
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setChoosing(false); } }}>
    <h3 id={`${id}-starters`}>Choose a starter</h3>
    <p className="start-note">It records what it assumes and proposes a part plan, which adds no parts until you accept. The industrial arm also comes drawn, ready to change.</p>
    <ul>
      {templateChoices.map(starter => <li key={starter.id}>
        <button type="button" aria-labelledby={`${id}-${starter.id}-title`} aria-describedby={`${id}-${starter.id}-domain ${id}-${starter.id}-hint`}
          data-suggested={suggested.has(starter.id) || undefined} onClick={() => onStarter(starter)}>
          <span id={`${id}-${starter.id}-domain`} className="start-kicker">{starter.domain.label}</span>
          <span id={`${id}-${starter.id}-title`} className="start-title">{starter.label}</span>
          <span id={`${id}-${starter.id}-hint`} className="start-hint">{suggested.has(starter.id) && <strong>Suggested by your purpose. </strong>}{starter.kind.hint}</span>
        </button>
      </li>)}
    </ul>
    <button type="button" className="start-back" onClick={() => setChoosing(false)}>Back</button>
  </div>;

  const sentence = <div className="start-describe">
    <p className="start-or">Or describe it, if you like. It suggests requirements and a starter.</p>
    {describe}
  </div>;

  if (way === null) return <div ref={top} className="start">
    <ul className="start-choices start-who" aria-label="Who it is for">
      <Choice glyph="person" title="Design for a person" hint="Pick the parts of the body, such as the forearm, wrist and hand, and design around their size." onClick={() => setWay('person')} way="person" />
      <Choice glyph="suit" title="Suit for a person" hint="Pick the arms and legs that need help: one suit, a module for each limb, checked as a whole." onClick={() => setWay('suit')} way="suit" />
      <Choice glyph="robot" title="Standard robotics" hint="Machines, robots and parts: sketch, lay out, or start from a ready design." onClick={() => setWay('robotics')} way="robotics" />
    </ul>
    {sentence}
  </div>;

  if (way === 'person') return <PersonStart onBack={() => setWay(null)} onStart={onPerson} />;
  if (way === 'suit') return <SuitStart onBack={() => setWay(null)} onStart={onSuit} onHandOnly={() => setWay('person')} />;

  return <div ref={top} className="start">
    <div className="start-way">
      <button type="button" className="start-back" onClick={() => setWay(null)}>Back</button>
      <h3>Standard robotics</h3>
    </div>
    <ul className="start-choices" aria-label="Ways to start">
      <Choice glyph="sketch" title="Sketch a part" hint="Pick a plane and draw." onClick={onSketch} />
      <Choice glyph="layout" title="Lay out a machine" hint="Draw links and joints, then fill them with parts." onClick={onLayout} />
      <Choice glyph="starter" title="Use a starter" hint="Arm, hand or car, to change." onClick={() => setChoosing(true)} buttonRef={trigger} />
      <Choice glyph="measure" title="Measure something" hint="Take an arm’s sizes to design around." onClick={onMeasure} />
    </ul>
    {sentence}
  </div>;
}
