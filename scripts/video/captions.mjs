// Captions: the sentences of a narration, each on screen exactly while it is said, as .srt.
import { existsSync, readFileSync } from 'node:fs';

/** An .srt time: hours:minutes:seconds,milliseconds. */
export const stamp = (time) => {
  const ms = Math.round(time * 1000);
  const part = (value, width = 2) => String(value).padStart(width, '0');
  return `${part(Math.floor(ms / 3_600_000))}:${part(Math.floor(ms / 60_000) % 60)}:${part(Math.floor(ms / 1000) % 60)},${part(ms % 1000, 3)}`;
};

/** A caption on at most two lines, broken at the space nearest the middle. */
export function wrap(text, width = 46) {
  if (text.length <= width) return text;
  const middle = Math.floor(text.length / 2);
  const before = text.lastIndexOf(' ', middle);
  const after = text.indexOf(' ', middle);
  const at = before < 0 ? after : after < 0 ? before : middle - before <= after - middle ? before : after;
  return at < 0 ? text : `${text.slice(0, at)}\n${text.slice(at + 1)}`;
}

/**
 * The cues for a line that starts `start` seconds into the video and lasts `length` seconds. With the sentence marks narrate.py
 * wrote beside the audio, each cue is on screen exactly while its sentence is said; without them (a recording of your own),
 * each sentence gets its share of the time by its length.
 */
export function cues(text, start, length, marksFile) {
  if (marksFile && existsSync(marksFile)) {
    const { sentences } = JSON.parse(readFileSync(marksFile, 'utf8'));
    return sentences.map((mark) => ({ start: start + mark.start, end: start + mark.end + 0.05, text: wrap(mark.text) }));
  }
  const found = text.trim().split(/\n\s*\n/).flatMap((paragraph) => paragraph.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+(?=[A-Z0-9"\u201c\u2018])/)).filter(Boolean);
  const total = found.reduce((sum, sentence) => sum + sentence.length, 0);
  let at = start;
  return found.map((sentence) => {
    const cue = { start: at, end: at + (length * sentence.length) / total, text: wrap(sentence) };
    at = cue.end;
    return cue;
  });
}

/** The text of an .srt file for a list of cues. */
export const srt = (list) => list.map((cue, i) => `${i + 1}\n${stamp(cue.start)} --> ${stamp(cue.end)}\n${cue.text}\n`).join('\n');
