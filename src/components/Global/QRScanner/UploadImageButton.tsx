import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'

// A QR that arrives as an image on this phone cannot be scanned by its own
// camera, so the image is a way in next to paste. Secondary: Paste stays the
// one primary, and this is the second path of equal weight (design.md). The
// white fill reads on the dark camera ground even where its shadow is lost.
export default function UploadImageButton({ onClick, loading }: { onClick: () => void; loading?: boolean }) {
    const t = useTranslations('global')
    return (
        <Button variant="secondary" size="small" icon="image" onClick={onClick} loading={loading} className="w-fit">
            {t('qrScanner.photos')}
        </Button>
    )
}
