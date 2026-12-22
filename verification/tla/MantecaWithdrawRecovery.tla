----------------------- MODULE MantecaWithdrawRecovery -----------------------
(* Manteca bank withdrawal recovery & cross-device correlation protocol.
   Models: src/features/withdraw/manteca-withdraw-recovery.ts, src/features/withdraw/views/MantecaBankWithdrawFlow.tsx, src/features/withdraw/manteca-unsaved-destination.ts
   Spec-local: Manteca UI recovery states (holdKind, accountsLoaded, sameTab, historyRow, submitOutcome).

   Captures the Manteca-specific recovery hazards above ChargeSendFlow:
   - Saved-account hold vs unsaved (`new`) or deleted-account hold (`destination = null`).
   - Cold reload while `user.accounts` is still hydrating (`accountsLoaded = FALSE`):
     must wait (`settling`), never degrade `destination` to `null` or mis-match.
   - Cross-device safety: when `destination = null` (saved account deleted, or a `new`
     hold read in a tab that did not send it), a completed Manteca withdrawal from another
     device in `/users/history` must NEVER clear this device's guard or render as this
     submission's success.
   - An unsaved (`new`) hold read in the tab that sent it knows its destination: that tab
     keeps it in session storage, tied to the order (`sameTab`), and matches only its own row.
   - Ambiguous submit outcomes (`USER_OP_RECEIPT_TIMEOUT`, `Unexpected error`, `408`, any
     `5xx` not proven pre-broadcast/reverted — including `Manteca withdraw failed`, `Withdraw
     cancelled`, unhandled 500s, and proxy 502/503/504 JSON — and the still-confirming 409s:
     `FUNDING_PENDING_CONFIRMATION`, `WITHDRAWAL_PENDING_CONFIRMATION`, `Rain reservation
     expired or no longer owned`) must route to recovery and keep the guard held until
     chain/Rain proof (`not_sent`) or aged `ReleaseWarned`. All but the receipt timeout are
     abstracted into `funding_pending`: the money may have moved and no order is proven. The
     409s are the same answers through POST /pix/withdraw/submit
     (src/features/pix/usePixWithdrawSubmit.ts, `isSubmitStillConfirming`).
   - `clean_fail` is a definite refusal: any other 4xx, or a failure proven before broadcast.
   - `refused` is a 500 with a `MANTECA_WITHDRAW_REFUSED*` code: Manteca refused the order after
     the money arrived, no order exists and the refund is on record. It is final: the guard goes.
   - A known transfer (`chainProof = "sent"`) keeps the guard at any age. Its own completed refund
     (`refunded`, matched by the transfer, so the destination does not matter) ends it. The FAILED
     row alone does not: it does not say where the money is, and an order may still exist.

   Mode = "fixed"                          All guards enforced.
   Mode = "buggy_unsaved_match"            `destination = null` matches another device's
                                           single COMPLETED history row -> false completion.
   Mode = "buggy_accounts_race"            Saved-account hold reads before `accountsLoaded`
                                           and degrades destination to null -> mis-matches.
   Mode = "buggy_receipt_timeout_clears"   `USER_OP_RECEIPT_TIMEOUT` clears pay guard instead
                                           of calling recover -> double send possible.
   Mode = "buggy_pending_conflict_clears"  A still-confirming 409 is read as a 4xx refusal and
                                           clears the guard -> double send possible.
   Mode = "buggy_failed_row_releases"      The withdrawal's own FAILED row clears the guard before
                                           the money is back -> double send possible. *)

EXTENDS Naturals

CONSTANTS Mode

VARIABLES
    holdKind,           \* "saved" | "new" | "deleted"
    accountsLoaded,     \* BOOLEAN
    guardActive,        \* BOOLEAN
    submitOutcome,      \* "none" | "receipt_timeout" | "funding_pending" | "clean_fail" | "refused"
    otherDeviceHistory, \* "none" | "completed"
    ownHistory,         \* "none" | "completed" | "failed"
    chainProof,         \* "unknown" | "not_sent" | "sent"
    refunded,           \* BOOLEAN: the refund of this send's transfer completed
    screen,             \* "review" | "recovering" | "success" | "failed" | "warned" | "returned"
    sends,              \* 0..2
    falseSuccess,       \* BOOLEAN ghost: another device's completed row rendered as our success
    sameTab             \* BOOLEAN: the reading tab sent the `new` hold and keeps its destination

