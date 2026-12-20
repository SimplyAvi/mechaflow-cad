#!/usr/bin/env python3
"""Writes data/sample-arms.json: 24 simulated adult forearms and how each is photographed.

Run from anywhere: python3 scripts/generate_sample_arms.py
tests/test_sample_arms.py fails when the checked-in file differs from what this writes.
"""

from __future__ import annotations

import json
import math
import random
from pathlib import Path

OUTPUT = Path(__file__).resolve().parents[1] / "data" / "sample-arms.json"

SOURCES = [
    {
        "id": "ansur2",
        "title": "2012 Anthropometric Survey of U.S. Army Personnel (ANSUR II): Methods and Summary Statistics",
        "authors": "Gordon, C. C., et al.",
        "year": 2014,
        "report": "NATICK/TR-15/007",
        "data": "https://www.openlab.psu.edu/ansur2/",
        "used": "Percentiles computed from the public files ANSUR_II_FEMALE_Public.csv (1986 people) and "
        "ANSUR_II_MALE_Public.csv (4082 people): radialestylionlength, handlength, handbreadth, "
        "forearmcircumferenceflexed, wristcircumference and weightkg.",
    },
    {
        "id": "deleva1996",
        "title": "Adjustments to Zatsiorsky-Seluyanov's segment inertia parameters",
        "authors": "de Leva, P.",
        "year": 1996,
        "report": "Journal of Biomechanics 29(9), 1223-1230",
        "used": "Forearm mass 1.38% (women) and 1.62% (men) of body mass; hand mass 0.56% and 0.61%.",
    },
]

ASSUMPTIONS = [
    "ANSUR II measured soldiers, who are on average fitter and younger than adults at large.",
    "The forearm circumference is the survey's flexed one, a little more than a relaxed arm resting on a table.",
    "Between the wrist and the widest part the way round follows one assumed taper; the survey measures only those two.",
    "Every section is an oval, its depth over width rising from about 0.70 at the wrist to about 0.85 near the elbow. "
    "The survey has no widths across the forearm.",
    "Body mass and wrist size are taken at the same percentile as forearm girth, with which they go closely together.",
    "Hand length and breadth are taken at the same percentile as forearm length.",
]

PERCENTILES = (1, 5, 25, 50, 75, 95, 99)
# Millimetres, and kilograms for mass, at each of PERCENTILES.
ANSUR = {
    "female": {
        "forearmLength": (209.8, 218.0, 232.0, 240.5, 251.0, 268.0, 279.0),
        "handLength": (160, 165, 174, 180, 187, 199, 207),
        "handBreadth": (69.8, 72, 75, 78, 80, 85, 87),
        "forearmCircumference": (225, 235, 251, 263, 276, 296, 312.2),
        "wristCircumference": (138, 142.2, 150, 154, 160, 168, 174),
        "bodyMass": (46.66, 51.3, 60.1, 66.8, 74.58, 87.08, 97.45),
    },
    "male": {
        "forearmLength": (235, 244, 257, 267, 278, 295, 308),
        "handLength": (172, 177, 187, 193, 200, 210, 218),
        "handBreadth": (78, 81, 85, 88, 91, 96, 99),
        "forearmCircumference": (263, 275, 295, 310, 324, 347.9, 365),
        "wristCircumference": (156, 162, 170, 176, 182, 191, 198),
        "bodyMass": (57.8, 64.4, 75.6, 84.6, 94.4, 110.69, 124.21),
    },
}
MASS_SHARE = {"female": (0.0138, 0.0056), "male": (0.0162, 0.0061)}

# The length and girth percentiles of each sex's twelve arms.
BUILDS = {
    "female": [(1, 1), (5, 5), (5, 50), (50, 5), (25, 25), (25, 75), (50, 50), (75, 25), (50, 95), (95, 50), (75, 75), (95, 95)],
    "male": [(5, 5), (5, 50), (50, 5), (25, 25), (25, 75), (50, 50), (75, 25), (75, 75), (50, 95), (95, 50), (95, 95), (99, 99)],
}

# Where along the arm, as a share of its length from the wrist, and how far the way round has gone
# from the wrist's to the widest.
TAPER = ((0.0, 0.0), (0.1, 0.05), (0.2, 0.17), (0.3, 0.35), (0.5, 0.70), (0.7, 0.95), (0.8, 1.0), (1.0, 0.94))

SKINS = [("light", (224, 172, 140)), ("medium", (198, 146, 118)), ("tan", (168, 118, 88)), ("brown", (128, 86, 64)), ("dark", (92, 62, 48))]
TABLES = [("blue-grey", (112, 122, 138)), ("wood", (170, 125, 90)), ("dark wood", (96, 68, 50)), ("grey", (150, 150, 146))]


def around_oval(half_width: float, half_depth: float) -> float:
    a, b = half_width, half_depth
    h = ((a - b) / (a + b)) ** 2
    return math.pi * (a + b) * (1 + 3 * h / (10 + math.sqrt(4 - 3 * h)))


def station(at_mm: float, around_mm: float, depth_over_width: float) -> dict:
    half_width = around_mm / around_oval(1, depth_over_width)
    half_width, half_depth = round(half_width, 2), round(half_width * depth_over_width, 2)
    return {"atMm": round(at_mm, 1), "halfWidthMm": half_width, "halfDepthMm": half_depth}


def words(percentile: int, low: str, middle: str, high: str) -> str:
    if percentile <= 5:
        return f"very {low}"
    if percentile < 50:
        return low
    if percentile == 50:
        return middle
    if percentile < 95:
        return high
    return f"very {high}"


