/* The dish soap plant in the plant screen, as a person sees and uses it: the process flow from tanker bay to pallet,
 * the shift's clock, a machine's data sheet and the seed. The screen is opened at the plant's own address. */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PlantView from '../../view/PlantView';

const open = () => {
  render(<PlantView search="?workspace=plant&plant=dish-soap" />);
  const drawing = screen.getByRole('group', { name: 'Dish soap plant process flow drawing' });
  const machine = (name: string | RegExp) => within(drawing).getByRole('button', { name });
  return { drawing, machine };
};

const clock = (): string => screen.getByRole('toolbar', { name: 'Shift' }).querySelector('.plant-clock strong')!.textContent ?? '';
const next = () => screen.getByRole('region', { name: 'Your next step' });
const runButton = () => within(next()).getByRole('button', { name: /^Run until something (new )?needs you$/ });
const pressRun = () => fireEvent.click(runButton());
const bar = () => within(next()).queryByRole('progressbar', { name: 'Run until something needs you' });
/** Presses the run and waits for it to end: a run goes on after its press, in parts the screen draws between. */
const runUntilNeeded = async () => {
  pressRun();
  await waitFor(() => expect(bar()).toBeNull(), { timeout: 20_000 });
};
const actAs = (person: string) => fireEvent.change(screen.getByRole('combobox', { name: 'Acting as' }), { target: { value: person } });

/** How many bottles the vision inspection has rejected, read from its station panel by way of its data sheet. */
const visionRejects = (machine: (name: RegExp) => HTMLElement): string => {
  fireEvent.click(machine(/^VI-408 Vision inspection:/));
  fireEvent.click(within(screen.getByRole('tabpanel', { name: 'Machine' })).getByRole('button', { name: 'Open VI-408 vision inspection' }));
  const facts = [...screen.getByRole('tabpanel', { name: 'Station' }).querySelectorAll('.plant-facts > div')];
  return facts.find(fact => fact.querySelector('dt')!.textContent === 'Rejected')!.querySelector('dd')!.textContent ?? '';
};

afterEach(() => vi.useRealTimers());

