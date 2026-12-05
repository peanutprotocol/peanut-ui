'use client'

import { useCallback, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { parseAsString, useQueryState } from 'nuqs'
import { useQueryClient } from '@tanstack/react-query'
import ResidenceChangeDrawer from '@/components/Profile/views/ResidenceChangeDrawer'
import { countryData } from '@/components/AddMoney/consts'
import { LIMITS } from '@/constants/query.consts'
import { useAuth } from '@/context/authContext'
import { useBankRows } from '@/hooks/useBankRows'
import { localizedCountryTitle } from '@/utils/country-name.utils'
import { approvedResidenceCountry, residenceMoveOf, residenceSupportOnly } from '@/utils/residence-profile'
import ProfileMenuItem from './ProfileMenuItem'

/**
 * The country Peanut is set up for, and the drawer behind it. A residence only support changes reads as
 * it is and points to support; a declared one can still change. `?open=residence` opens the drawer, as
 * links from card recovery and Add money do.
 */
export default function ResidenceMenuItem() {
    const t = useTranslations('profile.unlockPayments')
    const locale = useLocale()
    const { user, fetchUser } = useAuth()
    const queryClient = useQueryClient()
    const { residence, residenceIso2, secondResidenceIso2 } = useBankRows()
    const [openView, setOpenView] = useQueryState('open', parseAsString)
    const [open, setOpen] = useState(false)

    const close = useCallback(() => {
        setOpen(false)
        void setOpenView(null, { history: 'replace' })
    }, [setOpenView])

    const countryName = (iso2: string | null) =>
        iso2
            ? localizedCountryTitle(locale, {
                  iso2,
                  title: countryData.find((c) => c.iso2?.toUpperCase() === iso2)?.title ?? iso2,
              })
            : null
    const approved = approvedResidenceCountry(residence)
    const supportOnly = residenceSupportOnly(residence)
    const status = !residenceIso2 ? t('residence.unknown') : supportOnly ? undefined : t('residence.unverified')

    return (
        <>
            <ProfileMenuItem
                position="solo"
                icon="globe"
                label={t('residence.label')}
                description={countryName(residenceIso2) ?? undefined}
                badge={status}
                onClick={() => setOpen(true)}
            />
            <ResidenceChangeDrawer
                visible={open || openView === 'residence'}
                onClose={close}
                userId={user?.user?.userId}
                declared={residence?.declared?.country ?? null}
                declaredSecond={secondResidenceIso2}
                approved={approved}
                supportOnly={supportOnly}
                move={residenceMoveOf(residence)}
                onSaved={async () => {
                    // Card eligibility and limits follow the declared country.
                    await Promise.all([
                        fetchUser(),
                        queryClient.invalidateQueries({ queryKey: ['card-info'] }),
                        queryClient.invalidateQueries({ queryKey: [LIMITS] }),
                    ])
                }}
            />
        </>
    )
}
