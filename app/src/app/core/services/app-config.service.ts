import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';

@Injectable({ providedIn: 'root' })
export class AppConfigService {
  private readonly urlKey = 'pillpal_api_base_url';
  private readonly standaloneKey = 'pillpal_standalone_mode';

  get apiBaseUrl(): string {
    return (localStorage.getItem(this.urlKey) || '').trim().replace(/\/+$/, '');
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
    // Default to standalone on native mobile if no server URL is configured
    return Capacitor.isNativePlatform() && !this.apiBaseUrl;
  }

  setStandalone(enabled: boolean): void {
    localStorage.setItem(this.standaloneKey, String(enabled));
  }

  endpoint(path: string): string {
    return `${this.apiBaseUrl}${path}`;
  }
}
