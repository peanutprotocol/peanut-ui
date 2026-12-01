/** The spendable balance the card needs before the application starts. */
export const CARD_MIN_BALANCE_USD = 10

/** Every page the add-money drawer opens comes back to the funding step. */
export const CARD_FUNDING_RETURN_TO = '/card?card_step=funding'

/**
 * Set when the person taps "Add money" on the step before the $10 step: the funding step then opens the
 * bank way that fits them at once, so the tap lands on the deposit details, not on a choice of methods
 * (Release 171 journey, card-add-10-links-to-deposit). Session storage, because the tap on the entry
 * screen remounts the flow. Read once, so coming back from a bank page shows the step itself.
 */
export const cardOpenBankKey = (userId: string) => `card_gate_open_bank_v1:${userId}`
