'use client'

import { useAboutHelpPreload } from '@/hooks/useAboutHelpPreload'
import { Button } from '@/components/0_Bruddle/Button'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { useAuth } from '@/context/authContext'
import NavHeader from '../Global/NavHeader'
import ProfileHeader from './components/ProfileHeader'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import ProfileMenuItem from './components/ProfileMenuItem'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { LOCALE_LABELS } from '@/i18n/app/config'
import { useAppLocale } from '@/i18n/app/locale-context'
import { isProviderVerified } from '@/features/kyc-features/providerVerified'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useSafeBack } from '@/hooks/useSafeBack'
import { VERIFICATION_HREF } from '@/features/verification/verificationRoutes'
import { PARTNERS_HREF } from '@/features/partners/partners.routes'
import STAR_STRAIGHT_ICON from '@/assets/icons/starStraight.svg'
import Image from 'next/image'
import { useQueryState } from 'nuqs'
import { AVATAR_PICKER_PARAM, avatarPickerParser } from '@/components/Avatar/avatar.consts'
import { useOtaUpdate } from '@/context/OtaUpdateContext'
import { useRewardsV3Screen } from '@/features/rewards/v3/useRewardsV3Screen'
import dynamic from 'next/dynamic'
import { AdMeasurementSetting } from '@/components/Settings/AdMeasurementSetting'

const AvatarPicker = dynamic(() => import('@/components/Avatar/AvatarPicker').then((m) => m.AvatarPicker), {
    ssr: false,
})
const InviteFriendsModal = dynamic(() => import('../Global/InviteFriendsModal'), { ssr: false })
const OtaUpdateModal = dynamic(() => import('./components/OtaUpdateModal'), { ssr: false })
const StoreUpdateModal = dynamic(() => import('./components/StoreUpdateModal'), { ssr: false })