vars == <<holdKind, accountsLoaded, guardActive, submitOutcome, otherDeviceHistory,
          ownHistory, chainProof, refunded, screen, sends, falseSuccess, sameTab>>

TypeOK ==
    /\ holdKind \in {"saved", "new", "deleted"}
    /\ accountsLoaded \in BOOLEAN
    /\ guardActive \in BOOLEAN
    /\ submitOutcome \in {"none", "receipt_timeout", "funding_pending", "clean_fail", "refused"}
    /\ otherDeviceHistory \in {"none", "completed"}
    /\ ownHistory \in {"none", "completed", "failed"}
    /\ chainProof \in {"unknown", "not_sent", "sent"}
    /\ refunded \in BOOLEAN
    /\ screen \in {"review", "recovering", "success", "failed", "warned", "returned"}
    /\ sends \in 0..2
    /\ falseSuccess \in BOOLEAN
    /\ sameTab \in BOOLEAN

Init ==
    /\ holdKind \in {"saved", "new", "deleted"}
    /\ accountsLoaded \in BOOLEAN
    /\ guardActive = FALSE
    /\ submitOutcome = "none"
    /\ otherDeviceHistory \in {"none", "completed"}
    /\ ownHistory = "none"
    /\ chainProof = "unknown"
    /\ refunded = FALSE
    /\ screen = "review"
    /\ sends = 0
    /\ falseSuccess = FALSE
    /\ sameTab \in BOOLEAN

\* User initiates withdrawal (requires ~guardActive). A new send has its own row, transfer and refund.
StartSubmit ==
    /\ ~guardActive
    /\ screen \in {"review", "failed", "returned"}
    /\ sends < 2
    /\ guardActive' = TRUE
    /\ sends' = sends + 1
    /\ submitOutcome' = "none"
    /\ ownHistory' = "none"
    /\ chainProof' = "unknown"
    /\ refunded' = FALSE
    /\ UNCHANGED <<holdKind, accountsLoaded, otherDeviceHistory, screen, falseSuccess, sameTab>>

\* Response arrives: ambiguous receipt timeout / funding pending (incl. a 5xx order failure after
\* broadcast), clean pre-send failure (incl. any 4xx), or a refusal with its refund on record
SubmitReturns(out) ==
    /\ guardActive
    /\ submitOutcome = "none"
    /\ out \in {"receipt_timeout", "funding_pending", "clean_fail", "refused"}
    /\ submitOutcome' = out
    /\ IF out = "refused"
       THEN /\ ownHistory' = "failed"
            /\ chainProof' = "sent"
       ELSE UNCHANGED <<ownHistory, chainProof>>
    /\ IF \/ out \in {"clean_fail", "refused"}
          \/ (out = "receipt_timeout" /\ Mode = "buggy_receipt_timeout_clears")
          \/ (out = "funding_pending" /\ Mode = "buggy_pending_conflict_clears")
       THEN /\ guardActive' = FALSE
            /\ screen' = "failed"
       ELSE /\ screen' = "recovering"
            /\ UNCHANGED guardActive
    /\ UNCHANGED <<holdKind, accountsLoaded, otherDeviceHistory, refunded, sends, falseSuccess, sameTab>>

\* User accounts finish hydrating after cold reload
AccountsHydrate ==
    /\ ~accountsLoaded
    /\ accountsLoaded' = TRUE
    /\ UNCHANGED <<holdKind, guardActive, submitOutcome, otherDeviceHistory, ownHistory, chainProof, refunded, screen, sends, falseSuccess, sameTab>>

\* Chain/backend eventually learns real outcome of this send
WorldSettles(hist, proof) ==
    /\ guardActive
    /\ submitOutcome \in {"receipt_timeout", "funding_pending"}
    /\ ownHistory = "none"
    /\ hist \in {"completed", "failed"}
    /\ proof \in {"not_sent", "sent"}
    /\ ~(hist = "completed" /\ proof = "not_sent")
    /\ ownHistory' = hist
    /\ chainProof' = proof
    /\ UNCHANGED <<holdKind, accountsLoaded, guardActive, submitOutcome, otherDeviceHistory, refunded, screen, sends, falseSuccess, sameTab>>

