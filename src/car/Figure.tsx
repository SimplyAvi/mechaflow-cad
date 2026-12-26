/** One figure of a list of them: its label, the figure, and a note under it. It sits inside a `dl`. */
export function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return <div className="car-lab-figure">
    <dt>{label}</dt>
    <dd>{value}{note && <span>{note}</span>}</dd>
  </div>;
}
