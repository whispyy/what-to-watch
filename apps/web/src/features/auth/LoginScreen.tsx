import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { AppConfig, ServerProbe, SessionView } from '@wtw/core'
import {
  Button,
  Colors,
  Icon,
  Metrics,
  Radii,
  SegmentedControl,
  Shadows,
  Spinner,
  TextField,
  Typography,
} from '@wtw/ui'
import { type FormEvent, useEffect, useState } from 'react'
import styled from 'styled-components'
import { ApiError } from '../../api/client.ts'
import { Api } from '../../api/endpoints.ts'
import { queryKeys } from '../../api/queries.ts'
import { useI18n } from '../../i18n/I18nProvider.tsx'
import { errorText } from '../recommendations/format.ts'

type Method = 'password' | 'quick'

/** Sign-in: optional server step (when not locked by JELLYFIN_URL), then password or Quick Connect. */
export function LoginScreen(props: { config: AppConfig }) {
  const { config } = props
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const locked = config.lockedServer !== null
  const [serverInput, setServerInput] = useState('')
  const [submittedUrl, setSubmittedUrl] = useState<string | undefined>()
  const [method, setMethod] = useState<Method>('password')

  const probe = useQuery({
    queryKey: ['server-probe', locked ? 'locked' : (submittedUrl ?? '')],
    queryFn: ({ signal }) => Api.probeServer(locked ? undefined : submittedUrl, signal),
    enabled: locked || Boolean(submittedUrl),
    retry: false,
    staleTime: 60_000,
  })

  const onSignedIn = (session: SessionView) => queryClient.setQueryData(queryKeys.session, session)
  const server = probe.data

  return (
    <Screen>
      <Panel>
        <Brand>
          <Mark aria-hidden>
            <Icon name="play" size={28} />
          </Mark>
          <AppName>{t('app.name')}</AppName>
          <Tagline>{t('app.tagline')}</Tagline>
        </Brand>

        <Card>
          <CardTitle>{t('login.title')}</CardTitle>
          {!server ? (
            locked || probe.isFetching ? (
              probe.isError ? (
                <ErrorText role="alert">{errorText(t, probe.error)}</ErrorText>
              ) : (
                <Centered>
                  <Spinner label={t('common.loading')} />
                </Centered>
              )
            ) : (
              <Form
                onSubmit={(event: FormEvent) => {
                  event.preventDefault()
                  setSubmittedUrl(serverInput.trim())
                }}
              >
                <TextField
                  label={t('login.serverLabel')}
                  placeholder={t('login.serverPlaceholder')}
                  hint={t('login.serverHint')}
                  value={serverInput}
                  onChange={(event) => setServerInput(event.target.value)}
                  error={probe.isError ? errorText(t, probe.error) : undefined}
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                />
                <Button type="submit" size="lg" fullWidth>
                  {t('login.connect')}
                </Button>
              </Form>
            )
          ) : (
            <>
              <ServerLine>
                <span>{t('login.connectedTo', { name: server.name })}</span>
                {!locked && (
                  <Button variant="ghost" size="sm" onClick={() => setSubmittedUrl(undefined)}>
                    {t('login.changeServer')}
                  </Button>
                )}
              </ServerLine>
              {server.quickConnect && (
                <SegmentedControl<Method>
                  label={t('login.methodLabel')}
                  value={method}
                  onChange={setMethod}
                  segments={[
                    { value: 'password', label: t('login.password') },
                    { value: 'quick', label: t('login.quickConnect') },
                  ]}
                />
              )}
              {method === 'password' || !server.quickConnect ? (
                <PasswordForm server={server} onSignedIn={onSignedIn} />
              ) : (
                <QuickConnectPanel server={server} onSignedIn={onSignedIn} />
              )}
            </>
          )}
        </Card>
      </Panel>
    </Screen>
  )
}

function PasswordForm(props: { server: ServerProbe; onSignedIn: (session: SessionView) => void }) {
  const { server, onSignedIn } = props
  const { t } = useI18n()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const login = useMutation({
    mutationFn: () => Api.login({ url: server.url ?? undefined, username, password }),
    onSuccess: onSignedIn,
  })
  const wrongPassword =
    login.error instanceof ApiError && login.error.code === 'invalid_credentials'

  return (
    <Form
      onSubmit={(event: FormEvent) => {
        event.preventDefault()
        login.mutate()
      }}
    >
      <TextField
        label={t('login.username')}
        value={username}
        onChange={(event) => setUsername(event.target.value)}
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        required
      />
      <TextField
        label={t('login.passwordField')}
        type="password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        autoComplete="current-password"
        error={login.isError ? errorText(t, login.error) : undefined}
      />
      {wrongPassword && <Hint>{t('login.lockoutWarning')}</Hint>}
      <Button type="submit" size="lg" fullWidth disabled={login.isPending || !username}>
        {t('login.submit')}
      </Button>
    </Form>
  )
}

