/* The two files a slicer is given. STL carries triangles only, so it is written already
 * standing on the bed, in millimetres by convention. 3MF states its unit and keeps the
 * part's own coordinates, with the way it stands as the transform of its build item. */

import { placedPoints, type Placement, type TriangleMesh } from './mesh';
import { zip } from './zip';

/** Binary STL of the mesh as placed. */
export function stlBytes(mesh: TriangleMesh, placement: Placement, name: string, header = `MechaFlow CAD, mm: ${name}`): Uint8Array<ArrayBuffer> {
  const points = placedPoints(mesh, placement), count = mesh.triangles.length / 3;
  const bytes = new Uint8Array(84 + 50 * count), view = new DataView(bytes.buffer);
  // A binary file whose header starts with "solid" is taken for a text one.
  bytes.set(new TextEncoder().encode(header).subarray(0, 80));
  view.setUint32(80, count, true);
  for (let face = 0; face < count; face++) {
    const [a, b, c] = [0, 1, 2].map(corner => points[mesh.triangles[3 * face + corner]]);
    const u = b.map((value, i) => value - a[i]), v = c.map((value, i) => value - a[i]);
    const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const length = Math.hypot(...normal) || 1;
    let at = 84 + 50 * face;
    for (const value of [...normal.map(n => n / length), ...a, ...b, ...c]) {
      view.setFloat32(at, value, true);
      at += 4;
    }
  }
  return bytes;
}

const escape = (text: string): string => text
  // Characters XML cannot hold at all.
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const number = (value: number): string => String(Number(value.toFixed(6)) + 0);

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>
`;
const RELATIONSHIPS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>
`;

/** 3MF's transform is a 4 by 3 matrix applied to row vectors: the columns of the turn,
 * then the move. */
export function transformText({ axes: [x, y, z], moveMm }: Placement): string {
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2], ...moveMm].map(number).join(' ');
}

export function modelXml(mesh: TriangleMesh, placement: Placement, name: string, description?: string): string {
  const { positions, triangles } = mesh, vertices: string[] = [], faces: string[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    vertices.push(`<vertex x="${number(positions[i])}" y="${number(positions[i + 1])}" z="${number(positions[i + 2])}"/>`);
  }
  for (let i = 0; i < triangles.length; i += 3) faces.push(`<triangle v1="${triangles[i]}" v2="${triangles[i + 1]}" v3="${triangles[i + 2]}"/>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<metadata name="Title">${escape(name)}</metadata>
<metadata name="Application">MechaFlow CAD</metadata>${description ? `\n<metadata name="Description">${escape(description)}</metadata>` : ''}
<resources>
<object id="1" type="model" name="${escape(name)}">
<mesh>
<vertices>
${vertices.join('\n')}
</vertices>
<triangles>
${faces.join('\n')}
</triangles>
</mesh>
</object>
</resources>
<build>
<item objectid="1" transform="${transformText(placement)}"/>
</build>
</model>
`;
}

export function threeMfBytes(mesh: TriangleMesh, placement: Placement, name: string, description?: string): Uint8Array<ArrayBuffer> {
  const encode = (text: string) => new TextEncoder().encode(text);
  return zip([
    { path: '[Content_Types].xml', bytes: encode(CONTENT_TYPES) },
    { path: '_rels/.rels', bytes: encode(RELATIONSHIPS) },
    { path: '3D/3dmodel.model', bytes: encode(modelXml(mesh, placement, name, description)) },
  ]);
}
