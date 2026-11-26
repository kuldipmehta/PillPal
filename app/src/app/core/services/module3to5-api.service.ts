import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { AppConfigService } from './app-config.service';
import { MedicationDto } from './module2-api.service';
import { StandaloneStoreService } from './standalone-store.service';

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
}

export interface SafetyCheckResponse {
  category: 'ok' | 'medical_question' | 'emergency';
  blocked: boolean;
  message: string;
  matched_rules: string[];
}

@Injectable({ providedIn: 'root' })
export class Module3to5ApiService {
  constructor(
    private readonly http: HttpClient,
    private readonly cfg: AppConfigService,
    private readonly store: StandaloneStoreService,
  ) {}

  private headers(token: string): HttpHeaders {
    return new HttpHeaders({ Authorization: `Bearer ${token}` });
  }

  async listDoses(token: string, personId: string): Promise<DoseEventDto[]> {
    if (this.cfg.isStandalone || token.startsWith('local_')) return this.store.listDoses(personId);
    return firstValueFrom(
      this.http.get<DoseEventDto[]>(this.cfg.endpoint(`/api/v1/persons/${personId}/doses?days_ahead=7&days_back=1`), {
        headers: this.headers(token),
      }),
    );
  }

  async actOnDose(token: string, doseId: string, action: 'taken' | 'snooze' | 'skip', snooze_minutes = 15): Promise<DoseEventDto> {
    if (this.cfg.isStandalone || token.startsWith('local_')) return this.store.actOnDose(doseId, action, snooze_minutes);
    return firstValueFrom(
      this.http.post<DoseEventDto>(
        this.cfg.endpoint(`/api/v1/doses/${doseId}/action`),
        { action, snooze_minutes },
        { headers: this.headers(token) },
      ),
    );
  }

  async listMedications(token: string, personId: string): Promise<MedicationDto[]> {
    if (this.cfg.isStandalone || token.startsWith('local_')) return this.store.listMedications(personId);
    return firstValueFrom(
      this.http.get<MedicationDto[]>(this.cfg.endpoint(`/api/v1/persons/${personId}/medications`), {
        headers: this.headers(token),
      }),
    );
  }

  async addRefill(token: string, medId: string, quantity_added: number, note?: string): Promise<void> {
    if (this.cfg.isStandalone || token.startsWith('local_')) {
      this.store.addRefill(medId, quantity_added);
      return;
    }
    await firstValueFrom(
      this.http.post(this.cfg.endpoint(`/api/v1/medications/${medId}/refill`), { quantity_added, note }, { headers: this.headers(token) }),
    );
  }

  async listAppointments(token: string, personId: string): Promise<AppointmentDto[]> {
    if (this.cfg.isStandalone || token.startsWith('local_')) return this.store.listAppointments(personId);
    return firstValueFrom(
      this.http.get<AppointmentDto[]>(this.cfg.endpoint(`/api/v1/persons/${personId}/appointments`), {
        headers: this.headers(token),
      }),
    );
  }

  async createAppointment(token: string, personId: string, payload: { kind: 'doctor_visit' | 'lab_test'; title: string; scheduled_at: string }): Promise<AppointmentDto> {
    if (this.cfg.isStandalone || token.startsWith('local_')) return this.store.createAppointment(personId, payload);
    return firstValueFrom(
      this.http.post<AppointmentDto>(this.cfg.endpoint(`/api/v1/persons/${personId}/appointments`), payload, {
        headers: this.headers(token),
      }),
    );
  }

  async listNotifications(token: string): Promise<NotificationDto[]> {
    if (this.cfg.isStandalone || token.startsWith('local_')) return this.store.listNotifications();
    return firstValueFrom(
      this.http.get<NotificationDto[]>(this.cfg.endpoint('/api/v1/notifications'), { headers: this.headers(token) }),
    );
  }

  async runSchedulerTick(token: string): Promise<void> {
    if (this.cfg.isStandalone || token.startsWith('local_')) {
      this.store.runSchedulerTick();
      return;
    }
    await firstValueFrom(this.http.post(this.cfg.endpoint('/api/v1/scheduler/tick'), {}, { headers: this.headers(token) }));
  }

  async getHistory(token: string, personId: string): Promise<AdherenceHistoryDto> {
    if (this.cfg.isStandalone || token.startsWith('local_')) return this.store.getHistory(personId);
    return firstValueFrom(
      this.http.get<AdherenceHistoryDto>(this.cfg.endpoint(`/api/v1/persons/${personId}/history?days=30`), {
        headers: this.headers(token),
      }),
    );
  }

  async downloadHistoryCsv(token: string, personId: string): Promise<Blob> {
    if (this.cfg.isStandalone || token.startsWith('local_')) {
      const hist = this.store.getHistory(personId);
      const rows = ['Planned Time,Medicine,Strength,Status', ...hist.events.map((e) => `"${e.planned_at}","${e.drug_name_as_written || ''}","${e.strength || ''}","${e.status}"`)];
      return new Blob([rows.join('\n')], { type: 'text/csv' });
    }
    return firstValueFrom(
      this.http.get(this.cfg.endpoint(`/api/v1/persons/${personId}/history?days=30&export=csv`), {
        headers: this.headers(token),
        responseType: 'blob',
      }),
    );
  }

  async safetyCheck(token: string, text: string): Promise<SafetyCheckResponse> {
    if (this.cfg.isStandalone || token.startsWith('local_')) return this.store.safetyCheck(text);
    return firstValueFrom(
      this.http.post<SafetyCheckResponse>(this.cfg.endpoint('/api/v1/safety/check'), { text }, { headers: this.headers(token) }),
    );
  }
}
