'use client'

/**
 * reusable component that validates a peanut username before rendering children
 *
 * use this when you need to:
 * - validate a username exists before showing content
 * - show consistent loading/error states during validation
 * - avoid repeating validation logic across different pages
 *
 * features:
 * - validates username via api call (HEAD request)
 * - shows loading spinner during validation
 * - shows error view if username is invalid
 * - renders children only after successful validation
 * - customizable error messages and loading styles
 *
 * example usage:
 * ```tsx
 * <ValidatedUsernameWrapper username="hugo">
 *   <PublicProfile username="hugo" />
 * </ValidatedUsernameWrapper>
 * ```
 */

import { useState, useEffect, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { lookUpPeanutUsername, type UsernameLookup } from '@/lib/validation/recipient'
import type { ValidationErrorViewProps } from '@/components/Payment/Views/Error.validation.view'
import ValidationErrorView from '@/components/Payment/Views/Error.validation.view'
import Loading from '@/components/Global/Loading'
import CenteredStatusCard from '@/components/Global/EmptyStates/CenteredStatusCard'
import { Button } from '@/components/0_Bruddle/Button'

interface ValidatedUsernameWrapperProps {
    username: string
    children: ReactNode
    errorProps?: Partial<ValidationErrorViewProps>
    loadingClassName?: string
}

export function ValidatedUsernameWrapper({
    username,
    children,
    errorProps,
    loadingClassName = 'flex min-h-inherit w-full items-center justify-center',
}: ValidatedUsernameWrapperProps) {
    const t = useTranslations('payment')
    const tCommon = useTranslations('common')
    const [lookup, setLookup] = useState<UsernameLookup | null>(null)
    // a new attempt after a failed lookup; the effect re-runs on it
    const [attempt, setAttempt] = useState(0)

    // validate username before showing children
    useEffect(() => {
        let isMounted = true
        setLookup(null)
        void lookUpPeanutUsername(username).then((result) => {
            if (isMounted) setLookup(result)
        })
        return () => {
            isMounted = false
        }
    }, [username, attempt])

    // show loading while validating
    if (lookup === null) {
        return (
            <div className={loadingClassName}>
                <Loading variant="mascot" />
            </div>
        )
    }

    // a failed lookup says nothing about the user: offer a retry, never "we don't know them"
    if (lookup === 'failed') {
        return (
            <div className="mx-auto space-y-8 h-full w-full self-center md:w-6/12">
                <CenteredStatusCard title={t('errorPage.title')} description={t('errorPage.description')}>
                    <Button
                        variant="primary"
                        shadowSize="4"
                        size="small"
                        onClick={() => setAttempt((count) => count + 1)}
                        data-testid="username-lookup-retry"
                    >
                        {tCommon('tryAgain')}
                    </Button>
                </CenteredStatusCard>
            </div>
        )
    }

    // show error if validation failed. the strings are translated at render,
    // not stored at validation time: IntlCore swaps the locale catalog in
    // asynchronously, so a stored translation could stay English on cold loads.
    if (lookup === 'unknown') {
        return (
            <div className="mx-auto space-y-8 h-full w-full self-center md:w-6/12">
                <ValidationErrorView
                    title={t('validation.unknownUser.title', { username })}
                    message={t('validation.unknownUser.message')}
                    buttonText={t('validation.unknownUser.cta')}
                    redirectTo="/home"
                    showLearnMore={false}
                    // the literal {url} placeholder is replaced by the error view, not next-intl
                    supportMessageTemplate={t('validation.unknownUser.supportTemplate')}
                    {...errorProps}
                />
            </div>
        )
    }

    return <>{children}</>
}
