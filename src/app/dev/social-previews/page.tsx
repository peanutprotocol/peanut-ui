import Image from 'next/image'
import DevPageShell from '@/app/(mobile-ui)/dev/_components/DevPageShell'
import { cardFor } from '@/features/social-preview/card-for'
import { FIXTURES } from '@/features/social-preview/fixtures'
import { resolveCardLocale } from '@/features/social-preview/language'
import { cardImageUrl, CARD_HEIGHT, CARD_WIDTH } from '@/features/social-preview/social-preview'

/*
 * QA gallery: every social preview fixture as the crawler sees it. The render
 * diff (scripts/social-preview-diff.ts) and the e2e spec
 * (e2e/flows/social-preview.spec.ts) read the images by their data attributes.
 * Static: the cards are sealed at build time, like every static page's card.
 */

// chat apps crop the centred 630 px square (ruling 8)
const SQUARE_LEFT = `${(((CARD_WIDTH - CARD_HEIGHT) / 2 / CARD_WIDTH) * 100).toFixed(3)}%`
const SQUARE_WIDTH = `${((CARD_HEIGHT / CARD_WIDTH) * 100).toFixed(3)}%`

export default function SocialPreviewsGallery() {
    const cards = FIXTURES.map(({ id, subject }) => {
        const { spec, title, description } = cardFor(subject, resolveCardLocale(subject))
        return { id, spec, title, description, url: cardImageUrl(spec) }
    })

    return (
        <DevPageShell
            title="Social previews"
            description="Every link-preview card fixture, sealed and drawn by /api/og. The dashed box is the square chat apps crop."
        >
            <ul className="grid w-full grid-cols-1 gap-8 xl:grid-cols-2">
                {cards.map(({ id, spec, title, description, url }) => (
                    <li key={id} className="flex min-w-0 flex-col gap-2">
                        <div className="relative w-full border border-border-default">
                            <Image
                                src={url}
                                alt={spec.alt}
                                width={CARD_WIDTH}
                                height={CARD_HEIGHT}
                                unoptimized
                                className="block h-auto w-full"
                                data-id={id}
                                data-template={spec.t}
                                data-audience={spec.audience}
                            />
                            <div
                                aria-hidden
                                className="pointer-events-none absolute top-0 h-full border-2 border-dashed border-border-default"
                                style={{ left: SQUARE_LEFT, width: SQUARE_WIDTH }}
                            />
                        </div>
                        <p className="text-sm font-bold">
                            {id} · {spec.t} · {spec.locale} · {spec.audience}
                        </p>
                        <p className="text-sm">{title}</p>
                        <p className="text-sm text-foreground-secondary">{description}</p>
                    </li>
                ))}
            </ul>
        </DevPageShell>
    )
}
