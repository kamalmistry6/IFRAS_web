import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { FaceConfirmResult, FaceScanResult, FaceStatus } from '../models';
import { ApiClient } from './api-client.service';

/**
 * Face recognition through the API (never the face service itself). Only face prints are stored,
 * never the photos. Photos are sent as the `file` of a multipart request.
 *
 * Errors carry a `code` (GlobalException.code): NO_FACE, MULTIPLE_FACES, TOO_SMALL, LOW_QUALITY,
 * DUPLICATE_FACE, DIFFERENT_PERSON, TOO_MANY_PHOTOS, NO_ENROLLED_FACES, SESSION_CLOSED,
 * FACE_SERVICE_UNAVAILABLE.
 */
@Injectable({ providedIn: 'root' })
export class FacesService {
  constructor(private api: ApiClient) {}

  /** How far a student's enrolment is (administrators and heads of department). */
  status(studentId: string): Observable<FaceStatus> {
    return this.api.get<FaceStatus>(`/faces/students/${studentId}/`);
  }

  /** Enrols one photo. The answer is the student's new status. */
  addPhoto(studentId: string, photo: Blob): Observable<FaceStatus> {
    return this.api.post<FaceStatus>(`/faces/students/${studentId}/photos/`, this.form(photo));
  }

  removePhoto(studentId: string, photoId: string): Observable<void> {
    return this.api.delete(`/faces/students/${studentId}/photos/${photoId}/`);
  }

  /** Removes every face of the student. */
  removeAll(studentId: string): Observable<void> {
    return this.api.delete(`/faces/students/${studentId}/`);
  }

  /** Who is at the camera? A clear match marks the student Present on the server. */
  scan(sessionId: string, frame: Blob): Observable<FaceScanResult> {
    return this.api.post<FaceScanResult>(`/faces/sessions/${sessionId}/scan/`, this.form(frame));
  }

  /** The teacher chose one of an unsure scan's candidates: mark that student Present. */
  confirm(sessionId: string, record: string): Observable<FaceConfirmResult> {
    return this.api.post<FaceConfirmResult>(`/faces/sessions/${sessionId}/scan/confirm/`, {
      record,
    });
  }

  private form(image: Blob): FormData {
    const body = new FormData();
    // The server looks at the type and decodes the image; the name is only a label.
    body.append('file', image, image instanceof File ? image.name : 'photo.jpg');
    return body;
  }
}
