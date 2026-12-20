import { fireEvent, screen, within } from '@testing-library/react';

// Steps of the tests that walk the whole workspace. Each looks for its field by role or in its own panel: searching the
// whole workspace by label is slow enough on a CI runner to time a test out.

/** Type into a box or choose in a list, found by its name. */
export const fill = (label: string, value: string) => fireEvent.change(screen.queryByRole('textbox', { name: label }) ?? screen.getByRole('combobox', { name: label }), { target: { value } });

/** Add a point to the open sketch by its coordinates, showing the boxes for them first. */
export const addPoint = (u: number, v: number) => {
  const sketch = within(screen.getByRole('region', { name: 'Sketch' }));
  if (!sketch.queryByLabelText('Point U (mm)')) fireEvent.click(sketch.getByRole('button', { name: 'Enter coordinates' }));
  fireEvent.change(sketch.getByLabelText('Point U (mm)'), { target: { value: String(u) } });
  fireEvent.change(sketch.getByLabelText('Point V (mm)'), { target: { value: String(v) } });
  fireEvent.click(sketch.getByRole('button', { name: 'Add point' }));
};
