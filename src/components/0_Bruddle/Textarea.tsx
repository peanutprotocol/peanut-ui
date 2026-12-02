import { forwardRef } from 'react'
import { twMerge } from '@/utils/tw'

// code-only exception: no figma board for a multi-line input. it is the
// input board's recipe (`.input` in globals.css) with free height, so the
// focus ring, the aria-invalid border and the disabled fill match BaseInput.

interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
    /** visible lines before the box grows a scroll bar; default 6 */
    rows?: number
}

/** Multi-line text entry: a typed answer or a long note. One line of text is BaseInput. */
const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(({ className, rows = 6, ...props }, ref) => (
    // `select-text`: the page body turns selection off, and a typed answer must be selectable to edit it
    <textarea
        ref={ref}
        rows={rows}
        className={twMerge('input h-auto resize-none py-3 select-text', className)}
        {...props}
    />
))

Textarea.displayName = 'Textarea'

export { Textarea }
