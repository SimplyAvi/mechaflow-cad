"""Linear static analysis of one part: Gmsh meshes its exact geometry and CalculiX solves it.

The workspace sends the BREP of the part's solid with the faces its study names.
Nothing here estimates: a run either returns what CalculiX computed, with the
inputs and versions that produced it, or says why it could not. See
``docs/part-solver.md``.
"""
