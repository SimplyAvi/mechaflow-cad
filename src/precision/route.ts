/** The 3D workspace is the default; `?workspace=cockpit` opens the classic cockpit. */
export function isCockpitRoute(search: string): boolean {
  return new URLSearchParams(search).get('workspace') === 'cockpit';
}

/** `?workspace=plant` opens the plant simulation, `&plant=` naming which plant; the first plant without it. */
export function isPlantRoute(search: string): boolean {
  return new URLSearchParams(search).get('workspace') === 'plant';
}

export const plantIdOf = (search: string): string | null => new URLSearchParams(search).get('plant');

function withWorkspace({ pathname, search }: { pathname: string; search: string }, workspace: string | null, plant?: string): string {
  const params = new URLSearchParams(search);
  if (workspace) params.set('workspace', workspace);
  else params.delete('workspace');
  if (plant) params.set('plant', plant);
  else params.delete('plant');
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

export const cockpitHref = (location: { pathname: string; search: string }): string => withWorkspace(location, 'cockpit');
export const workspaceHref = (location: { pathname: string; search: string }): string => withWorkspace(location, null);
export const plantHref = (location: { pathname: string; search: string }, plant?: string): string => withWorkspace(location, 'plant', plant);
