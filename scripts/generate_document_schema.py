#!/usr/bin/env python3
"""Regenerate the files derived from the backend document models.

    python scripts/generate_document_schema.py

Writes schema/document.schema.json (the frontend validates against it),
schema/materials.json (the material figures the frontend rolls mass up and compares from) and the seed
project read as documents (a fixture both test suites share).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from mechaflow_api.catalog import DEFAULT_MATERIALS  # noqa: E402
from mechaflow_api.documents import document_json_schema, dump_document  # noqa: E402
from mechaflow_api.project_documents import documents_from_project  # noqa: E402
from mechaflow_api.storage import build_sample_project  # noqa: E402

SCHEMA_PATH = ROOT / "schema" / "document.schema.json"
MATERIALS_PATH = ROOT / "schema" / "materials.json"
SEED_FIXTURE_PATH = ROOT / "tests" / "fixtures" / "documents" / "seed-project.documents.json"


def generated_files() -> dict[Path, str]:
    seed = [dump_document(file) for file in documents_from_project(build_sample_project())]
    materials = [
        {
            "materialId": material.id,
            "name": material.name,
            "densityKgM3": material.properties.density_kg_m3,
            "elasticModulusGpa": material.properties.elastic_modulus_gpa,
            "yieldStrengthMpa": material.properties.yield_strength_mpa,
            "maxServiceTempC": material.properties.max_service_temp_c,
            "heatDeflectionTempC": material.properties.heat_deflection_temp_c,
            "tensileStrengthMpa": material.properties.ultimate_strength_mpa
            or material.properties.yield_strength_mpa,
            "poissonRatio": material.properties.poisson_ratio,
            "processes": [process.value for process in material.compatible_processes],
            "note": " ".join(material.notes),
        }
        for material in DEFAULT_MATERIALS
        if material.properties.density_kg_m3
    ]
    return {
        MATERIALS_PATH: json.dumps(materials, indent=2) + "\n",
        SCHEMA_PATH: json.dumps(document_json_schema(), indent=2) + "\n",
        SEED_FIXTURE_PATH: json.dumps(seed, indent=2) + "\n",
    }


if __name__ == "__main__":
    for path, content in generated_files().items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
        print(f"wrote {path.relative_to(ROOT)}")
