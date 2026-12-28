'use client'

import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { Icon } from '../Icons/Icon'

interface AttachmentProps {
    message: string
    fileUrl: string
}

const Attachment = ({ message, fileUrl }: AttachmentProps) => {
    const t = useTranslations('global')
    if (!fileUrl && !message) return null

    return (
        // a note with no spaces (a pasted link or code) must break, not run out of its card
        <div className="text-body-s wrap-anywhere text-foreground-secondary">
            {fileUrl ? (
                // ph-sensitive: the payment note is free text from a user
                <Link href={fileUrl} target="_blank" rel="noreferrer" className="ph-sensitive flex items-center gap-2">
                    {message ? `${message}` : t('attachment.viewAttachment')}
                    <Icon name="external-link" className="h-4 w-4" />
                </Link>
            ) : (
                message
            )}
        </div>
    )
}

export default Attachment
