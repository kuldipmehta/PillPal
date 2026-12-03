import { CommonModule } from '@angular/common';
import {
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnDestroy,
  Output,
  ViewChild,
  forwardRef,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { IonIcon } from '@ionic/angular/standalone';

export interface SelectOption {
  value: string;
  label: string;
  icon?: string;
  meta?: string;
}

@Component({
  selector: 'app-select',
  standalone: true,
  imports: [CommonModule, IonIcon],
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => PillPalSelectComponent),
      multi: true,
    },
  ],
  template: `
    <div #container class="pp-custom-select" [class.open]="isOpen" [class.disabled]="isDisabled">
      <button
        #triggerBtn
        type="button"
        class="pp-select-trigger"
        [ngClass]="'variant-' + variant"
        [disabled]="isDisabled"
        [attr.aria-label]="ariaLabel || placeholder || 'Select option'"
        [attr.aria-expanded]="isOpen"
        aria-haspopup="listbox"
        (click)="toggle($event)"
      >
        <span class="pp-select-leading">
          <ion-icon *ngIf="activeIcon" [name]="activeIcon" class="pp-select-ico"></ion-icon>
          <span class="pp-select-text">{{ selectedLabel }}</span>
        </span>
        <ion-icon name="chevron-down-outline" class="pp-select-chevron" [class.open]="isOpen"></ion-icon>
      </button>

      <div #portalRoot class="pp-select-portal-root" [hidden]="!isOpen">
        <div *ngIf="isOpen" class="pp-select-backdrop" (click)="close()"></div>

        <div
          *ngIf="isOpen"
          class="pp-select-menu"
          role="listbox"
          [ngStyle]="menuStyle"
          (click)="$event.stopPropagation()"
        >
          <button
            *ngFor="let opt of options"
            type="button"
            role="option"
            class="pp-select-opt"
            [class.selected]="opt.value === currentValue"
            [attr.aria-selected]="opt.value === currentValue"
            (click)="choose(opt, $event)"
          >
            <span class="pp-select-opt-main">
              <ion-icon *ngIf="opt.icon" [name]="opt.icon" class="pp-select-opt-ico"></ion-icon>
              <span class="pp-select-opt-copy">
                <span class="pp-select-opt-lbl">{{ opt.label }}</span>
                <span *ngIf="opt.meta" class="pp-select-opt-meta">{{ opt.meta }}</span>
              </span>
            </span>
            <ion-icon *ngIf="opt.value === currentValue" name="checkmark-outline" class="pp-select-check"></ion-icon>
          </button>
        </div>
      </div>
    </div>
  `,
})
export class PillPalSelectComponent implements ControlValueAccessor, OnDestroy {
  private static activeDropdown: PillPalSelectComponent | null = null;

  @ViewChild('container') container?: ElementRef<HTMLDivElement>;
  @ViewChild('triggerBtn') triggerBtn?: ElementRef<HTMLButtonElement>;
  @ViewChild('portalRoot') portalRoot?: ElementRef<HTMLDivElement>;

  @Input() options: SelectOption[] = [];
  @Input() variant: 'field' | 'pill' | 'dark-pill' = 'field';
  @Input() icon = '';
  @Input() placeholder = 'Select';
  @Input() ariaLabel = '';
  @Input() disabled = false;
  @Output() selectionChange = new EventEmitter<string>();

  currentValue = '';
  cvaDisabled = false;
  isOpen = false;
  menuStyle: Record<string, string> = {};

  private onChange: (val: string) => void = () => {};
  private onTouched: () => void = () => {};

  get isDisabled(): boolean {
    return this.disabled || this.cvaDisabled;
  }

  get selectedOption(): SelectOption | undefined {
    return this.options.find((o) => o.value === this.currentValue) ?? this.options[0];
  }

  get selectedLabel(): string {
    return this.selectedOption?.label || this.placeholder;
  }

  get activeIcon(): string {
    return this.selectedOption?.icon || this.icon || '';
  }

  writeValue(val: string | null | undefined): void {
    this.currentValue = val ?? '';
  }

  registerOnChange(fn: (val: string) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.cvaDisabled = isDisabled;
  }

  toggle(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    if (this.isDisabled) return;

    if (this.isOpen) {
      this.close();
      return;
    }

    if (PillPalSelectComponent.activeDropdown && PillPalSelectComponent.activeDropdown !== this) {
      PillPalSelectComponent.activeDropdown.close();
    }
    PillPalSelectComponent.activeDropdown = this;
    this.mountPortalToBody();
    this.updatePosition();
    this.isOpen = true;
  }

  choose(opt: SelectOption, event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.currentValue = opt.value;
    this.onChange(opt.value);
    this.onTouched();
    this.selectionChange.emit(opt.value);
    this.close();
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.onTouched();
    this.restorePortal();
    if (PillPalSelectComponent.activeDropdown === this) {
      PillPalSelectComponent.activeDropdown = null;
    }
  }

  ngOnDestroy(): void {
    if (PillPalSelectComponent.activeDropdown === this) {
      PillPalSelectComponent.activeDropdown = null;
    }
    const portal = this.portalRoot?.nativeElement;
    if (portal && portal.parentNode === document.body) {
      document.body.removeChild(portal);
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.close();
  }

  @HostListener('window:resize')
  onResize(): void {
    if (this.isOpen) {
      this.updatePosition();
    }
  }

  private mountPortalToBody(): void {
    const portal = this.portalRoot?.nativeElement;
    if (portal && portal.parentNode !== document.body) {
      document.body.appendChild(portal);
    }
  }

  private restorePortal(): void {
    const portal = this.portalRoot?.nativeElement;
    const host = this.container?.nativeElement;
    if (portal && host && portal.parentNode !== host) {
      host.appendChild(portal);
    }
  }

  private updatePosition(): void {
    const el = this.triggerBtn?.nativeElement;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const minW = this.variant === 'field' ? rect.width : Math.max(rect.width, 195);
    const width = Math.min(Math.max(minW, rect.width), Math.min(340, vw - 24));
    let left = rect.left;
    if (left + width > vw - 12) {
      left = Math.max(12, rect.right - width);
    }
    if (left < 12) left = 12;

    const spaceBelow = vh - rect.bottom - 14;
    const spaceAbove = rect.top - 14;
    const openUp = spaceBelow < 200 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(140, Math.min(270, openUp ? spaceAbove : spaceBelow));

    this.menuStyle = openUp
      ? {
          left: `${Math.round(left)}px`,
          bottom: `${Math.round(vh - rect.top + 6)}px`,
          width: `${Math.round(width)}px`,
          maxHeight: `${Math.round(maxHeight)}px`,
        }
      : {
          left: `${Math.round(left)}px`,
          top: `${Math.round(rect.bottom + 6)}px`,
          width: `${Math.round(width)}px`,
          maxHeight: `${Math.round(maxHeight)}px`,
        };
  }
}
