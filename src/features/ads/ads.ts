import { isNativePlatform } from '@/lib/platform'
import { ADS_ENABLED } from '@/features/pro/config'

/**
 * AdMob integration for free-tier users. Pro users never see ads.
 *
 * LIVE production unit ids (AdMob app ca-app-pub-3504189886208482, matching
 * APPLICATION_ID in android/app/src/main/AndroidManifest.xml). The rewarded
 * unit "Diamond Rewards" is configured in AdMob with a 1-diamond reward,
 * mirroring REWARDED_AD_DIAMONDS in pro/config.ts.
 */
export const AD_BANNER_UNIT_ID = 'ca-app-pub-3504189886208482/2176374257'
export const AD_REWARDED_UNIT_ID = 'ca-app-pub-3504189886208482/3267265504'
export const AD_IS_TESTING = false

type AdMobModule = typeof import('@capacitor-community/admob')

let adMod: AdMobModule | null = null
let initialized = false
let bannerVisible = false
let heightListener: ((height: number) => void) | null = null

/**
 * Initialize the ad SDK and request consent. Safe to call multiple times.
 * `onHeight` reports the banner height (px) so the UI can reserve space; it is
 * called with 0 when the banner is hidden.
 */
export async function initAds(onHeight: (height: number) => void): Promise<void> {
  heightListener = onHeight
  if (!ADS_ENABLED || !isNativePlatform() || initialized) return
  initialized = true

  try {
    adMod = await import('@capacitor-community/admob')
    const { AdMob, BannerAdPluginEvents } = adMod

    await AdMob.initialize({ initializeForTesting: AD_IS_TESTING })

    // Privacy consent (UMP). Best-effort: never block the app on failure.
    try {
      const info = await AdMob.requestConsentInfo()
      if (
        info.isConsentFormAvailable &&
        info.status === adMod.AdmobConsentStatus.REQUIRED
      ) {
        await AdMob.showConsentForm()
      }
    } catch {
      // Consent flow unavailable; continue with non-personalized ads.
    }

    AdMob.addListener(BannerAdPluginEvents.SizeChanged, (size: { height: number }) => {
      heightListener?.(bannerVisible ? size.height : 0)
    })
  } catch (err) {
    console.error('[ads] init failed', err)
    initialized = false
  }
}

export async function showBanner(): Promise<void> {
  if (!ADS_ENABLED || !adMod || bannerVisible) return
  try {
    const { AdMob, BannerAdSize, BannerAdPosition } = adMod
    await AdMob.showBanner({
      adId: AD_BANNER_UNIT_ID,
      adSize: BannerAdSize.ADAPTIVE_BANNER,
      position: BannerAdPosition.BOTTOM_CENTER,
      margin: 0,
      isTesting: AD_IS_TESTING,
    })
    bannerVisible = true
  } catch (err) {
    console.error('[ads] showBanner failed', err)
  }
}

export async function hideBanner(): Promise<void> {
  if (!adMod || !bannerVisible) return
  try {
    await adMod.AdMob.removeBanner()
  } catch {
    // ignore
  } finally {
    bannerVisible = false
    heightListener?.(0)
  }
}

/**
 * Show a rewarded video ad (user-initiated, e.g. "Watch ad → +10 diamonds").
 * Resolves true when the reward was earned. On web/dev the ad is simulated so
 * the flow is testable in the browser.
 */
export async function showRewardedAd(): Promise<boolean> {
  if (!isNativePlatform()) {
    await new Promise((r) => setTimeout(r, 1500))
    return true
  }
  try {
    if (!adMod) adMod = await import('@capacitor-community/admob')
    const { AdMob } = adMod
    if (!initialized) {
      await AdMob.initialize({ initializeForTesting: AD_IS_TESTING })
      initialized = true
    }
    await AdMob.prepareRewardVideoAd({
      adId: AD_REWARDED_UNIT_ID,
      isTesting: AD_IS_TESTING,
    })
    const reward = await AdMob.showRewardVideoAd()
    return reward != null
  } catch (err) {
    console.error('[ads] rewarded ad failed', err)
    return false
  }
}
