import { Injectable } from '@angular/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { AppConfigService } from './app-config.service';

export type SsoProvider = 'google' | 'microsoft' | 'apple';

export interface OAuthClientConfig {
  googleClientId: string;
  microsoftClientId: string;
  appleClientId: string;
}

interface PendingOAuthRequest {
  provider: SsoProvider;
  state: string;
  codeVerifier: string;
  codeChallengeMethod: 'S256' | 'plain';
  redirectUri: string;
  clientId: string;
  createdAt: number;
}

export interface LiveOAuthResult {
  provider: SsoProvider;
  code: string;
  codeVerifier: string;
  redirectUri: string;
  clientId: string;
  directProfile?: { email: string; fullName: string };
}

@Injectable({ providedIn: 'root' })
export class OAuthService {
  private readonly clientsKey = 'pillpal_oauth_clients';
  private readonly pendingKey = 'pillpal_oauth_pending';
  readonly mobileCustomRedirectUri = 'com.pillpal.familyapp://oauth/callback';

  constructor(private readonly cfg: AppConfigService) {}

  getClientConfig(): OAuthClientConfig {
    try {
      const raw = localStorage.getItem(this.clientsKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<OAuthClientConfig>;
        return {
          googleClientId: (parsed.googleClientId || '').trim(),
          microsoftClientId: (parsed.microsoftClientId || '').trim(),
          appleClientId: (parsed.appleClientId || '').trim(),
        };
      }
    } catch {
      // ignore corrupted storage
    }
    return { googleClientId: '', microsoftClientId: '', appleClientId: '' };
  }

  saveClientConfig(next: Partial<OAuthClientConfig>): OAuthClientConfig {
    const merged: OAuthClientConfig = {
      ...this.getClientConfig(),
      ...next,
    };
    const clean: OAuthClientConfig = {
      googleClientId: merged.googleClientId.trim(),
      microsoftClientId: merged.microsoftClientId.trim(),
      appleClientId: merged.appleClientId.trim(),
    };
    localStorage.setItem(this.clientsKey, JSON.stringify(clean));
    return clean;
  }

  getClientId(provider: SsoProvider): string {
    const cfg = this.getClientConfig();
    if (provider === 'google') return cfg.googleClientId;
    if (provider === 'microsoft') return cfg.microsoftClientId;
    return cfg.appleClientId;
  }

  getRedirectUri(): string {
    if (Capacitor.isNativePlatform()) {
      if (!this.cfg.isStandalone && this.cfg.apiBaseUrl) {
        return `${this.cfg.apiBaseUrl}/api/v1/auth/sso/mobile-bounce`;
      }
      return this.mobileCustomRedirectUri;
    }
    return typeof window !== 'undefined' ? `${window.location.origin}/` : 'http://localhost:4200/';
  }

  hasPendingAuth(): boolean {
    return !!localStorage.getItem(this.pendingKey);
  }

  registerNativeDeepLinkHandler(onUrl: (url: string) => void): void {
    if (!Capacitor.isNativePlatform()) return;
    void App.addListener('appUrlOpen', ({ url }) => {
      if (url && url.startsWith('com.pillpal.familyapp://')) {
        void Browser.close().catch(() => undefined);
        onUrl(url);
      }
    });
  }

