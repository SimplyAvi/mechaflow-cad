import { describe, expect, it } from 'vitest';
import type { MeasuredReference } from '../precision/documents';
import { applyPhotos, disagreements, isFromPhoto, photoLines, photoNote, typedOver } from './photoValues';
import { newReference } from './reference';

const text = (mm: number) => `${mm} mm`;
const table = (): MeasuredReference => newReference('2026-12-19');
const seen = (reference: MeasuredReference, row: number, widthMm = 66, circumferenceMm = 182) =>
  ({ id: reference.readings[row]!.id, distanceMm: reference.readings[row]!.distanceMm ?? 60, widthMm, circumferenceMm });

describe('photo values in the table', () => {
  it('fills an empty line, to the whole millimetre, and marks both sizes as the photos’', () => {
    const reference = table();
    applyPhotos(reference, [seen(reference, 1, 65.6, 181.4)]);
    expect(reference.readings[1]).toMatchObject({ distanceMm: 60, widthMm: 66, circumferenceMm: 181, method: null });
    expect(isFromPhoto(reference.readings[1]!, 'around') && isFromPhoto(reference.readings[1]!, 'width')).toBe(true);
    expect(disagreements(reference.readings[1]!)).toEqual([]);
  });

  it('keeps a typed size, and asks for it again only when it is more than 8 mm from the photos', () => {
    const reference = table(), reading = reference.readings[1]!;
    reading.distanceMm = 60;
    reading.circumferenceMm = 190;
    applyPhotos(reference, [seen(reference, 1)]);
    expect(reading).toMatchObject({ circumferenceMm: 190, widthMm: 66 });
    expect(isFromPhoto(reading, 'around')).toBe(false);
    expect(photoNote(reading, text)).toBe('');
    reading.circumferenceMm = 191;
    expect(photoNote(reading, text)).toBe('You typed 191 mm around and the photos say 182 mm. Take this reading again.');
  });

  it('checks a tape reading taken after the photos, and replaces only photo values with later photos', () => {
    const reference = table(), reading = reference.readings[1]!;
    applyPhotos(reference, [seen(reference, 1)]);
    reading.widthMm = 80;
    typedOver(reading, 'width');
    expect(disagreements(reading)).toEqual([{ size: 'width', typedMm: 80, photoMm: 66 }]);
    applyPhotos(reference, [seen(reference, 1, 70, 190)]);
    expect(reading).toMatchObject({ widthMm: 80, circumferenceMm: 190 });
  });

  it('says photo values belong to another line once the distance is changed', () => {
    const reference = table(), reading = reference.readings[1]!;
    applyPhotos(reference, [seen(reference, 1)]);
    reading.distanceMm = 90;
    expect(photoNote(reading, text)).toBe('The photo values were measured at 60 mm. Measure this line by tape, or from photos again.');
  });

  it('measures at each row’s distance, or the suggested one that no row already has', () => {
    const reference = table();
    reference.readings[0]!.distanceMm = 60;
    reference.readings[4]!.distanceMm = 210;
    expect(photoLines(reference).map(line => line.distanceMm)).toEqual([60, 105, 150, 210]);
  });
});
