import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Button } from './Button.tsx'
import { Chip } from './Chip.tsx'
import { IconButton } from './IconButton.tsx'
import { ProgressBar } from './ProgressBar.tsx'
import { Sheet } from './Sheet.tsx'
import { Switch } from './Switch.tsx'
import { TabBar } from './TabBar.tsx'

afterEach(cleanup)

function ToggleChipHarness() {
  const [selected, setSelected] = useState(false)
  return (
    <Chip selected={selected} onClick={() => setSelected((value) => !value)}>
      Drama
    </Chip>
  )
}

function SheetHarness() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Details" closeLabel="Close">
        Body
      </Sheet>
    </>
  )
}

describe('Button', () => {
  it('renders its label as an accessible button and defaults to type="button"', () => {
    const onClick = vi.fn()
    render(<Button onClick={onClick}>Play</Button>)
    const button = screen.getByRole('button', { name: 'Play' })
    expect(button.getAttribute('type')).toBe('button')
    fireEvent.click(button)
    expect(onClick).toHaveBeenCalledOnce()
  })

  it('does not fire when disabled', () => {
    const onClick = vi.fn()
    render(
      <Button onClick={onClick} disabled>
        Play
      </Button>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    expect(onClick).not.toHaveBeenCalled()
  })
})

describe('IconButton', () => {
  it('exposes its label and toggle state', () => {
    render(<IconButton icon="volumeOff" label="Unmute" pressed={false} />)
    const button = screen.getByRole('button', { name: 'Unmute' })
    expect(button.getAttribute('aria-pressed')).toBe('false')
  })
})

describe('Chip', () => {
  it('is a static label without onClick', () => {
    render(<Chip>Drama</Chip>)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('Drama')).toBeTruthy()
  })

  it('is a toggle button with onClick', () => {
    render(<ToggleChipHarness />)
    const chip = screen.getByRole('button', { name: 'Drama' })
    expect(chip.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(chip)
    expect(chip.getAttribute('aria-pressed')).toBe('true')
  })
})

describe('ProgressBar', () => {
  it('reports a clamped percentage', () => {
    render(<ProgressBar value={1.4} label="Watched" />)
    expect(screen.getByRole('progressbar', { name: 'Watched' }).getAttribute('aria-valuenow')).toBe(
      '100',
    )
  })
})

describe('TabBar', () => {
  const items = [
    { id: 'feed', label: 'For you', icon: 'sparkles' },
    { id: 'browse', label: 'Browse', icon: 'grid' },
  ] as const

  it('marks the active tab and reports selections', () => {
    const onSelect = vi.fn()
    render(<TabBar label="Main" items={items} activeId="feed" onSelect={onSelect} />)
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'For you' }).getAttribute('aria-current')).toBe(
      'page',
    )
    expect(screen.getByRole('button', { name: 'Browse' }).getAttribute('aria-current')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Browse' }))
    expect(onSelect).toHaveBeenCalledWith('browse')
  })
})

describe('Sheet', () => {
  it('renders nothing when closed', () => {
    render(
      <Sheet open={false} onClose={() => {}} title="Details" closeLabel="Close">
        Body
      </Sheet>,
    )
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('is a labelled modal dialog that closes on Escape and via the close button', () => {
    const onClose = vi.fn()
    render(
      <Sheet open onClose={onClose} title="Details" closeLabel="Close">
        Body
      </Sheet>,
    )
    const dialog = screen.getByRole('dialog', { name: 'Details' })
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(document.activeElement).toBe(dialog)
    expect(document.body.style.overflow).toBe('hidden')

    fireEvent.keyDown(dialog, { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('does not start a drag from the close button, so its click still closes (regression)', () => {
    const onClose = vi.fn()
    render(
      <Sheet open onClose={onClose} title="Details" closeLabel="Close">
        Body
      </Sheet>,
    )
    const close = screen.getByRole('button', { name: 'Close' })
    fireEvent.pointerDown(close, { clientY: 100, pointerId: 1 })
    fireEvent.pointerMove(close, { clientY: 300, pointerId: 1 })
    fireEvent.pointerUp(close, { clientY: 300, pointerId: 1 })
    expect(onClose).not.toHaveBeenCalled() // no drag-to-close triggered from a control
    fireEvent.click(close)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('closes when the header is dragged down past the threshold, not on a short drag', () => {
    const onClose = vi.fn()
    render(
      <Sheet open onClose={onClose} title="Details" closeLabel="Close">
        Body
      </Sheet>,
    )
    const header = screen.getByRole('heading', { name: 'Details' })
    fireEvent.pointerDown(header, { clientY: 100, pointerId: 1 })
    fireEvent.pointerMove(header, { clientY: 150, pointerId: 1 })
    fireEvent.pointerUp(header, { clientY: 150, pointerId: 1 })
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.pointerDown(header, { clientY: 100, pointerId: 1 })
    fireEvent.pointerMove(header, { clientY: 110, pointerId: 1 })
    fireEvent.pointerMove(header, { clientY: 260, pointerId: 1 })
    fireEvent.pointerUp(header, { clientY: 260, pointerId: 1 })
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('restores page scroll and focus when it closes', () => {
    render(<SheetHarness />)
    const opener = screen.getByRole('button', { name: 'Open' })
    opener.focus()
    fireEvent.click(opener)
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.body.style.overflow).toBe('')
    expect(document.activeElement).toBe(opener)
  })
})

describe('Switch', () => {
  it('is a labelled ARIA switch that reports the new value', () => {
    const onChange = vi.fn()
    render(
      <Switch checked={false} onChange={onChange} label="Autoplay" description="On this device" />,
    )
    const toggle = screen.getByRole('switch', { name: 'Autoplay' })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(toggle)
    expect(onChange).toHaveBeenCalledWith(true)
  })
})
