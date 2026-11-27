import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  IonApp,
  IonBadge,
  IonButton,
  IonContent,
  IonIcon,
} from '@ionic/angular/standalone';
import { LANGUAGES, LanguageCode, tr } from './core/i18n/translations';
import { AppConfigService } from './core/services/app-config.service';
import {
  AuditLogDto,
  CareCircleMemberDto,
  Module1ApiService,
  PersonDto,
  UserDto,
} from './core/services/module1-api.service';
import { AlarmDiagnostics, OfflineAlarmService } from './core/services/offline-alarm.service';
import { DoctorHistoryComponent } from './pages/history/doctor-history.component';
import { PrescriptionVerifyComponent } from './pages/prescriptions/prescription-verify.component';
import { RefillsVisitsComponent } from './pages/refills/refills-visits.component';
import { TodayRoutineComponent } from './pages/today/today-routine.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    IonApp,
    IonContent,
    IonButton,
    IonIcon,
    IonBadge,
    TodayRoutineComponent,
    PrescriptionVerifyComponent,
    RefillsVisitsComponent,
    DoctorHistoryComponent,
  ],
  templateUrl: './app.component.html',
})
export class AppComponent implements OnInit {
  readonly languages = LANGUAGES;
  token: string | null = localStorage.getItem('pillpal_token');
  user: UserDto | null = null;
  lang: LanguageCode = (localStorage.getItem('pillpal_lang') as LanguageCode) || 'en';
  seniorMode = false;
  activeTab: 'today' | 'prescriptions' | 'refills' | 'care' | 'history' = 'today';
  showPassword = false;
  showAddProfile = false;
  authMode: 'login' | 'register' = 'login';

  email = '';
  password = '';
  fullName = '';

  persons: PersonDto[] = [];
  activePersonId = '';
  newPersonName = '';

  members: CareCircleMemberDto[] = [];
  auditLogs: AuditLogDto[] = [];
  inviteEmail = '';
  inviteRole: 'caregiver' | 'viewer' = 'caregiver';
  inviteRelation = 'daughter';

  errorMsg: string | null = null;
  statusMsg: string | null = null;

  alarmDiagnostics: AlarmDiagnostics = {
    platform: 'web',
    permissionStatus: 'default',
    exactAlarmStatus: 'not_required',
    iosCapLimit: 64,
    rollingWindowLimit: 60,
    scheduledCount: 0,
  };

  serverUrlInput = '';
  standaloneMode = false;

  constructor(
    private readonly api: Module1ApiService,
    private readonly alarms: OfflineAlarmService,
    public readonly cfg: AppConfigService,
  ) {
    this.serverUrlInput = this.cfg.apiBaseUrl;
    this.standaloneMode = this.cfg.isStandalone;
  }

  setLanguage(next: LanguageCode): void {
    this.lang = next;
    localStorage.setItem('pillpal_lang', next);
  }

  saveConnectionSettings(): void {
    this.cfg.apiBaseUrl = this.serverUrlInput;
    this.cfg.setStandalone(this.standaloneMode);
    this.statusMsg = this.standaloneMode
      ? 'Standalone Offline Mode enabled (runs directly on phone without a server).'
      : `Connected to server: ${this.cfg.apiBaseUrl || 'local proxy (/api)'}`;
  }

  async ngOnInit(): Promise<void> {
    this.alarmDiagnostics = await this.alarms.getDiagnostics();
    if (!this.token) return;
    try {
      this.user = await this.api.me(this.token);
      await this.loadProfiles();
    } catch {
      this.signOut();
    }
  }

  get activePerson(): PersonDto | null {
    return this.persons.find((p) => p.id === this.activePersonId) ?? null;
  }

  t(key: string): string {
    return tr(this.lang, key);
  }

  async toggleSeniorMode(): Promise<void> {
    this.seniorMode = !this.seniorMode;
    document.body.classList.toggle('senior-mode', this.seniorMode);
    if (this.token && this.activePerson && this.activePerson.your_role !== 'viewer') {
      try {
        await this.api.updatePerson(this.token, this.activePerson.id, { senior_mode: this.seniorMode });
      } catch {
        // Keep local toggle responsive even if offline
      }
    }
  }

  private shouldFallbackOffline(err: unknown): boolean {
    const status = (err as { status?: number })?.status;
    return !this.cfg.isStandalone && (!this.cfg.apiBaseUrl || status === 0 || status === 404 || (status !== undefined && status >= 502));
  }

  private enableOfflineFallback(): void {
    this.standaloneMode = true;
    this.cfg.setStandalone(true);
  }

  async submitEmailAuth(): Promise<void> {
    this.errorMsg = null;
    this.statusMsg = null;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const invoke = () =>
      this.authMode === 'register'
        ? this.api.register({
            email: this.email,
            full_name: this.fullName,
            password: this.password,
            preferred_language: this.lang,
            timezone: tz,
          })
        : this.api.login({ email: this.email, password: this.password });

    try {
      const res = await invoke();
      await this.finishAuth(res.access_token, res.user);
    } catch (err: unknown) {
      if (this.shouldFallbackOffline(err)) {
        try {
          this.enableOfflineFallback();
          const res = await invoke();
          await this.finishAuth(res.access_token, res.user);
          this.statusMsg = 'Server unreachable — signed in using Standalone Offline Phone Mode.';
          return;
        } catch (offlineErr: unknown) {
          this.errorMsg = (offlineErr as { error?: { detail?: string } })?.error?.detail || 'Authentication failed.';
          return;
        }
      }
      this.errorMsg = (err as { error?: { detail?: string } })?.error?.detail || 'Authentication failed.';
    }
  }

