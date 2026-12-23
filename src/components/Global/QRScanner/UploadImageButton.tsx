import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'

// A QR that arrives as an image on this phone cannot be scanned by its own
// camera, so the image is a way in next to paste. Primary for the same reason
// as the paste button: the secondary's black shadow is lost on the camera feed.
export default function UploadImageButton({ onClick }: { onClick: () => void }) {
    const t = useTranslations('global')
    return (
        <Button variant="primary" size="small" icon="upload-cloud" onClick={onClick} className="w-fit">
            {t('qrScanner.uploadImage')}
        </Button>
    )
}
