import Image from 'next/image'
import { LOGO_LOCKUP } from '@/assets/brand'
import Title from '@/components/0_Bruddle/Title'
import { CreatorPageCta } from '../../CreatorPageCta'
import { CreatorPageShell } from '../../CreatorPageShell'
import type { CreatorPageVariantProps } from '../../variant-props'
import { PALERMO_BANK_COPY } from './palermo-bank.copy'
import styles from './PalermoBank.module.css'

/**
 * The page behind the Palermo poster QR codes: the poster's "$" wall and lying mascot, with the
 * torn rest of an old bank poster under a black strip that says what Peanut is not.
 */
export function PalermoBank(props: CreatorPageVariantProps) {
    const copy = PALERMO_BANK_COPY[props.locale]
    return (
        <CreatorPageShell page={props} className={styles.page}>
            <div className={styles.column}>
                <Image
                    src="/creator-pages/squirrel/bank-scrap.webp"
                    alt=""
                    width={1170}
                    height={596}
                    priority
                    sizes="(min-width: 480px) 480px, 100vw"
                    className={styles.scrap}
                />

                {/* One sentence for a screen reader; the strip shows it as two lines of lettering. */}
                <h1 className={styles.strip}>
                    <span className="sr-only">{copy.notABank}</span>
                    <span aria-hidden className={styles.lead}>
                        {copy.headline.lead}
                    </span>
                    <span aria-hidden className={styles.word}>
                        <Title text={copy.headline.word} />
                    </span>
                </h1>

                <section className={styles.answer}>
                    <Image src={LOGO_LOCKUP} alt={copy.logoAlt} className={styles.logo} />
                    <p className={styles.line}>{copy.line}</p>
                    <CreatorPageCta className={`btn btn-secondary ${styles.cta}`} labels={copy.cta} position="hero" />
                </section>

                {/* The mascot as printed, cropped to its own box (peace-sign tip to the ground line). */}
                <div className={styles.mascot} aria-hidden>
                    {/* eslint-disable-next-line @next/next/no-img-element -- an SVG layer on the poster's artboard, positioned by percentages */}
                    <img src="/creator-pages/squirrel/mascot-lying.svg" alt="" />
                </div>
            </div>
        </CreatorPageShell>
    )
}
