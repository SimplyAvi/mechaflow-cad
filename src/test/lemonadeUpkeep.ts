/* The lemonade plant with what keeps it running: a transfer pump whose bearing wears fast enough to pass its warning,
 * its alarm and its limit inside one shift, a filling valve whose repair takes a seal from a store that holds one and
 * whose nozzle clogs so its fill rate falls,
 * a label that jams, planned work that falls due by cycles and by running hours, alarm rules, the three repair
 * checks, and a voltage dip that trips the filling line. For tests of the plant layer's upkeep. */
import { createSimulation, type PlantDefinition, type RoleId, type Simulation, type Basis } from '../plant/sim';
import { lemonade } from './lemonadePlant';

const estimate = (text: string): Basis => ({ text, estimate: true });

/** Vibration severity zones for a pump of this size on a rigid base, after ISO 10816-3: satisfactory up to 4.5 mm/s,
 * unsatisfactory from 7.1; the trip is the pump maker's. The rise is set so the bearing fails inside a shift. */
export const PUMP_VIBRATION = { start: 2.8, warn: 4.5, alarm: 5.6, limit: 8.9, risePerHour: 6 } as const;

/** A reading that falls toward trouble: the filling valve's rate against a new one. */
export const FILL_RATE = { start: 100, warn: 90, alarm: 80, limit: 70, falls: true } as const;

export function lemonadeUpkeep(): PlantDefinition {
  const plant = lemonade();
  return {
    ...plant,
    id: 'drinks-upkeep-sample',
    stations: plant.stations.map(station => {
      if (station.id === 'transfer') {
        return {
          ...station,
          equipment: [{
            ...station.equipment[0],
            signals: [{
              id: 'vibration', name: 'Bearing vibration', unit: 'mm/s', ...PUMP_VIBRATION, risePerCycle: 0,
              basis: estimate('Limits after ISO 10816-3 zones for a pump on a rigid base; the rise is an estimate for a bearing at the end of its life.'),
            }],
            failureModes: [{
              id: 'bearing', name: 'Bearing worn out', cause: 'wear' as const, signal: 'vibration', effect: 'stop' as const, priority: 'high' as const,
              code: 'VIB', finding: 'The drive-end bearing has play and its grease is dark.',
              repair: { minutes: 40, by: 'maintenance' as const, steps: ['Change both bearings and the lip seals'], lockout: true, part: 'bearing-kit', resets: ['vibration'] },
            }],
          }],
        };
      }
      if (station.id === 'filler') {
        const valve = station.equipment[0];
        return {
          ...station,
          equipment: [{
            ...valve,
            signals: [{
              id: 'flow', name: 'Fill rate', unit: '% of new', ...FILL_RATE, risePerCycle: 1,
              basis: estimate('A nozzle that clogs fills slower; the fall of a point a drum is set so it shows inside a shift.'),
            }],
            failureModes: [...valve.failureModes.map(mode => ({
              ...mode, code: 'STU', finding: 'The valve seal has swollen and holds the stem.',
              repair: { ...mode.repair, part: 'valve-seal' },
            })), {
              id: 'clogged', name: 'Nozzle clogged', cause: 'wear' as const, signal: 'flow', effect: 'defects' as const, defectRate: 0.2, defect: 'Underfilled drum', priority: 'medium' as const,
              repair: { minutes: 15, by: 'maintenance' as const, steps: ['Strip and clean the nozzle'], lockout: true, resets: ['flow'], kind: 'cleaning' as const },
            }],
            tasks: [{
              id: 'seals', name: 'Change the valve seals', every: { cycles: 20 }, minutes: 10, steps: ['Change the stem seal and the seat seal'], lockout: true, part: 'valve-seal',
              basis: estimate('A short interval for the test; a filling valve seal lasts about 2,000 running hours.'),
            }],
          }],
        };
      }
      if (station.id === 'labeller') {
        const head = station.equipment[0];
        return {
          ...station,
          equipment: [{
            ...head,
            failureModes: [...head.failureModes, {
              id: 'label-jam', name: 'Label web jammed', cause: 'jam' as const, mtbfHours: 100000, effect: 'stop' as const, priority: 'low' as const,
              repair: { minutes: 2, by: 'operator' as const, steps: ['Rethread the label web'], lockout: false },
            }],
            tasks: [{
              id: 'sensor', name: 'Check the label sensor', kind: 'calibration' as const, every: { hours: 500 }, done: { hours: 499.9 }, minutes: 5,
              steps: ['Clean the gap sensor and teach it the label'], lockout: false,
              basis: estimate('Every 500 running hours, as a labeller maker asks; last done 499.9 hours ago.'),
            }],
          }],
        };
      }
      return station;
    }),
    spares: [
      { id: 'valve-seal', name: 'Valve seal kit', stock: 1, reorderAt: 1, orderQuantity: 2, leadMinutes: 30 },
      { id: 'bearing-kit', name: 'Pump bearing kit', stock: 1, reorderAt: 0, orderQuantity: 1, leadMinutes: 240 },
    ],
    alarmRules: {
      floodCount: 10, floodSeconds: 600, floodEndCount: 5, shelveMaxMinutes: 60, neverShelve: ['critical', 'high'],
      basis: { text: 'ISA-18.2 calls more than 10 alarms in 10 minutes for one operator a flood.', estimate: true },
    },
    repairChecks: { zeroEnergy: true, findCause: true, signOff: true },
    disturbances: [{
      id: 'dip', name: 'Voltage dip', everyHours: 100000, stations: ['filler', 'labeller'], priority: 'low',
      says: 'its drive tripped on undervoltage', basis: estimate('Rare enough never to happen by chance in a test.'),
    }],
  };
}

/** A shift of the upkeep plant in which the simulation plays only these roles. */
export const upkeepShift = (simulated: RoleId[] = ['quality']): Simulation => createSimulation(lemonadeUpkeep(), { seed: 3, simulated });
