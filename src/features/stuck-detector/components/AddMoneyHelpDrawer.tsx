'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { NumberedList } from '@/components/0_Bruddle/NumberedList'
import { StuckDrawerShell } from './StuckDrawerShell'

interface AddMoneyHelpDrawerProps {
    open: boolean
    /** The ARS corridor shows a CBU (and takes an alias); every other bank corridor shows an account number or IBAN. */
    isArsCorridor: boolean
    onClose: () => void
    onContactSupport: (topic: string) => void
}

export function AddMoneyHelpDrawer({ open, isArsCorridor, onClose, onContactSupport }: AddMoneyHelpDrawerProps) {
    const t = useTranslations('stuckBuddy')
    const tCommon = useTranslations('common')

    return (
        <StuckDrawerShell
            open={open}
            onClose={onClose}
            icon="question-mark"
            iconColor="blue"
            title={t('drawers.addMoney.title')}
            description={t('drawers.addMoney.description')}
            testId="stuck-drawer-add_money"
        >
            <NumberedList
                items={[
                    t(isArsCorridor ? 'drawers.addMoney.step1Ars' : 'drawers.addMoney.step1'),
                    t('drawers.addMoney.step2'),
                    t('drawers.addMoney.step3'),
                ]}
            />
            <div className="flex w-full flex-col items-center gap-6 pt-2">
                <Button
                    className="w-full justify-center"
                    onClick={() => {
                        onContactSupport(t('supportTopics.addMoney'))
                        onClose()
                    }}
                    data-testid="stuck-drawer-primary"
                >
                    {t('drawers.addMoney.primaryCta')}
                </Button>
                <LinkButton onClick={onClose}>{tCommon('maybeLater')}</LinkButton>
            </div>
        </StuckDrawerShell>
    )
}
