"""What a solve is asked for and what it answers. Lengths are millimetres,
forces newtons, moments newton metres, accelerations m/s² and stresses MPa."""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Number = Annotated[float, Field(ge=-1e9, le=1e9)]
Vector = Annotated[list[Number], Field(min_length=3, max_length=3)]
Name = Annotated[str, Field(min_length=1, max_length=4096)]
Density = Literal["coarse", "medium", "fine"]
Provenance = Literal["user-stated", "inferred", "defaulted", "estimated"]
LoadKind = Literal["force", "moment", "gravity"]

MAX_BREP_CHARS = 10_000_000


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class GeometryFace(Model):
    """A named face as the geometry kernel measured it, to find it again in the mesh."""

    key: Name
    center: Vector
    area_mm2: Annotated[float, Field(gt=0)]


class Geometry(Model):
    brep: Annotated[str, Field(min_length=1, max_length=MAX_BREP_CHARS)]
    faces: Annotated[list[GeometryFace], Field(min_length=1, max_length=5000)]
    volume_mm3: Annotated[float, Field(gt=0)]
    area_mm2: Annotated[float, Field(gt=0)]
    bounds: Annotated[list[Vector], Field(min_length=2, max_length=2)]


class Fixture(Model):
    """Holds every node of a face still."""

    name: Name
    face_key: Name
    face_label: Name
    provenance: Provenance


class Load(Model):
    """A force or moment spread over a face, or gravity on the whole part."""

    name: Name
    kind: LoadKind
    vector: Vector
    face_key: Name | None = None
    face_label: Name | None = None
    provenance: Provenance

    @model_validator(mode="after")
    def validate_target(self) -> Load:
        if (self.kind == "gravity") != (self.face_key is None):
            raise ValueError("gravity acts on the whole part; a force or moment acts on a face")
        if not any(self.vector):
            raise ValueError(f"load {self.name!r} is zero")
        return self


class PrintLayers(Model):
    """How a 3D-printed part is built: its layers stack along ``build_direction``,
    given in the part's own axes."""

    process: Literal["fdm", "sla", "sls"]
    build_direction: Vector
    infill_percent: Annotated[float, Field(ge=0, le=100)] | None = None

    @model_validator(mode="after")
    def validate_direction(self) -> PrintLayers:
        if not any(self.build_direction):
            raise ValueError("the build direction has no length")
        return self


class SolveRequest(Model):
    subject: Name
    geometry: Geometry
    fixtures: Annotated[list[Fixture], Field(min_length=1, max_length=200)]
    loads: Annotated[list[Load], Field(min_length=1, max_length=200)]
    material_id: Name
    mesh_density: Density = "medium"
    # Absent for a part that is not 3D printed: it is then the same in every direction.
    printing: PrintLayers | None = None

    @model_validator(mode="after")
    def validate_faces(self) -> SolveRequest:
        keys = {face.key for face in self.geometry.faces}
        if len(keys) != len(self.geometry.faces):
            raise ValueError("face keys must be unique")
        held = {fixture.face_key for fixture in self.fixtures}
        for record in [*self.fixtures, *self.loads]:
            if record.face_key is not None and record.face_key not in keys:
                raise ValueError(f"{record.name!r} names a face the geometry does not have")
        for load in self.loads:
            if load.face_key in held:
                raise ValueError(f"{load.name!r} acts on a held face, so it would do nothing")
        return self


# Results


class Tool(BaseModel):
    name: str
    available: bool
    version: str | None = None
    path: str | None = None
    install: str


class SolverStatus(BaseModel):
    available: bool
    tools: list[Tool]


class LayeredMaterial(BaseModel):
    """What printing changes: across the layers the material is softer and weaker."""

    process: str
    build_direction: list[float]
    infill_percent: float | None
    across_modulus_mpa: float
    in_layer_strength_mpa: float | None
    across_strength_mpa: float | None


