#!/usr/bin/env python3
"""Speak every step's narration into <out>/narration/<step id>.wav, so it sounds like a person talking.

Uses Kokoro-82M (Apache-2.0) through mlx-audio, on Apple Silicon, with no account and nothing sent anywhere.
What makes it sound spoken rather than read out:

  - the line is said one sentence at a time, so each has its own rise and fall, instead of one long run;
  - symbols and units are written out as words first (speech_text.py), and the captions keep the original;
  - each sentence is trimmed of the model's own padding, then a rest of a person's length follows it
    (a little after a statement, longer after a question or a paragraph), never a dead gap;
  - every line is brought to the same loudness.

Next to each wav goes <step id>.json: the length, and when each sentence starts and ends, so a recording
can do something exactly as a sentence begins and captions follow the words, not an estimate.

A recording of your own at <out>/own-voice/<step id>.wav is used in place of the synthetic one. Lines whose
words, voice and pacing have not changed are not spoken again.

usage: narrate.py [--out video-out] [--voice af_heart] [--speed 0.96] [--script e2e/video/script.json ...]
"""
import argparse
import hashlib
import json
import shutil
from pathlib import Path

from speech_text import sentences

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_SCRIPTS = [ROOT / 'e2e' / 'video' / 'script.json', ROOT / 'e2e' / 'video' / 'shorts.json']
SERIES = ROOT / 'e2e' / 'video' / 'series.json'
MODEL = 'mlx-community/Kokoro-82M-bf16'
# Kokoro's best-graded voice (A grade in its voice table); the rest of the American voices grade lower.
DEFAULT_VOICE = 'af_heart'
# 1.0 runs a little fast for a viewer reading a screen at the same time; this is about 155 words a minute.
DEFAULT_SPEED = 0.96
# Bump when the way a line is cut, rested or leveled changes, so lines are spoken again.
PACING = 'pacing-2'
SAMPLE_RATE = 24_000
LEAD = 0.04  # seconds of air kept before and after each sentence's speech
TARGET_RMS = 0.075  # about -22.5 dBFS over the speech
PEAK = 0.9


def trim(audio, threshold=0.012):
    """The speech of one sentence without the silence the model puts around it."""
    import numpy
    loud = numpy.flatnonzero(numpy.abs(audio) > threshold)
    if not loud.size:
        return audio
    keep = int(LEAD * SAMPLE_RATE)
    return audio[max(0, loud[0] - keep): loud[-1] + keep]


def level(audio):
    """The same loudness for every line, without clipping."""
    import numpy
    speech = audio[numpy.abs(audio) > 0.01]
    if not speech.size:
        return audio
    gain = TARGET_RMS / float(numpy.sqrt(numpy.mean(speech ** 2)))
    gain = min(gain, PEAK / float(numpy.max(numpy.abs(audio))))
    return audio * gain


def fade(audio, milliseconds=6):
    import numpy
    size = min(len(audio) // 2, int(SAMPLE_RATE * milliseconds / 1000))
    if size:
        ramp = numpy.linspace(0.0, 1.0, size)
        audio = audio.copy()
        audio[:size] *= ramp
        audio[-size:] *= ramp[::-1]
    return audio


def speak(model, text, voice, speed):
    import numpy
    parts = [numpy.array(result.audio, dtype='float32').reshape(-1)
             for result in model.generate(text=text, voice=voice, speed=speed, lang_code=voice[0])]
    return fade(trim(numpy.concatenate(parts)))


def narrate_line(model, text, voice, speed):
    """One step's audio and the marks of its sentences."""
    import numpy
    chunks, marks, at = [], [], 0.0
    cut = sentences(text)
    for index, sentence in enumerate(cut):
        audio = speak(model, sentence['said'], voice, speed)
        length = len(audio) / SAMPLE_RATE
        marks.append({'text': sentence['text'], 'start': round(at, 3), 'end': round(at + length, 3)})
        chunks.append(audio)
        at += length
        if index < len(cut) - 1:
            chunks.append(numpy.zeros(int(sentence['rest'] * SAMPLE_RATE), dtype='float32'))
            at += sentence['rest']
    return level(numpy.concatenate(chunks)), marks


def title_lines() -> dict:
    """What is said over each video's title card: its number, out of how many, and its name. Keyed by slug."""
    lines = {}
    for series in json.loads(SERIES.read_text()).values():
        total = len(series['videos'])
        for number, video in enumerate(series['videos'], 1):
            lines[video['slug']] = f"Video {number} of {total}. {video['title']}."
    return lines


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--out', default='video-out', type=Path)
    parser.add_argument('--voice', default=DEFAULT_VOICE)
    parser.add_argument('--speed', default=DEFAULT_SPEED, type=float)
    parser.add_argument('--script', action='append', type=Path, help='a script.json-shaped file; default: the walkthrough and the shorts')
    options = parser.parse_args()

    target = options.out / 'narration'
    target.mkdir(parents=True, exist_ok=True)
    model = None
    titles = title_lines()
    for script in options.script or DEFAULT_SCRIPTS:
        if not script.exists():
            continue

        for slug, episode in json.loads(script.read_text()).items():
            # The title card is read aloud too, so the opening is never silent.
            steps = ([{'id': f'{slug}.intro', 'narration': titles[slug]}] if slug in titles else []) + episode['steps']
            for step in steps:
                wav = target / f"{step['id']}.wav"
                marks_file = wav.with_suffix('.json')
                stamp = wav.with_suffix('.sha')
                own = options.out / 'own-voice' / f"{step['id']}.wav"
                if own.exists():
                    shutil.copyfile(own, wav)
                    stamp.unlink(missing_ok=True)
                    marks_file.unlink(missing_ok=True)
                    print(step['id'], 'own recording')
                    continue
                wanted = hashlib.sha256(f"{MODEL}\n{options.voice}\n{options.speed}\n{PACING}\n{step['narration']}".encode()).hexdigest()
                if wav.exists() and marks_file.exists() and stamp.exists() and stamp.read_text() == wanted:
                    continue
                import soundfile
                if model is None:
                    from mlx_audio.tts.utils import load_model
                    model = load_model(MODEL)
                audio, marks = narrate_line(model, step['narration'], options.voice, options.speed)
                soundfile.write(wav, audio, SAMPLE_RATE)
                marks_file.write_text(json.dumps({'seconds': round(len(audio) / SAMPLE_RATE, 3), 'sentences': marks}, indent=1) + '\n')
                stamp.write_text(wanted)
                print(step['id'], f'{len(audio) / SAMPLE_RATE:.1f} s, {len(marks)} sentences')


if __name__ == '__main__':
    main()
