import { EmptyState } from '@wtw/ui'
import { useI18n } from '../i18n/I18nProvider.tsx'

export function SearchScreen() {
  const { t } = useI18n()
  return (
    <EmptyState icon="search" title={t('search.title')} description={t('search.description')} />
  )
}
