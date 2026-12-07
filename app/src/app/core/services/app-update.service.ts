import { Injectable } from '@angular/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { BehaviorSubject } from 'rxjs';
import { AppConfigService } from './app-config.service';

export interface OtaUpdateReady {
  version: string;
  bundleId: string;
}

export interface ApkUpdateAvailable {
  versionCode: number;
  versionName: string;
  apkUrl: string;
}

export interface AppRuntimeInfo {
  appName: string;
  packageId: string;
  platform: 'android' | 'ios' | 'web' | string;
  appVersion: string;
  buildCode: string;
  webBundleVersion: string;
  apiBaseUrl: string;
  latestReleaseVersion: string;
  latestReleaseCode: number | null;
  androidApkUrl: string;
  otaManifestUrl: string;
  minSupportedVersion: string;
}

interface RemoteOtaManifest {
  version?: string;
  url?: string;
}

interface RemoteAppVersionResponse {
  app_name?: string;
  package_id?: string;
  min_supported_version?: string;
  latest_android_version_code?: number;
  latest_android_version_name?: string;
  android_apk_url?: string;
  ota_version_url?: string;
}

const DEFAULT_OTA_VERSION_URL = 'https://web-production-5430aa28.up.railway.app/ota/version.json';

@Injectable({ providedIn: 'root' })
export class AppUpdateService {
  readonly otaReady$ = new BehaviorSubject<OtaUpdateReady | null>(null);
  readonly apkUpdate$ = new BehaviorSubject<ApkUpdateAvailable | null>(null);

  private initialized = false;
  private lastCheckAt = 0;
  private checking = false;

  constructor(private readonly cfg: AppConfigService) {}

  async initialize(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

    if (!Capacitor.isNativePlatform()) {
      return;
    }

    // Must notify CapacitorUpdater on every native launch so it never rolls back a healthy bundle.
    try {
      await CapacitorUpdater.notifyAppReady();
    } catch {
      /* ignore */
    }

    void App.addListener('appStateChange', ({ isActive }) => {
      if (isActive && Date.now() - this.lastCheckAt > 5 * 60 * 1000) {
        void this.checkForUpdates();
      }
    });

    await this.checkForUpdates();
  }

  async checkForUpdates(force = false): Promise<'ota_ready' | 'apk_ready' | 'up_to_date' | 'web'> {
    if (!Capacitor.isNativePlatform()) {
      return 'web';
    }
    if (this.checking && !force) {
      return this.otaReady$.value ? 'ota_ready' : this.apkUpdate$.value ? 'apk_ready' : 'up_to_date';
    }
    this.checking = true;
    this.lastCheckAt = Date.now();

    try {
      let otaManifestUrl = DEFAULT_OTA_VERSION_URL;

      // 1) Check backend for native Android APK updates + OTA manifest URL
      const apiUrl = this.cfg.endpoint('/api/v1/app/version');
      if (apiUrl.startsWith('http')) {
        try {
          const resp = await fetch(apiUrl, { cache: 'no-store' });
          if (resp.ok) {
            const data = (await resp.json()) as RemoteAppVersionResponse;
            if (data.ota_version_url) {
              otaManifestUrl = data.ota_version_url;
            }
            if (
              Capacitor.getPlatform() === 'android' &&
              data.latest_android_version_code &&
              data.android_apk_url
            ) {
              const info = await App.getInfo().catch(() => null);
              const installedCode = Number(info?.build || '1');
              if (!Number.isNaN(installedCode) && data.latest_android_version_code > installedCode) {
                this.apkUpdate$.next({
                  versionCode: data.latest_android_version_code,
                  versionName: data.latest_android_version_name || `1.0.${data.latest_android_version_code}`,
                  apkUrl: data.android_apk_url,
                });
              }
            }
          }
        } catch {
          /* ignore network errors when offline */
        }
      }

      // 2) Check self-hosted OTA web bundle update (applies UI/HTML/TS/translation updates without Play Store)
      await this.checkOtaWebBundle(otaManifestUrl);
      if (this.otaReady$.value) return 'ota_ready';
      if (this.apkUpdate$.value) return 'apk_ready';
      return 'up_to_date';
    } finally {
      this.checking = false;
    }
  }