  async startLiveRedirect(provider: SsoProvider): Promise<void> {
    const clientId = this.getClientId(provider);
    if (!clientId) {
      throw new Error(`${provider} Client ID is not configured yet.`);
    }

    const redirectUri = this.getRedirectUri();
    const state = this.randomUrlSafe(24);
    const codeVerifier = this.randomUrlSafe(48);
    const { challenge, method } = await this.buildPkceChallenge(codeVerifier);

    const pending: PendingOAuthRequest = {
      provider,
      state,
      codeVerifier,
      codeChallengeMethod: method,
      redirectUri,
      clientId,
      createdAt: Date.now(),
    };
    localStorage.setItem(this.pendingKey, JSON.stringify(pending));

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      state,
    });

    let baseAuthUrl = '';
    if (provider === 'google') {
      baseAuthUrl = 'https://accounts.google.com/o/oauth2/v2/auth';
      params.set('scope', 'openid email profile');
      params.set('code_challenge', challenge);
      params.set('code_challenge_method', method);
      params.set('prompt', 'select_account consent');
      params.set('access_type', 'online');
    } else if (provider === 'microsoft') {
      baseAuthUrl = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize';
      params.set('scope', 'openid profile email User.Read');
      params.set('code_challenge', challenge);
      params.set('code_challenge_method', method);
      params.set('prompt', 'select_account');
    } else {
      baseAuthUrl = 'https://appleid.apple.com/auth/authorize';
      params.set('scope', 'name email');
      params.set('response_mode', 'query');
    }

    const authUrl = `${baseAuthUrl}?${params.toString()}`;
    if (Capacitor.isNativePlatform()) {
      await Browser.open({ url: authUrl, presentationStyle: 'popover' });
    } else {
      window.location.assign(authUrl);
    }
  }

  async consumeCallbackUrl(callbackUrl: string, useDirectPkce: boolean): Promise<LiveOAuthResult | null> {
    let parsed: URL;
    try {
      parsed = new URL(callbackUrl);
    } catch {
      return null;
    }

    const errorParam = parsed.searchParams.get('error');
    const errorDesc = parsed.searchParams.get('error_description');
    const code = parsed.searchParams.get('code');
    const state = parsed.searchParams.get('state');

    if (!code && !errorParam) return null;

    const rawPending = localStorage.getItem(this.pendingKey);
    localStorage.removeItem(this.pendingKey);
    if (!rawPending) {
      throw new Error(errorDesc || errorParam || 'OAuth session expired. Please try signing in again.');
    }

    const pending = JSON.parse(rawPending) as PendingOAuthRequest;
    if (errorParam) {
      throw new Error(errorDesc || `Sign-in cancelled or denied (${errorParam}).`);
    }
    if (!state || state !== pending.state || !code) {
      throw new Error('OAuth state mismatch. Please retry sign-in.');
    }

    const result: LiveOAuthResult = {
      provider: pending.provider,
      code,
      codeVerifier: pending.codeVerifier,
      redirectUri: pending.redirectUri,
      clientId: pending.clientId,
    };

    if (useDirectPkce) {
      result.directProfile = await this.exchangeDirectPkce(result);
    }

    return result;
  }

  private async exchangeDirectPkce(req: LiveOAuthResult): Promise<{ email: string; fullName: string }> {
    if (req.provider === 'apple') {
      throw new Error('Sign in with Apple requires connecting your PillPal backend URL in Connection Settings.');
    }

    const tokenEndpoint =
      req.provider === 'google'
        ? 'https://oauth2.googleapis.com/token'
        : 'https://login.microsoftonline.com/common/oauth2/v2.0/token';

    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code: req.code,
      client_id: req.clientId,
      redirect_uri: req.redirectUri,
      code_verifier: req.codeVerifier,
    });
    if (req.provider === 'microsoft') {
      body.set('scope', 'openid profile email User.Read');
    }

    const tokenResp = await fetch(tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const tokenJson = (await tokenResp.json()) as Record<string, string>;
    if (!tokenResp.ok) {
      const msg = tokenJson['error_description'] || tokenJson['error'] || `${req.provider} token exchange failed.`;
      if (msg.toLowerCase().includes('client_secret')) {
        throw new Error(
          'Google Web Client IDs require client_secret on a backend server. Connect your PillPal API URL below OR use an Android/iOS/Desktop Google Client ID for direct phone login.',
        );
      }
      throw new Error(msg);
    }

    if (tokenJson['id_token']) {
      const claims = this.decodeJwtPayload(tokenJson['id_token']);
      const email = (claims['email'] || claims['preferred_username'] || '') as string;
      const fullName = (claims['name'] || email) as string;
      if (email) {
        return { email: email.toLowerCase(), fullName };
      }
    }

    if (tokenJson['access_token']) {
      const userinfoUrl =
        req.provider === 'google'
          ? 'https://openidconnect.googleapis.com/v1/userinfo'
          : 'https://graph.microsoft.com/oidc/userinfo';
      const uResp = await fetch(userinfoUrl, {
        headers: { Authorization: `Bearer ${tokenJson['access_token']}` },
      });
      if (uResp.ok) {
        const u = (await uResp.json()) as Record<string, string>;
        const email = u['email'] || u['preferred_username'] || '';
        const fullName = u['name'] || email;
        if (email) return { email: email.toLowerCase(), fullName };
      }
    }

    throw new Error(`Could not read email profile from ${req.provider}.`);
  }

  private decodeJwtPayload(jwt: string): Record<string, unknown> {
    const parts = jwt.split('.');
    if (parts.length < 2) return {};
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    return JSON.parse(atob(padded)) as Record<string, unknown>;
  }

  private randomUrlSafe(byteCount: number): string {
    const bytes = new Uint8Array(byteCount);
    crypto.getRandomValues(bytes);
    return btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  }

  private async buildPkceChallenge(verifier: string): Promise<{ challenge: string; method: 'S256' | 'plain' }> {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const data = new TextEncoder().encode(verifier);
      const digest = await crypto.subtle.digest('SHA-256', data);
      const bytes = new Uint8Array(digest);
      const challenge = btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
      return { challenge, method: 'S256' };
    }
    return { challenge: verifier, method: 'plain' };
  }
}
