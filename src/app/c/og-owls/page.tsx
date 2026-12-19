import type { Metadata } from 'next'
import Image from 'next/image'
import { LOGO_LOCKUP, WORDMARK } from '@/assets/brand'
import { HandThumbsUp, Sparkle } from '@/assets/illustrations'
import HandWaving from '@/assets/illustrations/hand-waving.svg'
import { PEANUT_SITTING } from '@/assets/mascot'
import Coin from '@/assets/onboarding/coin-usd-face.svg'
import { Button } from '@/components/0_Bruddle/Button'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { CTA_MOTION } from '@/components/Marketing/constants'
import { KnerdPullHeadline } from '@/components/Marketing/StarLp/KnerdPullHeadline'
import { KnerdPullSupport } from '@/components/Marketing/StarLp/KnerdPullSupport'
import { owlInvite } from './invite'
import { OwlBadge, CardOffer, Reveal } from './Illustrations'
import Owl from './og-owl.svg'
import s from './owls.module.css'
import share from './share.png'

const title = 'Dear OG Owl · Peanut'
const description = 'A badge for early Gnosis Pay cardholders and a guide to switching to the Peanut Card.'
const images = [{ url: share.src, width: share.width, height: share.height, alt: 'Peanut and the OG Owl' }]

export const metadata: Metadata = {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: { title, description, images, type: 'website', url: '/go/og-owls' },
    twitter: { title, description, images, card: 'summary' },
}

const steps = [
    {
        image: Owl,
        heading: 'Join Peanut',
        summary: 'Sign up through this invite for your OG Owl badge.',
        detail: 'The badge is a collectible. You get it when you sign up, before you apply for a card.',
    },
    {
        image: HandThumbsUp,
        heading: 'Move your funds',
        summary: 'Deposit directly from your Gnosis Pay card account.',
        detail: 'Check that Peanut supports your token and network in the app first. To qualify for Rewards, send from your card account (your Safe) without going through another wallet.',
    },
    {
        image: Coin,
        heading: 'Pay by card',
        summary: 'Make your first payment with the Peanut Card to earn Rewards.',
        detail: 'To apply, you’ll need to live in an eligible country, verify your identity and have at least $10 in spendable balance. The card is subject to approval.',
    },
]

const raised = 'rounded-sm border border-border-default shadow-4'
const cta = `w-fit ${CTA_MOTION}`

export default async function OgOwlsPage({
    searchParams,
}: {
    searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
    const invite = owlInvite(await searchParams)
    return (
        <main className={s.page} lang="en">
            <section id="top" className={s.top} aria-labelledby="greeting">
                <header className={s.mast}>
                    <a href="#top" className={s.home} aria-label="Peanut, back to the letter">
                        <Image src={LOGO_LOCKUP} alt="Peanut" loading="eager" />
                    </a>
                    <nav aria-label="On this page">
                        <LinkButton href="#card" className={s.textLink}>
                            The card
                        </LinkButton>
                        <LinkButton href="#steps" className={s.textLink}>
                            How to switch
                        </LinkButton>
                        <Button href={invite} plainAnchor variant="secondary" className={cta}>
                            Join Peanut
                        </Button>
                    </nav>
                </header>
                <div className={s.first}>
                    <OwlBadge />
                    <article className={`${s.letter} ${raised}`}>
                        <h1 id="greeting">Dear OG Owl,</h1>
                        <p>You paid by card from your own wallet before most people knew they could.</p>
                        <p>
                            We made the <strong>OG Owl badge</strong> for Gnosis Pay cardholders like you. Sign up here
                            and it’s yours.
                        </p>
                        <div className={s.signature}>
                            <Image className={s.wave} src={HandWaving} alt="" />
                            The Peanut team
                        </div>
                        <div className={s.next}>
                            <Button plainAnchor href="#card" size="large" className={cta}>
                                See your next card <span aria-hidden="true">↓</span>
                            </Button>
                        </div>
                    </article>
                </div>
            </section>

            <section id="card" className={s.card} aria-labelledby="card-heading">
                <Reveal className={s.middle}>
                    <h2 className={s.cardTitle} id="card-heading">
                        <span>Your next</span> <KnerdPullHeadline text="card" />
                    </h2>
                    <KnerdPullSupport />
                    <CardOffer>
                        <Button plainAnchor href="#steps" size="large" variant="secondary" className={cta}>
                            How to switch <span aria-hidden="true">↓</span>
                        </Button>
                    </CardOffer>
                </Reveal>
            </section>

            <section id="steps" className={s.end} aria-labelledby="steps-heading">
                <Reveal className={s.last}>
                    <h2 id="steps-heading" className={s.stepTitle}>
                        Switch in
                        <br />
                        <span>
                            3 steps
                            <Image src={Sparkle} alt="" />
                        </span>
                    </h2>
                    <ol className={s.steps}>
                        {steps.map(({ image, heading, summary, detail }, i) => (
                            <li key={heading} className={raised}>
                                <details name="switch">
                                    <summary>
                                        <Image src={image} alt="" />
                                        <span>
                                            <b>
                                                {i + 1}. {heading}
                                            </b>
                                            {summary}
                                        </span>
                                    </summary>
                                    <p>{detail}</p>
                                </details>
                            </li>
                        ))}
                    </ol>
                    <div className={s.stepIntro}>
                        <p className={s.subline}>From Gnosis Pay to Peanut, with an OG Owl badge along the way.</p>
                        <Button plainAnchor href={invite} size="large" className={cta}>
                            Join Peanut <span aria-hidden="true">→</span>
                        </Button>
                    </div>
                </Reveal>
                <footer className={s.bottom}>
                    <Image className={s.mascot} src={PEANUT_SITTING} alt="" sizes="90px" />
                    <div className={s.frame}>
                        <Image className={s.word} src={WORDMARK} alt="Peanut" />
                        <p>
                            Peanut offers this promotion independently of Gnosis Pay. Offer may change or end. Third
                            National issues the Peanut Card under license from Visa. Rain, our card program partner,
                            manages the program. Rain is not a bank.
                        </p>
                        <LinkButton href="#top" className={s.textLink}>
                            Back to top ↑
                        </LinkButton>
                    </div>
                </footer>
            </section>
        </main>
    )
}
