'use client'

import Badge from '@/components/Global/Badges/Badge'
import { useTranslations } from 'next-intl'
import type { StatusWord } from './report'

/** Each word's badge tone: green works, blue a reviewer acts, yellow the user acts, red refused, grey nothing yet. */
const TONES = {
    available: 'completed',
    getting_ready: 'neutral',
    under_review: 'processing',
    action_needed: 'pending',
    not_approved: 'failed',
    not_set_up: 'neutral',
} as const

/** The catalog key of each word; three reuse the strings the app already has (spec 8.1). */
const KEYS = {
    available: 'kyc.setup.available',
    getting_ready: 'verification.status.gettingReady',
    under_review: 'depositAccounts.list.badgeUnderReview',
    action_needed: 'kyc.actionNeeded',
    not_approved: 'verification.status.notApproved',
    not_set_up: 'verification.status.notSetUp',
} as const

/** The pill of one of the six status words (`statusWord` in `report.ts`). Renders nothing for null. */
export function StatusPill({ word }: { word: StatusWord | null }) {
    const t = useTranslations()
    if (!word) return null
    return <Badge status={TONES[word]} customText={t(KEYS[word])} />
}
