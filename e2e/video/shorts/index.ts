/* The short videos this repository films, by slug (the names in e2e/video/series.json). */
import type { Actions } from '../film';
import { armEveryday } from './arm-everyday';
import { armStandard } from './arm-standard';
import { carLabDrag } from './car-lab-drag';
import { carLabDrive } from './car-lab-drive';
import { carLabEngine } from './car-lab-engine';
import { carLabFuel } from './car-lab-fuel';
import { carLabParts } from './car-lab-parts';
import { carLabService } from './car-lab-service';
import { carPlantCells } from './car-plant-cells';
import { carPlantDrillHandover } from './car-plant-drill-handover';
import { carPlantFault } from './car-plant-fault';
import { carPlantShops } from './car-plant-shops';
import { carPlantWearJam } from './car-plant-wear-jam';
import { handAssist } from './hand-assist';
import { handReadout } from './hand-readout';
import { hipsAssist } from './hips-assist';
import { hollowLinks } from './hollow-links';
import { soapMachines } from './soap-machines';
import { soapMaintenance } from './soap-maintenance';
import { soapOverview } from './soap-overview';
import { soapPeople } from './soap-people';

export const shorts: Record<string, Actions> = {
  'hollow-links': hollowLinks, 'hand-assist': handAssist, 'hand-readout': handReadout, 'arm-standard': armStandard, 'arm-everyday': armEveryday,
  'hips-assist': hipsAssist,
  'car-plant-shops': carPlantShops, 'car-plant-cells': carPlantCells, 'car-plant-fault': carPlantFault, 'car-plant-wear-jam': carPlantWearJam,
  'car-plant-drill-handover': carPlantDrillHandover,
  'soap-machines': soapMachines, 'soap-maintenance': soapMaintenance, 'soap-people': soapPeople, 'soap-overview': soapOverview,
  'car-lab-parts': carLabParts, 'car-lab-engine': carLabEngine, 'car-lab-drag': carLabDrag, 'car-lab-fuel': carLabFuel,
  'car-lab-drive': carLabDrive, 'car-lab-service': carLabService,
};

/** Which shorts to film: all of them, or the comma-separated slugs in VIDEO_SHORTS. */
export const wantedShorts = (requested = process.env.VIDEO_SHORTS): string[] => {
  if (!requested) return Object.keys(shorts);
  const names = requested.split(',').map((name) => name.trim());
  const unknown = names.filter((name) => !(name in shorts));
  if (unknown.length) throw new Error(`VIDEO_SHORTS names no short called ${unknown.join(', ')}. The shorts are ${Object.keys(shorts).join(', ')}.`);
  return Object.keys(shorts).filter((name) => names.includes(name));
};
