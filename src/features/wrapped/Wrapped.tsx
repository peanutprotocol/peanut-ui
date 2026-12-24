'use client'

import { useEffect } from 'react'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/context/authContext'
import { useSafeBack } from '@/hooks/useSafeBack'
import { acquireBottomNavHide } from '@/utils/bottom-nav-visibility'
import { avatarSrc } from '@/components/Avatar/avatar.utils'
import { Button } from '@/components/0_Bruddle/Button'
import { eligibleForWrapped } from './season'
import { useWrappedFacts } from './useWrappedFacts'
import { Decal } from './Artwork'
import { Story } from './StoryScreen'
import styles from './wrapped.module.css'

export function Wrapped() {
    const t = useTranslations('wrapped')
    const { user } = useAuth()
    const { facts, error, retry } = useWrappedFacts()
    const exit = useSafeBack('/home')
    useEffect(() => acquireBottomNavHide(), [])
    if (user && !eligibleForWrapped(user.user.createdAt))
        return (
            <div className={styles.feedback}>
                <Decal src="/wrapped/gift.webp" />
                <p>{t('later')}</p>
                <Button onClick={exit}>{t('back')}</Button>
            </div>
        )
    if (!facts || !user)
        return (
            <div className={styles.feedback}>
                <Decal src="/wrapped/gift.webp" />
                <p role="status">{error ? t('error') : t('loading')}</p>
                {error && <Button onClick={retry}>{t('retry')}</Button>}
                <Button variant="secondary" onClick={exit}>
                    {t('back')}
                </Button>
            </div>
        )
    const avatar = avatarSrc(user.user.avatarKey)
    return <Story key={user.user.userId} facts={facts} avatar={avatar} exit={exit} />
}
