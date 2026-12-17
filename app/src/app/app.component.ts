import { CommonModule } from '@angular/common';
import { Component, NgZone, OnInit, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import {
  IonApp,
  IonButton,
  IonContent,
  IonIcon,
} from '@ionic/angular/standalone';
import { LANGUAGES, LanguageCode, SPEECH_LOCALES, tr } from './core/i18n/translations';
import { PillPalSelectComponent, SelectOption } from './core/components/pillpal-select.component';
import { PillPalLogoComponent } from './core/components/pillpal-logo.component';
import { PillVisualComponent } from './core/components/pill-visual.component';
import { MedChatAssistantModalComponent } from './core/components/med-chat-assistant-modal.component';
import { ModuleGuideModalComponent } from './core/components/module-guide-modal.component';
import { UserProfileModalComponent } from './core/components/user-profile-modal.component';
import { PlansModalComponent } from './core/components/plans-modal.component';
import { AboutAppModalComponent } from './core/components/about-app-modal.component';
import { GuideModuleId } from './core/i18n/translations-guides';
import { AppConfigService } from './core/services/app-config.service';
import { ApkUpdateAvailable, AppUpdateService, OtaUpdateReady } from './core/services/app-update.service';
import {
  AuditLogDto,
  CareCircleMemberDto,
  MedicationDto,
  NotificationDto,
  PersonDto,
  PillPalApiService,
  UserDto,
} from './core/services/pillpal-api.service';
import { OAuthService } from './core/services/oauth.service';
import { ActiveWebAlarm, AlarmDiagnostics, OfflineAlarmService } from './core/services/offline-alarm.service';
import { OfflineSyncService, SyncStatusSnapshot } from './core/services/offline-sync.service';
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
    PillPalSelectComponent,
    PillPalLogoComponent,
    PillVisualComponent,
    MedChatAssistantModalComponent,
    ModuleGuideModalComponent,
    UserProfileModalComponent,
    PlansModalComponent,
    AboutAppModalComponent,
    TodayRoutineComponent,
    PrescriptionVerifyComponent,
    RefillsVisitsComponent,
    DoctorHistoryComponent,
  ],
  templateUrl: './app.component.html',
})
export class AppComponent implements OnInit {
  @ViewChild(IonContent) content?: IonContent;
  readonly languages = LANGUAGES;
  readonly languageOptions: SelectOption[] = LANGUAGES.map((l) => ({
    value: l.code,
    label: l.label,
    icon: 'globe-outline',
  }));
  private _cachedInviteLang: LanguageCode | null = null;
  private _cachedInviteOpts: SelectOption[] = [];

  get inviteRoleOptions(): SelectOption[] {
    if (this._cachedInviteLang !== this.lang) {
      this._cachedInviteLang = this.lang;
      this._cachedInviteOpts = [
        { value: 'caregiver', label: this.t('caregiverOpt'), icon: 'people-outline' },
        { value: 'viewer', label: this.t('viewerOpt'), icon: 'eye-outline' },
      ];
    }
    return this._cachedInviteOpts;
  }
  readonly quickLanguages: Array<{ code: LanguageCode; short: string }> = [
    { code: 'en', short: 'EN' },
    { code: 'gu', short: 'ગુજ' },
    { code: 'hi', short: 'हिन्दी' },
  ];
  token: string | null = localStorage.getItem('pillpal_token');
  user: UserDto | null = null;
  lang: LanguageCode = (localStorage.getItem('pillpal_lang') as LanguageCode) || 'en';
  seniorMode = false;
  uiMode: 'adult' | 'elder' | 'child' = 'adult';
  textScale = 1.0;
  darkMode = localStorage.getItem('pillpal_theme') === 'dark';
  activeTab: 'home' | 'today' | 'prescriptions' | 'refills' | 'care' | 'history' = 'today';
  kidsViewTab: 'today' | 'stars' = 'today';
  showModePicker = false;
  draftUiMode: 'adult' | 'elder' | 'child' = 'adult';
  draftTextScale = 1.0;
  savingModePicker = false;
  activeGuide: GuideModuleId | null = null;
  showPassword = false;
  showConfirmPassword = false;
  showAddProfile = false;
  showSettings = false;
  showNotifications = false;
  headerNotifications: NotificationDto[] = [];
  headerMeds: MedicationDto[] = [];
  acknowledgingNotifId: string | null = null;
  updatingNotifMedId: string | null = null;
  showUserProfile = false;
  readonly carePlansEnabled = false;
  showPlans = false;
  showAboutApp = false;
  showEmergencyCard = false;
  emergencyMeds: MedicationDto[] = [];
  loadingEmergency = false;
  showMedChat = false;
  showAddSheet = false;
  listeningAlarmDone = false;
  safetyExpanded = !localStorage.getItem('pillpal_safety_seen');

  get hasOverlayOpen(): boolean {
    return (
      this.showAddSheet ||
      this.showModePicker ||
      this.showEmergencyCard ||
      this.showMedChat ||
      this.showUserProfile ||
      this.showSettings ||
      this.showNotifications ||
      this.showAboutApp ||
      this.showPlans ||
      Boolean(this.activeGuide) ||
      Boolean(this.webAlarm)
    );
  }

