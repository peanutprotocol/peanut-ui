'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { Toggle } from '@/components/0_Bruddle/Toggle'
import { useAuth } from '@/context/authContext'
import { type AdMeasurement, getAdMeasurement, setAdMeasurement } from '@/services/ad-measurement'
import { isIOSNative } from '@/utils/capacitor'
import { isDemoMode } from '@/utils/demo'

/** On every client, so an enrolled account can always opt out. */
export function AdMeasurementSetting() {
    const userId = useAuth().user?.user.userId
    return userId && !isDemoMode() ? <AdMeasurementControl key={userId} userId={userId} /> : null
}

function AdMeasurementControl({ userId }: { userId: string }) {
    const t = useTranslations('settings.adMeasurement')
    const [state, setState] = useState<AdMeasurement | null>(null)
    const [saving, setSaving] = useState(false)
    const [failed, setFailed] = useState(false)

    const iosOptOutOnly = isIOSNative()

    useEffect(() => {
        let active = true
        // Nothing shows while the answer is unknown (offline, an API without
        // the route), or when the switch could not work for this account.
        // On iOS native, Apple ATT forbids custom tracking opt-in controls:
        // show the toggle only when already enabled so the user can opt out.
        getAdMeasurement(userId).then(
            (answer) => {
                if (active && (answer.enabled || (!iosOptOutOnly && answer.available))) setState(answer)
            },
            () => undefined
        )
        return () => {
            active = false
        }
    }, [iosOptOutOnly, userId])

    const save = async (enabled: boolean) => {
        if (enabled && iosOptOutOnly) return
        setSaving(true)
        setFailed(false)
        try {
            // The server's answer is the truth, also when it refuses an opt-in.
            setState(await setAdMeasurement(userId, enabled))
        } catch {
            setFailed(true)
        } finally {
            setSaving(false)
        }
    }

    if (!state) return null
    return (
        <div className="space-y-2">
            <ListGroup>
                <ListItem
                    title={t('title')}
                    body={t('body')}
                    bodyWrap
                    trailing={
                        <Toggle
                            aria-label={t('title')}
                            checked={state.enabled}
                            disabled={saving || (!state.enabled && (iosOptOutOnly || !state.available))}
                            onChange={(enabled) => void save(enabled)}
                        />
                    }
                />
            </ListGroup>
            {failed && (
                <p role="alert" className="text-body-s text-foreground-secondary">
                    {t('saveFailed')}
                </p>
            )}
        </div>
    )
}
