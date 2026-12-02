import { ChangeDetectionStrategy, Component, Input, OnInit } from '@angular/core';
import { filter, switchMap } from 'rxjs';
import { FacePhoto, FaceStatus, StudentProfile } from 'src/app/api/models';
import { FacesService } from 'src/app/api/services';
import { GlobalException } from 'src/app/core/exceptions';
import { ConfirmService, ToastService } from 'src/app/core/services';

/**
 * Face enrolment of one student, on their page: how many photos are enrolled, adding a photo with
 * the camera or from a file, and removing them. Only a face print is kept for each photo, never the
 * photo. For administrators and the head of the student's department.
 */
@Component({
  selector: 'app-student-face',
  standalone: false,
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './student-face.component.html',
  styleUrls: ['./student-face.component.scss'],
})
export class StudentFaceComponent implements OnInit {
  @Input({ required: true }) student!: StudentProfile;

  status: FaceStatus | null = null;
  loading = true;
  /** A problem with the last photo or with loading, in the server's words. */
  problem = '';

  /** The camera is open. */
  camera = false;
  /** A photo is on its way to the server. */
  busy = false;

  constructor(
    private faces: FacesService,
    private confirm: ConfirmService,
    private toast: ToastService,
  ) {}

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading = true;
    this.problem = '';

    this.faces.status(this.student.public_id).subscribe({
      next: (status) => {
        this.status = status;
        this.loading = false;
      },
      error: (error: GlobalException) => {
        this.loading = false;
        this.problem = error.message;
      },
    });
  }

  /** The student has the most photos allowed. */
  get full(): boolean {
    return !!this.status && this.status.count >= this.status.max;
  }

  /** What the next photo should be, to get different head angles. */
  get nextHint(): string {
    const hints = [
      'Face the camera straight on.',
      'Turn your head a little to the left.',
      'Turn your head a little to the right.',
      'Look straight on, a little further back.',
      'Any other clear photo, for example with glasses off.',
    ];
    return hints[Math.min(this.status?.count ?? 0, hints.length - 1)];
  }

  toggleCamera(): void {
    this.camera = !this.camera;
    this.problem = '';
  }

  /** A photo from the camera, or from a chosen file. */
  add(photo: Blob): void {
    if (this.busy) return;

    this.busy = true;
    this.problem = '';

    this.faces.addPhoto(this.student.public_id, photo).subscribe({
      next: (status) => {
        this.busy = false;
        this.status = status;
        this.toast.success('Photo added', `${status.count} of ${status.max} enrolled`);
        if (this.full) this.camera = false;
      },
      error: (error: GlobalException) => {
        this.busy = false;
        this.problem = error.message;
      },
    });
  }

  chooseFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';

    if (file) this.add(file);
  }

  remove(photo: FacePhoto): void {
    this.confirm
      .confirm({
        title: 'Remove this photo?',
        message: 'Its face print is deleted. The student can still be recognised from the others.',
        confirmText: 'Remove',
        danger: true,
      })
      .pipe(
        filter(Boolean),
        switchMap(() => this.faces.removePhoto(this.student.public_id, photo.public_id)),
      )
      .subscribe({
        next: () => {
          this.toast.success('Photo removed');
          this.load();
        },
        error: (error: GlobalException) => (this.problem = error.message),
      });
  }

  removeAll(): void {
    this.confirm
      .confirm({
        title: 'Remove all face photos?',
        message: `${this.student.full_name} will no longer be recognised by the camera and has to be marked by hand until enrolled again.`,
        confirmText: 'Remove all',
        danger: true,
      })
      .pipe(
        filter(Boolean),
        switchMap(() => this.faces.removeAll(this.student.public_id)),
      )
      .subscribe({
        next: () => {
          this.toast.success('Face data removed');
          this.camera = false;
          this.load();
        },
        error: (error: GlobalException) => (this.problem = error.message),
      });
  }
}
