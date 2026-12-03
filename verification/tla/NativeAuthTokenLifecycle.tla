---------------------- MODULE NativeAuthTokenLifecycle ----------------------
(* Capacitor native auth-token lifecycle: biometric-guarded unlock, lock
   suspension, fire-and-forget persistence, Preferences hydration, and logout
   clearing in src/utils/auth-token.ts.

   Models: src/utils/auth-token.ts
   Spec-local: every constant. Verifies that in-flight native bridge awaits
   (guardedRead, Preferences.get, Preferences.set, guardedWrite) cannot
   resurrect a cleared or re-locked session when clearAuthToken() or
   suspendAuthSession() interleaves — including when a native bridge write has
   already been dispatched before clearAuthToken() runs.

   Gaps (each corresponds to one Buggy cfg with a Replay test):
     UnlockNoGenGuard          unlockGuardedToken assigns nativeToken and
                               unlocks without checking sessionGen, resurrecting
                               a cleared or re-locked session.
     PersistNoEpochGuard       persistNativeToken dispatches Preferences.set
                               without checking clearEpoch, resurrecting a
                               logged-out session on disk.
     HydrateNoGenGuard         hydrateFromPreferences assigns nativeToken
                               without checking sessionGen, resurrecting a
                               cleared or locked session in memory.
     ClearNoDrainBridgeWrite   clearAuthToken deletes storage without waiting
                               for an already-dispatched Preferences.set /
                               guardedWrite bridge call to finish, letting the
                               late commit restore the logged-out token on disk. *)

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
          persistState,
          persistEpoch,
          persistToken,
          persistGuarded,
          clearPendingStorage,
          hydrateInFlight,
          hydrateGen,
          hydrateRead,
          cleared,
          staleWriteViolation

vars == <<clearEpoch, sessionGen, lockState, nativeToken, readyGateArmed,
          storedPlain, storedMarker, storedGuarded,
          unlockInFlight, unlockGen, unlockToken,
          persistState, persistEpoch, persistToken, persistGuarded,
          clearPendingStorage,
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
    /\ persistState \in {"idle", "queued", "bridge"}
    /\ persistEpoch \in Epochs
    /\ persistToken \in OptTokens
    /\ persistGuarded \in BOOLEAN
    /\ clearPendingStorage \in BOOLEAN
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
    /\ persistState = "idle"
    /\ persistEpoch = 0
    /\ persistToken = "NONE"
    /\ persistGuarded = FALSE
    /\ clearPendingStorage = FALSE
    /\ hydrateInFlight = FALSE
    /\ hydrateGen = 0
    /\ hydrateRead = "NONE"
    /\ cleared = FALSE
    /\ staleWriteViolation = FALSE

\* Start unlockGuardedToken(): captures sessionGen after storageWriteChain settles.
StartUnlock ==
    /\ ~unlockInFlight
    /\ ~clearPendingStorage
    /\ persistState # "bridge"
    /\ storedGuarded \in Tokens
    /\ unlockInFlight' = TRUE
    /\ unlockGen' = sessionGen
    /\ unlockToken' = storedGuarded
    /\ UNCHANGED <<clearEpoch, sessionGen, lockState, nativeToken, readyGateArmed,
                   storedPlain, storedMarker, storedGuarded,
                   persistState, persistEpoch, persistToken, persistGuarded,
                   clearPendingStorage,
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
                   persistState, persistEpoch, persistToken, persistGuarded,
                   clearPendingStorage,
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
                   persistState, persistEpoch, persistToken, persistGuarded,
                   clearPendingStorage,
                   hydrateInFlight, hydrateGen, hydrateRead,
                   cleared, staleWriteViolation>>

