/* Every plant the app can simulate, as links in the plant screen's header: the open one marked, each other one a
 * click away at its own address. */
import { plantHref } from '../../precision/route';
import type { PlantDefinition } from '../sim';

export function PlantPicker({ plants, open }: { plants: readonly PlantDefinition[]; open: string }) {
  return <nav className="plant-picker" aria-label="Plants">
    {plants.map(plant => <a key={plant.id} href={plantHref(window.location, plant.id)} aria-current={plant.id === open ? 'page' : undefined}>{plant.name}</a>)}
  </nav>;
}
