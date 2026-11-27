import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { AppConfigService } from './app-config.service';
import { StandaloneStoreService } from './standalone-store.service';

export interface UserDto {
  id: string;
  email: string;
  full_name: string;
  auth_provider: string;
  preferred_language: string;
  timezone: string;
}

export interface PersonDto {
  id: string;
  owner_user_id: string;
  display_name: string;
  timezone: string;
  preferred_language: string;
  voice_reminders_enabled: boolean;
  senior_mode: boolean;
  your_role: string;
  consent_active: boolean;
}

export interface CareCircleMemberDto {
  id: string;
  user_id: string;
  email: string;
  full_name: string;
  role: 'patient' | 'caregiver' | 'viewer';
  relationship_label: string;
  consent_active: boolean;
}

export interface AuditLogDto {
  id: string;
  entity_type: string;
  entity_id: string;
  action: string;
  created_at: string;
}

@Injectable({ providedIn: 'root' })
export class Module1ApiService {
  constructor(
    private readonly http: HttpClient,
    private readonly cfg: AppConfigService,
    private readonly store: StandaloneStoreService,
  ) {}

  private headers(token: string | null): HttpHeaders {
    return token ? new HttpHeaders({ Authorization: `Bearer ${token}` }) : new HttpHeaders();
  }

  async register(payload: { email: string; full_name: string; password: string; preferred_language: string; timezone: string }) {
    if (this.cfg.isStandalone) return this.store.register(payload);
    return firstValueFrom(
      this.http.post<{ access_token: string; user: UserDto }>(this.cfg.endpoint('/api/v1/auth/register'), payload),
    );
  }

  async login(payload: { email: string; password: string }) {
    if (this.cfg.isStandalone) return this.store.login(payload);
    return firstValueFrom(
      this.http.post<{ access_token: string; user: UserDto }>(this.cfg.endpoint('/api/v1/auth/login'), payload),
    );
  }

  async getSsoConfig() {
    if (this.cfg.isStandalone) {
      return { google_client_id: '', microsoft_client_id: '', apple_client_id: '', dev_simulation_enabled: true };
    }
    return firstValueFrom(
      this.http.get<{
        google_client_id: string;
        microsoft_client_id: string;
        apple_client_id: string;
        dev_simulation_enabled: boolean;
      }>(this.cfg.endpoint('/api/v1/auth/sso/config')),
    );
  }

  async ssoLogin(
    provider: 'google' | 'microsoft' | 'apple',
    payload: {
      email?: string;
      full_name?: string;
      id_token?: string;
      code?: string;
      code_verifier?: string;
      redirect_uri?: string;
      client_id?: string;
      preferred_language: string;
      timezone: string;
    },
  ) {
    if (this.cfg.isStandalone) return this.store.ssoLogin(provider, payload);
    return firstValueFrom(
      this.http.post<{ access_token: string; user: UserDto }>(this.cfg.endpoint(`/api/v1/auth/sso/${provider}`), payload),
    );
  }

  async forgotPassword(email: string) {
    if (this.cfg.isStandalone) {
      return { message: `Offline mode active: password reset applies only when connected to a PillPal server.` };
    }
    return firstValueFrom(
      this.http.post<{ message: string }>(this.cfg.endpoint('/api/v1/auth/forgot-password'), { email }),
    );
  }

  async me(token: string) {
    if (this.cfg.isStandalone || token.startsWith('local_')) return this.store.me(token);
    return firstValueFrom(this.http.get<UserDto>(this.cfg.endpoint('/api/v1/auth/me'), { headers: this.headers(token) }));
  }

  async deleteAccount(token: string) {
    if (this.cfg.isStandalone || token.startsWith('local_')) {
      this.store.deleteAccount(token);
      return;
    }
    return firstValueFrom(
      this.http.delete<void>(this.cfg.endpoint('/api/v1/auth/account'), { headers: this.headers(token) }),
    );
  }

  async listPersons(token: string) {
    if (this.cfg.isStandalone || token.startsWith('local_')) return this.store.listPersons(token);
    return firstValueFrom(
      this.http.get<PersonDto[]>(this.cfg.endpoint('/api/v1/persons'), { headers: this.headers(token) }),
    );
  }

  async createPerson(token: string, payload: { display_name: string; timezone: string; preferred_language: string; senior_mode: boolean }) {
    if (this.cfg.isStandalone || token.startsWith('local_')) return this.store.createPerson(token, payload);
    return firstValueFrom(
      this.http.post<PersonDto>(this.cfg.endpoint('/api/v1/persons'), payload, { headers: this.headers(token) }),
    );
  }

  async updatePerson(token: string, personId: string, payload: Partial<PersonDto>) {
    if (this.cfg.isStandalone || token.startsWith('local_')) return this.store.updatePerson(personId, payload);
    return firstValueFrom(
      this.http.patch<PersonDto>(this.cfg.endpoint(`/api/v1/persons/${personId}`), payload, { headers: this.headers(token) }),
    );
  }

  async listMembers(token: string, personId: string) {
    if (this.cfg.isStandalone || token.startsWith('local_')) return this.store.listMembers(personId);
    return firstValueFrom(
      this.http.get<CareCircleMemberDto[]>(this.cfg.endpoint(`/api/v1/persons/${personId}/members`), { headers: this.headers(token) }),
    );
  }

  async inviteMember(token: string, personId: string, email: string, role: 'caregiver' | 'viewer', relationship_label: string) {
    if (this.cfg.isStandalone || token.startsWith('local_')) {
      return this.store.inviteMember(personId, email, role, relationship_label);
    }
    return firstValueFrom(
      this.http.post<CareCircleMemberDto>(
        this.cfg.endpoint(`/api/v1/persons/${personId}/members`),
        { email, role, relationship_label },
        { headers: this.headers(token) },
      ),
    );
  }

  async grantConsent(token: string, personId: string, grantee_user_id: string) {
    if (this.cfg.isStandalone || token.startsWith('local_')) {
      this.store.setConsent(personId, grantee_user_id, true);
      return {};
    }
    return firstValueFrom(
      this.http.post(this.cfg.endpoint(`/api/v1/persons/${personId}/consents`), { grantee_user_id }, { headers: this.headers(token) }),
    );
  }

  async revokeConsent(token: string, personId: string, grantee_user_id: string) {
    if (this.cfg.isStandalone || token.startsWith('local_')) {
      this.store.setConsent(personId, grantee_user_id, false);
      return {};
    }
    return firstValueFrom(
      this.http.post(this.cfg.endpoint(`/api/v1/persons/${personId}/consents/${grantee_user_id}/revoke`), {}, { headers: this.headers(token) }),
    );
  }

  async getAuditLogs(token: string, personId: string) {
    if (this.cfg.isStandalone || token.startsWith('local_')) return this.store.getAuditLogs(personId);
    return firstValueFrom(
      this.http.get<AuditLogDto[]>(this.cfg.endpoint(`/api/v1/persons/${personId}/audit-logs`), { headers: this.headers(token) }),
    );
  }
}
