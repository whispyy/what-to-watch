/** `/watch/:id`, optionally ignoring the saved resume point, or watched together at movie night. */
export function watchPath(
  id: string,
  options: { fromStart?: boolean; night?: boolean } = {},
): string {
  const params = new URLSearchParams()
  if (options.fromStart) params.set('from', 'start')
  if (options.night) params.set('night', '1')
  const query = params.toString()
  return `/watch/${encodeURIComponent(id)}${query ? `?${query}` : ''}`
}
