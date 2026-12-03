--------------------- MODULE PendingChargeSendKeySwitch ---------------------
(* Mounted-screen multi-intent key-switch, unmount/remount, and latch-ownership
   protocol of usePendingChargeSend.ts (hardened in peanut-ui#4431).

   Models: src/features/payments/shared/hooks/usePendingChargeSend.ts
   Spec-local: every constant. This spec complements ChargeSendFlow.tla (which
   models single-intent double-send prevention) by verifying multi-intent
   mounted-screen transitions: A -> B -> A, A -> null -> A, unmount -> remount,
   unknownFlagEpoch / inFlightUnknownFlag separation, and token-scoped latches.

   Gaps (each corresponds to one Buggy cfg with a Replay test):
     NoLatchNotify               releasing a module-level latch does not bump
                                 latchVersion / notify subscribed screens, so
                                 A -> B -> A or unmount -> remount wedges
                                 isPending = TRUE with no active recovery.
     UnknownFlagLeakAfterFinish  finish() clears unknownFlagEpoch on terminal
                                 sent/in-flight outcomes, so switching A -> B
                                 on a mounted screen leaves A's
                                 isPaymentStatusUnknown = TRUE active on B.
     UnscopedClear               a duplicate/stale clear() with no matching
                                 attempt token wipes another live attempt's
                                 module-level sending latch.
     NoEpochGuard                a stale recovery unwinding after a key switch
                                 writes UI state for the newly active intent. *)

EXTENDS Naturals

CONSTANTS MaxSwitches, Gaps

Keys == {"A", "B"}
OptKeys == Keys \cup {"NONE"}
Epochs == 0..MaxSwitches

VARIABLES mounted,
          activeKey,
          keyEpoch,
          hasResumed,
          marker,
          recovering,
          sending,
          ownedToken,
          latchVersion,
          effectSleptOn,
          uiUnknown,
          uiUnknownOwner,
          unknownFlagEpoch,
          inFlightUnknownFlag,
          uiCorrupted,
          unownedLatchWiped

vars == <<mounted, activeKey, keyEpoch, hasResumed, marker, recovering,
          sending, ownedToken, latchVersion, effectSleptOn, uiUnknown,
          uiUnknownOwner, unknownFlagEpoch, inFlightUnknownFlag,
          uiCorrupted, unownedLatchWiped>>

TypeOK ==
    /\ mounted \in BOOLEAN
    /\ activeKey \in OptKeys
    /\ keyEpoch \in Epochs
    /\ hasResumed \in BOOLEAN
    /\ marker \in [Keys -> {"none", "pending", "resolved"}]
    /\ recovering \in [Keys -> Epochs]
    /\ sending \in [Keys -> Epochs]
    /\ ownedToken \in [Keys -> Epochs]
    /\ latchVersion \in [Keys -> 1..(MaxSwitches + 3)]
    /\ effectSleptOn \in [Keys -> 0..(MaxSwitches + 3)]
    /\ uiUnknown \in BOOLEAN
    /\ uiUnknownOwner \in OptKeys
    /\ unknownFlagEpoch \in Epochs
    /\ inFlightUnknownFlag \in BOOLEAN
    /\ uiCorrupted \in BOOLEAN
    /\ unownedLatchWiped \in BOOLEAN

Init ==
    /\ mounted = TRUE
    /\ activeKey = "A"
    /\ keyEpoch = 1
    /\ hasResumed = FALSE
    /\ marker = [k \in Keys |-> IF k = "A" THEN "pending" ELSE "none"]
    /\ recovering = [k \in Keys |-> 0]
    /\ sending = [k \in Keys |-> 0]
    /\ ownedToken = [k \in Keys |-> 0]
    /\ latchVersion = [k \in Keys |-> 1]
    /\ effectSleptOn = [k \in Keys |-> 0]
    /\ uiUnknown = FALSE
    /\ uiUnknownOwner = "NONE"
    /\ unknownFlagEpoch = 0
    /\ inFlightUnknownFlag = FALSE
    /\ uiCorrupted = FALSE
    /\ unownedLatchWiped = FALSE

(* The resume effect can fire when mounted on a pending key that has not yet
   resumed in this visit, provided either the effect has not yet slept on the
   current latchVersion, or latchVersion advanced since it slept. *)
EffectAwake(k) ==
    effectSleptOn[k] # latchVersion[k]

ResumeEffect ==
    /\ mounted
    /\ activeKey \in Keys
    /\ ~hasResumed
    /\ EffectAwake(activeKey)
    /\ marker[activeKey] = "pending"
    /\ recovering[activeKey] = 0
    /\ sending[activeKey] = 0
    /\ recovering' = [recovering EXCEPT ![activeKey] = keyEpoch]
    /\ hasResumed' = TRUE
    /\ effectSleptOn' = [effectSleptOn EXCEPT ![activeKey] = 0]
    /\ uiUnknown' = TRUE
    /\ uiUnknownOwner' = activeKey
    /\ unknownFlagEpoch' = keyEpoch
    /\ inFlightUnknownFlag' = TRUE
    /\ UNCHANGED <<mounted, activeKey, keyEpoch, marker, sending, ownedToken,
                   latchVersion, uiCorrupted, unownedLatchWiped>>

(* Resume effect runs while an older recovery for activeKey is still unwinding:
   it returns early and sleeps until latchVersion[activeKey] changes. *)
SkipResumeWhileLatched ==
    /\ mounted
    /\ activeKey \in Keys
    /\ ~hasResumed
    /\ EffectAwake(activeKey)
    /\ marker[activeKey] = "pending"
    /\ recovering[activeKey] > 0
    /\ effectSleptOn' = [effectSleptOn EXCEPT ![activeKey] = latchVersion[activeKey]]
    /\ UNCHANGED <<mounted, activeKey, keyEpoch, hasResumed, marker, recovering,
                   sending, ownedToken, latchVersion, uiUnknown, uiUnknownOwner,
                   unknownFlagEpoch, inFlightUnknownFlag, uiCorrupted,
                   unownedLatchWiped>>

BumpLatch(k) ==
    IF "NoLatchNotify" \in Gaps \/ latchVersion[k] >= MaxSwitches + 3
    THEN latchVersion
    ELSE [latchVersion EXCEPT ![k] = @ + 1]

(* In-flight recovery for k completes as unresolved ("sent" / "in-flight"):
   marker stays "pending", latch frees, and if still on the same epoch,
   inFlightUnknownFlag clears while unknownFlagEpoch stays set (unless buggy). *)
RecoverFinishUnresolved(k) ==
    /\ recovering[k] > 0
    /\ LET tok == recovering[k]
           sameVisit == mounted /\ activeKey = k /\ keyEpoch = tok
       IN /\ recovering' = [recovering EXCEPT ![k] = 0]
          /\ latchVersion' = BumpLatch(k)
          /\ IF sameVisit
             THEN /\ inFlightUnknownFlag' = FALSE
                  /\ unknownFlagEpoch' =
                         IF "UnknownFlagLeakAfterFinish" \in Gaps THEN 0 ELSE tok
                  /\ UNCHANGED <<uiUnknown, uiUnknownOwner, uiCorrupted>>
             ELSE /\ IF "NoEpochGuard" \in Gaps /\ mounted /\ activeKey \in Keys /\ keyEpoch # tok
                     THEN uiCorrupted' = TRUE
                     ELSE UNCHANGED uiCorrupted
                  /\ UNCHANGED <<uiUnknown, uiUnknownOwner, unknownFlagEpoch,
                                 inFlightUnknownFlag>>
          /\ UNCHANGED <<mounted, activeKey, keyEpoch, hasResumed, marker,
                         sending, ownedToken, effectSleptOn, unownedLatchWiped>>

(* In-flight recovery for k settles ("completed" / "not-sent"). *)
RecoverFinishResolved(k) ==
    /\ recovering[k] > 0
    /\ LET tok == recovering[k]
           sameVisit == mounted /\ activeKey = k /\ keyEpoch = tok
       IN /\ recovering' = [recovering EXCEPT ![k] = 0]
          /\ latchVersion' = BumpLatch(k)
          /\ IF sameVisit
             THEN /\ marker' = [marker EXCEPT ![k] = "resolved"]
                  /\ uiUnknown' = FALSE
                  /\ uiUnknownOwner' = "NONE"
                  /\ unknownFlagEpoch' = 0
                  /\ inFlightUnknownFlag' = FALSE
                  /\ UNCHANGED uiCorrupted
             ELSE /\ IF "NoEpochGuard" \in Gaps /\ mounted /\ activeKey \in Keys /\ keyEpoch # tok
                     THEN /\ uiCorrupted' = TRUE
                          /\ marker' =
                                 IF activeKey = k
                                 THEN [marker EXCEPT ![k] = "resolved"]
                                 ELSE marker
                     ELSE /\ UNCHANGED <<marker, uiCorrupted>>
                  /\ UNCHANGED <<uiUnknown, uiUnknownOwner, unknownFlagEpoch,
                                 inFlightUnknownFlag>>
          /\ UNCHANGED <<mounted, activeKey, keyEpoch, hasResumed, sending,
                         ownedToken, effectSleptOn, unownedLatchWiped>>

(* Mounted screen switches intent (e.g. A -> B, B -> A, A -> NONE -> A). *)
SwitchKey(nextK) ==
    /\ mounted
    /\ nextK \in OptKeys
    /\ nextK # activeKey
    /\ keyEpoch < MaxSwitches
    /\ LET nextEpoch == keyEpoch + 1
           clearUnknown == unknownFlagEpoch # 0 /\ unknownFlagEpoch # nextEpoch
       IN /\ activeKey' = nextK
          /\ keyEpoch' = nextEpoch
          /\ hasResumed' = FALSE
          /\ effectSleptOn' = [k \in Keys |-> 0]
          /\ IF clearUnknown
             THEN /\ uiUnknown' = FALSE
                  /\ uiUnknownOwner' = "NONE"
                  /\ unknownFlagEpoch' = 0
                  /\ inFlightUnknownFlag' = FALSE
             ELSE UNCHANGED <<uiUnknown, uiUnknownOwner, unknownFlagEpoch,
                              inFlightUnknownFlag>>
          /\ UNCHANGED <<mounted, marker, recovering, sending, ownedToken,
                         latchVersion, uiCorrupted, unownedLatchWiped>>

(* Screen unmounts: clears unknown flag only if recovery was still in flight. *)
Unmount ==
    /\ mounted
    /\ mounted' = FALSE
    /\ activeKey' = "NONE"
    /\ hasResumed' = FALSE
    /\ effectSleptOn' = [k \in Keys |-> 0]
    /\ IF inFlightUnknownFlag
       THEN /\ uiUnknown' = FALSE
            /\ uiUnknownOwner' = "NONE"
            /\ unknownFlagEpoch' = 0
            /\ inFlightUnknownFlag' = FALSE
       ELSE UNCHANGED <<uiUnknown, uiUnknownOwner, unknownFlagEpoch,
                        inFlightUnknownFlag>>
    /\ UNCHANGED <<keyEpoch, marker, recovering, sending, ownedToken,
                   latchVersion, uiCorrupted, unownedLatchWiped>>

(* Screen remounts on an intent. *)
Remount(k) ==
    /\ ~mounted
    /\ k \in Keys
    /\ keyEpoch < MaxSwitches
    /\ mounted' = TRUE
    /\ activeKey' = k
    /\ keyEpoch' = keyEpoch + 1
    /\ hasResumed' = FALSE
    /\ effectSleptOn' = [x \in Keys |-> 0]
    /\ IF uiUnknown /\ uiUnknownOwner # k
       THEN /\ uiUnknown' = FALSE
            /\ uiUnknownOwner' = "NONE"
            /\ unknownFlagEpoch' = 0
            /\ inFlightUnknownFlag' = FALSE
       ELSE UNCHANGED <<uiUnknown, uiUnknownOwner, unknownFlagEpoch,
                        inFlightUnknownFlag>>
    /\ UNCHANGED <<marker, recovering, sending, ownedToken, latchVersion,
                   uiCorrupted, unownedLatchWiped>>

(* Another mounted attempt holds a sending latch on k while this hook instance
   has no attempt token for k (ownedToken[k] = 0). *)
OtherAttemptStartsSend(k) ==
    /\ sending[k] = 0
    /\ recovering[k] = 0
    /\ sending' = [sending EXCEPT ![k] = 1]
    /\ UNCHANGED <<mounted, activeKey, keyEpoch, hasResumed, marker, recovering,
                   ownedToken, latchVersion, effectSleptOn, uiUnknown,
                   uiUnknownOwner, unknownFlagEpoch, inFlightUnknownFlag,
                   uiCorrupted, unownedLatchWiped>>

(* Duplicate/stale clear() called when this instance owns no token for k. *)
StaleClear(k) ==
    /\ sending[k] > 0
    /\ ownedToken[k] = 0
    /\ IF "UnscopedClear" \in Gaps
       THEN /\ sending' = [sending EXCEPT ![k] = 0]
            /\ unownedLatchWiped' = TRUE
       ELSE /\ UNCHANGED <<sending, unownedLatchWiped>>
    /\ UNCHANGED <<mounted, activeKey, keyEpoch, hasResumed, marker, recovering,
                   ownedToken, latchVersion, effectSleptOn, uiUnknown,
                   uiUnknownOwner, unknownFlagEpoch, inFlightUnknownFlag,
                   uiCorrupted>>

Next ==
    \/ ResumeEffect
    \/ SkipResumeWhileLatched
    \/ \E k \in Keys : RecoverFinishUnresolved(k)
    \/ \E k \in Keys : RecoverFinishResolved(k)
    \/ \E k \in OptKeys : SwitchKey(k)
    \/ Unmount
    \/ \E k \in Keys : Remount(k)
    \/ \E k \in Keys : OtherAttemptStartsSend(k)
    \/ \E k \in Keys : StaleClear(k)

Fairness ==
    /\ WF_vars(ResumeEffect)
    /\ \A k \in Keys : WF_vars(RecoverFinishUnresolved(k))

Spec == Init /\ [][Next]_vars /\ Fairness

(* Safety 1: While mounted on an intent, isPaymentStatusUnknown = TRUE can
   never belong to a different intent. *)
NoCrossIntentUnknownLeak ==
    (mounted /\ activeKey \in Keys /\ uiUnknown) => uiUnknownOwner = activeKey

(* Safety 2: A stale recovery from an earlier epoch never corrupts the active
   intent's UI state. *)
NoStaleUiCorruption == ~uiCorrupted

(* Safety 3: A duplicate/stale clear() with no attempt token never wipes
   another live attempt's module-level latch. *)
NoUnownedLatchWipe == ~unownedLatchWiped

(* Liveness: If the screen is mounted on a pending intent whose recovery has
   not yet started because an older recovery is still unwinding, it eventually
   resumes (or the user leaves / switches away / another send holds the key). *)
PendingResumesAfterUnwind ==
    \A k \in Keys :
        (mounted /\ activeKey = k /\ marker[k] = "pending" /\ ~hasResumed /\ recovering[k] > 0)
        ~> (~mounted \/ activeKey # k \/ hasResumed \/ sending[k] > 0)

=============================================================================