  toggleSafetyBanner(): void {
    this.safetyExpanded = !this.safetyExpanded;
    localStorage.setItem('pillpal_safety_seen', '1');
  }
  medChatOcrContext: string | null = null;
  refreshSeq = 0;
  rxInitialMode: 'scan' | 'manual' | null = null;
  showInviteForm = false;
  submittingAuth = false;
  resendingVerification = false;
  showResendInline = false;
  verifyPendingEmail = '';
  authMode: 'login' | 'register' | 'forgot' | 'reset' | 'verify_pending' = 'login';

  email = '';
  password = '';
  confirmPassword = '';
  resetToken = '';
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
  webAlarm: ActiveWebAlarm | null = null;
  otaReady: OtaUpdateReady | null = null;
  apkUpdate: ApkUpdateAvailable | null = null;
  syncState: SyncStatusSnapshot = {
    online: true,
    syncing: false,
    pendingCount: 0,
    conflictCount: 0,
    lastSyncedAt: null,
    pending: [],
    conflicts: [],
  };
  showSyncDrawer = false;
  private wasOffline = false;
  private refreshAlarmsChain: Promise<void> = Promise.resolve();

  alarmDiagnostics: AlarmDiagnostics = {
    platform: 'web',
    permissionStatus: 'default',
    exactAlarmStatus: 'not_required',
    iosCapLimit: 64,
    rollingWindowLimit: 60,
    scheduledCount: 0,
  };

  constructor(
    private readonly api: PillPalApiService,
    private readonly alarms: OfflineAlarmService,
    public readonly cfg: AppConfigService,
    public readonly oauth: OAuthService,
    public readonly appUpdate: AppUpdateService,
    public readonly syncService: OfflineSyncService,
    private readonly zone: NgZone,
  ) {
    this.applyTheme();
  }

  setTab(tab: AppComponent['activeTab']): void {
    if (tab !== 'prescriptions') {
      this.rxInitialMode = null;
    }
    this.activeTab = tab;
    this.showSettings = false;
    this.showNotifications = false;
    this.showAddSheet = false;
    void this.content?.scrollToTop(0);
    void this.loadHeaderAlerts();
  }

  openAddSheet(): void {
    if (this.activePerson?.your_role === 'viewer') return;
    this.showSettings = false;
    this.showNotifications = false;
    this.showAddSheet = true;
  }

  chooseAddMethod(method: 'scan' | 'voice' | 'manual'): void {
    this.showAddSheet = false;
    if (method === 'voice') {
      this.openMedChat();
      return;
    }
    this.openPrescriptionsTab(method);
  }

  openPrescriptionsTab(mode?: 'scan' | 'manual' | void): void {
    this.rxInitialMode = mode === 'scan' || mode === 'manual' ? mode : null;
    this.setTab('prescriptions');
  }

  toggleNotifications(): void {
    this.showNotifications = !this.showNotifications;
    if (this.showNotifications) {
      this.showSettings = false;
      void this.loadHeaderAlerts();
    }
  }

  openPlans(): void {
    this.showSettings = false;
    this.showPlans = true;
  }

  openAboutApp(): void {
    this.showSettings = false;
    this.showAboutApp = true;
  }

  setLanguage(next: LanguageCode): void {
    this.lang = next;
    localStorage.setItem('pillpal_lang', next);
  }

  toggleDarkMode(): void {
    this.darkMode = !this.darkMode;
    localStorage.setItem('pillpal_theme', this.darkMode ? 'dark' : 'light');
    this.applyTheme();
  }

