import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AppConfigService } from './app-config.service';
import { DoseSpeechSlot, OfflineAlarmService, RefillAlertCandidate } from './offline-alarm.service';
import { OfflineSyncService } from './offline-sync.service';
import { StandaloneStoreService } from './standalone-store.service';
import { buildDoseSpeech, buildMultiMedTitle, LanguageCode, SPEECH_LOCALES, tr } from '../i18n/translations';

export interface UserDto {
  id: string;
  email: string;
  full_name: string;
  auth_provider: string;
  preferred_language: string;
  timezone: string;
  email_verified?: boolean;
  phone_number?: string | null;
  date_of_birth?: string | null;
  gender?: string | null;
  blood_group?: string | null;
  city?: string | null;
  emergency_contact_name?: string | null;
  emergency_contact_phone?: string | null;
  avatar_url?: string | null;
  last_login_at?: string | null;
  last_login_provider?: string | null;
  last_login_device?: string | null;
  last_login_ip?: string | null;
  previous_login_at?: string | null;
  previous_login_provider?: string | null;
  previous_login_device?: string | null;
  previous_login_ip?: string | null;
}

export interface LoginHistoryItemDto {
  id: string;
  action: string;
  provider: string;
  device?: string | null;
  ip_address?: string | null;
  logged_in_at: string;
}

export interface RegisterResponse {
  access_token?: string | null;
  token_type?: string;
  user: UserDto;
  requires_verification?: boolean;
  message?: string | null;
}

export interface UserProfileUpdatePayload {
  full_name?: string;
  phone_number?: string | null;
  date_of_birth?: string | null;
  gender?: string | null;
  blood_group?: string | null;
  city?: string | null;
  emergency_contact_name?: string | null;
  emergency_contact_phone?: string | null;
  preferred_language?: string;
  avatar_url?: string | null;
}

