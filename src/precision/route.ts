/** `?workspace=precision` opens the 3D workspace; the cockpit stays the default. */
export function isPrecisionRoute(search: string): boolean {
  return new URLSearchParams(search).get('workspace') === 'precision';
}

export function cockpitHref({ pathname, search }: { pathname: string; search: string }): string {
  const params = new URLSearchParams(search);
  params.delete('workspace');
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}