  async getAboutAppInfo(): Promise<AppRuntimeInfo> {
    const platform = Capacitor.getPlatform();
    const isNative = Capacitor.isNativePlatform();
    const nativeInfo = isNative ? await App.getInfo().catch(() => null) : null;
    const otaCur = isNative ? await CapacitorUpdater.current().catch(() => null) : null;
    const localUiVer = this.runningUiVersion();
    const webBundleVersion = (otaCur?.bundle?.version && otaCur.bundle.version !== 'builtin'
      ? otaCur.bundle.version
      : localUiVer) || 'Embedded Web Bundle';

    let latestReleaseVersion = nativeInfo?.version || 'Web Live';
    let latestReleaseCode: number | null = nativeInfo?.build ? Number(nativeInfo.build) || null : null;
    let androidApkUrl = 'https://github.com/kuldipmehta/PillPal/releases/tag/mobile-latest';
    let otaManifestUrl = DEFAULT_OTA_VERSION_URL;
    let minSupportedVersion = '1.0.0';

    const apiUrl = this.cfg.endpoint('/api/v1/app/version');
    if (!this.cfg.isStandalone && apiUrl.startsWith('http')) {
      try {
        const resp = await fetch(apiUrl, { cache: 'no-store' });
        if (resp.ok) {
          const data = (await resp.json()) as RemoteAppVersionResponse;
          if (data.latest_android_version_name) latestReleaseVersion = data.latest_android_version_name;
          if (data.latest_android_version_code) latestReleaseCode = data.latest_android_version_code;
          if (data.android_apk_url) androidApkUrl = data.android_apk_url;
          if (data.ota_version_url) otaManifestUrl = data.ota_version_url;
          if (data.min_supported_version) minSupportedVersion = data.min_supported_version;
        }
      } catch {
        /* ignore offline fallback */
      }
    }

    return {
      appName: nativeInfo?.name || 'PillPal',
      packageId: nativeInfo?.id || 'com.pillpal.familyapp',
      platform,
      appVersion: nativeInfo?.version || 'Web Live (PWA)',
      buildCode: nativeInfo?.build || 'web',
      webBundleVersion,
      apiBaseUrl: this.cfg.isStandalone ? 'Standalone Offline Mode' : (this.cfg.apiBaseUrl || window.location.origin),
      latestReleaseVersion,
      latestReleaseCode,
      androidApkUrl,
      otaManifestUrl,
      minSupportedVersion,
    };
  }

  async applyOtaUpdateNow(): Promise<void> {
    const pending = this.otaReady$.value;
    if (!pending) return;
    try {
      await CapacitorUpdater.set({ id: pending.bundleId });
    } catch {
      this.otaReady$.next(null);
    }
  }

  async openApkDownload(): Promise<void> {
    const apk = this.apkUpdate$.value;
    if (!apk) return;
    try {
      await Browser.open({ url: apk.apkUrl });
    } catch {
      window.open(apk.apkUrl, '_blank');
    }
  }

  dismissOtaBanner(): void {
    this.otaReady$.next(null);
  }

  dismissApkBanner(): void {
    this.apkUpdate$.next(null);
  }

  private runningUiVersion(): string {
    if (typeof document === 'undefined') return '';
    const mainSrc = document.querySelector('script[src*="main-"]')?.getAttribute('src') || '';
    const styleHref = document.querySelector('link[rel="stylesheet"][href*="styles-"]')?.getAttribute('href') || '';
    const mainFile = mainSrc.split('/').pop() || '';
    const styleFile = styleHref.split('/').pop() || '';
    return mainFile && styleFile ? `${mainFile}-${styleFile}` : '';
  }

  private async checkOtaWebBundle(manifestUrl: string): Promise<void> {
    try {
      const resp = await fetch(`${manifestUrl}?t=${Date.now()}`, { cache: 'no-store' });
      if (!resp.ok) return;
      const manifest = (await resp.json()) as RemoteOtaManifest;
      const remoteVer = (manifest.version || '').trim();
      const bundleUrl = (manifest.url || '').trim();
      if (!remoteVer || !bundleUrl) return;

      const localUiVer = this.runningUiVersion();
      const cur = await CapacitorUpdater.current().catch(() => null);
      const currentBundleVer = cur?.bundle?.version || '';

      if (remoteVer === localUiVer || remoteVer === currentBundleVer) {
        return;
      }

      if (this.otaReady$.value?.version === remoteVer) {
        return;
      }

      // Download quietly in background; set as next bundle so next app launch also gets it automatically.
      const downloaded = await CapacitorUpdater.download({
        url: bundleUrl,
        version: remoteVer,
      });
      await CapacitorUpdater.next({ id: downloaded.id });
      this.otaReady$.next({ version: remoteVer, bundleId: downloaded.id });
    } catch {
      /* ignore when offline or before first OTA publish */
    }
  }
}
