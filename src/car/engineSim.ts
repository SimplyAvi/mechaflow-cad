/* The engine's working cycle, simulated: one cylinder followed through its four strokes, a degree of crank at a time,
 * until one cycle repeats the one before. Torque, power, fuel flow and efficiency are read from that cycle, so they
 * follow from the design figures and can never be typed in beside them.
 *
 * The cylinder is one well-mixed zone (pressure and temperature the same throughout). Gas flows through the valves
 * as through an orifice, burns along a Wiebe curve, loses heat to the walls by Woschni's correlation, and the spark is
 * held back from best timing until the end gas no longer autoignites. What each constant is and where it comes from
 * is in docs/car-figures.md, "Engine model coefficients"; what the model leaves out is in docs/car.md. */

import type { EngineSpec } from './design';

/** What the model takes from outside the design. */
export interface CycleModel {
  /** Ratio of specific heats of the cylinder gas at 300 K, and how much it falls for each kelvin above it. */
  gammaAt300K: number;
  gammaFallPerK: number;
  /** Gas constant of air, also used for burned gas, in J/(kg·K). */
  airGasConstant: number;
  /** Molar mass of the fuel as vapor, in g/mol: it sets how much air the fuel displaces. */
  fuelVaporMolarMass: number;
  /** The standard test atmosphere: dry air pressure in pascals and temperature in kelvin. */
  ambientPa: number;
  ambientK: number;
  /** Temperature of the mixture as it reaches the intake valve, in kelvin. */
  portChargeK: number;
  /** Pressure lost before the manifold and after the exhaust port, in pascals, at `lossFlowKgS` through the engine.
   * Both grow with the square of the flow. */
  intakeLossPa: number;
  exhaustLossPa: number;
  lossFlowKgS: number;
  /** Mean temperature of the cylinder walls, in kelvin. */
  wallK: number;
  /** Flow through a valve as a share of the flow through its curtain area, π × head diameter × lift. */
  dischargeCoefficient: number;
  /** Wiebe curve: burned share = 1 − exp(−efficiency × (angle since spark / duration)^(shape + 1)). */
  wiebeEfficiency: number;
  wiebeShape: number;
  burnDurationDeg: number;
  /** Share of the fuel's heating value released in the cylinder. */
  combustionEfficiency: number;
  /** Friction mean effective pressure, in bar: constant + perPeakBar × peak pressure in bar + perPistonSpeed × mean piston speed in m/s. */
  friction: { constantBar: number; perPeakBar: number; perPistonSpeed: number };
  /** Octane number of the fuel in the ignition delay correlation. */
  octane: number;
  /** Multiplies the correlation's ignition delay. */
  knockDelayFactor: number;
  /** Crank angle of one step, in degrees. */
  stepDeg: number;
}

const GAS_CONSTANT = 8314.46;
const AIR_MOLAR_MASS = 28.97;
const ATMOSPHERE_PA = 101325;
const RAD = Math.PI / 180;

export interface OperatingPoint {
  rpm: number;
  /** Absolute pressure in the intake manifold, in pascals. Left out, the throttle is wide open. */
  manifoldPa?: number;
  /** Where the cam phasers stand. Left out, where the controller's schedule puts them at this speed. */
  intakeAdvanceDeg?: number;
  exhaustRetardDeg?: number;
  /** Spark, in degrees after top center of the compression stroke, so a spark before it is negative.
   * Left out, the timing that gives the most work, held back as far as the knock limit asks. */
  sparkDeg?: number;
}

/** One cylinder through one cycle, a row per step. Angles run from −360° (top center, intake stroke starting) to 360°. */
export interface CycleTrace {
  crankDeg: number[];
  volumeM3: number[];
  pressurePa: number[];
  temperatureK: number[];
}

/** Where the fuel's energy went over one cycle, in joules for the whole engine. The six shares add up to `fuelJ` as closely
 * as the cycle balances its energy (`energyResidual`). */
export interface EnergyShares {
  fuelJ: number;
  crankshaftJ: number;
  frictionJ: number;
  pumpingJ: number;
  coolantJ: number;
  exhaustJ: number;
  unburnedJ: number;
}

export interface CycleResult {
  rpm: number;
  manifoldPa: number;
  intakeAdvanceDeg: number;
  exhaustRetardDeg: number;
  torqueNm: number;
  powerKw: number;
  /** Mean effective pressures, in bar: brake, gross indicated (compression and expansion strokes), pumping and friction. */
  bmepBar: number;
  imepBar: number;
  pmepBar: number;
  fmepBar: number;
  /** Air trapped per cycle over the air that fills the displacement at the test atmosphere. */
  volumetricEfficiency: number;
  /** Share of the trapped charge that is burned gas left from the cycle before. */
  residualShare: number;
  peakPressureBar: number;
  /** Degrees after top center. */
  peakPressureDeg: number;
  peakTemperatureK: number;
  exhaustTemperatureK: number;
  fuelKgS: number;
  /** Fuel per unit of work at the crankshaft, in g/kWh. Infinite where the engine gives no work. */
  bsfcGKwh: number;
  /** Work at the crankshaft over the fuel's heating value. */
  brakeEfficiency: number;
  /** Degrees after top center, so negative is before it. */
  sparkDeg: number;
  /** The spark that would give the most work, were knock no limit. */
  bestSparkDeg: number;
  knockLimited: boolean;
  /** Share of the end gas's ignition delay used up by the time the burn's pressure peaked. At 1 or more the end gas
   * autoignites before the flame reaches it, which is knock. */
  knockCount: number;
  energy: EnergyShares;
  /** How far the cycle is from balancing its energy, as a share of the fuel's: heat released against work, wall heat and exhaust. */
  energyResidual: number;
  /** Cycles run before one repeated the one before. */
  cycles: number;
  trace: CycleTrace | null;
}

