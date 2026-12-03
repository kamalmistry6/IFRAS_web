import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { FaceStatus, StudentProfile } from 'src/app/api/models';
import { FacesService } from 'src/app/api/services';
import { GlobalException } from 'src/app/core/exceptions';
import { ConfirmService, ToastService } from 'src/app/core/services';
import { AdminModule } from '../admin.module';
import { StudentFaceComponent } from './student-face.component';

const student = { public_id: 's-12', full_name: 'Rahul Sharma' } as StudentProfile;

const photo = (id: string, created = '2026-12-02T10:30:00+05:30') => ({
  public_id: id,
  created_at: created,
  detection_score: 0.97,
});

const status = (count: number, max = 5): FaceStatus => ({
  enrolled: count > 0,
  count,
  max,
  photos: Array.from({ length: count }, (_, index) => photo(`p-${index + 1}`)),
});

describe('StudentFaceComponent', () => {
  let faces: Record<string, ReturnType<typeof vi.fn>>;
  let toast: { success: ReturnType<typeof vi.fn> };
  let confirm: { confirm: ReturnType<typeof vi.fn> };

  function create(initial: FaceStatus = status(0)) {
    faces = {
      status: vi.fn().mockReturnValue(of(initial)),
      addPhoto: vi.fn().mockReturnValue(of(status(1))),
      removePhoto: vi.fn().mockReturnValue(of(undefined)),
      removeAll: vi.fn().mockReturnValue(of(undefined)),
    };
    toast = { success: vi.fn() };
    confirm = { confirm: vi.fn().mockReturnValue(of(true)) };

    TestBed.configureTestingModule({
      imports: [AdminModule],
      providers: [
        { provide: FacesService, useValue: faces },
        { provide: ToastService, useValue: toast },
        { provide: ConfirmService, useValue: confirm },
      ],
    });

    const fixture = TestBed.createComponent(StudentFaceComponent);
    fixture.componentRef.setInput('student', student);
    fixture.detectChanges();
    return {
      fixture,
      component: fixture.componentInstance,
      element: fixture.nativeElement as HTMLElement,
    };
  }

  const text = (element: HTMLElement) => element.textContent?.replace(/\s+/g, ' ') ?? '';

  it('loads the enrolment of the student by their public id', () => {
    create();

    expect(faces['status']).toHaveBeenCalledWith('s-12');
  });

  it('says a student is not enrolled, and offers the camera and a file', () => {
    const { element } = create(status(0));

    expect(text(element)).toContain('Not enrolled');
    expect(text(element)).toContain('Add photo with the camera');
    expect(text(element)).toContain('Upload a photo');
    expect(element.querySelector('.photos')).toBeNull();
    expect(text(element)).not.toContain('Remove all face photos');
  });

  it('shows how many photos are enrolled and lists them', () => {
    const { element } = create(status(3));

    expect(text(element)).toContain('Enrolled · 3 of 5');
    expect(element.querySelectorAll('.photos li').length).toBe(3);
    expect(text(element)).toContain('Photo 1');
    expect(text(element)).toContain('Remove all face photos');
  });

  it('never shows a face print, only counts and dates', () => {
    const { element } = create(status(2));

    expect(element.querySelector('img')).toBeNull();
    expect(text(element)).not.toContain('embedding');
  });

  it('opens the camera with a hint for the next angle, and closes it again', () => {
    const { component, element, fixture } = create(status(1));
    expect(element.querySelector('app-camera')).toBeNull();

    component.toggleCamera();
    fixture.detectChanges();

    expect(element.querySelector('app-camera')).not.toBeNull();
    expect(text(element)).toContain('Photo 2');
    expect(text(element)).toContain('Turn your head a little to the left.');

    component.toggleCamera();
    fixture.detectChanges();
    expect(element.querySelector('app-camera')).toBeNull();
  });

  it('adds a photo from the camera and shows the new count', () => {
    const { component, element, fixture } = create(status(0));
    const blob = new Blob(['jpeg'], { type: 'image/jpeg' });

    component.add(blob);
    fixture.detectChanges();

    expect(faces['addPhoto']).toHaveBeenCalledWith('s-12', blob);
    expect(component.busy).toBe(false);
    expect(text(element)).toContain('Enrolled · 1 of 5');
    expect(toast.success).toHaveBeenCalledWith('Photo added', '1 of 5 enrolled');
  });

  it("shows the server's reason when a photo is refused, and keeps the camera open", () => {
    const { component, element, fixture } = create(status(0));
    component.toggleCamera();
    faces['addPhoto'].mockReturnValue(
      throwError(
        () =>
          new GlobalException({
            status: 400,
            message: 'The face is too small or too far away. Move closer to the camera.',
            code: 'TOO_SMALL',
          }),
      ),
    );

    component.add(new Blob(['x']));
    fixture.detectChanges();

    expect(element.querySelector('[role="alert"]')?.textContent).toContain('Move closer');
    expect(component.busy).toBe(false);
    expect(component.camera).toBe(true);
    expect(component.status!.count).toBe(0);
  });

  it('takes one photo at a time', () => {
    const { component } = create(status(0));
    component.busy = true;

    component.add(new Blob(['x']));

    expect(faces['addPhoto']).not.toHaveBeenCalled();
  });

  it('closes the camera and stops offering photos when the student has the most allowed', () => {
    const { component, element, fixture } = create(status(4));
    component.toggleCamera();
    faces['addPhoto'].mockReturnValue(of(status(5)));

    component.add(new Blob(['x']));
    fixture.detectChanges();

    expect(component.camera).toBe(false);
    expect(component.full).toBe(true);
    expect(text(element)).toContain('the most photos allowed');
    expect(text(element)).not.toContain('Add photo with the camera');
  });

  it('uploads a chosen file, and clears the file box so the same file can be chosen again', () => {
    const { component, element } = create(status(0));
    const file = new File(['png'], 'me.png', { type: 'image/png' });
    const input = element.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });

    component.chooseFile({ target: input } as unknown as Event);

    expect(faces['addPhoto']).toHaveBeenCalledWith('s-12', file);
    expect(input.value).toBe('');
  });

  it('does nothing when the file box is closed without a file', () => {
    const { component, element } = create(status(0));
    const input = element.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: [], configurable: true });

    component.chooseFile({ target: input } as unknown as Event);

    expect(faces['addPhoto']).not.toHaveBeenCalled();
  });

  it('asks before removing a photo, then removes it and reloads', () => {
    const { component } = create(status(2));
    faces['status'].mockClear();

    component.remove(component.status!.photos[1]);

    expect(confirm.confirm.mock.calls[0][0]).toMatchObject({ danger: true, confirmText: 'Remove' });
    expect(faces['removePhoto']).toHaveBeenCalledWith('s-12', 'p-2');
    expect(faces['status']).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith('Photo removed');
  });

  it('keeps the photo when the administrator declines', () => {
    const { component } = create(status(2));
    confirm.confirm.mockReturnValue(of(false));

    component.remove(component.status!.photos[0]);

    expect(faces['removePhoto']).not.toHaveBeenCalled();
  });

  it('asks, naming the student, before removing every photo', () => {
    const { component } = create(status(3));

    component.removeAll();

    expect(confirm.confirm.mock.calls[0][0].message).toContain('Rahul Sharma');
    expect(confirm.confirm.mock.calls[0][0]).toMatchObject({ danger: true });
    expect(faces['removeAll']).toHaveBeenCalledWith('s-12');
    expect(toast.success).toHaveBeenCalledWith('Face data removed');
  });

  it('does not remove them all when the administrator declines', () => {
    const { component } = create(status(3));
    confirm.confirm.mockReturnValue(of(false));

    component.removeAll();

    expect(faces['removeAll']).not.toHaveBeenCalled();
  });

  it('shows the reason when removing fails', () => {
    const { component, element, fixture } = create(status(2));
    faces['removePhoto'].mockReturnValue(
      throwError(() => new GlobalException({ status: 404, message: 'Not found' })),
    );

    component.remove(component.status!.photos[0]);
    fixture.detectChanges();

    expect(element.querySelector('[role="alert"]')?.textContent).toContain('Not found');
  });

  it('shows the error when the enrolment cannot be loaded', () => {
    faces = { status: vi.fn() };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [AdminModule],
      providers: [
        {
          provide: FacesService,
          useValue: {
            status: vi
              .fn()
              .mockReturnValue(
                throwError(() => new GlobalException({ status: 500, message: 'Server error' })),
              ),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(StudentFaceComponent);
    fixture.componentRef.setInput('student', student);

    fixture.detectChanges();

    expect(fixture.componentInstance.loading).toBe(false);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Server error');
  });

  /** The text of an element that may be missing, with spaces tidied. */
  const textOf = (element: Element | null) => element?.textContent?.replace(/\s+/g, ' ') ?? '';

  describe('the card', () => {
    it("says in plain words what the enrolment means, using the student's first name", () => {
      const named = { ...student, first_name: 'Rahul' } as StudentProfile;
      const { element, fixture } = create(status(0));
      fixture.componentRef.setInput('student', named);
      fixture.detectChanges();

      expect(textOf(element.querySelector('.lead'))).toContain(
        'Not set up yet: Rahul is marked by hand',
      );

      fixture.componentInstance.status = status(3);
      fixture.detectChanges();

      expect(textOf(element.querySelector('.lead'))).toContain(
        'Ready: the camera can mark Rahul present',
      );
    });

    it('falls back to the full name when there is no first name', () => {
      const { component } = create(status(0));

      expect(component.firstName).toBe('Rahul Sharma');
    });

    it('fills the ring with the share of photos enrolled, green once enrolled', () => {
      const none = create(status(0));
      const ring = () => none.element.querySelector<HTMLElement>('.ring')!;
      expect(ring().style.getPropertyValue('--filled')).toBe('0');
      expect(ring().classList.contains('done')).toBe(false);
      expect(textOf(ring())).toContain('0/5');

      none.component.status = status(2);
      none.fixture.detectChanges();

      expect(ring().style.getPropertyValue('--filled')).toBe('0.4');
      expect(ring().classList.contains('done')).toBe(true);
    });
  });

  describe('the camera popup', () => {
    const popup = (element: HTMLElement) => element.querySelector('.modal-backdrop');

    function open(initial = status(1)) {
      const view = create(initial);
      view.component.toggleCamera();
      view.fixture.detectChanges();
      return view;
    }

    it('opens over the page with the angle to take next', () => {
      const { element } = open();

      expect(popup(element)).not.toBeNull();
      expect(element.querySelector('[role="dialog"]')?.getAttribute('aria-modal')).toBe('true');
      expect(textOf(element.querySelector('.modal'))).toContain('Photo 2:');
      expect(textOf(element.querySelector('.modal-header'))).toContain('1 of 5');
    });

    it('closes with its button, a click outside, or Escape', () => {
      const { component, element, fixture } = open();

      element.querySelector<HTMLButtonElement>('.modal-header button')!.click();
      expect(component.camera).toBe(false);

      component.toggleCamera();
      fixture.detectChanges();
      (popup(element) as HTMLElement).click();
      expect(component.camera).toBe(false);

      component.toggleCamera();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(component.camera).toBe(false);
    });

    it('stays open for a click inside it', () => {
      const { component, element } = open();

      element.querySelector<HTMLElement>('.modal')!.click();

      expect(component.camera).toBe(true);
    });

    it('takes a photo with the round button or Space, one at a time', () => {
      const { component } = open();
      const capture = vi.fn();
      component.cameraView = { capture } as unknown as typeof component.cameraView;

      component.shoot();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      component.busy = true;
      component.shoot();

      expect(capture).toHaveBeenCalledTimes(2);
    });

    it('leaves Space alone on a focused button, and when the popup is closed', () => {
      const { component } = open();
      const capture = vi.fn();
      component.cameraView = { capture } as unknown as typeof component.cameraView;
      const button = document.createElement('button');
      document.body.append(button);

      button.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      component.closeCamera();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));

      expect(capture).not.toHaveBeenCalled();
      button.remove();
    });

    it('shows a refused photo inside the popup, not on the card', () => {
      const { component, element, fixture } = open();
      faces['addPhoto'].mockReturnValue(
        throwError(() => new GlobalException({ status: 400, message: 'Move closer.' })),
      );

      component.add(new Blob(['x']));
      fixture.detectChanges();

      expect(textOf(element.querySelector('.modal [role="alert"]'))).toContain('Move closer.');
      expect(element.querySelector('.faces [role="alert"]')).toBeNull();
    });
  });

  it('suggests a different angle for each photo', () => {
    const { component } = create(status(0));
    const hints = new Set<string>();

    for (const count of [0, 1, 2, 3, 4]) {
      component.status = status(count);
      hints.add(component.nextHint);
    }

    expect(hints.size).toBe(5);
  });
});