  async loginWithSso(provider: 'google' | 'microsoft' | 'apple'): Promise<void> {
    this.errorMsg = null;
    this.statusMsg = null;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const payload = {
      email: this.email.trim() || undefined,
      full_name: this.fullName.trim() || undefined,
      preferred_language: this.lang,
      timezone: tz,
    };

    try {
      const res = await this.api.ssoLogin(provider, payload);
      await this.finishAuth(res.access_token, res.user);
      this.statusMsg = `Signed in with ${provider.toUpperCase()} (${res.user.email}).`;
    } catch (err: unknown) {
      if (this.shouldFallbackOffline(err)) {
        try {
          this.enableOfflineFallback();
          const res = await this.api.ssoLogin(provider, payload);
          await this.finishAuth(res.access_token, res.user);
          this.statusMsg = `Signed in with ${provider.toUpperCase()} in Standalone Offline Mode (${res.user.email}).`;
          return;
        } catch (offlineErr: unknown) {
          this.errorMsg = (offlineErr as { error?: { detail?: string } })?.error?.detail || `${provider} sign-in failed.`;
          return;
        }
      }
      this.errorMsg = (err as { error?: { detail?: string } })?.error?.detail || `${provider} sign-in failed.`;
    }
  }

  async forgotPassword(): Promise<void> {
    const target = this.email.trim() || window.prompt('Enter your account email for password reset:') || '';
    if (!target) return;
    const res = await this.api.forgotPassword(target);
    this.statusMsg = res.message;
  }

  private async finishAuth(token: string, user: UserDto): Promise<void> {
    localStorage.setItem('pillpal_token', token);
    this.token = token;
    this.user = user;
    await this.loadProfiles();
    if (this.persons.length === 0) {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      const starter = await this.api.createPerson(token, {
        display_name: user.full_name?.trim() || 'My Family Routine',
        timezone: tz,
        preferred_language: this.lang,
        senior_mode: this.seniorMode,
      });
      this.persons = [starter];
      this.activePersonId = starter.id;
      await this.loadCareCircle();
    }
  }

  private async loadProfiles(): Promise<void> {
    if (!this.token) return;
    this.persons = await this.api.listPersons(this.token);
    if (this.persons.length > 0) {
      if (!this.activePersonId) this.activePersonId = this.persons[0].id;
      await this.loadCareCircle();
    }
  }

  async createPerson(): Promise<void> {
    if (!this.token || !this.newPersonName.trim()) return;
    this.errorMsg = null;
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      const p = await this.api.createPerson(this.token, {
        display_name: this.newPersonName.trim(),
        timezone: tz,
        preferred_language: this.lang,
        senior_mode: this.seniorMode,
      });
      this.persons = [...this.persons, p];
      this.activePersonId = p.id;
      this.newPersonName = '';
      this.showAddProfile = false;
      await this.loadCareCircle();
    } catch (err: unknown) {
      this.errorMsg = (err as { error?: { detail?: string } })?.error?.detail || 'Could not create profile.';
    }
  }

  async loadCareCircle(): Promise<void> {
    if (!this.token || !this.activePersonId) return;
    const person = this.activePerson;
    if (person) {
      this.seniorMode = person.senior_mode;
      document.body.classList.toggle('senior-mode', this.seniorMode);
    }
    const [mems, logs] = await Promise.all([
      this.api.listMembers(this.token, this.activePersonId),
      this.api.getAuditLogs(this.token, this.activePersonId),
    ]);
    this.members = mems;
    this.auditLogs = logs;
  }

  async inviteMember(): Promise<void> {
    if (!this.token || !this.activePersonId || !this.inviteEmail.trim()) return;
    this.errorMsg = null;
    try {
      await this.api.inviteMember(this.token, this.activePersonId, this.inviteEmail.trim(), this.inviteRole, this.inviteRelation);
      this.inviteEmail = '';
      this.statusMsg = 'Family member added. Grant explicit consent below before they can view records.';
      await this.loadCareCircle();
    } catch (err: unknown) {
      this.errorMsg = (err as { error?: { detail?: string } })?.error?.detail || 'Invite failed.';
    }
  }

  async toggleConsent(member: CareCircleMemberDto): Promise<void> {
    if (!this.token || !this.activePersonId) return;
    if (member.consent_active) {
      await this.api.revokeConsent(this.token, this.activePersonId, member.user_id);
    } else {
      await this.api.grantConsent(this.token, this.activePersonId, member.user_id);
    }
    await this.loadCareCircle();
  }

  async testOfflineAlarm(): Promise<void> {
    this.statusMsg = await this.alarms.sendPrivacySafeTestAlarm('8:00 AM');
    this.alarmDiagnostics = await this.alarms.getDiagnostics();
  }

  async openExactAlarmSettings(): Promise<void> {
    await this.alarms.openExactAlarmSettings();
    this.alarmDiagnostics = await this.alarms.getDiagnostics();
  }

  async speakSample(): Promise<void> {
    const name = this.activePerson?.display_name || this.user?.full_name || 'Parent';
    const note = await this.alarms.speakSample(name, this.lang);
    if (note) this.statusMsg = note;
  }

  async deleteAccount(): Promise<void> {
    if (!this.token) return;
    if (!window.confirm('Permanently delete your account and all owned patient profiles?')) return;
    await this.api.deleteAccount(this.token);
    this.signOut();
  }

  signOut(): void {
    localStorage.removeItem('pillpal_token');
    this.token = null;
    this.user = null;
    this.persons = [];
    this.activePersonId = '';
    this.members = [];
    this.auditLogs = [];
  }
}
