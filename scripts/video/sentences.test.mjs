// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { estimatedSentences, sentencesOf } from './sentences.mjs';

describe('cutting a line into sentences', () => {
  it('cuts where the voice does: at the end of a sentence and at a blank line, not at the point of a decimal', () => {
    expect(sentencesOf("That's 2.5 millimetres. It saves 57 grams.\n\nIs that long? Yes!")).toEqual(["That's 2.5 millimetres.", 'It saves 57 grams.', 'Is that long?', 'Yes!']);
    expect(sentencesOf('No end mark')).toEqual(['No end mark']);
  });

  it('gives a recording with no marks a start for each sentence, by its share of the line by length', () => {
    // 'Short one.' is 10 characters and the other 32, so over 8.4 s the second starts at 8.4 x 10 / 42 = 2 s.
    expect(estimatedSentences('Short one. A rather longer second sentence.', 8.4)).toEqual([
      { text: 'Short one.', start: 0, end: 2 },
      { text: 'A rather longer second sentence.', start: 2, end: 8.4 },
    ]);
  });
});
