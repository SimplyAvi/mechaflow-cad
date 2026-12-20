import type { Journey } from '../gate/types';
import * as shared from './shared';

/** Measuring a limb starts from a design of its own, so it needs nothing another journey built. */
export const forearm: Journey = {
  id: 'forearm',
  title: 'A forearm measured for something worn',
  steps: [shared.measureArm('forearm'), shared.measurePhotos('forearm'), shared.measureLive('forearm'), shared.forearmCuff('forearm')],
};

/** The demo with no arm to hand. Its photos are drawn and then taken live at the pace of a person reading, so it has a clock of its own. */
export const forearmSample: Journey = {
  id: 'forearm-sample',
  title: 'A sample forearm tried from its photos to its cuff',
  steps: [shared.sampleArm('forearm')],
};
