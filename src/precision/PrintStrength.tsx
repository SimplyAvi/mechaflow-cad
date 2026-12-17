import { useUnits } from '../units/UnitsContext';
import { directionText, printProcesses, type PrintedMaterial } from './printing';

/** A printed material's two directions side by side, with where its numbers come from. */
export function PrintStrength({ material }: { material: PrintedMaterial }) {
  const units = useUnits();
  return <>
    <table className="print-strength" aria-label="Strength by direction">
      <caption>{material.name}, {printProcesses[material.process].shortName}. Layers stack toward {directionText(material.buildDirection)}.</caption>
      <thead><tr><td /><th scope="col">Within a layer</th><th scope="col">Across layers</th></tr></thead>
      <tbody>
        <tr><th scope="row">Stiffness</th><td>{units.text('stress', material.inLayer.stiffnessGpa * 1000)}</td><td>{units.text('stress', material.acrossLayers.stiffnessGpa * 1000)}</td></tr>
        <tr><th scope="row">Strength at break</th><td>{units.fixed('stress', material.inLayer.strengthMpa)}</td><td>{units.fixed('stress', material.acrossLayers.strengthMpa)}</td></tr>
      </tbody>
    </table>
    {material.notes.map(note => <p key={note} className="study-reason">{units.prose(note)}</p>)}
  </>;
}