\* clearAuthToken(): bumps clearEpoch & sessionGen, wipes in-memory token immediately,
\* and enqueues storage deletion onto storageWriteChain (draining any active bridge write).
StartClearAuthToken ==
    /\ clearEpoch < MaxOps
    /\ sessionGen < MaxOps
    /\ clearEpoch' = clearEpoch + 1
    /\ sessionGen' = sessionGen + 1
    /\ nativeToken' = "NONE"
    /\ readyGateArmed' = FALSE
    /\ lockState' = "unlocked"
    /\ cleared' = TRUE
    /\ IF ("ClearNoDrainBridgeWrite" \in Gaps) \/ (persistState # "bridge")
       THEN /\ storedPlain' = "NONE"
            /\ storedMarker' = FALSE
            /\ storedGuarded' = "NONE"
            /\ clearPendingStorage' = FALSE
       ELSE /\ clearPendingStorage' = TRUE
            /\ UNCHANGED <<storedPlain, storedMarker, storedGuarded>>
    /\ UNCHANGED <<unlockInFlight, unlockGen, unlockToken,
                   persistState, persistEpoch, persistToken, persistGuarded,
                   hydrateInFlight, hydrateGen, hydrateRead,
                   staleWriteViolation>>

\* Serialized storage wipe runs once the in-flight bridge write completes.
CommitClearStorage ==
    /\ clearPendingStorage
    /\ persistState # "bridge"
    /\ clearPendingStorage' = FALSE
    /\ IF cleared
       THEN /\ storedPlain' = "NONE"
            /\ storedMarker' = FALSE
            /\ storedGuarded' = "NONE"
       ELSE UNCHANGED <<storedPlain, storedMarker, storedGuarded>>
    /\ UNCHANGED <<clearEpoch, sessionGen, lockState, nativeToken, readyGateArmed,
                   unlockInFlight, unlockGen, unlockToken,
                   persistState, persistEpoch, persistToken, persistGuarded,
                   hydrateInFlight, hydrateGen, hydrateRead,
                   cleared, staleWriteViolation>>

\* setAuthToken(tok): ignored while locked; sets nativeToken and queues persistNativeToken.
SetAuthToken(tok, asGuarded) ==
    /\ persistState = "idle"
    /\ ~clearPendingStorage
    /\ lockState = "unlocked"
    /\ nativeToken' = tok
    /\ cleared' = FALSE
    /\ persistState' = "queued"
    /\ persistEpoch' = clearEpoch
    /\ persistToken' = tok
    /\ persistGuarded' = asGuarded
    /\ UNCHANGED <<clearEpoch, sessionGen, lockState, readyGateArmed,
                   storedPlain, storedMarker, storedGuarded,
                   unlockInFlight, unlockGen, unlockToken,
                   clearPendingStorage,
                   hydrateInFlight, hydrateGen, hydrateRead,
                   staleWriteViolation>>

\* persistNativeToken() checks clearEpoch before dispatching the native bridge write.
DispatchBridgeWrite ==
    /\ persistState = "queued"
    /\ IF ("PersistNoEpochGuard" \in Gaps) \/ (clearEpoch = persistEpoch)
       THEN /\ persistState' = "bridge"
            /\ UNCHANGED <<persistEpoch, persistToken, persistGuarded>>
       ELSE /\ persistState' = "idle"
            /\ persistEpoch' = 0
            /\ persistToken' = "NONE"
            /\ persistGuarded' = FALSE
    /\ UNCHANGED <<clearEpoch, sessionGen, lockState, nativeToken, readyGateArmed,
                   storedPlain, storedMarker, storedGuarded,
                   unlockInFlight, unlockGen, unlockToken,
                   clearPendingStorage,
                   hydrateInFlight, hydrateGen, hydrateRead,
                   cleared, staleWriteViolation>>

\* The native bridge write commits to disk. If clearAuthToken() ran after dispatch
\* and did NOT wait to drain the bridge write, this commit overwrites the wipe.
CommitBridgeWrite ==
    /\ persistState = "bridge"
    /\ persistState' = "idle"
    /\ persistEpoch' = 0
    /\ persistToken' = "NONE"
    /\ persistGuarded' = FALSE
    /\ IF persistGuarded
       THEN /\ storedGuarded' = persistToken
            /\ storedMarker' = (IF clearEpoch = persistEpoch THEN TRUE ELSE storedMarker)
            /\ UNCHANGED storedPlain
       ELSE /\ storedPlain' = persistToken
            /\ UNCHANGED <<storedGuarded, storedMarker>>
    /\ staleWriteViolation' =
         (staleWriteViolation \/ (clearEpoch # persistEpoch /\ ~clearPendingStorage))
    /\ UNCHANGED <<clearEpoch, sessionGen, lockState, nativeToken, readyGateArmed,
                   unlockInFlight, unlockGen, unlockToken,
                   clearPendingStorage,
                   hydrateInFlight, hydrateGen, hydrateRead,
                   cleared>>

\* Start hydrateFromPreferences(): plain mode only, after storageWriteChain settles.
StartHydrate ==
    /\ ~hydrateInFlight
    /\ ~clearPendingStorage
    /\ persistState # "bridge"
    /\ ~storedMarker
    /\ lockState = "unlocked"
    /\ storedPlain \in Tokens
    /\ hydrateInFlight' = TRUE
    /\ hydrateGen' = sessionGen
    /\ hydrateRead' = storedPlain
    /\ UNCHANGED <<clearEpoch, sessionGen, lockState, nativeToken, readyGateArmed,
                   storedPlain, storedMarker, storedGuarded,
                   unlockInFlight, unlockGen, unlockToken,
                   persistState, persistEpoch, persistToken, persistGuarded,
                   clearPendingStorage,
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
                   persistState, persistEpoch, persistToken, persistGuarded,
                   clearPendingStorage,
                   cleared, staleWriteViolation>>

Next ==
    \/ StartUnlock
    \/ FinishUnlock
    \/ SuspendAuthSession
    \/ StartClearAuthToken
    \/ CommitClearStorage
    \/ \E tok \in Tokens, g \in BOOLEAN : SetAuthToken(tok, g)
    \/ DispatchBridgeWrite
    \/ CommitBridgeWrite
    \/ StartHydrate
    \/ FinishHydrate

Spec == Init /\ [][Next]_vars

\* Invariants
LockedHasNoToken ==
    (lockState = "locked") => (nativeToken = "NONE" /\ readyGateArmed = TRUE)

\* Once clearAuthToken() has settled (clearPendingStorage = FALSE), neither memory
\* nor disk may hold a resurrected token or marker.
ClearedHasNoResurrectedToken ==
    (cleared /\ ~clearPendingStorage) =>
        (nativeToken = "NONE" /\ storedPlain = "NONE" /\ ~storedMarker /\ storedGuarded = "NONE")

NoStaleStorageWrite == ~staleWriteViolation

=============================================================================
