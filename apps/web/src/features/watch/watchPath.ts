/** `/watch/:id`, optionally ignoring the saved resume point. */
export function watchPath(id: string, options: { fromStart?: boolean } = {}): string {
  return `/watch/${encodeURIComponent(id)}${options.fromStart ? '?from=start' : ''}`
}
