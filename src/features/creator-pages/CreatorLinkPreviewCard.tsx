// The 1200×630 link-preview image of a creator page, laid out for next/og (flexbox and inline styles
// only). Layout and its reasons: mono engineering/ui/creator-pages.md, "Link preview".
/* eslint-disable @next/next/no-img-element -- next/og draws plain <img>; next/image does not exist there. */

type CreatorLinkPreviewCardProps = {
    kicker: string
    headline: string[]
    /** Data URIs: the renderer runs on the server and reads the files itself. */
    lockupSrc: string
    portraitSrc: string
    nameSrc: string
}

const PINK = '#FF90E8'
const YELLOW = '#FFC900'
const CREAM = '#FAF4F0'

/**
 * Text on the left, the creator's face in a tile in the middle third. WhatsApp and Instagram show
 * a small square cut from the centre, so the face sits inside x 285–915. X draws the domain over
 * the bottom left, so nothing is placed there.
 */
export function CreatorLinkPreviewCard({
    kicker,
    headline,
    lockupSrc,
    portraitSrc,
    nameSrc,
}: CreatorLinkPreviewCardProps) {
    return (
        <div
            style={{
                position: 'relative',
                display: 'flex',
                width: 1200,
                height: 630,
                backgroundColor: PINK,
                fontFamily: 'Roboto Flex',
                color: '#000',
            }}
        >
            <img src={lockupSrc} width={197} height={48} alt="" style={{ position: 'absolute', left: 60, top: 48 }} />

            <div
                style={{
                    position: 'absolute',
                    left: 60,
                    top: 128,
                    height: 64,
                    display: 'flex',
                    alignItems: 'center',
                    padding: '0 26px',
                    borderRadius: 999,
                    backgroundColor: '#000',
                    color: '#fff',
                    fontWeight: 800,
                    fontSize: 38,
                    letterSpacing: 1,
                    textTransform: 'uppercase',
                }}
            >
                {kicker}
            </div>

            <div
                style={{
                    position: 'absolute',
                    left: 60,
                    top: 222,
                    width: 490,
                    display: 'flex',
                    flexDirection: 'column',
                    fontWeight: 900,
                    fontSize: 76,
                    lineHeight: '80px',
                }}
            >
                {headline.map((line) => (
                    <span key={line}>{line}</span>
                ))}
            </div>

            {/* The cut-out is cut flush on its right and bottom: the tile's edges hide both cuts. */}
            <div
                style={{
                    position: 'absolute',
                    left: 570,
                    top: 80,
                    width: 420,
                    height: 510,
                    display: 'flex',
                    overflow: 'hidden',
                    backgroundColor: YELLOW,
                    border: '4px solid #000',
                    boxShadow: '12px 12px 0 #000',
                    transform: 'rotate(2deg)',
                }}
            >
                <img
                    src={portraitSrc}
                    width={422}
                    height={828}
                    alt=""
                    style={{ position: 'absolute', top: 0, right: -2 }}
                />
            </div>

            <img
                src={nameSrc}
                width={250}
                height={105}
                alt=""
                style={{
                    position: 'absolute',
                    left: 915,
                    top: 498,
                    border: `3px solid ${CREAM}`,
                    transform: 'rotate(-4deg)',
                }}
            />
        </div>
    )
}
