'use client'

import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { Section } from '@/components/0_Bruddle/Section'
import { cardStatusWord, offeredStatusWord, UNKNOWN_REPORT, type StatusWord } from '@/features/kyc-features/report'
import { StatusPill } from '@/features/kyc-features/StatusPill'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useTranslations } from 'next-intl'
import { useAccountsDrawerModel } from '../useAccountsDrawerModel'
import { useVerificationDrawer, type VerificationDrawer } from '../verificationDrawerParams'

interface MethodRow {
    drawer: Extract<VerificationDrawer, 'accounts' | 'qr' | 'card' | 'crypto'>
    title: string
    concept: keyof typeof CONCEPT_ICONS
    /** null: not offered where the user lives, so the row is not shown */
    word: StatusWord | null
}

/**
 * "Payment methods" on the Verification screen (spec 4.3): Accounts, QR payments, Peanut Card and
 * Crypto, each a name and one pill. A tap opens the row's drawer through the URL. The Accounts pill
 * is the Accounts drawer's own (spec 4.3, 9.7: Available while one account works).
 */
export function VerificationPaymentMethods() {
    const t = useTranslations()
    const { capabilities, isLoading } = useCapabilities()
    const { model } = useAccountsDrawerModel(true)
    const { open } = useVerificationDrawer()
    const report = capabilities.features ?? UNKNOWN_REPORT
    const rows: MethodRow[] = [
        { drawer: 'accounts', title: t('depositAccounts.list.heldTitle'), concept: 'bank', word: model?.word ?? null },
        { drawer: 'qr', title: t('kyc.documents.qr'), concept: 'qrPay', word: offeredStatusWord(report.qr) },
        { drawer: 'card', title: t('card.entry.navTitle'), concept: 'card', word: cardStatusWord(report.card) },
        // crypto needs no ID check and no approval
        { drawer: 'crypto', title: t('verification.drawers.cryptoTitle'), concept: 'crypto', word: 'available' },
    ]
    // while the report loads, every row is shown without a pill: a guess would flash a wrong word
    const shown = isLoading ? rows : rows.filter((row) => row.drawer === 'accounts' || row.word)
    return (
        <Section title={t('profile.menu.paymentMethods')}>
            <ListGroup>
                {shown.map((row) => (
                    <ListItem
                        key={row.drawer}
                        leading={<IconBubble {...CONCEPT_ICONS[row.concept]} size="s" />}
                        title={row.title}
                        trailing={isLoading ? undefined : <StatusPill word={row.word} />}
                        chevron
                        onClick={() => open(row.drawer)}
                        data-testid={`verification-row-${row.drawer}`}
                    />
                ))}
            </ListGroup>
        </Section>
    )
}