class MaterialUsed(BaseModel):
    id: str
    name: str
    elastic_modulus_mpa: float
    poisson_ratio: float
    density_kg_m3: float
    yield_strength_mpa: float | None
    confidence: str
    notes: list[str]
    layers: LayeredMaterial | None = None


class MeshUsed(BaseModel):
    density: Density
    element_size_mm: float
    element_type: str
    nodes: int
    elements: int


class HeldEdge(BaseModel):
    """What CalculiX computed nearer a held face's edge than the figures are read.
    It rises as the mesh is refined, so it is not a figure to design to."""

    max_von_mises_mpa: float
    max_von_mises_at: list[float]
    min_safety_factor: float | None
    safety_across_layers: bool = False


class MeshLevel(BaseModel):
    """The same study solved on one mesh."""

    element_size_mm: float
    elements: int
    max_von_mises_mpa: float
    min_safety_factor: float | None
    held_edge_max_von_mises_mpa: float | None
    held_edge_min_safety_factor: float | None


class Convergence(BaseModel):
    """Whether the reported figure stays put as the mesh is refined."""

    # The largest relative difference that still counts as settled.
    limit: float
    # Coarsest first; the last is the mesh the result is from.
    levels: list[MeshLevel]
    change: float | None
    # None where it could not be checked, and ``note`` says why.
    converged: bool | None
    note: str | None


class SupportEstimate(BaseModel):
    """How much the figures, read away from held edges, may understate what the
    held face carries. Worked out by statics from the loads, not by CalculiX."""

    # Above this share the result is possibly optimistic.
    warn_above: float
    # None where it could not be estimated, and ``note`` says why.
    possibly_optimistic: bool | None
    # The bending moment one read distance out is this much less than at the held
    # faces. None where the load acts too near them for a figure.
    share: float | None
    # Null where the moment does not climb toward the held faces.
    load_arm_mm: float | None
    note: str | None


class Summary(BaseModel):
    """The stress and safety factor are read ``read_distance_mm`` or more from the
    edges of held faces; without a distance they are over the whole part."""

    max_von_mises_mpa: float
    max_von_mises_at: list[float]
    max_displacement_mm: float
    max_displacement_at: list[float]
    min_safety_factor: float | None
    # The lowest factor is set by the pull or shear between printed layers.
    safety_across_layers: bool = False
    min_safety_factor_at: list[float] | None = None
    read_distance_mm: float | None = None
    held_edge: HeldEdge | None = None
    # Present whenever there is a read distance.
    held_face: SupportEstimate | None = None


class Surface(BaseModel):
    """The outside of the mesh, flattened: three numbers per vertex and per triangle."""

    positions: list[float]
    triangles: list[int]
    displacements: list[float]
    von_mises: list[float]
    # Null where the material has no strength to divide by.
    safety_factor: list[float] | None
    # 1 where a vertex is nearer a held edge than the figures are read.
    near_held_edge: list[int]


class ResultFile(BaseModel):
    name: str
    url: str


class SolveResult(BaseModel):
    kind: Literal["solver_result"] = "solver_result"
    analysis: str
    subject: str
    solver: str
    solver_version: str
    mesher: str
    mesher_version: str
    material: MaterialUsed
    mesh: MeshUsed
    fixtures: list[Fixture]
    loads: list[Load]
    summary: Summary
    convergence: Convergence
    applied_force_n: list[float]
    reaction_force_n: list[float] | None
    warnings: list[str]
    surface: Surface
    solved_at: str
    duration_s: float
    files: list[ResultFile] = Field(default_factory=list)


class RunError(BaseModel):
    message: str
    detail: str = ""


class Run(BaseModel):
    id: str
    state: Literal["queued", "running", "succeeded", "failed", "cancelled"]
    stage: Literal["queued", "meshing", "solving", "checking", "reading"]
    elapsed_s: float
    error: RunError | None = None
    result: SolveResult | None = None
