/* Which episodes the walkthrough has, in the order they are filmed. No browser code here, so tests can read it. */

/** The episodes in the order they are filmed; each starts from the project the one before it left. */
export const episodeIds = ['design', 'prove', 'wire', 'make'] as const;
export type EpisodeId = (typeof episodeIds)[number];

/** Which episodes to film: all of them, or the comma-separated names in VIDEO_EPISODES. */
export const wantedEpisodes = (requested = process.env.VIDEO_EPISODES): EpisodeId[] => {
  if (!requested) return [...episodeIds];
  const names = requested.split(',').map((name) => name.trim());
  const unknown = names.filter((name) => !(episodeIds as readonly string[]).includes(name));
  if (unknown.length) throw new Error(`VIDEO_EPISODES names no episode called ${unknown.join(', ')}. The episodes are ${episodeIds.join(', ')}.`);
  return episodeIds.filter((episode) => names.includes(episode));
};
