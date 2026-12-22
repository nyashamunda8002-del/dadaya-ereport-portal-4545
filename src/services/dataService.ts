import {
  Student,
  Teacher,
  SchoolClass,
  Subject,
  Mark,
  ReportCard,
  SchoolSettings,
  ActivityLog,
  GradeBoundary,
  MarkStatus,
  SmsLog,
} from '../types';
import {
  initialClasses,
  initialMarks,
  initialStudents,
  initialSubjects,
  initialTeachers,
  initialSettings,
  initialActivityLogs,
} from './mockData';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  limit,
} from 'firebase/firestore';

const STORAGE_KEY = 'dadaya_portal_db_v6_lowersix_streams';
const OFFLINE_QUEUE_KEY = 'dadaya_offline_enrollment_queue_v1';
const MARKS_BACKUP_KEY = 'dadaya_marks_safety_backup_v1';
const STATE_BACKUP_KEY = 'dadaya_full_safety_backup_v1';
const DELETED_IDS_KEY = 'dadaya_deleted_ids_v1';

export interface OfflineQueueItem {
  id: string;
  type:
    | 'student'
    | 'mark'
    | 'class'
    | 'teacher'
    | 'subject'
    | 'settings'
    | 'delete-student'
    | 'delete-class';
  name?: string;
  data: any;
  timestamp: string;
}

interface TombstoneState {
  students: string[];
  classes: string[];
  studentsClearedExplicitly: boolean;
  marksClearedExplicitly: boolean;
}

interface StorageState {
  students: Student[];
  teachers: Teacher[];
  classes: SchoolClass[];
  subjects: Subject[];
  marks: Mark[];
  settings: SchoolSettings;
  activityLogs: ActivityLog[];
  smsLogs: SmsLog[];
}

class DataService {
  private state: StorageState;
  private listeners: Set<() => void> = new Set();
  private firestoreSynced: boolean = false;
  private pendingQueue: OfflineQueueItem[] = [];
  private inFlightMarks: Map<string, Mark> = new Map();
  private deletedStudentIds: Set<string> = new Set();
  private deletedClassIds: Set<string> = new Set();
  private studentsClearedExplicitly: boolean = false;
  private marksClearedExplicitly: boolean = false;
  private isOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private isSyncingQueue: boolean = false;

  constructor() {
    this.loadTombstones();
    this.state = this.loadState();
    this.pendingQueue = this.loadOfflineQueue();
    this.requestPersistentStorage();
    this.setupNetworkListeners();
    this.initFirestoreSync();
  }

