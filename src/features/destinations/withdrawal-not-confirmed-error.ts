/** A saved account that an unconfirmed withdrawal still needs, so it cannot be deleted yet. */
export class WithdrawalNotConfirmedError extends Error {
    constructor() {
        super('A withdrawal to this account is not confirmed yet')
        this.name = 'WithdrawalNotConfirmedError'
    }
}
