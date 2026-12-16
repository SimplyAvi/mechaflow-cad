#!/usr/bin/env python3
"""Speak every step's narration into <out>/narration/<step id>.wav.

Uses Kokoro-82M (Apache-2.0) through mlx-audio, on Apple Silicon. A recording of your
own at <out>/own-voice/<step id>.wav is used in place of the synthetic one. Lines whose
words and voice have not changed are not spoken again.

usage: narrate.py [--out video-out] [--voice am_michael]
"""
import argparse
import hashlib
import json
import shutil
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[2] / 'e2e' / 'video' / 'script.json'
MODEL = 'mlx-community/Kokoro-82M-bf16'


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--out', default='video-out', type=Path)
    parser.add_argument('--voice', default='am_michael')
    options = parser.parse_args()

    target = options.out / 'narration'
    target.mkdir(parents=True, exist_ok=True)
    model = None
    for episode in json.loads(SCRIPT.read_text()).values():
        for step in episode['steps']:
            wav = target / f"{step['id']}.wav"
            stamp = wav.with_suffix('.sha')
            own = options.out / 'own-voice' / f"{step['id']}.wav"
            if own.exists():
                shutil.copyfile(own, wav)
                stamp.unlink(missing_ok=True)
                print(step['id'], 'own recording')
                continue
            wanted = hashlib.sha256(f"{MODEL}\n{options.voice}\n{step['narration']}".encode()).hexdigest()
            if wav.exists() and stamp.exists() and stamp.read_text() == wanted:
                continue
            import numpy
            import soundfile
            if model is None:
                from mlx_audio.tts.utils import load_model
                model = load_model(MODEL)
            parts, rate = [], 24_000
            for result in model.generate(text=step['narration'], voice=options.voice, lang_code=options.voice[0]):
                parts.append(numpy.array(result.audio))
                rate = result.sample_rate
            soundfile.write(wav, numpy.concatenate(parts), rate)
            stamp.write_text(wanted)
            print(step['id'], f'{sum(map(len, parts)) / rate:.1f} s')


if __name__ == '__main__':
    main()