export interface PersonDto {
  id: string;
  owner_user_id: string;
  display_name: string;
  timezone: string;
  preferred_language: string;
  voice_reminders_enabled: boolean;
  senior_mode: boolean;
  ui_mode?: 'adult' | 'elder' | 'child';
  text_scale?: number;
  your_role: string;
  consent_active: boolean;
  breakfast_time?: string;
  lunch_time?: string;
  dinner_time?: string;
  before_food_offset_minutes?: number;
  after_food_offset_minutes?: number;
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

export interface MedicationDto {
  id: string;
  person_id: string;
  prescription_id?: string;
  drug_name_as_written: string;
  strength: string;
  form: string;
  frequency: string;
  schedule_times: string[];
  food_timing: string;
  duration_days?: number;
  quantity?: number;
  quantity_remaining?: number;
  dose_units_per_intake: number;
  source_snippets: Record<string, string>;
  field_origins: Record<string, string>;
  validation_flags: string[];
  confidence: number;
  needs_confirmation: boolean;
  status: string;
  version: number;
  start_date?: string;
  end_date?: string | null;
  days_until_refill?: number;
  pill_color?: string | null;
  pill_shape?: string | null;
}

export interface ManualMedicationInput {
  drug_name_as_written: string;
  strength?: string;
  form?: string;
  frequency: string;
  schedule_times: string[];
  food_timing: 'before_food' | 'after_food' | 'with_food' | 'unspecified';
  duration_days?: number | null;
  quantity?: number | null;
  dose_units_per_intake?: number;
  pill_color?: string | null;
  pill_shape?: string | null;
}

export interface ManualPrescriptionPayload {
  doctor_name?: string | null;
  medications: ManualMedicationInput[];
  activate_immediately: boolean;
  extraction_provider?: string | null;
}

export interface AssistantMedicationDraftDto {
  drug_name_as_written: string;
  strength: string;
  form: string;
  frequency: string;
  morning: boolean;
  noon: boolean;
  night: boolean;
  schedule_times: string[];
  food_timing: 'before_food' | 'after_food' | 'with_food' | 'unspecified';
  duration_days?: number | null;
  quantity?: number | null;
  dose_units_per_intake: number;
  matched_existing_med_id?: string | null;
  matched_existing_med_name?: string | null;
  action_mode: 'add' | 'refill';
  missing_fields: string[];
  confidence: number;
}

export interface LogActionDraftDto {
  mark_dose_taken: boolean;
  dose_slot?: 'morning' | 'noon' | 'night' | 'all' | null;
  drug_hint?: string | null;
  systolic?: number | null;
  diastolic?: number | null;
  blood_sugar_mg_dl?: number | null;
  sugar_context?: 'fasting' | 'after_meal' | 'random';
  weight_kg?: number | null;
  note?: string | null;
}

export interface LabVitalDraftDto {
  systolic?: number | null;
  diastolic?: number | null;
  blood_sugar_mg_dl?: number | null;
  sugar_context?: string;
  weight_kg?: number | null;
  lab_notes?: string[];
}

export interface AssistantCommitLogResponse {
  doses_marked: number;
  vital_saved?: VitalReadingDto | null;
  message: string;
}

export interface RxDiffItemDto {
  change_type: 'added' | 'strength_changed' | 'schedule_changed' | 'possible_duplicate_salt' | 'unchanged';
  drug_name: string;
  previous_label?: string | null;
  new_label: string;
  summary: string;
}

export interface RxDiffResultDto {
  provider: string;
  summary: string;
  items: RxDiffItemDto[];
}

export interface PreBriefResultDto {
  provider: string;
  summary: string;
  routine_tips: string[];
  weakest_slot?: string | null;
  disclaimer: string;
}

export interface SubscriptionPlanDto {
  code: string;
  billing_cycle: 'free' | 'monthly' | 'quarterly' | 'annual' | string;
  name: string;
  tagline: string;
  price_inr: number;
  price_usd_cents: number;
  price_label_inr: string;
  price_label_usd: string;
  period_suffix?: string | null;
  savings_percent: number;
  highlighted: boolean;
  features: string[];
}

export interface SubscriptionCatalogResponse {
  payment_gateway_configured: boolean;
  gateway_provider: string;
  gateway_status_message: string;
  plans: SubscriptionPlanDto[];
}

export interface CheckoutIntentResponse {
  payment_gateway_configured: boolean;
  gateway_provider: string;
  status: string;
  message: string;
  plan: SubscriptionPlanDto;
}

export const DEFAULT_CARE_PLANS: SubscriptionCatalogResponse = {
  payment_gateway_configured: false,
  gateway_provider: 'none',
  gateway_status_message:
    'Payment gateway is not configured yet. All plans remain unlocked in preview mode until billing credentials are added.',
  plans: [
    {
      code: 'starter_free',
      billing_cycle: 'free',
      name: 'Family Starter',
      tagline: 'Essential daily medicine reminders & local tracking',
      price_inr: 0,
      price_usd_cents: 0,
      price_label_inr: '₹0',
      price_label_usd: '$0',
      period_suffix: 'forever',
      savings_percent: 0,
      highlighted: false,
      features: [
        'Up to 2 family member profiles',
        'Offline lock-screen alarms & spoken voice (8 languages)',
        'Manual & text Rx schedules + vitals tracking',
        'Emergency Medical Card & WhatsApp daily summary',
      ],
    },
    {
      code: 'premium_monthly',
      billing_cycle: 'monthly',
      name: 'Premium Monthly',
      tagline: 'Flexible month-to-month family & AI care',
      price_inr: 149,
      price_usd_cents: 299,
      price_label_inr: '₹149',
      price_label_usd: '$2.99',
      period_suffix: '/ month',
      savings_percent: 0,
      highlighted: false,
      features: [
        'Unlimited family profiles & caregiver consent seats',
        'AI Prescription handwriting & lab report extraction',
        'Talk-to-Log voice assistant & pill photo scanner',
        'Rx change diff, salt alerts & Doctor Pre-Visit Brief',
      ],
    },
    {
      code: 'premium_quarterly',
      billing_cycle: 'quarterly',
      name: 'Premium Quarterly',
      tagline: '3-month continuity for ongoing care & refills',
      price_inr: 379,
      price_usd_cents: 749,
      price_label_inr: '₹379',
      price_label_usd: '$7.49',
      period_suffix: '/ 3 months',
      savings_percent: 15,
      highlighted: false,
      features: [
        'Everything in Premium Monthly',
        'Save 15% compared to monthly billing',
        'Caregiver missed-dose digests & read receipts',
        'Priority backup & 30-day doctor adherence reports',
      ],
    },
    {
      code: 'premium_annual',
      billing_cycle: 'annual',
      name: 'Premium Annual',
      tagline: 'Best value for parents & long-term family care',
      price_inr: 1199,
      price_usd_cents: 2399,
      price_label_inr: '₹1,199',
      price_label_usd: '$23.99',
      period_suffix: '/ year',
      savings_percent: 33,
      highlighted: true,
      features: [
        'Everything in Premium Monthly & Quarterly',
        'Best value — save 33% every year',
        'Full year unlimited AI scans, voice & family sync',
        'Early access to upcoming family care automations',
      ],
    },
  ],
};

export interface AssistantChatResponse {
  intent: 'add_medication' | 'refill' | 'routine_question' | 'log_action' | 'clarify' | 'safety_blocked';
  provider: string;
  blocked: boolean;
  safety_category?: string | null;
  reply: string;
  can_commit_stock: boolean;
  needs_user_confirmation: boolean;
  medications: AssistantMedicationDraftDto[];
  log_draft?: LogActionDraftDto | null;
  missing_fields: string[];
  suggested_chips: string[];
}

export interface AssistantPhotoResponse {
  draft_prescription_id: string;
  signed_image_url?: string | null;
  doctor_name?: string | null;
  raw_ocr_text: string;
  translated_summary: string;
  reply: string;
  provider: string;
  blocked: boolean;
  safety_category?: string | null;
  can_commit_stock: boolean;
  medications: AssistantMedicationDraftDto[];
  vitals_draft?: LabVitalDraftDto | null;
  unclear_notes: string[];
  missing_fields: string[];
}

export interface PrescriptionDto {
  id: string;
  person_id: string;
  source_type: string;
  original_filename?: string;
  signed_image_url?: string;
  doctor_name?: string;
  prescription_date?: string;
  raw_ocr_text?: string;
  extraction_provider: string;
  status: string;
  created_at: string;
  medications: MedicationDto[];
}

export interface DoseEventDto {
  id: string;
  person_id: string;
  medication_id: string;
  drug_name_as_written?: string;
  strength?: string;
  food_timing?: string;
  planned_at: string;
  snoozed_until?: string;
  status: string;
  acted_at?: string;
  note?: string;
  pill_color?: string | null;
  pill_shape?: string | null;
}

export interface AppointmentDto {
  id: string;
  person_id: string;
  kind: 'doctor_visit' | 'lab_test';
  title: string;
  scheduled_at: string;
  location?: string;
  notes?: string;
  status: string;
}

export interface NotificationDto {
  id: string;
  person_id: string;
  channel: string;
  category: string;
  message: string;
  read: boolean;
  created_at: string;
  acknowledged_at?: string | null;
  acknowledged_by_name?: string | null;
}

export interface VitalReadingDto {
  id: string;
  person_id: string;
  systolic?: number | null;
  diastolic?: number | null;
  blood_sugar_mg_dl?: number | null;
  sugar_context?: string | null;
  weight_kg?: number | null;
  note?: string | null;
  recorded_at: string;
}

export interface VitalCreatePayload {
  systolic?: number | null;
  diastolic?: number | null;
  blood_sugar_mg_dl?: number | null;
  sugar_context?: string | null;
  weight_kg?: number | null;
  note?: string | null;
}

export interface AdherenceHistoryDto {
  person_id: string;
  person_name: string;
  disclaimer: string;
  summary: {
    total_events: number;
    taken: number;
    skipped: number;
    missed: number;
    pending: number;
    adherence_rate_percent: number;
  };
  events: DoseEventDto[];
  vitals?: VitalReadingDto[];
}

export interface SafetyCheckResponse {
  category: 'ok' | 'medical_question' | 'emergency';
  blocked: boolean;
  message: string;
  matched_rules: string[];
}

export interface SsoLoginPayload {
  email?: string;
  full_name?: string;
  id_token?: string;
  code?: string;
  code_verifier?: string;
  redirect_uri?: string;
  client_id?: string;
  preferred_language: string;
  timezone: string;
}

/**
 * Unified API client for PillPal across Auth, Care Circle, Prescriptions, Doses, Refills, Appointments, and Safety.
 * Dispatches transparently between the local offline store and the ASP.NET Core backend.
 */
@Injectable({ providedIn: 'root' })
export class PillPalApiService {
  constructor(
    private readonly http: HttpClient,
    private readonly cfg: AppConfigService,
    private readonly store: StandaloneStoreService,
    private readonly alarms: OfflineAlarmService,
    private readonly sync: OfflineSyncService,
  ) {}

  private authHeaders(token: string | null): HttpHeaders {
    return token ? new HttpHeaders({ Authorization: `Bearer ${token}` }) : new HttpHeaders();
  }

  private isOffline(token: string | null): boolean {
    return this.cfg.isStandalone || !!token?.startsWith('local_');
  }