  private applyTheme(): void {
    document.body.classList.toggle('dark-mode', this.darkMode);
    document.documentElement.classList.toggle('dark-mode', this.darkMode);
    document.documentElement.style.colorScheme = this.darkMode ? 'dark' : 'light';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', this.darkMode ? '#0b1416' : '#0C625B');
    }
  }

  async ngOnInit(): Promise<void> {
    this.applyTheme();
    this.syncService.status$.subscribe((st) => {
      this.zone.run(() => {
        const recovered = this.wasOffline && st.online;
        this.wasOffline = !st.online;
        this.syncState = st;
        if ((recovered || st.online) && st.pendingCount > 0 && !st.syncing && this.token) {
          void this.flushOfflineQueue();
        }
      });
    });

    this.appUpdate.otaReady$.subscribe((upd) => {
      this.zone.run(() => {
        this.otaReady = upd;
      });
    });
    this.appUpdate.apkUpdate$.subscribe((apk) => {
      this.zone.run(() => {
        this.apkUpdate = apk;
      });
    });
    void this.appUpdate.initialize();

    this.alarms.activeWebAlarm$.subscribe((al) => {
      this.zone.run(() => {
        this.webAlarm = al;
      });
    });
    this.alarmDiagnostics = await this.alarms.getDiagnostics();

    this.oauth.registerNativeDeepLinkHandler((url) => {
      this.zone.run(() => {
        void this.handleGoogleCallbackUrl(url);
      });
    });

    try {
      const remote = await this.api.getSsoConfig();
      if (remote.google_client_id) {
        if (!this.oauth.getGoogleClientId()) {
          this.oauth.saveGoogleClientId(remote.google_client_id);
        }
        if (this.cfg.isStandalone && typeof window !== 'undefined' && window.location.port === '4200') {
          this.cfg.setStandalone(false);
        }
      }
    } catch {
      // Backend optional; uses compiled Google Client ID or Offline Mode automatically
    }

    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const verifyParam = (urlParams.get('verify_token') || '').trim();
      if (verifyParam) {
        this.signOut();
        this.errorMsg = null;
        this.statusMsg = null;
        window.history.replaceState({}, document.title, window.location.pathname);
        try {
          const verified = await this.api.verifyEmail(verifyParam);
          await this.finishAuth(verified.access_token, verified.user);
          this.statusMsg = `Email verified! Welcome to PillPal, ${verified.user.full_name || verified.user.email}.`;
          await this.refreshAlarms();
        } catch (err: unknown) {
          this.errorMsg = (err as { error?: { detail?: string } })?.error?.detail || 'Email verification link is invalid or expired.';
        }
        return;
      }

      const resetParam = (urlParams.get('reset_token') || '').trim();
      if (resetParam) {
        this.signOut();
        this.resetToken = resetParam;
        this.authMode = 'reset';
        this.errorMsg = null;
        this.statusMsg = null;
        window.history.replaceState({}, document.title, window.location.pathname);
        return;
      }

      const combined = `${window.location.search}${window.location.hash}`;
      if (combined.includes('code=') || combined.includes('id_token=') || combined.includes('error=')) {
        await this.handleGoogleCallbackUrl(window.location.href);
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    }

    if (Capacitor.isNativePlatform()) {
      // Every time the app comes back to the foreground or receives a native lock-screen action, drain & sync.
      void App.addListener('appStateChange', ({ isActive }) => {
        if (isActive) this.zone.run(() => void this.refreshAlarms());
      });
      void this.alarms.onNativeAlarmAction(() => {
        this.zone.run(() => void this.refreshAlarms());
      });
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && this.token) {
          this.zone.run(() => void this.refreshAlarms());
        }
      });
    }

    if (!this.token) return;
    await this.flushOfflineQueue(true);
    await this.api.syncPendingNativeAlarmActions(this.token).catch(() => 0);
    try {
      this.user = await this.api.me(this.token);
      await this.loadProfiles();
    } catch {
      this.signOut();
      return;
    }
    await this.refreshAlarms();
  }

  /** Serializes draining lock-screen Taken/Snooze taps and rebuilding phone dose alarms. */
  refreshAlarms(): Promise<void> {
    const run = () => this.doRefreshAlarms();
    const next = this.refreshAlarmsChain.then(run, run);
    this.refreshAlarmsChain = next.catch(() => undefined);
    return next;
  }

  private async doRefreshAlarms(): Promise<void> {
    if (!this.token) return;
    await this.flushOfflineQueue(true);
    try {
      const synced = await this.api.syncPendingNativeAlarmActions(this.token);
      if (synced > 0) {
        this.refreshSeq += 1;
        void this.loadHeaderAlerts();
      }
      await this.api.syncAllAlarms(this.token);
    } catch (err) {
      // Offline / server asleep: existing alarms on the phone stay in place
      this.alarms.lastSyncError = `Could not refresh reminders (${(err as { status?: number })?.status ?? 'offline'}). Existing alarms stay set.`;
    }
    this.alarmDiagnostics = await this.alarms.getDiagnostics();
  }

  async respondWebAlarm(action: 'taken' | 'snooze'): Promise<void> {
    const al = this.webAlarm;
    this.alarms.stopWebAlarm();
    if (!al) return;
    if (this.token && al.doseIds.length > 0) {
      for (const doseId of al.doseIds) {
        try {
          await this.api.actOnDose(this.token, doseId, action, 15);
        } catch {
          /* ignore */
        }
      }
      this.refreshSeq += 1;
    }
    this.statusMsg = action === 'taken' ? this.t('doseMarkedMsg') : `${this.t('snooze')} ✓`;
  }

  async flushOfflineQueue(silent = false): Promise<void> {
    if (!this.token) return;
    const res = await this.api.flushSyncQueue(this.token);
    if (res.synced > 0) {
      this.refreshSeq += 1;
      if (!silent) {
        this.statusMsg = this.t('syncFlushedMsg', { count: res.synced });
      }
    }
    if (res.conflicts > 0) {
      this.showSyncDrawer = true;
    }
  }

  async requeueConflict(conflictId: string): Promise<void> {
    this.syncService.requeueConflict(conflictId);
    await this.flushOfflineQueue();
  }

  dismissConflict(conflictId: string): void {
    this.syncService.discardConflict(conflictId);
  }

  replayWebAlarmSpeech(): void {
    const al = this.webAlarm;
    if (!al) return;
    void this.alarms.speakCustomText(al.speechText || al.body, this.lang, al.fallbackSpeech);
  }

  get alarmEscalationTarget(): string {
    const caregiver = this.members.find((m) => m.role !== 'patient' && m.consent_active);
    if (caregiver) {
      const rel = caregiver.relationship_label ? ` (${caregiver.relationship_label})` : '';
      return `${caregiver.full_name}${rel}`;
    }
    return this.user?.emergency_contact_name || this.t('tabFamilyShort');
  }

  get headerEmergencyLabel(): string {
    const name = (this.user?.emergency_contact_name || '').trim().split(/\s+/)[0];
    return name || this.t('tabFamilyShort');
  }

  callEmergencyContact(): void {
    const phone = (this.user?.emergency_contact_phone || '').trim();
    if (!phone) {
      void this.openEmergencyCard();
      return;
    }
    window.location.href = `tel:${phone}`;
  }

  sayDoneOnAlarm(): void {
    if (this.listeningAlarmDone || !this.webAlarm) return;
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
      };
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      void this.respondWebAlarm('taken');
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = SPEECH_LOCALES[this.lang] || 'en-IN';
      rec.interimResults = false;
      rec.maxAlternatives = 3;
      this.listeningAlarmDone = true;
      rec.onresult = (ev) => {
        const spoken = Array.from(ev.results?.[0] || [])
          .map((alt) => (alt.transcript || '').toLowerCase())
          .join(' ');
        this.zone.run(() => {
          this.listeningAlarmDone = false;
          if (/later|snooze|wait|pachhi|bad/.test(spoken)) {
            void this.respondWebAlarm('snooze');
          } else {
            void this.respondWebAlarm('taken');
          }
        });
      };
      rec.onerror = () => this.zone.run(() => (this.listeningAlarmDone = false));
      rec.onend = () => this.zone.run(() => (this.listeningAlarmDone = false));
      rec.start();
    } catch {
      this.listeningAlarmDone = false;
      void this.respondWebAlarm('taken');
    }
  }

  get activePerson(): PersonDto | null {
    return this.persons.find((p) => p.id === this.activePersonId) ?? null;
  }

  get currentPageTitle(): string {
    switch (this.activeTab) {
      case 'home':
        return this.t('todayTitle');
      case 'today':
        return this.t('todayTitle');
      case 'prescriptions':
        return this.t('tabPrescriptions');
      case 'refills':
        return this.t('tabRefills');
      case 'care':
        return this.t('careCircleTitle');
      case 'history':
        return this.t('tabHistory');
    }
  }

  initials(name: string | undefined): string {
    const clean = (name || 'U').trim();
    const parts = clean.split(/\s+/);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return clean.slice(0, 2).toUpperCase();
  }

  avatarTone(index: number): string {
    const tones = ['#0c625b', '#0d9488', '#2563eb', '#7c3aed', '#d97706'];
    return tones[index % tones.length];
  }

  t(key: string, params?: Record<string, string | number>): string {
    let text = tr(this.lang, key);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        text = text.replace(`{${k}}`, String(v));
      }
    }
    return text;
  }

  roleLabel(role: string): string {
    const key = 'role_' + (role || '').toLowerCase();
    const out = tr(this.lang, key);
    return out !== key ? out : (role ? role.charAt(0).toUpperCase() + role.slice(1) : '');
  }

  relationLabel(rel: string): string {
    const lower = (rel || '').trim().toLowerCase();
    if (lower === 'self') return this.t('rel_self');
    return rel ? rel.charAt(0).toUpperCase() + rel.slice(1) : '';
  }

  private applyProfilePresentation(person: PersonDto | null): void {
    const mode = person?.ui_mode || (person?.senior_mode ? 'elder' : 'adult');
    this.uiMode = mode;
    this.seniorMode = mode === 'elder';
    this.textScale = person?.text_scale && person.text_scale > 0 ? person.text_scale : mode === 'elder' ? 1.15 : 1.0;
    document.body.classList.toggle('senior-mode', this.uiMode === 'elder');
    document.body.classList.toggle('kids-mode', this.uiMode === 'child');
    document.documentElement.style.setProperty('--pp-text-scale', String(this.textScale));
  }

  openModePicker(): void {
    this.showSettings = false;
    this.draftUiMode = this.uiMode;
    this.draftTextScale = this.textScale;
    this.showModePicker = true;
  }

  selectDraftMode(mode: 'child' | 'adult' | 'elder'): void {
    this.draftUiMode = mode;
    this.draftTextScale = mode === 'elder' ? 1.2 : mode === 'child' ? 1.05 : 1.0;
    const spoken =
      mode === 'child'
        ? `${this.t('roleChildTitle')}. ${this.t('roleChildSub')}`
        : mode === 'elder'
          ? `${this.t('roleElderTitle')}. ${this.t('roleElderSub')}`
          : `${this.t('roleAdultTitle')}. ${this.t('roleAdultSub')}`;
    void this.alarms.speakCustomText(spoken, this.lang);
  }

  async saveModePicker(): Promise<void> {
    if (this.savingModePicker) return;
    this.savingModePicker = true;
    try {
      await this.setProfileMode(this.draftUiMode, this.draftTextScale);
      if (this.activePersonId) {
        localStorage.setItem(`pillpal_onboarded_${this.activePersonId}`, '1');
      }
      this.showModePicker = false;
      this.setTab('today');
    } finally {
      this.savingModePicker = false;
    }
  }

  async setProfileMode(mode: 'adult' | 'elder' | 'child', scale?: number): Promise<void> {
    const nextScale = scale ?? (mode === 'elder' ? 1.2 : mode === 'child' ? 1.05 : 1.0);
    this.uiMode = mode;
    this.seniorMode = mode === 'elder';
    this.textScale = nextScale;
    document.body.classList.toggle('senior-mode', mode === 'elder');
    document.body.classList.toggle('kids-mode', mode === 'child');
    document.documentElement.style.setProperty('--pp-text-scale', String(nextScale));

    if (this.token && this.activePerson && this.activePerson.your_role !== 'viewer') {
      try {
        const updated = await this.api.updatePerson(this.token, this.activePerson.id, {
          ui_mode: mode,
          senior_mode: mode === 'elder',
          text_scale: nextScale,
        });
        this.persons = this.persons.map((p) => (p.id === updated.id ? updated : p));
      } catch {
        // Keep local preference active even if offline
      }
    }
  }

  async toggleSeniorMode(): Promise<void> {
    const nextMode: 'adult' | 'elder' = this.seniorMode ? 'adult' : 'elder';
    await this.setProfileMode(nextMode);
  }

  onPersonUpdated(updated: PersonDto): void {
    this.persons = this.persons.map((p) => (p.id === updated.id ? updated : p));
    if (updated.id === this.activePersonId) {
      this.applyProfilePresentation(updated);
    }
  }

  onUserProfileUpdated(updated: UserDto): void {
    this.user = updated;
    this.statusMsg = this.t('profileSavedMsg');
  }

  openUserProfile(): void {
    this.showSettings = false;
    this.showUserProfile = true;
  }

  async openEmergencyCard(): Promise<void> {
    this.showSettings = false;
    this.showEmergencyCard = true;
    if (!this.token || !this.activePersonId) return;
    this.loadingEmergency = true;
    try {
      const meds = await this.api.listMedications(this.token, this.activePersonId);
      this.emergencyMeds = meds.filter((m) => m.status === 'active');
    } catch {
      this.emergencyMeds = [];
    } finally {
      this.loadingEmergency = false;
    }
  }

  async shareEmergencyWhatsApp(): Promise<void> {
    const u = this.user;
    const person = this.activePerson?.display_name || u?.full_name || 'Family';
    const lines = [
      `🚑 ${this.t('emergencyCardTitle')} · ${person}`,
    ];
    if (u?.blood_group) lines.push(`${this.t('emergencyBloodLbl')}: ${u.blood_group}`);
    if (u?.city) lines.push(`${this.t('emergencyCityLbl')}: ${u.city}`);
    if (u?.emergency_contact_name || u?.emergency_contact_phone) {
      lines.push(`${this.t('emergencyContactLbl')}: ${[u.emergency_contact_name, u.emergency_contact_phone].filter(Boolean).join(' · ')}`);
    }
    if (this.emergencyMeds.length > 0) {
      lines.push(`${this.t('emergencyActiveMedsLbl')}:`);
      this.emergencyMeds.forEach((m, i) => {
        lines.push(`${i + 1}. ${m.drug_name_as_written} ${m.strength || ''} (${m.frequency})`.trim());
      });
    }
    const url = `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
    if (Capacitor.isNativePlatform()) {
      await Browser.open({ url }).catch(() => window.open(url, '_blank'));
    } else {
      window.open(url, '_blank');
    }
  }

  openMedChat(ocrContext: string | null = null): void {
    this.showSettings = false;
    this.medChatOcrContext = ocrContext;
    this.showMedChat = true;
  }

  async onMedChatSaved(msg: string): Promise<void> {
    this.statusMsg = msg;
    this.refreshSeq += 1;
    await this.loadCareCircle();
  }

  private shouldFallbackOffline(err: unknown): boolean {
    const status = (err as { status?: number })?.status;
    return !this.cfg.isStandalone && (!this.cfg.apiBaseUrl || status === 0 || status === 404 || (status !== undefined && status >= 502));
  }

  private enableOfflineFallback(): void {
    this.cfg.setStandalone(true);
  }

  async submitEmailAuth(): Promise<void> {
    this.errorMsg = null;
    this.statusMsg = null;
    this.showResendInline = false;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const origin = typeof window !== 'undefined' && window.location.protocol.startsWith('http') ? window.location.origin : undefined;

    try {
      if (this.authMode === 'register') {
        const res = await this.api.register({
          email: this.email,
          full_name: this.fullName,
          password: this.password,
          preferred_language: this.lang,
          timezone: tz,
          app_base_url: origin ?? null,
        });
        if (res.requires_verification || !res.access_token) {
          this.verifyPendingEmail = res.user?.email || this.email.trim();
          this.authMode = 'verify_pending';
          this.statusMsg = res.message || this.t('verifySub');
          this.password = '';
          return;
        }
        await this.finishAuth(res.access_token, res.user);
      } else {
        const res = await this.api.login({ email: this.email, password: this.password });
        await this.finishAuth(res.access_token, res.user);
      }
    } catch (err: unknown) {
      if (this.shouldFallbackOffline(err)) {
        try {
          this.enableOfflineFallback();
          const res =
            this.authMode === 'register'
              ? await this.api.register({
                  email: this.email,
                  full_name: this.fullName,
                  password: this.password,
                  preferred_language: this.lang,
                  timezone: tz,
                })
              : await this.api.login({ email: this.email, password: this.password });
          if (res.access_token) {
            await this.finishAuth(res.access_token, res.user);
            this.statusMsg = 'Server unreachable — signed in using Standalone Offline Phone Mode.';
            return;
          }
        } catch (offlineErr: unknown) {
          this.errorMsg = (offlineErr as { error?: { detail?: string } })?.error?.detail || 'Authentication failed.';
          return;
        }
      }
      const status = (err as { status?: number })?.status;
      if (status === 403 && this.email.trim().includes('@')) {
        this.verifyPendingEmail = this.email.trim();
        this.showResendInline = true;
      }
      this.errorMsg = (err as { error?: { detail?: string } })?.error?.detail || 'Authentication failed.';
    }
  }

  async resendVerificationEmail(explicitEmail?: string): Promise<void> {
    const target = (explicitEmail || this.verifyPendingEmail || this.email).trim();
    if (!target || !target.includes('@')) return;
    this.errorMsg = null;
    this.resendingVerification = true;
    try {
      const origin = typeof window !== 'undefined' && window.location.protocol.startsWith('http') ? window.location.origin : undefined;
      const res = await this.api.resendVerification(target, origin);
      this.statusMsg = res.message;
    } catch (err: unknown) {
      this.errorMsg = (err as { error?: { detail?: string } })?.error?.detail || 'Could not resend verification email.';
    } finally {
      this.resendingVerification = false;
    }
  }

  async loginWithGoogle(): Promise<void> {
    this.errorMsg = null;
    this.statusMsg = null;

    if (!this.oauth.getGoogleClientId()) {
      this.errorMsg = 'Google Sign-In is not configured for this build.';
      return;
    }

    try {
      this.statusMsg = 'Redirecting to Google account selection...';
      await this.oauth.startGoogleRedirect();
    } catch (err: unknown) {
      this.errorMsg = (err as Error)?.message || 'Could not open Google login.';
    }
  }

  private async handleGoogleCallbackUrl(callbackUrl: string): Promise<void> {
    this.errorMsg = null;
    try {
      const oauthRes = await this.oauth.consumeCallbackUrl(callbackUrl, this.cfg.isStandalone);
      if (!oauthRes) return;
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

      if (this.cfg.isStandalone && oauthRes.directProfile) {
        const res = await this.api.ssoLogin('google', {
          email: oauthRes.directProfile.email,
          full_name: oauthRes.directProfile.fullName,
          preferred_language: this.lang,
          timezone: tz,
        });
        await this.finishAuth(res.access_token, res.user);
        this.statusMsg = `Signed in with Google (${res.user.email}).`;
        return;
      }

      const res = await this.api.ssoLogin('google', {
        id_token: oauthRes.idToken,
        code: oauthRes.code,
        code_verifier: oauthRes.codeVerifier,
        redirect_uri: oauthRes.redirectUri,
        client_id: oauthRes.clientId,
        preferred_language: this.lang,
        timezone: tz,
      });
      await this.finishAuth(res.access_token, res.user);
      this.statusMsg = `Signed in with Google (${res.user.email}).`;
    } catch (err: unknown) {
      this.errorMsg =
        (err as { error?: { detail?: string }; message?: string })?.error?.detail ||
        (err as Error)?.message ||
        'Google sign-in verification failed.';
    }
  }

  openForgotPassword(): void {
    this.errorMsg = null;
    this.statusMsg = null;
    this.authMode = 'forgot';
  }

  backToSignIn(): void {
    this.errorMsg = null;
    this.showResendInline = false;
    this.password = '';
    this.confirmPassword = '';
    this.resetToken = '';
    this.authMode = 'login';
  }

  async submitForgotPassword(): Promise<void> {
    const target = this.email.trim();
    if (!target || !target.includes('@')) {
      this.errorMsg = 'Please enter a valid email address.';
      return;
    }
    this.errorMsg = null;
    this.statusMsg = null;
    this.submittingAuth = true;
    try {
      const origin = typeof window !== 'undefined' && window.location.protocol.startsWith('http') ? window.location.origin : undefined;
      const res = await this.api.forgotPassword(target, origin);
      this.statusMsg = res.message;
    } catch (err: unknown) {
      this.errorMsg = (err as { error?: { detail?: string } })?.error?.detail || 'Could not send reset link.';
    } finally {
      this.submittingAuth = false;
    }
  }

  async submitResetPassword(): Promise<void> {
    this.errorMsg = null;
    this.statusMsg = null;
    if (!this.password || this.password.length < 8) {
      this.errorMsg = this.t('errPasswordShort');
      return;
    }
    if (this.password !== this.confirmPassword) {
      this.errorMsg = this.t('errPasswordMatch');
      return;
    }
    this.submittingAuth = true;
    try {
      const res = await this.api.resetPassword(this.resetToken, this.password, this.confirmPassword);
      this.password = '';
      this.confirmPassword = '';
      this.resetToken = '';
      this.authMode = 'login';
      this.statusMsg = res.message;
    } catch (err: unknown) {
      this.errorMsg = (err as { error?: { detail?: string } })?.error?.detail || 'Could not reset password.';
    } finally {
      this.submittingAuth = false;
    }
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
    await this.refreshAlarms();
  }

  private async loadProfiles(): Promise<void> {
    if (!this.token) return;
    this.persons = await this.api.listPersons(this.token);
    if (this.persons.length > 0) {
      if (!this.activePersonId) this.activePersonId = this.persons[0].id;
      await this.loadCareCircle();
    }
  }

  private _cachedPersons: PersonDto[] | null = null;
  private _cachedLang: LanguageCode | null = null;
  private _cachedPersonOptions: SelectOption[] = [];

  get personOptions(): SelectOption[] {
    if (this._cachedPersons !== this.persons || this._cachedLang !== this.lang) {
      this._cachedPersons = this.persons;
      this._cachedLang = this.lang;
      this._cachedPersonOptions =
        this.persons.length === 0
          ? [{ value: '', label: this.t('addBtn'), icon: 'person-add-outline' }]
          : this.persons.map((p) => ({
              value: p.id,
              label: p.display_name,
              icon: 'person-circle-outline',
            }));
    }
    return this._cachedPersonOptions;
  }

  auditMeta(action: string, entityType: string): { icon: string; label: string; entity: string; tone: 'teal' | 'green' | 'warn' | 'bad' } {
    const a = (action || '').toLowerCase();
    const e = (entityType || '').toLowerCase();
    const entityKey = e ? `entity_${e}` : 'entity_record';
    const translatedEntity = tr(this.lang, entityKey);
    const entity =
      translatedEntity !== entityKey
        ? translatedEntity
        : e
          ? e.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
          : this.t('entity_record');

    switch (a) {
      case 'dose_taken':
      case 'take_dose':
        return { icon: 'checkmark-circle-outline', label: this.t('audit_dose_taken'), entity, tone: 'green' };
      case 'dose_snoozed':
      case 'snooze_dose':
        return { icon: 'alarm-outline', label: this.t('audit_dose_snoozed'), entity, tone: 'warn' };
      case 'dose_skipped':
      case 'skip_dose':
        return { icon: 'close-circle-outline', label: this.t('audit_dose_skipped'), entity, tone: 'warn' };
      case 'dose_missed':
        return { icon: 'alert-circle-outline', label: this.t('audit_dose_missed'), entity, tone: 'bad' };
      case 'confirm_and_activate':
        return { icon: 'shield-checkmark-outline', label: this.t('audit_confirm_and_activate'), entity, tone: 'green' };
      case 'upload_and_extract_draft':
        return { icon: 'document-text-outline', label: this.t('audit_upload_and_extract_draft'), entity, tone: 'teal' };
      case 'create_manual_prescription':
      case 'add_manual':
        return { icon: 'medkit-outline', label: this.t('audit_create_manual_prescription'), entity, tone: 'teal' };
      case 'stop_medication':
        return { icon: 'stop-circle-outline', label: this.t('audit_stop_medication'), entity, tone: 'bad' };
      case 'update_medication':
      case 'edit_medication':
        return { icon: 'create-outline', label: this.t('audit_update_medication'), entity, tone: 'teal' };
      case 'update_person':
        return { icon: 'person-circle-outline', label: this.t('audit_update_person'), entity, tone: 'teal' };
      case 'create_person':
        return { icon: 'person-add-outline', label: this.t('audit_create_person'), entity, tone: 'green' };
      case 'invite_member':
      case 'add_member':
        return { icon: 'people-outline', label: this.t('audit_invite_member'), entity, tone: 'teal' };
      case 'grant_consent':
        return { icon: 'lock-open-outline', label: this.t('audit_grant_consent'), entity, tone: 'green' };
      case 'revoke_consent':
        return { icon: 'lock-closed-outline', label: this.t('audit_revoke_consent'), entity, tone: 'bad' };
      case 'add_refill':
        return { icon: 'medkit-outline', label: this.t('audit_add_refill'), entity, tone: 'green' };
      case 'create_appointment':
        return { icon: 'calendar-outline', label: this.t('audit_create_appointment'), entity, tone: 'teal' };
      default: {
        const pretty = a.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) || 'Activity';
        return { icon: 'time-outline', label: pretty, entity, tone: 'teal' };
      }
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
      this.applyProfilePresentation(person);
      const onboardedKey = `pillpal_onboarded_${person.id}`;
      if (person.your_role !== 'viewer' && !localStorage.getItem(onboardedKey) && this.headerMeds.length === 0) {
        this.draftUiMode = this.uiMode;
        this.draftTextScale = this.textScale;
        this.showModePicker = true;
      }
    }
    const [mems, logs] = await Promise.all([
      this.api.listMembers(this.token, this.activePersonId),
      this.api.getAuditLogs(this.token, this.activePersonId),
    ]);
    this.members = mems;
    this.auditLogs = logs;
    await this.loadHeaderAlerts();
    if (person && person.your_role !== 'viewer' && this.headerMeds.length > 0) {
      localStorage.setItem(`pillpal_onboarded_${person.id}`, '1');
      this.showModePicker = false;
    }
  }

  async loadHeaderAlerts(): Promise<void> {
    if (!this.token || !this.activePersonId) return;
    const [notifs, meds] = await Promise.all([
      this.api.listNotifications(this.token).catch(() => [] as NotificationDto[]),
      this.api.listMedications(this.token, this.activePersonId).catch(() => [] as MedicationDto[]),
    ]);
    this.headerNotifications = notifs;
    this.headerMeds = meds;
  }

  private isMedCourseEndedWithStock(m: MedicationDto): boolean {
    const d = new Date();
    const todayStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return Boolean(m.end_date && m.end_date < todayStr && (m.quantity_remaining ?? 0) > 0);
  }

  get lowStockBellItems(): Array<{ med: MedicationDto; tier: 'out' | 'ended' | 'last' | 'low'; badge: string; detail: string }> {
    const out: Array<{ med: MedicationDto; tier: 'out' | 'ended' | 'last' | 'low'; badge: string; detail: string }> = [];
    for (const m of this.headerMeds) {
      if (m.status !== 'active') continue;
      const qty = m.quantity_remaining;
      if (qty === null || qty === undefined) continue;
      const doseUnit = Math.max(1, m.dose_units_per_intake || 1);
      const days = m.days_until_refill ?? 0;

      if (qty <= 0) {
        out.push({
          med: m,
          tier: 'out',
          badge: `0 ${this.t('unitsLeft')}`,
          detail: this.t('outOfStockBadge'),
        });
      } else if (this.isMedCourseEndedWithStock(m)) {
        out.push({
          med: m,
          tier: 'ended',
          badge: `${qty} ${this.t('unitsLeft')}`,
          detail: this.t('courseEndedLeftBadge', { qty }),
        });
      } else if (qty <= doseUnit) {
        out.push({
          med: m,
          tier: 'last',
          badge: `${qty} ${this.t('unitsLeft')}`,
          detail: this.t('lastLeftBadge', { qty }),
        });
      } else if (m.days_until_refill !== null && m.days_until_refill !== undefined && days <= 5) {
        out.push({
          med: m,
          tier: 'low',
          badge: `${days}d`,
          detail: `${qty} ${this.t('unitsLeft')} · ${this.t('runsOutInDays', { days })}`,
        });
      }
    }
    return out;
  }

  get unreadBellAlerts(): NotificationDto[] {
    const lowNames = this.lowStockBellItems.map((x) => x.med.drug_name_as_written.toLowerCase());
    return this.headerNotifications
      .filter((n) => (n.person_id === this.activePersonId || !n.person_id) && !n.acknowledged_at)
      .filter((n) => {
        if (n.category === 'refill_low') {
          const msgLow = (n.message || '').toLowerCase();
          if (lowNames.some((nm) => nm && msgLow.includes(nm))) return false;
        }
        return true;
      })
      .slice(0, 12);
  }

  get notificationBadgeCount(): number {
    return this.lowStockBellItems.length + this.unreadBellAlerts.length;
  }

  async quickRefillFromBell(med: MedicationDto): Promise<void> {
    if (!this.token || this.updatingNotifMedId || this.activePerson?.your_role === 'viewer') return;
    const raw = window.prompt(`Add refill units for ${med.drug_name_as_written}:`, '30');
    const qty = raw ? Number(raw) : 0;
    if (!qty || qty <= 0) return;
    this.updatingNotifMedId = med.id;
    try {
      await this.api.addRefill(this.token, med.id, qty, 'Refilled from Notification Bell');
      this.refreshSeq++;
      await this.loadHeaderAlerts();
      this.statusMsg = `Added ${qty} units to ${med.drug_name_as_written}.`;
    } catch (err: unknown) {
      this.errorMsg = (err as { error?: { detail?: string } })?.error?.detail || 'Could not log refill.';
    } finally {
      this.updatingNotifMedId = null;
    }
  }

  async markCourseDoneFromBell(med: MedicationDto): Promise<void> {
    if (!this.token || this.updatingNotifMedId || this.activePerson?.your_role === 'viewer') return;
    if (!window.confirm(`${med.drug_name_as_written}: ${this.t('markCompletedBtn')}?`)) return;
    this.updatingNotifMedId = med.id;
    try {
      await this.api.updateMedication(this.token, med.id, { status: 'completed' });
      this.refreshSeq++;
      await this.loadHeaderAlerts();
      this.statusMsg = `${med.drug_name_as_written}: ${this.t('courseCompletedMsg')}`;
    } catch (err: unknown) {
      this.errorMsg = (err as { error?: { detail?: string } })?.error?.detail || 'Could not update medication.';
    } finally {
      this.updatingNotifMedId = null;
    }
  }

  async ackBellAlert(notificationId: string): Promise<void> {
    if (!this.token || this.acknowledgingNotifId) return;
    this.acknowledgingNotifId = notificationId;
    try {
      const updated = await this.api.acknowledgeNotification(
        this.token,
        notificationId,
        this.user?.full_name || this.user?.email || 'Family',
      );
      this.headerNotifications = this.headerNotifications.map((n) => (n.id === notificationId ? { ...n, ...updated } : n));
      this.refreshSeq++;
    } catch (err: unknown) {
      this.errorMsg = (err as { error?: { detail?: string } })?.error?.detail || 'Could not acknowledge alert.';
    } finally {
      this.acknowledgingNotifId = null;
    }
  }

  async inviteMember(): Promise<void> {
    if (!this.token || !this.activePersonId || !this.inviteEmail.trim()) return;
    this.errorMsg = null;
    try {
      await this.api.inviteMember(this.token, this.activePersonId, this.inviteEmail.trim(), this.inviteRole, this.inviteRelation);
      this.inviteEmail = '';
      this.showInviteForm = false;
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
    const name = this.activePerson?.display_name || this.user?.full_name || 'Family';
    this.statusMsg = await this.alarms.sendPrivacySafeTestAlarm('8:00 AM', name, this.lang);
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
    this.activeGuide = null;
    this.showNotifications = false;
    this.headerNotifications = [];
    this.headerMeds = [];
    this.showUserProfile = false;
    this.showEmergencyCard = false;
    this.emergencyMeds = [];
    this.showMedChat = false;
    localStorage.removeItem('pillpal_token');
    this.token = null;
    this.user = null;
    this.persons = [];
    this.activePersonId = '';
    this.members = [];
    this.auditLogs = [];
  }
}
