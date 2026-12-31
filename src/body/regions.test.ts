import { describe, expect, it } from 'vitest';
import { BODY_REGIONS } from '../precision/documents';
import { checksFor, checksForAll, isPaired, measuresFromPhotos, REGIONS, regionOf, regionsTitle, sizesOf } from './regions';
import { personBrief, personSetup, personTitle, withPerson } from './person';
import { newAssembly } from '../precision/documents';

describe('the regions of the body', () => {
  it('are every one the document may name, once each, from the head down', () => {
    // The head-to-toe order the document schema's PersonBrief regions are listed in.
    const headToToe = ['head-neck', 'shoulder', 'upper-arm', 'elbow', 'forearm', 'wrist', 'hand', 'trunk', 'hip', 'thigh', 'knee', 'lower-leg', 'foot'];
    expect(REGIONS.map(region => region.id)).toEqual(headToToe);
    expect([...BODY_REGIONS]).toEqual(headToToe);
    for (const region of REGIONS) expect(region.sizes(1750).every(size => size.mm > 0), region.id).toBe(true);
  });

  it('say how big each is on a standard body, scaled to the standing height', () => {
    expect(regionOf('forearm').sizes(1750)).toEqual([{ name: 'Forearm, elbow to wrist', mm: 255 }]);
    expect(regionOf('forearm').sizes(1000)[0]!.mm).toBe(146);
    expect(regionOf('hand').sizes(1750)).toEqual([{ name: 'Hand, wrist to fingertip', mm: 189 }]);
    expect(regionOf('trunk').sizes(1750).map(size => size.mm)).toEqual([504, 453, 334]);
  });

  it('have a left and a right unless there is only one of them', () => {
    expect(REGIONS.filter(region => !isPaired(region.id)).map(region => region.id)).toEqual(['head-neck', 'trunk']);
    expect(regionsTitle(['forearm'], { arms: 'left', legs: null })).toBe('Left forearm');
    expect(regionsTitle(['hand'], { arms: 'right', legs: null })).toBe('Right hand and fingers');
    expect(regionsTitle(['trunk'], { arms: null, legs: null })).toBe('Chest and back');
  });

  it('are named together in a list, the side before the first there are two of', () => {
    expect(regionsTitle(['forearm', 'wrist', 'hand'], { arms: 'left', legs: null })).toBe('Left forearm, wrist and hand and fingers');
    expect(regionsTitle(['head-neck', 'shoulder'], { arms: 'right', legs: null })).toBe('Head and neck and right shoulder');
  });

  it('say each limb\'s own side, and both where the design is for both', () => {
    expect(regionsTitle(['forearm', 'hip', 'knee'], { arms: 'left', legs: 'right' })).toBe('Left forearm, right hip and knee');
    expect(regionsTitle(['shoulder', 'elbow', 'trunk', 'hip'], { arms: 'both', legs: 'both' })).toBe('Both-side shoulder, elbow, chest and back and both-side hip');
  });

  it('give each length once when several are sized together', () => {
    // The wrist is sized by the forearm and hand lengths, so the wrap has those two and nothing twice.
    expect(sizesOf(['forearm', 'wrist', 'hand'], 1750)).toEqual([{ name: 'Forearm, elbow to wrist', mm: 255 }, { name: 'Hand, wrist to fingertip', mm: 189 }]);
    expect(sizesOf(['upper-arm', 'forearm'], 1750).map(size => size.name)).toEqual(['Upper arm, shoulder to elbow', 'Forearm, elbow to wrist']);
  });

  it('are measured from photos only where the app can measure and draw them', () => {
    expect(REGIONS.filter(region => measuresFromPhotos(region.id)).map(region => region.id)).toEqual(['forearm', 'wrist', 'hand']);
  });
});

describe('the checks of a region', () => {
  it('keep the cable checks and no motor checks for the hand, wrist and forearm, and the joint checks for the rest', () => {
    // The captain's direction: the hand assist covers the forearm, wrist and fingers, moved by tension cables, with no motors.
    for (const id of ['hand', 'wrist', 'forearm'] as const) {
      expect(checksFor(id), id).toEqual(expect.arrayContaining(['cuff-pressure', 'tendons']));
      for (const machine of ['motors', 'drivers', 'grip', 'bolts', 'hollow-links']) expect(checksFor(id), `${id} ${machine}`).not.toContain(machine);
    }
    for (const id of ['upper-arm', 'elbow', 'shoulder'] as const) {
      expect(checksFor(id), id).toEqual(expect.arrayContaining(['hollow-links', 'bolts', 'motors', 'drivers', 'power', 'stop']));
      expect(checksFor(id), id).not.toContain('grip');
    }
    expect(checksFor('trunk')).toEqual(expect.arrayContaining(['bolts', 'motors', 'drivers', 'power', 'stop']));
    expect(checksFor('head-neck')).not.toContain('motors');
  });

  it('are a passive suit\'s on the legs: what is worn, its cord and its frames, with no motor, driver, power or stop check', () => {
    // The captain's direction: the leg and hip assist avoids motors and heavy equipment. See docs/hips-assist-standard.md.
    const legs = REGIONS.filter(region => region.group === 'leg').map(region => region.id);
    expect(legs).toEqual(['hip', 'thigh', 'knee', 'lower-leg', 'foot']);
    const powered = ['motors', 'drivers', 'power', 'stop'];
    const upperArm = checksFor('upper-arm');
    expect(upperArm).toEqual(expect.arrayContaining(powered));
    for (const id of legs) {
      expect(checksFor(id), id).toEqual(expect.arrayContaining(['cuff-pressure', 'weight', 'fit', 'wires', 'tendons', 'hollow-links', 'bolts', 'pins']));
      expect(checksFor(id), id).not.toContain('grip');
      // Nothing else goes: a leg's list is the upper arm's less those four.
      expect([...checksFor(id)].sort(), id).toEqual(upperArm.filter(check => !powered.includes(check)).sort());
    }
  });

  it('of several regions are every check that matters on any of them', () => {
    const both = checksForAll(['shoulder', 'hand']);
    expect(both.has('motors')).toBe(true);
    expect(both.has('bolts')).toBe(true);
    expect(both.has('cuff-pressure')).toBe(true);
    expect(checksForAll(['head-neck']).has('motors')).toBe(false);
    // The hip assist's own parts of the body have no motor between them; with an arm that keeps its motors, the design keeps them.
    for (const powered of ['motors', 'drivers', 'power', 'stop']) {
      expect(checksForAll(['hip', 'thigh', 'knee', 'lower-leg']).has(powered), powered).toBe(false);
      expect(checksForAll(['upper-arm', 'hip', 'thigh']).has(powered), powered).toBe(true);
    }
  });

  it('never include the machine-shop checks a worn device has no use for', () => {
    for (const region of REGIONS) {
      for (const id of ['bearing-seats', 'seal-grooves', 'shaft-loads']) expect(checksFor(region.id), `${region.id} ${id}`).not.toContain(id);
    }
  });
});

