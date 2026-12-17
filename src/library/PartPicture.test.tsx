import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { items, itemById } from './catalog';
import { PartDrawing, PartThumbnail } from './PartPicture';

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
});
