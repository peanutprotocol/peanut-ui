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
import { OwlBadge, CardOffer, Reveal } from './Illustrations'
import Owl from './og-owl.svg'
import { owlCopy as copy, owlSteps } from './og-owls.copy'
import s from './owls.module.css'
import share from './share.png'

const title = 'Dear OG Owl · Peanut'
const description = 'A badge for early Gnosis Pay cardholders and a guide to switching to the Peanut Card.'
const images = [{ url: share.src, width: share.width, height: share.height, alt: 'Peanut and the OG Owl' }]

export const owlMetadata: Metadata = {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: { title, description, images, type: 'website', url: '/go/og-owls' },
    twitter: { title, description, images, card: 'summary' },
}

const stepImages = [Owl, HandThumbsUp, Coin]
const raised = 'rounded-sm border border-border-default shadow-4'
const cta = `w-fit ${CTA_MOTION}`

export function OgOwlsPage({ invite }: { invite: string }) {
    return (
        <main className={s.page} lang="en">
            <section id="top" className={s.top} aria-labelledby="greeting">
                <header className={s.mast}>
                    <a href="#top" className={s.home} aria-label={copy.home}>
                        <Image src={LOGO_LOCKUP} alt="Peanut" loading="eager" />
                    </a>
                    <nav aria-label={copy.nav}>
                        <LinkButton href="#card" className={s.textLink}>
                            {copy.cardLink}
                        </LinkButton>
                        <LinkButton href="#steps" className={s.textLink}>
                            {copy.guide}
                        </LinkButton>
                        <Button href={invite} plainAnchor variant="secondary" className={cta}>
                            {copy.join}
                        </Button>
                    </nav>
                </header>
                <div className={s.first}>
                    <OwlBadge />
                    <article className={`${s.letter} ${raised}`}>
                        <h1 id="greeting">{copy.greeting}</h1>
                        <p>{copy.intro}</p>
                        <p>
                            {copy.made} <strong>{copy.badge}</strong> {copy.dedication}
                        </p>
                        <div className={s.signature}>
                            <Image className={s.wave} src={HandWaving} alt="" />
                            {copy.team}
                        </div>
                        <div className={s.next}>
                            <Button plainAnchor href="#card" size="large" className={cta}>
                                {copy.seeCard} <span aria-hidden="true">{'↓'}</span>
                            </Button>
                        </div>
                    </article>
                </div>
            </section>

            <section id="card" className={s.card} aria-labelledby="card-heading">
                <Reveal className={s.middle}>
                    <h2 className={s.cardTitle} id="card-heading">
                        <span>{copy.yourNext}</span> <KnerdPullHeadline text={copy.card} />
                    </h2>
                    <KnerdPullSupport />
                    <CardOffer>
                        <Button plainAnchor href="#steps" size="large" variant="secondary" className={cta}>
                            {copy.guide} <span aria-hidden="true">{'↓'}</span>
                        </Button>
                    </CardOffer>
                </Reveal>
            </section>

            <section id="steps" className={s.end} aria-labelledby="steps-heading">
                <Reveal className={s.last}>
                    <h2 id="steps-heading" className={s.stepTitle}>
                        {copy.switchIn}
                        <br />
                        <span>
                            {copy.steps}
                            <Image src={Sparkle} alt="" />
                        </span>
                    </h2>
                    <ol className={s.steps}>
                        {owlSteps.map(({ heading, summary, detail }, i) => (
                            <li key={heading} className={raised}>
                                <details name="switch">
                                    <summary>
                                        <Image src={stepImages[i]} alt="" />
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
                        <p className={s.subline}>{copy.summary}</p>
                        <Button plainAnchor href={invite} size="large" className={cta}>
                            {copy.join} <span aria-hidden="true">{'→'}</span>
                        </Button>
                    </div>
                </Reveal>
                <footer className={s.bottom}>
                    <Image className={s.mascot} src={PEANUT_SITTING} alt="" sizes="90px" />
                    <div className={s.frame}>
                        <Image className={s.word} src={WORDMARK} alt="Peanut" />
                        <p>{copy.legal}</p>
                        <LinkButton href="#top" className={s.textLink}>
                            {copy.back}
                        </LinkButton>
                    </div>
                </footer>
            </section>
        </main>
    )
}
