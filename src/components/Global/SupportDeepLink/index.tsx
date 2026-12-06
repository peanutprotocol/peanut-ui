'use client'

import { useModalsContext } from '@/context/ModalsContext'
import { useRouter } from 'next/navigation'
import { parseAsString, useQueryStates } from 'nuqs'
import { useEffect } from 'react'

/**
 * Opens the support drawer for `/home?support=open`, the deep link a support
 * reply push carries. The param is then removed from the entry, so a refresh
 * or a Back to it does not reopen the drawer. Renders nothing.
 *
 * The removal goes through the router, not a shallow nuqs write. A push tap
 * lands here by `router.push`; Next writes history again while that push
 * settles, and nuqs drops its queued updates on any outside history write. The
 * param stayed, and every Back to Home reopened the drawer (50 opens from 11
 * taps for one user on 171.1). `router.replace` queues behind the push.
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
        const query = params.toString()
        router.replace(`${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`, {
            scroll: false,
        })
    }, [support, setIsSupportModalOpen, router])

    return null
}

export default SupportDeepLink