  private async dispatch<T>(token: string | null, offlineFn: () => T | Promise<T>, onlineFn: (headers: HttpHeaders) => Promise<T>): Promise<T> {
    if (this.isOffline(token)) {
      return await offlineFn();
    }
    return await onlineFn(this.authHeaders(token));
  }

  private normalizeSignedUrl(rx: PrescriptionDto): PrescriptionDto {
    if (rx.signed_image_url?.startsWith('/')) {
      rx.signed_image_url = this.cfg.endpoint(rx.signed_image_url);
    }
    return rx;
  }

  // --- Auth & Account ---

  register(payload: { email: string; full_name: string; password: string; preferred_language: string; timezone: string; app_base_url?: string | null }) {
    return this.dispatch<RegisterResponse>(
      null,
      () => this.store.register(payload),
      () => firstValueFrom(this.http.post<RegisterResponse>(this.cfg.endpoint('/api/v1/auth/register'), payload)),
    );
  }

  verifyEmail(token: string) {
    return this.dispatch(
      null,
      () => {
        throw { error: { detail: 'Email link verification applies when connected to PillPal server.' } };
      },
      () => firstValueFrom(this.http.post<{ access_token: string; user: UserDto }>(this.cfg.endpoint('/api/v1/auth/verify-email'), { token })),
    );
  }

  resendVerification(email: string, appBaseUrl?: string) {
    return this.dispatch(
      null,
      () => ({ message: 'Verification emails apply when connected to a PillPal server.' }),
      () =>
        firstValueFrom(
          this.http.post<{ message: string }>(this.cfg.endpoint('/api/v1/auth/resend-verification'), {
            email,
            app_base_url: appBaseUrl ?? null,
          }),
        ),
    );
  }

  login(payload: { email: string; password: string }) {
    return this.dispatch(
      null,
      () => this.store.login(payload),
      () => firstValueFrom(this.http.post<{ access_token: string; user: UserDto }>(this.cfg.endpoint('/api/v1/auth/login'), payload)),
    );
  }

