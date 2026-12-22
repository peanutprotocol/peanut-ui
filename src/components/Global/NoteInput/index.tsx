import BaseInput from '@/components/0_Bruddle/BaseInput'

const NOTE_MAX_LENGTH = 140

interface NoteInputProps {
    value: string | undefined
    placeholder: string
    onChange: (value: string) => void
}

/** The note on a send or a request. It stops at 140 characters, so it counts them while the user types. */
export default function NoteInput({ value = '', placeholder, onChange }: NoteInputProps) {
    return (
        <BaseInput
            placeholder={placeholder}
            value={value}
            maxLength={NOTE_MAX_LENGTH}
            onChange={(e) => onChange(e.target.value)}
            rightContent={
                value ? (
                    <span className="text-body-xs text-foreground-secondary tabular-nums">
                        {value.length}/{NOTE_MAX_LENGTH}
                    </span>
                ) : undefined
            }
        />
    )
}