  private requestPersistentStorage() {
    try {
      if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
        navigator.storage.persist().catch(() => {
          // Non-fatal in environments without permission
        });
      }
    } catch {
      // Ignore storage API errors
    }
  }

  private loadTombstones() {
    try {
      const raw = localStorage.getItem(DELETED_IDS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<TombstoneState>;
        this.deletedStudentIds = new Set(
          Array.isArray(parsed.students) ? parsed.students.map((id) => id.trim().toUpperCase()) : []
        );
        this.deletedClassIds = new Set(
          Array.isArray(parsed.classes) ? parsed.classes : []
        );
        this.studentsClearedExplicitly = Boolean(parsed.studentsClearedExplicitly);
        this.marksClearedExplicitly = Boolean(parsed.marksClearedExplicitly);
      }
    } catch {
      // Ignore tombstone parse errors
    }
  }

  private saveTombstones() {
    try {
      const payload: TombstoneState = {
        students: Array.from(this.deletedStudentIds),
        classes: Array.from(this.deletedClassIds),
        studentsClearedExplicitly: this.studentsClearedExplicitly,
        marksClearedExplicitly: this.marksClearedExplicitly,
      };
      localStorage.setItem(DELETED_IDS_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage error
    }
  }

  private setupNetworkListeners() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.isOnline = true;
        this.notify();
        this.syncPendingOfflineQueue();
      });
      window.addEventListener('offline', () => {
        this.isOnline = false;
        this.notify();
      });
      const flushPersistence = () => {
        this.saveOfflineQueue();
        this.saveTombstones();
        this.saveLocalState(this.state, true);
      };
      window.addEventListener('beforeunload', flushPersistence);
      window.addEventListener('pagehide', flushPersistence);
    }
  }

  private readSafetyBackupState(): Partial<StorageState> | null {
    try {
      const raw = localStorage.getItem(STATE_BACKUP_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  private loadState(): StorageState {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      const backupState = this.readSafetyBackupState();
      const parsed: any = saved ? JSON.parse(saved) : backupState;

      if (parsed && (parsed.students || parsed.classes || parsed.marks || backupState)) {
        if (!Array.isArray(parsed.students)) {
          parsed.students = Array.isArray(backupState?.students) ? backupState.students : [...initialStudents];
        }
        if (!Array.isArray(parsed.classes) || parsed.classes.length === 0) {
          parsed.classes =
            Array.isArray(backupState?.classes) && backupState.classes.length > 0
              ? backupState.classes
              : [...initialClasses];
        }
        if (!Array.isArray(parsed.teachers) || parsed.teachers.length === 0) {
          parsed.teachers =
            Array.isArray(backupState?.teachers) && backupState.teachers.length > 0
              ? backupState.teachers
              : [...initialTeachers];
        }
        if (!Array.isArray(parsed.subjects) || parsed.subjects.length === 0) {
          parsed.subjects =
            Array.isArray(backupState?.subjects) && backupState.subjects.length > 0
              ? backupState.subjects
              : [...initialSubjects];
        }
        if (!Array.isArray(parsed.activityLogs)) {
          parsed.activityLogs = Array.isArray(backupState?.activityLogs)
            ? backupState.activityLogs
            : [...initialActivityLogs];
        }
        if (!Array.isArray(parsed.smsLogs)) {
          parsed.smsLogs = Array.isArray(backupState?.smsLogs) ? backupState.smsLogs : [];
        }

        // De-duplicate and ensure all required baseline classes exist unless explicitly deleted
        const existingClassIds = new Set((parsed.classes as SchoolClass[]).map((c) => c.id));
        for (const initCls of initialClasses) {
          if (!existingClassIds.has(initCls.id) && !this.deletedClassIds.has(initCls.id)) {
            parsed.classes.push(initCls);
            existingClassIds.add(initCls.id);
          }
        }

        // Ensure Teacher Gunda exists as official commercial faculty
        const gundaTeacher = initialTeachers.find((t) => t.id === 'tch-gunda') || initialTeachers[0];
        parsed.teachers = (parsed.teachers as Teacher[]).filter(
          (t) =>
            t.id !== 'tch-ahmed' &&
            t.id !== 'tch-moyo' &&
            t.id !== 'tch-sibanda' &&
            t.id !== 'tch-nyathi' &&
            t.id !== 'tch-dlodlo'
        );
        if (!parsed.teachers.some((t: Teacher) => t.id === 'tch-gunda' || t.email.toLowerCase() === 'gunda@gmail.com')) {
          parsed.teachers.unshift(gundaTeacher);
        }
        const nyashaTeacher = initialTeachers.find((t) => t.id === 'tch-nyasha-munda');
        if (
          nyashaTeacher &&
          !parsed.teachers.some(
            (t: Teacher) =>
              t.id === 'tch-nyasha-munda' ||
              t.email.toLowerCase() === 'nyashamunda8002@gmail.com'
          )
        ) {
          parsed.teachers.push(nyashaTeacher);
        }

        // Ensure all initial subjects exist and migrate legacy codes to ZIMSEC syllabus codes
        const legacySubjectCodes = new Set([
          'MTH101', 'ENG101', 'PMTH601', 'PHY601', 'CSC601', 'BIO601',
          'CHM601', 'GEO601', 'STA601', 'LIT601', 'FRS601', 'HIS601',
          'SHN601', 'BUS601', 'ACC601',
        ]);
        const initSubById = new Map(initialSubjects.map((s) => [s.id, s]));
        if (!parsed.subjects || parsed.subjects.length === 0) {
          parsed.subjects = [...initialSubjects];
        } else {
          parsed.subjects = (parsed.subjects as Subject[]).map((sub) => {
            const official = initSubById.get(sub.id);
            if (official && legacySubjectCodes.has(sub.code)) {
              return { ...sub, code: official.code };
            }
            return sub;
          });
          const existingSubjectIds = new Set((parsed.subjects as Subject[]).map((s) => s.id));
          for (const initSub of initialSubjects) {
            if (!existingSubjectIds.has(initSub.id)) {
              parsed.subjects.push(initSub);
              existingSubjectIds.add(initSub.id);
            }
          }
        }

        // Recover marks from MARKS_BACKUP_KEY or STATE_BACKUP_KEY if missing/empty (unless explicitly cleared)
        if ((!Array.isArray(parsed.marks) || parsed.marks.length === 0) && !this.marksClearedExplicitly) {
          try {
            const backupRaw = localStorage.getItem(MARKS_BACKUP_KEY);
            const backupMarks = backupRaw ? JSON.parse(backupRaw) : [];
            if (Array.isArray(backupMarks) && backupMarks.length > 0) {
              parsed.marks = backupMarks;
            } else if (Array.isArray(backupState?.marks) && backupState.marks.length > 0) {
              parsed.marks = backupState.marks;
            } else {
              parsed.marks = Array.isArray(parsed.marks) ? parsed.marks : [];
            }
          } catch {
            parsed.marks = Array.isArray(backupState?.marks) ? backupState.marks : [];
          }
        }

        // Safely ensure required Lower 6 students exist unless explicitly deleted/cleared
        let addedOrUpdatedAny = false;
        if (!this.studentsClearedExplicitly) {
          for (const reqId of ['DHS117', 'DHS205', 'DHS218', 'DHS219']) {
            if (this.deletedStudentIds.has(reqId.toUpperCase())) continue;
            const target = initialStudents.find((s) => s.id === reqId);
            if (
              target &&
              !(parsed.students as Student[]).some((s) => s.id.toUpperCase() === reqId)
            ) {
              parsed.students.push(target);
              addedOrUpdatedAny = true;
            }
          }
        }
        // Fix spelling for DHS117 (Liberty Chibaya) if cached locally with typo
        parsed.students = (parsed.students as Student[]).map((s) => {
          if (
            s.id.toUpperCase() === 'DHS117' &&
            (s.name === 'Libert' ||
              s.password === 'libert@117' ||
              s.email === 'libert.chibaya@student.dadaya.ac.zw')
          ) {
            addedOrUpdatedAny = true;
            return {
              ...s,
              name: 'Liberty',
              password: s.password === 'libert@117' || !s.password ? 'liberty@117' : s.password,
              email: 'liberty.chibaya@student.dadaya.ac.zw',
            };
          }
          return s;
        });
        if (addedOrUpdatedAny) {
          parsed.classes = (parsed.classes as SchoolClass[]).map((c) => ({
            ...c,
            studentCount: (parsed.students as Student[]).filter(
              (s) => s.classId === c.id && s.status === 'Active'
            ).length,
          }));
        }

        // Migrate settings: remove headmasterName and upgrade grading scale to 70/60/50/45/40/30/0
        if (!parsed.settings && backupState?.settings) {
          parsed.settings = backupState.settings;
        }
        if (parsed.settings) {
          if ('headmasterName' in parsed.settings) {
            delete parsed.settings.headmasterName;
          }
          const boundaries: GradeBoundary[] = Array.isArray(parsed.settings.gradeBoundaries)
            ? parsed.settings.gradeBoundaries
            : [];
          const hasOldU = boundaries.some((b: any) => b.grade === 'U');
          const hasNewGrades =
            boundaries.some((b: any) => b.grade === 'E') &&
            boundaries.some((b: any) => b.grade === 'O') &&
            boundaries.some((b: any) => b.grade === 'F');
          const isLegacy80Scale =
            boundaries.find((b: any) => b.grade === 'A')?.minMark === 80 &&
            boundaries.find((b: any) => b.grade === 'B')?.minMark === 70 &&
            boundaries.find((b: any) => b.grade === 'D')?.minMark === 50;
          if (hasOldU || !hasNewGrades || isLegacy80Scale) {
            parsed.settings.gradeBoundaries = initialSettings.gradeBoundaries;
          }
          if (!parsed.settings.currentAcademicYear || parsed.settings.currentAcademicYear === '2025/2026') {
            parsed.settings.currentAcademicYear = '2026';
          }
        } else {
          parsed.settings = initialSettings;
        }

        if (Array.isArray(parsed.classes)) {
          parsed.classes = (parsed.classes as SchoolClass[]).map((c) =>
            c.academicYear === '2025/2026' ? { ...c, academicYear: '2026' } : c
          );
        }

        if (Array.isArray(parsed.marks)) {
          const { normalized } = this.normalizeMarksYearTo2026(parsed.marks as Mark[]);
          parsed.marks = normalized.map((m) => {
            const g = this.calculateGrade(m.percentage, parsed.settings.gradeBoundaries);
            return { ...m, grade: g.grade, remark: g.remark };
          });
          this.promoteThreeSubjectMarksInList(parsed.marks);
        }

        return parsed;
      }
    } catch {
      // Fallback below
    }

    let recoveredMarks = [...initialMarks];
    try {
      const backupRaw = localStorage.getItem(MARKS_BACKUP_KEY);
      const backupMarks = backupRaw ? JSON.parse(backupRaw) : [];
      if (Array.isArray(backupMarks) && backupMarks.length > 0 && !this.marksClearedExplicitly) {
        recoveredMarks = backupMarks;
      }
    } catch {
      // Use initialMarks
    }

    const defaultState: StorageState = {
      students: this.studentsClearedExplicitly ? [] : initialStudents,
      teachers: initialTeachers,
      classes: initialClasses,
      subjects: initialSubjects,
      marks: this.marksClearedExplicitly ? [] : recoveredMarks,
      settings: initialSettings,
      activityLogs: initialActivityLogs,
      smsLogs: [],
    };
    this.promoteThreeSubjectMarksInList(defaultState.marks);
    this.saveLocalState(defaultState, true);
    return defaultState;
  }

  private saveLocalState(stateToSave?: StorageState, silentNotify = false) {
    const s = stateToSave || this.state;
    const writeAllKeys = (target: StorageState) => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(target));
      const compactBackup = {
        students: target.students,
        teachers: target.teachers,
        classes: target.classes,
        subjects: target.subjects,
        marks: target.marks,
        settings: target.settings,
        activityLogs: (target.activityLogs || []).slice(0, 10),
        smsLogs: (target.smsLogs || []).slice(0, 20),
      };
      localStorage.setItem(STATE_BACKUP_KEY, JSON.stringify(compactBackup));
      if (target.marks && target.marks.length > 0) {
        localStorage.setItem(MARKS_BACKUP_KEY, JSON.stringify(target.marks));
      }
    };

    try {
      writeAllKeys(s);
    } catch (e) {
      // QuotaExceededError recovery: trim activity logs and retry critical persistence
      try {
        const trimmed: StorageState = {
          ...s,
          activityLogs: (s.activityLogs || []).slice(0, 10),
          smsLogs: (s.smsLogs || []).slice(0, 20),
        };
        if (this.state === s) {
          this.state.activityLogs = trimmed.activityLogs;
          this.state.smsLogs = trimmed.smsLogs;
        }
        writeAllKeys(trimmed);
      } catch (retryErr) {
        try {
          if (s.marks && s.marks.length > 0) {
            localStorage.setItem(MARKS_BACKUP_KEY, JSON.stringify(s.marks));
          }
        } catch {
          // Exhausted storage budget
        }
        console.warn('LocalStorage save failed after quota trim:', retryErr || e);
      }
    }
    if (!silentNotify) {
      this.notify();
    }
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach((listener) => {
      try {
        listener();
      } catch (err) {
        console.error('Error in subscriber:', err);
      }
    });
  }

  private async purgeRemoteMarksCollection(): Promise<number> {
    let deleted = 0;
    try {
      const snap = await getDocs(collection(db, 'marks'));
      if (!snap.empty) {
        await Promise.all(
          snap.docs.map((docSnap) => deleteDoc(doc(db, 'marks', docSnap.id)))
        );
        deleted = snap.size;
      }
    } catch (err) {
      console.warn('Firestore marks purge notice:', err);
    }
    return deleted;
  }

  private async purgeRemoteStudentsCollection(): Promise<number> {
    let deleted = 0;
    try {
      const snap = await getDocs(collection(db, 'students'));
      if (!snap.empty) {
        await Promise.all(
          snap.docs.map((docSnap) => deleteDoc(doc(db, 'students', docSnap.id)))
        );
        deleted = snap.size;
      }
    } catch (err) {
      console.warn('Firestore students purge notice:', err);
    }
    return deleted;
  }

  // --- Real-Time Firestore Synchronization ---
  private async initFirestoreSync() {
    try {
      // Sync any leftover offline records/marks from a previous offline session
      if ((typeof navigator === 'undefined' || navigator.onLine) && this.pendingQueue.length > 0) {
        this.syncPendingOfflineQueue();
      }

      // 1. Students Snapshot (Bi-directional merge — never silently drops enrolled learners)
      onSnapshot(
        collection(db, 'students'),
        (snapshot) => {
          const pendingStudents = this.pendingQueue
            .filter((q) => q.type === 'student' && q.data)
            .map((q) => q.data as Student);
          const pendingDeletedStudentIds = new Set(
            this.pendingQueue
              .filter((q) => q.type === 'delete-student')
              .map((q) => q.id.trim().toUpperCase())
          );

          if (!snapshot.empty) {
            this.studentsClearedExplicitly = false;
            this.saveTombstones();
          }

          if (
            snapshot.empty &&
            !snapshot.metadata.fromCache &&
            this.studentsClearedExplicitly &&
            pendingStudents.length === 0
          ) {
            this.state.students = [];
            this.updateClassStudentCounts();
            this.saveLocalState();
            this.firestoreSynced = true;
            return;
          }

          if (snapshot.empty && !snapshot.metadata.fromCache && !this.firestoreSynced) {
            // Fresh remote database: seed baseline classes/subjects/teachers/settings & students
            this.seedFirestore();
            this.firestoreSynced = true;
            return;
          }

          const pdfById = new Map(initialStudents.map((s) => [s.id.toUpperCase(), s]));
          const remoteStudents: Student[] = [];
          snapshot.forEach((docSnap) => {
            let raw = docSnap.data() as Student;
            if (!raw || !raw.id) return;
            const idUpper = raw.id.trim().toUpperCase();
            if (this.deletedStudentIds.has(idUpper) || pendingDeletedStudentIds.has(idUpper)) {
              return;
            }
            if (
              idUpper === 'DHS117' &&
              (raw.name === 'Libert' ||
                raw.password === 'libert@117' ||
                raw.email === 'libert.chibaya@student.dadaya.ac.zw')
            ) {
              raw = {
                ...raw,
                name: 'Liberty',
                password: raw.password === 'libert@117' || !raw.password ? 'liberty@117' : raw.password,
                email: 'liberty.chibaya@student.dadaya.ac.zw',
              };
            }
            const pdfMatch = pdfById.get(idUpper);
            if (pdfMatch && !raw.password) {
              remoteStudents.push({ ...raw, password: pdfMatch.password });
            } else {
              remoteStudents.push(raw);
            }
          });

          const mergedStudents: Student[] = [...remoteStudents];
          const remoteIds = new Set(remoteStudents.map((s) => s.id.trim().toUpperCase()));

          // Overlay any locally queued student mutations not yet uploaded
          for (const ps of pendingStudents) {
            const psUpper = ps.id.trim().toUpperCase();
            if (pendingDeletedStudentIds.has(psUpper)) continue;
            const idx = mergedStudents.findIndex((s) => s.id.trim().toUpperCase() === psUpper);
            if (idx >= 0) mergedStudents[idx] = ps;
            else mergedStudents.unshift(ps);
          }

          // Preserve any local students missing from remote (and auto-heal Firestore if server omitted them)
          const missingStudentsFromServer: Student[] = [];
          if (!this.studentsClearedExplicitly) {
            for (const existingLocal of this.state.students) {
              const idUpper = existingLocal.id.trim().toUpperCase();
              if (this.deletedStudentIds.has(idUpper) || pendingDeletedStudentIds.has(idUpper)) {
                continue;
              }
              if (!mergedStudents.some((s) => s.id.trim().toUpperCase() === idUpper)) {
                mergedStudents.push(existingLocal);
                if (!remoteIds.has(idUpper)) {
                  missingStudentsFromServer.push(existingLocal);
                }
              }
            }
          }

          if (mergedStudents.length > 0 || !snapshot.empty) {
            this.state.students = mergedStudents;
            this.updateClassStudentCounts();
            this.saveLocalState();
          }

          if (!snapshot.metadata.fromCache && missingStudentsFromServer.length > 0) {
            const currentlyOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
            const now = new Date().toISOString();
            for (const st of missingStudentsFromServer) {
              this.enqueueOfflineItem(
                {
                  id: st.id,
                  type: 'student',
                  name: `${st.name} ${st.surname} (${st.id})`,
                  data: st,
                  timestamp: now,
                },
                true
              );
            }
            this.saveOfflineQueue();
            if (currentlyOnline) {
              this.syncPendingOfflineQueue();
            }
          }

          this.firestoreSynced = true;
        },
        (error) => {
          console.warn('Firestore students subscription notice:', error.message);
        }
      );

      // 2. Marks Snapshot (Bi-directional merge — never silently drops entered marks)
      onSnapshot(
        collection(db, 'marks'),
        (snapshot) => {
          const pendingMarks = this.pendingQueue
            .filter((q) => q.type === 'mark' && q.data)
            .map((q) => q.data as Mark);
          const inFlightList = Array.from(this.inFlightMarks.values());
          const protectedLocalMarks = [...pendingMarks, ...inFlightList];

          const markCompositeKey = (m: Mark) =>
            `${m.studentId.trim().toUpperCase()}::${m.subjectId}::${m.term}::${m.academicYear}`;

          const protectedIds = new Set(protectedLocalMarks.map((m) => m.id));
          const protectedKeys = new Set(protectedLocalMarks.map(markCompositeKey));

          const remoteMarks: Mark[] = [];
          snapshot.forEach((docSnap) => {
            const raw = docSnap.data() as Mark;
            if (raw && raw.studentId && raw.subjectId) {
              remoteMarks.push(raw);
            }
          });

          if (!snapshot.empty) {
            this.marksClearedExplicitly = false;
            this.saveTombstones();
          }

          if (snapshot.empty && !snapshot.metadata.fromCache && this.marksClearedExplicitly && protectedLocalMarks.length === 0) {
            this.state.marks = [];
            this.saveLocalState();
            return;
          }

          const merged: Mark[] = [...remoteMarks];
          const remoteIds = new Set(remoteMarks.map((m) => m.id));
          const remoteKeys = new Set(remoteMarks.map(markCompositeKey));

          // Overlay protected local marks (pending offline queue + in-flight writes)
          for (const lm of protectedLocalMarks) {
            const lmKey = markCompositeKey(lm);
            const idx = merged.findIndex(
              (m) => m.id === lm.id || markCompositeKey(m) === lmKey
            );
            if (idx >= 0) merged[idx] = lm;
            else merged.push(lm);
          }

          // Preserve any existing local marks not yet present in remoteMarks (or newer locally),
          // and auto-heal Cloud Firestore by re-queuing/uploading missing local marks
          const missingFromServer: Mark[] = [];
          if (!this.marksClearedExplicitly) {
            for (const existingLocal of this.state.marks) {
              const normalizedLocal =
                existingLocal.academicYear === '2025/2026'
                  ? this.normalizeSingleMarkYearTo2026(existingLocal)
                  : existingLocal;
              const localKey = markCompositeKey(normalizedLocal);
              const idx = merged.findIndex(
                (m) => m.id === normalizedLocal.id || markCompositeKey(m) === localKey
              );
              if (idx === -1) {
                merged.push(normalizedLocal);
                if (!remoteIds.has(normalizedLocal.id) && !remoteKeys.has(localKey)) {
                  missingFromServer.push(normalizedLocal);
                }
              } else if (!protectedIds.has(normalizedLocal.id) && !protectedKeys.has(localKey)) {
                const mergedTime = new Date(merged[idx].updatedAt || merged[idx].createdAt || 0).getTime();
                const localTime = new Date(normalizedLocal.updatedAt || normalizedLocal.createdAt || 0).getTime();
                if (localTime > mergedTime) {
                  merged[idx] = normalizedLocal;
                  missingFromServer.push(normalizedLocal);
                }
              }
            }
          }

          const { normalized: yearNormalizedMerged } = this.normalizeMarksYearTo2026(merged);
          const promotedOnMerge = this.promoteThreeSubjectMarksInList(yearNormalizedMerged);
          const toUploadMap = new Map<string, Mark>();
          for (const mk of missingFromServer) {
            const target = yearNormalizedMerged.find((m) => m.id === mk.id) || mk;
            toUploadMap.set(target.id, target);
          }
          for (const mk of promotedOnMerge) toUploadMap.set(mk.id, mk);

          this.state.marks = yearNormalizedMerged;
          this.saveLocalState();

          // Heal Firestore if server snapshot is missing any locally entered marks or needs 3-subject auto-verification sync
          if (!snapshot.metadata.fromCache && toUploadMap.size > 0) {
            const currentlyOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
            const now = new Date().toISOString();
            for (const mk of toUploadMap.values()) {
              this.enqueueOfflineItem(
                {
                  id: mk.id,
                  type: 'mark',
                  name: `${mk.studentName} ${mk.surname} • ${mk.subjectName} (${mk.percentage}%)`,
                  data: mk,
                  timestamp: mk.updatedAt || mk.createdAt || now,
                },
                true
              );
            }
            this.saveOfflineQueue();
            if (currentlyOnline) {
              this.syncPendingOfflineQueue();
            }
          }
        },
        (error) => {
          console.warn('Firestore marks subscription notice:', error.message);
        }
      );

      // 3. Classes Snapshot (Bi-directional merge with tombstones)
      onSnapshot(
        collection(db, 'classes'),
        (snapshot) => {
          const pendingClasses = this.pendingQueue
            .filter((q) => q.type === 'class' && q.data)
            .map((q) => q.data as SchoolClass);
          const pendingDeletedClassIds = new Set(
            this.pendingQueue.filter((q) => q.type === 'delete-class').map((q) => q.id)
          );

          const remoteClasses: SchoolClass[] = [];
          const seen = new Set<string>();
          snapshot.forEach((docSnap) => {
            const c = docSnap.data() as SchoolClass;
            if (
              c &&
              c.id &&
              !seen.has(c.id) &&
              !this.deletedClassIds.has(c.id) &&
              !pendingDeletedClassIds.has(c.id)
            ) {
              seen.add(c.id);
              remoteClasses.push(c);
            }
          });

          const mergedClasses: SchoolClass[] = [...remoteClasses];
          const remoteClassIds = new Set(remoteClasses.map((c) => c.id));

          for (const pc of pendingClasses) {
            if (pendingDeletedClassIds.has(pc.id)) continue;
            const idx = mergedClasses.findIndex((c) => c.id === pc.id);
            if (idx >= 0) mergedClasses[idx] = pc;
            else mergedClasses.push(pc);
          }

          const missingClassesFromServer: SchoolClass[] = [];
          for (const localClass of this.state.classes) {
            if (this.deletedClassIds.has(localClass.id) || pendingDeletedClassIds.has(localClass.id)) {
              continue;
            }
            if (!mergedClasses.some((c) => c.id === localClass.id)) {
              mergedClasses.push(localClass);
              if (!remoteClassIds.has(localClass.id)) {
                missingClassesFromServer.push(localClass);
              }
            }
          }

          if (mergedClasses.length > 0) {
            this.state.classes = mergedClasses;
            this.updateClassStudentCounts();
            this.saveLocalState();
          }

          if (!snapshot.metadata.fromCache && missingClassesFromServer.length > 0) {
            const currentlyOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
            const now = new Date().toISOString();
            for (const cls of missingClassesFromServer) {
              this.enqueueOfflineItem(
                {
                  id: cls.id,
                  type: 'class',
                  name: cls.name,
                  data: cls,
                  timestamp: now,
                },
                true
              );
            }
            this.saveOfflineQueue();
            if (currentlyOnline) {
              this.syncPendingOfflineQueue();
            }
          }
        },
        (error) => {
          console.warn('Firestore classes subscription notice:', error.message);
        }
      );

      // 4. Teachers Snapshot (Bi-directional merge)
      onSnapshot(
        collection(db, 'teachers'),
        (snapshot) => {
          const pendingTeachers = this.pendingQueue
            .filter((q) => q.type === 'teacher' && q.data)
            .map((q) => q.data as Teacher);

          const legacyRemovedTeacherIds = new Set([
            'tch-ahmed',
            'tch-moyo',
            'tch-sibanda',
            'tch-nyathi',
            'tch-dlodlo',
          ]);

          const remoteTeachers: Teacher[] = [];
          const seen = new Set<string>();
          snapshot.forEach((docSnap) => {
            const t = docSnap.data() as Teacher;
            if (t && t.id && !seen.has(t.id) && !legacyRemovedTeacherIds.has(t.id)) {
              seen.add(t.id);
              remoteTeachers.push(t);
            }
          });

          const mergedTeachers: Teacher[] = [...remoteTeachers];
          const remoteTeacherIds = new Set(remoteTeachers.map((t) => t.id));

          for (const pt of pendingTeachers) {
            const idx = mergedTeachers.findIndex((t) => t.id === pt.id);
            if (idx >= 0) mergedTeachers[idx] = pt;
            else mergedTeachers.push(pt);
          }

          const missingTeachersFromServer: Teacher[] = [];
          for (const localTeacher of this.state.teachers) {
            if (legacyRemovedTeacherIds.has(localTeacher.id)) continue;
            if (!mergedTeachers.some((t) => t.id === localTeacher.id)) {
              mergedTeachers.push(localTeacher);
              if (!remoteTeacherIds.has(localTeacher.id)) {
                missingTeachersFromServer.push(localTeacher);
              }
            }
          }

          if (mergedTeachers.length > 0) {
            this.state.teachers = mergedTeachers;
            this.saveLocalState();
          }

          if (!snapshot.metadata.fromCache && missingTeachersFromServer.length > 0) {
            const currentlyOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
            const now = new Date().toISOString();
            for (const tch of missingTeachersFromServer) {
              this.enqueueOfflineItem(
                {
                  id: tch.id,
                  type: 'teacher',
                  name: tch.title || `${tch.name} ${tch.surname}`,
                  data: tch,
                  timestamp: now,
                },
                true
              );
            }
            this.saveOfflineQueue();
            if (currentlyOnline) {
              this.syncPendingOfflineQueue();
            }
          }
        },
        (error) => {
          console.warn('Firestore teachers subscription notice:', error.message);
        }
      );

      // 5. Subjects Snapshot (Bi-directional merge)
      onSnapshot(
        collection(db, 'subjects'),
        (snapshot) => {
          const pendingSubjects = this.pendingQueue
            .filter((q) => q.type === 'subject' && q.data)
            .map((q) => q.data as Subject);

          const remoteSubjects: Subject[] = [];
          const seen = new Set<string>();
          snapshot.forEach((docSnap) => {
            const sub = docSnap.data() as Subject;
            if (sub && sub.id && !seen.has(sub.id)) {
              seen.add(sub.id);
              remoteSubjects.push(sub);
            }
          });

          const mergedSubjects: Subject[] = [...remoteSubjects];
          const remoteSubjectIds = new Set(remoteSubjects.map((s) => s.id));

          for (const ps of pendingSubjects) {
            const idx = mergedSubjects.findIndex((s) => s.id === ps.id);
            if (idx >= 0) mergedSubjects[idx] = ps;
            else mergedSubjects.push(ps);
          }

          const missingSubjectsFromServer: Subject[] = [];
          for (const localSub of this.state.subjects) {
            if (!mergedSubjects.some((s) => s.id === localSub.id)) {
              mergedSubjects.push(localSub);
              if (!remoteSubjectIds.has(localSub.id)) {
                missingSubjectsFromServer.push(localSub);
              }
            }
          }

          if (mergedSubjects.length > 0) {
            this.state.subjects = mergedSubjects;
            this.saveLocalState();
          }

          if (!snapshot.metadata.fromCache && missingSubjectsFromServer.length > 0) {
            const currentlyOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
            const now = new Date().toISOString();
            for (const sub of missingSubjectsFromServer) {
              this.enqueueOfflineItem(
                {
                  id: sub.id,
                  type: 'subject',
                  name: `${sub.name} (${sub.code})`,
                  data: sub,
                  timestamp: now,
                },
                true
              );
            }
            this.saveOfflineQueue();
            if (currentlyOnline) {
              this.syncPendingOfflineQueue();
            }
          }
        },
        (error) => {
          console.warn('Firestore subjects subscription notice:', error.message);
        }
      );

      // 6. Activity Logs Snapshot
      onSnapshot(
        collection(db, 'activityLogs'),
        (snapshot) => {
          if (!snapshot.empty) {
            const remoteLogs: ActivityLog[] = [];
            snapshot.forEach((docSnap) => {
              remoteLogs.push(docSnap.data() as ActivityLog);
            });
            remoteLogs.sort(
              (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
            );
            this.state.activityLogs = remoteLogs.slice(0, 50);
            this.saveLocalState();
          }
        },
        (error) => {
          console.warn('Firestore logs subscription notice:', error.message);
        }
      );

      // 7. Settings Snapshot (keeps currentTerm / currentAcademicYear / gradeBoundaries synced without overwriting queued local edits)
      onSnapshot(
        doc(db, 'settings', 'config'),
        (docSnap) => {
          const hasPendingSettings = this.pendingQueue.some((q) => q.type === 'settings');
          if (hasPendingSettings) return;
          if (docSnap.exists()) {
            const remoteSettings = docSnap.data() as Partial<SchoolSettings>;
            this.state.settings = {
              ...this.state.settings,
              ...remoteSettings,
            };
            this.recalculateAllMarkGrades(false);
            this.saveLocalState();
          }
        },
        (error) => {
          console.warn('Firestore settings subscription notice:', error.message);
        }
      );
      // 8. SMS Gateway Dispatch Logs Snapshot (Bi-directional merge)
      onSnapshot(
        collection(db, 'smsLogs'),
        (snapshot) => {
          const remoteSmsLogs: SmsLog[] = [];
          snapshot.forEach((docSnap) => {
            const raw = docSnap.data() as SmsLog;
            if (raw && raw.id && raw.recipientPhone) {
              remoteSmsLogs.push(raw);
            }
          });
          const mergedMap = new Map<string, SmsLog>();
          for (const item of remoteSmsLogs) {
            mergedMap.set(item.id, item);
          }
          for (const localItem of this.state.smsLogs || []) {
            if (!mergedMap.has(localItem.id)) {
              mergedMap.set(localItem.id, localItem);
            }
          }
          const sorted = Array.from(mergedMap.values())
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
            .slice(0, 150);
          this.state.smsLogs = sorted;
          this.saveLocalState();
        },
        (error) => {
          console.warn('Firestore SMS logs subscription notice:', error.message);
        }
      );
    } catch (e) {
      console.warn('Failed to start Firestore real-time listener:', e);
    }
  }

  // Seed baseline data to Firestore
  private async seedFirestore() {
    try {
      for (const st of this.state.students) {
        await setDoc(doc(db, 'students', st.id), st);
      }
      for (const m of this.state.marks) {
        await setDoc(doc(db, 'marks', m.id), m, { merge: true });
      }
      for (const c of this.state.classes) {
        await setDoc(doc(db, 'classes', c.id), c, { merge: true });
      }
      for (const s of this.state.subjects) {
        await setDoc(doc(db, 'subjects', s.id), s, { merge: true });
      }
      for (const t of this.state.teachers) {
        await setDoc(doc(db, 'teachers', t.id), t, { merge: true });
      }
      for (const l of this.state.activityLogs) {
        await setDoc(doc(db, 'activityLogs', l.id), l);
      }
      await setDoc(doc(db, 'settings', 'config'), this.state.settings, { merge: true });
      console.log('Dadaya High School baseline successfully populated to Cloud Firestore');
    } catch (e) {
      console.warn('Firestore initial seeding note:', e);
    }
  }



  private normalizeSingleMarkYearTo2026(m: Mark): Mark {
    if (!m || (m.academicYear && m.academicYear !== '2025/2026')) return m;
    const sanitizeIdPart = (val: string) => val.replace(/[^a-zA-Z0-9_-]/g, '');
    const normalizedId = `mark-${sanitizeIdPart(m.studentId.trim().toUpperCase())}-${sanitizeIdPart(m.subjectId)}-${sanitizeIdPart(m.term)}-2026`.slice(0, 120);
    return {
      ...m,
      id: normalizedId,
      academicYear: '2026',
    };
  }

  private normalizeMarksYearTo2026(marksList: Mark[]): { normalized: Mark[]; changed: boolean } {
    const byKey = new Map<string, Mark>();
    let changed = false;

    for (const raw of marksList) {
      if (!raw || !raw.studentId || !raw.subjectId) continue;
      const wasLegacy = !raw.academicYear || raw.academicYear === '2025/2026';
      const candidate = wasLegacy ? this.normalizeSingleMarkYearTo2026(raw) : raw;
      if (wasLegacy) changed = true;

      const key = `${candidate.studentId.trim().toUpperCase()}::${candidate.subjectId}::${candidate.term}::${candidate.academicYear}`;
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, candidate);
      } else {
        changed = true;
        const existingTime = new Date(existing.updatedAt || existing.createdAt || 0).getTime();
        const candidateTime = new Date(candidate.updatedAt || candidate.createdAt || 0).getTime();
        if (candidateTime > existingTime) {
          byKey.set(key, candidate);
        }
      }
    }

    return { normalized: Array.from(byKey.values()), changed };
  }

  /**
   * Automatically promotes all marks for any (studentId, term, academicYear) group
   * that has reached 3 or more distinct subjects to 'Approved' (Ready & Verified).
   * Returns the list of Mark objects whose status was upgraded.
   */
  private promoteThreeSubjectMarksInList(
    marksList: Mark[],
    onlyGroupKeys?: Set<string>
  ): Mark[] {
    const groups = new Map<string, { subjectIds: Set<string>; marks: Mark[] }>();
    for (const m of marksList) {
      if (!m || !m.studentId || !m.subjectId) continue;
      const key = `${m.studentId.trim().toUpperCase()}::${m.term}::${m.academicYear}`;
      if (onlyGroupKeys && !onlyGroupKeys.has(key)) continue;
      let grp = groups.get(key);
      if (!grp) {
        grp = { subjectIds: new Set<string>(), marks: [] };
        groups.set(key, grp);
      }
      grp.subjectIds.add(m.subjectId);
      grp.marks.push(m);
    }

    const promoted: Mark[] = [];
    const now = new Date().toISOString();
    for (const grp of groups.values()) {
      if (grp.subjectIds.size >= 3) {
        for (const m of grp.marks) {
          if (m.status !== 'Approved') {
            m.status = 'Approved';
            m.updatedAt = now;
            promoted.push(m);
          }
        }
      }
    }
    return promoted;
  }

  // --- Grade Calculation Logic ---
  public calculateGrade(mark: number, boundaries?: GradeBoundary[]): {
    grade: 'A' | 'B' | 'C' | 'D' | 'E' | 'O' | 'F';
    remark: string;
    category: 'Excellent' | 'Good' | 'Fair' | 'Needs Improvement';
  } {
    const scale = boundaries || this.state.settings.gradeBoundaries;
    const clamped = Math.max(0, Math.min(100, Math.round(mark)));
    const matched = scale.find((b) => clamped >= b.minMark && clamped <= b.maxMark);
    if (matched) {
      return {
        grade: matched.grade,
        remark: matched.remark,
        category: matched.category,
      };
    }
    if (clamped >= 70) return { grade: 'A', remark: 'Distinction / Excellent effort', category: 'Excellent' };
    if (clamped >= 60) return { grade: 'B', remark: 'Very good performance. Keep it up', category: 'Good' };
    if (clamped >= 50) return { grade: 'C', remark: 'Credit pass. Good progress', category: 'Fair' };
    if (clamped >= 45) return { grade: 'D', remark: 'Pass. Room for improvement', category: 'Fair' };
    if (clamped >= 40) return { grade: 'E', remark: 'Marginal pass. More effort needed', category: 'Needs Improvement' };
    if (clamped >= 30) return { grade: 'O', remark: 'Ordinary pass. Remedial support advised', category: 'Needs Improvement' };
    return { grade: 'F', remark: 'Fail. Urgent academic intervention needed', category: 'Needs Improvement' };
  }

  private recalculateAllMarkGrades(syncRemote = false): void {
    const now = new Date().toISOString();
    this.state.marks = this.state.marks.map((m) => {
      const g = this.calculateGrade(m.percentage);
      if (m.grade !== g.grade || m.remark !== g.remark) {
        const updated: Mark = {
          ...m,
          grade: g.grade,
          remark: g.remark,
          updatedAt: now,
        };
        if (syncRemote) {
          this.persistDocWriteAhead(
            'mark',
            updated.id,
            `${updated.studentName} ${updated.surname} • ${updated.subjectName} (${updated.percentage}%)`,
            updated,
            'marks'
          );
        }
        return updated;
      }
      return m;
    });
  }

  // --- Students CRUD ---
  public getStudents(filters?: { classId?: string; search?: string; status?: string }): Student[] {
    let list = [...this.state.students];
    if (filters?.classId && filters.classId !== 'all') {
      list = list.filter((s) => s.classId === filters.classId);
    }
    if (filters?.status && filters.status !== 'all') {
      list = list.filter((s) => s.status === filters.status);
    }
    if (filters?.search) {
      const q = filters.search.toLowerCase();
      list = list.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.surname.toLowerCase().includes(q) ||
          s.id.toLowerCase().includes(q) ||
          s.className.toLowerCase().includes(q)
      );
    }
    return list;
  }

  public getStudentById(id: string): Student | undefined {
    const normalized = id.trim().toLowerCase();
    return this.state.students.find(
      (s) => s.id.toLowerCase() === normalized || s.id.toLowerCase() === `dhs${normalized}`
    );
  }

  public async fetchStudentForLogin(schoolId: string): Promise<Student | undefined> {
    const raw = schoolId.trim().toUpperCase();
    if (!raw) return undefined;
    const candidateId = raw.startsWith('DHS') ? raw : `DHS${raw}`;

    const localMatch = this.getStudentById(candidateId);
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return localMatch;
    }
    try {
      const timeoutPromise = new Promise<null>((resolve) =>
        setTimeout(() => resolve(null), 1500)
      );
      const snap = await Promise.race([
        getDoc(doc(db, 'students', candidateId)),
        timeoutPromise,
      ]);
      if (snap && snap.exists()) {
        const remote = snap.data() as Student;
        const pdfFallback = initialStudents.find((s) => s.id.toUpperCase() === candidateId);
        const resolved: Student =
          !remote.password && pdfFallback?.password
            ? { ...remote, password: pdfFallback.password }
            : remote;
        const idx = this.state.students.findIndex((s) => s.id.toUpperCase() === candidateId);
        if (idx >= 0) {
          this.state.students[idx] = resolved;
        } else {
          this.state.students.push(resolved);
        }
        this.saveLocalState();
        return resolved;
      }
    } catch {
      // Fallback to local state if Firestore read times out or fails
    }

    return localMatch;
  }

  public getNextStudentIdForClass(classId: string): string {
    const usedIds = new Set(this.state.students.map((s) => s.id.trim().toUpperCase()));

    const classNumbers = this.state.students
      .filter((s) => s.classId === classId)
      .map((s) => {
        const match = /^DHS(\d+)$/i.exec(s.id.trim());
        return match ? parseInt(match[1], 10) : NaN;
      })
      .filter((n) => Number.isFinite(n));

    let nextNum: number;
    if (classNumbers.length > 0) {
      nextNum = Math.max(...classNumbers) + 1;
    } else if (classId.includes('six-arts')) {
      nextNum = 101;
    } else if (classId.includes('six-commercials')) {
      nextNum = 201;
    } else if (classId.includes('six-sciences')) {
      nextNum = 301;
    } else {
      const allNumbers = this.state.students
        .map((s) => {
          const match = /^DHS(\d+)$/i.exec(s.id.trim());
          return match ? parseInt(match[1], 10) : NaN;
        })
        .filter((n) => Number.isFinite(n));
      nextNum = allNumbers.length > 0 ? Math.max(401, Math.max(...allNumbers) + 1) : 401;
    }

    while (usedIds.has(`DHS${nextNum}`)) {
      nextNum++;
    }
    return `DHS${nextNum}`;
  }

  public generateStudentPassword(firstName: string, studentId: string): string {
    const cleanFirst = firstName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    const numMatch = /(\d+)$/.exec(studentId.trim());
    const suffix = numMatch ? numMatch[1] : studentId.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!cleanFirst && !suffix) return '';
    return `${cleanFirst || 'student'}@${suffix || '100'}`;
  }

  public addStudent(
    studentData: Omit<Student, 'id' | 'className'> & { id?: string; className?: string },
    authorName = 'Administrator',
    authorRole: 'admin' | 'teacher' = 'admin'
  ): Student {
    const requestedId = studentData.id?.trim().toUpperCase();
    const newId =
      requestedId && !this.state.students.some((s) => s.id.toUpperCase() === requestedId)
        ? requestedId
        : this.getNextStudentIdForClass(studentData.classId);

    const targetClass = this.state.classes.find((c) => c.id === studentData.classId);
    const cleanFirst = studentData.name.trim();
    const cleanSurname = studentData.surname.trim();
    const autoEmail =
      studentData.email?.trim() ||
      `${cleanFirst.toLowerCase().replace(/[^a-z0-9]/g, '')}.${cleanSurname
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')}@student.dadaya.ac.zw`;
    const autoPassword =
      studentData.password?.trim() || this.generateStudentPassword(cleanFirst, newId);

    const newStudent: Student = {
      ...studentData,
      id: newId,
      name: cleanFirst,
      surname: cleanSurname,
      email: autoEmail,
      password: autoPassword,
      className: targetClass ? targetClass.name : studentData.className || 'Lower Six Sciences',
      status: studentData.status || 'Active',
    };

    this.deletedStudentIds.delete(newStudent.id.toUpperCase());
    this.studentsClearedExplicitly = false;
    this.saveTombstones();

    this.state.students.unshift(newStudent);
    this.updateClassStudentCounts();

    const currentlyOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    this.isOnline = currentlyOnline;

    this.logActivity({
      user: authorName,
      role: authorRole,
      action: `Student enrolled - ${newStudent.name} ${newStudent.surname}`,
      details: `Enrolled into ${newStudent.className} with ID ${newStudent.id}${!currentlyOnline ? ' (Offline Mode - Queued for sync)' : ''}`,
    });

    this.saveLocalState();
    this.persistDocWriteAhead(
      'student',
      newStudent.id,
      `${newStudent.name} ${newStudent.surname} (${newStudent.id})`,
      newStudent,
      'students'
    );

    return newStudent;
  }

  // --- Offline Mode Helpers & Background Cloud Sync ---
  public getIsOnline(): boolean {
    return typeof navigator !== 'undefined' ? navigator.onLine : true;
  }

  public getPendingSyncCount(): number {
    return this.pendingQueue.length;
  }

  public getPendingMarkSyncCount(): number {
    return this.pendingQueue.filter((q) => q.type === 'mark').length;
  }

  public isMarkPendingSync(markId: string): boolean {
    return this.pendingQueue.some((q) => q.type === 'mark' && q.id === markId);
  }

  public getPendingSyncQueue(): OfflineQueueItem[] {
    return [...this.pendingQueue];
  }

  private loadOfflineQueue(): OfflineQueueItem[] {
    try {
      const saved = localStorage.getItem(OFFLINE_QUEUE_KEY);
      if (!saved) return [];
      const items = JSON.parse(saved) as OfflineQueueItem[];
      if (!Array.isArray(items)) return [];
      return items.map((q) => {
        if (q.type === 'mark' && q.data && (!q.data.academicYear || q.data.academicYear === '2025/2026')) {
          const updatedMark = this.normalizeSingleMarkYearTo2026(q.data as Mark);
          return {
            ...q,
            id: updatedMark.id,
            data: updatedMark,
          };
        }
        return q;
      });
    } catch {
      return [];
    }
  }

  private saveOfflineQueue() {
    try {
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(this.pendingQueue));
    } catch (e) {
      console.warn('Failed to save offline queue:', e);
    }
  }

  private enqueueOfflineItem(item: OfflineQueueItem, silent = false) {
    this.pendingQueue = this.pendingQueue.filter((q) => !(q.id === item.id && q.type === item.type));
    this.pendingQueue.push(item);
    if (!silent) {
      this.saveOfflineQueue();
      this.notify();
    }
  }

  private removeFromOfflineQueue(
    id: string,
    type: OfflineQueueItem['type'],
    expectedTimestamp?: string
  ) {
    const before = this.pendingQueue.length;
    this.pendingQueue = this.pendingQueue.filter((q) => {
      if (q.id !== id || q.type !== type) return true;
      if (expectedTimestamp && q.timestamp !== expectedTimestamp) return true;
      return false;
    });
    if (this.pendingQueue.length !== before) {
      this.saveOfflineQueue();
      this.notify();
    }
  }

  private persistDocWriteAhead(
    type: 'student' | 'mark' | 'class' | 'teacher' | 'subject' | 'settings',
    id: string,
    name: string,
    data: any,
    collectionName: string,
    docId = id,
    merge = false,
    silent = false
  ) {
    const writeTimestamp = new Date().toISOString();
    if (type === 'student') {
      this.pendingQueue = this.pendingQueue.filter((q) => !(q.type === 'delete-student' && q.id === id));
    } else if (type === 'class') {
      this.pendingQueue = this.pendingQueue.filter((q) => !(q.type === 'delete-class' && q.id === id));
    }

    this.enqueueOfflineItem(
      {
        id,
        type,
        name,
        data,
        timestamp: writeTimestamp,
      },
      silent
    );

    const currentlyOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    this.isOnline = currentlyOnline;
    if (!currentlyOnline) return;

    const ref = doc(db, collectionName, docId);
    const op = merge ? setDoc(ref, data, { merge: true }) : setDoc(ref, data);
    op.then(() => {
      this.removeFromOfflineQueue(id, type, writeTimestamp);
    }).catch((err) => {
      console.warn(`Firestore ${collectionName} sync note, retained in offline queue:`, err);
    });
  }

  private persistDocDeleteAhead(
    type: 'delete-student' | 'delete-class',
    id: string,
    name: string,
    collectionName: string
  ) {
    const writeTimestamp = new Date().toISOString();
    const targetWriteType = type === 'delete-student' ? 'student' : 'class';
    this.pendingQueue = this.pendingQueue.filter(
      (q) => !(q.type === targetWriteType && q.id === id)
    );
    this.enqueueOfflineItem({
      id,
      type,
      name,
      data: { id },
      timestamp: writeTimestamp,
    });

    const currentlyOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    this.isOnline = currentlyOnline;
    if (!currentlyOnline) return;

    deleteDoc(doc(db, collectionName, id))
      .then(() => {
        this.removeFromOfflineQueue(id, type, writeTimestamp);
      })
      .catch((err) => {
        console.warn(`Firestore ${collectionName} delete note, retained in offline queue:`, err);
      });
  }

  public async syncPendingOfflineQueue(): Promise<{ synced: number; failed: number }> {
    if (this.isSyncingQueue) return { synced: 0, failed: 0 };
    if (this.pendingQueue.length === 0) return { synced: 0, failed: 0 };
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { synced: 0, failed: this.pendingQueue.length };
    }

    this.isSyncingQueue = true;
    let synced = 0;
    let failed = 0;
    let syncedMarks = 0;
    const remaining: OfflineQueueItem[] = [];

    try {
      const snapshotQueue = [...this.pendingQueue];
      for (const item of snapshotQueue) {
        try {
          if (item.type === 'student') {
            await setDoc(doc(db, 'students', item.id), item.data);
          } else if (item.type === 'mark') {
            await setDoc(doc(db, 'marks', item.id), item.data);
            syncedMarks++;
          } else if (item.type === 'class') {
            await setDoc(doc(db, 'classes', item.id), item.data);
          } else if (item.type === 'teacher') {
            await setDoc(doc(db, 'teachers', item.id), item.data);
          } else if (item.type === 'subject') {
            await setDoc(doc(db, 'subjects', item.id), item.data);
          } else if (item.type === 'settings') {
            await setDoc(doc(db, 'settings', 'config'), item.data, { merge: true });
          } else if (item.type === 'delete-student') {
            await deleteDoc(doc(db, 'students', item.id));
          } else if (item.type === 'delete-class') {
            await deleteDoc(doc(db, 'classes', item.id));
          }
          synced++;
        } catch (err) {
          console.warn(`Failed to sync queued item ${item.id}:`, err);
          remaining.push(item);
          failed++;
        }
      }

      // Preserve any new items (or newer timestamps for the same key) enqueued while async sync was in-flight
      const snapshotTimestamps = new Map(
        snapshotQueue.map((q) => [`${q.type}:${q.id}`, q.timestamp])
      );
      const newlyAdded = this.pendingQueue.filter((q) => {
        const key = `${q.type}:${q.id}`;
        const prevTs = snapshotTimestamps.get(key);
        return !prevTs || q.timestamp !== prevTs;
      });
      this.pendingQueue = [...remaining, ...newlyAdded];
      this.saveOfflineQueue();

      if (synced > 0) {
        this.logActivity({
          user: 'Auto-Sync Service',
          role: 'teacher',
          action:
            syncedMarks > 0
              ? `Offline marks & records synced to Cloud Firestore`
              : `Offline school records synced to Cloud Firestore`,
          details: `Successfully uploaded ${synced} queued offline item(s) to cloud database`,
        });
        this.notify();
      }
    } finally {
      this.isSyncingQueue = false;
    }

    return { synced, failed };
  }

  public updateStudent(id: string, updates: Partial<Student>, authorName = 'Administrator'): boolean {
    const idx = this.state.students.findIndex((s) => s.id === id);
    if (idx === -1) return false;

    const normalizedNewId = updates.id ? updates.id.trim().toUpperCase() : id;

    if (updates.classId) {
      const targetClass = this.state.classes.find((c) => c.id === updates.classId);
      if (targetClass) {
        updates.className = targetClass.name;
      }
    }

    const updatedStudent: Student = {
      ...this.state.students[idx],
      ...updates,
      id: normalizedNewId,
    };
    this.state.students[idx] = updatedStudent;

    this.deletedStudentIds.delete(normalizedNewId.toUpperCase());
    if (normalizedNewId !== id) {
      this.deletedStudentIds.add(id.trim().toUpperCase());
    }
    this.studentsClearedExplicitly = false;
    this.saveTombstones();

    const updatedMarks: Mark[] = [];
    if (normalizedNewId !== id) {
      this.state.marks.forEach((m) => {
        if (m.studentId === id) {
          m.studentId = normalizedNewId;
          m.updatedAt = new Date().toISOString();
          updatedMarks.push(m);
        }
      });
    }

    this.updateClassStudentCounts();

    this.logActivity({
      user: authorName,
      role: 'admin',
      action: `Student record updated - ${updatedStudent.name} ${updatedStudent.surname}`,
      details: `Updated details for ${normalizedNewId}`,
    });

    this.saveLocalState();

    if (normalizedNewId !== id) {
      this.persistDocDeleteAhead('delete-student', id, `Renamed ${id} -> ${normalizedNewId}`, 'students');
      updatedMarks.forEach((m) => {
        this.persistDocWriteAhead(
          'mark',
          m.id,
          `${m.studentName} ${m.surname} • ${m.subjectName} (${m.percentage}%)`,
          m,
          'marks',
          m.id,
          false,
          true
        );
      });
      this.saveOfflineQueue();
    }

    this.persistDocWriteAhead(
      'student',
      normalizedNewId,
      `${updatedStudent.name} ${updatedStudent.surname} (${normalizedNewId})`,
      updatedStudent,
      'students'
    );

    return true;
  }

  public deleteStudent(id: string, softDelete = true, authorName = 'Administrator'): boolean {
    const student = this.getStudentById(id);
    if (!student) return false;

    if (softDelete) {
      this.updateStudent(id, { status: 'Inactive' }, authorName);
      this.logActivity({
        user: authorName,
        role: 'admin',
        action: `Student deactivated - ${student.name} ${student.surname}`,
        details: `ID ${id} set to Inactive status`,
      });
    } else {
      this.deletedStudentIds.add(student.id.trim().toUpperCase());
      this.saveTombstones();
      this.state.students = this.state.students.filter((s) => s.id !== student.id);
      this.updateClassStudentCounts();
      this.logActivity({
        user: authorName,
        role: 'admin',
        action: `Student deleted - ${student.name} ${student.surname}`,
        details: `Record permanently removed from database`,
      });
      this.saveLocalState();
      this.persistDocDeleteAhead(
        'delete-student',
        student.id,
        `${student.name} ${student.surname} (${student.id})`,
        'students'
      );
    }
    return true;
  }

  // --- Classes CRUD ---
  public getClasses(): SchoolClass[] {
    const seen = new Set<string>();
    return this.state.classes.filter((c) => {
      if (!c || !c.id || seen.has(c.id)) return false;
      seen.add(c.id);
      return true;
    });
  }

  public getClassById(id: string): SchoolClass | undefined {
    return this.state.classes.find((c) => c.id === id);
  }

  public addClass(
    classData: Omit<SchoolClass, 'id' | 'status'> & { id?: string; status?: 'Active' | 'Archived' },
    authorName = 'Teacher',
    teacherId?: string
  ): SchoolClass {
    const rawId = classData.id || classData.name.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
    let id = rawId || `class-${Date.now()}`;
    let counter = 1;
    while (this.state.classes.some((c) => c.id === id)) {
      id = `${rawId}-${counter}`;
      counter++;
    }
    const newClass: SchoolClass = {
      ...classData,
      id,
      studentCount: 0,
      status: classData.status || 'Active',
    };
    this.deletedClassIds.delete(newClass.id);
    this.saveTombstones();
    this.state.classes.push(newClass);

    let updatedTeacher: Teacher | undefined;
    // If created by a teacher, automatically assign this class to their assignedClassIds
    if (teacherId) {
      const teacher = this.state.teachers.find((t) => t.id === teacherId);
      if (teacher) {
        if (!teacher.assignedClassIds) teacher.assignedClassIds = [];
        if (!teacher.assignedClassIds.includes(newClass.id)) {
          teacher.assignedClassIds.push(newClass.id);
          updatedTeacher = teacher;
        }
      }
    } else if (authorName && authorName !== 'Administrator') {
      const teacher = this.state.teachers.find((t) => t.name === authorName || t.title === authorName);
      if (teacher) {
        if (!teacher.assignedClassIds) teacher.assignedClassIds = [];
        if (!teacher.assignedClassIds.includes(newClass.id)) {
          teacher.assignedClassIds.push(newClass.id);
          updatedTeacher = teacher;
        }
      }
    }

    const isTeacher = authorName !== 'Administrator';
    this.logActivity({
      user: authorName,
      role: isTeacher ? 'teacher' : 'admin',
      action: `Class created - ${newClass.name}`,
      details: `${newClass.formLevel} • ${newClass.stream} created by ${authorName}`,
    });
    this.saveLocalState();

    if (updatedTeacher) {
      this.persistDocWriteAhead(
        'teacher',
        updatedTeacher.id,
        updatedTeacher.title || `${updatedTeacher.name} ${updatedTeacher.surname}`,
        updatedTeacher,
        'teachers'
      );
    }

    this.persistDocWriteAhead('class', newClass.id, newClass.name, newClass, 'classes');

    return newClass;
  }

  public deleteClass(
    classId: string,
    authorName = 'Teacher',
    teacherId?: string
  ): { success: boolean; message?: string } {
    const targetClass = this.getClassById(classId);
    if (!targetClass) {
      return { success: false, message: 'Class stream not found.' };
    }

    this.deletedClassIds.add(classId);
    this.saveTombstones();

    // Remove class from state
    this.state.classes = this.state.classes.filter((c) => c.id !== classId);

    const affectedTeachers: Teacher[] = [];
    // Also remove from all teachers' assignedClassIds
    this.state.teachers.forEach((t) => {
      if (t.assignedClassIds && t.assignedClassIds.includes(classId)) {
        t.assignedClassIds = t.assignedClassIds.filter((cid) => cid !== classId);
        affectedTeachers.push(t);
      }
    });

    const affectedStudents: Student[] = [];
    // Reassign any students assigned to this deleted class
    this.state.students.forEach((s) => {
      if (s.classId === classId) {
        s.classId = 'unassigned';
        s.className = 'Unassigned';
        affectedStudents.push(s);
      }
    });

    const isTeacher = authorName !== 'Administrator';
    this.logActivity({
      user: authorName,
      role: isTeacher ? 'teacher' : 'admin',
      action: `Class deleted - ${targetClass.name}`,
      details: `${targetClass.formLevel} • ${targetClass.stream} deleted by ${authorName}`,
    });

    this.saveLocalState();

    affectedTeachers.forEach((t) => {
      this.persistDocWriteAhead('teacher', t.id, t.title || `${t.name} ${t.surname}`, t, 'teachers');
    });
    affectedStudents.forEach((s) => {
      this.persistDocWriteAhead('student', s.id, `${s.name} ${s.surname} (${s.id})`, s, 'students');
    });
    this.persistDocDeleteAhead('delete-class', classId, targetClass.name, 'classes');

    return { success: true };
  }

  private updateClassStudentCounts() {
    this.state.classes.forEach((c) => {
      c.studentCount = this.state.students.filter(
        (s) => s.classId === c.id && s.status === 'Active'
      ).length;
    });
  }

  // --- Subjects CRUD ---
  public getSubjects(): Subject[] {
    return [...this.state.subjects];
  }

  /**
   * Returns only curriculum subjects applicable to a specific class/stream
   */
  public getSubjectsForClass(classId: string): Subject[] {
    const cls = this.getClassById(classId);
    if (!cls) return this.getSubjects();

    const id = cls.id.toLowerCase();
    const stream = (cls.stream || '').toLowerCase();
    const formLevel = (cls.formLevel || '').toLowerCase();

    // A-Level Sciences (Lower 6 & Upper 6 Sciences)
    if (
      id.includes('six-sciences') ||
      ((formLevel.includes('6') || formLevel.includes('six')) && stream.includes('science'))
    ) {
      const allowedSubjectIds = ['pure-maths', 'physics', 'chemistry', 'biology', 'ict', 'statistics', 'geography'];
      return this.state.subjects.filter((s) => allowedSubjectIds.includes(s.id));
    }

    // A-Level Arts (Lower 6 & Upper 6 Arts)
    if (
      id.includes('six-arts') ||
      ((formLevel.includes('6') || formLevel.includes('six')) && stream.includes('art'))
    ) {
      const allowedSubjectIds = ['literature', 'frs', 'history', 'shona', 'geography'];
      return this.state.subjects.filter((s) => allowedSubjectIds.includes(s.id));
    }

    // A-Level Commercials (Lower 6 & Upper 6 Commercials)
    if (
      id.includes('six-commercials') ||
      ((formLevel.includes('6') || formLevel.includes('six')) && stream.includes('commercial'))
    ) {
      const allowedSubjectIds = ['accounts', 'business', 'pure-maths', 'statistics', 'ict', 'geography'];
      return this.state.subjects.filter((s) => allowedSubjectIds.includes(s.id));
    }

    // O-Level Form 3/4 Sciences
    if (stream.includes('science')) {
      const allowedSubjectIds = ['maths', 'english', 'physics', 'chemistry', 'biology', 'ict', 'geography'];
      return this.state.subjects.filter((s) => allowedSubjectIds.includes(s.id));
    }

    // O-Level Form 3/4 Commercials
    if (stream.includes('commercial')) {
      const allowedSubjectIds = ['maths', 'english', 'accounts', 'business', 'ict', 'geography'];
      return this.state.subjects.filter((s) => allowedSubjectIds.includes(s.id));
    }

    // O-Level Form 3/4 Arts / ICT
    if (stream.includes('art') || stream.includes('ict')) {
      const allowedSubjectIds = ['maths', 'english', 'history', 'shona', 'ict', 'geography'];
      return this.state.subjects.filter((s) => allowedSubjectIds.includes(s.id));
    }

    // Forms 1 & 2 (General Core Curriculum)
    const allowedJuniorIds = ['maths', 'english', 'biology', 'chemistry', 'physics', 'history', 'shona', 'geography', 'ict'];
    const filtered = this.state.subjects.filter((s) => allowedJuniorIds.includes(s.id));
    return filtered.length > 0 ? filtered : this.state.subjects;
  }

  public getSubjectById(id: string): Subject | undefined {
    return this.state.subjects.find((s) => s.id === id);
  }

  public addSubject(subjectData: Omit<Subject, 'id'>, authorName = 'Administrator'): Subject {
    const baseId = subjectData.name.toLowerCase().replace(/[^a-z0-9]/g, '') || `subj-${Date.now()}`;
    let id = baseId;
    let counter = 1;
    while (this.state.subjects.some((s) => s.id === id)) {
      id = `${baseId}-${counter}`;
      counter++;
    }
    const newSub: Subject = { ...subjectData, id, status: 'Active' };
    this.state.subjects.push(newSub);
    this.logActivity({
      user: authorName,
      role: 'admin',
      action: `Subject added - ${newSub.name} (${newSub.code})`,
      details: `Department: ${newSub.department}`,
    });
    this.saveLocalState();
    this.persistDocWriteAhead('subject', newSub.id, `${newSub.name} (${newSub.code})`, newSub, 'subjects');

    return newSub;
  }

  public updateSubject(id: string, updates: Partial<Subject>): boolean {
    const idx = this.state.subjects.findIndex((s) => s.id === id);
    if (idx === -1) return false;
    this.state.subjects[idx] = { ...this.state.subjects[idx], ...updates };
    this.saveLocalState();
    const updated = this.state.subjects[idx];
    this.persistDocWriteAhead('subject', updated.id, `${updated.name} (${updated.code})`, updated, 'subjects');
    return true;
  }

  // --- Teachers CRUD ---
  public getTeachers(): Teacher[] {
    return [...this.state.teachers];
  }

  public getTeacherById(id: string): Teacher | undefined {
    return this.state.teachers.find((t) => t.id === id);
  }

  public addTeacher(teacherData: (Omit<Teacher, 'id'> & { id?: string }) | Teacher, authorName = 'Administrator'): Teacher {
    const id = teacherData.id || `tch-${teacherData.surname.toLowerCase()}-${Date.now().toString().slice(-4)}`;
    const newTeacher: Teacher = { ...teacherData, id, status: 'Active' };
    this.state.teachers.push(newTeacher);
    this.logActivity({
      user: authorName,
      role: 'admin',
      action: `Teacher registered - ${newTeacher.title}`,
      details: `EC ${newTeacher.ecNumber} • Email ${newTeacher.email}`,
    });
    this.saveLocalState();
    this.persistDocWriteAhead(
      'teacher',
      newTeacher.id,
      newTeacher.title || `${newTeacher.name} ${newTeacher.surname}`,
      newTeacher,
      'teachers'
    );

    return newTeacher;
  }

  public updateTeacher(id: string, updates: Partial<Teacher>, authorName = 'Administrator'): boolean {
    const idx = this.state.teachers.findIndex((t) => t.id === id);
    if (idx === -1) return false;
    this.state.teachers[idx] = { ...this.state.teachers[idx], ...updates };
    this.logActivity({
      user: authorName,
      role: 'admin',
      action: `Teacher profile updated - ${this.state.teachers[idx].title}`,
      details: `Classes & subjects configuration updated`,
    });
    this.saveLocalState();
    const updated = this.state.teachers[idx];
    this.persistDocWriteAhead(
      'teacher',
      updated.id,
      updated.title || `${updated.name} ${updated.surname}`,
      updated,
      'teachers'
    );

    return true;
  }

  public async fetchTeacherByEmail(email: string): Promise<Teacher | undefined> {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) return undefined;

    const localMatch = this.state.teachers.find(
      (t) => t.email.trim().toLowerCase() === cleanEmail
    );
    if (localMatch) return localMatch;

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return undefined;
    }

    try {
      const timeoutPromise = new Promise<null>((resolve) =>
        setTimeout(() => resolve(null), 2000)
      );
      const snap = await Promise.race([
        getDocs(query(collection(db, 'teachers'), limit(200))),
        timeoutPromise,
      ]);
      if (snap) {
        for (const docSnap of snap.docs) {
          const remote = docSnap.data() as Teacher;
          if (remote?.email && remote.email.trim().toLowerCase() === cleanEmail) {
            const idx = this.state.teachers.findIndex((t) => t.id === remote.id);
            if (idx >= 0) {
              this.state.teachers[idx] = remote;
            } else {
              this.state.teachers.push(remote);
            }
            this.saveLocalState();
            return remote;
          }
        }
      }
    } catch (err) {
      console.warn('Firestore teacher email lookup notice:', err instanceof Error ? err.message : err);
    }

    return undefined;
  }

  public async updateTeacherPasswordAfterVerification(
    email: string,
    newPassword: string
  ): Promise<boolean> {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !newPassword) return false;

    const teacher = await this.fetchTeacherByEmail(cleanEmail);
    if (!teacher) return false;

    const idx = this.state.teachers.findIndex((t) => t.id === teacher.id);
    const updatedTeacher: Teacher = {
      ...teacher,
      password: newPassword,
      requiresPasswordReset: false,
    };

    if (idx >= 0) {
      this.state.teachers[idx] = updatedTeacher;
    } else {
      this.state.teachers.push(updatedTeacher);
    }

    this.logActivity({
      user: updatedTeacher.title || `${updatedTeacher.name} ${updatedTeacher.surname}`,
      role: 'teacher',
      action: 'Teacher password reset completed after email verification',
      details: `Account ${cleanEmail} verified via Firebase Auth reset link`,
    });

    this.saveLocalState();
    this.persistDocWriteAhead(
      'teacher',
      updatedTeacher.id,
      updatedTeacher.title || `${updatedTeacher.name} ${updatedTeacher.surname}`,
      updatedTeacher,
      'teachers'
    );

    if (typeof navigator === 'undefined' || navigator.onLine) {
      try {
        await setDoc(doc(db, 'teachers', updatedTeacher.id), updatedTeacher, { merge: true });
      } catch (err) {
        console.warn('Teacher password Firestore sync queued:', err instanceof Error ? err.message : err);
      }
    }

    return true;
  }

  public async updateStudentPasswordAfterVerification(
    studentId: string,
    newPassword: string
  ): Promise<boolean> {
    const cleanId = studentId.trim().toUpperCase();
    if (!cleanId || !newPassword) return false;

    const student = this.state.students.find((s) => s.id.trim().toUpperCase() === cleanId);
    if (!student) return false;

    const updatedStudent: Student = {
      ...student,
      password: newPassword,
    };

    const idx = this.state.students.findIndex((s) => s.id === student.id);
    if (idx >= 0) {
      this.state.students[idx] = updatedStudent;
    }

    this.logActivity({
      user: `${updatedStudent.name} ${updatedStudent.surname}`,
      role: 'student',
      action: 'Student password reset completed after InboxIQ SMS OTP verification',
      details: `Account ${cleanId} verified via 6-digit SMS OTP`,
    });

    this.saveLocalState();
    this.persistDocWriteAhead(
      'student',
      updatedStudent.id,
      `${updatedStudent.name} ${updatedStudent.surname}`,
      updatedStudent,
      'students'
    );

    if (typeof navigator === 'undefined' || navigator.onLine) {
      try {
        await setDoc(doc(db, 'students', updatedStudent.id), updatedStudent, { merge: true });
      } catch (err) {
        console.warn('Student password Firestore sync queued:', err instanceof Error ? err.message : err);
      }
    }

    return true;
  }

  // --- Marks Engine ---
  public getMarks(filters?: {
    classId?: string;
    subjectId?: string;
    term?: string;
    academicYear?: string;
    studentId?: string;
  }): Mark[] {
    let list = [...this.state.marks];
    if (filters?.classId && filters.classId !== 'all') {
      list = list.filter((m) => m.classId === filters.classId);
    }
    if (filters?.subjectId && filters.subjectId !== 'all') {
      list = list.filter((m) => m.subjectId === filters.subjectId);
    }
    if (filters?.term && filters.term !== 'all') {
      list = list.filter((m) => m.term === filters.term);
    }
    if (filters?.academicYear) {
      list = list.filter((m) => m.academicYear === filters.academicYear);
    }
    if (filters?.studentId) {
      const targetStudentId = filters.studentId.trim().toUpperCase();
      list = list.filter((m) => m.studentId.trim().toUpperCase() === targetStudentId);
    }
    return list.map((m) => {
      const g = this.calculateGrade(m.percentage);
      if (m.grade === g.grade && m.remark === g.remark) return m;
      return { ...m, grade: g.grade, remark: g.remark };
    });
  }

  public saveMarksBatch(
    items: Array<{
      studentId: string;
      mark: number;
      status?: MarkStatus;
    }>,
    context: {
      classId: string;
      subjectId: string;
      term: 'Term 1' | 'Term 2' | 'Term 3';
      academicYear: string;
      teacherId: string;
      teacherName: string;
    }
  ): { success: boolean; savedCount: number; errors: string[]; queuedOffline: boolean } {
    const errors: string[] = [];
    let savedCount = 0;

    const subject = this.getSubjectById(context.subjectId);
    const subjectName = subject ? subject.name : 'Subject';
    const schoolClass = this.getClassById(context.classId);
    const className = schoolClass ? schoolClass.name : context.classId;

    const currentlyOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    this.isOnline = currentlyOnline;
    const now = new Date().toISOString();
    const sanitizeIdPart = (val: string) => val.replace(/[^a-zA-Z0-9_-]/g, '');

    const marksToPersist = new Map<string, Mark>();
    const touchedGroupKeys = new Set<string>();

    for (const item of items) {
      if (
        typeof item.mark !== 'number' ||
        !Number.isFinite(item.mark) ||
        item.mark < 0 ||
        item.mark > 100
      ) {
        errors.push(`Invalid mark ${item.mark} for student ${item.studentId}. Marks must be entered from 0 to 100 only.`);
        continue;
      }

      const student = this.getStudentById(item.studentId);
      if (!student) {
        errors.push(`Student with ID ${item.studentId} not found.`);
        continue;
      }

      const { grade, remark } = this.calculateGrade(item.mark);
      const markValue = Math.round(item.mark);

      const existingIdx = this.state.marks.findIndex(
        (m) =>
          m.studentId.trim().toUpperCase() === student.id.trim().toUpperCase() &&
          m.subjectId === context.subjectId &&
          m.term === context.term &&
          m.academicYear === context.academicYear
      );

      let targetMark: Mark;

      if (existingIdx >= 0) {
        this.state.marks[existingIdx] = {
          ...this.state.marks[existingIdx],
          mark: markValue,
          percentage: markValue,
          grade,
          remark,
          status: item.status || 'Saved',
          teacherId: context.teacherId,
          teacherName: context.teacherName,
          updatedAt: now,
        };
        targetMark = this.state.marks[existingIdx];
      } else {
        const deterministicId = `mark-${sanitizeIdPart(student.id)}-${sanitizeIdPart(context.subjectId)}-${sanitizeIdPart(context.term)}-${sanitizeIdPart(context.academicYear)}`.slice(0, 120);
        const newMark: Mark = {
          id: deterministicId,
          studentId: student.id,
          studentName: student.name,
          surname: student.surname,
          classId: context.classId,
          subjectId: context.subjectId,
          subjectName,
          teacherId: context.teacherId,
          teacherName: context.teacherName,
          term: context.term,
          academicYear: context.academicYear,
          mark: markValue,
          percentage: markValue,
          grade,
          remark,
          status: item.status || 'Saved',
          createdAt: now,
          updatedAt: now,
        };
        this.state.marks.push(newMark);
        targetMark = newMark;
      }

      marksToPersist.set(targetMark.id, targetMark);
      touchedGroupKeys.add(
        `${student.id.trim().toUpperCase()}::${context.term}::${context.academicYear}`
      );
      savedCount++;
    }

    // Automatically make marks Ready & Verified ('Approved') for any student reaching >= 3 subjects
    if (touchedGroupKeys.size > 0) {
      const autoPromoted = this.promoteThreeSubjectMarksInList(
        this.state.marks,
        touchedGroupKeys
      );
      for (const promotedMark of autoPromoted) {
        marksToPersist.set(promotedMark.id, promotedMark);
      }
    }

    for (const targetMark of marksToPersist.values()) {
      const writeTimestamp = targetMark.updatedAt || now;
      const queueItem: OfflineQueueItem = {
        id: targetMark.id,
        type: 'mark',
        name: `${targetMark.studentName} ${targetMark.surname} • ${targetMark.subjectName} (${targetMark.percentage}%)`,
        data: targetMark,
        timestamp: writeTimestamp,
      };

      // Write-ahead queue persistence BEFORE network write so zero marks are ever lost on reload/tab close
      this.marksClearedExplicitly = false;
      this.inFlightMarks.set(targetMark.id, targetMark);
      this.enqueueOfflineItem(queueItem, true);

      if (!currentlyOnline) {
        this.inFlightMarks.delete(targetMark.id);
      } else {
        setDoc(doc(db, 'marks', targetMark.id), targetMark)
          .then(() => {
            if (this.inFlightMarks.get(targetMark.id)?.updatedAt === writeTimestamp) {
              this.inFlightMarks.delete(targetMark.id);
            }
            this.removeFromOfflineQueue(targetMark.id, 'mark', writeTimestamp);
          })
          .catch((err) => {
            console.warn('Firestore mark sync note, retained in offline queue:', err);
            if (this.inFlightMarks.get(targetMark.id)?.updatedAt === writeTimestamp) {
              this.inFlightMarks.delete(targetMark.id);
            }
          });
      }
    }

    if (savedCount > 0) {
      this.marksClearedExplicitly = false;
      this.saveTombstones();

      // Automatically synchronize current term to the term of the marks entered recently
      this.state.settings.currentTerm = context.term;
      this.persistDocWriteAhead(
        'settings',
        'config',
        `School Settings (${context.term})`,
        this.state.settings,
        'settings',
        'config',
        true,
        true
      );

      this.logActivity({
        user: context.teacherName,
        role: 'teacher',
        action: `Marks updated - ${className}`,
        details: `${subjectName} • ${context.term} marks entered for ${savedCount} students${!currentlyOnline ? ' (Offline Mode - Queued for sync)' : ''}`,
      });
      this.saveOfflineQueue();
      this.saveLocalState();
    }

    return {
      success: errors.length === 0,
      savedCount,
      errors,
      queuedOffline: !currentlyOnline,
    };
  }

  /**
   * Retrieves the academic term of the most recently entered or updated marks.
   * If a studentId is provided, checks marks for that student first.
   */
  public getMostRecentTerm(studentId?: string): 'Term 1' | 'Term 2' | 'Term 3' {
    const validTerms = ['Term 1', 'Term 2', 'Term 3'];

    if (studentId) {
      const targetStudentId = studentId.trim().toUpperCase();
      const studentMarks = this.state.marks
        .filter((m) => m.studentId.trim().toUpperCase() === targetStudentId && validTerms.includes(m.term))
        .sort((a, b) => {
          const tA = new Date(a.updatedAt || a.createdAt || 0).getTime();
          const tB = new Date(b.updatedAt || b.createdAt || 0).getTime();
          return tB - tA;
        });

      if (studentMarks.length > 0 && validTerms.includes(studentMarks[0].term)) {
        return studentMarks[0].term as 'Term 1' | 'Term 2' | 'Term 3';
      }
    }

    // Check all marks across all students sorted by latest entry/update timestamp
    const allRecentMarks = [...this.state.marks]
      .filter((m) => validTerms.includes(m.term))
      .sort((a, b) => {
        const tA = new Date(a.updatedAt || a.createdAt || 0).getTime();
        const tB = new Date(b.updatedAt || b.createdAt || 0).getTime();
        return tB - tA;
      });

    if (allRecentMarks.length > 0 && validTerms.includes(allRecentMarks[0].term)) {
      return allRecentMarks[0].term as 'Term 1' | 'Term 2' | 'Term 3';
    }

    if (this.state.settings.currentTerm && validTerms.includes(this.state.settings.currentTerm)) {
      return this.state.settings.currentTerm as 'Term 1' | 'Term 2' | 'Term 3';
    }

    return 'Term 1';
  }

  public updateMarkStatus(markId: string, status: MarkStatus, authorName = 'Administrator'): boolean {
    const mark = this.state.marks.find((m) => m.id === markId);
    if (!mark) return false;
    const now = new Date().toISOString();
    mark.status = status;
    mark.updatedAt = now;

    const currentlyOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    this.isOnline = currentlyOnline;

    this.logActivity({
      user: authorName,
      role: 'admin',
      action: `Mark status changed to ${status}`,
      details: `${mark.studentName} ${mark.surname} • ${mark.subjectName}${!currentlyOnline ? ' (Offline Mode - Queued for sync)' : ''}`,
    });
    this.saveLocalState();

    const queueItem: OfflineQueueItem = {
      id: mark.id,
      type: 'mark',
      name: `${mark.studentName} ${mark.surname} • ${mark.subjectName} (${mark.percentage}%)`,
      data: mark,
      timestamp: now,
    };

    this.marksClearedExplicitly = false;
    this.inFlightMarks.set(mark.id, mark);
    this.enqueueOfflineItem(queueItem);

    if (!currentlyOnline) {
      this.inFlightMarks.delete(mark.id);
    } else {
      setDoc(doc(db, 'marks', markId), mark)
        .then(() => {
          if (this.inFlightMarks.get(mark.id)?.updatedAt === now) {
            this.inFlightMarks.delete(mark.id);
          }
          this.removeFromOfflineQueue(markId, 'mark', now);
        })
        .catch((err) => {
          console.warn('Firestore status write note, retained in offline queue:', err);
          if (this.inFlightMarks.get(mark.id)?.updatedAt === now) {
            this.inFlightMarks.delete(mark.id);
          }
        });
    }

    return true;
  }

  public async clearAllMarks(authorName = 'Administrator'): Promise<{ deletedCount: number }> {
    const localIds = this.state.marks.map((m) => m.id);
    const localCount = localIds.length;

    this.marksClearedExplicitly = true;
    this.saveTombstones();
    this.inFlightMarks.clear();
    this.state.marks = [];
    this.pendingQueue = this.pendingQueue.filter((q) => q.type !== 'mark');
    this.saveOfflineQueue();
    try {
      localStorage.removeItem(MARKS_BACKUP_KEY);
    } catch {
      // Ignore storage error
    }

    this.logActivity({
      user: authorName,
      role: 'admin',
      action: 'All marks cleared',
      details: `Cleared ${localCount} entered mark record(s) across all classes and terms`,
    });
    this.saveLocalState();

    // Delete individual cached IDs and any remote documents in Firestore
    await Promise.all(
      localIds.map((id) =>
        deleteDoc(doc(db, 'marks', id)).catch((err) => {
          console.warn('Firestore mark delete note:', err);
        })
      )
    );
    const remoteDeleted = await this.purgeRemoteMarksCollection();

    return { deletedCount: Math.max(localCount, remoteDeleted) };
  }

  public async clearAllStudents(authorName = 'Administrator'): Promise<{ deletedCount: number }> {
    const localStudentIds = this.state.students.map((s) => s.id);
    const localCount = localStudentIds.length;

    // Preserve all entered marks in the database even when student roster is cleared
    this.studentsClearedExplicitly = true;
    localStudentIds.forEach((id) => this.deletedStudentIds.add(id.trim().toUpperCase()));
    this.saveTombstones();
    this.state.students = [];
    this.pendingQueue = this.pendingQueue.filter(
      (q) => q.type !== 'student' && q.type !== 'delete-student'
    );
    this.updateClassStudentCounts();
    this.saveOfflineQueue();

    this.logActivity({
      user: authorName,
      role: 'admin',
      action: 'All learner records cleared',
      details: `Removed ${localCount} learner record(s) across all classes (entered marks preserved)`,
    });
    this.saveLocalState();

    await Promise.all(
      localStudentIds.map((id) =>
        deleteDoc(doc(db, 'students', id)).catch((err) => {
          console.warn('Firestore student delete note:', err);
        })
      )
    );

    const remoteStudentsDeleted = await this.purgeRemoteStudentsCollection();

    return { deletedCount: Math.max(localCount, remoteStudentsDeleted) };
  }

  // --- Student Attendance Summary ---
  public getAttendanceSummary(studentId: string) {
    const totalDays = 65;
    const num = parseInt(studentId.replace(/\D/g, ''), 10) || 1;
    const presentDays = Math.min(totalDays, 60 + (num % 6));
    const rate = Math.round((presentDays / totalDays) * 1000) / 10;
    return {
      present: presentDays,
      total: totalDays,
      rate: `${rate}%`,
    };
  }

  // --- Dynamic Class Position Calculation ---
  public calculateClassPosition(
    studentId: string,
    classId: string,
    term: 'Term 1' | 'Term 2' | 'Term 3' = this.state.settings.currentTerm,
    academicYear: string = this.state.settings.currentAcademicYear
  ): { position: number; total: number; label: string } {
    const classmates = this.getStudents({ classId, status: 'Active' });
    if (classmates.length === 0) return { position: 0, total: 0, label: '—' };

    const scored = classmates
      .map((st) => {
        const summary = this.getStudentPerformanceSummary(st.id, term, academicYear);
        return {
          studentId: st.id,
          average: summary.average,
          count: summary.subjectCount,
        };
      })
      .filter((s) => s.count > 0);

    if (scored.length === 0) return { position: 0, total: classmates.length, label: '—' };

    scored.sort((a, b) => b.average - a.average);
    const targetStudentId = studentId.trim().toUpperCase();
    const rankIndex = scored.findIndex((s) => s.studentId.trim().toUpperCase() === targetStudentId);
    if (rankIndex === -1) {
      return { position: 0, total: classmates.length, label: '—' };
    }
    const rank = rankIndex + 1;
    return {
      position: rank,
      total: classmates.length,
      label: `${rank} of ${classmates.length}`,
    };
  }

  // --- Dynamic Report Card Generator ---
  public generateReportCard(
    studentId: string,
    term: 'Term 1' | 'Term 2' | 'Term 3' = this.state.settings.currentTerm,
    academicYear: string = this.state.settings.currentAcademicYear,
    fallbackStudent?: Student | null
  ): ReportCard | null {
    const matchedStudent = this.getStudentById(studentId);
    const student =
      matchedStudent ||
      (fallbackStudent &&
      (!studentId ||
        fallbackStudent.id.trim().toUpperCase() === studentId.trim().toUpperCase())
        ? fallbackStudent
        : undefined);
    if (!student) return null;

    const yearFiltered = this.getMarks({ studentId: student.id, term, academicYear });
    const marks = yearFiltered.length > 0 ? yearFiltered : this.getMarks({ studentId: student.id, term });

    const subjectRecords = marks.map((m) => {
      const g = this.calculateGrade(m.percentage);
      return {
        subjectId: m.subjectId,
        subjectName: m.subjectName,
        percentage: m.percentage,
        grade: g.grade,
        remark: g.remark,
        teacherName: m.teacherName,
      };
    });

    const totalScore = marks.reduce((sum, m) => sum + m.percentage, 0);
    const averagePercentage = marks.length > 0 ? Math.round((totalScore / marks.length) * 10) / 10 : 0;
    const overallGradeInfo = this.calculateGrade(averagePercentage);

    let teacherRemarks = 'Good performance. Keep it up and continue to work hard.';
    if (averagePercentage >= 70) {
      teacherRemarks = 'An outstanding academic performance. Has shown consistent discipline and diligence.';
    } else if (averagePercentage >= 60) {
      teacherRemarks = 'Good performance. Keep it up and continue to work hard.';
    } else if (averagePercentage >= 50) {
      teacherRemarks = 'Fair progress made this term. Needs to double efforts in weaker subjects.';
    } else if (marks.length > 0) {
      teacherRemarks = 'Performance is below expected standard. Remedial lessons strongly recommended.';
    } else {
      teacherRemarks = 'Marks pending evaluation.';
    }

    const positionInfo = this.calculateClassPosition(student.id, student.classId, term, academicYear);
    const attendance = this.getAttendanceSummary(student.id);

    const classTeacher = this.getTeachers().find((t) => t.assignedClassIds.includes(student.classId));
    const classTeacherName = classTeacher ? `${classTeacher.title}` : 'Mr. Gunda';

    return {
      id: `rc-${student.id}-${term.replace(/\s+/g, '')}-${academicYear.replace(/[/]/g, '-')}`,
      studentId: student.id,
      studentName: student.name,
      surname: student.surname,
      className: student.className,
      term,
      academicYear,
      subjectRecords,
      totalScore,
      averagePercentage,
      overallGrade: overallGradeInfo.grade,
      teacherRemarks,
      generatedDate: new Date().toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }),
      status: 'Published',
      classPosition: positionInfo.label,
      rank: positionInfo.position,
      cohortTotal: positionInfo.total,
      attendancePresent: attendance.present,
      attendanceTotal: attendance.total,
      attendanceRate: attendance.rate,
      classTeacherName,
      schoolMotto: 'Education for Life • Imfundo Yempilo • Dzidzo Youpenyu',
      isComplete: subjectRecords.length >= 3,
    };
  }

  // --- Reports Dashboard Statistics ---
  public getReportsDashboardStats(filter?: {
    classId?: string;
    term?: 'Term 1' | 'Term 2' | 'Term 3';
    academicYear?: string;
    assignedClassIds?: string[];
  }) {
    const currentTerm = filter?.term || this.state.settings.currentTerm;
    const currentYear = filter?.academicYear || this.state.settings.currentAcademicYear;

    let targetStudents = this.getStudents({ status: 'Active' });
    if (filter?.classId && filter.classId !== 'all') {
      targetStudents = targetStudents.filter((s) => s.classId === filter.classId);
    } else if (filter?.assignedClassIds && filter.assignedClassIds.length > 0) {
      targetStudents = targetStudents.filter((s) => filter.assignedClassIds!.includes(s.classId));
    }

    const yearMarks = this.getMarks({ term: currentTerm, academicYear: currentYear });
    const allMarks = yearMarks.length > 0 ? yearMarks : this.getMarks({ term: currentTerm });

    let completedCount = 0;
    let pendingCount = 0;
    let awaitingApprovalCount = 0;

    targetStudents.forEach((st) => {
      const stIdUpper = st.id.trim().toUpperCase();
      const stMarks = allMarks.filter((m) => m.studentId.trim().toUpperCase() === stIdUpper);
      if (stMarks.length === 0) {
        pendingCount++;
      } else if (stMarks.length >= 3) {
        completedCount++;
      } else {
        const hasUnapproved = stMarks.some((m) => m.status !== 'Approved');
        if (hasUnapproved) {
          awaitingApprovalCount++;
        }
        pendingCount++;
      }
    });

    return {
      totalReports: targetStudents.length,
      completedReports: completedCount,
      pendingReports: pendingCount,
      awaitingApproval: awaitingApprovalCount,
      term: currentTerm,
      academicYear: currentYear,
    };
  }

  // --- Student Performance Aggregation ---
  public getStudentPerformanceSummary(
    studentId: string,
    term: 'Term 1' | 'Term 2' | 'Term 3' = this.state.settings.currentTerm,
    academicYear: string = this.state.settings.currentAcademicYear
  ) {
    const yearFiltered = this.getMarks({ studentId, term, academicYear });
    const marks = yearFiltered.length > 0 ? yearFiltered : this.getMarks({ studentId, term });
    const total = marks.reduce((sum, m) => sum + m.percentage, 0);
    const average = marks.length > 0 ? Math.round(total / marks.length) : 0;

    let excellentCount = 0;
    let goodCount = 0;
    let fairCount = 0;
    let needsImprovementCount = 0;

    marks.forEach((m) => {
      const g = this.calculateGrade(m.percentage);
      if (g.category === 'Excellent') excellentCount++;
      else if (g.category === 'Good') goodCount++;
      else if (g.category === 'Fair') fairCount++;
      else needsImprovementCount++;
    });

    return {
      marks,
      totalMarks: total,
      average,
      subjectCount: marks.length,
      categories: {
        excellent: excellentCount,
        good: goodCount,
        fair: fairCount,
        needsImprovement: needsImprovementCount,
      },
    };
  }

  // --- Activity Logs ---
  public logActivity(entry: Omit<ActivityLog, 'id' | 'timestamp'>) {
    const newLog: ActivityLog = {
      id: `act-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      timestamp: new Date().toLocaleString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
      ...entry,
    };
    this.state.activityLogs.unshift(newLog);
    if (this.state.activityLogs.length > 50) {
      this.state.activityLogs.pop();
    }

    setDoc(doc(db, 'activityLogs', newLog.id), newLog).catch((err) => {
      console.warn('Firestore log write note:', err);
    });
  }

  public getActivityLogs(limit = 20): ActivityLog[] {
    return this.state.activityLogs.slice(0, limit);
  }

  // --- SMS Gateway Dispatch Logs & Result Templates ---
  public addSmsLogs(entries: SmsLog[]) {
    if (!Array.isArray(entries) || entries.length === 0) return;
    const sanitizedEntries: SmsLog[] = entries.map((entry) => {
      const clean: SmsLog = {
        id: entry.id.slice(0, 64),
        recipientPhone: entry.recipientPhone.slice(0, 30),
        recipientName: (entry.recipientName || 'Recipient').slice(0, 120),
        message: entry.message.slice(0, 700),
        category: entry.category,
        provider: entry.provider.slice(0, 40),
        mode: entry.mode,
        status: entry.status,
        sentBy: (entry.sentBy || 'Staff').slice(0, 100),
        sentByRole: entry.sentByRole,
        createdAt: entry.createdAt.slice(0, 50),
      };
      if (entry.studentId) clean.studentId = entry.studentId.slice(0, 32);
      if (entry.studentName) clean.studentName = entry.studentName.slice(0, 120);
      if (entry.classId) clean.classId = entry.classId.slice(0, 64);
      if (entry.className) clean.className = entry.className.slice(0, 100);
      if (entry.recipientRole) clean.recipientRole = entry.recipientRole;
      if (entry.senderId) clean.senderId = entry.senderId.slice(0, 32);
      if (entry.dedupeKey) clean.dedupeKey = entry.dedupeKey.slice(0, 160);
      if (entry.providerMessageId) clean.providerMessageId = entry.providerMessageId.slice(0, 120);
      if (entry.errorMessage) clean.errorMessage = entry.errorMessage.slice(0, 300);
      return clean;
    });

    const existingIds = new Set((this.state.smsLogs || []).map((l) => l.id));
    const merged = [
      ...sanitizedEntries.filter((e) => !existingIds.has(e.id)),
      ...(this.state.smsLogs || []),
    ].slice(0, 200);

    this.state.smsLogs = merged;
    this.saveLocalState();

    sanitizedEntries.forEach((cleanLog) => {
      setDoc(doc(db, 'smsLogs', cleanLog.id), cleanLog).catch((err) => {
        console.warn('Firestore SMS log write note:', err);
      });
    });
  }

  public hasRecentSmsLog(params: {
    phone?: string;
    message?: string;
    dedupeKey?: string;
    windowMs?: number;
  }): boolean {
    const now = Date.now();
    const defaultWindowMs = params.dedupeKey ? 24 * 60 * 60 * 1000 : 5 * 60 * 1000;
    const windowMs = params.windowMs ?? defaultWindowMs;
    const normPhone = (params.phone || '').replace(/[\s\-().]/g, '');
    const normMsg = (params.message || '').trim().toLowerCase();

    return (this.state.smsLogs || []).some((log) => {
      if (log.status === 'Failed') return false;
      const logTime = Date.parse(log.createdAt || '');
      if (Number.isNaN(logTime) || now - logTime > windowMs) return false;
      if (params.dedupeKey && log.dedupeKey === params.dedupeKey) return true;
      if (normPhone && normMsg) {
        const logPhone = (log.recipientPhone || '').replace(/[\s\-().]/g, '');
        const logMsg = (log.message || '').trim().toLowerCase();
        if (logPhone === normPhone && logMsg === normMsg) return true;
      }
      return false;
    });
  }

  public getSmsLogs(limit = 150): SmsLog[] {
    return (this.state.smsLogs || []).slice(0, limit);
  }

  public buildStudentResultSmsText(
    studentId: string,
    term: 'Term 1' | 'Term 2' | 'Term 3',
    academicYear?: string
  ): string {
    const student = this.getStudentById(studentId);
    const settings = this.getSettings();
    const year = academicYear || settings.currentAcademicYear || '2026';
    const senderLabel = settings.smsSettings?.senderLabel?.trim() || 'Dadaya High';
    if (!student) return '';

    const summary = this.getStudentPerformanceSummary(student.id, term, year);
    const gradeInfo = this.calculateGrade(summary.average);
    const positionInfo = this.calculateClassPosition(student.id, student.classId, term, year);

    if (summary.subjectCount === 0) {
      return `${senderLabel}: ${student.name} ${student.surname} (${student.id}) ${term} ${year} marks are still pending entry. Visit the E-Report Portal for updates.`;
    }

    const subjectParts = summary.marks.map((m) => {
      const shortName = m.subjectName
        .replace('Family and Religious Studies (FRS)', 'FRS')
        .replace('Principles of Accounting', 'Accounts')
        .replace('Computer Science', 'CompSci')
        .replace('Pure Mathematics', 'Maths')
        .replace('Business Studies', 'BusStudies')
        .replace('Literature in English', 'Lit');
      return `${shortName}: ${m.percentage}%(${m.grade})`;
    });

    const posText = positionInfo.label && positionInfo.label !== '—' ? ` Pos: ${positionInfo.label}.` : '';
    const statusText = summary.subjectCount >= 3 ? 'Verified.' : 'Provisional.';
    const portalNote =
      settings.smsSettings?.autoIncludePortalReminder !== false
        ? ' Full report on E-Report Portal.'
        : '';

    let text = `${senderLabel}: ${student.name} ${student.surname} (${student.id}) ${term} ${year} - ${subjectParts.join(', ')}. Avg: ${summary.average}%(${gradeInfo.grade}).${posText} ${statusText}${portalNote}`;

    if (text.length > 620) {
      text = `${senderLabel}: ${student.name} ${student.surname} (${student.id}) ${term} ${year} (${summary.subjectCount} subj) Avg: ${summary.average}% Grade ${gradeInfo.grade}.${posText} ${statusText} View full breakdown on E-Report Portal.`;
    }
    return text;
  }

  // --- Settings ---
  public getSettings(): SchoolSettings {
    return { ...this.state.settings };
  }

  public updateSettings(newSettings: Partial<SchoolSettings>, authorName = 'Administrator'): SchoolSettings {
    this.state.settings = { ...this.state.settings, ...newSettings };
    if (newSettings.gradeBoundaries) {
      this.recalculateAllMarkGrades(true);
    }
    this.logActivity({
      user: authorName,
      role: 'admin',
      action: 'School portal settings updated',
      details: 'Academic calendar / grade boundaries changed',
    });
    this.saveLocalState();

    this.persistDocWriteAhead(
      'settings',
      'config',
      'Institutional Settings',
      this.state.settings,
      'settings',
      'config',
      true
    );

    return this.state.settings;
  }

  // --- Full Database Backup Export & Safe Merge Restore ---
  public exportFullBackup(): string {
    const payload = {
      format: 'dadaya-e-report-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      schoolName: this.state.settings.schoolName,
      counts: {
        students: this.state.students.length,
        marks: this.state.marks.length,
        classes: this.state.classes.length,
        teachers: this.state.teachers.length,
        subjects: this.state.subjects.length,
      },
      data: {
        students: this.state.students,
        teachers: this.state.teachers,
        classes: this.state.classes,
        subjects: this.state.subjects,
        marks: this.state.marks,
        settings: this.state.settings,
      },
    };
    return JSON.stringify(payload, null, 2);
  }

  public importBackupMerge(
    rawJson: string,
    authorName = 'Administrator'
  ): { success: boolean; summary?: string; error?: string } {
    try {
      const parsed = JSON.parse(rawJson);
      const source = parsed?.data && typeof parsed.data === 'object' ? parsed.data : parsed;
      if (!source || typeof source !== 'object') {
        return { success: false, error: 'Invalid backup file structure.' };
      }

      const incomingStudents: Student[] = Array.isArray(source.students) ? source.students : [];
      const incomingClasses: SchoolClass[] = Array.isArray(source.classes) ? source.classes : [];
      const incomingTeachers: Teacher[] = Array.isArray(source.teachers) ? source.teachers : [];
      const incomingSubjects: Subject[] = Array.isArray(source.subjects) ? source.subjects : [];
      const incomingMarks: Mark[] = Array.isArray(source.marks) ? source.marks : [];
      const incomingSettings: Partial<SchoolSettings> | null =
        source.settings && typeof source.settings === 'object' ? source.settings : null;

      if (
        incomingStudents.length === 0 &&
        incomingClasses.length === 0 &&
        incomingTeachers.length === 0 &&
        incomingSubjects.length === 0 &&
        incomingMarks.length === 0 &&
        !incomingSettings
      ) {
        return { success: false, error: 'Backup file does not contain any recognizable portal records.' };
      }

      let addedOrUpdatedStudents = 0;
      let addedOrUpdatedClasses = 0;
      let addedOrUpdatedTeachers = 0;
      let addedOrUpdatedSubjects = 0;
      let addedOrUpdatedMarks = 0;
      const now = new Date().toISOString();

      // 1. Merge classes
      for (const cls of incomingClasses) {
        if (!cls || !cls.id || !cls.name) continue;
        this.deletedClassIds.delete(cls.id);
        const idx = this.state.classes.findIndex((c) => c.id === cls.id);
        if (idx === -1) {
          this.state.classes.push(cls);
          addedOrUpdatedClasses++;
          this.enqueueOfflineItem({ id: cls.id, type: 'class', name: cls.name, data: cls, timestamp: now }, true);
        }
      }

      // 2. Merge subjects
      for (const sub of incomingSubjects) {
        if (!sub || !sub.id || !sub.name) continue;
        const idx = this.state.subjects.findIndex((s) => s.id === sub.id);
        if (idx === -1) {
          this.state.subjects.push(sub);
          addedOrUpdatedSubjects++;
          this.enqueueOfflineItem({ id: sub.id, type: 'subject', name: sub.name, data: sub, timestamp: now }, true);
        }
      }

      // 3. Merge teachers
      for (const tch of incomingTeachers) {
        if (!tch || !tch.id || !tch.email) continue;
        const idx = this.state.teachers.findIndex((t) => t.id === tch.id);
        if (idx === -1) {
          this.state.teachers.push(tch);
          addedOrUpdatedTeachers++;
          this.enqueueOfflineItem(
            { id: tch.id, type: 'teacher', name: tch.title || tch.name, data: tch, timestamp: now },
            true
          );
        }
      }

      // 4. Merge students (non-destructive)
      for (const st of incomingStudents) {
        if (!st || !st.id || !st.name) continue;
        const stIdUpper = st.id.trim().toUpperCase();
        this.deletedStudentIds.delete(stIdUpper);
        this.studentsClearedExplicitly = false;
        const idx = this.state.students.findIndex((s) => s.id.trim().toUpperCase() === stIdUpper);
        if (idx === -1) {
          const normalized = { ...st, id: stIdUpper };
          this.state.students.push(normalized);
          addedOrUpdatedStudents++;
          this.enqueueOfflineItem(
            {
              id: normalized.id,
              type: 'student',
              name: `${normalized.name} ${normalized.surname} (${normalized.id})`,
              data: normalized,
              timestamp: now,
            },
            true
          );
        }
      }

      // 5. Merge settings (preserve boundaries if missing)
      if (incomingSettings) {
        this.state.settings = {
          ...this.state.settings,
          ...incomingSettings,
          gradeBoundaries:
            Array.isArray(incomingSettings.gradeBoundaries) && incomingSettings.gradeBoundaries.length > 0
              ? incomingSettings.gradeBoundaries
              : this.state.settings.gradeBoundaries,
        };
        this.enqueueOfflineItem(
          {
            id: 'config',
            type: 'settings',
            name: 'Institutional Settings',
            data: this.state.settings,
            timestamp: now,
          },
          true
        );
      }

      // 6. Merge marks (non-destructive by ID or composite key; newer timestamp wins if duplicate)
      const markKey = (m: Mark) =>
        `${m.studentId.trim().toUpperCase()}::${m.subjectId}::${m.term}::${m.academicYear}`;

      for (const mk of incomingMarks) {
        if (
          !mk ||
          !mk.studentId ||
          !mk.subjectId ||
          typeof mk.percentage !== 'number' ||
          !Number.isFinite(mk.percentage) ||
          mk.percentage < 0 ||
          mk.percentage > 100
        ) {
          continue;
        }
        this.marksClearedExplicitly = false;
        const normalizedYear =
          !mk.academicYear || mk.academicYear === '2025/2026' ? '2026' : mk.academicYear;
        const g = this.calculateGrade(mk.percentage);
        const normalizedBase: Mark = {
          ...mk,
          academicYear: normalizedYear,
          mark: Math.round(mk.percentage),
          percentage: Math.round(mk.percentage),
          grade: g.grade,
          remark: g.remark,
        };
        const normalizedMark =
          normalizedYear === '2026' && mk.academicYear === '2025/2026'
            ? this.normalizeSingleMarkYearTo2026(normalizedBase)
            : normalizedBase;
        const mkComposite = markKey(normalizedMark);
        const idx = this.state.marks.findIndex(
          (m) => m.id === normalizedMark.id || markKey(m) === mkComposite
        );
        if (idx === -1) {
          this.state.marks.push(normalizedMark);
          addedOrUpdatedMarks++;
          this.enqueueOfflineItem(
            {
              id: normalizedMark.id,
              type: 'mark',
              name: `${normalizedMark.studentName} ${normalizedMark.surname} • ${normalizedMark.subjectName}`,
              data: normalizedMark,
              timestamp: normalizedMark.updatedAt || normalizedMark.createdAt || now,
            },
            true
          );
        } else {
          const existingTime = new Date(
            this.state.marks[idx].updatedAt || this.state.marks[idx].createdAt || 0
          ).getTime();
          const incomingTime = new Date(
            normalizedMark.updatedAt || normalizedMark.createdAt || 0
          ).getTime();
          if (incomingTime > existingTime) {
            this.state.marks[idx] = normalizedMark;
            addedOrUpdatedMarks++;
            this.enqueueOfflineItem(
              {
                id: normalizedMark.id,
                type: 'mark',
                name: `${normalizedMark.studentName} ${normalizedMark.surname} • ${normalizedMark.subjectName}`,
                data: normalizedMark,
                timestamp: normalizedMark.updatedAt || now,
              },
              true
            );
          }
        }
      }

      // Auto-verify any 3+ subject learners
      const promoted = this.promoteThreeSubjectMarksInList(this.state.marks);
      for (const pm of promoted) {
        this.enqueueOfflineItem(
          {
            id: pm.id,
            type: 'mark',
            name: `${pm.studentName} ${pm.surname} • ${pm.subjectName}`,
            data: pm,
            timestamp: pm.updatedAt || now,
          },
          true
        );
      }

      this.updateClassStudentCounts();
      this.saveTombstones();
      this.saveOfflineQueue();
      this.logActivity({
        user: authorName,
        role: 'admin',
        action: 'Backup restored & merged safely',
        details: `Merged ${addedOrUpdatedStudents} learners, ${addedOrUpdatedMarks} marks, ${addedOrUpdatedClasses} classes without erasing existing records`,
      });
      this.saveLocalState();

      if (typeof navigator === 'undefined' || navigator.onLine) {
        this.syncPendingOfflineQueue();
      }

      return {
        success: true,
        summary: `Restored & merged ${addedOrUpdatedStudents} learner(s), ${addedOrUpdatedMarks} mark(s), ${addedOrUpdatedClasses} class(es), ${addedOrUpdatedTeachers} teacher(s), and ${addedOrUpdatedSubjects} subject(s) without removing existing records.`,
      };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Unable to parse backup JSON file.',
      };
    }
  }

  // --- Demo Reset (Preserves all entered marks) ---
  public async resetToDemoData(): Promise<void> {
    const preservedMarks = [...this.state.marks];
    const preservedSmsLogs = [...(this.state.smsLogs || [])];
    this.deletedStudentIds.clear();
    this.deletedClassIds.clear();
    this.studentsClearedExplicitly = false;
    this.saveTombstones();

    this.state = {
      students: initialStudents,
      teachers: initialTeachers,
      classes: initialClasses,
      subjects: initialSubjects,
      marks: preservedMarks,
      settings: initialSettings,
      smsLogs: preservedSmsLogs,
      activityLogs: [
        {
          id: `act-reset-${Date.now()}`,
          user: 'System',
          role: 'admin',
          action: 'Dataset reset to official Lower 6 register',
          details: 'Restored official Lower 6 learners and settings while preserving all entered marks',
          timestamp: new Date().toLocaleString('en-GB', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          }),
        },
      ],
    };
    this.pendingQueue = this.pendingQueue.filter(
      (q) => q.type !== 'student' && q.type !== 'delete-student' && q.type !== 'delete-class'
    );
    this.saveOfflineQueue();
    this.saveLocalState();
    await this.purgeRemoteStudentsCollection();
    await this.seedFirestore();
  }
}

export const dataService = new DataService();
export default dataService;
