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
} from 'firebase/firestore';

const STORAGE_KEY = 'dadaya_portal_db_v6_lowersix_streams';
const OFFLINE_QUEUE_KEY = 'dadaya_offline_enrollment_queue_v1';
const MARKS_BACKUP_KEY = 'dadaya_marks_safety_backup_v1';

export interface OfflineQueueItem {
  id: string;
  type: 'student' | 'mark' | 'class';
  name?: string;
  data: any;
  timestamp: string;
}

interface StorageState {
  students: Student[];
  teachers: Teacher[];
  classes: SchoolClass[];
  subjects: Subject[];
  marks: Mark[];
  settings: SchoolSettings;
  activityLogs: ActivityLog[];
}

class DataService {
  private state: StorageState;
  private listeners: Set<() => void> = new Set();
  private firestoreSynced: boolean = false;
  private pendingQueue: OfflineQueueItem[] = [];
  private inFlightMarks: Map<string, Mark> = new Map();
  private marksClearedExplicitly: boolean = false;
  private isOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private isSyncingQueue: boolean = false;

  constructor() {
    this.state = this.loadState();
    this.pendingQueue = this.loadOfflineQueue();
    this.setupNetworkListeners();
    this.initFirestoreSync();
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
    }
  }

  private loadState(): StorageState {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.students && parsed.classes) {
          // De-duplicate and ensure all required classes exist
          const existingClassIds = new Set((parsed.classes as SchoolClass[]).map((c) => c.id));
          for (const initCls of initialClasses) {
            if (!existingClassIds.has(initCls.id)) {
              parsed.classes.push(initCls);
              existingClassIds.add(initCls.id);
            }
          }

          // Ensure Teacher Gunda exists as official commercial faculty
          const gundaTeacher = initialTeachers.find((t) => t.id === 'tch-gunda') || initialTeachers[0];
          parsed.teachers = (parsed.teachers as Teacher[]).filter(
            (t) => t.id !== 'tch-ahmed' && t.id !== 'tch-moyo' && t.id !== 'tch-sibanda' && t.id !== 'tch-nyathi' && t.id !== 'tch-dlodlo'
          );
          if (!parsed.teachers.some((t: Teacher) => t.id === 'tch-gunda' || t.email.toLowerCase() === 'gunda@gmail.com')) {
            parsed.teachers.unshift(gundaTeacher);
          }

          // Ensure all initial subjects exist and migrate legacy codes to ZIMSEC syllabus codes
          const legacySubjectCodes = new Set([
            'MTH101', 'ENG101', 'PMTH601', 'PHY601', 'CSC601', 'BIO601',
            'CHM601', 'GEO601', 'STA601', 'LIT601', 'FRS601', 'HIS601',
            'SHN601', 'BUS601', 'ACC601',
          ]);
          const initSubById = new Map(initialSubjects.map((s) => [s.id, s]));
          if (!parsed.subjects || parsed.subjects.length === 0) {
            parsed.subjects = initialSubjects;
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

          // Safely ensure required Lower 6 students exist without deleting any existing students or marks
          let addedOrUpdatedAny = false;
          if (!Array.isArray(parsed.marks) || parsed.marks.length === 0) {
            try {
              const backupRaw = localStorage.getItem(MARKS_BACKUP_KEY);
              const backupMarks = backupRaw ? JSON.parse(backupRaw) : [];
              parsed.marks = Array.isArray(backupMarks) ? backupMarks : [];
            } catch {
              parsed.marks = Array.isArray(parsed.marks) ? parsed.marks : [];
            }
          }
          for (const reqId of ['DHS117', 'DHS205', 'DHS218', 'DHS219']) {
            const target = initialStudents.find((s) => s.id === reqId);
            if (
              target &&
              !(parsed.students as Student[]).some(
                (s) => s.id.toUpperCase() === reqId
              )
            ) {
              parsed.students.push(target);
              addedOrUpdatedAny = true;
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
          } else {
            parsed.settings = initialSettings;
          }

          if (Array.isArray(parsed.marks)) {
            parsed.marks = (parsed.marks as Mark[]).map((m) => {
              const g = this.calculateGrade(m.percentage, parsed.settings.gradeBoundaries);
              return { ...m, grade: g.grade, remark: g.remark };
            });
          }

          return parsed;
        }
      }
    } catch {
      // Fallback
    }

    const defaultState: StorageState = {
      students: initialStudents,
      teachers: initialTeachers,
      classes: initialClasses,
      subjects: initialSubjects,
      marks: initialMarks,
      settings: initialSettings,
      activityLogs: initialActivityLogs,
    };
    this.saveLocalState(defaultState);
    return defaultState;
  }

  private saveLocalState(stateToSave?: StorageState) {
    const s = stateToSave || this.state;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
      if (s.marks && s.marks.length > 0) {
        localStorage.setItem(MARKS_BACKUP_KEY, JSON.stringify(s.marks));
      }
    } catch (e) {
      console.warn('LocalStorage save failed:', e);
    }
    this.notify();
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

      // 1. Students Snapshot
      onSnapshot(
        collection(db, 'students'),
        (snapshot) => {
          const pendingStudents = this.pendingQueue
            .filter((q) => q.type === 'student' && q.data)
            .map((q) => q.data as Student);

          if (!snapshot.empty) {
            const pdfById = new Map(initialStudents.map((s) => [s.id.toUpperCase(), s]));
            const remoteStudents: Student[] = [];
            snapshot.forEach((docSnap) => {
              let raw = docSnap.data() as Student;
              if (
                raw?.id?.toUpperCase() === 'DHS117' &&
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
              const pdfMatch = raw?.id ? pdfById.get(raw.id.toUpperCase()) : undefined;
              if (pdfMatch && !raw.password) {
                remoteStudents.push({ ...raw, password: pdfMatch.password });
              } else {
                remoteStudents.push(raw);
              }
            });
            // Preserve any locally queued offline students not yet uploaded
            for (const ps of pendingStudents) {
              const idx = remoteStudents.findIndex((s) => s.id === ps.id);
              if (idx >= 0) remoteStudents[idx] = ps;
              else remoteStudents.unshift(ps);
            }
            this.state.students = remoteStudents;
            this.updateClassStudentCounts();
            this.saveLocalState();
          } else if (!snapshot.metadata.fromCache && !this.firestoreSynced) {
            // Seed baseline school classes/subjects/teachers/settings & register students
            this.seedFirestore();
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
              const localKey = markCompositeKey(existingLocal);
              const idx = merged.findIndex(
                (m) => m.id === existingLocal.id || markCompositeKey(m) === localKey
              );
              if (idx === -1) {
                merged.push(existingLocal);
                if (!remoteIds.has(existingLocal.id) && !remoteKeys.has(localKey)) {
                  missingFromServer.push(existingLocal);
                }
              } else if (!protectedIds.has(existingLocal.id) && !protectedKeys.has(localKey)) {
                const mergedTime = new Date(merged[idx].updatedAt || merged[idx].createdAt || 0).getTime();
                const localTime = new Date(existingLocal.updatedAt || existingLocal.createdAt || 0).getTime();
                if (localTime > mergedTime) {
                  merged[idx] = existingLocal;
                  missingFromServer.push(existingLocal);
                }
              }
            }
          }

          this.state.marks = merged;
          this.saveLocalState();

          // Heal Firestore if server snapshot is missing any locally entered marks
          if (!snapshot.metadata.fromCache && missingFromServer.length > 0) {
            const currentlyOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
            const now = new Date().toISOString();
            for (const mk of missingFromServer) {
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

      // 3. Classes Snapshot
      onSnapshot(
        collection(db, 'classes'),
        (snapshot) => {
          if (!snapshot.empty) {
            const remoteClasses: SchoolClass[] = [];
            const seen = new Set<string>();
            snapshot.forEach((docSnap) => {
              const c = docSnap.data() as SchoolClass;
              if (c && c.id && !seen.has(c.id)) {
                seen.add(c.id);
                remoteClasses.push(c);
              }
            });
            this.state.classes = remoteClasses;
            this.updateClassStudentCounts();
            this.saveLocalState();
          }
        },
        (error) => {
          console.warn('Firestore classes subscription notice:', error.message);
        }
      );

      // 4. Activity Logs Snapshot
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

      // 5. Settings Snapshot (keeps currentTerm / currentAcademicYear / gradeBoundaries synced)
      onSnapshot(
        doc(db, 'settings', 'config'),
        (docSnap) => {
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
    const currentlyOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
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
        if (syncRemote && currentlyOnline) {
          setDoc(doc(db, 'marks', updated.id), updated).catch((err) => {
            console.warn('Firestore mark regrade sync note:', err);
          });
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

    if (!currentlyOnline) {
      // Offline mode: Enqueue student record for automatic background sync when online
      this.enqueueOfflineItem({
        id: newStudent.id,
        type: 'student',
        name: `${newStudent.name} ${newStudent.surname} (${newStudent.id})`,
        data: newStudent,
        timestamp: new Date().toISOString(),
      });
      console.log(`[Offline Mode] Student ${newStudent.id} queued for sync`);
    } else {
      // Online mode: Send to Cloud Firestore with safety queue on failure
      setDoc(doc(db, 'students', newStudent.id), newStudent).catch((err) => {
        console.warn('Firestore write warning, queuing for offline sync:', err);
        this.enqueueOfflineItem({
          id: newStudent.id,
          type: 'student',
          name: `${newStudent.name} ${newStudent.surname} (${newStudent.id})`,
          data: newStudent,
          timestamp: new Date().toISOString(),
        });
      });
    }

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
      return saved ? JSON.parse(saved) : [];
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
          }
          synced++;
        } catch (err) {
          console.warn(`Failed to sync queued item ${item.id}:`, err);
          remaining.push(item);
          failed++;
        }
      }

      // Preserve any new items enqueued while async sync was in-flight
      const processedKeys = new Set(snapshotQueue.map((q) => `${q.type}:${q.id}`));
      const newlyAdded = this.pendingQueue.filter((q) => !processedKeys.has(`${q.type}:${q.id}`));
      this.pendingQueue = [...remaining, ...newlyAdded];
      this.saveOfflineQueue();

      if (synced > 0) {
        this.logActivity({
          user: 'Auto-Sync Service',
          role: 'teacher',
          action:
            syncedMarks > 0
              ? `Offline marks & records synced to Cloud Firestore`
              : `Offline student records synced to Cloud Firestore`,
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

    if (normalizedNewId !== id) {
      this.state.marks.forEach((m) => {
        if (m.studentId === id) {
          m.studentId = normalizedNewId;
          setDoc(doc(db, 'marks', m.id), m).catch((err) => {
            console.warn('Firestore mark studentId update note:', err);
          });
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
      deleteDoc(doc(db, 'students', id)).catch((err) => {
        console.warn('Firestore old ID delete warning:', err);
      });
    }
    setDoc(doc(db, 'students', normalizedNewId), updatedStudent).catch((err) => {
      console.warn('Firestore update warning:', err);
    });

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
      this.state.students = this.state.students.filter((s) => s.id !== id);
      this.updateClassStudentCounts();
      this.logActivity({
        user: authorName,
        role: 'admin',
        action: `Student deleted - ${student.name} ${student.surname}`,
        details: `Record permanently removed from database`,
      });
      this.saveLocalState();
      deleteDoc(doc(db, 'students', id)).catch((err) => {
        console.warn('Firestore delete warning:', err);
      });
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
    this.state.classes.push(newClass);

    // If created by a teacher, automatically assign this class to their assignedClassIds
    if (teacherId) {
      const teacher = this.state.teachers.find((t) => t.id === teacherId);
      if (teacher) {
        if (!teacher.assignedClassIds) teacher.assignedClassIds = [];
        if (!teacher.assignedClassIds.includes(newClass.id)) {
          teacher.assignedClassIds.push(newClass.id);
          setDoc(doc(db, 'teachers', teacher.id), teacher).catch((err) => {
            console.warn('Firestore teacher update note:', err);
          });
        }
      }
    } else if (authorName && authorName !== 'Administrator') {
      const teacher = this.state.teachers.find((t) => t.name === authorName || t.title === authorName);
      if (teacher) {
        if (!teacher.assignedClassIds) teacher.assignedClassIds = [];
        if (!teacher.assignedClassIds.includes(newClass.id)) {
          teacher.assignedClassIds.push(newClass.id);
          setDoc(doc(db, 'teachers', teacher.id), teacher).catch((err) => {
            console.warn('Firestore teacher update note:', err);
          });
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

    setDoc(doc(db, 'classes', newClass.id), newClass).catch((err) => {
      console.warn('Firestore class write note:', err);
    });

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

    // Remove class from state
    this.state.classes = this.state.classes.filter((c) => c.id !== classId);

    // Also remove from all teachers' assignedClassIds
    this.state.teachers.forEach((t) => {
      if (t.assignedClassIds && t.assignedClassIds.includes(classId)) {
        t.assignedClassIds = t.assignedClassIds.filter((cid) => cid !== classId);
        setDoc(doc(db, 'teachers', t.id), t).catch((err) => {
          console.warn('Firestore teacher unassign note:', err);
        });
      }
    });

    // Reassign any students assigned to this deleted class
    this.state.students.forEach((s) => {
      if (s.classId === classId) {
        s.classId = 'unassigned';
        s.className = 'Unassigned';
        setDoc(doc(db, 'students', s.id), s).catch((err) => {
          console.warn('Firestore student reassign note:', err);
        });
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

    deleteDoc(doc(db, 'classes', classId)).catch((err) => {
      console.warn('Firestore class delete note:', err);
    });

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
    const id = subjectData.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    const newSub: Subject = { ...subjectData, id, status: 'Active' };
    this.state.subjects.push(newSub);
    this.logActivity({
      user: authorName,
      role: 'admin',
      action: `Subject added - ${newSub.name} (${newSub.code})`,
      details: `Department: ${newSub.department}`,
    });
    this.saveLocalState();

    setDoc(doc(db, 'subjects', newSub.id), newSub).catch((err) => {
      console.warn('Firestore subject write note:', err);
    });

    return newSub;
  }

  public updateSubject(id: string, updates: Partial<Subject>): boolean {
    const idx = this.state.subjects.findIndex((s) => s.id === id);
    if (idx === -1) return false;
    this.state.subjects[idx] = { ...this.state.subjects[idx], ...updates };
    this.saveLocalState();
    setDoc(doc(db, 'subjects', id), this.state.subjects[idx]).catch((err) => {
      console.warn('Firestore update subject note:', err);
    });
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

    setDoc(doc(db, 'teachers', newTeacher.id), newTeacher).catch((err) => {
      console.warn('Firestore teacher write note:', err);
    });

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

    setDoc(doc(db, 'teachers', id), this.state.teachers[idx]).catch((err) => {
      console.warn('Firestore teacher update note:', err);
    });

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

      const queueItem: OfflineQueueItem = {
        id: targetMark.id,
        type: 'mark',
        name: `${student.name} ${student.surname} • ${subjectName} (${markValue}%)`,
        data: targetMark,
        timestamp: now,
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
            if (this.inFlightMarks.get(targetMark.id)?.updatedAt === now) {
              this.inFlightMarks.delete(targetMark.id);
            }
            this.removeFromOfflineQueue(targetMark.id, 'mark', now);
          })
          .catch((err) => {
            console.warn('Firestore mark sync note, retained in offline queue:', err);
            if (this.inFlightMarks.get(targetMark.id)?.updatedAt === now) {
              this.inFlightMarks.delete(targetMark.id);
            }
          });
      }

      savedCount++;
    }

    if (savedCount > 0) {
      // Automatically synchronize current term to the term of the marks entered recently
      this.state.settings.currentTerm = context.term;
      setDoc(doc(db, 'settings', 'config'), this.state.settings, { merge: true }).catch((err) => {
        console.warn('Firestore settings sync note:', err);
      });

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
    this.state.students = [];
    this.pendingQueue = this.pendingQueue.filter((q) => q.type !== 'student');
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
      } else {
        const hasUnapproved = stMarks.some((m) => m.status !== 'Approved');
        if (hasUnapproved) {
          awaitingApprovalCount++;
        }
        if (stMarks.length >= 3) {
          completedCount++;
        } else {
          pendingCount++;
        }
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

    setDoc(doc(db, 'settings', 'config'), this.state.settings).catch((err) => {
      console.warn('Firestore settings update note:', err);
    });

    return this.state.settings;
  }

  // --- Demo Reset (Preserves all entered marks) ---
  public async resetToDemoData(): Promise<void> {
    const preservedMarks = [...this.state.marks];
    this.state = {
      students: initialStudents,
      teachers: initialTeachers,
      classes: initialClasses,
      subjects: initialSubjects,
      marks: preservedMarks,
      settings: initialSettings,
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
    this.pendingQueue = this.pendingQueue.filter((q) => q.type !== 'student');
    this.saveOfflineQueue();
    this.saveLocalState();
    await this.purgeRemoteStudentsCollection();
    await this.seedFirestore();
  }
}

export const dataService = new DataService();
export default dataService;
