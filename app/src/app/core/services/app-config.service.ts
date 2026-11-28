import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { DEFAULT_API_BASE_URL } from '../../../environments/google-oauth.config';

@Injectable({ providedIn: 'root' })
export class AppConfigService {
  private readonly urlKey = 'pillpal_api_base_url';
  private readonly standaloneKey = 'pillpal_standalone_mode';

  get apiBaseUrl(): string {
    const raw = (localStorage.getItem(this.urlKey) || DEFAULT_API_BASE_URL || '').trim();
    return raw.replace(/\/+$/, '');
  }

  set apiBaseUrl(url: string) {
    const clean = (url || '').trim().replace(/\/+$/, '');
    if (clean) {
      localStorage.setItem(this.urlKey, clean);
    } else {
      localStorage.removeItem(this.urlKey);
    }
  }

  get isStandalone(): boolean {
    const stored = localStorage.getItem(this.standaloneKey);
    if (stored !== null) return stored === 'true';
    if (this.apiBaseUrl) return false;
    // Default to standalone offline mode unless running via the local dev server (:4200)
    const isDevProxy = typeof window !== 'undefined' && window.location.port === '4200';
    return Capacitor.isNativePlatform() || !isDevProxy;
  }

  setStandalone(enabled: boolean): void {
    localStorage.setItem(this.standaloneKey, String(enabled));
  }

  endpoint(path: string): string {
    return `${this.apiBaseUrl}${path}`;
  }
}
