import { describe, expect, it } from 'vitest';
import { BODY_REGIONS } from '../precision/documents';
import { checksFor, isPaired, measuresFromPhotos, REGIONS, regionOf, regionTitle } from './regions';
import { personBrief, personSetup, personTitle, withPerson } from './person';
import { newAssembly } from '../precision/documents';

describe('the regions of the body', () => {
  it('are every one the document may name, once each, from the head down', () => {
    expect(REGIONS.map(region => region.id)).toEqual([...BODY_REGIONS].sort((a, b) => REGIONS.findIndex(r => r.id === a) - REGIONS.findIndex(r => r.id === b)));
    expect(new Set(REGIONS.map(region => region.id)).size).toBe(BODY_REGIONS.length);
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
    expect(regionTitle('forearm', 'left')).toBe('Left forearm');
    expect(regionTitle('hand', 'right')).toBe('Right hand and fingers');
    expect(regionTitle('trunk', null)).toBe('Chest and back');
  });

  it('are measured from photos only where the app can measure and draw them', () => {
    expect(REGIONS.filter(region => measuresFromPhotos(region.id)).map(region => region.id)).toEqual(['forearm', 'wrist', 'hand']);
  });
});

describe('the checks of a region', () => {
  it('keep the grip checks for the hand, wrist and forearm and leave the joint checks for the rest', () => {
    for (const id of ['hand', 'wrist', 'forearm'] as const) {
      expect(checksFor(id), id).toEqual(expect.arrayContaining(['grip', 'cuff-pressure', 'tendons']));
      expect(checksFor(id), id).not.toContain('bolts');
      expect(checksFor(id), id).not.toContain('hollow-links');
    }
    for (const id of ['upper-arm', 'elbow', 'shoulder', 'thigh', 'knee'] as const) {
      expect(checksFor(id), id).toEqual(expect.arrayContaining(['hollow-links', 'bolts', 'motors']));
      expect(checksFor(id), id).not.toContain('grip');
    }
    expect(checksFor('head-neck')).not.toContain('motors');
  });

  it('never include the machine-shop checks a worn device has no use for', () => {
    for (const region of REGIONS) {
      for (const id of ['bearing-seats', 'seal-grooves', 'shaft-loads']) expect(checksFor(region.id), `${region.id} ${id}`).not.toContain(id);
    }
  });
});

describe('a person in a design', () => {
  it('has a side only where there are two of the region, and a standing height', () => {
    expect(personBrief('forearm', 'left')).toEqual({ region: 'forearm', side: 'left', heightMm: 1750 });
    expect(personBrief('forearm', null).side).toBe('right');
    expect(personBrief('trunk', 'left')).toEqual({ region: 'trunk', side: null, heightMm: 1750 });
    expect(personBrief('knee', 'right', 1600).heightMm).toBe(1600);
  });

  it('is kept in the design with the name of the region, and taken out again', () => {
    const person = personBrief('wrist', 'left');
    const named = withPerson(newAssembly('Assembly'), person, personTitle(person));
    expect(named).toMatchObject({ name: 'Left wrist', person });
    expect('person' in withPerson(named, null)).toBe(false);
    expect(() => withPerson(newAssembly('A'), { region: 'trunk', side: 'left', heightMm: 1750 })).toThrow();
    expect(() => withPerson(newAssembly('A'), { region: 'hand', side: null, heightMm: 1750 })).toThrow();
  });

  it('says how it is sized', () => {
    expect(personSetup(personBrief('forearm', 'left'))).toMatch(/photos of the left forearm, or from a simulated arm/);
    expect(personSetup(personBrief('thigh', 'left', 1800))).toBe('Sized from the standard body proportions at 180 cm tall.');
  });
});
