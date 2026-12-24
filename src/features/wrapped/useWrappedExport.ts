'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import * as Sentry from '@/utils/sentry-lazy'
import {
    POSTER_FILE_NAME,
    canSavePoster,
    canSharePoster,
    renderPosterPng,
    savePoster,
    sharePoster,
    type DeliveryOutcome,
} from './export'

export type WrappedExportStatus = 'idle' | 'ready' | 'saved' | 'error'

const PROBE_FILE = () => new File([], POSTER_FILE_NAME, { type: 'image/png' })

// Pre-render on every edit so the share sheet opens within the tap's user activation.
export function useWrappedExport(ref: RefObject<HTMLElement | null>, key: string, title: string) {
    const [attempt, setAttempt] = useState(0)
    const [poster, setPoster] = useState<{ file: File; key: string; run: number; attempt: number } | null>(null)
    const current = poster?.key === key && poster.attempt === attempt ? poster : null
    const [status, setStatus] = useState<WrappedExportStatus>('idle')
    const [rendering, setRendering] = useState(true)
    const [delivering, setDelivering] = useState(false)
    const [support, setSupport] = useState({ canShare: false, canSave: false })
    const deliveringRef = useRef(false)
    // Ignore results from earlier edits.
    const generation = useRef(0)
    const mounted = useRef(true)
    useEffect(() => {
        mounted.current = true
        return () => {
            mounted.current = false
        }
    }, [])

    // Invalidate the previous callback in the same commit, before the next tap.
    useLayoutEffect(() => {
        const run = ++generation.current
        const isCurrent = () => mounted.current && generation.current === run
        setPoster(null)
        setStatus('idle')
        setRendering(true)
        const node = ref.current
        const rendered = node ? renderPosterPng(node) : Promise.reject(new Error('Wrapped poster is not mounted'))
        rendered
            .then((blob) => {
                if (!isCurrent()) return
                setPoster({ file: new File([blob], POSTER_FILE_NAME, { type: 'image/png' }), key, run, attempt })
                setStatus('ready')
            })
            .catch(() => {
                if (!isCurrent()) return
                Sentry.captureException(new Error('Wrapped poster render failed'), {
                    tags: { feature: 'wrapped', step: 'render' },
                })
                setStatus('error')
            })
            .finally(() => {
                if (isCurrent()) setRendering(false)
            })
        return () => {
            if (generation.current === run) generation.current++
        }
    }, [ref, key, attempt])

    useEffect(() => {
        setSupport({ canShare: canSharePoster(current?.file ?? PROBE_FILE()), canSave: canSavePoster() })
    }, [current])

    const deliver = (step: 'share' | 'save', send: (file: File) => Promise<DeliveryOutcome>) => {
        if (!current || current.run !== generation.current || deliveringRef.current) return
        deliveringRef.current = true
        setDelivering(true)
        const run = generation.current
        const isCurrent = () => mounted.current && generation.current === run
        let sending: Promise<DeliveryOutcome>
        try {
            sending = send(current.file)
        } catch (error) {
            sending = Promise.reject(error)
        }
        sending
            .then((outcome) => {
                if (!isCurrent()) return
                if (outcome === 'cancelled') setStatus((current) => (current === 'error' ? 'ready' : current))
                else setStatus(outcome === 'saved' ? 'saved' : 'ready')
            })
            .catch(() => {
                Sentry.captureException(new Error(`Wrapped poster ${step} failed`), {
                    tags: { feature: 'wrapped', step },
                })
                if (isCurrent()) setStatus('error')
            })
            .finally(() => {
                deliveringRef.current = false
                if (mounted.current) setDelivering(false)
            })
    }

    const retry = useCallback(() => {
        if (deliveringRef.current) return
        setAttempt((count) => count + 1)
    }, [])

    return {
        busy: rendering || delivering || (!!poster && !current),
        status: poster && !current ? 'idle' : status,
        canShare: support.canShare,
        canSave: support.canSave,
        share: () => deliver('share', (file) => sharePoster(file, title)),
        save: () => deliver('save', savePoster),
        retry,
    }
}
