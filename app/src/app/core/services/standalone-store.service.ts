import { Injectable } from '@angular/core';
import {
  AdherenceHistoryDto,
  AppointmentDto,
  AssistantChatResponse,
  AssistantCommitLogResponse,
  AssistantMedicationDraftDto,
  AssistantPhotoResponse,
  AuditLogDto,
  CareCircleMemberDto,
  DoseEventDto,
  LabVitalDraftDto,
  LogActionDraftDto,
  LoginHistoryItemDto,
  ManualMedicationInput,
  ManualPrescriptionPayload,
  MedicationDto,
  NotificationDto,
  PersonDto,
  PreBriefResultDto,
  PrescriptionDto,
  RegisterResponse,
  RxDiffItemDto,
  RxDiffResultDto,
  SafetyCheckResponse,
  UserDto,
  VitalCreatePayload,
  VitalReadingDto,
} from './pillpal-api.service';

interface StandaloneDb {
  users: Array<UserDto & { password?: string }>;
  persons: PersonDto[];
  members: Record<string, CareCircleMemberDto[]>;
  prescriptions: PrescriptionDto[];
  doses: DoseEventDto[];
  appointments: AppointmentDto[];
  notifications: NotificationDto[];
  auditLogs: Array<AuditLogDto & { person_id?: string }>;
  loginLogs?: Array<LoginHistoryItemDto & { user_id: string }>;
  vitals?: VitalReadingDto[];
}

@Injectable({ providedIn: 'root' })
export class StandaloneStoreService {
  private readonly storageKey = 'pillpal_standalone_db_v2';

