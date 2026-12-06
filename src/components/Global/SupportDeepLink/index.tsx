'use client'

import { useModalsContext } from '@/context/ModalsContext'
import { MESSAGE_PARAM } from '@/utils/notification-message'
import { useRouter } from 'next/navigation'
import { parseAsString, useQueryStates } from 'nuqs'
import { useEffect } from 'react'

/**
 * Opens the support drawer for `/home?support=open`, the deep link a support
 * reply push carries. The param is then removed from the entry, so a refresh
 * or a Back to it does not reopen the drawer. Renders nothing.
 *
 * The removal goes through the router, not a shallow nuqs write. A push tap
 * lands here by `router.push`, Next writes history again as it settles, and
 * nuqs drops its queued updates on any history write it did not make. The
 * param stayed, and every Back to Home reopened the drawer (50 opens from 11
 * taps for one user on 171.1).
 *
 * This is the only writer for the link: it also removes `msg`, and
 * EmailClickCapture leaves `msg` alone here. A second, nuqs write would land
 * before this replace commits and cancel it.
 */
const SupportDeepLink = () => {
    const { setIsSupportModalOpen } = useModalsContext()
    const router = useRouter()
    const [{ support }] = useQueryStates({ support: parseAsString })

    useEffect(() => {
        if (support !== 'open') return
        setIsSupportModalOpen(true)
        const params = new URLSearchParams(window.location.search)
        params.delete('support')
        params.delete(MESSAGE_PARAM)
        const query = params.toString()
        router.replace(`${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`, {
            scroll: false,
        })
    }, [support, setIsSupportModalOpen, router])

    return null
}

export default SupportDeepLink
