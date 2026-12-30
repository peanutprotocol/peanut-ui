/**
 * The API answered that it does not keep this operation for the unlock charge. An operation goes to the bundler only
 * after the API kept it, so one that was refused never left this device.
 */
export class UnlockBindRefusedError extends Error {
    constructor() {
        super('The operation was not reserved')
        this.name = 'UnlockBindRefusedError'
    }
}
