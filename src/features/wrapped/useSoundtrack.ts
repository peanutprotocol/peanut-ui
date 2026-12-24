import { useCallback, useEffect, useRef, useState } from 'react'
import type { Scene } from './story'

// The 2026 video kit's Soft Chip mix, bounced once. Offsets and lengths in seconds.
const cues = {
    pop: [0.532, 0.058],
    stamp: [3.533, 0.46],
    chime: [1.413, 0.268],
    coin: [1.726, 0.134],
    flip: [3.31, 0.072],
    hit: [2.082, 0.255],
    print: [5.545, 0.277],
    bed: [6.16, 10],
} as const

export function useSoundtrack(scene: Scene, playing: boolean) {
    const [muted, setMuted] = useState(false)
    const context = useRef<AudioContext | null>(null)
    const buffer = useRef<AudioBuffer | null>(null)
    const [ready, setReady] = useState(false)
    const loading = useRef(false)
    const load = useCallback(() => {
        if (!window.AudioContext) return
        const ctx = (context.current ??= new AudioContext())
        if (!buffer.current && !loading.current) {
            loading.current = true
            void fetch('/wrapped/bounce.mp3')
                .then((response) => response.arrayBuffer())
                .then((bytes) => ctx.decodeAudioData(bytes))
                .then((data) => {
                    if (context.current !== ctx) return
                    buffer.current = data
                    setReady(true)
                })
                .catch(() => {
                    if (context.current === ctx) setMuted(true)
                })
                .finally(() => {
                    if (context.current === ctx) loading.current = false
                })
        }
        if (ctx.state === 'suspended') void ctx.resume().catch(() => setMuted(true))
    }, [])
    const unlock = () => {
        if (!muted) load()
    }
    const play = useCallback(
        (cue: keyof typeof cues) => {
            const ctx = context.current
            if (!ctx || ctx.state !== 'running' || !buffer.current || muted || document.hidden) return
            const source = ctx.createBufferSource()
            const [start, duration] = cues[cue]
            source.buffer = buffer.current
            const gain = ctx.createGain()
            gain.gain.value = cue === 'bed' ? 0.56 : 0.88
            source.connect(gain).connect(ctx.destination)
            if (cue === 'bed') {
                source.loop = true
                source.loopStart = start
                source.loopEnd = start + duration
                source.start(0, start)
            } else source.start(0, start, duration)
            return () => source.stop()
        },
        [muted]
    )
    useEffect(() => {
        if (!ready || !playing) return
        return play('bed')
    }, [ready, playing, play])
    useEffect(() => {
        if (scene !== 'printing' || !ready || !playing || muted) return
        let count = 0
        const ticker = setInterval(() => {
            play('print')
            if (++count === 10) clearInterval(ticker)
        }, 170)
        return () => clearInterval(ticker)
    }, [scene, ready, play, playing, muted])
    useEffect(() => {
        if (scene === 'gift' || scene === 'printing' || !ready) return
        return play(scene === 'stamps' ? 'stamp' : scene === 'final' || scene === 'hello' ? 'chime' : 'flip')
    }, [scene, ready, play])
    useEffect(
        () => () => {
            void context.current?.close()
            context.current = null
            buffer.current = null
            loading.current = false
        },
        []
    )
    return {
        muted,
        unlock,
        play,
        toggle: () => {
            if (muted) load()
            setMuted(!muted)
        },
    }
}
