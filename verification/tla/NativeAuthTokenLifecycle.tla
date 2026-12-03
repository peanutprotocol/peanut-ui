---------------------- MODULE NativeAuthTokenLifecycle ----------------------
(* Capacitor native auth-token lifecycle: biometric-guarded unlock, lock
   suspension, fire-and-forget persistence, Preferences hydration, and logout
   clearing in src/utils/auth-token.ts.

   Models: src/utils/auth-token.ts
   Spec-local: every constant. Verifies that in-flight native bridge awaits
   (guardedRead, Preferences.get, Preferences.set, guardedWrite) cannot
   resurrect a cleared or re-locked session when clearAuthToken() or
   suspendAuthSession() interleaves.

   Gaps (each corresponds to one Buggy cfg with a Replay test):
     UnlockNoGenGuard      unlockGuardedToken assigns nativeToken and unlocks
                           without checking sessionGen, resurrecting a cleared
                           or re-locked session.
     PersistNoEpochGuard   persistNativeToken writes Preferences without
                           checking clearEpoch, resurrecting a logged-out
                           session on disk.
     HydrateNoGenGuard     hydrateFromPreferences assigns nativeToken without
                           checking sessionGen, resurrecting a cleared or
                           locked session in memory. *)

EXTENDS Naturals

CONSTANTS MaxOps, Gaps

Tokens == {"T1", "T2"}
OptTokens == Tokens \cup {"NONE"}
Epochs == 0..MaxOps

VARIABLES clearEpoch,
          sessionGen,
          lockState,
          nativeToken,
          readyGateArmed,
          storedPlain,
          storedMarker,
          storedGuarded,
          unlockInFlight,
          unlockGen,
          unlockToken,
          persistInFlight,
          persistEpoch,
          persistToken,
          persistGuarded,
          hydrateInFlight,
          hydrateGen,
          hydrateRead,
          cleared,
          staleWriteViolation

vars == <<clearEpoch, sessionGen, lockState, nativeToken, readyGateArmed,
          storedPlain, storedMarker, storedGuarded,
          unlockInFlight, unlockGen, unlockToken,
          persistInFlight, persistEpoch, persistToken, persistGuarded,
          hydrateInFlight, hydrateGen, hydrateRead,
          cleared, staleWriteViolation>>

TypeOK ==
    /\ clearEpoch \in Epochs
    /\ sessionGen \in Epochs
    /\ lockState \in {"locked", "unlocked"}
    /\ nativeToken \in OptTokens
    /\ readyGateArmed \in BOOLEAN
    /\ storedPlain \in OptTokens
    /\ storedMarker \in BOOLEAN
    /\ storedGuarded \in OptTokens
    /\ unlockInFlight \in BOOLEAN
    /\ unlockGen \in Epochs
    /\ unlockToken \in OptTokens
    /\ persistInFlight \in BOOLEAN
    /\ persistEpoch \in Epochs
    /\ persistToken \in OptTokens
    /\ persistGuarded \in BOOLEAN
    /\ hydrateInFlight \in BOOLEAN
    /\ hydrateGen \in Epochs
    /\ hydrateRead \in OptTokens
    /\ cleared \in BOOLEAN
    /\ staleWriteViolation \in BOOLEAN

Init ==
    /\ clearEpoch = 0
    /\ sessionGen = 0
    /\ \/ /\ lockState = "locked"
          /\ readyGateArmed = TRUE
          /\ storedMarker = TRUE
          /\ storedGuarded = "T1"
          /\ storedPlain = "T1"
       \/ /\ lockState = "unlocked"
          /\ readyGateArmed = FALSE
          /\ storedMarker = FALSE
          /\ storedGuarded = "NONE"
          /\ storedPlain = "T1"
    /\ nativeToken = "NONE"
    /\ unlockInFlight = FALSE
    /\ unlockGen = 0
    /\ unlockToken = "NONE"
    /\ persistInFlight = FALSE
    /\ persistEpoch = 0
    /\ persistToken = "NONE"
    /\ persistGuarded = FALSE
    /\ hydrateInFlight = FALSE
    /\ hydrateGen = 0
    /\ hydrateRead = "NONE"
    /\ cleared = FALSE
    /\ staleWriteViolation = FALSE

