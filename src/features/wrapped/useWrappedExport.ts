'use client'

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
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

export interface WrappedExport {
    /** the PNG is rendering, or a share or save is open */
    busy: boolean
    status: WrappedExportStatus
    canShare: boolean
    canSave: boolean
    share: () => void
    save: () => void
    retry: () => void
}

/** Stands in for the poster before it exists, so Share does not pop in once the PNG is ready. */
const PROBE_FILE = () => new File([], POSTER_FILE_NAME, { type: 'image/png' })

/**
 * Renders the poster at `ref` to a PNG when the preview mounts and again when
 * `key` changes, then shares or saves that PNG on a tap. The PNG is ready
 * before the tap, so the web share sheet opens inside the tap's user
 * activation. A result that belongs to an older `key` is dropped. A dismissed
 * share sheet changes nothing.
 */
export function useWrappedExport(ref: RefObject<HTMLElement | null>, key: string, title: string): WrappedExport {
    const [poster, setPoster] = useState<File | null>(null)
    const [status, setStatus] = useState<WrappedExportStatus>('idle')
    const [rendering, setRendering] = useState(true)
    const [delivering, setDelivering] = useState(false)
    const [attempt, setAttempt] = useState(0)
    // decided after mount: the server render has no navigator
    const [support, setSupport] = useState({ canShare: false, canSave: false })
    const deliveringRef = useRef(false)
    // bumps with every render run; a share or save that ends after it drops its result
    const generation = useRef(0)
    const mounted = useRef(true)
    useEffect(() => {
        mounted.current = true
        return () => {
            mounted.current = false
        }
    }, [])

    useEffect(() => {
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
                setPoster(new File([blob], POSTER_FILE_NAME, { type: 'image/png' }))
                setStatus('ready')
            })
            .catch((error: unknown) => {
                if (!isCurrent()) return
                console.error('Wrapped poster render failed', error)
                Sentry.captureException(error, { tags: { feature: 'wrapped', step: 'render' } })
                setStatus('error')
            })
            .finally(() => {
                if (isCurrent()) setRendering(false)
            })
        return () => {
            // the effect re-runs or the preview unmounts: this run is stale
            if (generation.current === run) generation.current++
        }
    }, [ref, key, attempt])

    useEffect(() => {
        setSupport({ canShare: canSharePoster(poster ?? PROBE_FILE()), canSave: canSavePoster() })
    }, [poster])

    const deliver = (step: 'share' | 'save', send: (file: File) => Promise<DeliveryOutcome>) => {
        if (!poster || deliveringRef.current) return
        deliveringRef.current = true
        setDelivering(true)
        const run = generation.current
        const isCurrent = () => mounted.current && generation.current === run
        // called without an await first: the web share sheet needs the tap's activation
        let sending: Promise<DeliveryOutcome>
        try {
            sending = send(poster)
        } catch (error) {
            sending = Promise.reject(error)
        }
        sending
            .then((outcome) => {
                if (!isCurrent()) return
                // a dismissed sheet is the user's choice, not a failure
                if (outcome === 'cancelled') setStatus((current) => (current === 'error' ? 'ready' : current))
                else setStatus(step === 'save' ? 'saved' : 'ready')
            })
            .catch((error: unknown) => {
                console.error(`Wrapped poster ${step} failed`, error)
                Sentry.captureException(error, { tags: { feature: 'wrapped', step } })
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
        busy: rendering || delivering,
        status,
        canShare: support.canShare,
        canSave: support.canSave,
        share: () => deliver('share', (file) => sharePoster(file, title)),
        save: () => deliver('save', savePoster),
        retry,
    }
}