/** Internal energy and temperature of a gas whose ratio of specific heats falls in a straight line with temperature.
 * With γ − 1 = a − bT, the energy over the gas constant is ∫dT/(γ − 1) = ln(a / (a − bT)) / b, which inverts in closed form,
 * so no step has to iterate for its temperature. */
function gas(model: CycleModel) {
  const b = model.gammaFallPerK;
  const a = model.gammaAt300K - 1 + b * 300;
  const energy = (T: number): number => Math.log(a / (a - b * T)) / b;
  return {
    gamma: (T: number): number => 1 + a - b * T,
    energy,
    temperature: (energyOverR: number): number => a * (1 - Math.exp(-b * energyOverR)) / b,
    enthalpy: (T: number): number => energy(T) + T,
    temperatureAtEnthalpy(enthalpyOverR: number): number {
      let T = 600;
      for (let k = 0; k < 8; k++) T -= (energy(T) + T - enthalpyOverR) / (1 / (a - b * T) + 1);
      return T;
    },
  };
}

/** Mass flow through a square meter of opening from gas at `upPa` and `upK` to `downPa`, in kg/(s·m²): isentropic,
 * choked below the critical pressure ratio. Above a ratio of 0.98 it falls in a straight line to zero, because the
 * exact curve is vertical there and a step would overshoot. */
function massFlux(upPa: number, upK: number, gasConstant: number, gamma: number, downPa: number): number {
  let ratio = downPa / upPa;
  let scale = 1;
  if (ratio > 0.98) { scale = (1 - ratio) / 0.02; ratio = 0.98; }
  const critical = (2 / (gamma + 1)) ** (gamma / (gamma - 1));
  if (ratio < critical) ratio = critical;
  return scale * upPa / Math.sqrt(gasConstant * upK) * Math.sqrt(2 * gamma / (gamma - 1) * (ratio ** (2 / gamma) - ratio ** ((gamma + 1) / gamma)));
}

/** Where a gap that rises from below zero at `low` to above it at `high` crosses zero, by false position. It stops once
 * the two ends are `within` apart or the gap is `small`. */
function crossing(gap: (at: number) => number, low: number, high: number, within: number, small: number): number {
  let gapLow = gap(low), gapHigh = gap(high);
  // Both ends at one place leave no line to follow between them.
  if (gapHigh === gapLow) return low;
  for (let k = 0, side = 0; k < 60 && high - low > within; k++) {
    const next = (low * gapHigh - high * gapLow) / (gapHigh - gapLow);
    const gapNext = gap(next);
    // Illinois: halve the stuck end's weight, so neither end stays put.
    if (gapNext > 0) { high = next; gapHigh = gapNext; if (side === 1) gapLow /= 2; side = 1; }
    else { low = next; gapLow = gapNext; if (side === -1) gapHigh /= 2; side = -1; }
    if (Math.abs(gapNext) < small) break;
  }
  return (low * gapHigh - high * gapLow) / (gapHigh - gapLow);
}

const wrap = (deg: number): number => ((deg % 720) + 720) % 720;

/** Valve lift over its opening as a share of full lift: it rises and falls as sin², so the valve starts and lands at rest. */
const liftShare = (opened: number): number => (opened <= 0 || opened >= 1 ? 0 : Math.sin(Math.PI * opened) ** 2);

interface Tally {
  work: number;
  grossWork: number;
  wallHeat: number;
  exhaustEnthalpy: number;
  exhaustMass: number;
  freshIn: number;
  peakPa: number;
  peakDeg: number;
  peakK: number;
  /** Share of the end gas's ignition delay used up so far, the pressure a step earlier once the spark has fired, and
   * how much of the delay was used up when the burn's pressure peaked. */
  delayUsed: number;
  firedPa: number;
  knock: number;
  freshTrapped: number;
  massTrapped: number;
}

