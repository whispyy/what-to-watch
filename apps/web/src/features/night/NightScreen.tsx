import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type GroupMember, type GroupPick, type LibraryItem, recommendForGroup } from '@wtw/core'
import {
  Button,
  Colors,
  EmptyState,
  Icon,
  IconButton,
  Media,
  Metrics,
  Radii,
  Snackbar,
  Spinner,
  Typography,
} from '@wtw/ui'
import { useEffect, useMemo, useState } from 'react'
import styled from 'styled-components'
import { Api } from '../../api/endpoints.ts'
import { Queries, queryKeys } from '../../api/queries.ts'
import { useI18n } from '../../i18n/I18nProvider.tsx'
import { goBack, navigate } from '../../router/router.tsx'
import { useArtwork } from '../library/artwork.ts'
import { useLibrary } from '../library/useLibrary.ts'
import { usePrefs } from '../prefs/usePrefs.ts'
import { errorText, metaParts } from '../recommendations/format.ts'
import { useSession } from '../session/SessionContext.tsx'
import { PlayButton } from '../watch/PlayButton.tsx'
import { AddGuestSheet } from './AddGuestSheet.tsx'

/**
 * Movie night (D60): who's watching, then picks the whole group will enjoy. Guests join on this device and their
 * watch state is read with their own token; the group ranking runs here, like the personal one.
 */
export function NightScreen() {
  const { t } = useI18n()
  const { session } = useSession()
  const queryClient = useQueryClient()
  const library = useLibrary()
  const prefs = usePrefs()
  const night = useQuery(Queries.night)
  const guests = night.data?.guests ?? []
  const members = useQuery({ ...Queries.nightMembers, enabled: guests.length > 0 })
  const [adding, setAdding] = useState(false)
  const [droppedNotice, setDroppedNotice] = useState(false)

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.night })
  }
  const remove = useMutation({ mutationFn: Api.nightRemove, onSettled: refresh })
  const end = useMutation({ mutationFn: Api.nightEnd, onSettled: refresh })

  useEffect(() => {
    if ((members.data?.dropped.length ?? 0) > 0) {
      setDroppedNotice(true)
      void queryClient.invalidateQueries({ queryKey: queryKeys.night, exact: true })
    }
  }, [members.data, queryClient])

  const picks = useMemo<GroupPick[] | null>(() => {
    if (!library.data || !members.data || members.data.members.length === 0) return null
    const host: GroupMember = {
      userId: session.user.id,
      name: t('night.you'),
      items: library.data,
      dismissed: prefs.data?.notInterested ?? [],
      liked: prefs.data?.liked ?? [],
    }
    const others = members.data.members.map<GroupMember>((member) => {
      const state = new Map(member.items.map((entry) => [entry.id, entry.userData]))
      return {
        userId: member.userId,
        name: member.name,
        items: (library.data ?? [])
          .filter((item) => state.has(item.id))
          .map((item) => ({ ...item, userData: state.get(item.id) as LibraryItem['userData'] })),
        dismissed: member.dismissed,
        liked: member.liked,
      }
    })
    return recommendForGroup([host, ...others], { limit: 30 })
  }, [library.data, members.data, prefs.data, session.user.id, t])

  const names = new Map<string, string>([
    [session.user.id, t('night.you')],
    ...guests.map((guest) => [guest.id, guest.name] as [string, string]),
  ])
  const itemsById = useMemo(
    () => new Map((library.data ?? []).map((item) => [item.id, item])),
    [library.data],
  )

  return (
    <Page>
      <Header>
        <IconButton
          icon="chevronLeft"
          label={t('common.back')}
          variant="surface"
          onClick={() => goBack('/browse')}
        />
        <Title>{t('night.title')}</Title>
      </Header>
      <Intro>{t('night.intro')}</Intro>

      <Members aria-label={t('night.who')}>
        <Member $host>
          <Icon name="user" size={16} />
          {session.user.name} · {t('night.you')}
        </Member>
        {guests.map((guest) => (
          <Member key={guest.id}>
            {guest.name}
            <RemoveButton
              type="button"
              aria-label={t('night.remove', { name: guest.name })}
              onClick={() => remove.mutate(guest.id)}
            >
              <Icon name="close" size={14} />
            </RemoveButton>
          </Member>
        ))}
        <Button variant="secondary" size="sm" icon="plus" onClick={() => setAdding(true)}>
          {t('night.add')}
        </Button>
      </Members>

      {night.isError ? (
        <EmptyState icon="info" title={errorText(t, night.error)} />
      ) : guests.length === 0 ? (
        <EmptyState icon="users" title={t('night.empty')} />
      ) : members.isError ? (
        <EmptyState icon="info" title={errorText(t, members.error)} />
      ) : !picks ? (
        <Centered>
          <Spinner label={t('night.computing')} />
        </Centered>
      ) : (
        <List>
          {picks.map((pick) => {
            const item = itemsById.get(pick.itemId)
            return item ? (
              <PickCard key={pick.itemId} item={item} pick={pick} names={names} />
            ) : null
          })}
        </List>
      )}

      {guests.length > 0 && (
        <Footer>
          <Muted>{t('night.note')}</Muted>
          <Button variant="ghost" icon="close" onClick={() => end.mutate()}>
            {t('night.end')}
          </Button>
        </Footer>
      )}

      <AddGuestSheet
        open={adding}
        quickConnect={night.data?.quickConnect ?? false}
        onClose={() => setAdding(false)}
        onAdded={() => {
          setAdding(false)
          refresh()
        }}
      />
      <Snackbar
        message={droppedNotice ? t('night.dropped') : null}
        onDismiss={() => setDroppedNotice(false)}
      />
    </Page>
  )
}

