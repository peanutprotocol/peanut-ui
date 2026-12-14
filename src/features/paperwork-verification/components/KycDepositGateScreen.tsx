'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { Card } from '@/components/0_Bruddle/Card'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import ProgressBar from '@/components/0_Bruddle/ProgressBar'
import { Icon } from '@/components/Global/Icons/Icon'
import NavHeader from '@/components/Global/NavHeader'
import { useAuth } from '@/context/authContext'
import { formatGateUsd, gateUsdLeft, type KycDepositGate } from '../kycDepositGate'
import { useInsetColor } from '../useInsetColor'

/**
 * The deposit before the first ID check (temporary, kycDepositGate.ts): the user adds money first, and it stays
 * theirs. Once /users/me reports enough in, /verify shows the normal ID-check entry instead.
 */
export function KycDepositGateScreen({ gate, onBack }: { gate: KycDepositGate; onBack: () => void }) {
    const t = useTranslations('kyc.depositGate')
    const tScreen = useTranslations('verification.screen')
    const router = useRouter()
    const { fetchUser } = useAuth()
    useInsetColor(false)

    // the screen may open on a refusal the cached user does not know yet: read the amounts again
    useEffect(() => {
        void Promise.resolve(fetchUser()).catch(() => null)
    }, [fetchUser])

    const required = formatGateUsd(gate.requiredUsd)
    const added = formatGateUsd(gate.depositedUsd)
    const left = formatGateUsd(gateUsdLeft(gate))
    const partly = gate.depositedUsd > 0
    const percent = gate.requiredUsd > 0 ? (gate.depositedUsd / gate.requiredUsd) * 100 : 0

    return (
        <div className="flex min-h-[calc(100dvh_-_var(--safe-top)_-_var(--safe-bottom))] w-full flex-col bg-background-page px-6 pt-4 pb-6">
            <PageStack gap="6" className="flex-1">
                <NavHeader title={tScreen('idCheckTitle')} onPrev={onBack} />
                <div className="flex flex-col items-center gap-4 text-center">
                    <IconBubble icon="plus" color="yellow" size="l" />
                    <h1 className="text-heading-s text-foreground-primary">
                        {partly ? t('titleMore', { left }) : t('title', { required })}
                    </h1>
                    <p className="text-body-s text-foreground-secondary">
                        {partly ? t('bodyMore', { added, left }) : t('body', { required })}
                    </p>
                </div>
                <Card className="gap-3 p-4">
                    <div className="flex items-center justify-between text-body-s">
                        <span className="text-foreground-primary">{t('progress', { added, required })}</span>
                        <span className="text-foreground-secondary">{t('toGo', { left })}</span>
                    </div>
                    <ProgressBar value={percent} fillClassName="bg-background-icon-bubble-yellow" />
                </Card>
                <ul className="flex flex-col gap-3">
                    {[t('staysYours', { required }), t('notAFee'), t('opensRightAway', { required })].map((line) => (
                        <li key={line} className="flex items-start gap-3 text-body-s text-foreground-primary">
                            <Icon name="check" size={20} className="shrink-0" />
                            <span>{line}</span>
                        </li>
                    ))}
                </ul>
                <p className="text-body-xs text-foreground-secondary">{t('note')}</p>
                <PageStack.Footer className="items-center">
                    <Button
                        variant="primary"
                        className="w-full"
                        onClick={() => router.push('/add-money/crypto')}
                        data-testid="kyc-deposit-gate-add-money"
                    >
                        {partly ? t('addMore', { left }) : t('addMoney')}
                    </Button>
                    <LinkButton onClick={onBack}>{t('notNow')}</LinkButton>
                </PageStack.Footer>
            </PageStack>
        </div>
    )
}
