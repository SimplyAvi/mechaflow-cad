/* The plant that builds MechaFlow's car. This first step holds its press shop and body shop; its paint shop, engine
 * line and final assembly join as the car's parts list lands (docs/plant-simulation.md#car-plant). */
import type { PersonDef, PlantDefinition } from '../../sim';
import { areas, buffers, sources, stations } from './bodyShop';

const people: PersonDef[] = [
  { id: 'luis', name: 'Luis Romero', role: 'operator', areas: ['press'] },
  { id: 'maya', name: 'Maya Chen', role: 'operator', areas: ['body'] },
  { id: 'priya', name: 'Priya Nair', role: 'team-leader' },
  { id: 'sam', name: 'Sam Ortiz', role: 'maintenance' },
  { id: 'grace', name: 'Grace Kim', role: 'maintenance' },
  { id: 'tomas', name: 'Tomás Silva', role: 'quality' },
  { id: 'dana', name: 'Dana Brooks', role: 'supervisor' },
  { id: 'ken', name: 'Ken Ito', role: 'engineer' },
  { id: 'alex', name: 'Alex Morgan', role: 'admin' },
];

export const carPlant: PlantDefinition = {
  id: 'car',
  name: 'Car plant',
  summary: 'Builds the car\'s steel body: presses its panels, welds them into one body with robots, and measures every body before it goes to paint.',
  product: { name: 'Car body', unit: 'body', units: 'bodies', measure: 'count' },
  taktSeconds: 60,
  // The closures cell's 57 s is the slowest cycle on the line.
  idealCycleSeconds: 57,
  shiftSeconds: 8 * 3600,
  shiftStart: { hour: 6, minute: 0 },
  areas,
  buffers,
  sources,
  stations,
  sinks: ['to-paint'],
  people,
  // The training run: a framing clamp gives out twelve minutes in, so the first thing a new person sees is a repair.
  scenario: [{ at: 12 * 60, station: 'framing', equipment: 'gate', mode: 'clamp-cylinder' }],
};
