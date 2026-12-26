/* Every plant MechaFlow can simulate, by id, as the plant view lists them. A plant adds itself here. */
import type { PlantDefinition } from '../sim';
import { carPlant } from './car';

export const plants: readonly PlantDefinition[] = [carPlant];

export const plantById = (id: string | null | undefined): PlantDefinition | undefined => plants.find(plant => plant.id === id);