export function simulateCycle(engine: EngineSpec, point: OperatingPoint, model: CycleModel = cycleModel, options: { trace?: boolean } = {}): CycleResult {
  const { rpm } = point;
  if (!(rpm > 0)) throw Error('The engine speed must be above zero.');
  const schedule = phasing(engine, rpm);
  const intakeAdvanceDeg = point.intakeAdvanceDeg ?? schedule.intakeAdvanceDeg;
  const exhaustRetardDeg = point.exhaustRetardDeg ?? schedule.exhaustRetardDeg;
  const range = engine.camPhasingDeg;
  if (!(intakeAdvanceDeg >= 0 && intakeAdvanceDeg <= range.intakeAdvance)) throw Error(`The intake cam advances 0 to ${range.intakeAdvance} degrees.`);
  if (!(exhaustRetardDeg >= 0 && exhaustRetardDeg <= range.exhaustRetard)) throw Error(`The exhaust cam retards 0 to ${range.exhaustRetard} degrees.`);

  const { gamma, energy, temperature, enthalpy, temperatureAtEnthalpy } = gas(model);
  const burnedR = model.airGasConstant;
  const airFuel = engine.fuel.stoichiometricAirFuel;
  // Fresh mixture: air and fuel vapor by their moles, so the fuel takes the room of its vapor, not of its mass in air.
  const freshR = GAS_CONSTANT * (airFuel / AIR_MOLAR_MASS + 1 / model.fuelVaporMolarMass) / (airFuel + 1);
  const gasConstant = (freshShare: number): number => burnedR + (freshR - burnedR) * freshShare;

  const bore = engine.boreMm / 1000, stroke = engine.strokeMm / 1000, rod = engine.connectingRodMm / 1000, crank = stroke / 2;
  const pistonArea = Math.PI / 4 * bore * bore;
  const swept = pistonArea * stroke, clearance = swept / (engine.compressionRatio - 1);
  /** How far the piston is below its top position. */
  const pistonDrop = (deg: number): number => rod + crank - (crank * Math.cos(deg * RAD) + Math.sqrt(rod * rod - (crank * Math.sin(deg * RAD)) ** 2));

  const step = model.stepDeg;
  const steps = Math.round(720 / step);
  const seconds = step / (6 * rpm);
  const pistonSpeed = 2 * stroke * rpm / 60;
  const heating = engine.fuel.lowerHeatingValueMjKg * 1e6;

  const timing = engine.valveTiming;
  const intakeOpens = -360 - timing.intakeOpensBeforeTdcDeg - intakeAdvanceDeg;
  const intakeDuration = timing.intakeOpensBeforeTdcDeg + 180 + timing.intakeClosesAfterBdcDeg;
  const exhaustOpens = 180 - timing.exhaustOpensBeforeBdcDeg + exhaustRetardDeg;
  const exhaustDuration = timing.exhaustOpensBeforeBdcDeg + 180 + timing.exhaustClosesAfterTdcDeg;
  const valves = engine.valvesPerCylinder / 2;
  const curtain = (headMm: number, liftMm: number): number => valves * model.dischargeCoefficient * Math.PI * headMm / 1000 * liftMm / 1000;
  const intakeFull = curtain(engine.intakeValveMm, engine.intakeLiftMm), exhaustFull = curtain(engine.exhaustValveMm, engine.exhaustLiftMm);

  const volume = new Float64Array(steps + 1), wallArea = new Float64Array(steps), intakeArea = new Float64Array(steps), exhaustArea = new Float64Array(steps);
  const closed = new Uint8Array(steps);
  for (let i = 0; i <= steps; i++) volume[i] = clearance + pistonArea * pistonDrop(-360 + i * step);
  let closes = -1;
  for (let i = 0; i < steps; i++) {
    const deg = -360 + i * step, mid = deg + step / 2;
    wallArea[i] = 2 * pistonArea + Math.PI * bore * (pistonDrop(deg) + clearance / pistonArea);
    intakeArea[i] = intakeFull * liftShare(wrap(mid - intakeOpens) / intakeDuration);
    exhaustArea[i] = exhaustFull * liftShare(wrap(mid - exhaustOpens) / exhaustDuration);
    closed[i] = intakeArea[i] === 0 && exhaustArea[i] === 0 && deg < 180 ? 1 : 0;
    if (closed[i] && closes < 0) closes = i;
  }
  if (closes < 0) throw Error('The valves never close together, so there is no compression stroke.');

  const runner = engine.intakeRunnerLengthMm > 0
    ? seconds * (Math.PI / 4 * (engine.intakeRunnerDiameterMm / 1000) ** 2) / (engine.intakeRunnerLengthMm / 1000) : 0;
  const portEnthalpy = enthalpy(model.portChargeK);
  const wiebe = (sinceSpark: number): number => (sinceSpark <= 0 ? 0 : 1 - Math.exp(-model.wiebeEfficiency * Math.min(sinceSpark, 1.6) ** (model.wiebeShape + 1)));
  const delayScale = model.knockDelayFactor * 17.68e-3 * (model.octane / 100) ** 3.402;

  // Half burned 8° after top center is the usual rule for best timing; the search below starts from it.
  const rule = 8 - model.burnDurationDeg * (Math.LN2 / model.wiebeEfficiency) ** (1 / (model.wiebeShape + 1));
  let spark = point.sparkDeg ?? rule;
  let bestSpark = spark;
  const wideOpen = point.manifoldPa === undefined;
  let manifoldPa = point.manifoldPa ?? model.ambientPa;
  let exhaustPa = model.ambientPa, exhaustK = 1000;

  // The cylinder's gas, the gas pushed back into the intake port, and the flow in the intake runner.
  let mass = exhaustPa * volume[0]! / (burnedR * 900), fresh = 0, internal = mass * burnedR * energy(900);
  let backMass = 0, backFresh = 0, backEnthalpy = 0, runnerFlow = 0;
  // From the valves closing: what is burning and the end gas ahead of the flame.
  let freshTrapped = 0, massTrapped = 0, fuelTrapped = 0, motoredPa = 0, endGasK = 0, flameTerm = 0;
  let trace: CycleTrace | null = null;

  const newTally = (): Tally => ({ work: 0, grossWork: 0, wallHeat: 0, exhaustEnthalpy: 0, exhaustMass: 0, freshIn: 0, peakPa: 0, peakDeg: 0, peakK: 0, delayUsed: 0, firedPa: 0, knock: 0, freshTrapped: 0, massTrapped: 0 });

  /** One step of crank angle. */
  const advance = (i: number, tally: Tally): void => {
    const deg = -360 + i * step;
    const V = volume[i]!, V2 = volume[i + 1]!;
    const R = gasConstant(fresh / mass), T = temperature(internal / (mass * R)), p = mass * R * T / V;
    const intake = intakeArea[i]!, exhaust = exhaustArea[i]!;
    if (i === closes) {
      freshTrapped = fresh; massTrapped = mass; fuelTrapped = fresh / (1 + airFuel); motoredPa = p; endGasK = T;
      flameTerm = 0.00324 * swept * T / (p * V);
      tally.freshTrapped = fresh; tally.massTrapped = mass;
    }
    let massIn = 0, enthalpyIn = 0, freshIn = 0;
    if (intake > 0) {
      // What waits at the valve is the gas pushed back earlier, then fresh mixture.
      const waiting = backMass > 1e-9;
      const upR = waiting ? gasConstant(backFresh / backMass) : freshR;
      const upK = waiting ? temperatureAtEnthalpy(backEnthalpy / (backMass * upR)) : model.portChargeK;
      const upGamma = gamma(upK), cylinderGamma = gamma(T);
      const flowAt = (portPa: number): number => (portPa >= p ? intake * massFlux(portPa, upK, upR, upGamma, p) : -intake * massFlux(p, T, R, cylinderGamma, portPa));
      let rate: number;
      if (runner > 0) {
        // The air in the runner has mass: it speeds up while the manifold pushes harder than the port and keeps coming
        // after the piston stops asking. Stepped implicitly: the flow at the end of the step is the old flow plus the
        // push, and also what the valve passes at the port pressure that makes the two agree.
        const gap = (portPa: number): number => flowAt(portPa) - runnerFlow - runner * (manifoldPa - portPa);
        rate = flowAt(crossing(gap, 0.2 * Math.min(p, manifoldPa), 3 * Math.max(p, manifoldPa), 1, 1e-9));
        runnerFlow = rate;
      } else rate = flowAt(manifoldPa);
      if (rate >= 0) {
        const flow = rate * seconds;
        const returned = Math.min(flow, backMass), drawn = flow - returned;
        if (returned > 0) {
          const share = returned / backMass;
          enthalpyIn += backEnthalpy * share; freshIn += backFresh * share;
          backEnthalpy -= backEnthalpy * share; backFresh -= backFresh * share; backMass -= returned;
        }
        enthalpyIn += drawn * freshR * portEnthalpy; freshIn += drawn; tally.freshIn += drawn;
        massIn += flow;
      } else {
        // No step empties more than a fifth of the cylinder, which keeps a whole degree a stable step at idle speed.
        const flow = Math.min(-rate * seconds, mass * 0.2);
        const carried = R * enthalpy(T) * flow, carriedFresh = fresh / mass * flow;
        backMass += flow; backEnthalpy += carried; backFresh += carriedFresh;
        massIn -= flow; enthalpyIn -= carried; freshIn -= carriedFresh;
      }
    } else runnerFlow = 0;
    if (exhaust > 0) {
      // Stepped implicitly, as the intake is: the gas that crosses the valve in a step is what the valve passes at the
      // pressure the cylinder ends that step at, once the gas has crossed and the piston has moved. Stepped from the
      // pressure before the step instead, a degree at idle speed carries the cylinder past the exhaust pressure and the
      // next brings it back: a sawtooth of up to 27 kPa below 2,000 rpm.
      const cylinderGamma = gamma(T), exhaustGamma = gamma(exhaustK);
      const untouched = p * (V / V2) ** cylinderGamma;
      const perOut = (cylinderGamma - 1) * R * enthalpy(T) / V2, perIn = (cylinderGamma - 1) * burnedR * enthalpy(exhaustK) / V2;
      const gap = (out: number): number => {
        const after = untouched - out * (out >= 0 ? perOut : perIn);
        const rate = after >= exhaustPa ? massFlux(after, T, R, cylinderGamma, exhaustPa) : -massFlux(exhaustPa, exhaustK, burnedR, exhaustGamma, after);
        return out - rate * exhaust * seconds;
      };
      // No gas crosses once the two pressures are level, so what crosses lies between nothing and what levels them.
      const level = (untouched - exhaustPa) / (untouched >= exhaustPa ? perOut : perIn);
      const out = crossing(gap, Math.min(0, level), Math.max(0, level), mass * 1e-9, mass * 1e-9);
      if (out >= 0) {
        const carried = R * enthalpy(T) * out;
        massIn -= out; enthalpyIn -= carried; freshIn -= fresh / mass * out;
        tally.exhaustEnthalpy += carried; tally.exhaustMass += out;
      } else {
        const carried = -out * burnedR * enthalpy(exhaustK);
        massIn -= out; enthalpyIn += carried;
        tally.exhaustEnthalpy -= carried; tally.exhaustMass += out;
      }
    }
    let released = 0, burned = 0;
    const burning = closed[i] === 1;
    if (burning) {
      const before = wiebe((deg - spark) / model.burnDurationDeg), after = wiebe((deg + step - spark) / model.burnDurationDeg);
      released = model.combustionEfficiency * fuelTrapped * heating * (after - before);
      burned = freshTrapped * (after - before);
      // Autoignition after the burn's own pressure peak finds too little end gas left to knock, so the count stops at
      // the last step the pressure was still rising after the spark. The highest pressure since the spark would not do:
      // with a spark after top center the burn's peak can stay under the pressure at the spark, and the count would
      // stop at the spark with the whole charge still unburned.
      if (deg >= spark) {
        if (tally.firedPa === 0 || p > tally.firedPa) tally.knock = tally.delayUsed;
        tally.firedPa = p;
      }
      tally.delayUsed += seconds / (delayScale * (p / ATMOSPHERE_PA) ** -1.7 * Math.exp(3800 / endGasK));
    }
    let gasSpeed = (burning ? 2.28 : 6.18) * pistonSpeed;
    if (burning && deg > spark) gasSpeed += flameTerm * Math.max(0, p - motoredPa);
    const wallHeat = 3.26 * bore ** -0.2 * (p / 1000) ** 0.8 * T ** -0.53 * gasSpeed ** 0.8 * wallArea[i]! * (T - model.wallK) * seconds;

    // The work of the step is taken at the mean of the pressure before it and a first estimate of the pressure after.
    const massAfter = mass + massIn, freshAfter = Math.max(0, fresh + freshIn - burned), RAfter = gasConstant(freshAfter / massAfter);
    const estimate = internal - p * (V2 - V) + released - wallHeat + enthalpyIn;
    const work = (p + massAfter * RAfter * temperature(estimate / (massAfter * RAfter)) / V2) / 2 * (V2 - V);
    internal += released - wallHeat + enthalpyIn - work; mass = massAfter; fresh = freshAfter;
    tally.work += work; tally.wallHeat += wallHeat;
    if (deg >= -180 && deg < 180) tally.grossWork += work;
    if (burning) {
      const pAfter = mass * RAfter * temperature(internal / (mass * RAfter)) / V2;
      // The end gas is squeezed by the flame without exchanging heat; a cylinder that never fired would follow pV^1.32.
      const endGamma = gamma(endGasK);
      endGasK *= (pAfter / p) ** ((endGamma - 1) / endGamma);
      motoredPa *= (V / V2) ** 1.32;
    }
    if (p > tally.peakPa) { tally.peakPa = p; tally.peakDeg = deg; }
    if (T > tally.peakK) tally.peakK = T;
    if (trace) { trace.crankDeg.push(deg); trace.volumeM3.push(V); trace.pressurePa.push(p); trace.temperatureK.push(T); }
  };

  /** From the valves closing to the exhaust opening with this spark, starting from the last full cycle's trapped charge. */
  let trapped = { mass, fresh, internal };
  const closedStroke = (sparkDeg: number): { work: number; knock: number } => {
    const kept = { mass, fresh, internal, spark, runnerFlow, freshTrapped, massTrapped, fuelTrapped, motoredPa, endGasK, flameTerm };
    ({ mass, fresh, internal } = trapped);
    spark = sparkDeg;
    const tally = newTally();
    for (let i = closes; i < steps && closed[i]; i++) advance(i, tally);
    ({ mass, fresh, internal, spark, runnerFlow, freshTrapped, massTrapped, fuelTrapped, motoredPa, endGasK, flameTerm } = kept);
    return { work: tally.work, knock: tally.knock };
  };
  /** The spark that gives the most work between `from` and `to`, by golden section. */
  const mostWork = (from: number, to: number): number => {
    const golden = (Math.sqrt(5) - 1) / 2;
    let low = from, high = to, a = high - golden * (high - low), b = low + golden * (high - low);
    let workA = closedStroke(a).work, workB = closedStroke(b).work;
    while (high - low > 0.5) {
      if (workA > workB) { high = b; b = a; workB = workA; a = high - golden * (high - low); workA = closedStroke(a).work; }
      else { low = a; a = b; workA = workB; b = low + golden * (high - low); workB = closedStroke(b).work; }
    }
    return (low + high) / 2;
  };
  /** Best timing, then held back until the end gas no longer autoignites. `near` narrows both searches round the last answer. */
  const tune = (near: boolean): void => {
    if (point.sparkDeg !== undefined) return;
    bestSpark = near ? mostWork(bestSpark - 4, bestSpark + 4) : mostWork(rule - 22, rule + 22);
    let early = bestSpark, late = bestSpark;
    if (closedStroke(bestSpark).knock >= 1) {
      early = near && spark - 4 > bestSpark && closedStroke(spark - 4).knock >= 1 ? spark - 4 : bestSpark;
      late = near && closedStroke(spark + 4).knock < 1 ? spark + 4 : bestSpark + 60;
      while (late - early > 0.25) {
        const middle = (early + late) / 2;
        if (closedStroke(middle).knock >= 1) early = middle; else late = middle;
      }
    }
    spark = late;
  };

  let tally = newTally();
  let cycles = 0;
  const cycle = (): void => {
    tally = newTally();
    for (let i = 0; i < steps; i++) {
      if (i === closes) trapped = { mass, fresh, internal };
      advance(i, tally);
    }
    cycles++;
    const flow = tally.freshIn * engine.cylinders * rpm / 120;
    const loss = (flow / model.lossFlowKgS) ** 2;
    exhaustPa = (exhaustPa + model.ambientPa + model.exhaustLossPa * loss) / 2;
    if (wideOpen) manifoldPa = (manifoldPa + model.ambientPa - model.intakeLossPa * loss) / 2;
    if (tally.exhaustMass > 0) exhaustK = temperatureAtEnthalpy(tally.exhaustEnthalpy / (tally.exhaustMass * burnedR));
  };
  // The gas exchange settles over a few cycles and the spark is tuned to the charge it leaves, each feeding the other:
  // a wide search once the charge is roughly right, then narrow ones until cycle and spark both stop moving.
  let last = { fresh: 0, work: 0, spark: NaN };
  for (let k = 0; k < 16; k++) {
    cycle();
    const settled = Math.abs(tally.freshTrapped - last.fresh) < 3e-4 * tally.freshTrapped && Math.abs(tally.work - last.work) < 5e-4 * Math.abs(tally.work) + 0.02;
    last = { fresh: tally.freshTrapped, work: tally.work, spark };
    if (k === 1) tune(false);
    else if (k > 1 && (settled || k % 2 === 1)) {
      tune(true);
      if (settled && Math.abs(spark - last.spark) < 0.3) break;
    }
  }
  if (options.trace) trace = { crankDeg: [], volumeM3: [], pressurePa: [], temperatureK: [] };
  cycle();

  const cylinders = engine.cylinders;
  const fuelPerCycle = tally.freshIn / (1 + airFuel);
  const imep = tally.grossWork / swept, pmep = (tally.grossWork - tally.work) / swept;
  const fmep = (model.friction.constantBar + model.friction.perPeakBar * tally.peakPa / 1e5 + model.friction.perPistonSpeed * pistonSpeed) * 1e5;
  const bmep = tally.work / swept - fmep;
  const torqueNm = bmep * swept * cylinders / (4 * Math.PI);
  const powerKw = torqueNm * rpm * 2 * Math.PI / 60 / 1000;
  const fuelKgS = fuelPerCycle * cylinders * rpm / 120;
  const fuelJ = fuelPerCycle * heating * cylinders;
  const enthalpyOut = tally.exhaustEnthalpy - tally.freshIn * freshR * portEnthalpy;
  const energyShares: EnergyShares = {
    fuelJ,
    crankshaftJ: bmep * swept * cylinders,
    frictionJ: fmep * swept * cylinders,
    pumpingJ: pmep * swept * cylinders,
    coolantJ: tally.wallHeat * cylinders,
    // What leaves by the exhaust, less the pumping work that was put into pushing it out.
    exhaustJ: (enthalpyOut - pmep * swept) * cylinders,
    unburnedJ: (1 - model.combustionEfficiency) * fuelJ,
  };
  return {
    rpm, manifoldPa, intakeAdvanceDeg, exhaustRetardDeg, torqueNm, powerKw,
    bmepBar: bmep / 1e5, imepBar: imep / 1e5, pmepBar: pmep / 1e5, fmepBar: fmep / 1e5,
    volumetricEfficiency: tally.freshIn * airFuel / (1 + airFuel) / (model.ambientPa / (model.airGasConstant * model.ambientK) * swept),
    residualShare: tally.massTrapped > 0 ? 1 - tally.freshTrapped / tally.massTrapped : 0,
    peakPressureBar: tally.peakPa / 1e5, peakPressureDeg: tally.peakDeg, peakTemperatureK: tally.peakK, exhaustTemperatureK: exhaustK,
    fuelKgS, bsfcGKwh: powerKw > 0 ? fuelKgS * 3.6e6 / powerKw : Infinity, brakeEfficiency: powerKw * 1000 / (fuelKgS * heating),
    sparkDeg: spark, bestSparkDeg: bestSpark, knockLimited: spark - bestSpark > 0.5, knockCount: tally.knock,
    energy: energyShares,
    energyResidual: (model.combustionEfficiency * fuelJ / cylinders - tally.work - tally.wallHeat - enthalpyOut) / (fuelJ / cylinders),
    cycles, trace,
  };
}

