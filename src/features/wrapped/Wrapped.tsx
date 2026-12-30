'use client'

import { useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/context/authContext'
import { useSafeBack } from '@/hooks/useSafeBack'
import { avatarSrc, letterAvatarSrc } from '@/components/Avatar/avatar.utils'
import { Button } from '@/components/0_Bruddle/Button'
import { claimWrappedBadge } from '@/services/wrapped-badge'
import { updateUserPreferences } from '@/utils/general.utils'
import { jumpBackHome } from './giftJump'
import { badgeCode, badgeTitle } from './story'
import { useWrappedFacts } from './useWrappedFacts'
import { Decal } from './Artwork'
import { Story } from './StoryScreen'
import styles from './wrapped.module.css'

export function Wrapped() {
    const t = useTranslations('wrapped')
    const { user, fetchUser } = useAuth()
    const { facts, unwrap, error, tooLong, retry, ineligible } = useWrappedFacts()
    const back = useSafeBack('/home')
    const exit = useCallback(() => void jumpBackHome(back), [back])
    const userId = user?.user.userId
    const opened = useCallback(() => {
        unwrap()
        updateUserPreferences(userId, { wrappedOpened: true })
    }, [unwrap, userId])
    const code = facts && badgeCode(facts)
    const badge = badgeTitle(user?.user.badges)
    const claim = useCallback(async () => {
        if (code && !badge && (await claimWrappedBadge(code))) await fetchUser()
    }, [code, badge, fetchUser])
    if (ineligible || !facts || !user)
        return (
            <div className={styles.feedback}>
                <Decal src="/wrapped/gift.webp" spot="loading" />
                <p role="status">{t(ineligible ? 'later' : tooLong ? 'tooLong' : error ? 'error' : 'loading')}</p>
                {error && !tooLong && <Button onClick={retry}>{t('retry')}</Button>}
                <Button variant={ineligible || tooLong ? 'primary' : 'secondary'} onClick={exit}>
                    {t('back')}
                </Button>
            </div>
        )
    // bundled art only: a poster with a picture from another host cannot be exported
    const avatar = avatarSrc(user.user.avatarKey) ?? letterAvatarSrc(user.user.username)
    return (
        <Story
            key={user.user.userId}
            facts={facts}
            avatar={avatar}
            badge={badge}
            exit={exit}
            onOpen={opened}
            onFinish={claim}
        />
    )
}
