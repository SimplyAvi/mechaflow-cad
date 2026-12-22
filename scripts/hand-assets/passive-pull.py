"""Reads how hard a relaxed MyoHand's wrist pulls its fingers, for src/measure/hand/myoPull.json.

  python3 scripts/hand-assets/passive-pull.py <myo_sim checkout at the commit in myoHand.json> > src/measure/hand/myoPull.json

Needs `pip install mujoco numpy`. Builds the myohand_r model with myo_sim's own composer, gravity off, every muscle
at zero activation, and for each wrist angle reads two things:
  torqueNm: the torque the muscles' passive tension puts on each finger's knuckle (mcp) and middle (pip) joint with the
            finger held straight, less the same at a level wrist, N·m, positive toward the palm;
  curlDeg:  how far those joints settle toward the palm when the finger is let go, less the same at a level wrist.
MyoHand counts wrist flexion positive; the file's angle is the app's, positive raising the wrist, so it is the negative.
"""
import json
import sys

import mujoco
import numpy as np

sys.path.insert(0, sys.argv[1])
from myo_sim.build import compose  # noqa: E402

FINGERS = {'index': 2, 'middle': 3, 'ring': 4, 'little': 5}
ANGLES = list(range(-45, 46, 5))
SETTLE_STEPS = 80000

model = compose.build_spec('myohand_r').compile()
model.opt.gravity[:] = 0
wrist = model.joint('flexion_r')
joint = lambda name: model.joint(name)
qpos = lambda name: model.jnt_qposadr[joint(name).id]
dof = lambda name: model.jnt_dofadr[joint(name).id]
names = {f: (f'mcp{n}_flexion_r', f'pm{n}_flexion_r') for f, n in FINGERS.items()}


def torque(app_deg):
    data = mujoco.MjData(model)
    data.ctrl[:] = 0
    data.qpos[qpos('flexion_r')] = -np.radians(app_deg)
    mujoco.mj_forward(model, data)
    return {f: [float(data.qfrc_actuator[dof(n)] + data.qfrc_passive[dof(n)]) for n in pair] for f, pair in names.items()}


def curl(app_deg):
    data = mujoco.MjData(model)
    data.ctrl[:] = 0
    for _ in range(SETTLE_STEPS):
        data.qpos[qpos('flexion_r')] = -np.radians(app_deg)
        data.qvel[dof('flexion_r')] = 0
        mujoco.mj_step(model, data)
    return {f: [float(np.degrees(data.qpos[qpos(n)])) for n in pair] for f, pair in names.items()}


level_t, level_c = torque(0), curl(0)
rows = []
for deg in ANGLES:
    t, c = torque(deg), curl(deg)
    rows.append({'wristDeg': deg, **{f: {
        'torqueNm': [round(t[f][i] - level_t[f][i], 5) for i in range(2)],
        'curlDeg': [round(c[f][i] - level_c[f][i], 2) for i in range(2)],
    } for f in FINGERS}})
json.dump({'source': 'MyoHub/myo_sim myohand_r, muscles relaxed, gravity off', 'mujoco': mujoco.__version__, 'rows': rows}, sys.stdout, indent=1)
