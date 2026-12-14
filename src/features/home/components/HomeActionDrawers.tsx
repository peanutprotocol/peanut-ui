'use client'

import { Drawer, DrawerContent, DrawerTitle } from '@/components/Global/Drawer'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { BridgeTosStep } from '@/components/Kyc/BridgeTosStep'
import { USER } from '@/constants/query.consts'
import { useHomeDrawer, type HomeDrawer } from '../useHomeDrawer'
import { homeDrawerOptions } from '../home-drawer-options'
import { useQueryClient } from '@tanstack/react-query'
import { parseAsString, useQueryState } from 'nuqs'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { DEPOSIT_RAILS } from '@/features/deposit-accounts/rails'
import { DEPOSIT_ACCOUNTS_QUERY_KEY } from '@/features/deposit-accounts/useDepositAccounts'
import { useDepositAccountsEnabled } from '@/features/deposit-accounts/useDepositAccountsEnabled'
import { readLastDepositMethod } from '@/features/add-money/lastUsedAddMethod'
import type { useAddMoneyReadiness } from '@/features/add-money/useAddMoneyReadiness'
import { AddMoneyMethodList } from '@/features/add-money/AddMoneyMethodList'
import { corridorOf } from '@/features/verification/accountsDrawerModel'
import { openBrazilPausedDrawer } from '@/features/brazil-pause/brazil-paused-drawer-store'
import { pixSendTarget, type PixSendTarget } from '@/features/pix/pixRoute.utils'
import { usePixSendState } from '@/features/pix/usePixSendState'
import { readReturnTo, RETURN_TO_PARAM, withReturnTo } from '@/utils/return-to.utils'

/**
 * home IA bottom drawers (figma boards 17831:79186 / 17830:76839): the Add and
 * Send quick actions open a drawer with routing options instead of navigating.
 * open state is url-backed via useHomeDrawer (?drawer=add|send).
 */
