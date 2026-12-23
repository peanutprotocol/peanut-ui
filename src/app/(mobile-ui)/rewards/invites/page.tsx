'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

// keep old /rewards/invites deep links landing on /rewards instead of 404ing
const InvitesRoute = () => {
    const router = useRouter()
    useEffect(() => {
        router.replace('/rewards')
    }, [router])
    return null
}

export default InvitesRoute