\* The backend gives back the money of a failed withdrawal, and its refund completes
RefundCompletes ==
    /\ ownHistory = "failed"
    /\ chainProof = "sent"
    /\ ~refunded
    /\ refunded' = TRUE
    /\ UNCHANGED <<holdKind, accountsLoaded, guardActive, submitOutcome, otherDeviceHistory, ownHistory, chainProof, screen, sends, falseSuccess, sameTab>>

\* A recovery that ends the hold changes only the guard and the screen
Release(to) ==
    /\ guardActive' = FALSE
    /\ screen' = to
    /\ UNCHANGED <<holdKind, accountsLoaded, submitOutcome, otherDeviceHistory, ownHistory, chainProof, refunded, sends, sameTab>>

\* Recovery pass reads /users/history + chain proof
RunRecovery ==
    /\ guardActive
    /\ screen = "recovering"
    /\ LET waitingForAccounts == (holdKind = "saved" /\ ~accountsLoaded /\ Mode # "buggy_accounts_race")
           destinationKnown   == (holdKind = "saved" /\ accountsLoaded) \/ (holdKind = "new" /\ sameTab)
           buggyNullMatch     == (Mode = "buggy_unsaved_match" /\ ~destinationKnown /\ otherDeviceHistory = "completed" /\ ownHistory = "none")
           buggyRaceMatch     == (Mode = "buggy_accounts_race" /\ holdKind = "saved" /\ ~accountsLoaded /\ otherDeviceHistory = "completed" /\ ownHistory = "none")
           buggyFailedRow     == (Mode = "buggy_failed_row_releases" /\ destinationKnown /\ ownHistory = "failed")
       IN
       IF waitingForAccounts THEN
           UNCHANGED vars
       ELSE IF buggyNullMatch \/ buggyRaceMatch THEN
           /\ falseSuccess' = TRUE
           /\ Release("success")
       ELSE IF refunded \/ buggyFailedRow THEN
           /\ Release("returned")
           /\ UNCHANGED falseSuccess
       ELSE IF destinationKnown /\ ownHistory = "completed" THEN
           /\ Release("success")
           /\ UNCHANGED falseSuccess
       ELSE IF chainProof = "not_sent" THEN
           /\ Release("failed")
           /\ UNCHANGED falseSuccess
       ELSE IF chainProof = "sent" THEN
           \* A known transfer that did not come back: the confirming screen, at any age
           UNCHANGED vars
       ELSE
           \* Still settling (e.g. unsaved hold or in-flight tx) — release only via aged ReleaseWarned
           /\ Release("warned")
           /\ UNCHANGED falseSuccess

Next ==
    \/ StartSubmit
    \/ \E o \in {"receipt_timeout", "funding_pending", "clean_fail", "refused"} : SubmitReturns(o)
    \/ AccountsHydrate
    \/ \E h \in {"completed", "failed"}, p \in {"not_sent", "sent"} : WorldSettles(h, p)
    \/ RefundCompletes
    \/ RunRecovery

Spec == Init /\ [][Next]_vars

NoCrossDeviceFalseCompletion == ~falseSuccess
NoDoubleSendAfterReceiptTimeout ==
    (submitOutcome = "receipt_timeout" /\ chainProof # "not_sent" /\ ~refunded /\ screen # "warned" /\ screen # "success") => guardActive
NoDoubleSendWhileFundingPending ==
    (submitOutcome = "funding_pending" /\ chainProof # "not_sent" /\ ~refunded /\ screen # "warned" /\ screen # "success") => guardActive
\* A withdrawal whose money moved and whose answer said nothing keeps the guard until it is paid or refunded.
NoReleaseBeforeRefund ==
    (submitOutcome \in {"receipt_timeout", "funding_pending"} /\ chainProof = "sent" /\ ownHistory # "completed" /\ ~refunded) => guardActive

=============================================================================