  getSsoConfig() {
    const canProbeBackend =
      !!this.cfg.apiBaseUrl || (typeof window !== 'undefined' && window.location.port === '4200');
    if (!canProbeBackend) {
      return Promise.resolve({
        google_client_id: '',
        microsoft_client_id: '',
        apple_client_id: '',
        dev_simulation_enabled: true,
      });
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

  ssoLogin(provider: 'google' | 'microsoft' | 'apple', payload: SsoLoginPayload) {
    return this.dispatch(
      null,
      () => this.store.ssoLogin(provider, payload),
      () =>
        firstValueFrom(
          this.http.post<{ access_token: string; user: UserDto }>(this.cfg.endpoint(`/api/v1/auth/sso/${provider}`), payload),
        ),
    );
  }

  forgotPassword(email: string, appBaseUrl?: string) {
    return this.dispatch(
      null,
      () => ({ message: 'Offline mode active: password reset applies only when connected to a PillPal server.' }),
      () =>
        firstValueFrom(
          this.http.post<{ message: string }>(this.cfg.endpoint('/api/v1/auth/forgot-password'), {
            email,
            app_base_url: appBaseUrl ?? null,
          }),
        ),
    );
  }

  resetPassword(token: string, newPassword: string, confirmPassword: string) {
    return this.dispatch(
      null,
      () => ({ message: 'Offline mode active: password reset applies only when connected to a PillPal server.' }),
      () =>
        firstValueFrom(
          this.http.post<{ message: string }>(this.cfg.endpoint('/api/v1/auth/reset-password'), {
            token,
            new_password: newPassword,
            confirm_password: confirmPassword,
          }),
        ),
    );
  }

  me(token: string) {
    return this.dispatch(
      token,
      () => this.store.me(token),
      (headers) => firstValueFrom(this.http.get<UserDto>(this.cfg.endpoint('/api/v1/auth/me'), { headers })),
    );
  }

  updateProfile(token: string, payload: UserProfileUpdatePayload) {
    return this.dispatch(
      token,
      () => this.store.updateProfile(token, payload),
      (headers) => firstValueFrom(this.http.patch<UserDto>(this.cfg.endpoint('/api/v1/auth/me'), payload, { headers })),
    );
  }

  getLoginHistory(token: string) {
    return this.dispatch<LoginHistoryItemDto[]>(
      token,
      () => this.store.getLoginHistory(token),
      (headers) => firstValueFrom(this.http.get<LoginHistoryItemDto[]>(this.cfg.endpoint('/api/v1/auth/logins'), { headers })),
    );
  }

  async deleteAccount(token: string): Promise<void> {
    await this.dispatch(
      token,
      () => {
        this.store.deleteAccount(token);
      },
      (headers) => firstValueFrom(this.http.delete<void>(this.cfg.endpoint('/api/v1/auth/account'), { headers })),
    );
  }

  // --- Profiles, Care Circle & Consent ---

  listPersons(token: string) {
    return this.dispatch(
      token,
      () => this.store.listPersons(token),
      (headers) => firstValueFrom(this.http.get<PersonDto[]>(this.cfg.endpoint('/api/v1/persons'), { headers })),
    );
  }

  createPerson(
    token: string,
    payload: {
      display_name: string;
      timezone: string;
      preferred_language: string;
      senior_mode: boolean;
      ui_mode?: 'adult' | 'elder' | 'child';
      text_scale?: number;
    },
  ) {
    return this.dispatch(
      token,
      () => this.store.createPerson(token, payload),
      (headers) => firstValueFrom(this.http.post<PersonDto>(this.cfg.endpoint('/api/v1/persons'), payload, { headers })),
    );
  }

  async updatePerson(token: string, personId: string, payload: Partial<PersonDto>): Promise<PersonDto> {
    const updated = await this.dispatch(
      token,
      () => this.store.updatePerson(personId, payload),
      (headers) => firstValueFrom(this.http.patch<PersonDto>(this.cfg.endpoint(`/api/v1/persons/${personId}`), payload, { headers })),
    );
    if (
      payload.breakfast_time !== undefined ||
      payload.lunch_time !== undefined ||
      payload.dinner_time !== undefined ||
      payload.before_food_offset_minutes !== undefined ||
      payload.after_food_offset_minutes !== undefined
    ) {
      await this.syncPersonAlarms(token, personId);
    }
    return updated;
  }

  listMembers(token: string, personId: string) {
    return this.dispatch(
      token,
      () => this.store.listMembers(personId),
      (headers) => firstValueFrom(this.http.get<CareCircleMemberDto[]>(this.cfg.endpoint(`/api/v1/persons/${personId}/members`), { headers })),
    );
  }

  inviteMember(token: string, personId: string, email: string, role: 'caregiver' | 'viewer', relationship_label: string) {
    return this.dispatch(
      token,
      () => this.store.inviteMember(personId, email, role, relationship_label),
      (headers) =>
        firstValueFrom(
          this.http.post<CareCircleMemberDto>(
            this.cfg.endpoint(`/api/v1/persons/${personId}/members`),
            { email, role, relationship_label },
            { headers },
          ),
        ),
    );
  }

  grantConsent(token: string, personId: string, grantee_user_id: string) {
    return this.dispatch(
      token,
      () => {
        this.store.setConsent(personId, grantee_user_id, true);
        return {};
      },
      (headers) => firstValueFrom(this.http.post(this.cfg.endpoint(`/api/v1/persons/${personId}/consents`), { grantee_user_id }, { headers })),
    );
  }

  revokeConsent(token: string, personId: string, grantee_user_id: string) {
    return this.dispatch(
      token,
      () => {
        this.store.setConsent(personId, grantee_user_id, false);
        return {};
      },
      (headers) =>
        firstValueFrom(this.http.post(this.cfg.endpoint(`/api/v1/persons/${personId}/consents/${grantee_user_id}/revoke`), {}, { headers })),
    );
  }

  getAuditLogs(token: string, personId: string) {
    return this.dispatch(
      token,
      () => this.store.getAuditLogs(personId),
      (headers) => firstValueFrom(this.http.get<AuditLogDto[]>(this.cfg.endpoint(`/api/v1/persons/${personId}/audit-logs`), { headers })),
    );
  }

  // --- Prescriptions & Medications ---

  async uploadPrescription(token: string, personId: string, formData: FormData): Promise<PrescriptionDto> {
    const rx = await this.dispatch(
      token,
      () => this.store.uploadPrescription(personId, formData),
      (headers) =>
        firstValueFrom(
          this.http.post<PrescriptionDto>(this.cfg.endpoint(`/api/v1/persons/${personId}/prescriptions/upload`), formData, { headers }),
        ),
    );
    return this.normalizeSignedUrl(rx);
  }

  async listPrescriptions(token: string, personId: string): Promise<PrescriptionDto[]> {
    const list = await this.dispatch(
      token,
      () => this.store.listPrescriptions(personId),
      (headers) => firstValueFrom(this.http.get<PrescriptionDto[]>(this.cfg.endpoint(`/api/v1/persons/${personId}/prescriptions`), { headers })),
    );
    return list.map((rx) => this.normalizeSignedUrl(rx));
  }

  async updateMedication(token: string, medId: string, payload: Partial<MedicationDto>): Promise<MedicationDto> {
    const updated = await this.dispatch(
      token,
      () => this.store.updateMedication(medId, payload),
      (headers) => firstValueFrom(this.http.patch<MedicationDto>(this.cfg.endpoint(`/api/v1/medications/${medId}`), payload, { headers })),
    );
    if (payload.status === 'completed' || payload.status === 'stopped') {
      this.alarms.clearRefillAlertState(medId);
    }
    void this.syncAllAlarms(token).catch(() => 0);
    return updated;
  }

  async confirmPrescription(token: string, rxId: string): Promise<PrescriptionDto> {
    const rx = await this.dispatch(
      token,
      () => this.store.confirmPrescription(rxId),
      (headers) => firstValueFrom(this.http.post<PrescriptionDto>(this.cfg.endpoint(`/api/v1/prescriptions/${rxId}/confirm`), {}, { headers })),
    );
    await this.syncPersonAlarms(token, rx.person_id);
    return rx;
  }

  /** Kept for existing callers: alarms are always rebuilt for every profile on this phone. */
  async syncPersonAlarms(token: string, _personId?: string): Promise<number> {
    return this.syncAllAlarms(token);
  }

  /**
   * Rebuilds the phone's exact dose alarms from every profile this user can act on
   * (owner/patient and caregiver; read-only viewers do not get alarms).
   * Previously each profile's sync overwrote the previous one, so only one family member had alarms.
   */
  async syncAllAlarms(token: string): Promise<number> {
    if (!token) return 0;
    const storedLang = (typeof localStorage !== 'undefined' ? localStorage.getItem('pillpal_lang') : null) as LanguageCode | null;
    const persons = (await this.listPersons(token)).filter((p) => p.your_role !== 'viewer');
    const lists = await Promise.all(
      persons.map(async (p) => ({
        person: p,
        doses: await this.listDoses(token, p.id).catch(() => [] as DoseEventDto[]),
        meds: await this.listMedications(token, p.id).catch(() => [] as MedicationDto[]),
      })),
    );

    const refillCandidates: RefillAlertCandidate[] = [];
    for (const entry of lists) {
      for (const m of entry.meds) {
        if (m.status !== 'active' || m.quantity_remaining === null || m.quantity_remaining === undefined) continue;
        refillCandidates.push({
          medId: m.id,
          personName: entry.person.display_name,
          drugName: m.drug_name_as_written,
          strength: m.strength,
          form: m.form,
          quantityRemaining: m.quantity_remaining,
          doseUnitsPerIntake: m.dose_units_per_intake || 1,
          daysUntilRefill: m.days_until_refill,
          endDate: m.end_date,
        });
      }
    }
    void this.alarms
      .syncRefillAlerts(refillCandidates, storedLang || (persons[0]?.preferred_language as LanguageCode) || 'en')
      .catch(() => 0);

    const grouped = new Map<string, { at: Date; person: PersonDto; items: Array<{ dose: DoseEventDto; med?: MedicationDto }> }>();
    for (const entry of lists) {
      const medById = new Map(entry.meds.map((m) => [m.id, m]));
      for (const d of entry.doses) {
        if (d.status !== 'pending' && d.status !== 'snoozed') continue;
        const dt = new Date(d.status === 'snoozed' && d.snoozed_until ? d.snoozed_until : d.planned_at);
        const ms = dt.getTime();
        if (!Number.isFinite(ms)) continue;
        const minKey = Math.floor(ms / 60000) * 60000;
        const mapKey = `${entry.person.id}:${minKey}`;
        if (!grouped.has(mapKey)) {
          grouped.set(mapKey, { at: new Date(minKey), person: entry.person, items: [] });
        }
        grouped.get(mapKey)!.items.push({ dose: d, med: medById.get(d.medication_id) });
      }
    }

    const enPluralForms: Record<string, [string, string]> = {
      tablet: ['tablet', 'tablets'],
      capsule: ['capsule', 'capsules'],
      drops: ['drop', 'drops'],
      injection: ['injection', 'injections'],
      inhaler: ['inhaler', 'inhalers'],
    };

    const formatDoseAmount = (med: MedicationDto | undefined, useLang: LanguageCode): string => {
      const form = (med?.form || '').toLowerCase();
      const rawUnits = Number(med?.dose_units_per_intake ?? 1);
      const units = Number.isFinite(rawUnits) && rawUnits > 0 ? rawUnits : 1;
      const qtyText = Number.isInteger(units) ? String(units) : String(Number(units.toFixed(2)));
      if (form in enPluralForms) {
        const [singular, plural] = enPluralForms[form];
        const word = useLang === 'en' ? (units === 1 ? singular : plural) : tr(useLang, `form_${form}`);
        return `${qtyText} ${word}`;
      }
      if (form === 'syrup') {
        const syrupLabel = tr(useLang, 'form_syrup');
        return units === 1 ? syrupLabel : `${qtyText} × ${syrupLabel}`;
      }
      return units === 1 ? '' : `${qtyText}×`;
    };

    const foodKeyFor = (foodTiming?: string): string =>
      foodTiming === 'before_food' || foodTiming === 'empty_stomach'
        ? 'beforeFoodOpt'
        : foodTiming === 'after_food'
          ? 'afterFoodOpt'
          : foodTiming === 'with_food'
            ? 'withFoodOpt'
            : '';

    const formatMedLine = (item: { dose: DoseEventDto; med?: MedicationDto }, useLang: LanguageCode): string => {
      const d = item.dose;
      const m = item.med;
      const base = `${d.drug_name_as_written || m?.drug_name_as_written || 'Medicine'} ${d.strength || m?.strength || ''}`.trim();
      const amount = formatDoseAmount(m, useLang);
      const foodKey = foodKeyFor(d.food_timing || m?.food_timing);
      const food = foodKey ? ` (${tr(useLang, foodKey)})` : '';
      return amount ? `${base} — ${amount}${food}` : `${base}${food}`;
    };

    const formatSpokenItem = (item: { dose: DoseEventDto; med?: MedicationDto }, useLang: LanguageCode): string => {
      const d = item.dose;
      const m = item.med;
      const base = `${d.drug_name_as_written || m?.drug_name_as_written || 'Medicine'} ${d.strength || m?.strength || ''}`.trim();
      const amount = formatDoseAmount(m, useLang).replace('×', ' ');
      const foodKey = foodKeyFor(d.food_timing || m?.food_timing);
      return [base, amount, foodKey ? tr(useLang, foodKey) : ''].filter(Boolean).join(', ');
    };

    const slots: DoseSpeechSlot[] = Array.from(grouped.values()).map(({ at, person, items }) => {
      const lang: LanguageCode = storedLang || (person.preferred_language as LanguageCode) || 'en';
      const clock = at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      const firstBase = `${items[0].dose.drug_name_as_written || items[0].med?.drug_name_as_written || 'Medicine'} ${items[0].dose.strength || items[0].med?.strength || ''}`.trim();
      const title = items.length === 1 ? `PillPal · ${firstBase}` : buildMultiMedTitle(lang, items.length, clock);
      const body =
        items.length === 1
          ? `${clock} · ${formatMedLine(items[0], lang)}`
          : items.map((item) => `• ${formatMedLine(item, lang)}`).join('\n');
      const localizedSpeechMeds = items.map((item) => formatSpokenItem(item, lang)).join('; ');
      const englishSpeechMeds = items.map((item) => formatSpokenItem(item, 'en')).join('; ');
      return {
        at,
        title,
        body,
        speechText: buildDoseSpeech(lang, person.display_name, localizedSpeechMeds),
        speechLocale: SPEECH_LOCALES[lang] || 'en-US',
        fallbackSpeech: buildDoseSpeech('en', person.display_name, englishSpeechMeds),
        speakEnabled: person.voice_reminders_enabled !== false,
        doseIds: items.map((item) => item.dose.id),
      };
    });

    return this.alarms.scheduleUpcomingDoses(slots);
  }

  /** Replays any Taken / Snooze taps made from Android Lock-Screen Alarm UI into API & offline-safe queue. */
  async syncPendingNativeAlarmActions(token: string): Promise<number> {
    if (!token) return 0;
    const pending = await this.alarms.consumePendingNativeActions();
    if (pending.length === 0) return 0;
    let applied = 0;
    for (const item of pending) {
      const action = item.action === 'snooze' ? 'snooze' : 'taken';
      for (const doseId of item.doseIds || []) {
        if (!doseId) continue;
        try {
          await this.actOnDose(token, doseId, action, 15, '', 'Medicine dose', true);
          applied += 1;
        } catch {
          // Dose may already be marked or deleted; continue safely
        }
      }
    }
    if (applied > 0) {
      await this.syncAllAlarms(token).catch(() => 0);
    }
    return applied;
  }

  /** Medicines typed in by the user (name + morning/noon/night + before/after food) — active immediately. */
  async createManualPrescription(token: string, personId: string, payload: ManualPrescriptionPayload): Promise<PrescriptionDto> {
    const rx = await this.dispatch(
      token,
      () => this.store.createManualPrescription(personId, payload),
      (headers) =>
        firstValueFrom(
          this.http.post<PrescriptionDto>(this.cfg.endpoint(`/api/v1/persons/${personId}/prescriptions/manual`), payload, { headers }),
        ),
    );
    if (payload.activate_immediately) {
      await this.syncAllAlarms(token).catch(() => 0);
    }
    return this.normalizeSignedUrl(rx);
  }

  listMedications(token: string, personId: string): Promise<MedicationDto[]> {
    return this.dispatch(
      token,
      () => this.store.listMedications(personId),
      (headers) => firstValueFrom(this.http.get<MedicationDto[]>(this.cfg.endpoint(`/api/v1/persons/${personId}/medications`), { headers })),
    );
  }

  // --- Daily Doses, Refills, Visits, History & Safety ---

  private readCache<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  }

  private writeCache(key: string, val: unknown): void {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      // Ignore quota errors
    }
  }

