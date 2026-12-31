import type { Journey } from '../gate/types';
import * as shared from './shared';

/** A new design starts by saying who it is for. Both answers need nothing another journey built. */
export const bodyStart: Journey = {
  id: 'body-start',
  title: 'A new design for a person, picked on the body outline, and for standard robotics',
  steps: [shared.personStart('body-start'), shared.legChecks('body-start'), shared.roboticsStart('body-start')],
};