\* Start unlockGuardedToken(): captures sessionGen and starts awaiting guardedRead().
StartUnlock ==
    /\ ~unlockInFlight
    /\ storedGuarded \in Tokens
    /\ unlockInFlight' = TRUE
    /\ unlockGen' = sessionGen
    /\ unlockToken' = storedGuarded
    /\ UNCHANGED <<clearEpoch, sessionGen, lockState, nativeToken, readyGateArmed,
                   storedPlain, storedMarker, storedGuarded,
                   persistInFlight, persistEpoch, persistToken, persistGuarded,
                   hydrateInFlight, hydrateGen, hydrateRead,
                   cleared, staleWriteViolation>>

\* Finish unlockGuardedToken() after guardedRead() resolves.
FinishUnlock ==
    /\ unlockInFlight
    /\ unlockInFlight' = FALSE
    /\ unlockGen' = 0
    /\ unlockToken' = "NONE"
    /\ IF ("UnlockNoGenGuard" \in Gaps) \/ (sessionGen = unlockGen)
       THEN /\ nativeToken' = unlockToken
            /\ lockState' = "unlocked"
            /\ readyGateArmed' = FALSE
       ELSE /\ UNCHANGED <<nativeToken, lockState, readyGateArmed>>
    /\ UNCHANGED <<clearEpoch, sessionGen, storedPlain, storedMarker, storedGuarded,
                   persistInFlight, persistEpoch, persistToken, persistGuarded,
                   hydrateInFlight, hydrateGen, hydrateRead,
                   cleared, staleWriteViolation>>

\* suspendAuthSession(): drops in-memory token, re-arms readyGate, locks, bumps sessionGen.
SuspendAuthSession ==
    /\ sessionGen < MaxOps
    /\ sessionGen' = sessionGen + 1
    /\ nativeToken' = "NONE"
    /\ readyGateArmed' = TRUE
    /\ lockState' = "locked"
    /\ UNCHANGED <<clearEpoch, storedPlain, storedMarker, storedGuarded,
                   unlockInFlight, unlockGen, unlockToken,
                   persistInFlight, persistEpoch, persistToken, persistGuarded,
                   hydrateInFlight, hydrateGen, hydrateRead,
                   cleared, staleWriteViolation>>

\* clearAuthToken(): bumps clearEpoch & sessionGen, wipes memory & storage, releases gate.
ClearAuthToken ==
    /\ clearEpoch < MaxOps
    /\ sessionGen < MaxOps
    /\ clearEpoch' = clearEpoch + 1
    /\ sessionGen' = sessionGen + 1
    /\ nativeToken' = "NONE"
    /\ readyGateArmed' = FALSE
    /\ lockState' = "unlocked"
    /\ storedPlain' = "NONE"
    /\ storedMarker' = FALSE
    /\ storedGuarded' = "NONE"
    /\ cleared' = TRUE
    /\ UNCHANGED <<unlockInFlight, unlockGen, unlockToken,
                   persistInFlight, persistEpoch, persistToken, persistGuarded,
                   hydrateInFlight, hydrateGen, hydrateRead,
                   staleWriteViolation>>

\* setAuthToken(tok): ignored while locked; otherwise sets nativeToken and kicks off
\* fire-and-forget persistNativeToken(tok, clearEpoch).
SetAuthToken(tok, asGuarded) ==
    /\ ~persistInFlight
    /\ lockState = "unlocked"
    /\ nativeToken' = tok
    /\ cleared' = FALSE
    /\ persistInFlight' = TRUE
    /\ persistEpoch' = clearEpoch
    /\ persistToken' = tok
    /\ persistGuarded' = asGuarded
    /\ UNCHANGED <<clearEpoch, sessionGen, lockState, readyGateArmed,
                   storedPlain, storedMarker, storedGuarded,
                   unlockInFlight, unlockGen, unlockToken,
                   hydrateInFlight, hydrateGen, hydrateRead,
                   staleWriteViolation>>