function PickCard(props: { item: LibraryItem; pick: GroupPick; names: Map<string, string> }) {
  const { item, pick, names } = props
  const { t } = useI18n()
  const artwork = useArtwork()
  const poster = artwork.poster(item, 120)
  return (
    <Card aria-label={item.title}>
      <Poster type="button" onClick={() => navigate(`/title/${item.id}`)} aria-label={item.title}>
        {poster ? (
          <img src={poster} alt="" loading="lazy" />
        ) : (
          <span aria-hidden>{item.title}</span>
        )}
      </Poster>
      <CardBody>
        <CardTitle>{item.title}</CardTitle>
        <CardMeta>{metaParts(t, item).join(' · ')}</CardMeta>
        <Matches>
          {pick.members.map((member) => {
            const name = names.get(member.userId) ?? ''
            return (
              <MatchChip key={member.userId} $seen={member.match === null}>
                {member.match === null
                  ? t('night.seen', { name })
                  : t('night.match', { name, percent: Math.round(member.match * 100) })}
              </MatchChip>
            )
          })}
        </Matches>
        <CardActions>
          <PlayButton item={item} size="sm" night />
        </CardActions>
      </CardBody>
    </Card>
  )
}

const Page = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.lg};
  max-width: 880px;
  margin: 0 auto;
  padding: calc(${Metrics.space.md} + env(safe-area-inset-top)) ${Metrics.layout.gutter} ${Metrics.space.xxl};
`

const Header = styled.div`
  display: flex;
  align-items: center;
  gap: ${Metrics.space.md};
`

const Title = styled.h1`
  font-size: ${Typography.size.title1};
  font-weight: ${Typography.weight.bold};
  letter-spacing: ${Typography.tracking.tight};
`

const Intro = styled.p`
  color: ${Colors.text.secondary};
`

const Members = styled.section`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${Metrics.space.sm};
`

const Member = styled.span<{ $host?: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: ${Metrics.space.xs};
  height: ${Metrics.control.sm};
  padding: 0 ${(p) => (p.$host ? Metrics.space.md : Metrics.space.xs)} 0 ${Metrics.space.md};
  border: 1px solid ${(p) => (p.$host ? Colors.accent.softBorder : Colors.border.subtle)};
  border-radius: ${Radii.pill};
  background: ${(p) => (p.$host ? Colors.accent.soft : Colors.surface.mid)};
  font-size: ${Typography.size.footnote};
  font-weight: ${Typography.weight.medium};
`

const RemoveButton = styled.button`
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: ${Radii.pill};
  background: transparent;
  color: ${Colors.text.secondary};
  cursor: pointer;

  &:hover {
    background: ${Colors.surface.high};
    color: ${Colors.text.primary};
  }
`

const Centered = styled.div`
  display: grid;
  place-items: center;
  min-height: 200px;
`

const List = styled.div`
  display: grid;
  gap: ${Metrics.space.md};

  ${Media.md} {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
`

const Card = styled.article`
  display: flex;
  gap: ${Metrics.space.md};
  padding: ${Metrics.space.md};
  border: 1px solid ${Colors.border.subtle};
  border-radius: ${Radii.lg};
  background: ${Colors.surface.low};
`

const Poster = styled.button`
  flex-shrink: 0;
  width: 84px;
  aspect-ratio: 2 / 3;
  overflow: hidden;
  padding: 0;
  border: none;
  border-radius: ${Radii.md};
  background: ${Colors.surface.mid};
  color: ${Colors.text.secondary};
  font-size: ${Typography.size.caption};
  cursor: pointer;

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
`

const CardBody = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.xs};
  min-width: 0;
`

const CardTitle = styled.h2`
  font-size: ${Typography.size.callout};
  font-weight: ${Typography.weight.semibold};
`

const CardMeta = styled.p`
  color: ${Colors.text.tertiary};
  font-size: ${Typography.size.caption};
`

const Matches = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${Metrics.space.xs};
`

const MatchChip = styled.span<{ $seen: boolean }>`
  padding: ${Metrics.space.xxs} ${Metrics.space.sm};
  border-radius: ${Radii.pill};
  background: ${(p) => (p.$seen ? Colors.surface.mid : Colors.accent.soft)};
  color: ${(p) => (p.$seen ? Colors.text.tertiary : Colors.accent.text)};
  font-size: ${Typography.size.caption};
  font-weight: ${Typography.weight.medium};
`

const CardActions = styled.div`
  margin-top: auto;
  padding-top: ${Metrics.space.xs};
`

const Footer = styled.div`
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: ${Metrics.space.sm};
`

const Muted = styled.p`
  color: ${Colors.text.tertiary};
  font-size: ${Typography.size.caption};
`