/** A figure that moves in straight lines between the speeds it is given at, and holds its end values beyond them. */
function between(points: ReadonlyArray<readonly [rpm: number, value: number]>, rpm: number): number {
  const after = points.findIndex(([at]) => at >= rpm);
  if (after === 0) return points[0]![1];
  if (after < 0) return points[points.length - 1]![1];
  const [fromRpm, from] = points[after - 1]!, [toRpm, to] = points[after]!;
  return from + (to - from) * (rpm - fromRpm) / (toRpm - fromRpm);
}

/** Where the engine controller holds the cam phasers at this speed, at every load: from 1,000 rpm up, the positions
 * that give the most full-load torque, found by simulating the engine over both phasers' travel, and at idle speed
 * both cams at rest, which is not the most torque there. The intake cam is advanced through the middle speeds, where
 * closing the intake valves early traps the most air, and returns as the air's momentum keeps filling the cylinder
 * after bottom center. */
export function phasing(engine: EngineSpec, rpm: number): { intakeAdvanceDeg: number; exhaustRetardDeg: number } {
  const idle = engine.idleRpm;
  return {
    intakeAdvanceDeg: Math.min(engine.camPhasingDeg.intakeAdvance, between([[idle, 0], [1500, 20], [3500, 20], [5000, 0]], rpm)),
    exhaustRetardDeg: Math.min(engine.camPhasingDeg.exhaustRetard, between([[idle, 0], [1500, 5], [4000, 5], [4500, 10]], rpm)),
  };
}

