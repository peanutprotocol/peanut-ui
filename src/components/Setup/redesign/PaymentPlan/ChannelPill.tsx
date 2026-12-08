'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { CONCEPT_ICONS, type ConceptIcon } from '@/components/0_Bruddle/conceptIcons'
import { DrawerSelect } from '@/components/0_Bruddle/DrawerSelect'
import { IconBubble, type IconBubbleColor } from '@/components/0_Bruddle/IconBubble'
import { Icon } from '@/components/Global/Icons/Icon'
import Loading from '@/components/Global/Loading'
import { SETUP_CHANNEL_CONCEPTS, type SetupChannel } from '@/features/setup/paymentChannels'
import { useSignupControl } from '@/features/setup/useSignupControl'

/** The pill's 24 px icon slot: a spinner while options load, grey "?" before a choice, else the channel's mark. */
function PillIcon({ channel, loading }: { channel: SetupChannel | null; loading: boolean }) {
    if (loading) return <Loading className="size-4 text-foreground-secondary" />
    if (!channel) return <Icon name="question-mark" size={20} className="text-foreground-secondary" />
    return <ChannelIcon channel={channel} size="xs" />
}

/**
 * A channel's mark, as dev's ChannelIcon and the rest of the app draw it (a bank is green, Pix and Mercado Pago are
 * their mark, the Peanut Card its yellow bubble): 24 px in the pill, 32 px in the drawer row.
 */
function ChannelIcon({ channel, size }: { channel: SetupChannel; size: 'xs' | 's' }) {
    const concept = SETUP_CHANNEL_CONCEPTS[channel]
    const mark: ConceptIcon = CONCEPT_ICONS[concept]
    if ('logo' in mark) return <IconBubble logo={mark.logo} size={size} />
    const color: IconBubbleColor = concept === 'bank' ? 'green' : mark.color
    return <IconBubble {...mark} size={size} color={color} />
}

/**
 * A channel pill in the 08 sentence, opening a DrawerSelect (dev's ChannelPicker). The pill hugs its label, as in
 * the mock stills ("Choose" ~135 px at 390); the sentence keeps its lines because each lead word and its pill sit on
 * a line of their own (PlanSentence). The pill shrinks to its line only when that is narrower. While options load the
 * pill waits with a spinner and cannot open.
 */
export function ChannelPill<C extends SetupChannel>({
    kind,
    title,
    value,
    options,
    label,
    pillLabel,
    placeholder,
    loading,
    open,
    onOpenChange,
    onChange,
}: {
    kind: 'funding' | 'payment'
    title: string
    value: C | null
    options: readonly C[]
    /** The full label: drawer rows and the accessible name. */
    label: (channel: C) => string
    pillLabel: (channel: C) => string
    placeholder: string
    loading: boolean
    open?: boolean
    onOpenChange?: (open: boolean) => void
    onChange: (channel: C) => void
}) {
    const { track } = useSignupControl()
    const control = `${kind}_channel`
    const shown = value ? pillLabel(value) : placeholder
    return (
        <DrawerSelect<C>
            title={title}
            value={value}
            open={open}
            onOpenChange={onOpenChange}
            onChange={(channel) => {
                track(control, 'select', channel)
                onChange(channel)
            }}
            onOpen={() => {
                track(control, 'open')
                // vaul leaves focus on the pill behind the modal sheet, so Tab first walked the hidden page (review
                // R2-06). DrawerSelect does not pass Radix's onOpenAutoFocus through, so move focus to the sheet once
                // it is mounted; Radix then traps Tab inside and returns focus to the pill on close.
                requestAnimationFrame(() => {
                    const sheet = document.querySelector<HTMLElement>('[role="dialog"][data-state="open"]')
                    if (sheet && !sheet.contains(document.activeElement)) sheet.focus()
                })
            }}
            onDismiss={() => track(control, 'dismiss')}
            options={options.map((channel) => ({
                value: channel,
                label: label(channel),
                leading: <ChannelIcon channel={channel} size="s" />,
            }))}
            trigger={
                <Button
                    variant="secondary"
                    size="compact"
                    shadowSize="2"
                    disabled={loading}
                    aria-busy={loading || undefined}
                    aria-label={`${title}: ${value ? label(value) : placeholder}`}
                    aria-haspopup="dialog"
                    data-testid={`setup-${kind}-channel`}
                    data-pill-state={loading ? 'loading' : value ? 'chosen' : 'empty'}
                    className="mx-1.5 inline-flex w-fit min-w-0 shrink signup-sm:mr-0 signup-sm:ml-1"
                    icon={<PillIcon channel={value} loading={loading} />}
                    iconContainerClassName="size-6"
                >
                    <span className="block min-w-0 truncate text-left" title={shown} data-fit-label={kind}>
                        {shown}
                    </span>
                    <Icon name="chevron-down" size={20} className="shrink-0" />
                </Button>
            }
        />
    )
}