describe('a person in a design', () => {
  it('has a side for the arms where an arm region is picked, one for the legs where a leg region is, and a standing height', () => {
    expect(personBrief(['forearm'], 'left')).toEqual({ regions: ['forearm'], arms: 'left', legs: null, heightMm: 1750 });
    expect(personBrief(['forearm'], null).arms).toBe('right');
    expect(personBrief(['trunk'], 'left')).toEqual({ regions: ['trunk'], arms: null, legs: null, heightMm: 1750 });
    expect(personBrief(['trunk', 'shoulder'], 'left').arms).toBe('left');
    expect(personBrief(['knee'], 'right', 1600)).toEqual({ regions: ['knee'], arms: null, legs: 'right', heightMm: 1600 });
    expect(personBrief(['hand', 'hip'], { arms: 'both', legs: 'left' })).toEqual({ regions: ['hand', 'hip'], arms: 'both', legs: 'left', heightMm: 1750 });
  });

  it('is for both legs where the hip assist standard takes it and no side is named, as its suit is worn on both', () => {
    // The hip with the thigh, knee or lower leg leads to the hip assist standard; the hip alone or the legs below it do not.
    for (const below of ['thigh', 'knee', 'lower-leg'] as const) {
      const person = personBrief(['hip', below], null);
      expect(person.legs, below).toBe('both');
      expect(personTitle(person), below).toMatch(/^Both-side hip and /);
    }
    expect(personTitle(personBrief(['hip', 'thigh', 'knee'], { arms: null, legs: null }))).toBe('Both-side hip, thigh and knee');
    expect(personBrief(['hip'], null).legs).toBe('right');
    expect(personBrief(['thigh', 'knee'], null).legs).toBe('right');
    // A named side is kept, and an arm left unnamed is still the right.
    expect(personBrief(['hip', 'thigh'], 'left').legs).toBe('left');
    expect(personBrief(['forearm', 'hip', 'thigh'], { arms: null, legs: null })).toMatchObject({ arms: 'right', legs: 'both' });
  });

  it('keeps the regions each once, from the head down, whatever order they were picked in', () => {
    expect(personBrief(['hand', 'forearm', 'hand', 'wrist'], 'left').regions).toEqual(['forearm', 'wrist', 'hand']);
  });

  it('is kept in the design with the name of the region, and taken out again', () => {
    const person = personBrief(['wrist'], 'left');
    const named = withPerson(newAssembly('Assembly'), person, personTitle(person));
    expect(named).toMatchObject({ name: 'Left wrist', person });
    expect('person' in withPerson(named, null)).toBe(false);
    expect(() => withPerson(newAssembly('A'), { regions: ['trunk'], arms: 'left', legs: null, heightMm: 1750 })).toThrow();
    expect(() => withPerson(newAssembly('A'), { regions: ['hand', 'trunk'], arms: null, legs: null, heightMm: 1750 })).toThrow();
    expect(() => withPerson(newAssembly('A'), { regions: ['hand', 'forearm'], arms: 'left', legs: null, heightMm: 1750 })).toThrow();
    expect(() => withPerson(newAssembly('A'), { regions: ['hip'], arms: null, legs: null, heightMm: 1750 })).toThrow();
    expect(() => withPerson(newAssembly('A'), { regions: [], arms: null, legs: null, heightMm: 1750 })).toThrow();
  });

  it('says how it is sized', () => {
    expect(personSetup(personBrief(['forearm'], 'left'))).toMatch(/photos of the left forearm, or from a simulated arm/);
    expect(personSetup(personBrief(['thigh'], 'left', 1800))).toBe('Sized from the standard body proportions at 180 cm tall.');
    expect(personSetup(personBrief(['upper-arm', 'forearm'], 'left', 1800)))
      .toBe('Sized from photos of the left forearm, or from a simulated arm; the left upper arm from the standard body proportions at 180 cm tall.');
  });
});