/** The constants MF16 is simulated with. Each has its source, or says it is an assumption, in docs/car-figures.md. */
export const cycleModel: CycleModel = {
  gammaAt300K: 1.3678,
  gammaFallPerK: 8.13e-5,
  airGasConstant: 287,
  fuelVaporMolarMass: 93,
  ambientPa: 99_000,
  ambientK: 298,
  portChargeK: 320,
  intakeLossPa: 2500,
  exhaustLossPa: 20_000,
  lossFlowKgS: 0.1,
  wallK: 440,
  dischargeCoefficient: 0.6,
  wiebeEfficiency: 5,
  wiebeShape: 2,
  burnDurationDeg: 60,
  combustionEfficiency: 0.975,
  friction: { constantBar: 0.25, perPeakBar: 0.005, perPistonSpeed: 0.1 },
  octane: 95,
  knockDelayFactor: 1.07,
  stepDeg: 1,
};

/** One operating point of a map: the throttle held so the manifold is at this pressure. */
export interface MapPoint { manifoldPa: number; torqueNm: number; fuelKgS: number }
/** The engine at one speed from a nearly closed throttle to a wide-open one: torque rises along `points`, and the last is
 * full load. The lightest part throttle gives less torque than a wide-open one at any speed, so there are at least two. */
export interface MapColumn { rpm: number; points: MapPoint[]; fullLoad: CycleResult }
export interface EngineMap { columns: MapColumn[] }