  private applyQueuedDosesOverlay(personId: string, list: DoseEventDto[]): DoseEventDto[] {
    const queued = this.sync
      .readQueue()
      .filter((x): x is Extract<typeof x, { kind: 'dose_action' }> => x.kind === 'dose_action' && x.personId === personId);
    if (queued.length === 0) return list;
    const byId = new Map(queued.map((q) => [q.doseId, q]));
    return list.map((d) => {
      const q = byId.get(d.id);
      if (!q || q.kind !== 'dose_action') return d;
      return {
        ...d,
        status: q.action === 'taken' ? 'taken' : q.action === 'skip' ? 'skipped' : 'snoozed',
        acted_at: q.action === 'snooze' ? d.acted_at : q.queuedAt,
        snoozed_until: q.action === 'snooze' ? new Date(Date.now() + q.snoozeMinutes * 60000).toISOString() : undefined,
      };
    });
  }

  private applyQueuedVitalsOverlay(personId: string, list: VitalReadingDto[]): VitalReadingDto[] {
    const queued = this.sync.readQueue().filter((x) => x.kind === 'log_vital' && x.personId === personId);
    if (queued.length === 0) return list;
    const pendingRows: VitalReadingDto[] = queued
      .filter((q): q is Extract<typeof q, { kind: 'log_vital' }> => q.kind === 'log_vital')
      .map((q) => ({
        id: `pending_${q.id}`,
        person_id: personId,
        systolic: q.payload.systolic ?? null,
        diastolic: q.payload.diastolic ?? null,
        blood_sugar_mg_dl: q.payload.blood_sugar_mg_dl ?? null,
        sugar_context: q.payload.blood_sugar_mg_dl ? q.payload.sugar_context || 'fasting' : null,
        weight_kg: q.payload.weight_kg ?? null,
        note: q.payload.note ?? null,
        recorded_at: q.queuedAt,
      }))
      .reverse();
    return [...pendingRows, ...list];
  }

