import { CommonModule } from '@angular/common';
import { Component, Input } from '@angular/core';

@Component({
  selector: 'app-pill-visual',
  standalone: true,
  imports: [CommonModule],
  template: `
    <span class="pp-drawn-pill-wrap" [ngClass]="'size-' + size" [attr.aria-hidden]="true">
      <svg viewBox="0 0 64 64" class="pp-drawn-pill-svg">
        <!-- SYRUP / LIQUID SPOON -->
        <ng-container *ngIf="resolvedKind === 'syrup'">
          <path
            d="M11 38c0-9 10-15 21-15 7 0 12 3 15 6l10 2c2.2.4 3.5 2.4 3 4.5s-2.5 3.3-4.7 2.9L46 37c-3 4-8.5 7-15 7-11 0-20-3-20-6z"
            fill="#e2e8f0"
            stroke="#334155"
            stroke-width="2.4"
            stroke-linejoin="round"
          />
          <ellipse cx="26" cy="34" rx="12" ry="6.5" [attr.fill]="accentHex" />
          <ellipse cx="24" cy="32.5" rx="4.5" ry="1.8" fill="#ffffff" opacity="0.55" />
        </ng-container>

        <!-- EYE / EAR DROPS -->
        <ng-container *ngIf="resolvedKind === 'drops'">
          <path
            d="M32 10C22 25 16 34 16 42a16 16 0 0 0 32 0c0-8-6-17-16-32z"
            [attr.fill]="accentHex"
            stroke="#1e293b"
            stroke-width="2.6"
            stroke-linejoin="round"
          />
          <path d="M24 41a8 8 0 0 0 4 7" stroke="#ffffff" stroke-width="3" stroke-linecap="round" fill="none" opacity="0.7" />
        </ng-container>

        <!-- INJECTION -->
        <ng-container *ngIf="resolvedKind === 'injection'">
          <g transform="rotate(-35 32 32)">
            <rect x="24" y="16" width="16" height="30" rx="4" fill="#ffffff" stroke="#1e293b" stroke-width="2.6" />
            <rect x="25.5" y="27" width="13" height="17.5" rx="2" [attr.fill]="accentHex" opacity="0.9" />
            <line x1="32" y1="6" x2="32" y2="16" stroke="#475569" stroke-width="2.6" stroke-linecap="round" />
            <line x1="25" y1="53" x2="39" y2="53" stroke="#1e293b" stroke-width="3" stroke-linecap="round" />
            <line x1="32" y1="46" x2="32" y2="53" stroke="#1e293b" stroke-width="3" />
          </g>
        </ng-container>

        <!-- INHALER -->
        <ng-container *ngIf="resolvedKind === 'inhaler'">
          <path
            d="M22 14h18v22l9 5v9H23c-3 0-5-2-5-5V19c0-2.8 1.8-5 4-5z"
            [attr.fill]="accentHex"
            stroke="#1e293b"
            stroke-width="2.6"
            stroke-linejoin="round"
          />
          <rect x="26" y="10" width="10" height="7" rx="2" fill="#e2e8f0" stroke="#1e293b" stroke-width="2.2" />
        </ng-container>

        <!-- CAPSULE OR TWO-TONE CAPLET (matches proposed UI pill graphic) -->
        <ng-container *ngIf="resolvedKind === 'capsule'">
          <g transform="rotate(-38 32 32)">
            <rect x="13" y="22" width="38" height="20" rx="10" fill="#ffffff" stroke="#132a24" stroke-width="2.8" />
            <path d="M32 22h9a10 10 0 0 1 0 20h-9V22z" [attr.fill]="accentHex" stroke="#132a24" stroke-width="2.8" stroke-linejoin="round" />
            <path d="M21 27.5h7" stroke="#cbd5e1" stroke-width="2.4" stroke-linecap="round" />
          </g>
        </ng-container>

        <!-- OVAL TABLET -->
        <ng-container *ngIf="resolvedKind === 'oval'">
          <g transform="rotate(-24 32 32)">
            <rect x="12" y="21" width="40" height="22" rx="11" [attr.fill]="bodyHex" stroke="#132a24" stroke-width="2.8" />
            <line x1="32" y1="22" x2="32" y2="42" stroke="#132a24" stroke-width="2.2" opacity="0.45" />
          </g>
        </ng-container>

        <!-- ROUND TABLET (default) -->
        <ng-container *ngIf="resolvedKind === 'round'">
          <circle cx="32" cy="32" r="19" [attr.fill]="bodyHex" stroke="#132a24" stroke-width="2.8" />
          <line x1="19" y1="32" x2="45" y2="32" stroke="#132a24" stroke-width="2.3" stroke-linecap="round" opacity="0.4" />
          <path d="M22 21a13 13 0 0 1 11-4" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round" fill="none" opacity="0.65" />
        </ng-container>
      </svg>
    </span>
  `,
})
export class PillVisualComponent {
  @Input() form: string | null | undefined = 'tablet';
  @Input() shape: string | null | undefined = 'round';
  @Input() color: string | null | undefined = 'blue';
  @Input() size: 'sm' | 'md' | 'lg' | 'xl' = 'md';

  get resolvedKind(): 'syrup' | 'drops' | 'injection' | 'inhaler' | 'capsule' | 'oval' | 'round' {
    const f = (this.form || '').toLowerCase();
    const s = (this.shape || '').toLowerCase();
    if (f.includes('syrup') || f.includes('liq')) return 'syrup';
    if (f.includes('drop')) return 'drops';
    if (f.includes('inj')) return 'injection';
    if (f.includes('inhal')) return 'inhaler';
    if (f.includes('cap') || s === 'capsule') return 'capsule';
    if (s === 'oval') return 'oval';
    if (!this.color && !this.shape && !this.form) return 'capsule';
    return s === 'round' || f.includes('tab') ? (this.color ? 'round' : 'capsule') : 'capsule';
  }

  get accentHex(): string {
    switch ((this.color || '').toLowerCase()) {
      case 'pink':
        return '#f472b6';
      case 'blue':
        return '#3b82f6';
      case 'yellow':
        return '#facc15';
      case 'green':
        return '#22c55e';
      case 'orange':
        return '#fb923c';
      case 'white':
        return '#cbd5e1';
      default:
        return '#3b82f6';
    }
  }

  get bodyHex(): string {
    switch ((this.color || '').toLowerCase()) {
      case 'pink':
        return '#fbcfe8';
      case 'blue':
        return '#bfdbfe';
      case 'yellow':
        return '#fef08a';
      case 'green':
        return '#bbf7d0';
      case 'orange':
        return '#fed7aa';
      default:
        return '#ffffff';
    }
  }
}
