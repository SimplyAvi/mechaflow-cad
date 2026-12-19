/* One part's drawing: its settings, its dimensions and the sheet they make. */
import type { AuthoringUnit } from '../types';
import materials from '../../schema/materials.json';
import type { DrawingSetup, ManufacturingSetup, PartDocument, SheetSize } from '../precision/documents';
import { processes } from '../precision/processRules';
import { planDimensions, type DimensionPlan } from './dimensions';
import type { DrawingGeometry } from './geometry';
import { layoutSheet, type TitleBlock } from './layout';
import { fabricationLabel, labelValues, termOf } from '../fabrication/label';
import { unwritable } from './pdf';
import type { Sheet } from './sheet';
import { WORN_NOTE } from '../measure/worn';

// A part with no process is assumed to be neither machined nor anything else.
const machined = (setup: ManufacturingSetup | undefined) => setup?.process === 'cnc-milling' || setup?.process === 'sheet-metal';

/** What a part that has never been edited here is drawn with. ISO 2768 covers metal
 * removal and sheet metal, so a printed or molded part is given no class. */
export const defaultDrawing = (part: PartDocument): DrawingSetup => ({
  projection: 'first-angle', sheet: 'auto', generalTolerance: machined(part.manufacturing) ? 'm' : null,
  surfaceFinish: '', finish: '', heatTreatment: '',
  notes: machined(part.manufacturing) ? 'Remove burrs and break sharp edges.' : '',
  hidden: [], added: [], tolerances: [],
});
export const drawingOf = (part: PartDocument): DrawingSetup => part.drawing ?? defaultDrawing(part);

/** The name of the finish or heat treatment accepted for the part, as its label has it. */
export const acceptedNote = (part: PartDocument, aspect: 'finish' | 'heat-treatment'): string | undefined =>
  termOf(aspect, labelValues(part)[aspect])?.name;

export function titleOf(part: PartDocument, date: string): TitleBlock {
  const material = part.material ? materials.find(item => item.materialId === part.material!.materialId)?.name ?? part.material.name : 'Not chosen';
  const process = part.manufacturing ? processes[part.manufacturing.process].name : 'Not decided';
  const { finish, heatTreatment } = drawingOf(part);
  return {
    name: part.name, material, process, label: fabricationLabel(part).code, revision: part.revision, date,
    // What was typed on the drawing wins over the accepted choice.
    finish: finish.trim() || acceptedNote(part, 'finish') || '',
    heatTreatment: heatTreatment.trim() || acceptedNote(part, 'heat-treatment') || '',
  };
}

export interface Drawing { plan: DimensionPlan; sheet: Sheet & { size: SheetSize } }

/** The drawing of a part, dimensioned in `units`: the part's own unless the project shows another.
 * A `worn` part's sheet carries the clinician note. */
export function makeDrawing(part: PartDocument, geometry: DrawingGeometry, date: string, units: AuthoringUnit = part.units, worn = false): Drawing {
  const setup = drawingOf(part);
  const plan = planDimensions({ geometry, features: part.features, units, setup });
  const title = titleOf(part, date);
  const note = (text: string) => plan.findings.push({ kind: 'note', text });
  if (!part.material) note('No material is chosen, so the title block says so.');
  if (!part.manufacturing) note('The process is not decided, so no process notes or general tolerance are assumed. Set one under Process when it is.');
  if (setup.generalTolerance === null && !setup.tolerances.length) note('No tolerance is stated. Choose a general tolerance class, or put one on the dimensions that matter.');
  const strange = unwritable([part.name, setup.finish, setup.heatTreatment, setup.surfaceFinish, setup.notes, ...setup.tolerances.map(item => item.text)]);
  if (strange.length) note(`The PDF cannot write ${strange.join(' ')}; ${strange.length === 1 ? 'it shows' : 'they show'} as question marks there.`);
  const onSheet = worn ? { ...setup, notes: [WORN_NOTE, setup.notes].filter(Boolean).join('\n') } : setup;
  return { plan, sheet: layoutSheet({ geometry, plan, units, setup: onSheet, title }) };
}
