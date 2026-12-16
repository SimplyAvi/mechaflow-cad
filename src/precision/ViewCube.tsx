import type { StandardView } from './camera';
import type { Vec3 } from './model';
import type { ViewOrientation } from './SceneController';

const faces: { view: StandardView; label: string; normal: Vec3; corners: Vec3[] }[] = [
  { view: 'front', label: 'Front', normal: [0, -1, 0], corners: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]] },
  { view: 'back', label: 'Back', normal: [0, 1, 0], corners: [[1, 1, -1], [-1, 1, -1], [-1, 1, 1], [1, 1, 1]] },
  { view: 'right', label: 'Right', normal: [1, 0, 0], corners: [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]] },
  { view: 'left', label: 'Left', normal: [-1, 0, 0], corners: [[-1, 1, -1], [-1, -1, -1], [-1, -1, 1], [-1, 1, 1]] },
  { view: 'top', label: 'Top', normal: [0, 0, 1], corners: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
  { view: 'bottom', label: 'Bottom', normal: [0, 0, -1], corners: [[-1, 1, -1], [1, 1, -1], [1, -1, -1], [-1, -1, -1]] },
];
const axes: { name: string; end: Vec3 }[] = [
  { name: 'X', end: [1.6, -1, -1] },
  { name: 'Y', end: [-1, 1.6, -1] },
  { name: 'Z', end: [-1, -1, 1.6] },
];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Orientation cube drawn from the live camera basis. Clicking a face is a
 * pointer shortcut; the toolbar's view buttons are the keyboard equivalent. */
export default function ViewCube({ orientation, onView }: { orientation: ViewOrientation; onView: (view: StandardView) => void }) {
  const { right, up, forward } = orientation;
  const point = (v: Vec3): [number, number] => [dot(v, right), -dot(v, up)];
  const [originX, originY] = point([-1, -1, -1]);
  const visible = faces.map(face => ({ ...face, facing: -dot(face.normal, forward) })).filter(face => face.facing > 0.01);
  return <svg className="view-cube" viewBox="-2.6 -2.6 5.2 5.2" aria-hidden="true" data-workspace-overlay="true">
    {visible.map(face => <g key={face.view} data-view={face.view} onClick={() => onView(face.view)}>
      <polygon points={face.corners.map(corner => point(corner).join(',')).join(' ')} />
    </g>)}
    {axes.map(axis => {
      const [x, y] = point(axis.end);
      // An axis seen end-on has no direction to show.
      if (Math.hypot(x - originX, y - originY) < 0.4) return null;
      return <g key={axis.name} className={`view-axis view-axis-${axis.name.toLowerCase()}`}>
        <line x1={originX} y1={originY} x2={x} y2={y} />
        <text x={originX + (x - originX) * 1.15} y={originY + (y - originY) * 1.15}>{axis.name}</text>
      </g>;
    })}
    {/* Above the axes, so a line never strikes through a name. Clicks pass to the face. */}
    {visible.filter(face => face.facing > 0.4).map(face => {
      const [x, y] = point(face.normal);
      return <text key={face.view} className="view-cube-label" x={x} y={y}>{face.label}</text>;
    })}
  </svg>;
}
