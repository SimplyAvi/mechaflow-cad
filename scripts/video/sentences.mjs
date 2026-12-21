// How a narration line is cut into sentences, the way narrate.py (speech_text.sentences) cuts it for the voice: a blank line
// is a new paragraph, and a sentence ends at . ! or ? followed by a space and a capital, a digit or an opening quote, so a
// decimal such as 2.5 is not an end. The captions and the filming both use it, so their sentence n is the voice's sentence n.

/** The sentences of a line, as written. */
export const sentencesOf = (text) => text.trim().split(/\n\s*\n/)
  .flatMap((paragraph) => paragraph.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=[A-Z0-9"\u201c\u2018])/))
  .filter(Boolean);

/**
 * Each sentence of a line that lasts `seconds`, with when it starts and ends if each gets its share of the time by its length:
 * the best guess for a recording with no sentence marks.
 */
export function estimatedSentences(text, seconds) {
  const found = sentencesOf(text);
  const total = found.reduce((sum, sentence) => sum + sentence.length, 0);
  let before = 0;
  return found.map((sentence) => {
    const start = (seconds * before) / total;
    before += sentence.length;
    return { text: sentence, start, end: (seconds * before) / total };
  });
}
