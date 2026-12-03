import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { AttendanceSessionDetail, FaceScanResult } from 'src/app/api/models';
import { AttendanceService, FacesService } from 'src/app/api/services';
import { GlobalException } from 'src/app/core/exceptions';
import { ConfirmService, ToastService } from 'src/app/core/services';
import { UserType } from 'src/app/auth/enums';
import { AuthService } from 'src/app/auth/services';
import { AttendanceModule } from '../attendance.module';
import { TakeAttendanceComponent } from './take-attendance.component';

function makeSession(status: 'OPEN' | 'SUBMITTED' | 'CANCELLED' = 'OPEN'): AttendanceSessionDetail {
  return {
    public_id: 'sess-1',
    subject_name: 'Data Structures',
    subject_code: 'CS201',
    date: '2026-10-29',
    start_time: '09:00:00',
    end_time: '10:00:00',
    status,
    total_students: 2,
    present_count: 0,
    absent_count: 2,
    cancellation_reason: '',
    records: [
      {
        public_id: 'r1',
        student_name: 'Aarav Sharma',
        roll_number: '1',
        status: 'ABSENT',
        method: 'MANUAL',
      },
      {
        public_id: 'r2',
        student_name: 'Diya Nair',
        roll_number: '2',
        status: 'ABSENT',
        method: 'MANUAL',
      },
    ],
  } as unknown as AttendanceSessionDetail;
}