  async listDoses(token: string, personId: string): Promise<DoseEventDto[]> {
    if (this.isOffline(token)) {
      return this.store.listDoses(personId);
    }
    const cacheKey = `pillpal_doses_cache_${personId}`;
    if (!this.sync.isOnline) {
      return this.applyQueuedDosesOverlay(personId, this.readCache<DoseEventDto[]>(cacheKey, []));
    }
    try {
      const live = await firstValueFrom(
        this.http.get<DoseEventDto[]>(this.cfg.endpoint(`/api/v1/persons/${personId}/doses?days_ahead=14&days_back=1`), {
          headers: this.authHeaders(token),
        }),
      );
      this.writeCache(cacheKey, live);
      return this.applyQueuedDosesOverlay(personId, live);
    } catch (err) {
      if (this.sync.isNetworkOrOutage(err)) {
        return this.applyQueuedDosesOverlay(personId, this.readCache<DoseEventDto[]>(cacheKey, []));
      }
      throw err;
    }
  }

  async actOnDose(
    token: string,
    doseId: string,
    action: 'taken' | 'snooze' | 'skip',
    snooze_minutes = 15,
    personId = '',
    doseLabel = 'Medicine dose',
    skipAlarmSync = false,
  ): Promise<DoseEventDto> {
    if (this.isOffline(token)) {
      const ev = this.store.actOnDose(doseId, action, snooze_minutes);
      if (!skipAlarmSync) {
        await this.syncAllAlarms(token).catch(() => 0);
      }
      return ev;
    }

    const findCachedDose = (): { pid: string; cached: DoseEventDto[]; existing?: DoseEventDto } => {
      if (personId) {
        const list = this.readCache<DoseEventDto[]>(`pillpal_doses_cache_${personId}`, []);
        return { pid: personId, cached: list, existing: list.find((d) => d.id === doseId) };
      }
      if (typeof localStorage !== 'undefined') {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i) || '';
          if (!k.startsWith('pillpal_doses_cache_')) continue;
          const list = this.readCache<DoseEventDto[]>(k, []);
          const found = list.find((d) => d.id === doseId);
          if (found) {
            return { pid: k.replace('pillpal_doses_cache_', ''), cached: list, existing: found };
          }
        }
      }
      return { pid: '', cached: [] };
    };

    const queueOptimistically = (): DoseEventDto => {
      const { pid: foundPid, cached, existing } = findCachedDose();
      const pid = personId || existing?.person_id || foundPid;
      const label = existing ? `${existing.drug_name_as_written || ''} ${existing.strength || ''}`.trim() : doseLabel;
      this.sync.enqueueDoseAction(pid, doseId, action, snooze_minutes, `${label} (${action})`);
      const optimistic: DoseEventDto = existing
        ? {
            ...existing,
            status: action === 'taken' ? 'taken' : action === 'skip' ? 'skipped' : 'snoozed',
            acted_at: action === 'snooze' ? existing.acted_at : new Date().toISOString(),
            snoozed_until: action === 'snooze' ? new Date(Date.now() + snooze_minutes * 60000).toISOString() : undefined,
          }
        : {
            id: doseId,
            person_id: pid,
            medication_id: '',
            planned_at: new Date().toISOString(),
            status: action === 'taken' ? 'taken' : action === 'skip' ? 'skipped' : 'snoozed',
            acted_at: new Date().toISOString(),
          };
      if (pid && cached.length > 0) {
        this.writeCache(
          `pillpal_doses_cache_${pid}`,
          cached.map((d) => (d.id === doseId ? optimistic : d)),
        );
      }
      return optimistic;
    };

    if (!this.sync.isOnline) {
      return queueOptimistically();
    }