const POLL_MS = 2000

function QuickConnectPanel(props: {
  server: ServerProbe
  onSignedIn: (session: SessionView) => void
}) {
  const { server, onSignedIn } = props
  const { t } = useI18n()
  const start = useMutation({ mutationFn: () => Api.startQuickConnect(server.url ?? undefined) })
  const [pollError, setPollError] = useState<unknown>(null)
  const { mutate: startCode } = start

  useEffect(() => startCode(), [startCode])

  const code = start.data?.code
  useEffect(() => {
    if (!code) return
    let stopped = false
    const timer = window.setInterval(async () => {
      try {
        const result = await Api.pollQuickConnect()
        if (!stopped && result.status === 'authenticated') {
          window.clearInterval(timer)
          onSignedIn(result.session)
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
  }, [code, onSignedIn])

  const error = start.error ?? pollError
  if (error) {
    return (
      <Form as="div">
        <ErrorText role="alert">{errorText(t, error)}</ErrorText>
        <Button
          variant="secondary"
          fullWidth
          onClick={() => {
            setPollError(null)
            startCode()
          }}
        >
          {t('login.qcRestart')}
        </Button>
      </Form>
    )
  }

  return (
    <Form as="div">
      <Hint>{t('login.qcIntro')}</Hint>
      <Code aria-live="polite">{code ?? '······'}</Code>
      <Waiting>
        <Spinner label={t('login.qcWaiting')} />
        <span>{t('login.qcWaiting')}</span>
      </Waiting>
    </Form>
  )
}

const Screen = styled.main`
  display: grid;
  place-items: center;
  min-height: 100dvh;
  padding: calc(${Metrics.space.xl} + env(safe-area-inset-top)) ${Metrics.layout.gutter} ${Metrics.space.xl};
  background:
    radial-gradient(80% 50% at 80% 0%, ${Colors.accent.soft}, transparent 70%),
    radial-gradient(60% 40% at 0% 100%, rgba(245, 158, 11, 0.08), transparent 70%),
    ${Colors.canvas};
`

const Panel = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.xl};
  width: 100%;
  max-width: 420px;
`

const Brand = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: ${Metrics.space.sm};
  text-align: center;
`

const Mark = styled.div`
  display: grid;
  place-items: center;
  width: ${Metrics.space.huge};
  height: ${Metrics.space.huge};
  border-radius: ${Radii.xl};
  background: ${Colors.accent.fill};
  color: ${Colors.text.onAccent};
  box-shadow: ${Shadows.md};
`

const AppName = styled.h1`
  font-size: ${Typography.size.title1};
  font-weight: ${Typography.weight.bold};
  letter-spacing: ${Typography.tracking.tight};
`

const Tagline = styled.p`
  color: ${Colors.text.secondary};
`

const Card = styled.section`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.lg};
  padding: ${Metrics.space.xl};
  border: 1px solid ${Colors.border.subtle};
  border-radius: ${Radii.xxl};
  background: ${Colors.surface.low};
`

const CardTitle = styled.h2`
  font-size: ${Typography.size.headline};
  font-weight: ${Typography.weight.semibold};
`

const Form = styled.form`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.lg};
`

const ServerLine = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${Metrics.space.sm};
  color: ${Colors.text.secondary};
  font-size: ${Typography.size.footnote};
`

const Hint = styled.p`
  color: ${Colors.text.secondary};
  font-size: ${Typography.size.footnote};
`

const ErrorText = styled.p`
  color: ${Colors.status.danger};
  font-size: ${Typography.size.footnote};
`

const Code = styled.p`
  padding: ${Metrics.space.lg};
  border-radius: ${Radii.lg};
  background: ${Colors.surface.mid};
  color: ${Colors.text.primary};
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

const Centered = styled.div`
  display: grid;
  place-items: center;
  padding: ${Metrics.space.xl};
`