/** Manifold pressures the map is simulated at below a wide-open throttle, as shares of the test atmosphere. */
const PART_LOADS = [0.25, 0.4, 0.55, 0.7, 0.85];

/** The engine at one speed, a simulated cycle at a time: wide open first, then at each part throttle below it. It
 * hands back between cycles so that a screen can stay live while a whole map is worked out. */
export function* columnSteps(engine: EngineSpec, rpm: number, model: CycleModel = cycleModel): Generator<void, MapColumn> {
  const fullLoad = simulateCycle(engine, { rpm }, model);
  const points: MapPoint[] = [];
  for (const share of PART_LOADS) {
    const manifoldPa = model.ambientPa * share;
    if (manifoldPa >= fullLoad.manifoldPa) continue;
    yield;
    const result = simulateCycle(engine, { rpm, manifoldPa }, model);
    if (result.torqueNm < fullLoad.torqueNm) { points.push({ manifoldPa, torqueNm: result.torqueNm, fuelKgS: result.fuelKgS }); continue; }
    // Near idle speed the knock limit holds the spark back so far at a wide-open throttle that a part throttle gives more
    // torque on less fuel. Full load stays the wide-open point and torque rises along the column, so the column ends its
    // part throttles where torque reaches full load: halving the gap six times finds that throttle within a quarter of
    // a kilopascal. Without that point, readings near full load would run in a straight line from a throttle well below
    // to the wide-open one.
    let below = points[points.length - 1]!.manifoldPa, above = manifoldPa;
    let reached: MapPoint | null = null;
    for (let k = 0; k < 6; k++) {
      yield;
      const middle = (below + above) / 2;
      const tried = simulateCycle(engine, { rpm, manifoldPa: middle }, model);
      if (tried.torqueNm < fullLoad.torqueNm) { below = middle; reached = { manifoldPa: middle, torqueNm: tried.torqueNm, fuelKgS: tried.fuelKgS }; }
      else above = middle;
    }
    if (reached) points.push(reached);
    break;
  }
  points.push({ manifoldPa: fullLoad.manifoldPa, torqueNm: fullLoad.torqueNm, fuelKgS: fullLoad.fuelKgS });
  return { rpm, points, fullLoad };
}

