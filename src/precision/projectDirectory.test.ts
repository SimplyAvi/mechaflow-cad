import { describe, expect, it } from 'vitest';
import { encode, MAX_FILE_BYTES } from './projectDirectory';

describe('encode', () => {
  it('writes a project file indented, so a person can read it', () => {
    const text = new TextDecoder().decode(encode({ name: 'Plate', holes: [5, 6] }));
    expect(text).toBe('{\n  "name": "Plate",\n  "holes": [\n    5,\n    6\n  ]\n}');
  });

  it('writes one that would not fit indented compact, so it still fits and reads back the same', () => {
    // A retained solver result is a long run of short numbers: indenting each puts it past the limit.
    const result = { field: Array.from({ length: Math.ceil(MAX_FILE_BYTES / 6) }, (_, index) => index % 10) };
    expect(new TextEncoder().encode(JSON.stringify(result, null, 2)).length).toBeGreaterThan(MAX_FILE_BYTES);
    const bytes = encode(result);
    expect(bytes.length).toBeLessThanOrEqual(MAX_FILE_BYTES);
    expect(JSON.parse(new TextDecoder().decode(bytes))).toEqual(result);
  });
});