\* Finish persistNativeToken(): checks clearEpoch unless PersistNoEpochGuard gap is active.
FinishPersist ==
    /\ persistInFlight
    /\ persistInFlight' = FALSE
    /\ persistEpoch' = 0
    /\ persistToken' = "NONE"
    /\ persistGuarded' = FALSE
    /\ IF ("PersistNoEpochGuard" \in Gaps) \/ (clearEpoch = persistEpoch)
       THEN /\ IF persistGuarded
               THEN /\ storedGuarded' = persistToken
                    /\ storedMarker' = TRUE
                    /\ UNCHANGED storedPlain
               ELSE /\ storedPlain' = persistToken
                    /\ UNCHANGED <<storedGuarded, storedMarker>>
            /\ staleWriteViolation' = (staleWriteViolation \/ (clearEpoch # persistEpoch))
       ELSE /\ UNCHANGED <<storedPlain, storedMarker, storedGuarded, staleWriteViolation>>
    /\ UNCHANGED <<clearEpoch, sessionGen, lockState, nativeToken, readyGateArmed,
                   unlockInFlight, unlockGen, unlockToken,
                   hydrateInFlight, hydrateGen, hydrateRead,
                   cleared>>

\* Start hydrateFromPreferences(): plain mode only (authReady skips hydration in guarded mode).
StartHydrate ==
    /\ ~hydrateInFlight
    /\ ~storedMarker
    /\ lockState = "unlocked"
    /\ storedPlain \in Tokens
    /\ hydrateInFlight' = TRUE
    /\ hydrateGen' = sessionGen
    /\ hydrateRead' = storedPlain
    /\ UNCHANGED <<clearEpoch, sessionGen, lockState, nativeToken, readyGateArmed,
                   storedPlain, storedMarker, storedGuarded,
                   unlockInFlight, unlockGen, unlockToken,
                   persistInFlight, persistEpoch, persistToken, persistGuarded,
                   cleared, staleWriteViolation>>

\* Finish hydrateFromPreferences(): checks sessionGen unless HydrateNoGenGuard gap is active.
FinishHydrate ==
    /\ hydrateInFlight
    /\ hydrateInFlight' = FALSE
    /\ hydrateGen' = 0
    /\ hydrateRead' = "NONE"
    /\ IF (("HydrateNoGenGuard" \in Gaps) \/ (sessionGen = hydrateGen)) /\ (nativeToken = "NONE")
       THEN nativeToken' = hydrateRead
       ELSE UNCHANGED nativeToken
    /\ UNCHANGED <<clearEpoch, sessionGen, lockState, readyGateArmed,
                   storedPlain, storedMarker, storedGuarded,
                   unlockInFlight, unlockGen, unlockToken,
                   persistInFlight, persistEpoch, persistToken, persistGuarded,
                   cleared, staleWriteViolation>>

Next ==
    \/ StartUnlock
    \/ FinishUnlock
    \/ SuspendAuthSession
    \/ ClearAuthToken
    \/ \E tok \in Tokens, g \in BOOLEAN : SetAuthToken(tok, g)
    \/ FinishPersist
    \/ StartHydrate
    \/ FinishHydrate

Spec == Init /\ [][Next]_vars

\* Invariants
LockedHasNoToken ==
    (lockState = "locked") => (nativeToken = "NONE" /\ readyGateArmed = TRUE)

ClearedHasNoResurrectedToken ==
    cleared => (nativeToken = "NONE" /\ storedPlain = "NONE" /\ ~storedMarker /\ storedGuarded = "NONE")

NoStaleStorageWrite == ~staleWriteViolation

=============================================================================
