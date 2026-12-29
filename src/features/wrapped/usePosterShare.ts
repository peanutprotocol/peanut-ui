import { useTranslations } from 'next-intl'
import { ANALYTICS_EVENTS, REFERRAL_SOURCES, SHARE_CHANNELS } from '@/constants/analytics.consts'
import { useAppOrigin } from '@/hooks/useAppOrigin'
import { generateInviteCodeLink } from '@/utils/general.utils'
import { captureShareEvent } from '@/utils/share-events.utils'
import type { Card } from './journey'

/** The message that goes beside a shared poster, with the member's invite link, and the event that counts it. */
export function usePosterShare(card: Card, quiz: boolean, username: string | null) {
    const t = useTranslations('wrapped')
    const origin = useAppOrigin()
    const link = username ? generateInviteCodeLink(username, REFERRAL_SOURCES.WRAPPED, origin).inviteLink : origin
    // "¿Un café?" already ends its sentence
    const titled = (title: string) => t('shareTitle', { title, link }).replace('?.', '?')
    let text = t('shareYear', { link })
    if (card === 'stamps') text = quiz ? t('shareQuiz', { link }) : titled(t('stamps'))
    else if (typeof card !== 'object' && card !== 'question') text = titled(t(`title.${card}`))
    return {
        text,
        onShared: () =>
            captureShareEvent(ANALYTICS_EVENTS.INVITE_LINK_SHARED, {
                source: REFERRAL_SOURCES.WRAPPED,
                link_type: username ? 'invite_code' : 'none',
                channel: SHARE_CHANNELS.NATIVE_SHARE,
            }),
    }
}