export const Profile = () => {
    useAboutHelpPreload()
    const { logoutUser, isLoggingOut, user } = useAuth()
    const [isInviteFriendsModalOpen, setIsInviteFriendsModalOpen] = useState(false)
    const [isInviteFriendsModalMounted, setIsInviteFriendsModalMounted] = useState(false)
    const openInviteFriendsModal = () => {
        setIsInviteFriendsModalMounted(true)
        setIsInviteFriendsModalOpen(true)
    }
    // URL state so the badge-earned toast can deep-link straight into the picker
    const [avatarPickerOpen, setAvatarPickerOpen] = useQueryState(AVATAR_PICKER_PARAM, avatarPickerParser)
    // Once mounted, keep the picker alive while its drawer is closed. Its save
    // queue lives in component refs; unmounting here could let an older write
    // race a newer pick after a close/reopen sequence.
    const [avatarPickerMounted, setAvatarPickerMounted] = useState(false)
    useEffect(() => {
        if (avatarPickerOpen) setAvatarPickerMounted(true)
    }, [avatarPickerOpen])
    const router = useRouter()
    const onBack = useSafeBack('/home')
    // The check mark beside the user's own name is per provider (TASK-25133, spec 3 rule 7): on once one
    // provider account works or the card is available. The public profile keeps "ID verified" (spec 9.6).
    const { capabilities } = useCapabilities()
    const isProviderVerifiedUser = isProviderVerified(capabilities.features)
    const t = useAppTranslations('profile')
    const tVerification = useAppTranslations('verification.screen')
    const { locale } = useAppLocale()
    const { pendingBundle, storeUpdateRequired } = useOtaUpdate()
    // /rewards shows the legacy points screen until the v3 screen is on, so the row keeps its old name until then
    const showRewardsV3 = useRewardsV3Screen()
    const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false)
    const [isUpdateModalMounted, setIsUpdateModalMounted] = useState(false)
    const [isStoreUpdateModalOpen, setIsStoreUpdateModalOpen] = useState(false)
    const [isStoreUpdateModalMounted, setIsStoreUpdateModalMounted] = useState(false)
    // A staged OTA bundle wins over the store hint: it is already on the device,
    // and the gate only ever stages one this binary can run. Store updates get
    // their own modal — offering a restart for one would reload the same JS.
    const onUpdateTap = () => {
        if (pendingBundle) {
            setIsUpdateModalMounted(true)
            setIsUpdateModalOpen(true)
        } else {
            setIsStoreUpdateModalMounted(true)
            setIsStoreUpdateModalOpen(true)
        }
    }

    const logout = async () => {
        await logoutUser()
    }
    const logoutAllDevices = async () => {
        await logoutUser({ allDevices: true })
    }

    const username = user?.user.username || 'anonymous'
    // Full name or nothing: the share pill below already spells out
    // peanut.me/<username>, so falling back to the username here only printed
    // the handle twice. Empty name → ProfileHeader drops the row entirely.
    // Still respects the showFullName preference — opting out means there is
    // no name to show.
    const displayName = user?.user.showFullName && user?.user.fullName ? user.user.fullName : ''

    return (
        <div className="h-full w-full bg-background-page">
            <NavHeader hideLabel onPrev={onBack} />
            <div className="space-y-8">
                {/* the share pill is the profile's one share affordance — the
                    copy-username icon it used to lean on was removed
                    (TASK-22121 #24), so suppressing the pill here left the
                    page with no way to share at all */}
                <ProfileHeader
                    name={displayName}
                    username={username}
                    isVerified={isProviderVerifiedUser}
                    onChangeAvatar={() => setAvatarPickerOpen(true)}
                />
                {avatarPickerMounted && <AvatarPicker open={avatarPickerOpen} onOpenChange={setAvatarPickerOpen} />}
                <div className="space-y-4">
                    <ListGroup>
                        <ProfileMenuItem
                            icon="smile"
                            label={t('menu.inviteFriends')}
                            onClick={openInviteFriendsModal}
                        />
                        {/* points keep their own row below until the v3 rewards screen moves them to /badges (B-7) */}
                        <ProfileMenuItem
                            icon="achievements"
                            label={showRewardsV3 ? t('menu.badgesAndPoints') : t('menu.badges')}
                            href="/badges"
                        />
                        {/* the star marks rewards here and points on badges & points: konrad's open call, kept on both */}
                        <ProfileMenuItem
                            icon={<Image src={STAR_STRAIGHT_ICON} alt={t('menu.starAlt')} width={20} height={20} />}
                            label={showRewardsV3 ? t('menu.rewards') : t('menu.points')}
                            href="/rewards"
                        />
                    </ListGroup>

                    {/* Verification is the one entry for where the ID check and each payment method stand (TASK-25133) */}
                    <ListGroup>
                        <ProfileMenuItem icon="badge" label={tVerification('title')} href={VERIFICATION_HREF} />
                        <ProfileMenuItem icon="file-text" label={t('menu.statements')} href="/profile/statements" />
                        <ProfileMenuItem
                            icon="exchange"
                            label={t('menu.exchangeRatesAndFees')}
                            href="/profile/exchange-rate"
                            iconClassName="size-4"
                        />
                        <ProfileMenuItem icon="shield" label={t('menu.partners')} href={PARTNERS_HREF} />
                    </ListGroup>

                    <ListGroup>
                        <ProfileMenuItem
                            icon="globe"
                            label={t('language')}
                            endText={LOCALE_LABELS[locale]}
                            href="/settings/language"
                        />
                        <ProfileMenuItem icon="bell" label={t('menu.notifications')} href="/settings/notifications" />
                        <ProfileMenuItem
                            icon="upload-cloud"
                            label={t('menu.backup')}
                            href="/profile/backup"
                            onClick={() => router.push('/profile/backup')}
                        />
                    </ListGroup>

                    <ListGroup>
                        {/* help center is web-only content — DocsLink localizes
                            the path and opens the in-app browser in Capacitor */}
                        <ProfileMenuItem icon="question-mark" label={t('menu.help')} href="/en/help" isDocsLink />
                        <ProfileMenuItem icon="info" label={t('menu.about')} href="/profile/about" />
                        {(pendingBundle || storeUpdateRequired) && (
                            <ProfileMenuItem icon="download" label={t('menu.updateAvailable')} onClick={onUpdateTap} />
                        )}
                        {/* Enable with Account Management project. */}
                        {/* <ProfileMenuItem
                            icon="bank"
                            label="Bank accounts"
                            href="/profile/bank-accounts"
                            comingSoon
                        /> */}
                    </ListGroup>

                    {/* Last before log out: the switch answers late, and nothing else moves when it appears */}
                    <AdMeasurementSetting />

                    {/* Log out (this device), then the rarer everywhere switch */}
                    <div className="flex w-full flex-col items-center gap-6 pb-2">
                        <Button
                            loading={isLoggingOut}
                            disabled={isLoggingOut}
                            variant="secondary"
                            className="w-full"
                            onClick={logout}
                            icon="logout"
                        >
                            <span>{t('logOut')}</span>
                        </Button>
                        <LinkButton onClick={logoutAllDevices} disabled={isLoggingOut}>
                            {t('logOutAllDevices')}
                        </LinkButton>
                    </div>
                </div>
            </div>

            {/* Load on first use, then retain the controlled root so visible=false
                can run the modal's close transition before the page unmounts. */}
            {isInviteFriendsModalMounted && (
                <InviteFriendsModal
                    visible={isInviteFriendsModalOpen}
                    onClose={() => setIsInviteFriendsModalOpen(false)}
                    username={user?.user.username ?? ''}
                    source="profile"
                />
            )}
            {isUpdateModalMounted && (
                <OtaUpdateModal visible={isUpdateModalOpen} onClose={() => setIsUpdateModalOpen(false)} />
            )}
            {isStoreUpdateModalMounted && (
                <StoreUpdateModal
                    visible={isStoreUpdateModalOpen && storeUpdateRequired}
                    onClose={() => setIsStoreUpdateModalOpen(false)}
                />
            )}
        </div>
    )
}
