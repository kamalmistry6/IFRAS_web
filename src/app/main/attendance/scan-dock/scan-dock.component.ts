import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  HostListener,
  Input,
  Output,
  ViewChild,
} from '@angular/core';
import { FaceScanResult, FaceStudent } from 'src/app/api/models';
import { CameraComponent } from 'src/app/shared/components/camera/camera.component';

/**
 * The floating camera of Take attendance: a small window pinned to the bottom right (the whole
 * screen on a phone), with a round shutter over the picture and the last result under it. It only
 * shows things and reports what the teacher does; the page does the marking.
 */
@Component({
  selector: 'app-scan-dock',
  standalone: false,
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './scan-dock.component.html',
  styleUrls: ['./scan-dock.component.scss'],
})
export class ScanDockComponent {
  /** Students marked Present so far, and in the lecture. */
  @Input() present = 0;
  @Input() total = 0;
  /** The last frame is being checked. */
  @Input() scanning = false;
  /** What the last frame found, or null before the first one. */
  @Input() result: FaceScanResult | null = null;
  /** The last frame could not be checked at all. */
  @Input() problem = '';

  /** One frame of the student in front of the camera. */
  @Output() captured = new EventEmitter<Blob>();
  /** Take back what the last scan marked. */
  @Output() undo = new EventEmitter<void>();
  /** The teacher chose one of an unsure scan's students. */
  @Output() choose = new EventEmitter<FaceStudent>();
  @Output() closed = new EventEmitter<void>();

  @ViewChild(CameraComponent) camera?: CameraComponent;

  /** Folded down to its title bar; the camera keeps running. */
  collapsed = false;

  toggle(): void {
    this.collapsed = !this.collapsed;
  }

  /** The round button. */
  shoot(): void {
    if (!this.scanning && !this.collapsed) this.camera?.capture();
  }

  /** Space takes a frame too, so the teacher need not aim for the button each time. */
  @HostListener('document:keydown', ['$event'])
  onKey(event: KeyboardEvent): void {
    if (event.key !== ' ' || this.collapsed) return;

    // Space still types in the search box and presses a focused button.
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, button, [contenteditable="true"]')) return;

    event.preventDefault();
    this.shoot();
  }
}
