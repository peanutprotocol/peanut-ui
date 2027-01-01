'use client'

import { createSerializer, parseAsStringLiteral } from 'nuqs'
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { TRANSACTIONS } from '@/constants/query.consts'
import { peekActiveFixture } from './active'
import type { MOTION_EVENTS } from './registry'

const receipt = createSerializer({ view: parseAsStringLiteral(['motion-payment'] as const) })

export default function MotionReplay({ name }: { name: keyof typeof MOTION_EVENTS }) {
    const client = useQueryClient()
    const router = useRouter()
    useEffect(() => {
        let active = true
        const timer = window.setTimeout(async () => {
            // Reuse the same lazy fixture answers as apiFetch. Only Send needs the receipt.
            const { hasPlayedMotion, settleMotion } = await import('./respond')
            if (!active || peekActiveFixture() !== name || hasPlayedMotion(name)) return
            if (name === 'motion-payment') {
                router.push(receipt('/send', { view: name }))
            } else {
                settleMotion(name)
                void client.invalidateQueries({ queryKey: [TRANSACTIONS] })
            }
        }, 1800)
        return () => {
            active = false
            window.clearTimeout(timer)
        }
    }, [client, name, router])
    return null
}