  private load(): StandaloneDb {
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StandaloneDb>;
        return {
          users: parsed.users || [],
          persons: parsed.persons || [],
          members: parsed.members || {},
          prescriptions: parsed.prescriptions || [],
          doses: parsed.doses || [],
          appointments: parsed.appointments || [],
          notifications: parsed.notifications || [],
          auditLogs: parsed.auditLogs || [],
          loginLogs: parsed.loginLogs || [],
          vitals: parsed.vitals || [],
        };
      }
    } catch {
      // ignore corrupted local storage
    }
    return { users: [], persons: [], members: {}, prescriptions: [], doses: [], appointments: [], notifications: [], auditLogs: [], loginLogs: [], vitals: [] };
  }

  private recordOfflineLogin(db: StandaloneDb, user: UserDto, provider: string, action: string): void {
    if (user.last_login_at) {
      user.previous_login_at = user.last_login_at;
      user.previous_login_provider = user.last_login_provider;
      user.previous_login_device = user.last_login_device;
      user.previous_login_ip = user.last_login_ip;
    }
    const now = new Date().toISOString();
    const device = 'Offline App';
    user.last_login_at = now;
    user.last_login_provider = provider;
    user.last_login_device = device;
    user.last_login_ip = 'local';
    if (!db.loginLogs) db.loginLogs = [];
    db.loginLogs.unshift({
      id: this.uid(),
      user_id: user.id,
      action,
      provider,
      device,
      ip_address: 'local',
      logged_in_at: now,
    });
    if (db.loginLogs.length > 50) db.loginLogs = db.loginLogs.slice(0, 50);
  }

  private save(db: StandaloneDb): void {
    localStorage.setItem(this.storageKey, JSON.stringify(db));
  }

  private uid(): string {
    return typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `id_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }

  private audit(db: StandaloneDb, personId: string | undefined, entityType: string, entityId: string, action: string): void {
    db.auditLogs.unshift({
      id: this.uid(),
      person_id: personId,
      entity_type: entityType,
      entity_id: entityId,
      action,
      created_at: new Date().toISOString(),
    });
  }

  register(payload: { email: string; full_name: string; password: string; preferred_language: string; timezone: string }): RegisterResponse {
    const db = this.load();
    const email = payload.email.trim().toLowerCase();
    if (db.users.find((u) => u.email === email)) throw { error: { detail: 'An account with this email already exists.' } };
    const user: UserDto & { password?: string } = {
      id: this.uid(),
      email,
      full_name: payload.full_name.trim(),
      auth_provider: 'email',
      preferred_language: payload.preferred_language,
      timezone: payload.timezone,
      email_verified: true,
      password: payload.password,
    };
    db.users.push(user);
    this.recordOfflineLogin(db, user, 'email', 'register_email');
    this.save(db);
    return { access_token: `local_${user.id}`, token_type: 'bearer', user, requires_verification: false, message: null };
  }

  login(payload: { email: string; password: string }) {
    const db = this.load();
    const email = payload.email.trim().toLowerCase();
    const user = db.users.find((u) => u.email === email && u.password === payload.password);
    if (!user) throw { error: { detail: 'Invalid email or password.' } };
    this.recordOfflineLogin(db, user, 'email', 'login_email');
    this.save(db);
    return { access_token: `local_${user.id}`, user };
  }

  ssoLogin(provider: 'google' | 'microsoft' | 'apple', payload: { email?: string; full_name?: string; preferred_language: string; timezone: string }) {
    const db = this.load();
    const email = (payload.email || `${provider}.family@pillpal.local`).trim().toLowerCase();
    let user = db.users.find((u) => u.email === email);
    let action = 'login_sso';
    if (!user) {
      user = {
        id: this.uid(),
        email,
        full_name: payload.full_name?.trim() || `Family User (${provider})`,
        auth_provider: provider,
        preferred_language: payload.preferred_language,
        timezone: payload.timezone,
      };
      db.users.push(user);
      action = 'register_sso';
    }
    this.recordOfflineLogin(db, user, provider, action);
    this.save(db);
    return { access_token: `local_${user.id}`, user };
  }

  getLoginHistory(token: string): LoginHistoryItemDto[] {
    const db = this.load();
    const userId = token.replace(/^local_/, '');
    return (db.loginLogs || []).filter((l) => l.user_id === userId).slice(0, 20);
  }

  me(token: string): UserDto {
    const db = this.load();
    const userId = token.replace(/^local_/, '');
    const found = db.users.find((u) => u.id === userId);
    if (!found) throw { error: { detail: 'Session expired' } };
    return found;
  }

  updateProfile(token: string, payload: Partial<UserDto>): UserDto {
    const db = this.load();
    const userId = token.replace(/^local_/, '');
    const idx = db.users.findIndex((u) => u.id === userId);
    if (idx < 0) throw { error: { detail: 'Session expired' } };
    const cur = db.users[idx];
    db.users[idx] = {
      ...cur,
      ...(payload.full_name !== undefined ? { full_name: payload.full_name } : {}),
      ...(payload.phone_number !== undefined ? { phone_number: payload.phone_number } : {}),
      ...(payload.date_of_birth !== undefined ? { date_of_birth: payload.date_of_birth } : {}),
      ...(payload.gender !== undefined ? { gender: payload.gender } : {}),
      ...(payload.blood_group !== undefined ? { blood_group: payload.blood_group } : {}),
      ...(payload.city !== undefined ? { city: payload.city } : {}),
      ...(payload.emergency_contact_name !== undefined ? { emergency_contact_name: payload.emergency_contact_name } : {}),
      ...(payload.emergency_contact_phone !== undefined ? { emergency_contact_phone: payload.emergency_contact_phone } : {}),
      ...(payload.preferred_language !== undefined ? { preferred_language: payload.preferred_language } : {}),
      ...(payload.avatar_url !== undefined ? { avatar_url: payload.avatar_url } : {}),
    };
    this.save(db);
    return db.users[idx];
  }

  deleteAccount(token: string): void {
    const db = this.load();
    const userId = token.replace(/^local_/, '');
    db.users = db.users.filter((u) => u.id !== userId);
    const ownedIds = new Set(db.persons.filter((p) => p.owner_user_id === userId).map((p) => p.id));
    db.persons = db.persons.filter((p) => p.owner_user_id !== userId);
    db.prescriptions = db.prescriptions.filter((r) => !ownedIds.has(r.person_id));
    db.doses = db.doses.filter((d) => !ownedIds.has(d.person_id));
    db.appointments = db.appointments.filter((a) => !ownedIds.has(a.person_id));
    this.save(db);
  }

  private withMealDefaults(p: PersonDto): PersonDto {
    const uiMode = p.ui_mode || (p.senior_mode ? 'elder' : 'adult');
    return {
      ...p,
      ui_mode: uiMode,
      senior_mode: uiMode === 'elder',
      text_scale: p.text_scale && p.text_scale > 0 ? p.text_scale : 1.0,
      breakfast_time: p.breakfast_time || '08:00',
      lunch_time: p.lunch_time || '13:00',
      dinner_time: p.dinner_time || '20:00',
      before_food_offset_minutes: p.before_food_offset_minutes ?? 30,
      after_food_offset_minutes: p.after_food_offset_minutes ?? 30,
    };
  }

  listPersons(token: string): PersonDto[] {
    const user = this.me(token);
    return this.load().persons.filter((p) => p.owner_user_id === user.id).map((p) => this.withMealDefaults(p));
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
  ): PersonDto {
    const user = this.me(token);
    const db = this.load();
    const uiMode = payload.ui_mode || (payload.senior_mode ? 'elder' : 'adult');
    const person: PersonDto = this.withMealDefaults({
      id: this.uid(),
      owner_user_id: user.id,
      display_name: payload.display_name.trim(),
      timezone: payload.timezone,
      preferred_language: payload.preferred_language,
      voice_reminders_enabled: true,
      senior_mode: uiMode === 'elder',
      ui_mode: uiMode,
      text_scale: payload.text_scale ?? (uiMode === 'elder' ? 1.15 : 1.0),
      your_role: 'patient',
      consent_active: true,
    });
    db.persons.push(person);
    db.members[person.id] = [
      {
        id: this.uid(),
        user_id: user.id,
        email: user.email,
        full_name: user.full_name,
        role: 'patient',
        relationship_label: 'self',
        consent_active: true,
      },
    ];
    this.audit(db, person.id, 'person', person.id, 'create_person');
    this.save(db);
    return person;
  }

  updatePerson(personId: string, payload: Partial<PersonDto>): PersonDto {
    const db = this.load();
    const person = db.persons.find((p) => p.id === personId);
    if (!person) throw { error: { detail: 'Profile not found' } };
    const mealChanged =
      payload.breakfast_time !== undefined ||
      payload.lunch_time !== undefined ||
      payload.dinner_time !== undefined ||
      payload.before_food_offset_minutes !== undefined ||
      payload.after_food_offset_minutes !== undefined;
    Object.assign(person, payload);
    if (payload.ui_mode !== undefined) {
      person.ui_mode = payload.ui_mode;
      person.senior_mode = payload.ui_mode === 'elder';
    } else if (payload.senior_mode !== undefined) {
      person.ui_mode = payload.senior_mode ? 'elder' : (person.ui_mode === 'elder' ? 'adult' : person.ui_mode);
    }
    const normalized = this.withMealDefaults(person);
    Object.assign(person, normalized);

    if (mealChanged) {
      const now = Date.now();
      db.doses = db.doses.filter((d) => !(d.person_id === personId && d.status === 'pending' && new Date(d.planned_at).getTime() >= now));
      const activeMeds = db.prescriptions.filter((r) => r.person_id === personId).flatMap((r) => r.medications).filter((m) => m.status === 'active');
      for (const med of activeMeds) {
        this.generateDosesForMed(db, med, person);
      }
    }

    this.audit(db, personId, 'person', personId, 'update_person');
    this.save(db);
    return person;
  }

  listMembers(personId: string): CareCircleMemberDto[] {
    return this.load().members[personId] || [];
  }

  inviteMember(personId: string, email: string, role: 'caregiver' | 'viewer', relationship_label: string): CareCircleMemberDto {
    const db = this.load();
    const list = db.members[personId] || [];
    const member: CareCircleMemberDto = {
      id: this.uid(),
      user_id: this.uid(),
      email: email.trim().toLowerCase(),
      full_name: email.split('@')[0],
      role,
      relationship_label,
      consent_active: false,
    };
    list.push(member);
    db.members[personId] = list;
    this.audit(db, personId, 'care_circle_member', member.user_id, 'invite_member');
    this.save(db);
    return member;
  }

  setConsent(personId: string, granteeUserId: string, active: boolean): void {
    const db = this.load();
    const list = db.members[personId] || [];
    const target = list.find((m) => m.user_id === granteeUserId);
    if (target) target.consent_active = active;
    this.audit(db, personId, 'consent', granteeUserId, active ? 'grant_consent' : 'revoke_consent');
    this.save(db);
  }

  getAuditLogs(personId: string): AuditLogDto[] {
    return this.load().auditLogs.filter((l) => l.person_id === personId).slice(0, 50);
  }

  async uploadPrescription(personId: string, formData: FormData): Promise<PrescriptionDto> {
    const db = this.load();
    const file = formData.get('file') as File | null;
    const textOverride = (formData.get('ocr_text_override') as string | null) || '';
    let imageDataUrl: string | undefined;
    let rawText = textOverride.trim();

    if (file) {
      if (file.type === 'text/plain' && !rawText) {
        rawText = await file.text();
      } else if (file.type.startsWith('image/')) {
        imageDataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.readAsDataURL(file);
        });
      }
    }

    const rxId = this.uid();
    const meds = this.parseTextToMeds(personId, rxId, rawText);
    this.parseAppointments(db, personId, rawText);
    const docMatch = rawText.match(/\bDr\.?\s+[A-Z][A-Za-z.\s]{2,36}/);
    const rx: PrescriptionDto = {
      id: rxId,
      person_id: personId,
      source_type: file?.type === 'application/pdf' ? 'pdf' : 'photo',
      original_filename: file?.name,
      signed_image_url: imageDataUrl,
      doctor_name: docMatch ? docMatch[0].split('\n')[0].trim() : undefined,
      raw_ocr_text: rawText,
      extraction_provider: 'offline_device_parser',
      status: 'draft',
      created_at: new Date().toISOString(),
      medications: meds,
    };
    db.prescriptions.unshift(rx);
    this.audit(db, personId, 'prescription', rx.id, 'upload_and_extract_draft');
    this.save(db);
    return rx;
  }

  listPrescriptions(personId: string): PrescriptionDto[] {
    return this.load().prescriptions.filter((r) => r.person_id === personId);
  }

  listMedications(personId: string): MedicationDto[] {
    const db = this.load();
    return db.prescriptions
      .filter((r) => r.person_id === personId)
      .flatMap((r) => r.medications)
      .map((m) => ({ ...m, days_until_refill: this.calcRefillDays(m) }));
  }

  updateMedication(medId: string, payload: Partial<MedicationDto>): MedicationDto {
    const db = this.load();
    for (const rx of db.prescriptions) {
      const med = rx.medications.find((m) => m.id === medId);
      if (med) {
        Object.assign(med, payload);
        if (payload.quantity !== undefined && payload.quantity_remaining === undefined) {
          med.quantity_remaining = payload.quantity;
        }
        med.version += 1;
        med.validation_flags = med.strength ? [] : ['unverified_or_missing_strength'];
        const now = Date.now();
        db.doses = db.doses.filter((d) => !(d.medication_id === med.id && d.status === 'pending' && new Date(d.planned_at).getTime() >= now));
        if (med.status === 'active') {
          const person = this.withMealDefaults(db.persons.find((p) => p.id === rx.person_id) || ({} as PersonDto));
          this.generateDosesForMed(db, med, person);
        }
        this.audit(db, rx.person_id, 'medication', med.id, 'edit_medication');
        this.save(db);
        return { ...med, days_until_refill: this.calcRefillDays(med) };
      }
    }
    throw { error: { detail: 'Medication not found' } };
  }

  confirmPrescription(rxId: string): PrescriptionDto {
    const db = this.load();
    const rx = db.prescriptions.find((r) => r.id === rxId);
    if (!rx) throw { error: { detail: 'Prescription not found' } };
    rx.status = 'confirmed';
    const person = this.withMealDefaults(db.persons.find((p) => p.id === rx.person_id) || ({} as PersonDto));
    const todayStr = this.localDateStr(new Date());
    for (const med of rx.medications) {
      med.status = 'active';
      med.needs_confirmation = false;
      med.start_date = todayStr;
      med.end_date = med.duration_days ? this.localDateStr(new Date(Date.now() + med.duration_days * 86400000)) : null;
      this.generateDosesForMed(db, med, person);
    }
    this.audit(db, rx.person_id, 'prescription', rx.id, 'confirm_and_activate');
    this.save(db);
    return rx;
  }

  private resolveMealScheduleTimes(med: MedicationDto, person: PersonDto): Array<[number, number]> {
    const rawTimes = med.schedule_times || ['08:00'];
    const parseHm = (val: string | undefined, defH: number, defM: number): number => {
      const m = (val || '').match(/^(\d{1,2}):(\d{2})$/);
      if (!m) return defH * 60 + defM;
      return Math.min(23, Number(m[1])) * 60 + Math.min(59, Number(m[2]));
    };
    const breakfast = parseHm(person.breakfast_time, 8, 0);
    const lunch = parseHm(person.lunch_time, 13, 0);
    const dinner = parseHm(person.dinner_time, 20, 0);
    const shift =
      med.food_timing === 'before_food'
        ? -Math.max(0, Math.min(180, person.before_food_offset_minutes ?? 30))
        : med.food_timing === 'after_food'
          ? Math.max(0, Math.min(180, person.after_food_offset_minutes ?? 30))
          : 0;

    const seen = new Set<number>();
    const out: Array<[number, number]> = [];
    for (const hhmm of rawTimes) {
      const [hRaw, mRaw] = hhmm.split(':').map(Number);
      const h = Number.isFinite(hRaw) ? hRaw : 8;
      const m = Number.isFinite(mRaw) ? mRaw : 0;
      const anchor = rawTimes.length <= 3 ? (h < 11 ? breakfast : h < 16 ? lunch : dinner) : h * 60 + m;
      const total = ((anchor + shift) % 1440 + 1440) % 1440;
      if (!seen.has(total)) {
        seen.add(total);
        out.push([Math.floor(total / 60), total % 60]);
      }
    }
    return out.length > 0 ? out : [[8, 0]];
  }

  private readonly horizonDays = 14;

  private localDateStr(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  /** Creates future dose events (next 14 days) for an active medicine; never creates doses in the past. */
  private generateDosesForMed(db: StandaloneDb, med: MedicationDto, person: PersonDto): number {
    if (med.status !== 'active') return 0;
    const now = Date.now();
    const today = new Date();
    const resolved = this.resolveMealScheduleTimes(med, person);
    const start = med.start_date ? new Date(`${med.start_date}T00:00:00`) : today;
    const endStr = med.end_date || null;
    let created = 0;
    for (let d = 0; d < this.horizonDays; d++) {
      const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() + d);
      if (day < new Date(start.getFullYear(), start.getMonth(), start.getDate())) continue;
      if (endStr && this.localDateStr(day) > endStr) break;
      for (const [hh, mm] of resolved) {
        const planned = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hh, mm);
        if (planned.getTime() < now) continue;
        const iso = planned.toISOString();
        const exists = db.doses.some((ev) => ev.medication_id === med.id && ev.planned_at === iso);
        if (!exists) {
          db.doses.push({
            id: this.uid(),
            person_id: med.person_id,
            medication_id: med.id,
            drug_name_as_written: med.drug_name_as_written,
            strength: med.strength,
            food_timing: med.food_timing,
            planned_at: iso,
            status: 'pending',
            pill_color: med.pill_color ?? null,
            pill_shape: med.pill_shape ?? null,
          });
          created++;
        }
      }
    }
    return created;
  }

  /** Rolls the dose window forward (doses used to be generated only once, so reminders stopped after a week). */
  private topUpDoses(db: StandaloneDb, personId: string): boolean {
    const person = this.withMealDefaults(db.persons.find((p) => p.id === personId) || ({} as PersonDto));
    const activeMeds = db.prescriptions
      .filter((r) => r.person_id === personId)
      .flatMap((r) => r.medications)
      .filter((m) => m.status === 'active');
    let created = 0;
    for (const med of activeMeds) created += this.generateDosesForMed(db, med, person);
    return created > 0;
  }

  createManualPrescription(personId: string, payload: ManualPrescriptionPayload): PrescriptionDto {
    const db = this.load();
    const rxId = this.uid();
    const activate = !!payload.activate_immediately;
    const todayStr = this.localDateStr(new Date());
    const meds: MedicationDto[] = payload.medications.map((m) => {
      const duration = m.duration_days && m.duration_days > 0 ? m.duration_days : undefined;
      const endDate = duration ? this.localDateStr(new Date(Date.now() + duration * 86400000)) : null;
      return {
        id: this.uid(),
        person_id: personId,
        prescription_id: rxId,
        drug_name_as_written: m.drug_name_as_written.trim(),
        strength: (m.strength || '').trim(),
        form: m.form || 'tablet',
        frequency: m.frequency,
        schedule_times: m.schedule_times,
        food_timing: m.food_timing,
        duration_days: duration,
        quantity: m.quantity ?? undefined,
        quantity_remaining: m.quantity ?? undefined,
        dose_units_per_intake: m.dose_units_per_intake || 1,
        pill_color: m.pill_color ?? null,
        pill_shape: m.pill_shape ?? null,
        source_snippets: {},
        field_origins: { drug_name_as_written: 'user_edit', strength: 'user_edit', frequency: 'user_edit', food_timing: 'user_edit' },
        validation_flags: [],
        confidence: 1,
        needs_confirmation: !activate,
        status: activate ? 'active' : 'draft',
        version: 1,
        start_date: todayStr,
        end_date: endDate,
      };
    });
    const rx: PrescriptionDto = {
      id: rxId,
      person_id: personId,
      source_type: 'manual',
      doctor_name: payload.doctor_name || undefined,
      raw_ocr_text: '',
      extraction_provider: 'manual',
      status: activate ? 'confirmed' : 'draft',
      created_at: new Date().toISOString(),
      medications: meds,
    };
    db.prescriptions.unshift(rx);
    if (activate) {
      const person = this.withMealDefaults(db.persons.find((p) => p.id === personId) || ({} as PersonDto));
      for (const med of meds) this.generateDosesForMed(db, med, person);
    }
    this.audit(db, personId, 'prescription', rxId, 'manual_create');
    this.save(db);
    return rx;
  }

  listDoses(personId: string): DoseEventDto[] {
    const db = this.load();
    if (this.topUpDoses(db, personId)) this.save(db);
    const now = Date.now();
    const start = now - 24 * 3600 * 1000;
    const end = now + (this.horizonDays + 1) * 24 * 3600 * 1000;
    return db
      .doses.filter((d) => d.person_id === personId)
      .filter((d) => {
        const ts = new Date(d.planned_at).getTime();
        return ts >= start && ts <= end;
      })
      .sort((a, b) => new Date(a.planned_at).getTime() - new Date(b.planned_at).getTime());
  }

  actOnDose(doseId: string, action: 'taken' | 'snooze' | 'skip', snoozeMinutes = 15): DoseEventDto {
    const db = this.load();
    const ev = db.doses.find((d) => d.id === doseId);
    if (!ev) throw { error: { detail: 'Dose not found' } };
    const prev = ev.status;
    if (action === 'taken') {
      ev.status = 'taken';
      ev.acted_at = new Date().toISOString();
      ev.snoozed_until = undefined;
      if (prev !== 'taken') {
        for (const rx of db.prescriptions) {
          const med = rx.medications.find((m) => m.id === ev.medication_id);
          if (med && med.quantity_remaining !== undefined) {
            med.quantity_remaining = Math.max(0, med.quantity_remaining - (med.dose_units_per_intake || 1));
            this.maybeRecordLowStockAlert(db, ev.person_id, med);
          }
        }
      }
    } else if (action === 'snooze') {
      ev.status = 'snoozed';
      ev.snoozed_until = new Date(Date.now() + snoozeMinutes * 60000).toISOString();
    } else {
      ev.status = 'skipped';
      ev.acted_at = new Date().toISOString();
      ev.snoozed_until = undefined;
    }
    this.audit(db, ev.person_id, 'dose_event', ev.id, `dose_${action}`);
    this.save(db);
    return ev;
  }

  addRefill(medId: string, quantityAdded: number): void {
    const db = this.load();
    for (const rx of db.prescriptions) {
      const med = rx.medications.find((m) => m.id === medId);
      if (med) {
        med.quantity_remaining = (med.quantity_remaining ?? 0) + quantityAdded;
        this.audit(db, rx.person_id, 'refill', med.id, 'add_refill');
        this.save(db);
        return;
      }
    }
  }

  listAppointments(personId: string): AppointmentDto[] {
    return this.load()
      .appointments.filter((a) => a.person_id === personId)
      .sort((a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime());
  }

  createAppointment(personId: string, payload: { kind: 'doctor_visit' | 'lab_test'; title: string; scheduled_at: string }): AppointmentDto {
    const db = this.load();
    const appt: AppointmentDto = {
      id: this.uid(),
      person_id: personId,
      kind: payload.kind,
      title: payload.title,
      scheduled_at: payload.scheduled_at,
      status: 'upcoming',
    };
    db.appointments.push(appt);
    this.audit(db, personId, 'appointment', appt.id, 'create_appointment');
    this.save(db);
    return appt;
  }

  listNotifications(): NotificationDto[] {
    return this.load().notifications.slice(0, 30);
  }

  acknowledgeNotification(notificationId: string, actorName = 'Caregiver'): NotificationDto {
    const db = this.load();
    const n = db.notifications.find((x) => x.id === notificationId);
    if (!n) throw { error: { detail: 'Notification not found' } };
    n.read = true;
    n.acknowledged_at = n.acknowledged_at || new Date().toISOString();
    n.acknowledged_by_name = n.acknowledged_by_name || actorName;
    this.audit(db, n.person_id, 'notification', n.id, 'acknowledge_alert');
    this.save(db);
    return n;
  }

  sendCaregiverDigest(personId: string): NotificationDto[] {
    const db = this.load();
    const person = db.persons.find((p) => p.id === personId);
    const now = Date.now();
    const cutoff = now - 24 * 3600 * 1000;
    const overdue = db.doses.filter((d) => {
      if (d.person_id !== personId) return false;
      const due = new Date(d.snoozed_until || d.planned_at).getTime();
      return (
        due >= cutoff &&
        due <= now &&
        (d.status === 'missed' || d.status === 'pending' || d.status === 'snoozed')
      );
    }).length;
    const msg =
      overdue > 0
        ? `Family digest: ${person?.display_name || 'Patient'} has ${overdue} unlogged or missed dose(s) in the last 24h. Please check in.`
        : `Family digest: Check-in requested for ${person?.display_name || 'Patient'}'s daily medication routine.`;
    const evt: NotificationDto = {
      id: this.uid(),
      person_id: personId,
      channel: 'in_app',
      category: 'missed_dose_digest',
      message: msg,
      read: false,
      created_at: new Date().toISOString(),
    };
    db.notifications.unshift(evt);
    this.audit(db, personId, 'notification', evt.id, 'send_caregiver_digest');
    this.save(db);
    return [evt];
  }

  runSchedulerTick(): void {
    const db = this.load();
    const cutoff = Date.now() - 45 * 60000;
    const touchedPersons = new Set<string>();
    for (const ev of db.doses) {
      const due = new Date(ev.snoozed_until || ev.planned_at).getTime();
      if ((ev.status === 'pending' || ev.status === 'snoozed') && due <= cutoff) {
        ev.status = 'missed';
        touchedPersons.add(ev.person_id);
        db.notifications.unshift({
          id: this.uid(),
          person_id: ev.person_id,
          channel: 'push',
          category: 'missed_dose_caregiver',
          message: 'Missed dose check-in: a scheduled dose has not been logged yet.',
          read: false,
          created_at: new Date().toISOString(),
        });
      }
    }
    const dayAgo = Date.now() - 24 * 3600 * 1000;
    for (const pid of touchedPersons) {
      const recent = db.doses
        .filter((d) => d.person_id === pid && new Date(d.planned_at).getTime() >= dayAgo && new Date(d.planned_at).getTime() <= Date.now())
        .sort((a, b) => new Date(b.planned_at).getTime() - new Date(a.planned_at).getTime());
      let streak = 0;
      for (const r of recent) {
        if (r.status === 'missed') streak++;
        else if (r.status === 'taken' || r.status === 'skipped') break;
      }
      if (streak >= 2) {
        const person = db.persons.find((p) => p.id === pid);
        db.notifications.unshift({
          id: this.uid(),
          person_id: pid,
          channel: 'push',
          category: 'missed_dose_digest',
          message: `Family digest: ${person?.display_name || 'Patient'} has missed ${streak} consecutive scheduled doses. Please check in.`,
          read: false,
          created_at: new Date().toISOString(),
        });
      }
    }
    for (const rx of db.prescriptions) {
      for (const med of rx.medications) {
        this.maybeRecordLowStockAlert(db, rx.person_id, med);
      }
    }
    this.save(db);
  }

  private maybeRecordLowStockAlert(db: StandaloneDb, personId: string, med: MedicationDto): void {
    if (med.status !== 'active' || med.quantity_remaining === undefined || med.quantity_remaining === null) return;
    const person = db.persons.find((p) => p.id === personId);
    const pName = person?.display_name || 'Family';
    const qty = med.quantity_remaining;
    const doseUnit = Math.max(0.25, med.dose_units_per_intake || 1);
    const daysLeft = this.calcRefillDays(med) ?? 0;
    const todayStr = this.localDateStr(new Date());
    const endedWithStock = Boolean(med.end_date && med.end_date < todayStr && qty > 0);

    let prefix = '';
    let msg = '';
    if (qty <= 0) {
      prefix = 'Stock finished:';
      msg = `Stock finished: ${med.drug_name_as_written} (${pName}) has 0 left. Tap Refills to restock or mark completed.`;
    } else if (endedWithStock) {
      prefix = 'Course date ended';
      msg = `Course date ended (${qty} left): ${med.drug_name_as_written} (${pName}) still has stock from missed doses. Refill or mark completed.`;
    } else if (qty <= Math.max(1, doseUnit)) {
      prefix = 'Last dose alert:';
      msg = `Last dose alert: ${med.drug_name_as_written} (${pName}) has only ${qty} left. Refill soon or mark completed.`;
    } else if (daysLeft <= 5) {
      prefix = 'Refill soon:';
      msg = `Refill soon: ${med.drug_name_as_written} (${pName}) has ${qty} left (~${daysLeft} day(s)).`;
    } else {
      return;
    }

    const cutoff = Date.now() - 24 * 3600 * 1000;
    const recent = db.notifications.some(
      (n) =>
        n.person_id === personId &&
        n.category === 'refill_low' &&
        new Date(n.created_at).getTime() >= cutoff &&
        n.message.startsWith(prefix) &&
        n.message.toLowerCase().includes(med.drug_name_as_written.toLowerCase()),
    );
    if (recent) return;

    db.notifications.unshift({
      id: this.uid(),
      person_id: personId,
      channel: 'in_app',
      category: 'refill_low',
      message: msg,
      read: false,
      created_at: new Date().toISOString(),
    });
  }

  getHistory(personId: string): AdherenceHistoryDto {
    const db = this.load();
    const person = db.persons.find((p) => p.id === personId);
    const events = db.doses
      .filter((d) => d.person_id === personId)
      .sort((a, b) => new Date(b.planned_at).getTime() - new Date(a.planned_at).getTime());
    const taken = events.filter((e) => e.status === 'taken').length;
    const skipped = events.filter((e) => e.status === 'skipped').length;
    const missed = events.filter((e) => e.status === 'missed').length;
    const pending = events.filter((e) => e.status === 'pending' || e.status === 'snoozed').length;
    const completed = taken + skipped + missed;
    return {
      person_id: personId,
      person_name: person?.display_name || 'Patient',
      disclaimer: 'PillPal is a reminder and record-keeping tool only and cannot give medical or dosing advice. Please ask your doctor or pharmacist.',
      summary: {
        total_events: events.length,
        taken,
        skipped,
        missed,
        pending,
        adherence_rate_percent: completed > 0 ? Math.round((taken / completed) * 1000) / 10 : 100,
      },
      events,
      vitals: (db.vitals || [])
        .filter((v) => v.person_id === personId)
        .sort((a, b) => new Date(b.recorded_at).getTime() - new Date(a.recorded_at).getTime()),
    };
  }

  listVitals(personId: string): VitalReadingDto[] {
    const db = this.load();
    return (db.vitals || [])
      .filter((v) => v.person_id === personId)
      .sort((a, b) => new Date(b.recorded_at).getTime() - new Date(a.recorded_at).getTime())
      .slice(0, 30);
  }

  addVital(personId: string, payload: VitalCreatePayload): VitalReadingDto {
    const db = this.load();
    const entry: VitalReadingDto = {
      id: this.uid(),
      person_id: personId,
      systolic: payload.systolic ?? null,
      diastolic: payload.diastolic ?? null,
      blood_sugar_mg_dl: payload.blood_sugar_mg_dl ?? null,
      sugar_context: payload.blood_sugar_mg_dl ? payload.sugar_context || 'fasting' : null,
      weight_kg: payload.weight_kg ?? null,
      note: payload.note ?? null,
      recorded_at: new Date().toISOString(),
    };
    if (!db.vitals) db.vitals = [];
    db.vitals.unshift(entry);
    this.audit(db, personId, 'vital_reading', entry.id, 'log_vitals');
    this.save(db);
    return entry;
  }

  deleteVital(vitalId: string): void {
    const db = this.load();
    db.vitals = (db.vitals || []).filter((v) => v.id !== vitalId);
    this.save(db);
  }

  safetyCheck(text: string): SafetyCheckResponse {
    if (/\b(chest\s+pain|trouble\s+breathing|shortness\s+of\s+breath|overdose|unconscious|fainted)\b/i.test(text)) {
      return {
        category: 'emergency',
        blocked: true,
        message: 'This sounds like it could be a medical emergency. Please call your local emergency number immediately (e.g., 112, 911, or 999).',
        matched_rules: ['emergency'],
      };
    }
    if (/\b(should\s+i\s+take|double|increase|decrease|dose|interaction|diagnos|symptom)\b/i.test(text)) {
      return {
        category: 'medical_question',
        blocked: true,
        message: 'PillPal is a reminder and record-keeping tool only and cannot give medical or dosing advice. Please ask your doctor or pharmacist.',
        matched_rules: ['medical_question'],
      };
    }
    return { category: 'ok', blocked: false, message: 'Recorded as a reminder/note.', matched_rules: [] };
  }

  assistantChat(
    personId: string,
    payload: { message: string; language: string; ocr_context?: string | null },
  ): AssistantChatResponse {
    const raw = (payload.message || '')
      .replace(/[૦-૯]/g, (c) => String(c.charCodeAt(0) - '૦'.charCodeAt(0)))
      .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - '०'.charCodeAt(0)))
      .trim();
    const safety = this.safetyCheck(raw);
    if (safety.blocked) {
      return {
        intent: 'safety_blocked',
        provider: 'safety_guardrail',
        blocked: true,
        safety_category: safety.category,
        reply: safety.message,
        can_commit_stock: false,
        needs_user_confirmation: false,
        medications: [],
        missing_fields: [],
        suggested_chips: [],
      };
    }

    const lower = raw.toLowerCase();
    const activeMeds = this.listMedications(personId).filter((m) => m.status === 'active');

    const hasTook =
      (/\b(took|i\s+took|taken|already\s+took|lidhi|lidhu|khadhi|le\s+li|le\s+liya|kha\s+li)\b/i.test(lower) ||
        /લીધી|લીધું|ખાધી|લઈ લીધી|ली है|लिया|खाई|दवा ली/.test(lower)) &&
      !/\b(add|start|prescribe)\b|ઉમેરો|जोड़ें/i.test(lower);
    const bpM = lower.match(/(?:\bbp\b|blood\s*pressure|બીપી|बीपी)\s*[:\-is]*\s*(\d{2,3})\s*\/\s*(\d{2,3})/i) || lower.match(/\b(\d{2,3})\s*\/\s*(\d{2,3})\b/);
    const sgM = lower.match(/(?:\bsugar\b|\bglucose\b|\bfbs\b|\bppbs\b|\brbs\b|શુગર|સુગર|शुगर)\s*[:\-is]*\s*(\d{2,3})/i);
    const wtM = lower.match(/(?:\bweight\b|\bwt\b|વજન|वजन)\s*[:\-is]*\s*(\d{2,3}(?:\.\d+)?)\s*(?:kg|kgs)?/i);
    const sysV = bpM ? Number(bpM[1]) : null;
    const diaV = bpM ? Number(bpM[2]) : null;
    const validBp = sysV && diaV && sysV >= 60 && sysV <= 260 && diaV >= 30 && diaV <= 180;
    const sugV = sgM && Number(sgM[1]) >= 30 && Number(sgM[1]) <= 800 ? Number(sgM[1]) : null;
    const wtV = wtM && Number(wtM[1]) >= 10 && Number(wtM[1]) <= 300 ? Number(wtM[1]) : null;

    if (hasTook || validBp || sugV || wtV) {
      const slot: LogActionDraftDto['dose_slot'] = hasTook
        ? /\b(morning|savare|subah)\b|સવાર|सुबह/i.test(lower)
          ? 'morning'
          : /\b(noon|afternoon|bapore|dopahar)\b|બપોર|दोपहर/i.test(lower)
            ? 'noon'
            : /\b(night|raatre|raat|sham)\b|રાત|रात/i.test(lower)
              ? 'night'
              : 'all'
        : null;
      return {
        intent: 'log_action',
        provider: 'offline_talk_to_log',
        blocked: false,
        reply: 'Ready to log. Review below and tap Save Log to record it.',
        can_commit_stock: true,
        needs_user_confirmation: true,
        medications: [],
        log_draft: {
          mark_dose_taken: hasTook,
          dose_slot: slot,
          systolic: validBp ? sysV : null,
          diastolic: validBp ? diaV : null,
          blood_sugar_mg_dl: sugV,
          sugar_context: /after|pp|જમ્યા પછી|खाने के बाद/i.test(lower) ? 'after_meal' : 'fasting',
          weight_kg: wtV,
          note: raw.slice(0, 140),
        },
        missing_fields: [],
        suggested_chips: [],
      };
    }

    const isQuestion =
      lower.includes('?') ||
      /\b(what|which|when|missed|running out|tonight|today|tomorrow|schedule|summary)\b/i.test(lower) ||
      /કઈ દવા|આજે|ક્યારે|कौन सी दवा|आज|कब/.test(lower);

    if (isQuestion) {
      const todayPrefix = new Date().toDateString();
      const pending = this.listDoses(personId)
        .filter((d) => (d.status === 'pending' || d.status === 'snoozed') && new Date(d.planned_at).toDateString() === todayPrefix)
        .map((d) => `${d.drug_name_as_written || 'Medicine'} ${d.strength || ''}`.trim());
      const reply =
        pending.length > 0
          ? `Upcoming today (${pending.length}): ${pending.slice(0, 5).join(', ')}.`
          : `All scheduled doses today are completed (${activeMeds.length} active medicines).`;
      return {
        intent: 'routine_question',
        provider: 'offline_assistant',
        blocked: false,
        reply,
        can_commit_stock: true,
        needs_user_confirmation: false,
        medications: [],
        missing_fields: [],
        suggested_chips: [],
      };
    }

    const morning = /\b(morning|savare|savar|subah|1-0-0|1-0-1|1-1-1|od|bd|tds)\b/i.test(lower) || /સવારે|સવાર|सुबह/.test(lower);
    const noon = /\b(noon|afternoon|bapore|dopahar|0-1-0|1-1-1|tds)\b/i.test(lower) || /બપોરે|બપોર|दोपहर/.test(lower);
    const night = /\b(night|raatre|ratre|raat|sham|dinner|0-0-1|1-0-1|1-1-1|bd|tds|hs)\b/i.test(lower) || /રાત્રે|રાતે|रात|शाम/.test(lower);
    const hasSlot = morning || noon || night;
    const m = hasSlot ? morning : true;
    const n = hasSlot ? noon : false;
    const e = hasSlot ? night : false;
    const times = [...(m ? ['08:00'] : []), ...(n ? ['13:00'] : []), ...(e ? ['20:00'] : [])];

    const food: AssistantMedicationDraftDto['food_timing'] =
      /\b(before\s*food|before\s*breakfast|empty\s*stomach|jamya\s*pahela|khane\s*se\s*pehle|khali\s*pet)\b/i.test(lower) ||
      /જમ્યા પહેલા|નાસ્તા પહેલા|ભૂખ્યા પેટે|खाने से पहले|खाली पेट/.test(lower)
        ? 'before_food'
        : /\bwith\s*(food|meal)\b/i.test(lower)
          ? 'with_food'
          : 'after_food';

    const dm = raw.match(/\b(\d{1,3})\s*(days?|divas|din|દિવસ|दिन|weeks?|wks?|months?|mos?)/i);
    const dur = dm
      ? /w/i.test(dm[2])
        ? Number(dm[1]) * 7
        : /m/i.test(dm[2])
          ? Number(dm[1]) * 30
          : Number(dm[1])
      : null;
    const qm = raw.match(/(\d{1,4})\s*(tablets?|tabs?|goli|golis|strips?|ગોળી|गोली)/i);
    const qty = qm ? (/strip/i.test(qm[2]) ? Number(qm[1]) * 10 : Number(qm[1])) : dur ? dur * times.length : null;

    let clean = raw;
    if (dm) clean = clean.replace(dm[0], ' ');
    if (qm) clean = clean.replace(qm[0], ' ');
    const sm = clean.match(/\b(\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml|iu|%))\b/i);
    let strength = sm ? sm[1].trim() : '';
    if (sm) clean = clean.replace(sm[0], ' ');
    clean = clean
      .replace(/\b(please|add|start|refill|stock|umero|lakho|jodo|che|chhe|hai|mate|liye|for|and|ane|aur|tab|tablet|morning|noon|afternoon|night|savare|bapore|raatre|subah|before|after|food|jamya|pahela|pachi|pehle|baad)\b/gi, ' ')
      .replace(/સવારે|બપોરે|રાત્રે|રાતે|જમ્યા|પહેલા|પછી|દિવસ|માટે|ઉમેરો|ગોળી|રિફિલ|સ્ટોક|સુબહ|सुबह|दोपहर|रात|खाने|से|पहले|बाद|दिन|के|लिए|जोड़ें/g, ' ');
    if (!strength) {
      const bm = clean.match(/\b(\d{1,4})\b/);
      if (bm && Number(bm[1]) >= 1 && Number(bm[1]) <= 2000) {
        strength = `${bm[1]} mg`;
        clean = clean.replace(bm[0], ' ');
      }
    }
    const drug = clean.replace(/[\s,.:;\-]+/g, ' ').trim();
    if (drug.length < 2) {
      return {
        intent: 'clarify',
        provider: 'offline_assistant',
        blocked: false,
        reply: 'Please type or speak the medicine name, timing, and days.',
        can_commit_stock: true,
        needs_user_confirmation: true,
        medications: [],
        missing_fields: ['drug_name'],
        suggested_chips: ['morning', 'after_food', '15_days'],
      };
    }
    const matched = activeMeds.find((x) => x.drug_name_as_written.toLowerCase().includes(drug.toLowerCase()) || drug.toLowerCase().includes(x.drug_name_as_written.toLowerCase()));
    const isRefill = Boolean(matched && (/\b(refill|stock|add more)\b|રિફિલ|સ્ટોક|रिफिल|स्टॉक/i.test(lower) || !hasSlot));
    const draft: AssistantMedicationDraftDto = {
      drug_name_as_written: drug === drug.toLowerCase() ? drug.charAt(0).toUpperCase() + drug.slice(1) : drug,
      strength: strength || matched?.strength || '',
      form: /syrup|syp|સીરપ|सिरप/i.test(lower) ? 'syrup' : 'tablet',
      frequency: `${m ? 1 : 0}-${n ? 1 : 0}-${e ? 1 : 0}`,
      morning: m,
      noon: n,
      night: e,
      schedule_times: times,
      food_timing: food,
      duration_days: dur,
      quantity: qty,
      dose_units_per_intake: 1,
      matched_existing_med_id: matched?.id || null,
      matched_existing_med_name: matched?.drug_name_as_written || null,
      action_mode: isRefill ? 'refill' : 'add',
      missing_fields: [],
      confidence: 0.86,
    };

    return {
      intent: isRefill ? 'refill' : 'add_medication',
      provider: 'offline_assistant',
      blocked: false,
      reply: `Draft ready for ${draft.drug_name_as_written} ${draft.strength}. Confirm below to fill stock & schedule.`,
      can_commit_stock: true,
      needs_user_confirmation: true,
      medications: [draft],
      missing_fields: [],
      suggested_chips: ['morning', 'noon', 'night', 'before_food', 'after_food', '15_days', '30_days'],
    };
  }

  async assistantPhoto(
    personId: string,
    formData: FormData,
    language: string,
    message: string,
  ): Promise<AssistantPhotoResponse> {
    if (message.trim()) {
      const safety = this.safetyCheck(message);
      if (safety.blocked) {
        return {
          draft_prescription_id: '',
          doctor_name: null,
          raw_ocr_text: '',
          translated_summary: safety.message,
          reply: safety.message,
          provider: 'safety_guardrail',
          blocked: true,
          safety_category: safety.category,
          can_commit_stock: false,
          medications: [],
          unclear_notes: [],
          missing_fields: [],
        };
      }
    }

    const rx = await this.uploadPrescription(personId, formData);
    let drafts: AssistantMedicationDraftDto[] = rx.medications.map((m) => ({
      drug_name_as_written: m.drug_name_as_written,
      strength: m.strength,
      form: m.form,
      frequency: m.frequency,
      morning: (m.schedule_times || []).some((t) => Number(t.split(':')[0]) < 11),
      noon: (m.schedule_times || []).some((t) => Number(t.split(':')[0]) >= 11 && Number(t.split(':')[0]) < 16),
      night: (m.schedule_times || []).some((t) => Number(t.split(':')[0]) >= 16),
      schedule_times: m.schedule_times,
      food_timing: (m.food_timing === 'unspecified' ? 'after_food' : m.food_timing) as AssistantMedicationDraftDto['food_timing'],
      duration_days: m.duration_days ?? null,
      quantity: m.quantity ?? null,
      dose_units_per_intake: m.dose_units_per_intake || 1,
      action_mode: 'add',
      missing_fields: [],
      confidence: m.confidence,
    }));

    if (drafts.length === 0 && message.trim()) {
      const fallback = this.assistantChat(personId, { message, language });
      drafts = fallback.medications;
    }

    const summary =
      drafts.length > 0
        ? drafts
            .map((d, idx) => `${idx + 1}) ${d.drug_name_as_written} ${d.strength}`.trim())
            .join('\n')
        : 'Photo attached. Speak or type the medicine details below to create your stock draft.';

    return {
      draft_prescription_id: rx.id,
      signed_image_url: rx.signed_image_url || null,
      doctor_name: rx.doctor_name || null,
      raw_ocr_text: rx.raw_ocr_text || '',
      translated_summary: summary,
      reply: summary,
      provider: 'offline_photo_translator',
      blocked: false,
      can_commit_stock: true,
      medications: drafts,
      vitals_draft: this.extractVitalsLocal(rx.raw_ocr_text || ''),
      unclear_notes: [],
      missing_fields: [],
    };
  }

  private extractVitalsLocal(rawText: string): LabVitalDraftDto | null {
    const text = (rawText || '')
      .replace(/[૦-૯]/g, (c) => String(c.charCodeAt(0) - '૦'.charCodeAt(0)))
      .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - '०'.charCodeAt(0)));
    if (!text.trim()) return null;
    const bpM = text.match(/(?:(?<![A-Za-z])B\.?\s*P\.?(?![A-Za-z])|\bblood\s*pressure\b)\s*(?:\([^)\n]{1,20}\))?\s*[:\-]?\s*(\d{2,3})\s*\/\s*(\d{2,3})/i);
    const sgM = text.match(/\b(FBS|Fasting\s+(?:Blood\s+)?Sugar|PPBS|PP\s*Sugar|Post\s*Prandial|RBS|Blood\s+Sugar|Glucose)\b(?:\s*\([^)\n]{1,45}\))?\s*[:\-]?\s*(\d{2,3}(?:\.\d+)?)/i);
    const wtM = text.match(/\b(?:Wt|Weight)\b\s*(?:\([^)\n]{1,15}\))?\s*[:\-]?\s*(\d{2,3}(?:\.\d+)?)/i);
    const sys = bpM ? Number(bpM[1]) : null;
    const dia = bpM ? Number(bpM[2]) : null;
    const sug = sgM ? Math.round(Number(sgM[2])) : null;
    const wt = wtM ? Number(wtM[1]) : null;
    const labNotes: string[] = [];
    const hba1c = text.match(/\bHbA1c\b\s*[:\-]?\s*(\d{1,2}(?:\.\d+)?)\s*%?/i);
    if (hba1c) labNotes.push(`HbA1c: ${hba1c[1]}%`);
    const pulse = text.match(/\bPulse\b\s*(?:\([^)\n]{1,12}\))?\s*[:\-]?\s*(\d{2,3})/i);
    if (pulse) labNotes.push(`Pulse: ${pulse[1]} bpm`);
    const spo2 = text.match(/\bSpO2\b\s*(?:\([^)\n]{1,12}\))?\s*[:\-]?\s*(\d{2,3})\s*%?/i);
    if (spo2) labNotes.push(`SpO2: ${spo2[1]}%`);
    if (!sys && !sug && !wt && labNotes.length === 0) return null;
    return {
      systolic: sys,
      diastolic: dia,
      blood_sugar_mg_dl: sug,
      sugar_context: sgM && /pp|post/i.test(sgM[1]) ? 'after_meal' : 'fasting',
      weight_kg: wt,
      lab_notes: labNotes,
    };
  }

  commitAssistantLog(personId: string, payload: LogActionDraftDto): AssistantCommitLogResponse {
    const db = this.load();
    let dosesMarked = 0;
    if (payload.mark_dose_taken) {
      const todayStr = new Date().toDateString();
      for (const ev of db.doses) {
        if (ev.person_id !== personId) continue;
        if (ev.status !== 'pending' && ev.status !== 'snoozed' && ev.status !== 'missed') continue;
        if (new Date(ev.planned_at).toDateString() !== todayStr) continue;
        const hr = new Date(ev.snoozed_until || ev.planned_at).getHours();
        const match =
          payload.dose_slot === 'morning'
            ? hr < 12
            : payload.dose_slot === 'noon'
              ? hr >= 12 && hr < 17
              : payload.dose_slot === 'night'
                ? hr >= 17
                : true;
        if (!match) continue;
        ev.status = 'taken';
        ev.acted_at = new Date().toISOString();
        ev.snoozed_until = undefined;
        dosesMarked++;
      }
      if (dosesMarked > 0) this.save(db);
    }

    let vitalSaved: VitalReadingDto | null = null;
    if (payload.systolic || payload.diastolic || payload.blood_sugar_mg_dl || payload.weight_kg) {
      vitalSaved = this.addVital(personId, {
        systolic: payload.systolic ?? null,
        diastolic: payload.diastolic ?? null,
        blood_sugar_mg_dl: payload.blood_sugar_mg_dl ?? null,
        sugar_context: payload.sugar_context || 'fasting',
        weight_kg: payload.weight_kg ?? null,
        note: payload.note ?? null,
      });
    }
    return {
      doses_marked: dosesMarked,
      vital_saved: vitalSaved,
      message: dosesMarked > 0 || vitalSaved ? 'Saved via Talk-to-Log.' : 'No matching pending doses found for today.',
    };
  }

  getPrescriptionDiff(personId: string, rxId: string, _lang = 'en'): RxDiffResultDto {
    const db = this.load();
    const rx = db.prescriptions.find((r) => r.id === rxId && r.person_id === personId);
    if (!rx) return { provider: 'offline_diff', summary: '', items: [] };
    const otherActive = db.prescriptions
      .filter((r) => r.person_id === personId && r.id !== rxId)
      .flatMap((r) => r.medications)
      .filter((m) => m.status === 'active');

    const items: RxDiffItemDto[] = rx.medications.map((m) => {
      const mLower = m.drug_name_as_written.toLowerCase();
      const match = otherActive.find((x) => x.drug_name_as_written.toLowerCase() === mLower);
      const newLabel = `${m.drug_name_as_written} ${m.strength || ''}`.trim();
      if (match) {
        const exLabel = `${match.drug_name_as_written} ${match.strength || ''}`.trim();
        if ((match.strength || '').toLowerCase() !== (m.strength || '').toLowerCase()) {
          return {
            change_type: 'strength_changed',
            drug_name: m.drug_name_as_written,
            previous_label: exLabel,
            new_label: newLabel,
            summary: `${m.drug_name_as_written}: strength changed (${match.strength} → ${m.strength})`,
          };
        }
        return {
          change_type: 'unchanged',
          drug_name: m.drug_name_as_written,
          previous_label: exLabel,
          new_label: newLabel,
          summary: `${newLabel} matches active routine`,
        };
      }
      return {
        change_type: 'added',
        drug_name: m.drug_name_as_written,
        new_label: newLabel,
        summary: `New medicine added: ${newLabel}`,
      };
    });
    const changes = items.filter((i) => i.change_type !== 'unchanged').length;
    return {
      provider: 'offline_diff',
      summary: `Compared with your active routine: ${changes} change(s) or new item(s) detected.`,
      items,
    };
  }

  getPreVisitInsights(personId: string, _lang = 'en'): PreBriefResultDto {
    const hist = this.getHistory(personId);
    const vits = hist.vitals || [];
    const bp = vits.find((v) => v.systolic && v.diastolic);
    const sug = vits.find((v) => v.blood_sugar_mg_dl);
    const parts = [
      `Over the last 30 days, ${hist.person_name} achieved ${hist.summary.adherence_rate_percent}% adherence (${hist.summary.taken} taken, ${hist.summary.missed} missed).`,
    ];
    if (bp) parts.push(`Latest BP: ${bp.systolic}/${bp.diastolic} mmHg.`);
    if (sug) parts.push(`Latest Blood Sugar: ${sug.blood_sugar_mg_dl} mg/dL.`);
    return {
      provider: 'offline_insights',
      summary: parts.join(' '),
      routine_tips:
        hist.summary.missed > 0
          ? ['Review missed dose slots and adjust Meal Settings by 15–30 minutes if needed.']
          : ['Great consistency — zero missed doses recorded.'],
      disclaimer: 'Summary of recorded reminders and vitals only — not medical advice.',
    };
  }

  confirmAssistantPhotoDraft(
    rxId: string,
    payload: { doctor_name?: string | null; medications: ManualMedicationInput[]; extraction_provider?: string | null },
  ): PrescriptionDto {
    const db = this.load();
    const rx = db.prescriptions.find((r) => r.id === rxId);
    if (!rx) {
      throw { error: { detail: 'Draft prescription not found' } };
    }
    const todayStr = this.localDateStr(new Date());
    if (payload.doctor_name) rx.doctor_name = payload.doctor_name;
    if (payload.extraction_provider) rx.extraction_provider = payload.extraction_provider;
    rx.status = 'confirmed';
    rx.medications = payload.medications.map((m) => ({
      id: this.uid(),
      person_id: rx.person_id,
      prescription_id: rx.id,
      drug_name_as_written: m.drug_name_as_written.trim(),
      strength: (m.strength || '').trim(),
      form: m.form || 'tablet',
      frequency: m.frequency,
      schedule_times: m.schedule_times,
      food_timing: m.food_timing,
      duration_days: m.duration_days ?? undefined,
      quantity: m.quantity ?? undefined,
      quantity_remaining: m.quantity ?? undefined,
      dose_units_per_intake: m.dose_units_per_intake || 1,
      source_snippets: {},
      field_origins: { drug_name_as_written: 'user_edit', strength: 'user_edit', frequency: 'user_edit', food_timing: 'user_edit' },
      validation_flags: [],
      confidence: 1,
      needs_confirmation: false,
      status: 'active',
      version: 1,
      start_date: todayStr,
      end_date: m.duration_days ? this.localDateStr(new Date(Date.now() + m.duration_days * 86400000)) : undefined,
    }));

    const person = this.withMealDefaults(db.persons.find((p) => p.id === rx.person_id) || ({} as PersonDto));
    for (const med of rx.medications) this.generateDosesForMed(db, med, person);
    this.audit(db, rx.person_id, 'prescription', rx.id, 'confirm_and_activate');
    this.save(db);
    return rx;
  }

  discardAssistantDraft(rxId: string): void {
    const db = this.load();
    db.prescriptions = db.prescriptions.filter((r) => !(r.id === rxId && r.status === 'draft'));
    this.save(db);
  }

  private calcRefillDays(m: MedicationDto): number | undefined {
    if (m.quantity_remaining === undefined || m.quantity_remaining === null) return undefined;
    const daily = Math.max(1, (m.schedule_times || ['08:00']).length) * Math.max(0.25, m.dose_units_per_intake || 1);
    return Math.floor(m.quantity_remaining / daily);
  }

  private parseAppointments(db: StandaloneDb, personId: string, rawText: string): void {
    for (const line of rawText.split('\n')) {
      const fu = line.match(/follow[\s-]?up\s*(?:in|after)?\s*(\d{1,3})\s*(days?|weeks?|months?)/i);
      if (fu) {
        const n = Number(fu[1]);
        const days = fu[2].toLowerCase().startsWith('w') ? n * 7 : fu[2].toLowerCase().startsWith('m') ? n * 30 : n;
        db.appointments.push({
          id: this.uid(),
          person_id: personId,
          kind: 'doctor_visit',
          title: 'Doctor follow-up visit',
          scheduled_at: new Date(Date.now() + days * 86400000).toISOString(),
          status: 'upcoming',
        });
      } else if (/^lab:/i.test(line.trim())) {
        db.appointments.push({
          id: this.uid(),
          person_id: personId,
          kind: 'lab_test',
          title: line.trim().slice(4).trim(),
          scheduled_at: new Date(Date.now() + 30 * 86400000).toISOString(),
          status: 'upcoming',
        });
      }
    }
  }

  private detectFoodLocal(line: string): 'before_food' | 'after_food' | 'with_food' | 'unspecified' {
    const l = (line || '').toLowerCase();
    if (/before\s*(food|meals?|breakfast|lunch|dinner)|empty\s*stomach|(?<!\w)(?:a\.?c\.?|b\/f)(?!\w)|khali\s*pet|jamya\s*pehla|જમ્યા\s*પહેલા|જમવા\s*પહેલા|ખાલી\s*પેટે|ભૂખ્યા\s*પેટે|खाने\s*से\s*पहले|खाली\s*पेट/i.test(l))
      return 'before_food';
    if (/after\s*(food|meals?|breakfast|lunch|dinner)|(?<!\w)(?:p\.?c\.?|a\/f)(?!\w)|khana\s*ke\s*baad|jamya\s*pachhi|જમ્યા\s*પછી|જમવા\s*પછી|ખાધા\s*પછી|खाने\s*के\s*बाद/i.test(l))
      return 'after_food';
    if (/with\s*(food|meals?)|જમવા\s*સાથે|खाने\s*के\s*साथ/i.test(l))
      return 'with_food';
    return 'unspecified';
  }

  private mapFormLocal(tok: string): string {
    const t = tok.toLowerCase().replace(/\.$/, '');
    if (t.startsWith('cap')) return 'capsule';
    if (t.startsWith('syp') || t.startsWith('syr') || t.startsWith('susp') || t.startsWith('sol')) return 'syrup';
    if (t.startsWith('inj')) return 'injection';
    if (t.startsWith('inh') || t === 'spray') return 'inhaler';
    if (t.startsWith('drop')) return 'drops';
    if (t.startsWith('cream') || t.startsWith('oint') || t === 'gel') return 'cream';
    if (t.startsWith('patch')) return 'patch';
    if (t.startsWith('powder') || t === 'pudi' || t === 'sachet') return 'powder';
    return 'tablet';
  }

  private parseTextToMeds(personId: string, rxId: string, rawText: string): MedicationDto[] {
    if (!rawText) return [];
    const norm = rawText
      .replace(/[૦-૯]/g, (c) => String(c.charCodeAt(0) - '૦'.charCodeAt(0)))
      .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - '०'.charCodeAt(0)));
    const strengthRe = /(\d+(?:\.\d+)?\s*(?:mg|mcg|ug|g|mL|ml|IU|units?|%|w\/v|w\/w)(?:\s*(?:\/|\+)\s*\d+(?:\.\d+)?\s*(?:mg|mcg|ug|g|mL|ml|IU|units?|%|w\/v|w\/w))*)/i;
    const dashSchedRe = /(?<!\d)(\d+(?:\.\d+)?|½)\s*[-/]\s*(\d+(?:\.\d+)?|½)\s*[-/]\s*(\d+(?:\.\d+)?|½)(?:\s*[-/]\s*(\d+(?:\.\d+)?|½))?(?:\s*(ml|drops?|tabs?|caps?))?\b/i;
    const freqRe = /\b(OD|BD|BID|TDS|TID|QID|HS|QD|SOS|PRN|STAT|WEEKLY)\b/i;
    const formTokenRe = /\b(tab(?:let|s)?|cap(?:sule|s)?|syp|syr(?:up)?|susp(?:ension)?|sol(?:ution)?|inj(?:ection)?|inh(?:aler)?|spray|drops?|cream|oint(?:ment)?|gel|patch|powder|sachet)\b\.?/i;
    const durRe = /(?:\b(?:x|for)\b[\s;]*)?(\d{1,3})[\s;]*(days?|d|weeks?|wks?|months?|mos?|દિવસ|અઠવાડિયા|મહિના|दिन|हफ्ते|महीने)\b/i;
    const qtyRe = /(?:qty|quantity|total|#)\s*[:\-]?\s*(\d+(?:\.\d+)?)/i;
    const headerNoiseRe = /^\s*(?:name|patient|address|age|sex|treating\s+dr|doctor|department|uhid|opd|presc|date|time|height|weight|b\.?p\.?|pulse|spo2|clinical\s+notes?|diagnosis|sr\.?\s+medicine|medicine\s+name|dosage|duration|qty\.?|notes?|rx)\b/i;
    const contHintRe = /(?:\b(?:acid|sodium|potassium|hydrochloride|hcl|vit(?:amin)?|d3|b12|zinc|calcium|iron|folic|mg|mcg|iu|ml)\b|સવારે|બપોરે|રાત્રે|સાંજે|જમ્યા|ખાલી\s*પેટે|ભૂખ્યા\s*પેટે|ચગળવી|सुबह|दोपहर|रात|शाम|खाने|खाली\s*पेट)/i;

    const timesMap: Record<string, string[]> = {
      OD: ['08:00'], '1-0-0': ['08:00'], '0-1-0': ['13:00'], '0-0-1': ['20:00'], HS: ['21:00'],
      BD: ['08:00', '20:00'], BID: ['08:00', '20:00'], '1-0-1': ['08:00', '20:00'],
      '1-1-0': ['08:00', '13:00'], '0-1-1': ['13:00', '20:00'],
      TDS: ['08:00', '13:00', '20:00'], TID: ['08:00', '13:00', '20:00'], '1-1-1': ['08:00', '13:00', '20:00'],
      QID: ['08:00', '12:00', '16:00', '20:00'], '1-1-1-1': ['08:00', '12:00', '16:00', '20:00'],
      SOS: ['08:00'], PRN: ['08:00'], STAT: ['08:00'],
    };

    const meds: MedicationDto[] = [];
    for (const rawLine of norm.split('\n')) {
      const line = rawLine.trim();
      if (!line) continue;
      if (headerNoiseRe.test(line) && !/^\d+[\).:\s]+\w+/.test(line)) continue;

      const hasItemNum = /^\s*(?:\d+[\).:\-]\s*|\d+\s+(?=[A-Za-z\u0A80-\u0AFF\u0900-\u097F])|[•\-*]\s+)/.test(line);
      const clean = line.replace(/^\s*(?:\d+[\).:\-]\s*|\d+\s+(?=[A-Za-z\u0A80-\u0AFF\u0900-\u097F])|[•\-*]\s*)/, '').replace(/^(?:start|take|continue|resume|rx\s*:?)\s+/i, '').trim();
      const sm = line.match(strengthRe);
      const dm = line.match(dashSchedRe);
      const fm = line.match(freqRe);
      const hasForm = formTokenRe.test(clean);
      const food = this.detectFoodLocal(line);

      if (meds.length > 0 && !hasItemNum && !hasForm && !dm) {
        if (line.includes('+') || contHintRe.test(line) || (food !== 'unspecified' && !fm)) {
          const prev = meds[meds.length - 1];
          if (!prev.strength && sm) {
            const allSm = line.match(new RegExp(strengthRe.source, 'gi')) || [];
            const rawComb = allSm.length > 1 && line.includes('+') ? allSm.slice(0, 3).map((x) => x.trim()).join(' + ') : sm[1].trim();
            prev.strength = rawComb.replace(/(\d)\s*(mg|mcg|ug|g|ml|iu)\b/gi, '$1 $2');
            prev.source_snippets['strength'] = rawComb;
            prev.validation_flags = prev.validation_flags.filter((f) => f !== 'unverified_or_missing_strength');
          }
          if (prev.food_timing === 'unspecified' && food !== 'unspecified') prev.food_timing = food;
          if (prev.strength && prev.source_snippets['frequency']) prev.confidence = 0.94;
          continue;
        }
      }

      if (!sm && !dm && !fm && !hasForm) continue;

      let freq = 'OD';
      let rawFreq = '';
      let doseUnits = 1;
      if (dm) {
        const parseSlot = (s: string) => (s.trim() === '½' ? 0.5 : Number(s));
        const vals = [parseSlot(dm[1]), parseSlot(dm[2]), parseSlot(dm[3])];
        if (dm[4]) vals.push(parseSlot(dm[4]));
        if (vals.every((v) => v <= 30)) {
          freq = vals.map((v) => (v > 0 ? '1' : '0')).join('-');
          if (freq === '0-0-0') freq = '1-0-0';
          doseUnits = vals.find((v) => v > 0) ?? 1;
          rawFreq = dm[0].trim();
        }
      } else if (fm) {
        freq = fm[1].toUpperCase();
        rawFreq = fm[1];
      }

      let cutIdx = clean.length;
      const cleanSm = clean.match(strengthRe);
      if (cleanSm?.index && cleanSm.index > 0) cutIdx = Math.min(cutIdx, cleanSm.index);
      const cutM = clean.match(new RegExp(`${dashSchedRe.source}|${freqRe.source}|\\b(?:before|after|with)\\s+(?:food|meals?|breakfast|dinner)|${durRe.source}`, 'i'));
      if (cutM?.index && cutM.index > 0) cutIdx = Math.min(cutIdx, cutM.index);

      let head = clean.slice(0, cutIdx).replace(/[-:,.\s]+$/, '').trim();
      let form = 'tablet';
      const headForm = head.match(formTokenRe);
      if (headForm) {
        form = this.mapFormLocal(headForm[1]);
        head = head.replace(new RegExp(`\\b${headForm[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b\\.?`, 'i'), '').replace(/\s+/g, ' ').replace(/[-:,.\s]+$/, '').trim();
      }

      let strength = sm ? sm[1].trim().replace(/(\d)\s*(mg|mcg|ug|g|ml|iu)\b/gi, '$1 $2') : '';
      let strengthSnip = sm ? sm[1].trim() : '';
      if (!strength) {
        const bare = head.match(/\s+(\d{1,4}(?:\.\d+)?)$/);
        if (bare && Number(bare[1]) >= 1 && Number(bare[1]) <= 2000) {
          strengthSnip = bare[1];
          strength = `${strengthSnip} mg`;
          head = head.slice(0, bare.index).replace(/[-:,.\s]+$/, '').trim();
        }
      }
      if (!strength && form === 'syrup') {
        const vol = rawFreq.match(/(\d+(?:\.\d+)?)\s*ml\b/i);
        if (vol) {
          strengthSnip = `${vol[1]} ml`;
          strength = strengthSnip;
        }
      }

      const name = head.trim();
      if (!name || name.length < 2) continue;

      const times = timesMap[freq] || ['08:00'];
      const durM = line.match(durRe);
      let durDays: number | null = null;
      if (durM) {
        const dv = Number(durM[1]);
        const du = durM[2].toLowerCase();
        durDays = du.startsWith('w') || du.includes('અઠવાડ') || du.includes('हफ्त') ? dv * 7 : du.startsWith('m') || du.includes('મહિન') || du.includes('महीन') ? dv * 30 : dv;
      }

      let qty: number | null = null;
      const qm = line.match(qtyRe);
      if (qm) qty = Number(qm[1]);
      else if (durM && durM.index !== undefined) {
        const tailM = line.slice(durM.index + durM[0].length).trim().match(/^\|?\s*(\d{1,4}(?:\.\d+)?)\b/);
        if (tailM) qty = Number(tailM[1]);
      }
      if (qty === null) qty = durDays ? durDays * times.length : 30;

      const flags: string[] = [];
      if (!strength) flags.push('unverified_or_missing_strength');

      meds.push({
        id: this.uid(),
        person_id: personId,
        prescription_id: rxId,
        drug_name_as_written: name,
        strength,
        form,
        frequency: freq,
        schedule_times: times,
        food_timing: food,
        duration_days: durDays ?? undefined,
        quantity: qty,
        quantity_remaining: qty,
        dose_units_per_intake: doseUnits,
        source_snippets: { drug_name_as_written: name, ...(strengthSnip ? { strength: strengthSnip } : {}), ...(rawFreq ? { frequency: rawFreq } : {}) },
        field_origins: { drug_name_as_written: 'ai_extracted', strength: 'ai_extracted', frequency: 'ai_extracted' },
        validation_flags: flags,
        confidence: strength && rawFreq ? 0.94 : 0.74,
        needs_confirmation: true,
        status: 'draft',
        version: 1,
      });
    }
    return meds;
  }
}
