import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App.tsx'

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        target: 'dev',
        version: '0.1.0',
        mediaMode: 'proxy',
        features: { clips: false, backgroundSync: false },
        lockedServer: null,
      }),
    ),
  )
  localStorage.setItem('wtw.locale', 'en')
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('App shell', () => {
  it('opens on the For you feed and navigates between tabs', async () => {
    render(<App />)
    expect(screen.getByRole('button', { name: 'For you' }).getAttribute('aria-current')).toBe(
      'page',
    )
    expect(screen.getByRole('heading', { name: 'Dune: Part Two' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Me' }))
    expect(await screen.findByText('Through this server')).toBeTruthy()
  })

  it('switches the whole interface to French', async () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))
    fireEvent.click(screen.getByRole('button', { name: 'Français' }))
    expect(screen.getByRole('navigation', { name: 'Navigation principale' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Pour vous' })).toBeTruthy()
    expect(document.documentElement.lang).toBe('fr')
    expect(localStorage.getItem('wtw.locale')).toBe('fr')
  })
})
