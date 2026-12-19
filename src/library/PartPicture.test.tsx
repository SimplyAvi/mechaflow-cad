import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { items, itemById } from './catalog';
import { UnitsProvider } from '../units/UnitsContext';
import { drawingNote, PartDrawing, PartThumbnail } from './PartPicture';
import { METRIC, US_CUSTOMARY } from '../units/units';

describe('the picture of a part', () => {
  it('draws a thumbnail for every library item, hidden from a screen reader that already has its name', () => {
    for (const entry of items) {
      const { container, unmount } = render(<PartThumbnail item={entry} />);
      const picture = container.querySelector('svg')!;
      expect(picture, entry.itemId).toHaveAttribute('aria-hidden', 'true');
      expect(picture.querySelectorAll('rect, polygon, circle').length, entry.itemId).toBeGreaterThan(0);
      unmount();
    }
  });

  it('writes the sizes that decide fit on the outline of a screw', () => {
    render(<PartDrawing item={itemById('iso4762-m5x16-8.8')!} />);
    const drawing = screen.getByRole('img', { name: /Simplified outline of M5 × 16 socket head cap screw/ });
    expect(drawing).toHaveAccessibleName(/Ø5 mm, 16 mm long; then Ø8.5 mm, 5 mm long/);
    const figures = [...drawing.querySelectorAll('.part-dimension text')].map(text => text.textContent);
    // Head and thread across, head height and length under it, and the overall length.
    expect(figures).toEqual(expect.arrayContaining(['Ø8.5', 'Ø5', '5', '16', '21 overall']));
  });

  it('writes only the diameter on a cable, which has no length of its own', () => {
    const { container } = render(<PartDrawing item={itemById('cable-ss-7x19-3-32')!} />);
    expect([...container.querySelectorAll('.part-dimension text')].map(text => text.textContent)).toEqual(['Ø2.38', 'Ø2.38']);
    expect(screen.getByRole('img')).toHaveAccessibleName(/Ø2\.38 mm, cut to whatever length is needed/);
  });

  it('shows a nut across flats and a bearing with its hole', () => {
    const nut = render(<PartDrawing item={itemById('iso4032-m5-8')!} />);
    expect([...nut.container.querySelectorAll('.part-dimension text')].map(text => text.textContent)).toEqual(expect.arrayContaining(['8 AF', 'Ø5', '4.7']));
    expect(within(nut.container as HTMLElement).getByText('End · AF = across flats')).toBeInTheDocument();
    nut.unmount();
    const bearing = render(<PartDrawing item={itemById('bearing-608zz')!} />);
    expect([...bearing.container.querySelectorAll('.part-dimension text')].map(text => text.textContent)).toEqual(expect.arrayContaining(['Ø22', 'Ø8', '7']));
  });

  it('draws nothing that the screw hides: its thread is not dimensioned in the end view', () => {
    const { container } = render(<PartDrawing item={itemById('iso4762-m5x16-8.8')!} />);
    const figures = [...container.querySelectorAll('.part-dimension text')].map(text => text.textContent);
    expect(figures.filter(text => text === 'Ø5')).toHaveLength(1);
  });

  it('follows the unit system of the project: inches on the outline, in the words and in the caption', () => {
    const { container } = render(<UnitsProvider system="us"><PartDrawing item={itemById('iso4762-m5x16-8.8')!} /></UnitsProvider>);
    const figures = [...container.querySelectorAll('.part-dimension text')].map(text => text.textContent);
    expect(figures).toEqual(expect.arrayContaining(['Ø0.3346', 'Ø0.1969', '0.1969', '0.6299', '0.8268 overall']));
    expect(figures.some(text => /mm|\b16\b/.test(text ?? ''))).toBe(false);
    expect(screen.getByRole('img')).toHaveAccessibleName(/Ø0.1969 in, 0.6299 in long/);
    expect(drawingNote(US_CUSTOMARY)).toContain('in inches');
    expect(drawingNote(METRIC)).toContain('in millimetres');
  });
});
