import { CommonModule } from '@angular/common';
import { Component, Input } from '@angular/core';

/**
 * Interactive animated PillPal Capsule brand logo component.
 * Reacts on hover and tap with a gentle tilt-pop & sparkle bounce.
 */
@Component({
  selector: 'app-pill-logo',
  standalone: true,
  imports: [CommonModule],
  template: `
    <span
      class="pp-pill-logo-wrap"
      [class.popping]="popping"
      [class.glass]="variant === 'glass'"
      [style.width.px]="size"
      [style.height.px]="size"
      (click)="triggerPop()"
      aria-hidden="true"
    >
      <svg [attr.width]="size" [attr.height]="size" viewBox="0 0 64 64" fill="none">
        <defs>
          <linearGradient id="ppLogoBg" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#0f766e" />
            <stop offset="100%" stop-color="#064e48" />
          </linearGradient>
        </defs>
        <rect
          width="64"
          height="64"
          rx="18"
          [attr.fill]="variant === 'glass' ? 'rgba(255,255,255,0.16)' : 'url(#ppLogoBg)'"
        />
        <circle cx="32" cy="32" r="23.5" stroke="#5eead4" stroke-opacity="0.34" stroke-width="1.5" />
        <g class="pp-pill-logo-capsule">
          <rect x="20" y="11" width="24" height="42" rx="12" fill="#ffffff" />
          <path d="M20 32H44V41C44 47.627 38.627 53 32 53C25.373 53 20 47.627 20 41V32Z" fill="#2dd4bf" />
          <circle cx="27.6" cy="23.2" r="1.7" fill="#0f766e" />
          <circle cx="36.4" cy="23.2" r="1.7" fill="#0f766e" />
          <path
            d="M28.2 27.2C29.5 29 34.5 29 35.8 27.2"
            stroke="#0f766e"
            stroke-width="1.6"
            stroke-linecap="round"
          />
        </g>
        <path
          class="pp-pill-logo-sparkle"
          d="M49 12L50.3 15L53.3 16.3L50.3 17.6L49 20.6L47.7 17.6L44.7 16.3L47.7 15L49 12Z"
          fill="#fef08a"
        />
      </svg>
    </span>
  `,
})
export class PillPalLogoComponent {
  @Input() size = 32;
  @Input() variant: 'teal' | 'glass' = 'teal';
  popping = false;

  triggerPop(): void {
    this.popping = false;
    setTimeout(() => {
      this.popping = true;
      setTimeout(() => {
        this.popping = false;
      }, 550);
    }, 10);
  }
}
