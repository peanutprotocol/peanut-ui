'use client'

import Image from 'next/image'
import { useLocale, useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import sparkle from '@/assets/illustrations/sparkle.svg'
import star from '@/assets/illustrations/star.svg'
import PeanutMascot from '@/components/Global/PeanutMascot'
import { Button } from '@/components/0_Bruddle/Button'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import NavHeader from '@/components/Global/NavHeader'
import CopyToClipboard from '@/components/Global/CopyToClipboard'
import Badge from '@/components/Global/Badges/Badge'
import { StepTimeline } from '@/features/paperwork-verification/components/StepTimeline'
import { formatAmountNumber, formatBankAmount } from '@/utils/currency'
import { formatFeePercent } from '@/utils/fee-percent'
import { shootDoubleStarConfetti } from '@/utils/confetti'
import { accountLast4, maskedDigits } from '../accountDigits'
import { trackIbanCopied } from '../analytics'
import { EXAMPLE_AMOUNT, firstTransfer, ownerLivesAbroad } from '../firstTransfer'
import { payersSubheadingKey } from '../payersSubheading'
import type { DepositAccountView, DepositCorridor } from '../types'
import { useDepositAccountCopy } from '../useDepositAccountCopy'
import { useResidenceIso2s } from '../useResidenceIso2s'

/** The suggested first transfers, by the rail their step names: the line says when that transfer arrives. */
const ARRIVAL_CORRIDOR: Partial<Record<string, DepositCorridor>> = { sepa: 'SEPA_EU', ach: 'ACH_US' }

export function AccountOpenedScreen({ account, onContinue }: { account: DepositAccountView; onContinue: () => void }) {
    const { t, arrivalShort } = useDepositAccountCopy()
    const locale = useLocale()
    const common = useTranslations('common')
    const addMoney = useTranslations('addMoney')
    const celebrated = useRef(false)
    const [copied, setCopied] = useState(false)
    const { currency, rules, reopened } = account
    const abroad = ownerLivesAbroad(account, useResidenceIso2s())
    const transfer = abroad || reopened ? undefined : firstTransfer(account)
    const iban = transfer?.iban
    const corridor = transfer && ARRIVAL_CORRIDOR[transfer.second]
    // the USD line names wire, so an account that takes no wire gets no line
    const arrivalCorridor =
        corridor === 'ACH_US' && !account.instructions?.paymentRails.includes('wire') ? undefined : corridor
    const fee =
        transfer && rules?.feePercent
            ? addMoney('eurDepositFee', { percent: formatFeePercent(rules.feePercent) })
            : undefined

    useEffect(() => {
        if (celebrated.current) return
        celebrated.current = true
        shootDoubleStarConfetti({ origin: { x: 0.5, y: 0.4 } })
    }, [])

    // with new details it can be a new account: the provider did not reopen the old one
    const reopenedLast4 = reopened === 'same-details' ? accountLast4(account.instructions) : undefined
    const heading = reopenedLast4
        ? t('opened.reopenedWithDigits', { currency, digits: maskedDigits(reopenedLast4) })
        : t(reopened === 'same-details' ? 'opened.reopened' : 'opened.heading', { currency })
    // whoever paid into the old account has its details: whether they still work comes before anything else
    const body = reopened
        ? t(reopened === 'same-details' ? 'opened.sameDetails' : 'opened.newDetails')
        : t(abroad && rules ? payersSubheadingKey(rules) : 'opened.body')
    // A bare dollar sign can mean pesos in the Spanish locales.
    const amount = {
        amount:
            currency === 'USD' && locale !== 'en'
                ? `USD ${formatAmountNumber(EXAMPLE_AMOUNT)}`
                : formatBankAmount(EXAMPLE_AMOUNT, currency),
    }
    return (
        <PageStack gap="6" className={transfer ? '[@media(max-height:659px)]:gap-3' : undefined}>
            <NavHeader title={t('title')} hideBackBtn titleClassName="py-2 text-heading-xs md:py-1 md:text-heading-s" />
            <PageStack.Center className="items-center text-center [@media(max-height:659px)]:gap-4">
                {transfer ? (
                    <div className="flex w-full flex-col items-center gap-3 [@media(max-height:659px)]:gap-2">
                        <div
                            className={`relative h-24 w-52 [@media(max-height:659px)]:h-12 [@media(max-height:659px)]:w-32 [@media(min-height:701px)]:h-32 ${fee ? '[@media(max-height:599px)]:hidden' : ''}`}
                        >
                            <PeanutMascot pose="pointing-down" alt="" className="size-full" />
                            <Image src={star} alt="" className="absolute top-1/2 left-0 w-7 -rotate-12" />
                            <Image src={star} alt="" className="absolute top-2 right-3 w-5 rotate-12" />
                            <Image src={sparkle} alt="" className="absolute top-1 left-5 w-6 -rotate-12" />
                        </div>
                        <h1 data-testid="account-opened" className="flex">
                            <Badge status="completed" size="medium" customText={heading} />
                        </h1>
                        <h2 className="text-heading-m [@media(max-height:659px)]:text-heading-s">
                            {t(`opened.${transfer.title}`, amount)}
                        </h2>
                        <StepTimeline
                            className="w-full px-2 [&>li:first-child]:min-h-12 [&>li:first-child]:pb-4"
                            doneLabel={common('done')}
                            rows={[
                                {
                                    key: 'details',
                                    label: copied ? t('opened.ibanCopied') : t(`opened.${transfer.first}`),
                                    state: copied ? 'done' : 'current',
                                },
                                {
                                    key: 'send',
                                    label: t(`opened.${transfer.second}`, amount),
                                    state: copied ? 'current' : 'next',
                                },
                            ]}
                        />
                        {arrivalCorridor && (
                            <p className="text-body-s text-foreground-secondary">{arrivalShort(arrivalCorridor)}</p>
                        )}
                        {fee && <p className="text-body-s text-foreground-secondary">{fee}</p>}
                    </div>
                ) : (
                    <>
                        <PeanutMascot
                            pose="cheering"
                            alt=""
                            className="size-[200px] [@media(max-height:659px)]:size-28"
                        />
                        <TitleBlock
                            size="s"
                            title={
                                <h1 data-testid="account-opened" className="text-balance">
                                    {heading}
                                </h1>
                            }
                            description={body}
                        />
                    </>
                )}
                <div className="flex w-full flex-col gap-3">
                    {iban && (
                        <CopyToClipboard
                            type="button"
                            className="w-full"
                            buttonVariant="primary"
                            label={t('opened.copyIban')}
                            textToCopy={iban}
                            onCopy={() => {
                                setCopied(true)
                                trackIbanCopied('SEPA_EU')
                            }}
                        />
                    )}
                    <Button variant={iban ? 'secondary' : 'primary'} className="w-full" onClick={onContinue}>
                        {t('opened.cta')}
                    </Button>
                </div>
            </PageStack.Center>
        </PageStack>
    )
}