    try {
      const ev = await firstValueFrom(
        this.http.post<DoseEventDto>(
          this.cfg.endpoint(`/api/v1/doses/${doseId}/action`),
          { action, snooze_minutes },
          { headers: this.authHeaders(token) },
        ),
      );
      if (!skipAlarmSync) {
        await this.syncAllAlarms(token).catch(() => 0);
      }
      return ev;
    } catch (err) {
      if (this.sync.isNetworkOrOutage(err)) {
        return queueOptimistically();
      }
      throw err;
    }
  }

  async addRefill(token: string, medId: string, quantity_added: number, note?: string): Promise<void> {
    await this.dispatch<void>(
      token,
      () => {
        this.store.addRefill(medId, quantity_added);
      },
      (headers) => firstValueFrom(this.http.post<void>(this.cfg.endpoint(`/api/v1/medications/${medId}/refill`), { quantity_added, note }, { headers })),
    );
    this.alarms.clearRefillAlertState(medId);
    void this.syncAllAlarms(token).catch(() => 0);
  }

  listAppointments(token: string, personId: string): Promise<AppointmentDto[]> {
    return this.dispatch(
      token,
      () => this.store.listAppointments(personId),
      (headers) => firstValueFrom(this.http.get<AppointmentDto[]>(this.cfg.endpoint(`/api/v1/persons/${personId}/appointments`), { headers })),
    );
  }

  createAppointment(
    token: string,
    personId: string,
    payload: { kind: 'doctor_visit' | 'lab_test'; title: string; scheduled_at: string },
  ): Promise<AppointmentDto> {
    return this.dispatch(
      token,
      () => this.store.createAppointment(personId, payload),
      (headers) =>
        firstValueFrom(this.http.post<AppointmentDto>(this.cfg.endpoint(`/api/v1/persons/${personId}/appointments`), payload, { headers })),
    );
  }

  listNotifications(token: string): Promise<NotificationDto[]> {
    return this.dispatch(
      token,
      () => this.store.listNotifications(),
      (headers) => firstValueFrom(this.http.get<NotificationDto[]>(this.cfg.endpoint('/api/v1/notifications'), { headers })),
    );
  }

  acknowledgeNotification(token: string, notificationId: string, actorName = 'Caregiver'): Promise<NotificationDto> {
    return this.dispatch(
      token,
      () => this.store.acknowledgeNotification(notificationId, actorName),
      (headers) =>
        firstValueFrom(
          this.http.post<NotificationDto>(this.cfg.endpoint(`/api/v1/notifications/${notificationId}/acknowledge`), {}, { headers }),
        ),
    );
  }

  sendCaregiverDigest(token: string, personId: string): Promise<NotificationDto[]> {
    return this.dispatch(
      token,
      () => this.store.sendCaregiverDigest(personId),
      (headers) =>
        firstValueFrom(
          this.http.post<NotificationDto[]>(this.cfg.endpoint(`/api/v1/persons/${personId}/caregiver-digest`), {}, { headers }),
        ),
    );
  }

  async runSchedulerTick(token: string): Promise<void> {
    await this.dispatch<void>(
      token,
      () => {
        this.store.runSchedulerTick();
      },
      (headers) => firstValueFrom(this.http.post<void>(this.cfg.endpoint('/api/v1/scheduler/tick'), {}, { headers })),
    );
  }

  getHistory(token: string, personId: string): Promise<AdherenceHistoryDto> {
    return this.dispatch(
      token,
      () => this.store.getHistory(personId),
      (headers) =>
        firstValueFrom(this.http.get<AdherenceHistoryDto>(this.cfg.endpoint(`/api/v1/persons/${personId}/history?days=30`), { headers })),
    );
  }

  async listVitals(token: string, personId: string): Promise<VitalReadingDto[]> {
    if (this.isOffline(token)) {
      return this.store.listVitals(personId);
    }
    const cacheKey = `pillpal_vitals_cache_${personId}`;
    if (!this.sync.isOnline) {
      return this.applyQueuedVitalsOverlay(personId, this.readCache<VitalReadingDto[]>(cacheKey, []));
    }
    try {
      const live = await firstValueFrom(
        this.http.get<VitalReadingDto[]>(this.cfg.endpoint(`/api/v1/persons/${personId}/vitals`), {
          headers: this.authHeaders(token),
        }),
      );
      this.writeCache(cacheKey, live);
      return this.applyQueuedVitalsOverlay(personId, live);
    } catch (err) {
      if (this.sync.isNetworkOrOutage(err)) {
        return this.applyQueuedVitalsOverlay(personId, this.readCache<VitalReadingDto[]>(cacheKey, []));
      }
      throw err;
    }
  }

  async addVital(token: string, personId: string, payload: VitalCreatePayload): Promise<VitalReadingDto> {
    if (this.isOffline(token)) {
      return this.store.addVital(personId, payload);
    }

    const queueVital = (): VitalReadingDto => {
      const parts = [
        payload.systolic && payload.diastolic ? `BP ${payload.systolic}/${payload.diastolic}` : '',
        payload.blood_sugar_mg_dl ? `Sugar ${payload.blood_sugar_mg_dl}` : '',
        payload.weight_kg ? `${payload.weight_kg} kg` : '',
      ].filter(Boolean);
      const item = this.sync.enqueueVital(personId, payload, parts.join(' · ') || 'Vitals reading');
      return {
        id: `pending_${item.id}`,
        person_id: personId,
        systolic: payload.systolic ?? null,
        diastolic: payload.diastolic ?? null,
        blood_sugar_mg_dl: payload.blood_sugar_mg_dl ?? null,
        sugar_context: payload.blood_sugar_mg_dl ? payload.sugar_context || 'fasting' : null,
        weight_kg: payload.weight_kg ?? null,
        note: payload.note ?? null,
        recorded_at: item.queuedAt,
      };
    };

    if (!this.sync.isOnline) {
      return queueVital();
    }

    try {
      return await firstValueFrom(
        this.http.post<VitalReadingDto>(this.cfg.endpoint(`/api/v1/persons/${personId}/vitals`), payload, {
          headers: this.authHeaders(token),
        }),
      );
    } catch (err) {
      if (this.sync.isNetworkOrOutage(err)) {
        return queueVital();
      }
      throw err;
    }
  }

  async flushSyncQueue(token: string): Promise<{ synced: number; conflicts: number }> {
    if (!token || this.isOffline(token) || !this.sync.isOnline) {
      return { synced: 0, conflicts: 0 };
    }
    const queue = this.sync.readQueue();
    if (queue.length === 0) return { synced: 0, conflicts: 0 };

    this.sync.setSyncing(true);
    let synced = 0;
    let conflicts = 0;
    try {
      const headers = this.authHeaders(token);
      for (const item of queue) {
        try {
          if (item.kind === 'dose_action') {
            await firstValueFrom(
              this.http.post<DoseEventDto>(
                this.cfg.endpoint(`/api/v1/doses/${item.doseId}/action`),
                { action: item.action, snooze_minutes: item.snoozeMinutes },
                { headers },
              ),
            );
          } else {
            await firstValueFrom(
              this.http.post<VitalReadingDto>(this.cfg.endpoint(`/api/v1/persons/${item.personId}/vitals`), item.payload, {
                headers,
              }),
            );
          }
          this.sync.removeFromQueue(item.id);
          synced += 1;
        } catch (err) {
          if (this.sync.isConflictError(err)) {
            const detail = (err as { error?: { detail?: string }; status?: number })?.error?.detail;
            const status = (err as { status?: number })?.status;
            this.sync.recordConflict(item, detail || `Server conflict (HTTP ${status || '409'})`);
            conflicts += 1;
          } else if (this.sync.isNetworkOrOutage(err)) {
            break;
          } else {
            const detail = (err as { error?: { detail?: string }; message?: string })?.error?.detail || 'Rejected by server';
            this.sync.recordConflict(item, detail);
            conflicts += 1;
          }
        }
      }
    } finally {
      this.sync.setSyncing(false, synced > 0);
    }
    return { synced, conflicts };
  }

  async deleteVital(token: string, vitalId: string): Promise<void> {
    await this.dispatch<void>(
      token,
      () => {
        this.store.deleteVital(vitalId);
      },
      (headers) => firstValueFrom(this.http.delete<void>(this.cfg.endpoint(`/api/v1/vitals/${vitalId}`), { headers })),
    );
  }

  downloadHistoryCsv(token: string, personId: string): Promise<Blob> {
    return this.dispatch(
      token,
      () => {
        const hist = this.store.getHistory(personId);
        const rows = [
          'Planned Time,Medicine,Strength,Status',
          ...hist.events.map((e) => `"${e.planned_at}","${e.drug_name_as_written || ''}","${e.strength || ''}","${e.status}"`),
        ];
        return new Blob([rows.join('\n')], { type: 'text/csv' });
      },
      (headers) =>
        firstValueFrom(this.http.get(this.cfg.endpoint(`/api/v1/persons/${personId}/history?days=30&export=csv`), { headers, responseType: 'blob' })),
    );
  }

  safetyCheck(token: string, text: string): Promise<SafetyCheckResponse> {
    return this.dispatch(
      token,
      () => this.store.safetyCheck(text),
      (headers) => firstValueFrom(this.http.post<SafetyCheckResponse>(this.cfg.endpoint('/api/v1/safety/check'), { text }, { headers })),
    );
  }

  assistantChat(
    token: string,
    personId: string,
    payload: { message: string; language: string; ocr_context?: string | null },
  ): Promise<AssistantChatResponse> {
    return this.dispatch(
      token,
      () => this.store.assistantChat(personId, payload),
      (headers) =>
        firstValueFrom(
          this.http.post<AssistantChatResponse>(
            this.cfg.endpoint(`/api/v1/persons/${personId}/assistant/chat`),
            payload,
            { headers },
          ),
        ),
    );
  }

  async assistantPhoto(
    token: string,
    personId: string,
    formData: FormData,
    language: string,
    message = '',
  ): Promise<AssistantPhotoResponse> {
    const res = await this.dispatch(
      token,
      () => this.store.assistantPhoto(personId, formData, language, message),
      (headers) =>
        firstValueFrom(
          this.http.post<AssistantPhotoResponse>(
            this.cfg.endpoint(`/api/v1/persons/${personId}/assistant/photo`),
            formData,
            { headers },
          ),
        ),
    );
    if (res.signed_image_url && res.signed_image_url.startsWith('/')) {
      return { ...res, signed_image_url: this.cfg.endpoint(res.signed_image_url) };
    }
    return res;
  }

  async confirmAssistantPhotoDraft(
    token: string,
    rxId: string,
    payload: { doctor_name?: string | null; medications: ManualMedicationInput[]; extraction_provider?: string | null },
  ): Promise<PrescriptionDto> {
    const rx = await this.dispatch(
      token,
      () => this.store.confirmAssistantPhotoDraft(rxId, payload),
      (headers) =>
        firstValueFrom(
          this.http.post<PrescriptionDto>(
            this.cfg.endpoint(`/api/v1/prescriptions/${rxId}/confirm-chat`),
            payload,
            { headers },
          ),
        ),
    );
    await this.syncAllAlarms(token).catch(() => 0);
    return this.normalizeSignedUrl(rx);
  }

  async discardAssistantDraft(token: string, rxId: string): Promise<void> {
    await this.dispatch<void>(
      token,
      () => {
        this.store.discardAssistantDraft(rxId);
      },
      (headers) =>
        firstValueFrom(
          this.http.delete<void>(this.cfg.endpoint(`/api/v1/prescriptions/${rxId}/draft`), { headers }),
        ),
    );
  }

  async commitAssistantLog(token: string, personId: string, payload: LogActionDraftDto): Promise<AssistantCommitLogResponse> {
    const res = await this.dispatch(
      token,
      () => this.store.commitAssistantLog(personId, payload),
      (headers) =>
        firstValueFrom(
          this.http.post<AssistantCommitLogResponse>(this.cfg.endpoint(`/api/v1/persons/${personId}/assistant/commit-log`), payload, { headers }),
        ),
    );
    await this.syncAllAlarms(token).catch(() => 0);
    return res;
  }

  getPrescriptionDiff(token: string, personId: string, rxId: string, lang = 'en'): Promise<RxDiffResultDto> {
    return this.dispatch(
      token,
      () => this.store.getPrescriptionDiff(personId, rxId, lang),
      (headers) =>
        firstValueFrom(
          this.http.get<RxDiffResultDto>(this.cfg.endpoint(`/api/v1/persons/${personId}/prescriptions/${rxId}/diff?lang=${encodeURIComponent(lang)}`), { headers }),
        ),
    );
  }

  getPreVisitInsights(token: string, personId: string, lang = 'en'): Promise<PreBriefResultDto> {
    return this.dispatch(
      token,
      () => this.store.getPreVisitInsights(personId, lang),
      (headers) =>
        firstValueFrom(
          this.http.get<PreBriefResultDto>(this.cfg.endpoint(`/api/v1/persons/${personId}/insights?days=30&lang=${encodeURIComponent(lang)}`), { headers }),
        ),
    );
  }

  async getCarePlans(): Promise<SubscriptionCatalogResponse> {
    if (this.cfg.isStandalone) return DEFAULT_CARE_PLANS;
    try {
      return await firstValueFrom(this.http.get<SubscriptionCatalogResponse>(this.cfg.endpoint('/api/v1/plans')));
    } catch {
      return DEFAULT_CARE_PLANS;
    }
  }

  async createCheckoutIntent(
    token: string | null,
    plan: SubscriptionPlanDto,
    currency: 'INR' | 'USD' = 'INR',
  ): Promise<CheckoutIntentResponse> {
    if (this.isOffline(token) || !token) {
      return {
        payment_gateway_configured: false,
        gateway_provider: 'none',
        status: 'payment_gateway_not_configured',
        message: `Selected ${plan.name} (${currency === 'INR' ? plan.price_label_inr : plan.price_label_usd} ${plan.period_suffix || ''}). Payment gateway is not configured yet — checkout is disabled for now.`,
        plan,
      };
    }
    try {
      return await firstValueFrom(
        this.http.post<CheckoutIntentResponse>(
          this.cfg.endpoint('/api/v1/plans/checkout-intent'),
          { plan_code: plan.code, currency },
          { headers: this.authHeaders(token) },
        ),
      );
    } catch {
      return {
        payment_gateway_configured: false,
        gateway_provider: 'none',
        status: 'payment_gateway_not_configured',
        message: `Selected ${plan.name}. Payment gateway is not configured yet — checkout is in preview mode.`,
        plan,
      };
    }
  }
}
