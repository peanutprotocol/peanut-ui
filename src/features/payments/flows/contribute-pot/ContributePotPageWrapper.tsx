'use client'

/**
 * wrapper component for ContributePotPage
 *
 * handles async request fetching before rendering the actual flow.
 * shows loading/error states while fetching.
 *
 * used by: /[...recipient]?id=xyz route when id param is a request pot uuid
 */

import { ContributePotPage } from './ContributePotPage'
import CenteredStatusCard from '@/components/Global/EmptyStates/CenteredStatusCard'
import { Button } from '@/components/0_Bruddle/Button'
import { requestsApi } from '@/services/requests'
import { apiErrorStatus } from '@/services/api-error'
import Loading from '@/components/Global/Loading'
import NavHeader from '@/components/Global/NavHeader'
import { useSafeBack } from '@/hooks/useSafeBack'
import { useEffect, useState } from 'react'
import { type TRequestResponse } from '@/services/services.types'
import { useTranslations } from 'next-intl'

interface ContributePotPageWrapperProps {
    requestId: string
}

// what the read answered: only the API's 404 means the request does not exist
type RequestRead =
    | { kind: 'loading' }
    | { kind: 'notFound' }
    | { kind: 'failed' }
    | { kind: 'loaded'; request: TRequestResponse }

export function ContributePotPageWrapper({ requestId }: ContributePotPageWrapperProps) {
    const onBack = useSafeBack('/home')
    const t = useTranslations('payment')
    const tCommon = useTranslations('common')
    const [read, setRead] = useState<RequestRead>({ kind: 'loading' })
    // a new attempt after a failed read; the effect re-runs on it
    const [attempt, setAttempt] = useState(0)

    // fetch request details
    useEffect(() => {
        if (!requestId) {
            setRead({ kind: 'notFound' })
            return
        }

        let isCurrent = true
        setRead({ kind: 'loading' })

        requestsApi
            .get(requestId)
            .then((request) => {
                if (!isCurrent) return
                // a body without a status is a broken answer, not a closed request
                setRead(typeof request?.status === 'string' ? { kind: 'loaded', request } : { kind: 'failed' })
            })
            .catch((err) => {
                console.error('failed to fetch request:', err)
                if (isCurrent) setRead({ kind: apiErrorStatus(err) === 404 ? 'notFound' : 'failed' })
            })
        return () => {
            isCurrent = false
        }
    }, [requestId, attempt])

    // loading state
    if (read.kind === 'loading') {
        return (
            <div className="flex min-h-inherit w-full flex-col gap-4">
                <NavHeader title={t('headers.pay')} onPrev={onBack} />
                <div className="flex flex-grow flex-col items-center justify-center gap-4 py-8">
                    <Loading variant="mascot" />
                </div>
            </div>
        )
    }

    // error state — centered card (ruled 2026-09-03: no more lone top banner)
    if (read.kind === 'notFound') {
        return (
            <div className="flex min-h-inherit w-full flex-col gap-4">
                <NavHeader title={t('headers.pay')} onPrev={onBack} />
                <div className="flex flex-grow flex-col justify-center py-8">
                    <CenteredStatusCard
                        tone="neutral"
                        pose="worried"
                        title={t('errors.requestNotFoundTitle')}
                        description={t('errors.requestNotFoundDescription')}
                    />
                </div>
            </div>
        )
    }

    // a failed read says nothing about the request: offer a retry
    if (read.kind === 'failed') {
        return (
            <div className="flex min-h-inherit w-full flex-col gap-4">
                <NavHeader title={t('headers.pay')} onPrev={onBack} />
                <div className="flex flex-grow flex-col justify-center py-8">
                    <CenteredStatusCard title={t('errorPage.title')} description={t('errorPage.description')}>
                        <Button
                            variant="primary"
                            shadowSize="4"
                            size="small"
                            onClick={() => setAttempt((count) => count + 1)}
                            data-testid="request-read-retry"
                        >
                            {tCommon('tryAgain')}
                        </Button>
                    </CenteredStatusCard>
                </div>
            </div>
        )
    }

    const { request } = read

    // a closed request takes no more money: the requester closed it, or it was
    // paid. Without this the payer still got the amount field and every pay
    // button, and could pay the remainder of a request the requester had closed.
    // anything but OPEN is closed, so an unexpected status never reaches the pay flow.
    if (request.status !== 'OPEN') {
        return (
            <div className="flex min-h-inherit w-full flex-col gap-4">
                <NavHeader title={t('headers.pay')} onPrev={onBack} />
                <div className="flex flex-grow flex-col justify-center py-8">
                    <CenteredStatusCard tone="neutral" pose="worried" title={t('errors.requestClosedTitle')} />
                </div>
            </div>
        )
    }

    return <ContributePotPage request={request} />
}
