import type { CSSProperties } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import Title from '@/components/0_Bruddle/Title'
import { cardFor } from '@/features/social-preview/card-for'
import { FIXTURES } from '@/features/social-preview/fixtures'
import { knerdFit } from '@/features/social-preview/format'
import { resolveCardLocale } from '@/features/social-preview/language'
import { LOCKUP, placeLockups } from '@/features/social-preview/lockup'
import { cardImageUrl, CARD_HEIGHT, CARD_WIDTH } from '@/features/social-preview/social-preview'
import type { CardSpec } from '@/features/social-preview/types'
import { DocHeader } from '../../_components/DocHeader'
import { DocPage } from '../../_components/DocPage'
import { DocSection } from '../../_components/DocSection'
import { CARD_CATALOG, CARD_RULES } from './social-preview-data'

/*
 * The social preview section of the design system (plan section 7). Server
 * component: every example is a real card from the generator, sealed at build
 * time and drawn by /api/og, never a redrawn copy.
 */

const ACCENTED_CAPITALS = 'Á É Í Ó Ú Ã Õ Â Ê Ô Ñ Ü'

const LOCKUP_SPEC: [string, string][] = [
    ['Label size', `${LOCKUP.labelScale} × Knerd size`],
    ['Knerd top', `label top + ${LOCKUP.wordDrop} × label size`],
    ['Accented capital', `Knerd top + ${LOCKUP.accentDrop} × Knerd size when the word has ${ACCENTED_CAPITALS}`],
    ['Next lockup', `Knerd top + ${LOCKUP.wordAdvance} × Knerd size + ${LOCKUP.gap} px`],
    [
        'Label style',
        `weight ${LOCKUP.labelWeight}, letter-spacing ${LOCKUP.labelLetterSpacing}, line-height ${LOCKUP.labelLineHeight}; ${LOCKUP.labelIndent} px right of the Knerd word when left-aligned`,
    ],
    ['Paint order', 'Label above the Knerd word: cards paint the words first, then the art, then the labels'],
    ['Knerd size', 'Fitted to its box with measured advance widths (knerdFit in format.ts), never a guess'],
]

// the live example: es-AR D-A, because VIVÍS shows the accent drop and EXTERIOR does not
const EXAMPLE_LOCALE = 'es-AR'
const EXAMPLE_WIDTH = 280
// the card renderer's Knerd box pads 0.22 em above the glyphs (render/primitives.tsx KnerdWord); same box here
const KNERD_BOX_TOP_EM = 0.22

// chat apps crop the centred 630 px square (ruling 8)
const squareStyle: CSSProperties = {
    left: `${(((CARD_WIDTH - CARD_HEIGHT) / 2 / CARD_WIDTH) * 100).toFixed(3)}%`,
    width: `${((CARD_HEIGHT / CARD_WIDTH) * 100).toFixed(3)}%`,
}

