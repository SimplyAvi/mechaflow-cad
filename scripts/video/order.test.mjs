// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { allSeries, namingProblems, orderMarkdown } from './order.mjs';
import { loadSeries, parseName, seriesNames, seriesOf, twoDigits, videoName } from './series.mjs';

describe('the numbering', () => {
  it('writes a number with two digits in every file name', () => {
    expect(twoDigits(4)).toBe('04');
    expect(videoName(4, 'hollow-links')).toBe('04-hollow-links');
    expect(videoName(12, 'make')).toBe('12-make');
  });

  it('reads the number and name back, and refuses a name that has no two-digit number', () => {
    expect(parseName('04-hollow-links.mp4')).toEqual({ number: 4, slug: 'hollow-links' });
    expect(parseName('04-hollow-links.srt')?.slug).toBe('hollow-links');
    for (const bad of ['4-hollow-links.mp4', 'hollow-links.mp4', '004-x.mp4', '04_x.mp4', '04-.mp4']) expect(parseName(bad), bad).toBeNull();
  });

  it('numbers every series from 01, in the order of series.json, with no gaps', () => {
    for (const name of seriesNames()) {
      const { videos, total } = loadSeries(name);
      expect(videos.map((video) => video.number), name).toEqual(videos.map((_, index) => index + 1));
      expect(videos.every((video) => video.total === total), name).toBe(true);
      expect(new Set(videos.map((video) => video.slug)).size, name).toBe(videos.length);
    }
  });

  it('keeps the walkthrough in the order it is filmed, and the four arm videos in the order they were made', () => {
    expect(loadSeries('walkthrough').videos.map((video) => video.name)).toEqual(['01-design', '02-prove', '03-wire', '04-make']);
    expect(loadSeries('arm').videos.map((video) => video.name)).toEqual(['01-real-parts-library', '02-motor-wound-cable', '03-weight-budget', '04-hollow-links']);
  });

  it('gives every video a title and a one-sentence summary', () => {
    for (const name of seriesNames()) {
      for (const video of loadSeries(name).videos) {
        expect(video.title, video.name).toBeTruthy();
        expect(video.summary, video.name).toMatch(/^[^.!?]+(?:\.\d[^.!?]*)*[.!?]$/);
      }
    }
  });

  it('finds the series a slug is in', () => {
    expect(seriesOf('hollow-links').name).toBe('arm');
    expect(() => seriesOf('no-such-video')).toThrow(/in no series/);
  });
});

describe('ORDER.md', () => {
  const everySeries = allSeries();

  it('has a section for every series, each listing its videos in number order with title and summary, linking the ones in the folder', () => {
    const text = orderMarkdown(everySeries, { '04-hollow-links': 100.4, '01-design': 61 });
    const sections = text.split('\n## ').slice(1);
    expect(sections.map((section) => section.split('\n')[0])).toEqual(['MechaFlow walkthrough', 'The light arm, in simulation']);
    const rows = (section) => section.split('\n').filter((line) => /^\| \d\d /.test(line));
    const [walkthrough, arm] = sections.map(rows);
    expect(walkthrough.map((row) => row.slice(0, 4))).toEqual(['| 01', '| 02', '| 03', '| 04']);
    expect(arm.map((row) => row.slice(0, 4))).toEqual(['| 01', '| 02', '| 03', '| 04']);
    expect(walkthrough[0]).toContain('[Design](01-design.mp4)');
    expect(walkthrough[0]).toContain('| 1:01 |');
    expect(walkthrough[3]).toContain('not in this folder');
    expect(arm[3]).toContain('[Hollow links and the lightest wall](04-hollow-links.mp4)');
    expect(arm[3]).toContain('| 1:40 |');
    expect(arm[0]).toContain('not in this folder');
    for (const video of everySeries.flatMap(({ videos }) => videos)) expect(text).toContain(video.summary);
  });

  it('flags a file with no number, a number that is wrong for its series, or a video that is in no series', () => {
    expect(namingProblems(everySeries, ['04-hollow-links.mp4', '04-hollow-links.srt', '04-hollow-links.png', 'ORDER.md'])).toEqual([]);
    expect(namingProblems(everySeries, ['hollow-links.mp4'])).toHaveLength(1);
    expect(namingProblems(everySeries, ['3-weight-budget.mp4'])[0]).toMatch(/two-digit number/);
    expect(namingProblems(everySeries, ['02-hollow-links.mp4'])[0]).toMatch(/should be 04-hollow-links\.mp4: it is video 4 of 4 of the arm series/);
    expect(namingProblems(everySeries, ['05-something-else.mp4'])[0]).toMatch(/not a video of any series/);
  });

  it('accepts both series assembled into one folder, and judges each file against its own series', () => {
    const folder = ['01-design.mp4', '04-make.mp4', '04-make.srt', '04-make.png', '04-hollow-links.mp4', '04-hollow-links.png', '01-real-parts-library.mp4', 'ORDER.md'];
    expect(namingProblems(everySeries, folder)).toEqual([]);
    expect(namingProblems(everySeries, [...folder, '02-make.mp4'])).toEqual([expect.stringMatching(/02-make\.mp4 should be 04-make\.mp4: .* walkthrough series/)]);
  });
});
