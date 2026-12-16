import { directionText, printProcesses, type PrintedMaterial } from './printing';

/** Assumed values are not shown more finely than they are known. */
const rounded = (value: number) => Number(value.toPrecision(3));

/** A printed material's two directions side by side, with where its numbers come from. */
export function PrintStrength({ material }: { material: PrintedMaterial }) {
  return <>
    <table className="print-strength" aria-label="Strength by direction">
      <caption>{material.name}, {printProcesses[material.process].shortName}. Layers stack toward {directionText(material.buildDirection)}.</caption>
      <thead><tr><td /><th scope="col">Within a layer</th><th scope="col">Across layers</th></tr></thead>
      <tbody>
        <tr><th scope="row">Stiffness</th><td>{rounded(material.inLayer.stiffnessGpa)} GPa</td><td>{rounded(material.acrossLayers.stiffnessGpa)} GPa</td></tr>
        <tr><th scope="row">Strength at break</th><td>{rounded(material.inLayer.strengthMpa)} MPa</td><td>{rounded(material.acrossLayers.strengthMpa)} MPa</td></tr>
      </tbody>
    </table>
    {material.notes.map(note => <p key={note} className="study-reason">{note}</p>)}
  </>;
}
