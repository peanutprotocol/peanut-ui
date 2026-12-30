import { createContext } from 'react'

// Keep only what Home actually showed, scoped to the signed-in layout. A reload starts empty.
export type HomeMemory = {
    balance?: { text: string; units: bigint | undefined }
    activity?: Map<string, 'pending' | 'settled'>
}
export const HomeMotion = createContext<HomeMemory | null>(null)

export function canAnimate(element: HTMLElement) {
    return (
        typeof element.animate === 'function' && window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches
    )
}

export function timing(duration: string, ease: string) {
    const tokens = getComputedStyle(document.documentElement)
    // CSS minification can turn 500ms into .5s. Web Animations only accepts milliseconds.
    const time = tokens.getPropertyValue('--transition-duration-' + duration).trim()
    return {
        duration: parseFloat(time) * (time.endsWith('ms') ? 1 : 1000),
        easing: tokens.getPropertyValue('--ease-' + ease).trim(),
    }
}

type Screen = { path: string; step: string | null }

// Most links follow the URL tree. Some menu items live under a different root.
function opensMenu(from: string, to: string) {
    if (from === '/home') {
        return [
            '/settings',
            '/profile',
            '/rewards',
            '/history',
            '/home/wrapped',
            '/profile/backup',
            '/profile/accounts/additional',
            '/settings/verification',
            '/settings/verification/request',
        ].includes(to)
    }
    if (from === '/history') return to === '/profile/statements'
    if (from === '/card') return ['/card/pin', '/card/limit', '/card/add-to-wallet'].includes(to)
    if (from === '/settings' || from === '/profile') {
        return (
            (to.startsWith('/profile/') && to !== '/profile/view') ||
            to.startsWith('/settings/') ||
            to === '/badges' ||
            to === '/rewards' ||
            to === '/home/wrapped'
        )
    }
    if (from === '/profile/about') return to === '/profile/partners'
    if (from === '/settings/verification' && to === '/profile/accounts/additional') return true
    return /^\/(settings|profile|rewards)(\/|$)/.test(from) && to.startsWith(from + '/')
}

export function entrance(previous: Screen, next: Screen) {
    if (previous.path === next.path) {
        if (previous.step === next.step) return null
        if (next.path === '/profile/exchange-rate') {
            return next.step === 'all' || next.step === 'compare' ? 'forward' : 'back'
        }
        return 'fade'
    }
    if (opensMenu(previous.path, next.path)) return 'forward'
    if (opensMenu(next.path, previous.path)) return 'back'
    return null
}
