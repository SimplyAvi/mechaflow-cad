/* The marker sheet: its size, where its squares are and the papers it is printed on.
 *
 * Sheet coordinates, in millimetres: x from the sheet's wrist end toward its elbow end, y across it
 * from the middle and z up off the table. The sheet fits on A4 and on US Letter with margins. */

export type Paper = 'a3' | 'tabloid' | 'a4' | 'letter';
/** Each paper as the sheet is printed on it: width across the arm and height along it. A side photo
 * sees the arm's edge against whatever lies well beyond it, so A3 and Tabloid take the arm across
 * their short side, which leaves white about 210 mm out to each side of it. */
export const PAGES: Record<Paper, { width: number; height: number }> = {
  a3: { width: 420, height: 297 }, tabloid: { width: 431.8, height: 279.4 },
  a4: { width: 210, height: 297 }, letter: { width: 215.9, height: 279.4 },
};

export const SHEET_LENGTH_MM = 260;
export const SHEET_WIDTH_MM = 190;
export const MARKER_MM = 30;
/** The printed bar the user measures, so a printer that shrinks or stretches the page is allowed for. */
export const CHECK_BAR_MM = 100;
/** How far from 100 mm a measured bar is still a page printed at nearly its true size. */
export const BAR_LIMITS_MM: readonly [number, number] = [80, 120];

/* The first ten patterns of OpenCV's DICT_4X4_50, row by row, 1 for white, inside a black border. */
const PATTERNS = [
  '1011010100110010', '0000111110011010', '0011001100101101', '1001100101000110', '0101010010011110',
  '0111100111001101', '1001111000101110', '1100010011110010', '1111111011011010', '1100111101010110',
];
const CENTRES_X = [20, 75, 130, 185, 240];
const CENTRE_Y = 79;

export interface SheetMarker {
  id: number;
  /** Top left, top right, bottom right and bottom left of the pattern as printed, the order the
   * detector reports them in, as sheet x and y. */
  corners: [number, number][];
  pattern: string;
}

export const SHEET_MARKERS: readonly SheetMarker[] = PATTERNS.map((pattern, id) => {
  const x = CENTRES_X[id % 5]!, y = id < 5 ? -CENTRE_Y : CENTRE_Y, half = MARKER_MM / 2;
  return { id, pattern, corners: [[x - half, y - half], [x - half, y + half], [x + half, y + half], [x + half, y - half]] };
});
