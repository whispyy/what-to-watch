import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { goBack, Link, matchPath, navigate, usePathname } from './router.tsx'

afterEach(() => {
  cleanup()
  window.history.replaceState(null, '', '/')
})

function Probe() {
  return <output>{usePathname()}</output>
}

describe('router', () => {
  it('matches patterns and decodes params', () => {
    expect(matchPath('/title/:id', '/title/abc%20def')).toEqual({ id: 'abc def' })
    expect(matchPath('/title/:id', '/title')).toBeNull()
    expect(matchPath('/browse', '/browse')).toEqual({})
    expect(matchPath('/browse', '/search')).toBeNull()
  })

  it('navigates without reloading and re-renders subscribers', () => {
    render(<Probe />)
    act(() => navigate('/browse'))
    expect(screen.getByRole('status').textContent).toBe('/browse')
  })

  it('goes back within the app, or to the fallback when opened directly', () => {
    render(<Probe />)
    act(() => navigate('/title/1', { replace: true })) // depth 0: as if opened from a shared link
    act(() => goBack('/'))
    expect(screen.getByRole('status').textContent).toBe('/')
  })

  it('Link intercepts plain clicks', () => {
    render(
      <>
        <Link to="/search">Search</Link>
        <Probe />
      </>,
    )
    act(() => screen.getByRole('link', { name: 'Search' }).click())
    expect(screen.getByRole('status').textContent).toBe('/search')
  })
})
