"""The checked-in sample arms are what their generator writes."""

from __future__ import annotations

import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def load_generator():
    spec = importlib.util.spec_from_file_location("generate_sample_arms", ROOT / "scripts" / "generate_sample_arms.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_sample_arms_file_matches_its_generator():
    generator = load_generator()
    assert generator.OUTPUT.read_text(encoding="utf-8") == generator.render(generator.build()), (
        "Run python3 scripts/generate_sample_arms.py"
    )


def test_sample_arms_cover_the_adult_range():
    arms = load_generator().build()["arms"]
    assert 20 <= len(arms) <= 25
    assert len({arm["id"] for arm in arms}) == len(arms)
    for sex in ("female", "male"):
        sides = [arm["side"] for arm in arms if arm["sex"] == sex]
        assert sides.count("left") == sides.count("right")
    lengths = [arm["forearmLengthMm"] for arm in arms]
    girths = [arm["forearmCircumferenceMm"] for arm in arms]
    assert (min(lengths), max(lengths)) == (209.8, 308)
    assert (min(girths), max(girths)) == (225, 365)