/** The engine at one speed: wide open, and at each part throttle below it. */
export function simulateColumn(engine: EngineSpec, rpm: number, model: CycleModel = cycleModel): MapColumn {
  const steps = columnSteps(engine, rpm, model);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** The speeds a whole map is simulated at, lowest first: idle, every 250 rpm above it, and the redline, each at full
 * load and at the part throttles under it, so the full-load line of the map is the torque curve itself. Fuel flow rises
 * close to a straight line with torque at one speed, which is why five part throttles are enough to read between. */
export function mapSpeeds(engine: EngineSpec): number[] {
  const list = [engine.idleRpm];
  for (let rpm = (Math.floor(engine.idleRpm / 250) + 1) * 250; rpm < engine.redlineRpm; rpm += 250) list.push(rpm);
  list.push(engine.redlineRpm);
  return list;
}

export const simulateMap = (engine: EngineSpec, model: CycleModel = cycleModel): EngineMap =>
  ({ columns: mapSpeeds(engine).map(rpm => simulateColumn(engine, rpm, model)) });

export interface CurvePoint { rpm: number; torqueNm: number; powerKw: number }
export const fullLoadCurve = (map: EngineMap): CurvePoint[] => map.columns.map(({ rpm, fullLoad }) => ({ rpm, torqueNm: fullLoad.torqueNm, powerKw: fullLoad.powerKw }));

/** The simulated speed with the most of a figure, and that figure. */
export function peak<T extends { rpm: number }>(points: readonly T[], figure: (point: T) => number): T {
  return points.reduce((best, point) => (figure(point) > figure(best) ? point : best));
}

/** Fuel flow against torque along a column, in straight lines between its points and on past its lightest one. */
function fuelAlong(column: MapColumn, torqueNm: number): number {
  const points = column.points;
  let i = points.findIndex(point => point.torqueNm >= torqueNm);
  i = i < 0 ? points.length - 1 : Math.max(i, 1);
  const from = points[i - 1]!, to = points[i]!;
  return from.fuelKgS + (to.fuelKgS - from.fuelKgS) * (torqueNm - from.torqueNm) / (to.torqueNm - from.torqueNm);
}

const columnsRound = (map: EngineMap, rpm: number): [MapColumn, MapColumn, number] | null => {
  const columns = map.columns;
  const first = columns[0], last = columns[columns.length - 1];
  if (!first || !last || rpm < first.rpm || rpm > last.rpm) return null;
  const after = Math.max(1, columns.findIndex(column => column.rpm >= rpm));
  const low = columns[after - 1]!, high = columns[after] ?? low;
  return [low, high, high === low ? 0 : (rpm - low.rpm) / (high.rpm - low.rpm)];
};

/** Full-load torque at any speed of the map, in a straight line between the simulated speeds round it. */
export function fullLoadTorque(map: EngineMap, rpm: number): number {
  const round = columnsRound(map, rpm);
  if (!round) return NaN;
  const [low, high, along] = round;
  return low.fullLoad.torqueNm + (high.fullLoad.torqueNm - low.fullLoad.torqueNm) * along;
}

/** The engine speed the map is read at: the map covers idle to the redline, and outside it the nearest end stands in. */
export const mapRpm = (engine: EngineSpec, rpm: number): number => Math.min(Math.max(rpm, engine.idleRpm), engine.redlineRpm);

/** The torque with no fuel at one simulated speed, negative: the line through that speed's two lightest part throttles,
 * fuel against torque, carried on to no fuel at all (the Willans line). */
export const motoringAtColumn = ({ points: [light, next] }: MapColumn): number =>
  light!.torqueNm - light!.fuelKgS * (next!.torqueNm - light!.torqueNm) / (next!.fuelKgS - light!.fuelKgS);

/** A figure given at each speed of the map, at any speed in a straight line between, held at the ends. */
export function alongMap(map: EngineMap, rpm: number, values: readonly number[]): number {
  const columns = map.columns;
  const after = columns.findIndex(column => column.rpm >= rpm);
  if (after <= 0) return values[after < 0 ? values.length - 1 : 0]!;
  const low = columns[after - 1]!, high = columns[after]!;
  return values[after - 1]! + (values[after]! - values[after - 1]!) * (rpm - low.rpm) / (high.rpm - low.rpm);
}

/** The torque the engine brakes with at this speed with no fuel injected, negative. */
export const motoring = (engine: EngineSpec, map: EngineMap, rpm: number): number =>
  alongMap(map, mapRpm(engine, rpm), map.columns.map(motoringAtColumn));

/** Fuel for this torque at this speed: read from the map from no torque up, and below no torque down the Willans line to
 * no fuel at the motoring torque. The fuel for each turn is the map's nearest speed's outside the map. */
export function fuelFor(engine: EngineSpec, map: EngineMap, rpm: number, torqueNm: number): number {
  const at = mapRpm(engine, rpm);
  const motor = motoring(engine, map, at);
  let fuel: number;
  if (torqueNm >= 0) fuel = mapFuelKgS(map, at, Math.min(torqueNm, fullLoadTorque(map, at)))!.fuelKgS;
  else if (torqueNm <= motor) fuel = 0;
  else fuel = mapFuelKgS(map, at, 0)!.fuelKgS * (torqueNm - motor) / -motor;
  return fuel * rpm / at;
}

export interface MapReading {
  rpm: number;
  torqueNm: number;
  powerKw: number;
  fuelKgS: number;
  bsfcGKwh: number;
  brakeEfficiency: number;
  /** Torque over the full-load torque at this speed. */
  loadShare: number;
}

/** Fuel flow at a speed and a torque from none up to full load, in kg/s. Each neighboring speed is read at the same share
 * of its own full-load torque, and fuel for each revolution is taken in a straight line between the two, so a reading on
 * the full-load line stays on it between speeds. With no torque it is the fuel that only keeps the engine turning, read
 * on past each speed's lightest simulated throttle. Nothing is read above full load or outside the map's speeds. */
export function mapFuelKgS(map: EngineMap, rpm: number, torqueNm: number): { fuelKgS: number; loadShare: number } | null {
  const round = columnsRound(map, rpm);
  if (!round || !(torqueNm >= 0)) return null;
  const [low, high, along] = round;
  const full = low.fullLoad.torqueNm + (high.fullLoad.torqueNm - low.fullLoad.torqueNm) * along;
  const loadShare = torqueNm / full;
  if (loadShare > 1 + 1e-9) return null;
  const perTurn = (column: MapColumn): number => fuelAlong(column, loadShare * column.fullLoad.torqueNm) / column.rpm;
  return { fuelKgS: (perTurn(low) + (perTurn(high) - perTurn(low)) * along) * rpm, loadShare };
}

/** The engine at a speed and torque between the simulated points, read as `mapFuelKgS` reads its fuel. Nothing is read
 * with no torque, where the fuel for each kWh has no end. */
export function readMap(engine: EngineSpec, map: EngineMap, rpm: number, torqueNm: number): MapReading | null {
  const fuel = torqueNm > 0 ? mapFuelKgS(map, rpm, torqueNm) : null;
  if (!fuel) return null;
  const { fuelKgS, loadShare } = fuel;
  const powerKw = torqueNm * rpm * 2 * Math.PI / 60 / 1000;
  return {
    rpm, torqueNm, powerKw, fuelKgS, loadShare,
    bsfcGKwh: fuelKgS * 3.6e6 / powerKw,
    brakeEfficiency: powerKw * 1000 / (fuelKgS * engine.fuel.lowerHeatingValueMjKg * 1e6),
  };
}

/** The simulated point of the map that turns the most of its fuel into work. */
export function bestPoint(engine: EngineSpec, map: EngineMap): MapReading {
  const readings = map.columns.flatMap(column => column.points.filter(point => point.torqueNm > 0)
    .map(point => readMap(engine, map, column.rpm, point.torqueNm)).filter((reading): reading is MapReading => reading !== null));
  return readings.reduce((best, reading) => (reading.brakeEfficiency > best.brakeEfficiency ? reading : best));
}

/** The engine at a speed and a share of its full-load torque there, with its cycle traced. The throttle that gives
 * that torque is searched between a pressure that gives too little and one that gives enough: each try steps along the
 * line through those two, or to their middle when the line has stopped closing in. Near idle speed torque does not rise
 * all the way to a wide-open throttle, so a search that only followed the slope could leave the range. A share so
 * small that the engine makes more with its manifold at a fifth of an atmosphere gives that lightest cycle. */
export function cycleAtLoad(engine: EngineSpec, rpm: number, loadShare: number, model: CycleModel = cycleModel): CycleResult {
  const fullLoad = simulateCycle(engine, { rpm }, model, { trace: true });
  if (loadShare >= 1) return fullLoad;
  const target = loadShare * fullLoad.torqueNm;
  const close = 0.002 * fullLoad.torqueNm;
  const at = (manifoldPa: number): CycleResult => simulateCycle(engine, { rpm, manifoldPa }, model, { trace: true });
  // An engine makes no torque with its manifold near a fifth of an atmosphere, at any speed.
  let low = { pa: 0.2 * model.ambientPa, torqueNm: 0 };
  let high = { pa: fullLoad.manifoldPa, torqueNm: fullLoad.torqueNm };
  let result = at(low.pa);
  low.torqueNm = result.torqueNm;
  for (let tries = 0; tries < 12 && Math.abs(result.torqueNm - target) > close && low.torqueNm < target; tries++) {
    const along = low.pa + (target - low.torqueNm) * (high.pa - low.pa) / (high.torqueNm - low.torqueNm);
    // The line's guess is kept off the ends, where it would repeat a try, by a tenth of the range.
    const edge = 0.1 * (high.pa - low.pa);
    const pa = tries % 3 === 2 ? (low.pa + high.pa) / 2 : Math.min(high.pa - edge, Math.max(low.pa + edge, along));
    result = at(pa);
    if (result.torqueNm < target) low = { pa, torqueNm: result.torqueNm };
    else high = { pa, torqueNm: result.torqueNm };
  }
  return result;
}

/** Shares of a whole as percentages to one decimal that add up to exactly 100: each is rounded down and the tenths
 * left over go to the shares that lost the most by it, so a list of them never reads 99.9 or 100.1 in total.
 * `nearest` names one share that is rounded on its own, because the same figure is shown elsewhere and the two must
 * read alike; the others then make up the total. `whole` is what the shares are shares of, where that is known apart
 * from their sum. */
export function percentShares(parts: readonly number[], nearest = -1, whole = parts.reduce((sum, part) => sum + part, 0)): number[] {
  const tenths = parts.map(part => part / whole * 1000);
  const shown = tenths.map((value, i) => (i === nearest ? Math.round(value) : Math.floor(value)));
  const order = tenths.map((value, i) => [value - shown[i]!, i] as const).filter(([, i]) => i !== nearest).sort((a, b) => b[0] - a[0]);
  for (let left = 1000 - shown.reduce((sum, value) => sum + value, 0), k = 0; left > 0; left--, k++) shown[order[k % order.length]![1]]!++;
  return shown.map(value => value / 10);
}
