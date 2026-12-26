/* The plant that builds MechaFlow's MF-1 car, from steel coil, aluminium and iron melt and bought parts to a car
 * driven off the end of the line. Each shop is its own file; the research behind its figures is in
 * docs/plant-simulation.md#car-plant. */
import type { AreaDef, BufferDef, PersonDef, PlantDefinition, SourceDef, StationDef } from '../../sim';
import * as assembly from './assembly';
import * as body from './body';
import * as components from './components';
import * as endOfLine from './endOfLine';
import * as foundry from './foundry';
import * as machining from './machining';
import * as paint from './paint';
import * as powertrain from './powertrain';
import * as press from './press';
import { parts } from './routes';

interface Shop { areas: AreaDef[]; buffers: BufferDef[]; sources: SourceDef[]; stations: StationDef[] }

// In the order the floor map sets them out: the body's shops, then the powertrain's, then the modules and the line
// that builds the car.
const shops: Shop[] = [press, body, paint, foundry, machining, powertrain, components, assembly, endOfLine];

const people: PersonDef[] = [
  { id: 'luis', name: 'Luis Romero', role: 'operator', areas: ['press'] },
  { id: 'maya', name: 'Maya Chen', role: 'operator', areas: ['body'] },
  { id: 'nadia', name: 'Nadia Haddad', role: 'operator', areas: ['paint'] },
  { id: 'omar', name: 'Omar Reyes', role: 'operator', areas: ['foundry', 'machining'] },
  { id: 'ana', name: 'Ana Kowalski', role: 'operator', areas: ['powertrain', 'modules'] },
  { id: 'jamal', name: 'Jamal Okafor', role: 'operator', areas: ['assembly'] },
  { id: 'lena', name: 'Lena Fischer', role: 'operator', areas: ['eol'] },
  { id: 'priya', name: 'Priya Nair', role: 'team-leader' },
  { id: 'sam', name: 'Sam Ortiz', role: 'maintenance' },
  { id: 'grace', name: 'Grace Kim', role: 'maintenance' },
  { id: 'ravi', name: 'Ravi Menon', role: 'maintenance' },
  { id: 'eva', name: 'Eva Lindqvist', role: 'maintenance' },
  { id: 'tomas', name: 'Tomás Silva', role: 'quality' },
  { id: 'hana', name: 'Hana Sato', role: 'quality' },
  { id: 'dana', name: 'Dana Brooks', role: 'supervisor' },
  { id: 'ken', name: 'Ken Ito', role: 'engineer' },
  { id: 'alex', name: 'Alex Morgan', role: 'admin' },
];

export const carPlant: PlantDefinition = {
  id: 'car',
  name: 'Car plant',
  summary: 'Builds the MF-1 car: presses and welds its body, paints it, casts, machines and assembles its engine and gearbox, and builds it into a car that is tested and driven to the yard.',
  product: { name: 'Car', unit: 'car', units: 'cars', measure: 'count' },
  taktSeconds: 60,
  // The closures cell and the final inspection, at 57 s, have the slowest cycles on the line.
  idealCycleSeconds: 57,
  shiftSeconds: 8 * 3600,
  shiftStart: { hour: 6, minute: 0 },
  areas: shops.flatMap(shop => shop.areas),
  buffers: shops.flatMap(shop => shop.buffers),
  sources: shops.flatMap(shop => shop.sources),
  stations: shops.flatMap(shop => shop.stations),
  sinks: ['yard'],
  people,
  parts,
  // The training run: a framing clamp gives out twelve minutes in, so the first thing a new person sees is a repair.
  scenario: [{ at: 12 * 60, station: 'framing', equipment: 'gate', mode: 'clamp-cylinder' }],
};
