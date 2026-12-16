"""What the workspace sends to have a part sliced or opened, and what comes back.

Every setting is a number or a yes/no: no text from a request reaches a slicer's
configuration, which can name scripts to run."""

from __future__ import annotations

from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

# A binary STL of two million triangles, as base64.
MAX_STL_BASE64 = 4 * ((84 + 50 * 2_000_000 + 2) // 3)

Length = Annotated[float, Field(gt=0, le=10_000)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class SliceSettings(Strict):
    bed_mm: tuple[Length, Length, Length] | None = None
    nozzle_mm: float | None = Field(default=None, ge=0.05, le=5)
    layer_height_mm: float = Field(ge=0.005, le=2)
    infill_percent: int = Field(ge=0, le=100)
    supports: bool
    # How far from vertical a surface may lean before it is supported.
    overhang_deg: float | None = Field(default=None, ge=0, le=90)
    filament_density_g_cm3: float | None = Field(default=None, gt=0, le=25)


class Model(Strict):
    name: str = Field(min_length=1, max_length=200)
    stl_base64: str = Field(min_length=1, max_length=MAX_STL_BASE64)


class SliceRequest(Model):
    settings: SliceSettings


class SlicerStatus(BaseModel):
    name: str
    available: bool
    version: str | None
    path: str | None
    install: str
    # The file name of the user's own exported configuration, when one is named.
    config: str | None
    config_problem: str | None


class Setting(BaseModel):
    label: str
    value: str


class SliceResult(BaseModel):
    slicer: str
    version: str | None
    print_time: str | None
    filament_mm: float | None
    filament_cm3: float | None
    filament_g: float | None
    layers: int
    # What was passed to the slicer, in words.
    settings: list[Setting]
    config: str | None
    # Set only with the user's own configuration: see docs/slicing.md.
    gcode_url: str | None
    gcode_name: str | None
