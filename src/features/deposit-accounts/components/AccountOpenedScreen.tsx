'use client'

import { useTranslations } from 'next-intl'
import { useEffect, useRef } from 'react'
import PeanutMascot from '@/components/Global/PeanutMascot'
import { Button } from '@/components/0_Bruddle/Button'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import NavHeader from '@/components/Global/NavHeader'
import CopyToClipboard from '@/components/Global/CopyToClipboard'
import { parseFiniteNumber } from '@/lib/money'
import { formatBankAmount } from '@/utils/currency'
import { formatFeePercent } from '@/utils/fee-percent'
import { shootDoubleStarConfetti } from '@/utils/confetti'
import { trackIbanCopied } from '../analytics'
import { corridorFromRailId } from '../rails'
import type { DepositAccountView } from '../types'
import { useDepositAccountCopy } from '../useDepositAccountCopy'

const EXAMPLE_AMOUNT = 20

// Leave the full instructions in charge when an example could skip a reference,
// a limit or a beneficiary other than the account holder.
function firstTransfer({ currency, railId, instructions, matching, rules }: DepositAccountView) {
    if (!instructions || instructions.depositMessage || matching.nameOnAccount !== 'user') return
    if (!rules?.ownAccount.allowed || rules.ownAccount.max || rules.max || rules.monthlyLimit) return
    if (
        rules.min &&
        (rules.min.currency !== currency || (parseFiniteNumber(rules.min.amount) ?? Infinity) > EXAMPLE_AMOUNT)
    )
        return

    if (rules.feePercent && (currency !== 'EUR' || parseFiniteNumber(rules.feePercent) === null)) return

    const corridor = corridorFromRailId(railId)
    const { paymentRails, accountNumber, routingNumber } = instructions
    if (corridor === 'SEPA_EU' && currency === 'EUR' && paymentRails.includes('sepa')) {
        const iban = instructions.iban?.replace(/\s/g, '')
        if (iban) return { corridor, iban } as const
    }
    if (
        corridor === 'ACH_US' &&
        currency === 'USD' &&
        paymentRails.includes('ach_push') &&
        accountNumber?.trim() &&
        routingNumber?.trim()
    ) {
        return { corridor } as const
    }
    return undefined
}

export function AccountOpenedScreen({ account, onContinue }: { account: DepositAccountView; onContinue: () => void }) {
    const { t } = useDepositAccountCopy()
    const addMoney = useTranslations('addMoney')
    const celebrated = useRef(false)
    const { currency, rules } = account
    const transfer = firstTransfer(account)
    const fee =
        transfer && rules?.feePercent
            ? addMoney('eurDepositFee', { percent: formatFeePercent(rules.feePercent) })
            : undefined
    const description = transfer
        ? t(transfer.corridor === 'SEPA_EU' ? 'opened.sepa' : 'opened.ach', {
              amount: formatBankAmount(EXAMPLE_AMOUNT, currency),
          })
        : t('opened.body')

    useEffect(() => {
        if (celebrated.current) return
        celebrated.current = true
        shootDoubleStarConfetti({ origin: { x: 0.5, y: 0.4 } })
    }, [])

    return (
        <PageStack gap="6">
            <NavHeader title={t('title')} hideBackBtn />
            <PageStack.Center className="items-center text-center">
                <PeanutMascot
                    pose="cheering"
                    alt=""
                    className={
                        fee
                            ? 'size-40 [@media(max-height:659px)]:size-20'
                            : 'size-[200px] [@media(max-height:659px)]:size-28'
                    }
                />
                <TitleBlock
                    size="s"
                    title={<h1 data-testid="account-opened">{t('opened.heading', { currency })}</h1>}
                    description={description}
                >
                    {fee && <p className="text-body-s text-foreground-secondary">{fee}</p>}
                </TitleBlock>
                <div className="flex w-full flex-col gap-3">
                    {transfer?.iban && (
                        <CopyToClipboard
                            type="button"
                            className="w-full"
                            buttonVariant="primary"
                            label={t('opened.copyIban')}
                            textToCopy={transfer.iban}
                            onCopy={() => trackIbanCopied(transfer.corridor)}
                        />
                    )}
                    <Button variant={transfer?.iban ? 'secondary' : 'primary'} className="w-full" onClick={onContinue}>
                        {t('opened.cta')}
                    </Button>
                </div>
            </PageStack.Center>
        </PageStack>
    )
}
