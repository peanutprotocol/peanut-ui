/**
 * Central registry of all PostHog analytics event names.
 * Provides autocomplete, compile-time safety, and a single place to audit the full taxonomy.
 */
export const ANALYTICS_EVENTS = {
    // ── Session ──
    LOGIN: 'login',

    // ── Signup funnel ──
    SIGNUP_STEP_VIEWED: 'signup_step_viewed',
    // Dropped in instrumentation-client `before_send` (0 PostHog readers);
    // kept here until useKycControl/useSignupControl are removed in a follow-up.
    CONTROL_USED: 'control_used',
    SIGNUP_COUNTRY_SIGNALS_CAPTURED: 'signup_country_signals_captured',
    SIGNUP_RESIDENCE_SELECTED: 'signup_residence_selected',
    SIGNUP_RESIDENCE_RESTRICTED_SHOWN: 'signup_residence_restricted_shown',
    SIGNUP_RESIDENCE_PARTIAL_SHOWN: 'signup_residence_partial_shown',
    SIGNUP_RESIDENCE_CONGRATS_SHOWN: 'signup_residence_congrats_shown',
    SIGNUP_RESIDENCE_RESTRICTED_CONTINUED: 'signup_residence_restricted_continued',
    SIGNUP_RESIDENCE_NOTIFY_SUBMITTED: 'signup_residence_notify_submitted',
    RESIDENCE_CHANGED: 'residence_changed',
    HOME_VIEWED: 'home_viewed',
    WRAPPED_ACTION: 'wrapped_action',
    HOME_CHECKLIST_VIEWED: 'home_checklist_viewed',
    HOME_CHECKLIST_ITEM_CLICKED: 'home_checklist_item_clicked',
    HOME_BLOCKED_CARD_HIDDEN: 'home_blocked_card_hidden',
    // `action`: add | send | request; `add_cta_active`: Add showed as the low-balance pill
    HOME_SUBMENU_TAPPED: 'home_submenu_tapped',
    KYC_DEGRADED_NOTIFY_REQUESTED: 'kyc_degraded_notify_requested',
    SIGNUP_CLICKED: 'signup_signup_clicked',
    SIGNUP_LOGIN_ERROR: 'signup_login_error',
    // `action`: retry | signup | support | dismiss, from the drawer that follows a failed login.
    LOGIN_RECOVERY_ACTION: 'login_recovery_action',
    PASSKEY_LOGIN_RETRY: 'passkey_login_retry',
    SIGNUP_CREATE_WALLET_CLICKED: 'signup_create_wallet_clicked',
    SIGNUP_USERNAME_VALIDATED: 'signup_username_validated',
    SIGNUP_USERNAME_INVALID: 'signup_username_invalid',
    SIGNUP_INVITER_PROMPT_OPENED: 'signup_inviter_prompt_opened',
    SIGNUP_INVITER_ADDED: 'signup_inviter_added',
    SIGNUP_INVITE_SKIPPED: 'signup_invite_skipped',
    SIGNUP_EXISTING_SESSION_CONTINUED: 'signup_existing_session_continued',
    SIGNUP_PASSKEY_STARTED: 'signup_passkey_started',
    SIGNUP_PASSKEY_SUCCEEDED: 'signup_passkey_succeeded',
    SIGNUP_PASSKEY_FAILED: 'signup_passkey_failed',
    SIGNUP_TEST_TX_STARTED: 'signup_test_tx_started',
    SIGNUP_TEST_TX_SIGNED: 'signup_test_tx_signed',
    SIGNUP_TEST_TX_FAILED: 'signup_test_tx_failed',
    SIGNUP_TEST_TX_DEFERRED: 'signup_test_tx_deferred',
    SIGNUP_TEST_TX_DEFERRED_RESOLVED: 'signup_test_tx_deferred_resolved',
    SIGNUP_ACCOUNT_READY_CTA_CLICKED: 'signup_account_ready_cta_clicked',
    SIGNUP_COMPLETED: 'signup_completed',
    // Verify start, the one verify screen, from every entry (`entry`, `steps_left`); `tapped` carries `choice`
    SIGNUP_VERIFY_START_SHOWN: 'signup_verify_start_shown',
    SIGNUP_VERIFY_START_TAPPED: 'signup_verify_start_tapped',

    // ── KYC (Bridge) ──
    KYC_INITIATED: 'kyc_initiated',
    KYC_TOS_OPENED: 'kyc_tos_opened',
    KYC_TOS_ACCEPTED: 'kyc_tos_accepted',
    KYC_SUBMITTED: 'kyc_submitted',
    KYC_APPROVED: 'kyc_approved',
    KYC_REJECTED: 'kyc_rejected',
    KYC_ABANDONED: 'kyc_abandoned',

    // ── EEA uplift (Bridge endorsement re-verification) ──
    // Dedicated funnel events for the mandatory EEA-uplift gate so the flow can
    // be filtered directly in PostHog. `started` = user launched the
    // verification from the gate; `completed` = the KYC flow succeeded for that
    // same uplift attempt.
    EEA_UPLIFT_STARTED: 'eea_uplift_started',
    EEA_UPLIFT_COMPLETED: 'eea_uplift_completed',

    // ── KYC (Manteca) ──
    MANTECA_KYC_INITIATED: 'manteca_kyc_initiated',
    MANTECA_KYC_COMPLETED: 'manteca_kyc_completed',
    MANTECA_KYC_ABANDONED: 'manteca_kyc_abandoned',

    // ── Send ──
    SEND_METHOD_SELECTED: 'send_method_selected',
    // Emitted for every direct send that ends in the error toast, whatever the
    // step. Until this existed a failed send left no analytics trace at all.
    SEND_FAILED: 'send_failed',
    // A payment was recorded with the userOp hash because no receipt (and no
    // coordinator txHash) was available — the backend cannot validate that
    // hash, so this rate should be ~0. See resolveSettledTxHash.
    SEND_TXHASH_FALLBACK: 'send_txhash_fallback',
    // waitForUserOperationReceipt failed but a capped retry of the wait
    // recovered the receipt. Carries elapsed_ms, context ('zerodev-send' |
    // 'mixed-ephemeral-spend') and reverted (a rescued REVERTED op is failed
    // by the caller, never recorded as success). Fires below the flow layer;
    // high counts = flaky bundler RPC. Not captured in demo mode.
    SEND_RECEIPT_RESCUED: 'send_receipt_rescued',
    // Client-side latency split of a successful direct send: charge_create_ms,
    // send_money_ms (sign + bundler + receipt — INCLUDES human passkey-prompt
    // dwell time; read p50, not the tail), record_payment_ms, tx_hash_source.
    // Measures the client leg that prod DB timing can't see (TASK-21147:
    // created→POST /payments was p50 7.9s with no attribution). Not captured
    // in demo mode.
    SEND_LATENCY_BREAKDOWN: 'send_latency_breakdown',

    // ── Performance health ──
    // Uniform 10% sample. duration_ms runs from accepted same-tab link intent, the
    // actionable interaction attached to router navigation, History API
    // mutation, or popstate until the committed destination paints twice.
    // This measures route-shell paint, not completion of async widgets. Screen
    // names are low-cardinality templates: dynamic ids and query values are
    // redacted or reduced to enumerated UI states.
    SCREEN_TRANSITION_COMPLETED: 'screen_transition_completed',
    // Uniform 2% sample at response/error completion, used for unbiased
    // endpoint latency percentiles. `duration_ms` includes `auth_wait_ms`;
    // readable Server-Timing adds the server and client-network split. API
    // routes use an allowlisted template: queries/fragments and dynamic ids
    // are removed, while unknown shapes collapse to `/unmatched`.
    API_REQUEST_COMPLETED: 'api_request_completed',
    // Unsampled for network errors, timeouts and HTTP 5xx responses; 10% sample
    // for slow requests (duration_ms >= 2s). A request can also be present in
    // the 2% completed sample; use this stream for reliability and tail alerts.
    API_REQUEST_PROBLEM: 'api_request_problem',

    // ── Send Link ──
    SEND_LINK_CREATED: 'send_link_created',
    SEND_LINK_FAILED: 'send_link_failed',
    SEND_LINK_SHARED: 'send_link_shared',

    // ── Receipt ──
    // One tap on a receipt action, so the primary (Share receipt, the link) and
    // the rows under More actions can be compared (TASK-24141). Props:
    // `action` = share_link | share_pdf | download_pdf | split,
    // `placement` = primary | more_actions | qr_success,
    // `kind` = the wire kind of the entry (DIRECT_TRANSFER, QR_PAY, ...).
    RECEIPT_ACTION_TAPPED: 'receipt_action_tapped',

    // ── Claim Link ──
    CLAIM_LINK_VIEWED: 'claim_link_viewed',
    CLAIM_LINK_STARTED: 'claim_link_started',
    CLAIM_LINK_COMPLETED: 'claim_link_completed',
    CLAIM_LINK_FAILED: 'claim_link_failed',
    CLAIM_RECIPIENT_SELECTED: 'claim_recipient_selected',

    // ── Deposit / Onramp ──
    ADD_MONEY_VIEWED: 'add_money_viewed',
    ADD_MONEY_COUNTRY_LIST_OPENED: 'add_money_country_list_opened',
    ADD_MONEY_COUNTRY_LIST_CLOSED: 'add_money_country_list_closed',
    ADD_MONEY_COUNTRY_SELECTED: 'add_money_country_selected',
    ADD_MONEY_BACK_TAPPED: 'add_money_back_tapped',
    // "ID verified" (/verified), where a self-started verification ends. `entry` is the verify source,
    // `variant` verified | bank-ready, and each bank row's state (`ars`, `pix`, `bank`: loading | ready | open |
    // review | action | refused). `rows_resolved` carries `wait_ms`: page open (the approval) until no row loads.
    VERIFIED_PAGE_SHOWN: 'verified_page_shown',
    VERIFIED_PAGE_ROWS_RESOLVED: 'verified_page_rows_resolved',
    // `method` (ars | pix | bank | crypto) and that row's `state`
    VERIFIED_PAGE_METHOD_TAPPED: 'verified_page_method_tapped',
    VERIFIED_PAGE_LATER: 'verified_page_later',
    // the page shown again once a bank account is ready (the reminder, slice 5)
    VERIFIED_PAGE_RESHOWN: 'verified_page_reshown',
    DEPOSIT_METHOD_SELECTED: 'deposit_method_selected',
    DEPOSIT_AMOUNT_ENTERED: 'deposit_amount_entered',
    DEPOSIT_CONFIRMED: 'deposit_confirmed',
    DEPOSIT_COMPLETED: 'deposit_completed',
    DEPOSIT_FAILED: 'deposit_failed',
    // Continue on an amount that stops before the deposit call: `reason` says what the user saw instead
    DEPOSIT_SUBMIT_BLOCKED: 'deposit_submit_blocked',
    // What the user did with a peso order's transfer details (TASK-25101): an order nobody pays looks the
    // same as one whose transfer failed until these say whether the details left the screen. `field` is
    // which row was copied (cvu | alias), never its value.
    DEPOSIT_DETAILS_COPIED: 'deposit_details_copied',
    DEPOSIT_DETAILS_SHARED: 'deposit_details_shared',
    DEPOSIT_TRANSFER_SENT_TAPPED: 'deposit_transfer_sent_tapped',
    DEPOSIT_ORDER_EXPIRED_SHOWN: 'deposit_order_expired_shown',
    DEPOSIT_RESTART_TAPPED: 'deposit_restart_tapped',
    // the progress screen while a local (ARS) account opens: `wait_ms` and `outcome` on the end
    LOCAL_ACCOUNT_WAIT_STARTED: 'local_account_wait_started',
    LOCAL_ACCOUNT_WAIT_ENDED: 'local_account_wait_ended',

    // ── Standing deposit accounts (/get-paid) ──
    // Bank details the user holds and hands to a payer. `corridor` is the rail
    // method code (ACH_US, SEPA_EU…) and is the ONLY thing these carry: the
    // account numbers themselves never reach analytics.
    DEPOSIT_ACCOUNT_CLAIM_STARTED: 'deposit_account_claim_started',
    DEPOSIT_ACCOUNT_CLAIM_FAILED: 'deposit_account_claim_failed',
    DEPOSIT_ACCOUNT_DETAILS_VIEWED: 'deposit_account_details_viewed',
    DEPOSIT_ACCOUNT_IBAN_COPIED: 'deposit_account_iban_copied',
    DEPOSIT_ACCOUNT_SHARED: 'deposit_account_shared',
    DEPOSIT_ACCOUNT_GATE_BLOCKED: 'deposit_account_gate_blocked',
    // The address step (TASK-24662): `corridor`, and `state` (required | rejected | in_review) on the
    // view. Approved is the user returned to the corridor; Sumsub's own verdicts are the API's
    // `kyc_address_step_review` event.
    DEPOSIT_ACCOUNT_ADDRESS_STEP_VIEWED: 'deposit_account_address_step_viewed',
    DEPOSIT_ACCOUNT_ADDRESS_STEP_STARTED: 'deposit_account_address_step_started',
    DEPOSIT_ACCOUNT_ADDRESS_STEP_SUBMITTED: 'deposit_account_address_step_submitted',
    DEPOSIT_ACCOUNT_ADDRESS_STEP_APPROVED: 'deposit_account_address_step_approved',
    DEPOSIT_ACCOUNT_ADDRESS_STEP_REJECTED: 'deposit_account_address_step_rejected',
    // The funnel had a start and a failure and no success, so nothing could
    // answer "how many taps became an account".
    DEPOSIT_ACCOUNT_CLAIMED: 'deposit_account_claimed',
    DEPOSIT_ACCOUNT_PAYMENT_VIEWED: 'deposit_account_payment_viewed',
    DEPOSIT_ACCOUNT_PAYMENT_TAPPED: 'deposit_account_payment_tapped',
    DEPOSIT_ACCOUNT_PAYMENT_SUBMITTED: 'deposit_account_payment_submitted',
    DEPOSIT_ACCOUNT_PAYMENT_ENDED: 'deposit_account_payment_ended',
    // The provider review two corridors wait on: asked for, and granted.
    DEPOSIT_ACCOUNT_ENDORSEMENT_REQUESTED: 'deposit_account_endorsement_requested',
    DEPOSIT_ACCOUNT_ENDORSEMENT_APPROVED: 'deposit_account_endorsement_approved',

    // ── Withdraw ──
    WITHDRAW_AMOUNT_ENTERED: 'withdraw_amount_entered',
    WITHDRAW_METHOD_SELECTED: 'withdraw_method_selected',
    WITHDRAW_CONFIRMED: 'withdraw_confirmed',
    WITHDRAW_COMPLETED: 'withdraw_completed',
    WITHDRAW_FAILED: 'withdraw_failed',
    // Per-stage latency of one Pix key withdrawal attempt (TASK-25863), with the property names of
    // QR_PAYMENT_STAGE. Properties: features/pix/pixWithdrawTelemetry.ts.
    PIX_WITHDRAW_STAGE: 'pix_withdraw_stage',

    // ── Invites / Referrals ──
    INVITE_LINK_SHARED: 'invite_link_shared',
    INVITE_LINK_COPIED: 'invite_link_copied',
    INVITE_PAGE_VIEWED: 'invite_page_viewed',
    INVITE_CLAIM_CLICKED: 'invite_claim_clicked',
    INVITE_CODE_VALIDATED: 'invite_code_validated',
    INVITE_ACCEPTED: 'invite_accepted',
    INVITE_ACCEPT_FAILED: 'invite_accept_failed',
    // One per registration (every outcome, `none` included) and per later
    // retry that found an invite. `status: none` after a restored invite link
    // is the iOS stash loss of Oct 2026 — it used to leave no trace at all.
    INVITE_ATTRIBUTION_SETTLED: 'invite_attribution_settled',

    // ── Points / Rewards ──
    POINTS_PAGE_VIEWED: 'points_page_viewed',
    POINTS_EARNED: 'points_earned',

    // ── Activation Funnel ──
    ACTIVATION_STEP_VIEWED: 'activation_step_viewed',
    ACTIVATION_SPEND_CHOOSER_SHOWN: 'activation_spend_chooser_shown',
    ACTIVATION_SPEND_CHOOSER_SELECTED: 'activation_spend_chooser_selected',

    // ── Surprise Moment (funnel handoff) ──
    SURPRISE_MOMENT_SHOWN: 'surprise_moment_shown',

    // ── Reward Claim Lifecycle ──
    REWARD_CLAIM_SHOWN: 'reward_claim_shown',
    REWARD_CLAIMED: 'reward_claimed',
    REWARD_CLAIM_DISMISSED: 'reward_claim_dismissed',

    // ── Referral Funnel ──
    REFERRAL_CTA_SHOWN: 'referral_cta_shown',
    REFERRAL_CTA_CLICKED: 'referral_cta_clicked',
    // the profile pill's handle segment copied peanut.me/<handle>; the share
    // segment beside it still reports REFERRAL_CTA_CLICKED. Same props, so the
    // two hit areas of one pill compare directly.
    PROFILE_LINK_COPIED: 'profile_link_copied',

    // ── Notifications ──
    // The three answers carry `trigger` (the ask), `via` (`request`: the answer our
    // ask returned; `change`: a change made elsewhere, such as the OS settings) and
    // `previous_permission`. An already granted permission asked again sends none.
    NOTIFICATION_PERMISSION_REQUESTED: 'notification_permission_requested',
    NOTIFICATION_PERMISSION_GRANTED: 'notification_permission_granted',
    NOTIFICATION_PERMISSION_DENIED: 'notification_permission_denied',
    // Closed without an answer. On Android 13+ a first "Don't allow" also lands
    // here: the OS lets the app ask again, so OneSignal reports it still askable.
    NOTIFICATION_PERMISSION_DISMISSED: 'notification_permission_dismissed',
    NOTIFICATION_SUBSCRIBED: 'notification_subscribed',
    NOTIFICATION_CLICKED: 'notification_clicked',
    NOTIFICATION_SUBSCRIPTION_SNAPSHOT: 'notification_subscription_snapshot',
    /** The OS answer to the prompt the sign-up notifications step opened. */
    SIGNUP_PUSH_PERMISSION_ANSWERED: 'signup_push_permission_answered',

    // ── App store review ──
    // The OS sheet was requested. There is deliberately no "shown" or "rated"
    // counterpart: neither SKStoreReviewController nor Play In-App Review tells
    // us whether the sheet appeared or what the user did. Measure the outcome
    // against App Store Connect / Play Console rating counts, not against this.
    REVIEW_REQUESTED: 'review_requested',

    // ── Modal Fatigue ──
    MODAL_SHOWN: 'modal_shown',
    MODAL_DISMISSED: 'modal_dismissed',
    MODAL_CTA_CLICKED: 'modal_cta_clicked',
    ATTENTION_SHOWN: 'attention_shown',
    ATTENTION_ACTED: 'attention_acted',
    ATTENTION_DISMISSED: 'attention_dismissed',
    ATTENTION_SNOOZED: 'attention_snoozed',
    ATTENTION_CRASHED: 'attention_crashed',

    // ── Arrival prompt (TASK-23251): props country, prompt ──
    ARRIVAL_PROMPT_SHOWN: 'arrival_prompt_shown',
    ARRIVAL_PROMPT_CTA_CLICKED: 'arrival_prompt_cta_clicked',

    // ── QR ──
    QR_SCANNED: 'qr_scanned',
    PIX_QR_INIT_RESULT: 'pix_qr_init_result',
    QR_DECODING_ERROR_SHOWN: 'qr_decoding_error_shown',
    QR_SENDER_REJECTED_SHOWN: 'qr_sender_rejected_shown',
    QR_MERCHANT_CHARGE_EXPIRED_SHOWN: 'qr_merchant_charge_expired_shown',
    // Per-stage latency of one signed QR payment attempt; shared client/server
    // contract (TASK-22692). Properties: qr-payment-telemetry.ts.
    QR_PAYMENT_STAGE: 'qr_payment_stage',

    // ── Home ──
    BALANCE_VISIBILITY_TOGGLED: 'balance_visibility_toggled',
    // User-interview campaign card (temporary) — clicked = tapped through to cal.com.
    // No viewed event: $feature_flag_called is only a rough impression proxy —
    // it fires per flag evaluation (prod only, dismissed users included), not
    // per card render. Bookings on cal.com are the campaign's real metric.
    // Non-prod taps also capture; filter insights by $host = peanut.me.
    USER_INTERVIEW_CTA_CLICKED: 'user_interview_cta_clicked',

    // ── Error ──
    BACKEND_ERROR_SHOWN: 'backend_error_shown',
    BACKEND_ERROR_RETRY: 'backend_error_retry',
    BACKEND_ERROR_LOGOUT: 'backend_error_logout',

    // ── KYC: Sumsub WebSDK health ──
    // The Jul-16/17 outage was invisible because a never-launched SDK emits
    // nothing: no exception, no request, no 500. These make the launch itself
    // observable so "opened but never launched" is alertable, not archaeology.
    KYC_SDK_LAUNCHED: 'kyc_sdk_launched',
    KYC_SDK_LAUNCH_TIMEOUT: 'kyc_sdk_launch_timeout',
    KYC_SDK_INIT_FAILED: 'kyc_sdk_init_failed',
    // android destroyed the native sdk screen without a close callback (TASK-22030)
    KYC_SDK_ORPHANED: 'kyc_sdk_orphaned',

    // ── KYC: Smart Paperwork Verification (/verify) ──
    // Every event carries `flow` (paperwork_verification | add_later), `residence` and the
    // picked features; step events carry `step` and `steps` (the step ids on
    // the screen, e.g. address+phone). Never an answer value: a field is named
    // by its key, an error by its code. Funnel: viewed → step_viewed →
    // step_saved → id_viewed → id_outcome(opened) → identity_submitted →
    // review_viewed → verified_viewed.
    KYC_PV_VIEWED: 'kyc_paperwork_viewed',
    KYC_PV_LOAD_FAILED: 'kyc_paperwork_load_failed',
    // The plan read failed every retry; which flow the user is on is unknown.
    // attempts, http_status (null: no response), source: home | verify | initiate | status-sync | entry
    KYC_PV_PLAN_FAILED: 'kyc_paperwork_plan_failed',
    KYC_PV_STEPS_VIEWED: 'kyc_paperwork_steps_viewed',
    KYC_PV_STEPS_CONTINUED: 'kyc_paperwork_steps_continued',
    // every question answered, as the ID type picker opens (the former intermediate screen's view until it was dropped)
    KYC_PV_SAVED_VIEWED: 'kyc_paperwork_saved_viewed',
    KYC_PV_STEP_VIEWED: 'kyc_paperwork_step_viewed',
    KYC_PV_STEP_SUBMITTED: 'kyc_paperwork_step_submitted',
    KYC_PV_STEP_SAVED: 'kyc_paperwork_step_saved',
    KYC_PV_STEP_REJECTED: 'kyc_paperwork_step_rejected',
    // One per field and code. source: server (the save refused it) | typing
    // (the screen flagged it while typed, e.g. an ITIN or a phone with no code).
    KYC_PV_FIELD_ERROR: 'kyc_paperwork_field_error',
    KYC_PV_FORM_ERROR: 'kyc_paperwork_form_error',
    KYC_PV_BACK: 'kyc_paperwork_back',
    // Confusion signals: the explainer opened, a picker left without a pick,
    // a search that found nothing (only the query length is sent).
    KYC_PV_WHY_OPENED: 'kyc_paperwork_why_opened',
    KYC_PV_PICKER_OPENED: 'kyc_paperwork_picker_opened',
    KYC_PV_PICKER_CLOSED: 'kyc_paperwork_picker_closed',
    KYC_PV_SEARCH_EMPTY: 'kyc_paperwork_search_empty',
    KYC_PV_RESIDENCE_CHANGE_OPENED: 'kyc_paperwork_residence_change_opened',
    KYC_PV_ID_VIEWED: 'kyc_paperwork_id_viewed',
    KYC_PV_ID_SUBMITTED: 'kyc_paperwork_id_submitted',
    // outcome: opened | document-required | questions-missing | failed
    KYC_PV_ID_OUTCOME: 'kyc_paperwork_id_outcome',
    KYC_PV_IDENTITY_SUBMITTED: 'kyc_paperwork_identity_submitted',
    KYC_PV_IDENTITY_CLOSED: 'kyc_paperwork_identity_closed',
    KYC_PV_REVIEW_VIEWED: 'kyc_paperwork_review_viewed',
    KYC_PV_REVIEW_RETRY: 'kyc_paperwork_review_retry',
    KYC_PV_VERIFIED_VIEWED: 'kyc_paperwork_verified_viewed',
    KYC_PV_POA_VIEWED: 'kyc_paperwork_poa_viewed',
    KYC_PV_POA_UPLOAD_STARTED: 'kyc_paperwork_poa_upload_started',
    KYC_PV_POA_UPLOADED: 'kyc_paperwork_poa_uploaded',
    KYC_PV_POA_SKIPPED: 'kyc_paperwork_poa_skipped',
    // Adding a feature after the ID check. outcome: saved | refused |
    // action-required | questions-missing | failed
    KYC_PV_ADD_FEATURE_VIEWED: 'kyc_paperwork_add_feature_viewed',
    KYC_PV_ADD_FEATURE_OUTCOME: 'kyc_paperwork_add_feature_outcome',

    // ── Card: acquisition funnel (Rain virtual card) ──
    // State observed on /card mount or transition. `state` matches CardTopLevelState.
    CARD_STATE_VIEWED: 'card_state_viewed',
    // The screens inside the `add-card` state (the eligibility gate). `step` ∈
    // eligibility|available|funding|entry; `funded` = spendable balance at the
    // $10 minimum; `min_balance_shown` = the screen states that minimum.
    CARD_GATE_STEP_VIEWED: 'card_gate_step_viewed',
    // "Add funds" tapped on the gate. `step` as above; `method` ∈ bank|crypto
    // when a deposit method was picked, else null. The deposit itself is the
    // server-side `deposit_completion` (peanut-api-ts, every rail).
    CARD_GATE_ADD_FUNDS_TAPPED: 'card_gate_add_funds_tapped',
    // The add-money drawer on the funding step (TASK-25169). Codes only, no amount.
    // `method` ∈ bank|crypto, null on the choice view; `view` ∈ methods|networks|address|rows|details|
    // not_verified|finish_setup|not_offered|loading. Closed = dismissed without funding.
    CARD_GATE_ADD_MONEY_DRAWER_OPENED: 'card_gate_add_money_drawer_opened',
    CARD_GATE_ADD_MONEY_DRAWER_CLOSED: 'card_gate_add_money_drawer_closed',
    // `network` ∈ EVM|SOL|TRON
    CARD_GATE_ADD_MONEY_NETWORK_PICKED: 'card_gate_add_money_network_picked',
    // `corridor` a DepositCorridor; `kind` ∈ account|page
    CARD_GATE_ADD_MONEY_RAIL_PICKED: 'card_gate_add_money_rail_picked',
    CARD_GATE_ADD_MONEY_VERIFY_TAPPED: 'card_gate_add_money_verify_tapped',
    // The balance reached the minimum while the funding step showed. `in_drawer` = the
    // drawer was open; `method` = its method, or the last one opened, else null.
    CARD_GATE_CAME_BACK_FUNDED: 'card_gate_came_back_funded',
    // The same add-money drawer opened from Send's short balance (TASK-25467), one funnel per
    // place: the properties match the card's events above. Came back funded = the balance
    // reached the amount the user tapped "Add $X" for; `in_drawer` and `method` as the card's.
    SEND_ADD_MONEY_DRAWER_OPENED: 'send_add_money_drawer_opened',
    SEND_ADD_MONEY_DRAWER_CLOSED: 'send_add_money_drawer_closed',
    SEND_ADD_MONEY_NETWORK_PICKED: 'send_add_money_network_picked',
    SEND_ADD_MONEY_RAIL_PICKED: 'send_add_money_rail_picked',
    SEND_ADD_MONEY_VERIFY_TAPPED: 'send_add_money_verify_tapped',
    SEND_ADD_MONEY_CAME_BACK_FUNDED: 'send_add_money_came_back_funded',
    // A method picked in Send's choice view: `method` ∈ bank|crypto|ars|pix; `funded` as the card's.
    SEND_ADD_MONEY_METHOD_PICKED: 'send_add_money_method_picked',
    // the same on Send a link's short balance (TASK-25467): the amount is the link's
    SEND_LINK_ADD_MONEY_DRAWER_OPENED: 'send_link_add_money_drawer_opened',
    SEND_LINK_ADD_MONEY_DRAWER_CLOSED: 'send_link_add_money_drawer_closed',
    SEND_LINK_ADD_MONEY_NETWORK_PICKED: 'send_link_add_money_network_picked',
    SEND_LINK_ADD_MONEY_RAIL_PICKED: 'send_link_add_money_rail_picked',
    SEND_LINK_ADD_MONEY_VERIFY_TAPPED: 'send_link_add_money_verify_tapped',
    SEND_LINK_ADD_MONEY_CAME_BACK_FUNDED: 'send_link_add_money_came_back_funded',
    SEND_LINK_ADD_MONEY_METHOD_PICKED: 'send_link_add_money_method_picked',
    // the same on a bank withdrawal's short balance (TASK-25467): the Bridge review and the Manteca amount step
    WITHDRAW_BANK_ADD_MONEY_DRAWER_OPENED: 'withdraw_bank_add_money_drawer_opened',
    WITHDRAW_BANK_ADD_MONEY_DRAWER_CLOSED: 'withdraw_bank_add_money_drawer_closed',
    WITHDRAW_BANK_ADD_MONEY_NETWORK_PICKED: 'withdraw_bank_add_money_network_picked',
    WITHDRAW_BANK_ADD_MONEY_RAIL_PICKED: 'withdraw_bank_add_money_rail_picked',
    WITHDRAW_BANK_ADD_MONEY_VERIFY_TAPPED: 'withdraw_bank_add_money_verify_tapped',
    WITHDRAW_BANK_ADD_MONEY_CAME_BACK_FUNDED: 'withdraw_bank_add_money_came_back_funded',
    WITHDRAW_BANK_ADD_MONEY_METHOD_PICKED: 'withdraw_bank_add_money_method_picked',
    // the same on a Pix withdrawal's short balance (TASK-25467)
    WITHDRAW_PIX_ADD_MONEY_DRAWER_OPENED: 'withdraw_pix_add_money_drawer_opened',
    WITHDRAW_PIX_ADD_MONEY_DRAWER_CLOSED: 'withdraw_pix_add_money_drawer_closed',
    WITHDRAW_PIX_ADD_MONEY_NETWORK_PICKED: 'withdraw_pix_add_money_network_picked',
    WITHDRAW_PIX_ADD_MONEY_RAIL_PICKED: 'withdraw_pix_add_money_rail_picked',
    WITHDRAW_PIX_ADD_MONEY_VERIFY_TAPPED: 'withdraw_pix_add_money_verify_tapped',
    WITHDRAW_PIX_ADD_MONEY_CAME_BACK_FUNDED: 'withdraw_pix_add_money_came_back_funded',
    WITHDRAW_PIX_ADD_MONEY_METHOD_PICKED: 'withdraw_pix_add_money_method_picked',
    // the same on the withdraw amount step and on crypto withdraw (amount, scanned pay, review), TASK-25467
    WITHDRAW_ADD_MONEY_DRAWER_OPENED: 'withdraw_add_money_drawer_opened',
    WITHDRAW_ADD_MONEY_DRAWER_CLOSED: 'withdraw_add_money_drawer_closed',
    WITHDRAW_ADD_MONEY_NETWORK_PICKED: 'withdraw_add_money_network_picked',
    WITHDRAW_ADD_MONEY_RAIL_PICKED: 'withdraw_add_money_rail_picked',
    WITHDRAW_ADD_MONEY_VERIFY_TAPPED: 'withdraw_add_money_verify_tapped',
    WITHDRAW_ADD_MONEY_CAME_BACK_FUNDED: 'withdraw_add_money_came_back_funded',
    WITHDRAW_ADD_MONEY_METHOD_PICKED: 'withdraw_add_money_method_picked',
    WITHDRAW_CRYPTO_ADD_MONEY_DRAWER_OPENED: 'withdraw_crypto_add_money_drawer_opened',
    WITHDRAW_CRYPTO_ADD_MONEY_DRAWER_CLOSED: 'withdraw_crypto_add_money_drawer_closed',
    WITHDRAW_CRYPTO_ADD_MONEY_NETWORK_PICKED: 'withdraw_crypto_add_money_network_picked',
    WITHDRAW_CRYPTO_ADD_MONEY_RAIL_PICKED: 'withdraw_crypto_add_money_rail_picked',
    WITHDRAW_CRYPTO_ADD_MONEY_VERIFY_TAPPED: 'withdraw_crypto_add_money_verify_tapped',
    WITHDRAW_CRYPTO_ADD_MONEY_CAME_BACK_FUNDED: 'withdraw_crypto_add_money_came_back_funded',
    WITHDRAW_CRYPTO_ADD_MONEY_METHOD_PICKED: 'withdraw_crypto_add_money_method_picked',
    // the same on QR pay's short balance (TASK-25467): the gap is the local amount in USD plus 1%
    QR_PAY_ADD_MONEY_DRAWER_OPENED: 'qr_pay_add_money_drawer_opened',
    QR_PAY_ADD_MONEY_DRAWER_CLOSED: 'qr_pay_add_money_drawer_closed',
    QR_PAY_ADD_MONEY_NETWORK_PICKED: 'qr_pay_add_money_network_picked',
    QR_PAY_ADD_MONEY_RAIL_PICKED: 'qr_pay_add_money_rail_picked',
    QR_PAY_ADD_MONEY_VERIFY_TAPPED: 'qr_pay_add_money_verify_tapped',
    QR_PAY_ADD_MONEY_CAME_BACK_FUNDED: 'qr_pay_add_money_came_back_funded',
    QR_PAY_ADD_MONEY_METHOD_PICKED: 'qr_pay_add_money_method_picked',
    // the same on Pay a request's short balance (TASK-25467): the amount is the request's, in USD
    REQUEST_PAY_ADD_MONEY_DRAWER_OPENED: 'request_pay_add_money_drawer_opened',
    REQUEST_PAY_ADD_MONEY_DRAWER_CLOSED: 'request_pay_add_money_drawer_closed',
    REQUEST_PAY_ADD_MONEY_NETWORK_PICKED: 'request_pay_add_money_network_picked',
    REQUEST_PAY_ADD_MONEY_RAIL_PICKED: 'request_pay_add_money_rail_picked',
    REQUEST_PAY_ADD_MONEY_VERIFY_TAPPED: 'request_pay_add_money_verify_tapped',
    REQUEST_PAY_ADD_MONEY_CAME_BACK_FUNDED: 'request_pay_add_money_came_back_funded',
    REQUEST_PAY_ADD_MONEY_METHOD_PICKED: 'request_pay_add_money_method_picked',
    // the same on Contribute to a pot's short balance (TASK-25467): the amount is the contribution
    BANK_ACCOUNT_ADD_MONEY_DRAWER_OPENED: 'bank_account_add_money_drawer_opened',
    BANK_ACCOUNT_ADD_MONEY_DRAWER_CLOSED: 'bank_account_add_money_drawer_closed',
    BANK_ACCOUNT_ADD_MONEY_NETWORK_PICKED: 'bank_account_add_money_network_picked',
    BANK_ACCOUNT_ADD_MONEY_RAIL_PICKED: 'bank_account_add_money_rail_picked',
    BANK_ACCOUNT_ADD_MONEY_VERIFY_TAPPED: 'bank_account_add_money_verify_tapped',
    BANK_ACCOUNT_ADD_MONEY_CAME_BACK_FUNDED: 'bank_account_add_money_came_back_funded',
    BANK_ACCOUNT_ADD_MONEY_METHOD_PICKED: 'bank_account_add_money_method_picked',
    POT_ADD_MONEY_DRAWER_OPENED: 'pot_add_money_drawer_opened',
    POT_ADD_MONEY_DRAWER_CLOSED: 'pot_add_money_drawer_closed',
    POT_ADD_MONEY_NETWORK_PICKED: 'pot_add_money_network_picked',
    POT_ADD_MONEY_RAIL_PICKED: 'pot_add_money_rail_picked',
    POT_ADD_MONEY_VERIFY_TAPPED: 'pot_add_money_verify_tapped',
    POT_ADD_MONEY_CAME_BACK_FUNDED: 'pot_add_money_came_back_funded',
    POT_ADD_MONEY_METHOD_PICKED: 'pot_add_money_method_picked',
    // the same on a declined card payment's low-balance receipt (TASK-25687)
    CARD_DECLINE_ADD_MONEY_DRAWER_OPENED: 'card_decline_add_money_drawer_opened',
    CARD_DECLINE_ADD_MONEY_DRAWER_CLOSED: 'card_decline_add_money_drawer_closed',
    CARD_DECLINE_ADD_MONEY_NETWORK_PICKED: 'card_decline_add_money_network_picked',
    CARD_DECLINE_ADD_MONEY_RAIL_PICKED: 'card_decline_add_money_rail_picked',
    CARD_DECLINE_ADD_MONEY_VERIFY_TAPPED: 'card_decline_add_money_verify_tapped',
    CARD_DECLINE_ADD_MONEY_CAME_BACK_FUNDED: 'card_decline_add_money_came_back_funded',
    CARD_DECLINE_ADD_MONEY_METHOD_PICKED: 'card_decline_add_money_method_picked',
    // the same on the gate before the account is unlocked: its splash opens the drawer on crypto
    KYC_GATE_ADD_MONEY_DRAWER_OPENED: 'kyc_gate_add_money_drawer_opened',
    KYC_GATE_ADD_MONEY_DRAWER_CLOSED: 'kyc_gate_add_money_drawer_closed',
    KYC_GATE_ADD_MONEY_NETWORK_PICKED: 'kyc_gate_add_money_network_picked',
    KYC_GATE_ADD_MONEY_RAIL_PICKED: 'kyc_gate_add_money_rail_picked',
    KYC_GATE_ADD_MONEY_VERIFY_TAPPED: 'kyc_gate_add_money_verify_tapped',
    KYC_GATE_ADD_MONEY_CAME_BACK_FUNDED: 'kyc_gate_add_money_came_back_funded',
    KYC_GATE_ADD_MONEY_METHOD_PICKED: 'kyc_gate_add_money_method_picked',
    // A/B comparison funnel for the HK/PH ID-check gate (deposit vs payment arm)
    KYC_GATE_SHOWN: 'kyc_gate_shown',
    KYC_GATE_CTA_TAPPED: 'kyc_gate_cta_tapped',
    KYC_GATE_MONEY_COMPLETED: 'kyc_gate_money_completed',
    KYC_GATE_UNLOCKED_SHOWN: 'kyc_gate_unlocked_shown',
    KYC_GATE_VERIFY_STARTED: 'kyc_gate_verify_started',
    // POST /rain/cards lifecycle. `outcome` ∈
    // pending|terms-required|incomplete|main-kyc-required|enabled|error|already-applied.
    CARD_APPLY_ATTEMPTED: 'card_apply_attempted',
    CARD_APPLY_SUCCEEDED: 'card_apply_succeeded',
    CARD_APPLY_FAILED: 'card_apply_failed',
    // Sumsub applicant-action modal for the rain-card-application level.
    CARD_SUMSUB_OPENED: 'card_sumsub_opened',
    CARD_SUMSUB_COMPLETED: 'card_sumsub_completed',
    CARD_SUMSUB_CLOSED: 'card_sumsub_closed',
    // Terms screen. The drop-off between VIEWED and ACCEPTED is the
    // copy-comprehension signal; we don't track per-checkbox taps because
    // the Continue button is HTML-disabled until all are checked.
    CARD_TERMS_VIEWED: 'card_terms_viewed',
    CARD_TERMS_ACCEPTED: 'card_terms_accepted',
    // Residence-country confirmation screen (address vs ID-document mismatch).
    // VIEWED→CONFIRMED drop-off = users confused or scared by the question.
    CARD_COUNTRY_CONFIRM_VIEWED: 'card_country_confirm_viewed',
    CARD_COUNTRY_CONFIRMED: 'card_country_confirmed',
    // Session-key permission grant (passkey tap). `kind` mirrors GrantSessionKeyError.kind.
    CARD_SESSION_KEY_PROMPTED: 'card_session_key_prompted',
    CARD_SESSION_KEY_GRANTED: 'card_session_key_granted',
    CARD_SESSION_KEY_FAILED: 'card_session_key_failed',
    // Grant preflight found a repair-needing kernel (nonce floor from the
    // 2025-09-18 migration wave, or an undeployed pre-cutoff account) and
    // completed the repair before signing (captured on success), or fell back
    // on a flaky floor read. `mode`: invalidate | deploy | floor-read-failed.
    CARD_SESSION_KEY_PREFLIGHT_REPAIR: 'card_session_key_preflight_repair',
    // Withdraw refused with 409 STALE_CARD_APPROVAL — stored session-key
    // approval is bound to a deprecated validator; user must re-enable the card.
    CARD_STALE_APPROVAL_HIT: 'card_stale_approval_hit',
    // One-tap mixed spend via per-transaction ephemeral session key
    // (one-tap mixed spend). A fallback means the passkey path took over —
    // `reason` says why; watch this before widening the flag.
    SESSION_KEY_SPEND_ATTEMPTED: 'session_key_spend_attempted',
    SESSION_KEY_SPEND_FALLBACK: 'session_key_spend_fallback',

    // Public card application entry.
    CARD_APPLICATION_CTA_CLICKED: 'card_application_cta_clicked',
    // Non-intrusive badge-earn toast on /home (TASK-19791) — coalesced;
    // non-interactive: toasts carry no actions.
    BADGE_EARN_TOAST_SHOWN: 'badge_earn_toast_shown',
    // Activation reward — $10 perk minted on first $100 spend (and same to referrer).
    CARD_ACTIVATION_THRESHOLD_REACHED: 'card_activation_threshold_reached',
    CARD_ACTIVATION_REWARD_CLAIMED: 'card_activation_reward_claimed',
    CARD_REFERRER_REWARD_EARNED: 'card_referrer_reward_earned',

    // ── Card: active card behavior ──
    CARD_PAN_REVEAL_ATTEMPTED: 'card_pan_reveal_attempted',
    CARD_PAN_REVEALED: 'card_pan_revealed',
    CARD_PAN_RATE_LIMITED: 'card_pan_rate_limited',
    CARD_PAN_FAILED: 'card_pan_failed',
    CARD_PIN_VIEW_ATTEMPTED: 'card_pin_view_attempted',
    CARD_PIN_SET_ATTEMPTED: 'card_pin_set_attempted',
    CARD_PIN_SET_SUCCEEDED: 'card_pin_set_succeeded',
    CARD_PIN_SET_REJECTED: 'card_pin_set_rejected',
    CARD_PIN_RATE_LIMITED: 'card_pin_rate_limited',
    CARD_LIMIT_CHANGE_OPENED: 'card_limit_change_opened',
    CARD_LIMIT_CHANGED: 'card_limit_changed',
    CARD_LIMIT_CHANGE_FAILED: 'card_limit_change_failed',
    CARD_LOCK_OPENED: 'card_lock_opened',
    CARD_LOCKED: 'card_locked',
    CARD_UNLOCKED: 'card_unlocked',
    CARD_LOCK_FAILED: 'card_lock_failed',
    CARD_CANCEL_OPENED: 'card_cancel_opened',
    CARD_CANCEL_CONFIRMED: 'card_cancel_confirmed',
    CARD_CANCEL_FAILED: 'card_cancel_failed',
    CARD_ADD_TO_WALLET_VIEWED: 'card_add_to_wallet_viewed',
    // Native push provisioning (MeaWallet MPP). Server-side card_tokenized /
    // card_tokenization_declined (Rain webhooks) close this funnel.
    CARD_ADD_TO_WALLET_TAPPED: 'card_add_to_wallet_tapped',
    CARD_ADD_TO_WALLET_SUCCEEDED: 'card_add_to_wallet_succeeded',
    CARD_ADD_TO_WALLET_ALREADY_ADDED: 'card_add_to_wallet_already_added',
    CARD_ADD_TO_WALLET_CANCELED: 'card_add_to_wallet_canceled',
    CARD_ADD_TO_WALLET_FAILED: 'card_add_to_wallet_failed',
    // Spend routing across collateral / smart / mixed buckets. `strategy` is SpendStrategy.
    // Root-validator migration userOp fired ahead of a collateral or mixed spend (pre-2025-09-18
    // accounts still on the unpatched validator) — see kernelMigration.utils.ts.
    KERNEL_MIGRATION_ATTEMPTED: 'kernel_migration_attempted',
    KERNEL_MIGRATION_SUCCEEDED: 'kernel_migration_succeeded',
    CARD_WITHDRAW_ATTEMPTED: 'card_withdraw_attempted',
    CARD_WITHDRAW_SUCCEEDED: 'card_withdraw_succeeded',
    CARD_WITHDRAW_FAILED: 'card_withdraw_failed',

    // WebAuthn ceremony failed while signing a transaction (userOp / EIP-712).
    // `error_name` is the DOMException name (NotAllowedError = provider
    // refused/wedged, e.g. 1Password on iOS), `context` is the signing call site.
    PASSKEY_SIGN_FAILED: 'passkey_sign_failed',

    // One event per WebAuthn ceremony our code requests, tagged with the purpose
    // stack (`kernel_migration>user_op`, `admin_eip712`, …) and the flow it ran
    // in. `webauthn_ceremony_flow` closes a flow with the total count — that
    // count is what says whether a 2–3 prompt report is our call sites, a retry,
    // or the native shim presenting extra sheets on its own.
    PASSKEY_NATIVE_DIAGNOSTIC: 'passkey_native_diagnostic',
    // Android request lifecycle after a timeout: cancel acknowledgement, slot release, late native results.
    PASSKEY_NATIVE_LIFECYCLE: 'passkey_native_lifecycle',
    WEBAUTHN_CEREMONY: 'webauthn_ceremony',
    WEBAUTHN_CEREMONY_FLOW: 'webauthn_ceremony_flow',
    // A passkey signature failed the on-chain validator's checks on the device
    // (TASK-24840): `reason` is the first check that failed, `method` the
    // validator call. Log-only; the signature is still used.
    PASSKEY_SIGNATURE_MISMATCH: 'passkey_signature_mismatch',

    // Rain withdrawal-signature cooldown tripped during a spend. Handled
    // gracefully in-flow (no captureException), so this is the only telemetry.
    RAIN_COOLDOWN_HIT: 'rain_cooldown_hit',

    // ── Account deletion (settings) ──
    DELETE_ACCOUNT_INITIATED: 'delete_account_initiated',
    DELETE_ACCOUNT_CONFIRMED: 'delete_account_confirmed',
    DELETE_ACCOUNT_FAILED: 'delete_account_failed',
    // Deletion refused because the account still holds funds — the user was sent
    // to move the money out first.
    DELETE_ACCOUNT_BLOCKED_BALANCE: 'delete_account_blocked_balance',
    // A log-in found a self-deleted account inside its 30-day window (TASK-26084). Each carries
    // `surface` (landing | signup); FAILED also carries `reason` (invalid_token | not_restorable | network).
    ACCOUNT_RESTORE_OFFERED: 'account_restore_offered',
    ACCOUNT_RESTORE_STARTED: 'account_restore_started',
    ACCOUNT_RESTORE_SUCCEEDED: 'account_restore_succeeded',
    ACCOUNT_RESTORE_FAILED: 'account_restore_failed',

    // ── Web-to-native app migration ──
    // Funnel: modal_shown(migration_download) → store_cta_clicked / qr_shown
    // → install (first native-platform event per distinct id, PostHog-side).
    // `surface` ∈ MIGRATION_SURFACES; store_cta_clicked also carries
    // `store` ∈ 'ios' | 'android'. qr_shown fires once per QR display (the
    // smart QR serves both stores, so it has no store dimension).
    // guest Join/Continue-with-Peanut CTA rendered to a logged-out web
    // visitor during the window — the impression leg of the guest funnel
    MIGRATION_GUEST_CTA_SHOWN: 'migration_guest_cta_shown',
    MIGRATION_STORE_CTA_CLICKED: 'migration_store_cta_clicked',
    MIGRATION_QR_SHOWN: 'migration_qr_shown',
    MIGRATION_KEEP_WEB_USED: 'migration_keep_web_used',
    // ── Deferred deep linking (TASK-20772) ──
    // Fired once per fresh install, on the one-shot restore. An android
    // clipboard miss adds one event: before a campaign referrer's
    // `utm_referrer`, or, marked `referrer_pending`, before a later launch's
    // referrer outcome, which then supersedes it. A launch within a day that
    // retries a clipboard the first launch could not check (no input focus)
    // adds one event marked `clipboard_retry` after that referrer outcome.
    // `outcome` is a
    // DEFERRED_LINK_OUTCOMES value and is the whole point of the event: it's the
    // only way to tell a working store→install hand-off from one that silently
    // matches nothing, since a declined iOS paste prompt and an organic install
    // both simply produce no payload.
    DEFERRED_LINK_RESTORED: 'deferred_link_restored',
    // Fired on the web side when a store bounce writes the hand-off.
    DEFERRED_LINK_HANDOFF_CREATED: 'deferred_link_handoff_created',

    // ── Statements (Profile → Statements): activity download ──
    // `range_preset` is the named period (allTime, last30d, …) or 'custom',
    // and `range_days` its length — never the dates themselves, which would
    // describe when a person banks. RANGE_APPLIED fires on a preset pick or a
    // finished custom period. STARTED and SAVED are separate because native
    // delivery needs a second tap: the gap between them is the share sheet
    // being dismissed. FAILED carries the server's reason code.
    ACTIVITY_RANGE_APPLIED: 'activity_range_applied',
    ACTIVITY_EXPORT_STARTED: 'activity_export_started',
    ACTIVITY_EXPORT_SAVED: 'activity_export_saved',
    ACTIVITY_EXPORT_FAILED: 'activity_export_failed',

    // ── Screens session replay cannot see ──
    // The native Sumsub SDK, the native Crisp messenger and the Sumsub web
    // iframe paint outside the recorded DOM, and the camera prompt is an OS
    // sheet. These events are the only trace those screens leave for journey
    // reviews. Properties are SDK codes, states and error names, never text a
    // user typed or a document showed. The `platform` super property already
    // says web or app, so these events do not send their own.
    //
    // KYC: `sdk` is 'native' | 'web' (the web SDK can also run inside the app).
    // status_changed: prev_status, new_status (SDK status names; web adds
    // review_answer; snapshot: true marks the status the web SDK reports on
    // launch, which is the applicant's earlier state). step: event_type (StepInitiated | StepCompleted), step
    // (the SDK's idDocSetType, e.g. IDENTITY, SELFIE), is_cancelled. closed
    // (native only, one per launch result): status, success, error_type.
    KYC_SDK_STATUS_CHANGED: 'kyc_sdk_status_changed',
    KYC_SDK_STEP: 'kyc_sdk_step',
    KYC_SDK_CLOSED: 'kyc_sdk_closed',
    // Support chat: `messenger` is 'native' | 'web', `has_topic` says the
    // screen passed a prefilled topic (the topic is free text, so it is not
    // sent). open_failed carries `error_name`. token_failed fires once a
    // mount gives up on the Crisp session token, with `reason`.
    SUPPORT_CHAT_OPENED: 'support_chat_opened',
    SUPPORT_CHAT_OPEN_FAILED: 'support_chat_open_failed',
    SUPPORT_CHAT_TOKEN_FAILED: 'support_chat_token_failed',
    // QR camera: opened once per scanner open. camera_permission `state` is
    // granted | denied | pending (the web prompt outlived its deadline) |
    // unavailable (no camera or camera busy), with `error_name` when the
    // camera failed. Scan results stay on qr_scanned.
    QR_SCANNER_OPENED: 'qr_scanner_opened',
    QR_CAMERA_PERMISSION: 'qr_camera_permission',

    // ── Real-time stuck detection & proactive buddy ──
    STUCK_SIGNAL_CHECKPOINT: 'stuck_signal_checkpoint',
    STUCK_BUDDY_ELIGIBLE: 'stuck_buddy_eligible',
    STUCK_BUDDY_SHOWN: 'stuck_buddy_shown',
    STUCK_BUDDY_ACTION: 'stuck_buddy_action',
    STUCK_BUDDY_DISMISSED: 'stuck_buddy_dismissed',
    STUCK_BUDDY_IGNORED: 'stuck_buddy_ignored',
    STUCK_BUG_REPORT_SUBMITTED: 'stuck_bug_report_submitted',

    // ── iOS App Tracking Transparency (ATT) pre-prompt (TASK-25821) ──
    // Strictly PII-free / IDFA-free funnel events for the 1-step iOS ATT pre-prompt:
    // preprompt_shown (once when modal opens) → preprompt_action (`action`: 'continue'; the pre-prompt has no dismiss)
    // → os_result (`status`: 'authorized' | 'denied' | 'restricted' | 'not_determined').
    IOS_ATT_PREPROMPT_SHOWN: 'ios_att_preprompt_shown',
    IOS_ATT_PREPROMPT_ACTION: 'ios_att_preprompt_action',
    IOS_ATT_OS_RESULT: 'ios_att_os_result',

    // ── KYC deposit/payment gate ──
    KYC_GATE_CHECKOUT_OPENED: 'kyc_gate_checkout_opened',
    KYC_GATE_NETWORK_SELECTED: 'kyc_gate_network_selected',
    KYC_GATE_ADDRESS_COPIED: 'kyc_gate_address_copied',
    KYC_GATE_QR_SHOWN: 'kyc_gate_qr_shown',
    KYC_GATE_PAY_FROM_BALANCE_TAPPED: 'kyc_gate_pay_from_balance_tapped',
    KYC_GATE_PAYMENT_SUBMITTED: 'kyc_gate_payment_submitted',
    // the deposit arm by card. `state` ∈ checkout|declined|abandoned|processing|arriving|failed|unknown|unavailable|loadFailed
    KYC_GATE_CARD_STATE: 'kyc_gate_card_state',
} as const

