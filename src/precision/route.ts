/** The 3D workspace is the default; `?workspace=cockpit` opens the classic cockpit. */
export function isCockpitRoute(search: string): boolean {
  return new URLSearchParams(search).get('workspace') === 'cockpit';
}

function withWorkspace({ pathname, search }: { pathname: string; search: string }, workspace: string | null): string {
  const params = new URLSearchParams(search);
  if (workspace) params.set('workspace', workspace);
  else params.delete('workspace');
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

export const cockpitHref = (location: { pathname: string; search: string }): string => withWorkspace(location, 'cockpit');
export const workspaceHref = (location: { pathname: string; search: string }): string => withWorkspace(location, null);
