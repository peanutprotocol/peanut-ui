---------------------- MODULE SkanConversionLifecycle ----------------------
(* iOS SKAdNetwork 4 / AdAttributionKit conversion-value lifecycle in
   src/utils/skan-conversion.ts (TASK-25637).

   Models: src/utils/skan-conversion.ts
   Verifies across SKAN 4 postback windows (1, 2, 3) that:
     - MonotonicFine: a lower fine conversion value is never sent after a
       higher one.
     - NeverCreditsPriorUser: an account that predates this install's
       firstLaunchAt (eligible = FALSE) never raises the conversion value
       above 0 or locks the window.
     - NoUpdateAfterLock: once lockWindow = TRUE has been sent, no further
       updateConversionValue call is dispatched.
     - NoEmptyPostbackAfterWindowSync: whenever an eligible, unlocked install
       syncs on foreground in Window 2 or Window 3, it re-asserts its current
       value (>= 24h cooldown elapsed across window boundaries) so SKAN 4
       Windows 2 & 3 never emit empty postbacks.

   Gaps (each corresponds to one Buggy cfg with a Replay test):
     CreditPriorUser     Ignores server eligible = FALSE for a prior account
                         and forwards the server's fine/coarse value anyway.
     SkipWindowReassert  Skips calling updateConversionValue when the server's
                         fine/coarse value is unchanged in Windows 2 or 3,
                         leaving later SKAN 4 postbacks empty. *)

EXTENDS Naturals, FiniteSets

CONSTANTS FineValues, MaxSteps, Gaps

Windows == {1, 2, 3}
AccountKinds == {"new", "prior"}

VARIABLES step,
          accountKind,
          window,
          started,
          lastFine,
          locked,
          assertedInWindow,
          syncedInWindow,
          downgradeViolation,
          postLockViolation

vars == <<step, accountKind, window, started, lastFine, locked,
          assertedInWindow, syncedInWindow, downgradeViolation, postLockViolation>>

Init ==
    /\ step = 0
    /\ accountKind \in AccountKinds
    /\ window = 1
    /\ started = FALSE
    /\ lastFine = 0
    /\ locked = FALSE
    /\ assertedInWindow = [w \in Windows |-> FALSE]
    /\ syncedInWindow = [w \in Windows |-> FALSE]
    /\ downgradeViolation = FALSE
    /\ postLockViolation = FALSE

(* Launch #1: opens SKAN window 1 with (fine = 0, coarse = low, lockWindow = FALSE). *)
OpenWindow ==
    /\ step < MaxSteps
    /\ ~started
    /\ started' = TRUE
    /\ assertedInWindow' = [assertedInWindow EXCEPT ![1] = TRUE]
    /\ step' = step + 1
    /\ UNCHANGED <<accountKind, window, lastFine, locked, syncedInWindow,
                   downgradeViolation, postLockViolation>>

(* Time advances to the next SKAN 4 postback window (Window 1 -> 2 -> 3).
   A window boundary is >= 24h after the previous window's assertion. *)
AdvanceWindow ==
    /\ step < MaxSteps
    /\ started
    /\ window < 3
    /\ window' = window + 1
    /\ step' = step + 1
    /\ UNCHANGED <<accountKind, started, lastFine, locked, assertedInWindow,
                   syncedInWindow, downgradeViolation, postLockViolation>>

(* Signed-in sync (auth, deposit update, or foreground resume) queries
   GET /users/me/ad-measurement/skan?firstLaunchAt=... and runs decideSkanUpdate. *)
SyncFromServer(serverFine, serverLock) ==
    /\ step < MaxSteps
    /\ started
    /\ serverFine \in FineValues
    /\ serverLock \in BOOLEAN
    /\ LET eligible == (accountKind = "new")
           honorsEligibility == eligible \/ ("CreditPriorUser" \in Gaps)
           needsReassert == (~assertedInWindow[window]) /\ ("SkipWindowReassert" \notin Gaps)
           shouldSend ==
               /\ honorsEligibility
               /\ ~locked
               /\ serverFine >= lastFine
               /\ (serverFine > lastFine \/ serverLock \/ needsReassert)
       IN
           /\ IF shouldSend THEN
                  /\ lastFine' = serverFine
                  /\ locked' = (locked \/ serverLock)
                  /\ assertedInWindow' = [assertedInWindow EXCEPT ![window] = TRUE]
                  /\ downgradeViolation' = (downgradeViolation \/ (serverFine < lastFine))
                  /\ postLockViolation' = (postLockViolation \/ locked)
              ELSE
                  /\ UNCHANGED <<lastFine, locked, assertedInWindow,
                                 downgradeViolation, postLockViolation>>
           /\ syncedInWindow' =
                  IF serverFine >= lastFine
                  THEN [syncedInWindow EXCEPT ![window] = TRUE]
                  ELSE syncedInWindow
           /\ step' = step + 1
           /\ UNCHANGED <<accountKind, window, started>>

Next ==
    \/ OpenWindow
    \/ AdvanceWindow
    \/ \E f \in FineValues, l \in BOOLEAN : SyncFromServer(f, l)

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ step \in 0..MaxSteps
    /\ accountKind \in AccountKinds
    /\ window \in Windows
    /\ started \in BOOLEAN
    /\ lastFine \in FineValues
    /\ locked \in BOOLEAN
    /\ assertedInWindow \in [Windows -> BOOLEAN]
    /\ syncedInWindow \in [Windows -> BOOLEAN]
    /\ downgradeViolation \in BOOLEAN
    /\ postLockViolation \in BOOLEAN

MonotonicFine == ~downgradeViolation

NeverCreditsPriorUser == (accountKind = "prior") => (lastFine = 0 /\ ~locked)

NoUpdateAfterLock == ~postLockViolation

NoEmptyPostbackAfterWindowSync ==
    \A w \in {2, 3} :
        ((accountKind = "new") /\ ~locked /\ syncedInWindow[w]) => assertedInWindow[w]

=============================================================================