export function HomeActionDrawers({
    addMoney,
}: {
    addMoney: Pick<ReturnType<typeof useAddMoneyReadiness>, 'entry' | 'isLoading'>
}) {
    const [drawer, setDrawer] = useHomeDrawer()
    const queryClient = useQueryClient()
    const t = useTranslations('home.drawers')
    const tNav = useTranslations('navigation')
    const tAddMethods = useTranslations('addMoney.methods')
    const tSendMethods = useTranslations('send.methods')
    const router = useRouter()
    const { offered: pixSendOffered, pixKeySend } = usePixSendState()
    // Carry origins from existing Add drawer links into the chosen destination.
    const [returnTo, setReturnTo] = useQueryState(RETURN_TO_PARAM, parseAsString)
    const origin = readReturnTo(new URLSearchParams(returnTo ? { returnTo } : {}), '/home')
    // keep the last open drawer rendered through vaul's exit animation so the
    // sheet doesn't empty mid-slide when the url param clears
    const lastDrawerRef = useRef<HomeDrawer | null>(null)
    if (drawer) lastDrawerRef.current = drawer
    const content = drawer ?? lastDrawerRef.current
    const depositAccounts = useDepositAccountsEnabled()
    const redirecting = useRef(false)
    const navigating = useRef(false)
    // One-tap Bridge ToS modal when the bank row only needs terms acceptance.
    const [tosTarget, setTosTarget] = useState<{ country?: string; actionKey?: string } | null>(null)
    const suppressAdd = drawer === 'add' && addMoney.entry === 'picker'
    const staleAdd = suppressAdd && !addMoney.isLoading
    useEffect(() => {
        if (staleAdd && !redirecting.current) {
            redirecting.current = true
            void Promise.all([setDrawer(null), setReturnTo(null)]).then(() =>
                router.replace(origin ? withReturnTo('/add-money', origin) : '/add-money')
            )
        }
        if (drawer !== 'add') redirecting.current = false
    }, [drawer, staleAdd, origin, router, setDrawer, setReturnTo])
    // the Add drawer shows the Add picker's rows (TASK-25133, spec 6.5); Send prepends Pix when capabilities offer it (TASK-25988)
    const baseOptions = (content && content !== 'add' ? homeDrawerOptions(content, depositAccounts) : []).map(
        (option) => {
            const href = origin ? withReturnTo(option.href, origin) : option.href
            return {
                key: option.key,
                leading: <IconBubble {...CONCEPT_ICONS[option.concept]} size="s" />,
                title: t(option.titleKey),
                body: option.bodyKey ? t(option.bodyKey) : undefined,
                action: { kind: 'push' as const, href } as PixSendTarget,
            }
        }
    )
    const pixSendOption =
        content === 'send' && pixSendOffered
            ? (() => {
                  const target = pixSendTarget(pixKeySend)
                  return {
                      key: 'pix',
                      leading: <IconBubble {...CONCEPT_ICONS.pix} size="s" />,
                      title: tAddMethods('pix'),
                      body: tSendMethods('pixKeyDescription'),
                      action:
                          target.kind === 'push'
                              ? ({
                                    kind: 'push',
                                    href: origin ? withReturnTo(target.href, origin) : target.href,
                                } as PixSendTarget)
                              : target,
                  }
              })()
            : null
    const options = pixSendOption ? [pixSendOption, ...baseOptions] : baseOptions
    // Clear Home's drawer state before leaving so Back lands on closed Home.
    const closeHomeDrawer = () => Promise.all([setDrawer(null), setReturnTo(null)])

    const navigate = async (option: { action: PixSendTarget }) => {
        if (navigating.current) return
        navigating.current = true
        try {
            await closeHomeDrawer()
            if (option.action.kind === 'paused-drawer') {
                openBrazilPausedDrawer(option.action.block)
            } else {
                router.push(option.action.href)
            }
        } finally {
            navigating.current = false
        }
    }

    return (
        <>
            <Drawer
                open={drawer !== null && !suppressAdd}
                onOpenChange={(isOpen) => !isOpen && setDrawer(null)}
                hideBottomNav
            >
                <DrawerContent className="pb-2">
                    {content && (
                        <div className="flex flex-col gap-4">
                            <DrawerTitle className="text-center text-heading-s text-foreground-primary">
                                {tNav(content)}
                            </DrawerTitle>
                            {content === 'add' ? (
                                // an Add row returns to its origin, else Home; the bank hub keeps only a real origin.
                                // The method of the last completed deposit leads, with a "Last used" pill.
                                <AddMoneyMethodList
                                    returnTo={origin ?? '/home'}
                                    bankReturnTo={origin}
                                    lastUsed={{ method: readLastDepositMethod(), label: t('lastUsed') }}
                                    testIdPrefix="home-drawer-add"
                                    inDrawer
                                    onLeave={closeHomeDrawer}
                                    onAcceptTerms={({ currency, actionKey }) => {
                                        const corridor = currency ? corridorOf(currency) : undefined
                                        setTosTarget({
                                            country: corridor
                                                ? DEPOSIT_RAILS[corridor].flagIso2.toUpperCase()
                                                : undefined,
                                            actionKey,
                                        })
                                    }}
                                />
                            ) : (
                                <ListGroup>
                                    {options.map((option) => (
                                        <ListItem
                                            key={option.key}
                                            leading={option.leading}
                                            title={option.title}
                                            body={'body' in option ? option.body : undefined}
                                            // the descriptions are a sentence, and a one-line
                                            // cut ate half of it in pt-BR and es-419
                                            bodyWrap
                                            chevron
                                            onClick={() => navigate(option)}
                                            data-testid={`home-drawer-${content}-${option.key}`}
                                        />
                                    ))}
                                </ListGroup>
                            )}
                        </div>
                    )}
                </DrawerContent>
            </Drawer>
            {tosTarget !== null && (
                <BridgeTosStep
                    visible
                    country={tosTarget.country}
                    actionKey={tosTarget.actionKey}
                    onAccepted={() => {
                        void queryClient.invalidateQueries({ queryKey: [USER] })
                        void queryClient.invalidateQueries({ queryKey: DEPOSIT_ACCOUNTS_QUERY_KEY })
                    }}
                    onComplete={() => setTosTarget(null)}
                    onSkip={() => setTosTarget(null)}
                />
            )}
        </>
    )
}
