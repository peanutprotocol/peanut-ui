'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { FieldError } from '@/components/0_Bruddle/FieldError'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { useFormatter, useTranslations } from 'next-intl'
import { useRef } from 'react'
import type { FileProblem } from '../requestFlow'

/** The line under the picker for each file problem. */
const FILE_PROBLEM_KEYS = {
    too_large: 'fileTooLarge',
    wrong_type: 'fileWrongType',
    files_too_large: 'filesTooLarge',
    image_too_small: 'imageTooSmall',
} as const satisfies Record<FileProblem, string>

/** What the system picker offers: the types the provider takes (pdf, jpeg, png, heic). */
const ACCEPT = 'application/pdf,image/jpeg,image/png,image/heic,.pdf,.jpg,.jpeg,.png,.heic'

/**
 * The documents or photos for one item, three at most. The system picker opens from the row: on iOS it
 * offers the camera, the photo library and Files; on Android, Files and the photos. The picked files stay
 * on the phone until the one send.
 */
export function DocumentPicker({
    files,
    canAdd,
    error,
    errorText,
    disabled = false,
    onAdd,
    onRemove,
    ruleText,
}: {
    files: readonly File[]
    /** the item takes more files */
    canAdd: boolean
    error: FileProblem | null
    /** optional custom error message override (e.g. max file count exceeded) */
    errorText?: string | null
    /** disables adding or removing files while an upload is in flight */
    disabled?: boolean
    onAdd: (files: File[]) => void
    onRemove: (index: number) => void
    /** optional override for the helper line under "Add file" (defaults to Bridge RFI rule) */
    ruleText?: string
}) {
    const t = useTranslations('informationRequest')
    const format = useFormatter()
    const input = useRef<HTMLInputElement>(null)
    // a file under 0.1 MB reads 0.1 MB, never 0 MB
    const size = (bytes: number) =>
        format.number(Math.max(0.1, bytes / (1024 * 1024)), { maximumFractionDigits: 1, minimumFractionDigits: 0 })

    return (
        <div className="flex flex-col gap-1">
            <input
                ref={input}
                type="file"
                accept={ACCEPT}
                multiple
                hidden
                disabled={disabled}
                onChange={(event) => {
                    onAdd(Array.from(event.target.files ?? []))
                    // the same file can be picked again after it was removed
                    event.target.value = ''
                }}
                data-testid="information-request-file-input"
            />
            <ListGroup>
                {files.map((file, index) => (
                    <ListItem
                        key={`${file.name}-${index}`}
                        // a file name can hold a name or an address: masked in the replay, and the remove tap is
                        // sent without its text
                        className="ph-mask ph-sensitive"
                        leading={<IconBubble icon="file-text" size="s" />}
                        title={file.name}
                        truncate
                        body={t('fileSize', { size: size(file.size) })}
                        trailing={
                            <Button
                                variant="ghost"
                                size="small"
                                shape="square"
                                icon="trash"
                                disabled={disabled}
                                aria-label={t('removeFile', { name: file.name })}
                                onClick={() => onRemove(index)}
                            />
                        }
                    />
                ))}
                {canAdd && (
                    <ListItem
                        leading={<IconBubble icon="plus" size="s" />}
                        title={t('addFile')}
                        body={ruleText ?? t('fileRule')}
                        bodyWrap
                        onClick={disabled ? undefined : () => input.current?.click()}
                        data-testid="information-request-add-file"
                    />
                )}
            </ListGroup>
            {(errorText || error) && (
                <FieldError>{errorText ?? (error ? t(FILE_PROBLEM_KEYS[error]) : null)}</FieldError>
            )}
        </div>
    )
}