/**
 * Outcomes for DEFERRED_LINK_RESTORED — why a first-launch restore did or did
 * not recover context. Distinguishing the empty cases is the reason this event
 * exists: `clipboard_unavailable` (user declined the paste prompt, or the
 * plugin is missing) and `no_handoff` (organic install) are indistinguishable
 * without it, and only the first indicates a broken hand-off.
 */
export const DEFERRED_LINK_OUTCOMES = {
    RESTORED: 'restored',
    NO_HANDOFF: 'no_handoff',
    MARKER_MISSING: 'marker_missing',
    // An unmarked Play referrer carrying an ad campaign's utm tags: a store
    // link that skipped the website. Only the campaign is restored.
    UTM_REFERRER: 'utm_referrer',
    CLIPBOARD_UNAVAILABLE: 'clipboard_unavailable',
    // iOS first launch: a probable url is on the clipboard. launch does not read it (the read raises the paste
    // alert); the invite step's paste tap reads it and reports its own outcome with paste_tap: true.
    CLIPBOARD_URL_PRESENT: 'clipboard_url_present',
    // Android read the clipboard (the OS showed its paste notice) and found no
    // Peanut hand-off: the cost of the clipboard fallback on organic installs.
    CLIPBOARD_NOT_OURS: 'clipboard_not_ours',
    // The app read a Peanut hand-off and refused it: older than a day (both
    // platforms), or on Android without an issue time or from the future.
    // Counted apart so a hand-off that came too late does not read as an
    // organic install.
    CLIPBOARD_REJECTED: 'clipboard_rejected',
} as const

