'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import { CountryCombobox } from '@/components/Common/CountryCombobox'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/Global/Drawer'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { getFlagUrl } from '@/constants/countryCurrencyMapping'
import { deriveResidenceRestrictionsFrom } from '@/hooks/useResidenceRestrictions'
import { useResidenceRestrictionSets } from '@/hooks/useResidenceRestrictionSets'
import { updateUserById } from '@/app/actions/users'
import posthog from 'posthog-js'
import Image from 'next/image'
import { buildResidenceCountryOptions } from '@/utils/residence-options'
import { readSecondResidence, storeDeclaredResidence, storeSecondResidence } from '@/utils/declared-residence.storage'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useKycControl } from '@/features/paperwork-verification/analytics'
import ResidenceSupportNote from '@/components/Profile/components/ResidenceSupportNote'
import { localizedCountryName } from '@/utils/country-name.utils'
import type { ResidenceMove } from '@/utils/residence-profile'

interface ResidenceChangeDrawerProps {
    visible: boolean
    onClose: () => void
    userId: string | undefined
    /** current declared residence, preselected */
    declared: string | null
    /** The durable second document country from /users/me. */
    declaredSecond?: string | null
    /** The residence the verification provider approved. Set: only support changes it, so the drawer says so. */
    approved: string | null
    /** Only support changes the residence, also with no approved country on record (residenceSupportOnly). */
    supportOnly?: boolean
    /** The move support opened, while under review or after a refusal (residenceMoveOf). */
    move?: ResidenceMove | null
    /** refetch the user so the declared residence stays in sync */
    onSaved: () => Promise<unknown> | void
}

/**
 * The residence drawer, anchored on the Verification residence row.
 *
 * A user whose residence only support changes cannot change it here: the drawer shows the approved
 * country (its flag and name head the drawer), a move support opened, and the way to support. Anyone
 * else declares it, and the declaration saves at once (sign-up and first verification).
 */
