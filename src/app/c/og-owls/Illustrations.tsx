'use client'

import Image from 'next/image'
import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { Sparkle, Star } from '@/assets/illustrations'
import Coin from '@/assets/onboarding/coin-usd-face.svg'
import { PeanutCardHeroFace } from '@/components/Marketing/StarLp/pages/PeanutCardHeroFace'
import Owl from './og-owl.svg'
import s from './owls.module.css'

// Content is visible at rest, including on deep links or with script disabled.
export function Reveal({ children, className }: { children: ReactNode; className: string }) {
    const ref = useRef<HTMLDivElement>(null)
    useEffect(() => {
        const node = ref.current
        if (!node || !window.IntersectionObserver || node.getBoundingClientRect().top < window.innerHeight) return
        const observer = new IntersectionObserver(([entry]) => {
            if (entry.isIntersecting) {
                node.classList.add(s.arrive)
                observer.disconnect()
            }
        })
        observer.observe(node)
        return () => observer.disconnect()
    }, [])
    return (
        <div ref={ref} className={className}>
            {children}
        </div>
    )
}

export function OwlBadge() {
    const [open, setOpen] = useState(false)
    return (
        <div className={s.helloArt}>
            <button
                type="button"
                className={s.badge}
                aria-label="Read the OG Owl badge inscription"
                aria-expanded={open}
                aria-controls="inscription"
                onClick={() => setOpen(!open)}
                onBlur={() => setOpen(false)}
                onKeyDown={(event) => {
                    if (event.key === 'Escape') setOpen(false)
                }}
            >
                <Image className={s.pair} src={Owl} alt="The OG Owl and Peanut hugging" priority />
                <Image className={s.glintA} src={Star} alt="" />
                <Image className={s.glintB} src={Star} alt="" />
                <Image className={s.glintC} src={Star} alt="" />
                <Image className={s.spark} src={Sparkle} alt="" />
                {open && (
                    <span className={s.burst} aria-hidden="true">
                        {Array.from({ length: 9 }, (_, i) => (
                            <Image key={i} src={Star} alt="" style={{ rotate: `${i * 40}deg` }} />
                        ))}
                    </span>
                )}
            </button>
            <span id="inscription" className={s.quote} hidden={!open} role="status">
                You were here before it was easy.
            </span>
        </div>
    )
}

function tilt(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== 'mouse') return
    const node = event.currentTarget
    const rect = node.getBoundingClientRect()
    node.style.setProperty('--tilt-x', `${(0.5 - (event.clientY - rect.top) / rect.height) * 19}deg`)
    node.style.setProperty('--tilt-y', `${((event.clientX - rect.left) / rect.width - 0.5) * 21}deg`)
}

export function CardOffer({ children }: { children: ReactNode }) {
    const card = useRef<HTMLDivElement>(null)
    const coin = useRef<HTMLImageElement>(null)
    const flyer = useRef<HTMLImageElement>(null)

    // Start at the card and finish over the Rewards coin in either grid layout.
    function toss() {
        const token = flyer.current
        const face = card.current
        const target = coin.current
        if (!face || !target || !token?.animate || token.getAnimations().length) return
        const from = face.getBoundingClientRect()
        const to = target.getBoundingClientRect()
        const dx = from.left + from.width * 0.38 - (to.left + to.width / 2)
        const dy = from.top + from.height * 0.33 - (to.top + to.height / 2)
        const arc = Math.min(160, from.height / 2)
        face.animate(
            [
                { rotate: '0deg' },
                { rotate: '-5deg', translate: '0 9px' },
                { rotate: '4deg', translate: '0 -13px' },
                { rotate: '0deg' },
            ],
            { duration: 550, easing: 'ease-in-out' }
        )
        const flight = token.animate(
            Array.from({ length: 31 }, (_, i) => {
                const t = i / 30
                const y = dy * (1 - t) - 4 * arc * t * (1 - t)
                return {
                    opacity: Math.min(1, t * 6),
                    transform: `translate(${dx * (1 - t)}px, ${y}px) rotateY(${t * 720}deg) scale(${1 + Math.sin(Math.PI * t) * 0.48})`,
                }
            }),
            { duration: 820, delay: 100, easing: 'ease-in-out' }
        )
        flight.onfinish = () =>
            target.animate([{ scale: 1 }, { scale: 1.28 }, { scale: 1 }], { duration: 360, easing: 'ease-out' })
    }

    return (
        <>
            <div className={s.product} onPointerMove={tilt}>
                <div className={s.flyCard}>
                    <div ref={card} className={s.face}>
                        <PeanutCardHeroFace />
                        <button type="button" className={s.toss} onClick={toss} aria-label="Play the card animation" />
                    </div>
                </div>
                <Image className={s.shine} src={Sparkle} alt="" />
                <Image className={s.star} src={Star} alt="" />
                <Image className={s.small} src={Star} alt="" />
            </div>
            <div className={s.cardCopy}>
                <p className={s.subline} data-knerd-below>
                    The Peanut Card is a virtual Visa card with <strong>no monthly fee.</strong>
                </p>
                <div className={s.deal}>
                    <h3>
                        <span className={s.coin}>
                            <Image ref={coin} src={Coin} alt="" />
                            <Image ref={flyer} className={s.flyer} src={Coin} alt="" />
                        </span>
                        $10 in Rewards
                    </h3>
                    <p>Deposit directly from your Gnosis Pay card account, then pay once with the Peanut Card.</p>
                    <p className={s.fine}>Card subject to approval. Offer may change or end.</p>
                </div>
                {children}
            </div>
        </>
    )
}