def arm(number: int, sex: str, length_percentile: int, girth_percentile: int) -> dict:
    rng = random.Random(20261219 + number)
    at_length, at_girth = PERCENTILES.index(length_percentile), PERCENTILES.index(girth_percentile)
    table = ANSUR[sex]
    length = table["forearmLength"][at_length]
    hand_length = table["handLength"][at_length]
    hand_breadth = table["handBreadth"][at_length]
    wrist = table["wristCircumference"][at_girth]
    widest = table["forearmCircumference"][at_girth]
    body_mass = table["bodyMass"][at_girth]
    forearm_share, hand_share = MASS_SHARE[sex]
    # Arms come in pairs, a woman's and a man's: each pair swaps which of the two is a left arm.
    side = "right" if ((number - 1) // 2 + (number - 1) % 2) % 2 else "left"

    wrist_ratio, elbow_ratio = round(rng.uniform(0.66, 0.74), 3), round(rng.uniform(0.81, 0.89), 3)
    stations = [
        station(share * length, wrist + (widest - wrist) * gone, wrist_ratio + (elbow_ratio - wrist_ratio) * min(1, share / 0.8))
        for share, gone in TAPER
    ]
    # The arm runs on past the elbow landmark and off the sheet.
    stations.append({**stations[-1], "atMm": round(length + 40, 1)})
    wrist_station = stations[0]
    a, b = wrist_station["halfWidthMm"], wrist_station["halfDepthMm"]
    # A plain hand flat on the table beyond the wrist: its palm, then narrowing to the fingertips.
    hand = [
        {"atMm": round(-hand_length, 1), "halfWidthMm": 12.0, "halfDepthMm": 6.0},
        {"atMm": round(-0.72 * hand_length, 1), "halfWidthMm": round(0.44 * hand_breadth, 2), "halfDepthMm": 9.0},
        {"atMm": round(-0.40 * hand_length, 1), "halfWidthMm": round(0.56 * hand_breadth, 2), "halfDepthMm": 13.0},
        {"atMm": -30.0, "halfWidthMm": round(1.2 * a, 2), "halfDepthMm": round(0.88 * b, 2)},
    ]

    skin_name, skin = SKINS[(number - 1) % len(SKINS)]
    table_name, table_colour = TABLES[(number - 1) % len(TABLES)]
    paper = "tabloid" if number % 3 == 0 else "a3"

    def jitter(spread: float) -> float:
        return round(rng.uniform(-spread, spread), 2)

    distance = round(470 + jitter(30))

    def shot(elevation: float, azimuth: float, moved: float) -> dict:
        return {
            "elevationDegrees": round(elevation, 2),
            "azimuthDegrees": round(azimuth, 2),
            "rollDegrees": jitter(3),
            "distanceMm": round(distance + jitter(20)),
            "slidMm": [jitter(moved), jitter(moved)],
        }

    points = [{"kind": "bony", "name": "Wrist bone", "distanceMm": 8, "around": "little"}]
    if number % 4 == 3:
        points.append({"kind": "bony", "name": "Ulna ridge", "distanceMm": round(0.45 * length), "around": "under-little"})

    return {
        "id": f"arm-{number:02d}",
        # The sizes' words are against others of the same sex, so the name says which.
        "name": f"{'Woman' if sex == 'female' else 'Man'}’s {side} arm, {words(length_percentile, 'short', 'average length', 'long')}, "
        f"{words(girth_percentile, 'slim', 'average girth', 'thick')}",
        "sex": sex,
        "side": side,
        "lengthPercentile": length_percentile,
        "girthPercentile": girth_percentile,
        "forearmLengthMm": length,
        "handLengthMm": hand_length,
        "handBreadthMm": hand_breadth,
        "wristCircumferenceMm": wrist,
        "forearmCircumferenceMm": widest,
        "bodyMassKg": body_mass,
        "forearmMassKg": round(body_mass * forearm_share, 2),
        "handMassKg": round(body_mass * hand_share, 2),
        "stations": hand + stations,
        "points": points,
        "photo": {
            "paper": paper,
            "skin": {"name": skin_name, "rgb": list(skin)},
            "table": {"name": table_name, "rgb": list(table_colour)},
            # One pen dot on the wrist crease, the other toward the elbow.
            "dotsAtMm": [0, min(190, round(0.8 * length))],
            "wristOnSheetMm": [round(32 + jitter(6), 1), round(4 + jitter(6), 1)],
            "turnDegrees": jitter(4),
            "lensK1": round(-0.02 + jitter(0.012), 4),
            "seed": 1000 + number,
            # From above, then from each side, the sides as near 30 degrees as a hand holds them.
            "shots": [
                shot(85 + jitter(3), -90 + jitter(6), 0),
                shot(30 + jitter(4), -90 + jitter(8), 1.0),
                shot(30 + jitter(4), 90 + jitter(8), 1.0),
            ],
        },
    }


def build() -> dict:
    arms = []
    # A woman's arm and a man's in turn, so left and right, skins and tables are spread over both.
    pairs = zip(BUILDS["female"], BUILDS["male"])
    order = [item for female, male in pairs for item in (("female", female), ("male", male))]
    for number, (sex, (length, girth)) in enumerate(order, start=1):
        arms.append(arm(number, sex, length, girth))
    return {
        "description": "Simulated adult forearms for the sample-arm demo and the end-to-end test. None is a real person.",
        "generatedBy": "scripts/generate_sample_arms.py",
        "sources": SOURCES,
        "assumptions": ASSUMPTIONS,
        "arms": arms,
    }


def render(data: dict) -> str:
    return json.dumps(data, indent=2, ensure_ascii=False) + "\n"


if __name__ == "__main__":
    OUTPUT.write_text(render(build()), encoding="utf-8")
    print(f"wrote {OUTPUT}")