describe('the dish soap plant in the plant screen', () => {
  // Intent: the process flow from tank farm to pallet with every machine and its stack light, and words
  // that say what the view is for and what to do next. The drawing has 63 symbols: 11 in receiving, 6 in purified
  // water, 12 in processing, 27 on the packaging line (13 machines, 12 stretches of conveyor, the case erector and
  // the rework bench) and 7 for cleaning, wastewater, utilities and control. The SLES tank opens with 32,000 kg of
  // its 55,000 kg, 58%, which leaves no room for a whole 24,000 kg tanker: the bay waits, blocked.
  it('opens on the process flow from the tanker bay to the pallet labeller, every machine with its stack light', () => {
    const { drawing, machine } = open();
    expect(within(drawing).getAllByRole('button')).toHaveLength(63);
    expect(drawing.querySelectorAll('.plant-flowsymbol > .plant-lamp')).toHaveLength(63);
    expect(machine('U-101 Tanker unloading station: U-101 unloading SLES is blocked')).toBeInTheDocument();
    expect(machine('TK-111 SLES bulk tank: in service, 58% full')).toBeInTheDocument();
    expect(machine('PL-415 pallet labels (Stretch wrapper and pallet labeller): starved')).toBeInTheDocument();

    const purpose = screen.getByRole('region', { name: 'What this view is for' });
    expect(purpose).toHaveTextContent('Run one simulated shift and watch the plant work, fail and be put right; nothing here moves a real machine.');
    expect(purpose).toHaveTextContent('click a machine for its data sheet and its station.');
    expect(within(screen.getByRole('region', { name: 'Your next step' })).getByRole('button', { name: 'Run until something needs you' })).toBeEnabled();
    expect(within(screen.getByRole('list', { name: 'Batches' })).getAllByRole('listitem').map(card => card.firstChild!.textContent)).toEqual([
      'R-311 premix reactor', 'M-321 main mixer', 'P-322 transfer to holding', 'CIP-501 cleaning skid',
    ]);
  });

  // Intent: tank levels and flows move as the simulation runs, with run, pause and speed controls. The
  // clock steps five times a second: 12 s of the plant at 1 min a second, 60 s at 5 min a second. The mixer checks its
  // vessel for 60 s, then charges 4,322 kg of water in 25 steps of 60 s, each step's 172.88 kg drawn as it starts:
  // at 324 s five steps have started (864 kg of 12,420 kg, 7%), at 444 s seven (1,210 kg, 10%).
  it('moves the clock, the mixer\'s level, its batch and the lines that feed it while it plays, at the chosen speed, and stops when paused', () => {
    vi.useFakeTimers();
    const { drawing, machine } = open();
    const line = (id: string) => drawing.querySelector(`[data-pipe="${id}"]`)!;
    expect(clock()).toBe('06:00');
    expect(machine('M-321 Main mixer: working, 0% full')).toBeInTheDocument();
    expect(line('dose-m-321')).not.toHaveClass('is-moving');

    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    act(() => { vi.advanceTimersByTime(5400); });
    expect(clock()).toBe('06:05');
    const mixer = machine('M-321 Main mixer: working, 7% full');
    expect([...mixer.querySelectorAll('.plant-flowsymbol-note')].map(note => note.textContent)).toEqual(['Batch 1, phase 2 of 10', 'Charge water']);
    expect(line('dose-m-321')).toHaveClass('is-moving');
    expect(line('batch-p-322')).not.toHaveClass('is-moving');
    expect(drawing).toHaveClass('is-playing');

    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    act(() => { vi.advanceTimersByTime(3000); });
    expect(clock()).toBe('06:05');
    expect(drawing).not.toHaveClass('is-playing');

    fireEvent.click(screen.getByRole('radio', { name: '5 min a second' }));
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    act(() => { vi.advanceTimersByTime(400); });
    expect(clock()).toBe('06:07');
    expect(machine('M-321 Main mixer: working, 10% full')).toBeInTheDocument();
  });

  // Intent: each machine opens its data sheet with a drawing of it. The sheet has the nine parts the
  // plant's design lists, each figure with what it rests on, and leads on to the machine's station.
  it('opens the mixer\'s data sheet with a drawing of it and its nine parts, and its station from there', () => {
    const { machine } = open();
    fireEvent.click(machine('M-321 Main mixer: working, 0% full'));
    expect(screen.getByRole('tab', { name: 'Machine' })).toHaveAttribute('aria-selected', 'true');
    const sheet = screen.getByRole('tabpanel', { name: 'Machine' });
    expect(within(sheet).getByRole('heading', { level: 2, name: 'M-321 Main mixer' })).toBeInTheDocument();
    expect(within(sheet).getByRole('img', { name: 'Drawing of M-321 Main mixer' })).toBeInTheDocument();
    expect(sheet).toHaveTextContent('Blends the premix with water, SLES, betaine, minors and brine into finished soap.');
    expect(within(sheet).getAllByRole('heading', { level: 3 }).map(heading => heading.textContent)).toEqual([
      'In the simulation', 'Capacity and rate', 'Materials of construction', 'Drive and power', 'Instruments and signals', 'Interlocks', 'Failure modes',
      'Maintenance plan', 'Hazards',
    ]);
    const capacity = within(sheet).getByRole('region', { name: 'Capacity and rate' });
    expect(within(capacity).getAllByRole('listitem')[0]).toHaveTextContent('12 m³; a 10 t batch at 1.035 kg/L is 9.7 m³, 80% full. Estimate, fitted to the batch and the line.');
    const failures = within(sheet).getByRole('region', { name: 'Failure modes' });
    const wear = within(failures).getAllByRole('listitem')[0];
    expect(wear).toHaveTextContent('Agitator gearbox bearing and gear wear (VIB, degraded)');
    expect(wear).toHaveTextContent('Gearbox vibration (mm/s RMS). Warning: 2.8, the boundary of zones B and C. Alarm: 3.5. Trip: 5.6.');
    expect(within(wear).getByRole('link', { name: 'ISO 20816-3 group 2 on a rigid mounting.' })).toHaveAttribute('href', 'https://vibromera.eu/glossary/iso-20816-3');

    fireEvent.click(within(sheet).getByRole('button', { name: 'Open M-321 main mixer' }));
    expect(within(screen.getByRole('tabpanel', { name: 'Station' })).getByRole('heading', { level: 2, name: 'M-321 main mixer' })).toBeInTheDocument();
  });

  // Intent: each machine opens its data sheet with a drawing of it. The eleven packaging machines that are
  // neither the rotary filler and capper nor the palletising robot each show what they are inside their box: a bin
  // over a sorting disc, air jets, a label roll, a print head, a scale, a camera, a case open, packed and sealed, and
  // a load on a turntable. The labeller and the pallet labeller are both a label roll, so the eleven make ten drawings.
  it('draws each packaging machine as the machine it is, on the drawing and on its data sheet, never as an empty box', () => {
    const { drawing, machine } = open();
    const marks = (inside: Element): string => [...inside.querySelectorAll('.plant-shape-detail')].map(mark => mark.outerHTML).join('');
    const drawn = (id: string): string => marks(drawing.querySelector(`[data-symbol="${id}"]`)!);
    const packaging = ['un-401', 'ar-402', 'lb-405', 'cd-406', 'cw-407', 'vi-408', 'ce-410', 'pk-411', 'cs-412', 'sw-414', 'pl-415'];
    expect(packaging.filter(id => drawn(id) === '')).toEqual([]);
    expect(new Set(packaging.map(drawn)).size).toBe(10);
    expect(drawn('pl-415')).toBe(drawn('lb-405'));

    fireEvent.click(machine(/^CD-406 /));
    const sheet = within(screen.getByRole('tabpanel', { name: 'Machine' })).getByRole('img', { name: /^Drawing of CD-406 / });
    expect(marks(sheet)).toBe(drawn('cd-406'));
  });

  // Intent: each machine opens its data sheet. One sheet covers the plant's eleven transfer pumps, so
  // the sheet opened from P-322 leads with P-322's own station and shows P-322's state alone: at 06:00 the mixer is
  // making batch 1, and that batch is the mixer's, not this pump's.
  it('opens a pump\'s sheet on that pump: its own station first and no other machine\'s batch', () => {
    const { machine } = open();
    fireEvent.click(machine('P-322 (Transfer pumps): starved'));
    const sheet = screen.getByRole('tabpanel', { name: 'Machine' });
    expect(within(sheet).getByRole('heading', { level: 2, name: 'P-101 to P-502 Transfer pumps' })).toBeInTheDocument();
    expect(sheet).toHaveTextContent('Opened from P-322 (Transfer pumps).');
    expect([...sheet.querySelectorAll('dl[aria-label="Now"] dt')].map(term => term.textContent)).toEqual(['Stack light', 'State']);
    const stations = within(within(sheet).getByRole('region', { name: 'In the simulation' })).getAllByRole('button').map(button => button.textContent);
    expect(stations).toHaveLength(11);
    expect(stations[0]).toBe('Open P-322 transfer to holding');
  });

  describe('the seed', () => {
    const seedField = () => screen.getByRole('textbox', { name: 'Seed' });
    const restartFrom = (seed: string) => {
      fireEvent.change(seedField(), { target: { value: seed } });
      fireEvent.click(screen.getByRole('button', { name: 'Restart from this seed' }));
    };

    // Intent: a seed control; the shift is deterministic from its seed. The first batch is
    // held for quality at 09:05 whatever the seed (docs/dish-soap-plant.md); what chance decides by then is which
    // machines jam and how many bottles the vision inspection rejects: seven in seed 7's shift and one in seed 12's.
    // A run to 09:05 is most of a test's time on a loaded runner, so no test here runs more than two; between them
    // they run each seed after the other, as one test running 7, 12 and 7 again did.
    it('starts the shift again from another seed, and keeps its seed when one is refused', async () => {
      const { machine } = open();
      actAs('hana');
      await runUntilNeeded();
      expect(clock()).toBe('09:05');
      expect(visionRejects(machine)).toBe('7');

      restartFrom('7.5');
      expect(screen.getByRole('alert')).toHaveTextContent('A seed is a whole number from 1 to 999,999. The shift keeps seed 7.');
      expect(clock()).toBe('09:05');

      restartFrom('12');
      expect(clock()).toBe('06:00');
      expect(seedField()).toHaveValue('12');
      await runUntilNeeded();
      expect(clock()).toBe('09:05');
      expect(visionRejects(machine)).toBe('1');
    });

    it('replays a seed\'s shift after another seed\'s', async () => {
      const { machine } = open();
      actAs('hana');
      restartFrom('12');
      await runUntilNeeded();
      expect(visionRejects(machine)).toBe('1');

      restartFrom('7');
      expect(clock()).toBe('06:00');
      await runUntilNeeded();
      expect(clock()).toBe('09:05');
      expect(visionRejects(machine)).toBe('7');
    });
  });

  // Intent: a run button that says what it does. The run leaves the steps already waiting and stops at the
  // next one, so once a step waits for the operator the button says it runs until something new needs them, and the
  // heading counts the steps, since only their list scrolls.
  it('says the run stops at something new once a step already waits for the person, and counts the steps', async () => {
    open();
    await runUntilNeeded();
    expect(within(next()).getByRole('list').children).toHaveLength(1);
    expect(within(next()).getByRole('heading', { level: 2 })).toHaveTextContent(/^Next step · Operator$/);
    expect(within(next()).getByRole('button', { name: /^Run until something/ })).toHaveTextContent('Run until something new needs you');
    await runUntilNeeded();
    const waiting = within(next()).getByRole('list').children.length;
    expect(waiting).toBeGreaterThan(1);
    expect(within(next()).getByRole('heading', { level: 2 })).toHaveTextContent(`Next step · Operator · ${waiting} waiting`);
  });

  describe('a run that covers a long stretch', () => {
    // The parts after the press wait on timers the test steps, so it decides when a part runs; each part still computes
    // for its real time, so the clock is not faked.
    const stepTimers = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    /** Runs the next part of the run under way, and the redraw after it. */
    const nextPart = () => act(() => { vi.advanceTimersToNextTimer(); });
    /** As the plant engineer, whom nothing needs while the crew is on, so a run from 06:00 goes on toward the shift's end. */
    const startLongRun = () => {
      open();
      actAs('lucia');
      pressRun();
      expect(bar()).toBeInTheDocument();
    };
    /** Whatever timers are left run, and the clock stays where it is: nothing runs on. */
    const staysAt = (at: string) => {
      act(() => { vi.runOnlyPendingTimers(); });
      expect(clock()).toBe(at);
      expect(bar()).toBeNull();
    };

    // Intent: Run until keeps the page answering and shows progress even when it covers the rest of a 12-hour shift,
    // which a run computed in one task freezes the screen for seconds over. The press runs one part; the screen draws
    // between parts the clock the run has reached and a bar from the press to the shift's end, with where it stops; and
    // Stop ends it there.
    it('runs on in parts, drawing the clock and a bar from the press to the shift end, and Stop ends it where it reached', () => {
      stepTimers();
      startLongRun();
      expect(next()).toHaveTextContent('Until something new needs you, or the shift ends at 18:00.');
      const first = clock();
      for (let parts = 0; parts < 50 && clock() === first; parts += 1) nextPart();
      const reached = clock();
      expect(reached > first && reached < '18:00').toBe(true);
      expect(within(next()).getByText(reached)).toBeInTheDocument();
      expect(bar()!.getAttribute('aria-valuetext')).toMatch(new RegExp(`^${reached}, \\d{1,2}% of the way from 06:00 to the shift's end at 18:00$`));

      fireEvent.click(within(next()).getByRole('button', { name: 'Stop' }));
      expect(bar()).toBeNull();
      expect(within(next()).getByRole('button', { name: 'Run until something needs you' })).toBeInTheDocument();
      staysAt(reached);
    });

    // Intent: a keyboard user keeps their place through a run. The run button and then Stop give way under their focus,
    // which would fall to the page; it goes to the run's progress, not to Stop, which a held Enter would press, and back
    // to the run button once Stop ends the run, so Enter starts the next one.
    it('keeps keyboard focus in the box: on the run\'s progress while it goes, on the run button once Stop ends it', () => {
      stepTimers();
      open();
      actAs('lucia');
      runButton().focus();
      pressRun();
      expect(bar()).toBeInTheDocument();
      const stop = within(next()).getByRole('button', { name: 'Stop' });
      expect(next()).toContainElement(document.activeElement as HTMLElement);
      expect(stop).not.toHaveFocus();
      nextPart();
      expect(next()).toContainElement(document.activeElement as HTMLElement);

      stop.focus();
      fireEvent.click(stop);
      expect(runButton()).toHaveFocus();
    });

    // Intent: a page that answers during a run lets a person act mid-run; the run stops first, so the action happens at
    // the moment the run reached and the run never goes on over a shift changed under it.
    it('stops when the person takes a step, plays, restarts or acts as someone else, and goes no further', () => {
      stepTimers();
      startLongRun();
      const reached = clock();
      fireEvent.click(screen.getByRole('tab', { name: 'Drills' }));
      fireEvent.change(screen.getByRole('combobox', { name: 'Disturbance to drill' }), { target: { value: 'voltage-dip' } });
      fireEvent.click(screen.getByRole('button', { name: 'Start the disturbance' }));
      expect(within(next()).getByRole('status')).toHaveTextContent(/^Lucía Ferrer started a drill: voltage dip, which stopped \d+ stations?\.$/);
      staysAt(reached);

      pressRun();
      expect(bar()).toBeInTheDocument();
      actAs('ines');
      staysAt(clock());

      actAs('lucia');
      pressRun();
      expect(bar()).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Play' }));
      expect(bar()).toBeNull();
      expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
      staysAt(clock());

      pressRun();
      expect(bar()).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Restart the shift' }));
      staysAt('06:00');
    });
  });

  // Intent: words that fit the plant: the soap plant is divided into areas, not a car plant's shops, in the
  // shift figures as on the station map.
  it('calls its eight parts areas in the shift figures and on the station map', () => {
    open();
    expect(screen.getByRole('heading', { level: 3, name: 'Each area\'s availability' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Station map' }));
    expect(screen.getByRole('heading', { level: 2, name: /^Plant floor 8 areas,/ })).toBeInTheDocument();
  });

  // Intent: the station map stays one click away, with the batches under both.
  // Intent: a screen that explains itself: the call-maintenance form starts afresh at each station, so what was picked
  // and typed at the mixer is never sent for the reactor picked next on the station map.
  it('starts the call-maintenance form afresh at each station', () => {
    const { machine } = open();
    actAs('ines');
    const station = (symbol: RegExp, name: string) => {
      fireEvent.click(machine(symbol));
      fireEvent.click(within(screen.getByRole('tabpanel', { name: 'Machine' })).getByRole('button', { name: `Open ${name}` }));
      return within(screen.getByRole('tabpanel', { name: 'Station' })).getByRole('form', { name: 'Call maintenance' });
    };
    const mixer = station(/^M-321 /, 'M-321 main mixer');
    const pick = within(mixer).getByLabelText('What looks wrong') as HTMLSelectElement;
    fireEvent.change(pick, { target: { value: pick.options[1].value } });
    fireEvent.change(within(mixer).getByLabelText('What you saw'), { target: { value: 'A knocking noise' } });
    expect(within(mixer).getByRole('button', { name: 'Call maintenance' })).toBeEnabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Station map' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Dish soap plant floor map' })).getByRole('button', { name: /^R-311 premix reactor/ }));
    const reactor = within(screen.getByRole('tabpanel', { name: 'Station' })).getByRole('form', { name: 'Call maintenance' });
    expect(within(reactor).getByLabelText('What looks wrong')).toHaveValue('');
    expect(within(reactor).getByLabelText('What you saw')).toHaveValue('');
    expect(within(reactor).getByRole('button', { name: 'Call maintenance' })).toBeDisabled();
  });

  it('switches to the station map and back', () => {
    open();
    fireEvent.click(screen.getByRole('radio', { name: 'Station map' }));
    expect(screen.getByRole('group', { name: 'Dish soap plant floor map' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Dish soap plant process flow drawing' })).toBeNull();
    expect(screen.getByRole('list', { name: 'Batches' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Process flow' }));
    expect(screen.getByRole('group', { name: 'Dish soap plant process flow drawing' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Dish soap plant floor map' })).toBeNull();
  });
});
