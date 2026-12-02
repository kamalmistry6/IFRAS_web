import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from 'src/environments/environment';
import { FacesService } from './faces.service';

describe('FacesService', () => {
  let service: FacesService;
  let http: HttpTestingController;
  const base = `${environment.apiBaseUrl}/faces`;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(FacesService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it("reads a student's enrolment", () => {
    service.status('s-1').subscribe();

    const request = http.expectOne(`${base}/students/s-1/`);
    expect(request.request.method).toBe('GET');
    request.flush({ enrolled: false, count: 0, max: 5, photos: [] });
  });

  it('sends a photo as the `file` of a form, named like a photo', () => {
    const photo = new Blob(['jpeg'], { type: 'image/jpeg' });

    service.addPhoto('s-1', photo).subscribe();

    const request = http.expectOne(`${base}/students/s-1/photos/`);
    expect(request.request.method).toBe('POST');
    const body = request.request.body as FormData;
    expect(body instanceof FormData).toBe(true);
    const sent = body.get('file') as File;
    expect(sent.name).toBe('photo.jpg');
    expect(sent.type).toBe('image/jpeg');
    request.flush({});
  });

  it('keeps the name of a chosen file', () => {
    service.addPhoto('s-1', new File(['png'], 'me.png', { type: 'image/png' })).subscribe();

    const body = http.expectOne(`${base}/students/s-1/photos/`).request.body as FormData;
    expect((body.get('file') as File).name).toBe('me.png');
  });

  it('removes one photo, or all of them', () => {
    service.removePhoto('s-1', 'p-9').subscribe();
    service.removeAll('s-1').subscribe();

    const one = http.expectOne(`${base}/students/s-1/photos/p-9/`);
    const all = http.expectOne(`${base}/students/s-1/`);
    expect([one.request.method, all.request.method]).toEqual(['DELETE', 'DELETE']);
    one.flush(null);
    all.flush(null);
  });

  it('sends one camera frame to the session', () => {
    service.scan('sess-1', new Blob(['x'], { type: 'image/jpeg' })).subscribe();

    const request = http.expectOne(`${base}/sessions/sess-1/scan/`);
    expect(request.request.method).toBe('POST');
    expect(((request.request.body as FormData).get('file') as File).type).toBe('image/jpeg');
    request.flush({});
  });

  it('confirms the candidate the teacher chose', () => {
    service.confirm('sess-1', 'r-2').subscribe();

    const request = http.expectOne(`${base}/sessions/sess-1/scan/confirm/`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ record: 'r-2' });
    request.flush({});
  });
});
