import { TestBed } from '@angular/core/testing';
import { FaceScanResult, FaceStudent } from 'src/app/api/models';
import { AttendanceModule } from '../attendance.module';
import { ScanDockComponent } from './scan-dock.component';

const aarav: FaceStudent = { record: 'r1', student_name: 'Aarav Sharma', roll_number: '1' };
const diya: FaceStudent = { record: 'r2', student_name: 'Diya Nair', roll_number: '2' };

const found = (overrides: Partial<FaceScanResult> = {}): FaceScanResult => ({
  status: 'MATCH',
  message: 'Aarav Sharma marked Present.',
  face_count: 1,
  student: { ...aarav, score: 0.9 },
  marked: true,
  already_marked: false,
  candidates: [],
  not_enrolled: 0,
  ...overrides,
});

describe('ScanDockComponent', () => {
  function create(inputs: Partial<ScanDockComponent> = {}) {
    // No camera in the test browser: the dock still shows, the picture says so.
    Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true });
    TestBed.configureTestingModule({ imports: [AttendanceModule] });
    const fixture = TestBed.createComponent(ScanDockComponent);
    Object.assign(fixture.componentInstance, { present: 3, total: 15, ...inputs });
    fixture.detectChanges();
    const component = fixture.componentInstance;
    const capture = vi.fn();
    component.camera = { capture } as unknown as typeof component.camera;

    return { fixture, component, element: fixture.nativeElement as HTMLElement, capture };
  }

  const text = (element: Element | null) => element?.textContent?.replace(/\s+/g, ' ') ?? '';
  const press = (key: string, target: EventTarget = document.body) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

  it('shows how many are present, and how to start', () => {
    const { element } = create();

    expect(text(element.querySelector('.dock-count'))).toContain('3/15 present');
    expect(text(element)).toContain('Press the round button, or Space');
    expect(element.querySelector('app-camera')).not.toBeNull();
  });

  it('shows a clear match with its name, roll and Undo', () => {
    const { element } = create({ result: found() });
    const card = element.querySelector('.found.success')!;

    expect(text(card)).toContain('Aarav Sharma');
    expect(text(card)).toContain('Roll 1');
    expect(text(card)).toContain('marked Present');
    expect(text(card.querySelector('button'))).toContain('Undo');
  });

  it('offers no Undo for a student who was already present', () => {
    const { element } = create({
      result: found({ marked: false, already_marked: true, message: 'Already marked.' }),
    });

    expect(element.querySelector('.found.success button')).toBeNull();
  });

  it('reports Undo and the chosen student to the page', () => {
    const { component, element, fixture } = create({ result: found() });
    const undone = vi.fn();
    const chosen: FaceStudent[] = [];
    component.undo.subscribe(undone);
    component.choose.subscribe((student) => chosen.push(student));

    element.querySelector<HTMLButtonElement>('.found.success button')!.click();
    component.result = found({
      status: 'UNSURE',
      student: null,
      marked: false,
      candidates: [aarav, diya],
    });
    fixture.detectChanges();
    element.querySelectorAll<HTMLButtonElement>('.choices button')[1].click();

    expect(undone).toHaveBeenCalledTimes(1);
    expect(chosen).toEqual([diya]);
  });

  it('asks who it is when unsure, with the closest students', () => {
    const { element } = create({
      result: found({ status: 'UNSURE', student: null, marked: false, candidates: [aarav, diya] }),
    });

    expect(text(element.querySelector('.found.warning'))).toContain('Who is this?');
    expect([...element.querySelectorAll('.choices button')].map((b) => text(b).trim())).toEqual([
      'Aarav Sharma Roll 1',
      'Diya Nair Roll 2',
    ]);
  });

  it('locks the choices while a frame is being checked', () => {
    const { element } = create({
      scanning: true,
      result: found({ status: 'UNSURE', student: null, marked: false, candidates: [aarav] }),
    });

    expect(element.querySelector<HTMLButtonElement>('.choices button')!.disabled).toBe(true);
  });

  it("shows the server's message when nobody is found", () => {
    const { element } = create({
      result: found({ status: 'TOO_SMALL', student: null, marked: false, message: 'Move closer.' }),
    });

    expect(text(element.querySelector('.found.neutral'))).toContain('Move closer.');
  });

  it('shows a problem as an alert, without the starting hint', () => {
    const { element } = create({ problem: 'Face recognition is not available right now.' });

    expect(text(element.querySelector('[role="alert"].found'))).toContain('not available');
    expect(text(element)).not.toContain('Press the round button');
  });

  it('reminds the teacher of students without a face', () => {
    const { element } = create({ result: found({ not_enrolled: 4 }) });

    expect(text(element.querySelector('.note-small'))).toContain(
      '4 students have no face enrolled',
    );
  });

  it('folds down to its title bar and opens again, keeping the camera', () => {
    const { component, element, fixture } = create();
    const fold = element.querySelector<HTMLButtonElement>('.fold')!;

    fold.click();
    fixture.detectChanges();
    expect(component.collapsed).toBe(true);
    expect(element.querySelector('.scan-dock')!.classList.contains('collapsed')).toBe(true);
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(element.querySelector('app-camera')).not.toBeNull();

    fold.click();
    fixture.detectChanges();
    expect(component.collapsed).toBe(false);
  });

  it('tells the page when it is closed', () => {
    const { component, element } = create();
    const closed = vi.fn();
    component.closed.subscribe(closed);

    element.querySelector<HTMLButtonElement>('[aria-label="Close camera"]')!.click();

    expect(closed).toHaveBeenCalled();
  });

  describe('taking a frame', () => {
    it('takes one with the round button', () => {
      const { component, capture } = create();

      component.shoot();

      expect(capture).toHaveBeenCalledTimes(1);
    });

    it('takes one with Space', () => {
      const { capture } = create();

      press(' ');

      expect(capture).toHaveBeenCalledTimes(1);
    });

    it('leaves Space alone in the search box and on buttons', () => {
      const { capture } = create();
      const input = document.createElement('input');
      const button = document.createElement('button');
      document.body.append(input, button);

      press(' ', input);
      press(' ', button);

      expect(capture).not.toHaveBeenCalled();
      input.remove();
      button.remove();
    });

    it('ignores other keys', () => {
      const { capture } = create();

      press('Enter');
      press('a');

      expect(capture).not.toHaveBeenCalled();
    });

    it('takes none while the last frame is being checked, or when folded down', () => {
      const { component, capture } = create({ scanning: true });

      component.shoot();
      press(' ');
      component.scanning = false;
      component.collapsed = true;
      component.shoot();
      press(' ');

      expect(capture).not.toHaveBeenCalled();
    });

    it('hands the frame from the camera to the page', () => {
      const { component, element, fixture } = create();
      const frames: Blob[] = [];
      component.captured.subscribe((frame) => frames.push(frame));
      const frame = new Blob(['f'], { type: 'image/jpeg' });

      fixture.debugElement
        .query((node) => node.name === 'app-camera')
        .triggerEventHandler('captured', frame);

      expect(frames).toEqual([frame]);
      expect(element).toBeTruthy();
    });
  });
});