const ResidenceChangeDrawer = ({
    visible,
    onClose,
    userId,
    declared,
    declaredSecond,
    approved,
    supportOnly = false,
    move = null,
    onSaved,
}: ResidenceChangeDrawerProps) => {
    const t = useTranslations('profile.unlockPayments.changeModal')
    const tResidence = useTranslations('profile.unlockPayments.residence')
    const tCommon = useTranslations('common')
    const restrictionSets = useResidenceRestrictionSets()
    const locale = useLocale()
    // Reports only inside /verify's flow; the profile page's drawer has no KYC screen around it.
    const control = useKycControl('change-residence')
    const [selected, setSelected] = useState<string>(declared ?? '')
    const [isSaving, setIsSaving] = useState(false)
    const saving = useRef(false)
    const [error, setError] = useState<string | null>(null)

    // The parent keeps this modal mounted and toggles `visible`, so the
    // useState initializer only ever ran on first mount — re-seed the pick
    // each time the modal opens (the user may have loaded late, or saved).
    useEffect(() => {
        if (!visible) return
        setSelected(declared ?? '')
        setError(null)
    }, [visible, declared])

    const countryOptions = useMemo(() => buildResidenceCountryOptions(locale), [locale])

    const selectedRestrictions = restrictionSets
        ? deriveResidenceRestrictionsFrom(restrictionSets, selected || null)
        : null

    const save = async () => {
        if (!userId || !selected || saving.current) return
        saving.current = true
        setIsSaving(true)
        setError(null)
        try {
            // Promoting the second document country is a REORDER, not a move.
            // Both slots are durable on the server, so the swap has to travel
            // WITH the request — writing only the primary leaves the server
            // pair as selected/selected and loses the outgoing country for
            // good (the local mirror would merely hide that on this device).
            // A pick in neither slot is a genuine move: the second stands.
            // Server value first: the device mirror is absent on a fresh
            // device, and trusting it there is what let a reorder wipe the
            // outgoing country. The mirror is the fallback for the window
            // before the /users/me field reaches production.
            // `null` from the server means "no second residence"; only an absent field falls back.
            const previousSecond = declaredSecond === undefined ? readSecondResidence(userId) : declaredSecond
            const isReorder = !!declared && previousSecond === selected
            const result = await updateUserById({
                userId,
                residenceCountry: selected,
                ...(isReorder ? { secondResidenceCountry: declared } : {}),
            })
            if (result.error) {
                // A residence approved since this screen loaded: the API refuses the write and names support.
                setError(
                    result.code === 'RESIDENCE_CHANGE_SUPPORT_ONLY' ? tResidence('supportOnlyError') : result.error
                )
                return
            }
            storeDeclaredResidence(userId, selected)
            if (isReorder) storeSecondResidence(userId, declared)
            posthog.capture(ANALYTICS_EVENTS.RESIDENCE_CHANGED, { residence_country: selected })
            // The write already succeeded — a failed user refetch must not trap
            // the user in the modal or surface as an unhandled rejection.
            try {
                await onSaved()
            } catch (e) {
                console.error('failed to refetch user after residence change:', e)
            }
            onClose()
        } catch {
            setError(tCommon('somethingWentWrong'))
        } finally {
            saving.current = false
            setIsSaving(false)
        }
    }

    return (
        <Drawer
            open={visible}
            onOpenChange={(isOpen) => {
                if (isOpen || saving.current) return
                control.track('change_residence', 'dismiss')
                onClose()
            }}
        >
            <DrawerContent>
                <div className="flex flex-col items-center pt-1 pb-6 text-center">
                    {/* the head owns the M/12 beneath it; everything after it
                        keeps the drawer's L/16 rhythm */}
                    <div className="mb-3 flex w-full flex-col items-center gap-4">
                        {approved ? (
                            // the flag takes the m bubble's 48px; circle-flags are already round
                            <Image
                                src={getFlagUrl(approved)}
                                alt=""
                                width={96}
                                height={96}
                                className="size-12 rounded-full object-cover"
                            />
                        ) : (
                            <IconBubble {...CONCEPT_ICONS.otherCountries} />
                        )}
                        <DrawerHeader className="w-full gap-2 p-0 text-center sm:text-center">
                            <DrawerTitle>
                                {approved
                                    ? localizedCountryName(locale, approved, approved)
                                    : supportOnly
                                      ? tResidence('label')
                                      : t('title')}
                            </DrawerTitle>
                            {approved && <DrawerDescription>{tResidence('approvedCountryCaption')}</DrawerDescription>}
                        </DrawerHeader>
                    </div>
                    {approved || supportOnly ? (
                        <ResidenceSupportNote move={move} />
                    ) : (
                        <div className="flex w-full flex-col gap-3 text-center">
                            <p className="text-body-s">{t('description')}</p>
                            <CountryCombobox
                                showFlags
                                options={countryOptions}
                                placeholder={t('countryPlaceholder')}
                                value={selected || undefined}
                                onValueChange={(country) => {
                                    if (saving.current) return
                                    control.track('residence_country', 'select', country)
                                    setSelected(country)
                                }}
                            />
                            {selectedRestrictions && (selectedRestrictions.banking || selectedRestrictions.card) && (
                                <p className="text-body-xs text-foreground-secondary">
                                    {selectedRestrictions.banking && selectedRestrictions.card
                                        ? t('fullRestrictionNote')
                                        : selectedRestrictions.card
                                          ? t('cardRestrictionNote')
                                          : t('bankingRestrictionNote')}
                                </p>
                            )}
                            {error && <Callout priority="error">{error}</Callout>}
                            <Button
                                variant="primary"
                                shadowSize="4"
                                className="mt-1 w-full justify-center"
                                disabled={isSaving || !selected || !userId}
                                onClick={() => {
                                    control.track('save', 'tap')
                                    void save()
                                }}
                            >
                                {isSaving ? tCommon('loading') : t('save')}
                            </Button>
                        </div>
                    )}
                </div>
            </DrawerContent>
        </Drawer>
    )
}

export default ResidenceChangeDrawer
