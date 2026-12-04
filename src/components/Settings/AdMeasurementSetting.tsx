'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { Toggle } from '@/components/0_Bruddle/Toggle'
import { useAuth } from '@/context/authContext'
import { useSessionFence } from '@/hooks/useSessionFence'
import {
    getAdMeasurement,
    setAdMeasurement,
    startXAppMeasurement,
    supportsXAppMeasurement,
} from '@/services/x-app-measurement'

export function AdMeasurementSetting() {
    return supportsXAppMeasurement() ? <AdMeasurementControl /> : null
}

function AdMeasurementControl() {
    const userId = useAuth().user?.user.userId
    const t = useTranslations('settings.adMeasurement')
    const [choice, setChoice] = useState<{ enabled: boolean; eligible: boolean } | null>(null)
    const [error, setError] = useState(false)
    const [saving, setSaving] = useState(false)
    const savingRef = useRef(false)
    const captureSession = useSessionFence()

    useEffect(() => {
        setChoice(null)
        setError(false)
        setSaving(false)
        savingRef.current = false
        if (!userId || !supportsXAppMeasurement()) return
        let active = true
        Promise.all([getAdMeasurement(userId), startXAppMeasurement()]).then(
            ([enabled, installationId]) => {
                if (active && (enabled || installationId)) setChoice({ enabled, eligible: !!installationId })
            },
            // Until eligibility is known there is no setting to show. A
            // disabled rollout must not add an error to every Android profile.
            () => undefined
        )
        return () => {
            active = false
        }
    }, [userId])

    const save = async (enabled: boolean) => {
        if (!userId || !choice || savingRef.current) return
        const session = captureSession()
        savingRef.current = true
        setSaving(true)
        setError(false)
        try {
            if (session.ready) await session.ready
            if (!session.current()) return
            const actual = await setAdMeasurement(userId, enabled)
            if (!session.current()) return
            if (actual !== enabled) throw new Error('Choice was not saved')
            setChoice({ ...choice, enabled: actual })
        } catch {
            if (session.current()) setError(true)
        } finally {
            savingRef.current = false
            if (session.current()) setSaving(false)
        }
    }

    if (!choice && !error) return null
    return (
        <div className="space-y-2">
            {choice && (
                <ListGroup>
                    <ListItem
                        title={t('title')}
                        body={t('body')}
                        bodyWrap
                        trailing={
                            <Toggle
                                aria-label={t('title')}
                                checked={choice.enabled}
                                disabled={saving || (!choice.enabled && !choice.eligible)}
                                onChange={(enabled) => void save(enabled)}
                            />
                        }
                    />
                </ListGroup>
            )}
            {error && (
                <p role="alert" className="text-body-s text-foreground-secondary">
                    {t('saveFailed')}
                </p>
            )}
        </div>
    )
}
