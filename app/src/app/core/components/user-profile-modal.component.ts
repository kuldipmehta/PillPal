import { CommonModule } from '@angular/common';
import {
  Component,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonIcon } from '@ionic/angular/standalone';
import { LanguageCode, tr } from '../i18n/translations';
import { PillPalApiService, UserDto } from '../services/pillpal-api.service';
import { PillPalSelectComponent, SelectOption } from './pillpal-select.component';

@Component({
  selector: 'app-user-profile-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, IonIcon, PillPalSelectComponent],
  template: `
    <div *ngIf="open" class="pp-guide-backdrop" (click)="close()">
      <div class="pp-guide-dialog pp-profile-dialog" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
        <div class="pp-guide-head">
          <div class="pp-guide-head-left">
            <span class="pp-guide-badge"><ion-icon name="person-circle-outline"></ion-icon></span>
            <div>
              <h3>{{ t('profileModalTitle') }}</h3>
              <p>{{ user?.email }} · <span class="pp-verified-inline">{{ t('verifiedBadge') }}</span></p>
            </div>
          </div>
          <button type="button" class="pp-close-btn" (click)="close()" aria-label="Close">
            <ion-icon name="close-outline"></ion-icon>
          </button>
        </div>

        <form (ngSubmit)="saveProfile()" class="pp-profile-form">
          <!-- Profile Photo Header -->
          <div class="pp-avatar-edit-row">
            <div class="pp-avatar-lg-wrap">
              <img *ngIf="avatarUrl" [src]="avatarUrl" alt="Profile photo" class="pp-avatar-img-lg" />
              <span *ngIf="!avatarUrl" class="pp-avatar-fallback-lg">{{ userInitials }}</span>
            </div>

            <div class="pp-avatar-edit-actions">
              <label class="pp-pill-btn guide pp-photo-upload-btn">
                <input type="file" accept="image/*" (change)="onPhotoSelected($event)" />
                <ion-icon name="camera-outline"></ion-icon>
                <span>{{ t('changePhotoBtn') }}</span>
              </label>
              <button *ngIf="avatarUrl" type="button" class="pp-pill-btn danger" (click)="avatarUrl = ''">
                <ion-icon name="trash-outline"></ion-icon>
                <span>{{ t('removePhotoBtn') }}</span>
              </button>
            </div>
          </div>

          <div *ngIf="formError" class="pp-alert pp-alert-error">{{ formError }}</div>

          <label class="pp-field">
            <span class="pp-label">{{ t('fullNameLabel') }} *</span>
            <input class="pp-input" [(ngModel)]="fullName" name="profFullName" required />
          </label>

          <div class="pp-field-row">
            <label class="pp-field">
              <span class="pp-label">{{ t('phoneLabel') }}</span>
              <input class="pp-input" [(ngModel)]="phoneNumber" name="profPhone" type="tel" placeholder="+91 98765 43210" />
            </label>
            <label class="pp-field">
              <span class="pp-label">{{ t('dobLabel') }}</span>
              <input class="pp-input" [(ngModel)]="dateOfBirth" name="profDob" type="date" />
            </label>
          </div>

          <div class="pp-field-row">
            <div class="pp-field">
              <span class="pp-label">{{ t('genderLabel') }}</span>
              <app-select
                variant="field"
                [ariaLabel]="t('genderLabel')"
                [options]="genderOptions"
                [(ngModel)]="gender"
                name="profGender"
              ></app-select>
            </div>
            <div class="pp-field">
              <span class="pp-label">{{ t('bloodGroupLabel') }}</span>
              <app-select
                variant="field"
                [ariaLabel]="t('bloodGroupLabel')"
                [options]="bloodGroupOptions"
                [(ngModel)]="bloodGroup"
                name="profBlood"
              ></app-select>
            </div>
          </div>

          <label class="pp-field">
            <span class="pp-label">{{ t('cityLabel') }}</span>
            <input class="pp-input" [(ngModel)]="city" name="profCity" placeholder="Ahmedabad / Mumbai" />
          </label>

          <div class="pp-profile-subhead">
            <ion-icon name="call-outline"></ion-icon>
            <span>{{ t('emergencySection') }}</span>
          </div>

          <div class="pp-field-row">
            <label class="pp-field">
              <span class="pp-label">{{ t('emergencyNameLabel') }}</span>
              <input class="pp-input" [(ngModel)]="emergencyContactName" name="profEmergName" />
            </label>
            <label class="pp-field">
              <span class="pp-label">{{ t('emergencyPhoneLabel') }}</span>
              <input class="pp-input" [(ngModel)]="emergencyContactPhone" name="profEmergPhone" type="tel" />
            </label>
          </div>

          <button type="submit" class="pp-primary-btn" [disabled]="saving">
            {{ saving ? t('saving') : t('saveProfileBtn') }}
          </button>
        </form>
      </div>
    </div>
  `,
})
export class UserProfileModalComponent implements OnChanges {
  @Input() open = false;
  @Input() token: string | null = null;
  @Input() user: UserDto | null = null;
  @Input() lang: LanguageCode = 'en';
  @Output() closed = new EventEmitter<void>();
  @Output() profileUpdated = new EventEmitter<UserDto>();