export type DeferredLinkOutcome = (typeof DEFERRED_LINK_OUTCOMES)[keyof typeof DEFERRED_LINK_OUTCOMES]

/**
 * Valid modal_type values for MODAL_SHOWN / MODAL_DISMISSED / MODAL_CTA_CLICKED events.
 */
export const MODAL_TYPES = {
    NOTIFICATIONS: 'notifications',
    EARLY_USER: 'early_user',
    POST_SIGNUP: 'post_signup',
    BALANCE_WARNING: 'balance_warning',
    INVITE: 'invite',
    MIGRATION_DOWNLOAD: 'migration_download',
    RE_CONSENT: 're_consent',
} as const

/**
 * Valid source values for REFERRAL_CTA_SHOWN / REFERRAL_CTA_CLICKED /
 * PROFILE_LINK_COPIED / INVITE_LINK_SHARED events.
 *
 * Referral events also carry a `link_type` property so PostHog can compare
 * which link shape converts: 'invite_code' (/invite?code=<u>, credits the
 * inviter at signup), 'profile' (peanut.me/<u>, credits via the guest-profile
 * door), 'payment_link' (a /pay or request link, credits the requester when a
 * guest pays through it), or 'none' (share carried no link, e.g. anti-dox card shares).
 */
export const REFERRAL_SOURCES = {
    FLOATING_BUTTON: 'floating_button',
    CAMPAIGN_MODAL: 'campaign_modal',
    INVITE_MODAL: 'invite_modal',
    SURPRISE_MOMENT: 'surprise_moment',
    PROFILE_HEADER: 'profile_header',
    PUBLIC_PROFILE_GUEST: 'public_profile_guest',
    BADGE_DETAIL: 'badge_detail',
    BADGE_UNLOCK: 'badge_unlock',
    QR_PAY_SUCCESS: 'qr_pay_success',
    // early-user announcement drawer's share button: invite_link_shared only,
    // no referral cta events.
    EARLY_USER_DRAWER: 'early_user_drawer',
    // the referral v3 invite prompt (TASK-25382, TASK-25297): invite_link_shared only. the wire value
    // predates its other triggers (a deposit, the third payment, a friend's step); do not rename
    FIRST_REWARD_PROMPT: 'first_reward_prompt',
    // Pre-existing wire value — the receipt used this as an inline literal
    // before it was registered here. Do not rename.
    TRANSACTION_RECEIPT: 'transaction_receipt',
    // the scanner's "my qr" drawer, which shows and shares the /pay/<username> link
    SCANNER_MY_QR: 'scanner_my_qr',
    // the request link's created screen
    REQUEST_LINK: 'request_link',
} as const

/**
 * valid `channel` values on every share event (captureShareEvent in
 * share-events.utils.ts), and on referral_cta_shown when the prompt shows a qr.
 * only what the code can know: the web and native share sheets never say
 * which app the user picked.
 */
export const SHARE_CHANNELS = {
    NATIVE_SHARE: 'native_share',
    COPY_LINK: 'copy_link',
    // a scan is never confirmed, so a shown qr rides on referral_cta_shown only
    // and never counts as invite_link_shared
    QR_SHOWN: 'qr_shown',
} as const

export type AnalyticsEvent = (typeof ANALYTICS_EVENTS)[keyof typeof ANALYTICS_EVENTS]
export type ShareChannel = (typeof SHARE_CHANNELS)[keyof typeof SHARE_CHANNELS]
export type ReferralSource = (typeof REFERRAL_SOURCES)[keyof typeof REFERRAL_SOURCES]
