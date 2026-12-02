import { ApiDateTime } from './page.model';

/** One enrolled photo of a student: when it was added and how clear the face was. The print itself never leaves the server. */
export interface FacePhoto {
  public_id: string;
  created_at: ApiDateTime;
  detection_score: number;
}

/** GET /faces/students/{id}/: how far a student's face enrolment is. */
export interface FaceStatus {
  enrolled: boolean;
  count: number;
  /** The most photos a student can have. */
  max: number;
  photos: FacePhoto[];
}

/** What the camera found, for one frame. */
export type FaceScanStatus =
  'MATCH' | 'UNSURE' | 'UNKNOWN' | 'NO_FACE' | 'TOO_SMALL' | 'LOW_QUALITY';

/** A student of the lecture that a scan points at. */
export interface FaceStudent {
  /** The attendance record of this student in the session. */
  record: string;
  student_name: string;
  roll_number: string;
  /** How alike the faces are (0 to 1). Not for the teacher to judge by: the server already decided. */
  score?: number;
}

/** POST /faces/sessions/{id}/scan/ */
export interface FaceScanResult {
  status: FaceScanStatus;
  message: string;
  face_count: number;
  student: FaceStudent | null;
  /** This scan changed the student to Present. */
  marked: boolean;
  already_marked: boolean;
  /** For UNSURE: the closest students, to choose from. */
  candidates: FaceStudent[];
  /** Students of the lecture with no enrolled face: they have to be marked by hand. */
  not_enrolled: number;
}

/** POST /faces/sessions/{id}/scan/confirm/ */
export interface FaceConfirmResult {
  student: FaceStudent;
  marked: boolean;
  already_marked: boolean;
}
