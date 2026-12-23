// the 8 email types. the art and the code live in peanut-api-ts src/notifications/templates;
// the pictures in public/dev/emails are renders of one real template per type.

export interface EmailType {
    /** picture name in public/dev/emails */
    id: string
    title: string
    rule: string
    art: string
    band: 'Yellow' | 'Pink'
    header: string
    examples: string
    /** height of the light picture at 375 wide */
    height: number
}

export const EMAIL_TYPES: EmailType[] = [
    {
        id: 'failed',
        title: 'Failed or returned',
        rule: 'It did not work. Say where the money is, then what to do next.',
        art: 'Sad peanut',
        band: 'Pink',
        header: 'theme.headers.sad',
        examples: 'Card declined, deposit failed, withdrawal returned',
        height: 662,
    },
    {
        id: 'security',
        title: 'Security or under review',
        rule: 'An account change, a wait or a check. Nothing has failed.',
        art: 'Thinking peanut',
        band: 'Pink',
        header: 'theme.headers.thinking',
        examples: 'Email changed, card locked, deposit under review',
        height: 538,
    },
    {
        id: 'action',
        title: 'You need to act',
        rule: 'The user has one thing to do. The button does it.',
        art: 'Pointing peanut',
        band: 'Yellow',
        header: 'theme.headers.pointing',
        examples: 'Documents needed, finish card setup, peso transfer waiting',
        height: 498,
    },
    {
        id: 'badge',
        title: 'Badge unlocked',
        rule: 'The user earned a badge. The badge is the header.',
        art: 'The badge itself, moving',
        band: 'Pink',
        header: 'badgeHeader(badgeId, name)',
        examples: 'Every badge that can be earned',
        height: 571,
    },
    {
        id: 'money-in',
        title: 'Money arrived',
        rule: 'Money is in the balance or on the card.',
        art: 'The $ or € coin. Another currency gets the sitting peanut on yellow',
        band: 'Pink',
        header: 'coinHeader(currency)',
        examples: 'Deposit, refund, reward, money from a friend',
        height: 588,
    },
    {
        id: 'money-out',
        title: 'Money going out',
        rule: 'Money left the balance. Add the step tracker while it is still on its way.',
        art: 'Walking peanut',
        band: 'Yellow',
        header: 'theme.headers.walking',
        examples: 'Withdrawal started, sent or delivered',
        height: 704,
    },
    {
        id: 'good-news',
        title: 'Good news',
        rule: 'Something worked and it is not about an amount.',
        art: 'Envelope for an invite, tick for verified, card for a ready card',
        band: 'Yellow',
        header: 'theme.headers.envelope, .verified or .happyCard',
        examples: 'Invite accepted, verified, card ready',
        height: 558,
    },
    {
        id: 'receipt',
        title: 'Receipt or general message',
        rule: 'None of the types above fits.',
        art: 'Sitting peanut: small on a receipt, large on a message',
        band: 'Yellow',
        header: 'theme.headers.sittingSmall or theme.images.peanutSitting',
        examples: 'Card payment, QR payment, welcome, statement',
        height: 545,
    },
]

export const EMAIL_CODE = `<EmailLayout
    preview={title}
    title={t(language, 'deposit.bankReturned.email.heading')}
    image={theme.headers.sad}
    ctaText={ctaText}
    ctaUrl={ctaUrl}
    language={language}
>
    <BigFact>{money}</BigFact>
    <P>{body}</P>
    <DetailRow label={reasonLabel} value={reason} />
    <Note>{smallPrint}</Note>
</EmailLayout>`
