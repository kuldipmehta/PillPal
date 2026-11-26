import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { AppConfigService } from './app-config.service';
import { OfflineAlarmService } from './offline-alarm.service';
import { StandaloneStoreService } from './standalone-store.service';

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
  days_until_refill?: number;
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

@Injectable({ providedIn: 'root' })
export class Module2ApiService {
  constructor(
    private readonly http: HttpClient,
    private readonly cfg: AppConfigService,
    private readonly store: StandaloneStoreService,
    private readonly alarms: OfflineAlarmService,
  ) {}

  private headers(token: string): HttpHeaders {
    return new HttpHeaders({ Authorization: `Bearer ${token}` });
  }

  async uploadPrescription(token: string, personId: string, formData: FormData) {
    if (this.cfg.isStandalone || token.startsWith('local_')) {
      return this.store.uploadPrescription(personId, formData);
    }
    const rx = await firstValueFrom(
      this.http.post<PrescriptionDto>(this.cfg.endpoint(`/api/v1/persons/${personId}/prescriptions/upload`), formData, {
        headers: this.headers(token),
      }),
    );
    if (rx.signed_image_url?.startsWith('/')) {
      rx.signed_image_url = this.cfg.endpoint(rx.signed_image_url);
    }
    return rx;
  }

  async listPrescriptions(token: string, personId: string) {
    if (this.cfg.isStandalone || token.startsWith('local_')) {
      return this.store.listPrescriptions(personId);
    }
    const list = await firstValueFrom(
      this.http.get<PrescriptionDto[]>(this.cfg.endpoint(`/api/v1/persons/${personId}/prescriptions`), {
        headers: this.headers(token),
      }),
    );
    for (const rx of list) {
      if (rx.signed_image_url?.startsWith('/')) {
        rx.signed_image_url = this.cfg.endpoint(rx.signed_image_url);
      }
    }
    return list;
  }

  async updateMedication(token: string, medId: string, payload: Partial<MedicationDto>) {
    if (this.cfg.isStandalone || token.startsWith('local_')) {
      return this.store.updateMedication(medId, payload);
    }
    return firstValueFrom(
      this.http.patch<MedicationDto>(this.cfg.endpoint(`/api/v1/medications/${medId}`), payload, {
        headers: this.headers(token),
      }),
    );
  }

  async confirmPrescription(token: string, rxId: string) {
    let rx: PrescriptionDto;
    if (this.cfg.isStandalone || token.startsWith('local_')) {
      rx = this.store.confirmPrescription(rxId);
    } else {
      rx = await firstValueFrom(
        this.http.post<PrescriptionDto>(this.cfg.endpoint(`/api/v1/prescriptions/${rxId}/confirm`), {}, {
          headers: this.headers(token),
        }),
      );
    }
    const allTimes = Array.from(new Set(rx.medications.flatMap((m) => m.schedule_times || ['08:00'])));
    await this.alarms.scheduleDailySlots(allTimes);
    return rx;
  }
}
