import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnDestroy,
  OnInit,
  Output,
  ViewChild,
} from '@angular/core';

/** Photos are scaled down to this width: plenty for a face at arm's length, and a small upload. */
const MAX_WIDTH = 1280;
const JPEG_QUALITY = 0.9;

type CameraState = 'starting' | 'live' | 'error';

/**
 * A live camera (laptop webcam, phone, USB camera) with one button. Each press takes one still
 * frame and emits it as a JPEG; the picture is never kept or sent anywhere by this component.
 *
 *   <app-camera buttonLabel="Mark attendance" [busy]="checking" (captured)="scan($event)">
 *
 * The browser asks for permission the first time, and only allows a camera on HTTPS (or localhost).
 * The camera is switched off when the component goes away.
 */
@Component({
  selector: 'app-camera',
  standalone: false,
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div class="camera">
      <div class="frame" [class.mirror]="mirrored">
        <video #video autoplay playsinline muted></video>

        @if (state === 'starting') {
          <div class="overlay">Starting the camera...</div>
        }

        @if (state === 'error') {
          <div class="overlay problem" role="alert">
            <p>{{ error }}</p>
            <button class="btn btn-secondary btn-sm" type="button" (click)="start()">
              Try again
            </button>
          </div>
        }

        @if (state === 'live') {
          <!-- Anything drawn over the picture, such as a guide for the face. -->
          <ng-content></ng-content>
        }

        <div class="flash" [class.on]="flashing"></div>
      </div>

      <div class="controls">
        @if (showButton) {
          <button
            class="btn btn-primary btn-lg"
            type="button"
            [class.is-loading]="busy"
            [disabled]="state !== 'live' || disabled || busy"
            (click)="capture()"
          >
            {{ busy ? busyLabel : buttonLabel }}
          </button>
        }

        @if (canSwitch) {
          <button class="btn btn-secondary" type="button" (click)="switchCamera()">
            Switch camera
          </button>
        }
      </div>
    </div>
  `,
  styles: [
    `
      .camera {
        display: grid;
        gap: var(--space-3);
      }

      .frame {
        position: relative;
        // A parent may change the shape and height (a phone wants a tall picture).
        aspect-ratio: var(--camera-ratio, 4 / 3);
        max-height: var(--camera-max-height, 24rem);
        width: 100%;
        overflow: hidden;
        border-radius: var(--radius-lg);
        background: #0b0b14;
      }

      video {
        width: 100%;
        height: 100%;
        // Fill the box (cropping the edges), or "contain" to show the whole picture: a phone's tall
        // picture in a wide box would otherwise look zoomed in.
        object-fit: var(--camera-fit, cover);
      }

      // A mirror feels natural for the front camera. The photo that is sent is not mirrored.
      .mirror video {
        transform: scaleX(-1);
      }

      .overlay {
        position: absolute;
        inset: 0;
        display: grid;
        place-content: center;
        justify-items: center;
        gap: var(--space-3);
        padding: var(--space-4);
        background: rgb(11 11 20 / 80%);
        color: #fff;
        text-align: center;

        p {
          margin: 0;
          max-width: 24rem;
        }
      }

      .flash {
        position: absolute;
        inset: 0;
        background: #fff;
        opacity: 0;
        pointer-events: none;
        transition: opacity 220ms ease-out;

        &.on {
          opacity: 0.7;
          transition: none;
        }
      }

      .controls {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-3);

        .btn-primary {
          flex: 1;
          min-width: 12rem;
        }
      }
    `,
  ],
})
export class CameraComponent implements OnInit, OnDestroy {
  /** The text of the button. */
  @Input() buttonLabel = 'Take photo';
  /** The text of the button while the parent works on the last photo (`busy`). */
  @Input() busyLabel = 'Checking...';
  @Input() busy = false;
  @Input() disabled = false;
  /** Show the front camera like a mirror. */
  @Input() mirror = true;
  /** Show the button; without it the parent takes frames itself with `grab()`. */
  @Input() showButton = true;

  /** One still frame, as a JPEG. */
  @Output() captured = new EventEmitter<Blob>();

  @ViewChild('video', { static: true }) video!: ElementRef<HTMLVideoElement>;

  state: CameraState = 'starting';
  error = '';
  flashing = false;
  /** There is more than one camera to choose from (a phone has two). */
  canSwitch = false;

  private facing: 'user' | 'environment' = 'user';
  private stream: MediaStream | null = null;
  private starts = 0;

  get mirrored(): boolean {
    return this.mirror && this.facing === 'user';
  }

  ngOnInit(): void {
    void this.start();
  }

  ngOnDestroy(): void {
    this.stop();
  }

  async start(): Promise<void> {
    this.stop();
    this.state = 'starting';
    this.error = '';
    const attempt = ++this.starts;
    const media = navigator.mediaDevices;

    if (!media?.getUserMedia) {
      this.fail(
        'This browser cannot use the camera here. Open the site over HTTPS, in an up-to-date browser.',
      );
      return;
    }

    try {
      const stream = await media.getUserMedia({
        video: { facingMode: this.facing, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });

      // The camera was switched off (or restarted) while the browser was asking.
      if (attempt !== this.starts) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      this.stream = stream;
      const element = this.video.nativeElement;
      element.srcObject = stream;
      await Promise.resolve(element.play?.()).catch(() => undefined);
      this.state = 'live';
      this.canSwitch =
        (await media.enumerateDevices?.().catch(() => []))?.filter(
          (device) => device.kind === 'videoinput',
        ).length > 1;
    } catch (error) {
      if (attempt === this.starts) this.fail(this.describe(error));
    }
  }

  switchCamera(): void {
    this.facing = this.facing === 'user' ? 'environment' : 'user';
    void this.start();
  }

  /** Takes one frame. Nothing happens while the camera is not live, or the parent is busy. */
  capture(): void {
    if (this.busy || this.disabled) return;

    void this.grab().then((blob) => {
      if (!blob) return;
      this.flash();
      this.captured.emit(blob);
    });
  }

  /**
   * One frame of the live picture, as a JPEG at most `maxWidth` wide; null while the camera is not
   * live. For a parent that takes frames itself (a guided face scan takes one every moment).
   */
  grab(maxWidth = MAX_WIDTH, quality = JPEG_QUALITY): Promise<Blob | null> {
    if (this.state !== 'live') return Promise.resolve(null);

    const video = this.video.nativeElement;
    const { videoWidth, videoHeight } = video;
    if (!videoWidth || !videoHeight) return Promise.resolve(null);

    const scale = Math.min(1, maxWidth / videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(videoWidth * scale);
    canvas.height = Math.round(videoHeight * scale);

    const context = canvas.getContext('2d');
    if (!context) return Promise.resolve(null);

    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  }

  private flash(): void {
    this.flashing = true;
    setTimeout(() => (this.flashing = false), 80);
  }

  private stop(): void {
    this.starts++;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;

    if (this.video?.nativeElement) this.video.nativeElement.srcObject = null;
  }

  private fail(message: string): void {
    this.state = 'error';
    this.error = message;
    this.canSwitch = false;
  }

  private describe(error: unknown): string {
    switch ((error as DOMException)?.name) {
      case 'NotAllowedError':
      case 'SecurityError':
        return "The camera is blocked. Allow it with the camera icon in the browser's address bar, then try again.";
      case 'NotFoundError':
      case 'OverconstrainedError':
        return 'No camera was found on this device. Connect one, or check that it is switched on.';
      case 'NotReadableError':
        return 'The camera is being used by another app. Close it, then try again.';
      default:
        return 'The camera could not be started. Check that a camera is connected and switched on (some laptops have a camera key or a sliding cover), and that no other app is using it.';
    }
  }
}
