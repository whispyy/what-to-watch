import { useMutation, useQuery } from '@tanstack/react-query'
import { Button, Colors, Metrics, Radii, Sheet, Spinner, TextField, Typography } from '@wtw/ui'
import { type FormEvent, useEffect, useState } from 'react'
import styled from 'styled-components'
import { Api, type NightUser } from '../../api/endpoints.ts'
import { Queries } from '../../api/queries.ts'
import { useI18n } from '../../i18n/I18nProvider.tsx'
import { errorText } from '../recommendations/format.ts'

const POLL_MS = 2000

type Step = { kind: 'who' } | { kind: 'join'; name: string; method: 'quick-connect' | 'password' }

/**
 * Adding a household member to movie night, on the host's device: pick who (from Jellyfin's sign-in list), then
 * they approve a Quick Connect code from their own Jellyfin app, or type their password here.
 */
export function AddGuestSheet(props: {
  open: boolean
  quickConnect: boolean
  onClose: () => void
  onAdded: () => void
}) {
  const { open, quickConnect, onClose, onAdded } = props
  const { t } = useI18n()
  const [step, setStep] = useState<Step>({ kind: 'who' })
  const users = useQuery({ ...Queries.nightUsers, enabled: open })

  useEffect(() => {
    if (!open) setStep({ kind: 'who' })
  }, [open])

  const choose = (user: NightUser | null) =>
    setStep({
      kind: 'join',
      name: user?.name ?? '',
      method: quickConnect ? 'quick-connect' : 'password',
    })

  return (
    <Sheet open={open} onClose={onClose} title={t('night.add')} closeLabel={t('common.close')}>
      {step.kind === 'who' ? (
        <Choices role="group" aria-label={t('night.who')}>
          <Lead>{t('night.who')}</Lead>
          {users.isPending && <Spinner label={t('common.loading')} />}
          {users.data?.users.map((user) => (
            <Choice key={user.id} type="button" onClick={() => choose(user)}>
              {user.name}
            </Choice>
          ))}
          <Choice type="button" onClick={() => choose(null)}>
            {t('night.other')}
          </Choice>
        </Choices>
      ) : step.method === 'quick-connect' ? (
        <QuickConnectJoin
          name={step.name}
          onAdded={onAdded}
          onPassword={() => setStep({ ...step, method: 'password' })}
        />
      ) : (
        <PasswordJoin
          name={step.name}
          onAdded={onAdded}
          onQuickConnect={
            quickConnect ? () => setStep({ ...step, method: 'quick-connect' }) : undefined
          }
        />
      )}
    </Sheet>
  )
}

function QuickConnectJoin(props: { name: string; onAdded: () => void; onPassword: () => void }) {
  const { name, onAdded, onPassword } = props
  const { t } = useI18n()
  const start = useMutation({ mutationFn: Api.nightQuickConnect })
  const [pollError, setPollError] = useState<unknown>(null)
  const { mutate: startCode } = start
  useEffect(() => startCode(), [startCode])

  const code = start.data?.code
  useEffect(() => {
    if (!code) return
    let stopped = false
    const timer = window.setInterval(async () => {
      try {
        const result = await Api.nightQuickConnectPoll()
        if (!stopped && 'guests' in result) {
          window.clearInterval(timer)
          onAdded()
        }
      } catch (error) {
        window.clearInterval(timer)
        if (!stopped) setPollError(error)
      }
    }, POLL_MS)
    return () => {
      stopped = true
      window.clearInterval(timer)
    }
  }, [code, onAdded])

  const who = name || t('night.other').toLowerCase()
  const error = start.error ?? pollError
  return (
    <Panel>
      <Lead>{t('night.qcTitle', { name: who })}</Lead>
      {error ? (
        <ErrorText role="alert">{errorText(t, error)}</ErrorText>
      ) : (
        <>
          <Hint>{t('night.qcSteps', { name: who })}</Hint>
          <Code aria-live="polite">{code ?? '······'}</Code>
          <Waiting>
            <Spinner label={t('night.qcWaiting')} />
            <span>{t('night.qcWaiting')}</span>
          </Waiting>
        </>
      )}
      <Button variant="ghost" onClick={onPassword}>
        {t('night.passwordInstead')}
      </Button>
    </Panel>
  )
}

function PasswordJoin(props: { name: string; onAdded: () => void; onQuickConnect?: () => void }) {
  const { name, onAdded, onQuickConnect } = props
  const { t } = useI18n()
  const [username, setUsername] = useState(name)
  const [password, setPassword] = useState('')
  const login = useMutation({
    mutationFn: () => Api.nightLogin(username.trim(), password),
    onSuccess: onAdded,
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    if (username.trim()) login.mutate()
  }

  return (
    <Panel as="form" onSubmit={submit}>
      <TextField
        label={t('login.username')}
        value={username}
        onChange={(event) => setUsername(event.target.value)}
        autoCapitalize="none"
        autoComplete="off"
        required
      />
      <TextField
        label={t('login.passwordField')}
        type="password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        autoComplete="off"
        error={login.isError ? errorText(t, login.error) : undefined}
      />
      <Hint>{t('login.lockoutWarning')}</Hint>
      <Button type="submit" fullWidth disabled={login.isPending || !username.trim()}>
        {t('night.join')}
      </Button>
      {onQuickConnect && (
        <Button variant="ghost" onClick={onQuickConnect}>
          {t('night.qcInstead')}
        </Button>
      )}
    </Panel>
  )
}

const Choices = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.xs};
`

const Lead = styled.p`
  margin-bottom: ${Metrics.space.xs};
  color: ${Colors.text.primary};
  font-weight: ${Typography.weight.semibold};
`

const Choice = styled.button`
  min-height: ${Metrics.control.md};
  padding: 0 ${Metrics.space.md};
  border: 1px solid ${Colors.border.subtle};
  border-radius: ${Radii.md};
  background: ${Colors.surface.mid};
  color: ${Colors.text.primary};
  font: inherit;
  text-align: left;
  cursor: pointer;

  &:hover {
    background: ${Colors.surface.high};
  }

  &:focus-visible {
    outline: 2px solid ${Colors.accent.text};
    outline-offset: 2px;
  }
`

const Panel = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.md};
`

const Hint = styled.p`
  color: ${Colors.text.secondary};
  font-size: ${Typography.size.footnote};
`

const Code = styled.p`
  font-size: ${Typography.size.display};
  font-variant-numeric: tabular-nums;
  font-weight: ${Typography.weight.bold};
  letter-spacing: 0.2em;
  text-align: center;
`

const Waiting = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  gap: ${Metrics.space.sm};
  color: ${Colors.text.secondary};
  font-size: ${Typography.size.footnote};
`

const ErrorText = styled.p`
  color: ${Colors.status.danger};
`