describe('TakeAttendanceComponent', () => {
  let attendance: Record<string, ReturnType<typeof vi.fn>>;
  let toast: { success: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  let confirm: { confirm: ReturnType<typeof vi.fn> };
  let faces: Record<string, ReturnType<typeof vi.fn>>;

  function create(
    status: 'OPEN' | 'SUBMITTED' | 'CANCELLED' = 'OPEN',
    userType: UserType = UserType.TEACHER,
    canScan = false,
  ) {
    attendance = {
      session: vi.fn().mockReturnValue(of(makeSession(status))),
      markRecords: vi.fn().mockImplementation((_id, records) => {
        const updated = makeSession();
        updated.present_count = records.filter(
          (r: { status: string }) => r.status === 'PRESENT',
        ).length;
        updated.absent_count = 2 - updated.present_count;
        return of(updated);
      }),
      submit: vi.fn().mockReturnValue(of(makeSession('SUBMITTED'))),
      cancel: vi.fn().mockReturnValue(of(makeSession('CANCELLED'))),
      corrections: vi
        .fn()
        .mockReturnValue(of({ count: 0, next: null, previous: null, results: [] })),
      correct: vi.fn().mockReturnValue(of({})),
    };
    toast = { success: vi.fn(), error: vi.fn() };
    confirm = { confirm: vi.fn().mockReturnValue(of(true)) };
    faces = { scan: vi.fn(), confirm: vi.fn() };

    TestBed.configureTestingModule({
      imports: [AttendanceModule],
      providers: [
        provideRouter([]),
        { provide: AttendanceService, useValue: attendance },
        { provide: ToastService, useValue: toast },
        { provide: ConfirmService, useValue: confirm },
        { provide: FacesService, useValue: faces },
        { provide: AuthService, useValue: { userType, isAuthorizedNow: () => canScan } },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap({ id: 'sess-1' }) } },
        },
      ],
    });

    const fixture = TestBed.createComponent(TakeAttendanceComponent);
    fixture.detectChanges();
    return {
      fixture,
      component: fixture.componentInstance,
      element: fixture.nativeElement as HTMLElement,
    };
  }

  it('lists the students with Present and Absent buttons while the session is open', () => {
    const { element } = create();

    expect(element.textContent).toContain('Aarav Sharma');
    expect(element.querySelectorAll('.segmented').length).toBe(2);
    expect(element.textContent).toContain('Submit');
  });

  it('saves only the student that was changed', () => {
    const { element, fixture } = create();

    element.querySelector<HTMLButtonElement>('.segmented .present')!.click();
    fixture.detectChanges();

    expect(attendance['markRecords']).toHaveBeenCalledWith('sess-1', [
      { public_id: 'r1', status: 'PRESENT' },
    ]);
    expect(fixture.componentInstance.session!.present_count).toBe(1);
    expect(fixture.componentInstance.session!.records[0].status).toBe('PRESENT');
  });

  it('does nothing when the status is already the one that was tapped', () => {
    const { element } = create();

    element.querySelector<HTMLButtonElement>('.segmented .absent')!.click();

    expect(attendance['markRecords']).not.toHaveBeenCalled();
  });

  it('puts the old mark back when saving fails', () => {
    const { component } = create();
    attendance['markRecords'].mockReturnValue(
      throwError(() => new GlobalException({ status: 0, message: 'offline' })),
    );

    component.setStatus(component.session!.records[0], 'PRESENT');

    expect(component.session!.records[0].status).toBe('ABSENT');
    expect(component.saving).toBe(0);
  });

  it('marks everyone present with one call for the students not yet present', () => {
    const { component } = create();

    component.markAllPresent();

    expect(attendance['markRecords']).toHaveBeenCalledWith('sess-1', [
      { public_id: 'r1', status: 'PRESENT' },
      { public_id: 'r2', status: 'PRESENT' },
    ]);
  });

  it('asks before submitting, then locks the session', () => {
    const { component } = create();

    component.submit();

    expect(confirm.confirm).toHaveBeenCalled();
    expect(attendance['submit']).toHaveBeenCalledWith('sess-1');
    expect(component.isSubmitted).toBe(true);
    expect(toast.success).toHaveBeenCalledWith('Attendance submitted');
  });

  it('does not submit when the teacher declines', () => {
    const { component } = create();
    confirm.confirm.mockReturnValue(of(false));

    component.submit();

    expect(attendance['submit']).not.toHaveBeenCalled();
  });

  it('needs a reason to cancel the lecture', () => {
    const { component } = create();

    component.cancelReason = '   ';
    component.cancelLecture();
    expect(attendance['cancel']).not.toHaveBeenCalled();

    component.cancelReason = 'Teacher on leave';
    component.cancelLecture();
    expect(attendance['cancel']).toHaveBeenCalledWith('sess-1', 'Teacher on leave');
    expect(component.isCancelled).toBe(true);
  });

  it('is read-only once submitted, with a Correct button per student', () => {
    const { element } = create('SUBMITTED');

    expect(element.querySelectorAll('.segmented').length).toBe(0);
    expect(element.textContent).toContain('Correct');
    expect(attendance['corrections']).toHaveBeenCalledWith('sess-1');
  });

  it('corrects a student to the opposite status with a reason', () => {
    const { component } = create('SUBMITTED');
    const record = component.session!.records[0];

    component.openCorrection(record);
    component.correctionReason = 'Was in class';
    component.saveCorrection();

    expect(attendance['correct']).toHaveBeenCalledWith('sess-1', {
      record: 'r1',
      status: 'PRESENT',
      reason: 'Was in class',
    });
    expect(component.correcting).toBeNull();
  });

  it('offers no actions on a cancelled lecture and shows why it was cancelled', () => {
    const { element, component, fixture } = create('CANCELLED');
    component.session!.cancellation_reason = 'Holiday';
    fixture.detectChanges();

    expect(component.isCancelled).toBe(true);
    expect(element.textContent).toContain('Holiday');
    expect(element.textContent).not.toContain('Submit');
  });

  describe('the redesigned page', () => {
    it('filters the list by search text and by the Present and Absent chips', () => {
      const { component } = create();
      component.session!.records[0].status = 'PRESENT';

      expect(component.visibleRecords.length).toBe(2);

      component.search = 'diya';
      expect(component.visibleRecords.map((r) => r.roll_number)).toEqual(['2']);

      component.search = '';
      component.filter = 'PRESENT';
      expect(component.visibleRecords.map((r) => r.roll_number)).toEqual(['1']);

      component.filter = 'ABSENT';
      expect(component.visibleRecords.map((r) => r.roll_number)).toEqual(['2']);
    });

    it('also finds a student by roll number', () => {
      const { component } = create();

      component.search = '2';

      expect(component.visibleRecords.map((r) => r.student_name)).toEqual(['Diya Nair']);
    });

    it('works out the counts and the percentage from the list', () => {
      const { component } = create();
      component.session!.records[0].status = 'PRESENT';

      expect(component.counts).toEqual({ all: 2, present: 1, absent: 1 });
      expect(component.percentPresent).toBe(50);
    });

    it('shows the counts in the banner and on the chips', () => {
      const { element, fixture, component } = create();
      component.setStatus(component.session!.records[0], 'PRESENT');
      fixture.detectChanges();

      expect(element.querySelector('.page-banner .stats')?.textContent).toContain('Present');
      expect(element.querySelector('.chips')?.textContent).toContain('Present 1');
      expect(element.querySelector('.meter span')?.getAttribute('style')).toContain('50%');
    });

    it('keeps Submit in an action bar while the session is open', () => {
      const { element } = create();

      expect(element.querySelector('.action-bar')?.textContent).toContain('Submit attendance');
    });

    it('tells who marked it once, not on every row, once submitted', () => {
      const { element, fixture, component } = create('SUBMITTED');
      component.session!.records.forEach((r) => (r.marked_by_name = 'Amit Patil'));
      fixture.detectChanges();

      expect(component.markedBy).toBe('Amit Patil');
      expect(element.querySelector('.note')?.textContent).toContain('Marked by Amit Patil');
      expect(element.querySelector('.action-bar')).toBeNull();
      expect(element.querySelectorAll('.student .btn').length).toBe(2);
    });

    it('says when nothing matches the search', () => {
      const { element, fixture, component } = create();

      component.search = 'zzz';
      fixture.detectChanges();

      expect(element.querySelector('.empty')?.textContent).toContain('No students match');
    });
  });

  describe('marking with the camera', () => {
    const frame = new Blob(['x'], { type: 'image/jpeg' });

    const found = (overrides: Partial<FaceScanResult> = {}): FaceScanResult => ({
      status: 'MATCH',
      message: 'Aarav Sharma marked Present.',
      face_count: 1,
      student: { record: 'r1', student_name: 'Aarav Sharma', roll_number: '1', score: 0.91 },
      marked: true,
      already_marked: false,
      candidates: [],
      not_enrolled: 0,
      ...overrides,
    });

    const nothing = (status: FaceScanResult['status'], message: string): FaceScanResult =>
      found({ status, message, student: null, marked: false, face_count: 0 });

    const text = (element: HTMLElement) => element.textContent?.replace(/\s+/g, ' ') ?? '';

    function open(userType: UserType = UserType.TEACHER) {
      const view = create('OPEN', userType, true);
      view.component.toggleCamera();
      view.fixture.detectChanges();
      return view;
    }

    const scanButton = (element: HTMLElement) =>
      [...element.querySelectorAll<HTMLButtonElement>('.toolbar button')].find((button) =>
        /Scan faces|Close camera/.test(button.textContent ?? ''),
      );

    it('is not offered to someone who may not use the camera', () => {
      const { element, component } = create('OPEN', UserType.TEACHER, false);

      expect(scanButton(element)).toBeUndefined();
      expect(component.canScan).toBe(false);
    });

    it('is offered while the session is open, and only then', () => {
      expect(scanButton(create('OPEN', UserType.TEACHER, true).element)).toBeDefined();

      for (const status of ['SUBMITTED', 'CANCELLED'] as const) {
        TestBed.resetTestingModule();
        const { element, component } = create(status, UserType.TEACHER, true);

        expect(scanButton(element)).toBeUndefined();
        expect(component.canScan).toBe(false);
      }
    });

    it('opens and closes the camera panel from the Scan faces button', () => {
      const { element, fixture } = create('OPEN', UserType.TEACHER, true);
      expect(element.querySelector('app-scan-dock')).toBeNull();

      scanButton(element)!.click();
      fixture.detectChanges();
      expect(element.querySelector('app-scan-dock app-camera')).not.toBeNull();
      expect(text(element)).toContain('to mark attendance');
      expect(element.querySelector('.dock-count')?.textContent).toContain('0/2 present');

      scanButton(element)!.click();
      fixture.detectChanges();
      expect(element.querySelector('app-scan-dock')).toBeNull();
    });

    it('marks the student the server recognised, in the list and the totals', () => {
      const { component, element, fixture } = open();
      faces['scan'].mockReturnValue(of(found()));

      component.scan(frame);
      fixture.detectChanges();

      expect(faces['scan']).toHaveBeenCalledWith('sess-1', frame);
      const record = component.session!.records[0];
      expect([record.status, record.method]).toEqual(['PRESENT', 'FACE_RECOGNITION']);
      expect(component.session!.present_count).toBe(1);
      expect(component.session!.absent_count).toBe(1);
      expect(component.counts).toEqual({ all: 2, present: 1, absent: 1 });
      expect(text(element)).toContain('Aarav Sharma marked Present.');
      expect(element.querySelector('.face-tag')?.textContent).toContain('Face');
      expect(component.justMarked).toBe('r1');
      // the camera marks on the server itself: no second call from the page
      expect(attendance['markRecords']).not.toHaveBeenCalled();
    });

    it('does not change a student who was already marked, and offers no Undo', () => {
      const { component, element, fixture } = open();
      component.session!.records[0].status = 'PRESENT';
      component.session!.present_count = 1;
      component.session!.absent_count = 1;
      faces['scan'].mockReturnValue(
        of(
          found({
            marked: false,
            already_marked: true,
            message: 'Aarav Sharma is already marked Present.',
          }),
        ),
      );

      component.scan(frame);
      fixture.detectChanges();

      expect(component.session!.present_count).toBe(1);
      expect(text(element)).toContain('already marked Present');
      expect(
        [...element.querySelectorAll('.found button')].some((b) => b.textContent?.includes('Undo')),
      ).toBe(false);
    });

    it('takes the mark back with Undo', () => {
      const { component, element, fixture } = open();
      faces['scan'].mockReturnValue(of(found()));
      component.scan(frame);
      fixture.detectChanges();

      [...element.querySelectorAll<HTMLButtonElement>('.found button')]
        .find((b) => b.textContent?.includes('Undo'))!
        .click();
      fixture.detectChanges();

      expect(attendance['markRecords']).toHaveBeenCalledWith('sess-1', [
        { public_id: 'r1', status: 'ABSENT' },
      ]);
      expect(component.session!.records[0].status).toBe('ABSENT');
      expect(component.session!.records[0].method).toBe('MANUAL');
      expect(component.scanResult).toBeNull();
      expect(element.querySelector('.face-tag')).toBeNull();
    });

    it('shows the closest students when unsure, marks nothing, and marks the one chosen', () => {
      const { component, element, fixture } = open();
      faces['scan'].mockReturnValue(
        of(
          found({
            status: 'UNSURE',
            message: 'Not sure.',
            student: null,
            marked: false,
            candidates: [
              { record: 'r1', student_name: 'Aarav Sharma', roll_number: '1', score: 0.5 },
              { record: 'r2', student_name: 'Diya Nair', roll_number: '2', score: 0.4 },
            ],
          }),
        ),
      );

      component.scan(frame);
      fixture.detectChanges();

      const choices = element.querySelectorAll<HTMLButtonElement>('.choices button');
      expect([...choices].map((c) => c.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
        'Aarav Sharma Roll 1',
        'Diya Nair Roll 2',
      ]);
      expect(component.counts.present).toBe(0);

      faces['confirm'].mockReturnValue(
        of({
          student: { record: 'r2', student_name: 'Diya Nair', roll_number: '2' },
          marked: true,
          already_marked: false,
        }),
      );
      choices[1].click();
      fixture.detectChanges();

      expect(faces['confirm']).toHaveBeenCalledWith('sess-1', 'r2');
      expect(component.session!.records[1].status).toBe('PRESENT');
      expect(component.session!.records[1].method).toBe('FACE_RECOGNITION');
      expect(text(element)).toContain('Diya Nair marked Present.');
      expect(element.querySelector('.choices')).toBeNull();
    });

    it('says what is wrong when no student is found, and marks nothing', () => {
      const { component, element, fixture } = open();

      for (const [status, message] of [
        ['NO_FACE', 'No face was found. Ask the student to face the camera.'],
        ['TOO_SMALL', 'Move closer to the camera.'],
        ['UNKNOWN', "This face is not one of this lecture's students."],
      ] as const) {
        faces['scan'].mockReturnValue(of(nothing(status, message)));

        component.scan(frame);
        fixture.detectChanges();

        expect(text(element)).toContain(message);
      }

      expect(component.counts.present).toBe(0);
      expect(attendance['markRecords']).not.toHaveBeenCalled();
    });

    it('reminds the teacher of the students who have no face enrolled', () => {
      const { component, element, fixture } = open();
      faces['scan'].mockReturnValue(of(nothing('UNKNOWN', 'Not in this lecture.')));
      component.scan(frame);
      fixture.detectChanges();
      expect(element.querySelector('.note-small')).toBeNull();

      faces['scan'].mockReturnValue(
        of({ ...nothing('UNKNOWN', 'Not in this lecture.'), not_enrolled: 3 }),
      );
      component.scan(frame);
      fixture.detectChanges();

      expect(text(element.querySelector('.note-small') as HTMLElement)).toContain(
        '3 students have no face enrolled',
      );
    });

    it('shows the server message when the scan could not be done', () => {
      const { component, element, fixture } = open();
      faces['scan'].mockReturnValue(
        throwError(
          () =>
            new GlobalException({
              status: 503,
              message: 'Face recognition is not available right now. Mark attendance by hand.',
              code: 'FACE_SERVICE_UNAVAILABLE',
            }),
        ),
      );

      component.scan(frame);
      fixture.detectChanges();

      expect(text(element)).toContain('Mark attendance by hand.');
      expect(component.scanning).toBe(false);
      expect(component.counts.present).toBe(0);
    });

    it('reloads the session when it was closed meanwhile', () => {
      const { component } = open();
      faces['scan'].mockReturnValue(
        throwError(
          () => new GlobalException({ status: 400, message: 'Closed.', code: 'SESSION_CLOSED' }),
        ),
      );
      attendance['session'].mockClear();

      component.scan(frame);

      expect(attendance['session']).toHaveBeenCalledWith('sess-1');
    });

    it('takes one frame at a time', () => {
      const { component } = open();
      const pending = new Subject<FaceScanResult>();
      faces['scan'].mockReturnValue(pending);

      component.scan(frame);
      component.scan(frame);

      expect(faces['scan']).toHaveBeenCalledTimes(1);
      expect(component.scanning).toBe(true);

      pending.next(found());
      expect(component.scanning).toBe(false);
    });

    it('ignores a frame once the session is no longer open', () => {
      const { component } = create('SUBMITTED', UserType.TEACHER, true);

      component.scan(frame);

      expect(faces['scan']).not.toHaveBeenCalled();
    });

    it('clears the last result when the camera is closed', () => {
      const { component, fixture } = open();
      faces['scan'].mockReturnValue(of(found()));
      component.scan(frame);

      component.toggleCamera();
      fixture.detectChanges();

      expect(component.showCamera).toBe(false);
      expect(component.scanResult).toBeNull();
    });

    it('is the same for a head of department', () => {
      const { component } = open(UserType.HOD);
      faces['scan'].mockReturnValue(of(found()));

      component.scan(frame);

      expect(component.session!.records[0].status).toBe('PRESENT');
    });
  });

  describe('Back', () => {
    it('falls back to Today for a teacher and to Sessions for an administrator', () => {
      expect(create('OPEN', UserType.TEACHER).component.backLink).toBe('/teacher/today');

      TestBed.resetTestingModule();
      expect(create('OPEN', UserType.ADMIN).component.backLink).toBe('/admin/sessions');
    });
  });
});
