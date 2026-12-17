import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Button } from './Button.tsx'
import { Chip } from './Chip.tsx'
import { IconButton } from './IconButton.tsx'
import { OptionList } from './OptionList.tsx'
import { ProgressBar } from './ProgressBar.tsx'
import { Scrubber } from './Scrubber.tsx'
import { SegmentedControl } from './SegmentedControl.tsx'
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

function SegmentedHarness() {
  const [value, setValue] = useState<'trailer' | 'scene'>('trailer')
  return (
    <SegmentedControl
      label="Preview"
      value={value}
      onChange={setValue}
      variant="glass"
      segments={[
        { value: 'trailer', label: 'Trailer' },
        { value: 'scene', label: 'Scene', ariaLabel: 'Scene from the film' },
      ]}
    />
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

describe('Scrubber', () => {
  const props = {
    max: 600,
    label: 'Seek',
    valueText: (v: number) => `${Math.round(v)} s`,
  }

  it('is an accessible slider that seeks with the keyboard', () => {
    const onCommit = vi.fn()
    render(<Scrubber {...props} value={100} onCommit={onCommit} />)
    const slider = screen.getByRole('slider', { name: 'Seek' })
    expect(slider.getAttribute('aria-valuenow')).toBe('100')
    expect(slider.getAttribute('aria-valuetext')).toBe('100 s')
    fireEvent.keyDown(slider, { key: 'ArrowRight' })
    expect(onCommit).toHaveBeenLastCalledWith(110)
    // Builds on the position just requested (110), not the one the media still reports (100).
    fireEvent.keyDown(slider, { key: 'PageDown' })
    expect(onCommit).toHaveBeenLastCalledWith(50)
    fireEvent.keyDown(slider, { key: 'End' })
    expect(onCommit).toHaveBeenLastCalledWith(600)
  })

  it('previews while dragging and commits once, on release', () => {
    const onCommit = vi.fn()
    const onScrub = vi.fn()
    render(<Scrubber {...props} value={0} onScrub={onScrub} onCommit={onCommit} />)
    const slider = screen.getByRole('slider')
    slider.getBoundingClientRect = () => ({
      left: 0,
      width: 200,
      top: 0,
      height: 44,
      right: 200,
      bottom: 44,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })
    fireEvent.pointerDown(slider, { button: 0, clientX: 50, pointerId: 1 })
    fireEvent.pointerMove(slider, { clientX: 100, pointerId: 1 })
    expect(onScrub).toHaveBeenLastCalledWith(300)
    expect(onCommit).not.toHaveBeenCalled()
    expect(slider.getAttribute('aria-valuenow')).toBe('300')
    fireEvent.pointerUp(slider, { clientX: 100, pointerId: 1 })
    expect(onCommit).toHaveBeenCalledOnce()
    expect(onCommit).toHaveBeenCalledWith(300)
  })

  it('is inert while the duration is unknown', () => {
    const onCommit = vi.fn()
    render(<Scrubber {...props} max={0} value={0} onCommit={onCommit} />)
    fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' })
    expect(onCommit).not.toHaveBeenCalled()
  })
})

describe('OptionList', () => {
  it('is a radio group that reports the chosen value', () => {
    const onChange = vi.fn()
    render(
      <OptionList
        label="Subtitles"
        value="off"
        onChange={onChange}
        options={[
          { value: 'off', label: 'Off' },
          { value: '3', label: 'English', description: 'SRT' },
        ]}
      />,
    )
    expect(screen.getByRole('radio', { name: 'Off' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('radio', { name: /English/ }))
    expect(onChange).toHaveBeenCalledWith('3')
  })
})

describe('SegmentedControl', () => {
  it('is a radio group with one tab stop, a longer name where given, and arrow keys', () => {
    render(<SegmentedHarness />)
    const trailer = screen.getByRole('radio', { name: 'Trailer' })
    const scene = screen.getByRole('radio', { name: 'Scene from the film' })
    expect(screen.getByRole('radiogroup', { name: 'Preview' })).toBeTruthy()
    expect(trailer.getAttribute('aria-checked')).toBe('true')
    expect(trailer.tabIndex).toBe(0)
    expect(scene.tabIndex).toBe(-1)

    trailer.focus()
    fireEvent.keyDown(trailer, { key: 'ArrowRight' })
    expect(scene.getAttribute('aria-checked')).toBe('true')
    expect(document.activeElement).toBe(scene)
    expect(scene.tabIndex).toBe(0)
    // Wraps around.
    fireEvent.keyDown(scene, { key: 'ArrowRight' })
    expect(trailer.getAttribute('aria-checked')).toBe('true')

    fireEvent.click(scene)
    expect(scene.getAttribute('aria-checked')).toBe('true')
  })
})