  fullName = '';
  phoneNumber = '';
  dateOfBirth = '';
  gender = 'prefer_not_to_say';
  bloodGroup = '';
  city = '';
  emergencyContactName = '';
  emergencyContactPhone = '';
  avatarUrl = '';

  saving = false;
  formError: string | null = null;

  private _cachedLang: LanguageCode | null = null;
  private _cachedGenderOpts: SelectOption[] = [];
  private _cachedBloodOpts: SelectOption[] = [];

  constructor(private readonly api: PillPalApiService) {}

  t(key: string): string {
    return tr(this.lang, key);
  }

  get userInitials(): string {
    const clean = (this.fullName || this.user?.email || 'U').trim();
    const parts = clean.split(/\s+/);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return clean.slice(0, 2).toUpperCase();
  }

  get genderOptions(): SelectOption[] {
    if (this._cachedLang !== this.lang || this._cachedGenderOpts.length === 0) {
      this._cachedLang = this.lang;
      this._cachedGenderOpts = [
        { value: 'prefer_not_to_say', label: this.t('gender_prefer_not_to_say'), icon: 'person-circle-outline' },
        { value: 'female', label: this.t('gender_female'), icon: 'person-circle-outline' },
        { value: 'male', label: this.t('gender_male'), icon: 'person-circle-outline' },
        { value: 'other', label: this.t('gender_other'), icon: 'person-circle-outline' },
      ];
    }
    return this._cachedGenderOpts;
  }

  get bloodGroupOptions(): SelectOption[] {
    if (this._cachedLang !== this.lang || this._cachedBloodOpts.length === 0) {
      this._cachedLang = this.lang;
      const groups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
      this._cachedBloodOpts = [
        { value: '', label: this.t('bloodNotSet'), icon: 'medkit-outline' },
        ...groups.map((g) => ({ value: g, label: g, icon: 'medkit-outline' })),
      ];
    }
    return this._cachedBloodOpts;
  }

  ngOnChanges(changes: SimpleChanges): void {
    if ((changes['open'] || changes['user']) && this.open && this.user) {
      this.syncFromUser(this.user);
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.open) this.close();
  }

  close(): void {
    this.formError = null;
    this.closed.emit();
  }

  async onPhotoSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      this.formError = 'Please select a valid image file (PNG, JPG, WebP).';
      return;
    }
    this.formError = null;
    try {
      this.avatarUrl = await this.compressImage(file);
    } catch {
      this.formError = 'Could not process the selected photo. Please try a smaller image.';
    }
  }

  async saveProfile(): Promise<void> {
    if (!this.token || !this.fullName.trim()) {
      this.formError = 'Full name is required.';
      return;
    }
    this.saving = true;
    this.formError = null;
    try {
      const updated = await this.api.updateProfile(this.token, {
        full_name: this.fullName.trim(),
        phone_number: this.phoneNumber.trim(),
        date_of_birth: this.dateOfBirth ? this.dateOfBirth : null,
        gender: this.gender || 'prefer_not_to_say',
        blood_group: this.bloodGroup,
        city: this.city.trim(),
        emergency_contact_name: this.emergencyContactName.trim(),
        emergency_contact_phone: this.emergencyContactPhone.trim(),
        preferred_language: this.lang,
        avatar_url: this.avatarUrl,
      });
      this.profileUpdated.emit(updated);
      this.close();
    } catch (err: unknown) {
      this.formError = (err as { error?: { detail?: string } })?.error?.detail || 'Could not update profile.';
    } finally {
      this.saving = false;
    }
  }

  private syncFromUser(u: UserDto): void {
    this.fullName = u.full_name || '';
    this.phoneNumber = u.phone_number || '';
    this.dateOfBirth = u.date_of_birth || '';
    this.gender = u.gender || 'prefer_not_to_say';
    this.bloodGroup = u.blood_group || '';
    this.city = u.city || '';
    this.emergencyContactName = u.emergency_contact_name || '';
    this.emergencyContactPhone = u.emergency_contact_phone || '';
    this.avatarUrl = u.avatar_url || '';
    this.formError = null;
  }

  private compressImage(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const size = 256;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Canvas unavailable');

          const minSide = Math.min(img.width, img.height);
          const sx = (img.width - minSide) / 2;
          const sy = (img.height - minSide) / 2;
          ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        } catch (err) {
          reject(err);
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Image load failed'));
      };
      img.src = objectUrl;
    });
  }
}
