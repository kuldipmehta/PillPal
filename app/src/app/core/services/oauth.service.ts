import { Injectable } from '@angular/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { GOOGLE_OAUTH_CLIENT_ID } from '../../../environments/google-oauth.config';
import { AppConfigService } from './app-config.service';

interface PendingGoogleOAuth {
  state: string;
  nonce: string;
  codeVerifier: string;
  codeChallengeMethod: 'S256' | 'plain';
  redirectUri: string;
  clientId: string;
  flow: 'code' | 'id_token';
  createdAt: number;
}

export interface GoogleOAuthCallbackResult {
  flow: 'code' | 'id_token';
  code?: string;
  codeVerifier?: string;
  idToken?: string;
  redirectUri: string;
  clientId: string;
  directProfile?: { email: string; fullName: string };
}

@Injectable({ providedIn: 'root' })
export class OAuthService {
  private readonly googleClientKey = 'pillpal_google_client_id';
  private readonly pendingKey = 'pillpal_oauth_pending';
  readonly mobileCustomRedirectUri = 'com.pillpal.familyapp://oauth/callback';

  constructor(private readonly cfg: AppConfigService) {}

  getGoogleClientId(): string {
    const stored = (localStorage.getItem(this.googleClientKey) || '').trim();
    return stored || GOOGLE_OAUTH_CLIENT_ID.trim();
  }

  saveGoogleClientId(clientId: string): string {
    const clean = (clientId || '').trim();
    if (clean) {
      localStorage.setItem(this.googleClientKey, clean);
    } else {
      localStorage.removeItem(this.googleClientKey);
    }
    return this.getGoogleClientId();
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

  registerNativeDeepLinkHandler(onUrl: (url: string) => void): void {
    if (!Capacitor.isNativePlatform()) return;
    void App.addListener('appUrlOpen', ({ url }) => {
      if (url && url.startsWith('com.pillpal.familyapp://')) {
        void Browser.close().catch(() => undefined);
        onUrl(url);
      }
    });
  }

  async startGoogleRedirect(): Promise<void> {
    const clientId = this.getGoogleClientId();
    if (!clientId) {
      throw new Error('Google OAuth Client ID is not configured yet.');
    }

    const redirectUri = this.getRedirectUri();
    const state = this.randomUrlSafe(24);
    const nonce = this.randomUrlSafe(24);
    const codeVerifier = this.randomUrlSafe(48);
    const { challenge, method } = await this.buildPkceChallenge(codeVerifier);

    // On Web without a connected PillPal backend server, request id_token directly so
    // standard Google Web Client IDs work without needing a browser-exposed client_secret.
    const useWebIdToken = !Capacitor.isNativePlatform() && this.cfg.isStandalone;
    const flow: 'code' | 'id_token' = useWebIdToken ? 'id_token' : 'code';

    const pending: PendingGoogleOAuth = {
      state,
      nonce,
      codeVerifier,
      codeChallengeMethod: method,
      redirectUri,
      clientId,
      flow,
      createdAt: Date.now(),
    };
    localStorage.setItem(this.pendingKey, JSON.stringify(pending));

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    });

    if (flow === 'id_token') {
      params.set('response_type', 'id_token');
      params.set('nonce', nonce);
    } else {
      params.set('response_type', 'code');
      params.set('code_challenge', challenge);
      params.set('code_challenge_method', method);
      params.set('access_type', 'online');
    }

    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
    if (Capacitor.isNativePlatform()) {
      await Browser.open({ url: authUrl, presentationStyle: 'popover' });
    } else {
      window.location.assign(authUrl);
    }
  }

  async consumeCallbackUrl(callbackUrl: string, useDirectMode: boolean): Promise<GoogleOAuthCallbackResult | null> {
    let parsed: URL;
    try {
      parsed = new URL(callbackUrl);
    } catch {
      return null;
    }

    const hashParams = new URLSearchParams((parsed.hash || '').replace(/^#/, ''));
    const errorParam = parsed.searchParams.get('error') || hashParams.get('error');
    const errorDesc = parsed.searchParams.get('error_description') || hashParams.get('error_description');
    const code = parsed.searchParams.get('code');
    const idToken = hashParams.get('id_token') || parsed.searchParams.get('id_token');
    const state = parsed.searchParams.get('state') || hashParams.get('state');

    if (!code && !idToken && !errorParam) return null;

    const rawPending = localStorage.getItem(this.pendingKey);
    localStorage.removeItem(this.pendingKey);
    if (!rawPending) {
      throw new Error(errorDesc || errorParam || 'Google sign-in session expired. Please try again.');
    }

    const pending = JSON.parse(rawPending) as PendingGoogleOAuth;
    if (errorParam) {
      throw new Error(errorDesc || `Google sign-in cancelled or denied (${errorParam}).`);
    }
    if (!state || state !== pending.state) {
      throw new Error('Google sign-in state mismatch. Please retry.');
    }

    if (idToken) {
      const claims = this.decodeJwtPayload(idToken);
      const email = ((claims['email'] as string) || '').trim().toLowerCase();
      const fullName = ((claims['name'] as string) || email).trim();
      return {
        flow: 'id_token',
        idToken,
        redirectUri: pending.redirectUri,
        clientId: pending.clientId,
        directProfile: email ? { email, fullName } : undefined,
      };
    }

    if (!code) {
      throw new Error('Google callback did not return an authorization code.');
    }

    const result: GoogleOAuthCallbackResult = {
      flow: 'code',
      code,
      codeVerifier: pending.codeVerifier,
      redirectUri: pending.redirectUri,
      clientId: pending.clientId,
    };

    if (useDirectMode) {
      result.directProfile = await this.exchangeDirectGooglePkce(code, pending.codeVerifier, pending.redirectUri, pending.clientId);
    }

    return result;
  }

  private async exchangeDirectGooglePkce(
    code: string,
    codeVerifier: string,
    redirectUri: string,
    clientId: string,
  ): Promise<{ email: string; fullName: string }> {
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: clientId,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    });

    const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const tokenJson = (await tokenResp.json()) as Record<string, string>;
    if (!tokenResp.ok) {
      const msg = tokenJson['error_description'] || tokenJson['error'] || 'Google token exchange failed.';
      if (msg.toLowerCase().includes('client_secret')) {
        throw new Error(
          'Google Web Client IDs require a backend client_secret for code exchange. Connect your PillPal API URL below or use an iOS/Desktop Google Client ID for direct phone login.',
        );
      }
      throw new Error(msg);
    }

    if (tokenJson['id_token']) {
      const claims = this.decodeJwtPayload(tokenJson['id_token']);
      const email = (claims['email'] || '') as string;
      const fullName = (claims['name'] || email) as string;
      if (email) return { email: email.toLowerCase(), fullName };
    }

    if (tokenJson['access_token']) {
      const uResp = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokenJson['access_token']}` },
      });
      if (uResp.ok) {
        const u = (await uResp.json()) as Record<string, string>;
        const email = u['email'] || '';
        const fullName = u['name'] || email;
        if (email) return { email: email.toLowerCase(), fullName };
      }
    }

    throw new Error('Could not read Google account email.');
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