function LockupExample() {
    const { spec } = cardFor({ kind: 'default', locale: EXAMPLE_LOCALE }, EXAMPLE_LOCALE)
    const lines = spec.t === 'default' ? spec.lines : []
    const size = Math.min(...lines.map(({ word }) => knerdFit(word, EXAMPLE_WIDTH, 96)))
    const { labelSize, placements, bottom } = placeLockups(lines, 0, size)
    const boxStyle: CSSProperties = { height: bottom + KNERD_BOX_TOP_EM * size }
    const labelStyle = (top: number): CSSProperties => ({
        top,
        left: LOCKUP.labelIndent,
        fontSize: labelSize,
        fontWeight: LOCKUP.labelWeight,
        letterSpacing: LOCKUP.labelLetterSpacing,
        lineHeight: LOCKUP.labelLineHeight,
    })
    const wordStyle = (top: number): CSSProperties => ({ top, fontSize: size, paddingTop: KNERD_BOX_TOP_EM * size })

    return (
        <div className="overflow-hidden rounded-sm bg-background-brand p-6">
            <div className="relative" style={boxStyle}>
                {placements.map(({ word, wordTop }) => (
                    <div key={word} className="absolute left-0 flex" style={wordStyle(wordTop)}>
                        <Title text={word} />
                    </div>
                ))}
                {placements.map(({ label, labelTop }) => (
                    <span
                        key={label}
                        className="absolute whitespace-nowrap text-foreground-primary"
                        style={labelStyle(labelTop)}
                    >
                        {label}
                    </span>
                ))}
            </div>
        </div>
    )
}

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
    return (
        <div className="overflow-x-auto rounded-sm border border-border-default">
            <table className="w-full border-collapse text-left text-body-s">
                <thead>
                    <tr className="bg-background-page">
                        {head.map((cell) => (
                            <th key={cell} className="border-b border-border-default px-3 py-2 font-medium">
                                {cell}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {rows.map((row) => (
                        <tr key={row.join('|')} className="bg-background-default">
                            {row.map((cell, i) => (
                                <td key={i} className="border-b border-border-default px-3 py-2 align-top">
                                    {cell}
                                </td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    )
}

type Example = { id: string; spec: CardSpec; title: string; url: string }

/** One fixture per template, the first in fixtures.ts (the mock-parity one). */
function examplesByTemplate(): Example[] {
    const seen = new Map<string, Example>()
    for (const { id, subject } of FIXTURES) {
        const { spec, title } = cardFor(subject, resolveCardLocale(subject))
        if (!seen.has(spec.t)) seen.set(spec.t, { id, spec, title, url: cardImageUrl(spec) })
    }
    return [...seen.values()]
}

export default function SocialPreviewPage() {
    const examples = examplesByTemplate()
    const built = new Set(examples.map(({ spec }) => spec.t as string))
    const rows = CARD_CATALOG.filter(({ template }) => built.has(template))

    return (
        <DocPage>
            <DocHeader
                title="Social previews"
                description="The link-preview cards chat apps and social sites show for a Peanut link. One generator draws them all (src/features/social-preview); this page shows its rules and real renders."
            />

            <DocSection
                title="The lockup rule"
                description="A label above a Knerd word, as on the landing page. The card renderer and the example below read the same numbers from lockup.ts."
            >
                <LockupExample />
                <Table head={['Property', 'Rule']} rows={LOCKUP_SPEC} />
                <p className="text-body-s">
                    The example is drawn with the DS <code>Title</code> and placed by <code>placeLockups</code>. The
                    cards draw Knerd with their own port of the same treatment, because the image renderer has no CSS
                    pseudo-elements. Only the site default card uses the lockup; the headline family places a fixed 48
                    px lead above its Knerd kicker, as mocked.
                </p>
            </DocSection>

            <DocSection
                title="Card families"
                description="Three families (headline, identity, money), plus the site default and the blog card. A card is listed once its template is built."
            >
                <Table
                    head={['Card', 'Family', 'Template', 'Routes', 'Inputs', 'Ground']}
                    rows={rows.map((r) => [`${r.id} ${r.name}`, r.family, r.template, r.routes, r.inputs, r.ground])}
                />
                <p className="text-body-s text-foreground-secondary">
                    {rows.length} of {CARD_CATALOG.length} approved cards are built.
                </p>
            </DocSection>

            <DocSection
                title="One card per template"
                description="Rendered by /api/og from a fixture. The dashed box is the centred 630 px square that chat apps crop: chat cards keep their Knerd inside it. The receipt card (T2) is the accepted exception."
            >
                <ul className="grid grid-cols-1 gap-8 xl:grid-cols-2">
                    {examples.map(({ id, spec, title, url }) => (
                        <li key={spec.t} className="flex min-w-0 flex-col gap-2">
                            <div className="relative w-full border border-border-default">
                                <Image
                                    src={url}
                                    alt={spec.alt}
                                    width={CARD_WIDTH}
                                    height={CARD_HEIGHT}
                                    unoptimized
                                    className="block h-auto w-full"
                                />
                                <div
                                    aria-hidden
                                    className="pointer-events-none absolute top-0 h-full border-2 border-dashed border-border-default"
                                    style={squareStyle}
                                />
                            </div>
                            <p className="text-body-s-semibold">
                                {id} · template {spec.t}
                            </p>
                            <p className="text-body-s text-foreground-secondary">{title}</p>
                        </li>
                    ))}
                </ul>
            </DocSection>

            <DocSection title="Rules" description="Every card follows these.">
                <ul className="space-y-2 list-disc pl-6 text-body-s">
                    {CARD_RULES.map((rule) => (
                        <li key={rule}>{rule}</li>
                    ))}
                </ul>
            </DocSection>

            <DocSection
                title="Every fixture"
                description="The QA gallery draws every card in every state and language, with its title and description."
            >
                <Link href="/dev/social-previews" className="text-body-s underline">
                    Open the social preview gallery →
                </Link>
            </DocSection>
        </DocPage>
    )
}
