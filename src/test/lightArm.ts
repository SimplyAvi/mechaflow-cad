// The arm of the 5 kg arm study (its appendix), built the way a person would draw it, for the tests of winding a cable: a 316 mm upper
// arm and a 341 mm forearm level at 1.4 m, an HMPE cable from a 50 mm drum over a 40 mm hinge pulley, the shoulder, and the elbow pulley
// to an anchor on the forearm. Masses are the study's: upper arm 196 g, elbow 125 g, forearm 60 g and 112 g either side of the anchor, hand 135 g.
import { itemById } from '../library/catalog';
import { newAssembly } from '../precision/documents';
import { addBox, addCable, addLink, addPoint, ropeOf, updateCable, updateFitting, updatePoint, updateStandIn, windBy } from '../layout/edit';
import { layoutOf } from '../layout/geometry';

/** The study's arm. `over` is the side of the shoulder pulley the cable passes, `wound` whether the elbow motor winds it. */
export function lightArm({ over = true, wound = true, elbowOver = false }: { over?: boolean; wound?: boolean; elbowOver?: boolean } = {}) {
  const upper = addLink(newAssembly('Light arm'), { atMm: [0, 0, 1400] }, { atMm: [316, 0, 1400] });
  const shoulder = layoutOf(upper.assembly).points[0]!.id, elbow = upper.toId;
  const lower = addLink(updateStandIn(upper.assembly, upper.standInId, { massKg: 0.196 }), { pointId: elbow }, { atMm: [436, 0, 1400] });
  const hand = addLink(updateStandIn(lower.assembly, lower.standInId, { massKg: 0.060 }), { pointId: lower.toId }, { atMm: [657, 0, 1400] });
  let a = updatePoint(updatePoint(updatePoint(updateStandIn(hand.assembly, hand.standInId, { massKg: 0.112 }), lower.toId, { joint: null, name: 'Cable anchor' }), shoulder, { name: 'Shoulder' }), elbow, { name: 'Elbow' });
  const joint = addBox(a, { pointId: elbow }, [2, 2, 2]);
  const gripped = addBox(updateStandIn(joint.assembly, joint.standInId, { massKg: 0.125 }), { pointId: hand.toId }, [2, 2, 2]);
  const drum = addPoint(updateStandIn(gripped.assembly, gripped.standInId, { massKg: 0.135 }), [-200, 0, 1150], { fixed: true, name: 'Drum' });
  const hinge = addPoint(drum.assembly, [-120, 0, 1430], { fixed: true, name: 'Hinge pulley' });
  const cable = addCable(hinge.assembly, [drum.pointId, hinge.pointId, shoulder, elbow, lower.toId], 861);
  const id = cable.cableId;
  a = updateCable(cable.assembly, id, { name: 'Elbow cable', rope: ropeOf(itemById('cable-amsteel-blue-1-8')!) });
  a = updateFitting(a, id, hinge.pointId, { diameterMm: 40 });
  a = updateFitting(a, id, shoulder, { diameterMm: 100, otherSide: over });
  a = updateFitting(a, id, elbow, { diameterMm: 100, ...elbowOver && { otherSide: true } });
  if (wound) a = updateCable(a, id, { drive: windBy(elbow, 50) });
  return { assembly: a, shoulder, elbow, cableId: id, drum: drum.pointId };
}
