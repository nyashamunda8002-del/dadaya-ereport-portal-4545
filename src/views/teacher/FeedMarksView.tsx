import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import dataService from '../../services/dataService';
import { SchoolClass, Subject, Student, MarkStatus } from '../../types';
import {
  Save,
  CheckCircle2,
  AlertCircle,
  Send,
  WifiOff,
  RefreshCw,
  CloudOff,
} from 'lucide-react';

interface FeedMarksViewProps {
  initialClassId?: string;
  onOpenReportCard?: (studentId: string, term?: string) => void;
}

export const FeedMarksView: React.FC<FeedMarksViewProps> = ({
  initialClassId = 'lower-six-sciences',
  onOpenReportCard,
}) => {
  const { currentTeacher, currentUser } = useAuth();
  const [refreshCount, setRefreshCount] = useState(0);
  const [isOnline, setIsOnline] = useState<boolean>(() => dataService.getIsOnline());
  const [pendingMarkCount, setPendingMarkCount] = useState<number>(() =>
    dataService.getPendingMarkSyncCount()
  );
  const [isSyncingQueue, setIsSyncingQueue] = useState(false);
  const hasManualTermRef = useRef(false);

  useEffect(() => {
    return dataService.subscribe(() => {
      setRefreshCount((c) => c + 1);
      setIsOnline(dataService.getIsOnline());
      setPendingMarkCount(dataService.getPendingMarkSyncCount());
      if (!hasManualTermRef.current) {
        setSelectedTerm(dataService.getMostRecentTerm());
      }
    });
  }, []);

  const handleSyncOfflineMarks = async () => {
    setIsSyncingQueue(true);
    const res = await dataService.syncPendingOfflineQueue();
    setIsSyncingQueue(false);
    if (res.synced > 0) {
      setFeedback({
        type: 'success',
        message: `Synchronized ${res.synced} offline record(s) to Cloud Firestore successfully.`,
      });
    } else if (res.failed > 0) {
      setFeedback({
        type: 'error',
        message: 'Could not reach Cloud Firestore yet. Marks remain safely saved locally on this device.',
      });
    }
  };

  const settings = dataService.getSettings();
  const classes = dataService.getClasses();

  const [selectedClassId, setSelectedClassId] = useState<string>(
    classes.find((c) => c.id === initialClassId)?.id || classes[0]?.id || 'lower-six-sciences'
  );

  useEffect(() => {
    if (classes.length > 0 && !classes.some((c) => c.id === selectedClassId)) {
      setSelectedClassId(classes[0].id);
    }
  }, [classes, selectedClassId]);

  // Subjects strictly filtered by class stream/curriculum
  const availableSubjects = dataService.getSubjectsForClass(selectedClassId);

  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(() => {
    const initSubs = dataService.getSubjectsForClass(initialClassId || 'lower-six-sciences');
    return initSubs[0]?.id || 'physics';
  });

  // Whenever class changes, ensure selected subject belongs to the new class
  useEffect(() => {
    const classSubs = dataService.getSubjectsForClass(selectedClassId);
    if (classSubs.length > 0 && !classSubs.some((s) => s.id === selectedSubjectId)) {
      setSelectedSubjectId(classSubs[0].id);
    }
  }, [selectedClassId]);

  const [selectedTerm, setSelectedTerm] = useState<'Term 1' | 'Term 2' | 'Term 3'>(() =>
    dataService.getMostRecentTerm()
  );

  const [marksDraft, setMarksDraft] = useState<Record<string, { mark: string; status: MarkStatus }>>({});
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | null; message: string }>({
    type: null,
    message: '',
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [autoSaveState, setAutoSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [savedOffline, setSavedOffline] = useState(false);
  const [lastSavedTime, setLastSavedTime] = useState<string | null>(null);
  const debounceTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const activeTypingKeysRef = useRef<Set<string>>(new Set());
  const pendingAutoSavesRef = useRef<
    Map<
      string,
      {
        studentId: string;
        markStr: string;
        classId: string;
        subjectId: string;
        term: 'Term 1' | 'Term 2' | 'Term 3';
      }
    >
  >(new Map());

  const flushAllPendingAutoSaves = React.useCallback(() => {
    Object.values(debounceTimersRef.current).forEach((timer) => clearTimeout(timer));
    debounceTimersRef.current = {};

    if (pendingAutoSavesRef.current.size === 0) return;

    const grouped = new Map<
      string,
      {
        classId: string;
        subjectId: string;
        term: 'Term 1' | 'Term 2' | 'Term 3';
        items: Array<{ studentId: string; mark: number; status: MarkStatus }>;
      }
    >();

    pendingAutoSavesRef.current.forEach((entry, draftKey) => {
      activeTypingKeysRef.current.delete(draftKey);
      const trimmed = entry.markStr.trim();
      if (!/^\d+$/.test(trimmed)) return;
      const num = Number(trimmed);
      if (!Number.isFinite(num) || num < 0 || num > 100) return;

      const groupKey = `${entry.classId}::${entry.subjectId}::${entry.term}`;
      if (!grouped.has(groupKey)) {
        grouped.set(groupKey, {
          classId: entry.classId,
          subjectId: entry.subjectId,
          term: entry.term,
          items: [],
        });
      }
      grouped.get(groupKey)!.items.push({
        studentId: entry.studentId,
        mark: num,
        status: 'Saved',
      });
    });

    pendingAutoSavesRef.current.clear();

    const teacherName = currentTeacher?.title || currentUser?.displayName || 'Mr. Gunda';
    const teacherId = currentTeacher?.id || 'tch-gunda';

    grouped.forEach((group) => {
      if (group.items.length > 0) {
        dataService.saveMarksBatch(group.items, {
          classId: group.classId,
          subjectId: group.subjectId,
          term: group.term,
          academicYear: settings.currentAcademicYear,
          teacherId,
          teacherName,
        });
      }
    });
  }, [currentTeacher, currentUser, settings.currentAcademicYear]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushAllPendingAutoSaves();
      }
    };
    const handleBeforeUnload = () => {
      flushAllPendingAutoSaves();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleBeforeUnload);
    return () => {
      flushAllPendingAutoSaves();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleBeforeUnload);
    };
  }, [flushAllPendingAutoSaves]);

  const classStudents = dataService.getStudents({ classId: selectedClassId, status: 'Active' });

  const classAllMarks = dataService.getMarks({ classId: selectedClassId });
  const classMarkGroups = React.useMemo(() => {
    const map = new Map<
      string,
      { subjectId: string; subjectName: string; term: 'Term 1' | 'Term 2' | 'Term 3'; count: number }
    >();
    classAllMarks.forEach((m) => {
      const key = `${m.subjectId}::${m.term}`;
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, {
          subjectId: m.subjectId,
          subjectName: m.subjectName,
          term: m.term,
          count: 1,
        });
      }
    });
    return Array.from(map.values());
  }, [classAllMarks]);

  useEffect(() => {
    setFeedback({ type: null, message: '' });
  }, [selectedClassId, selectedSubjectId, selectedTerm]);

  useEffect(() => {
    const yearMarks = dataService.getMarks({
      classId: selectedClassId,
      subjectId: selectedSubjectId,
      term: selectedTerm,
      academicYear: settings.currentAcademicYear,
    });
    const existingMarks =
      yearMarks.length > 0
        ? yearMarks
        : dataService.getMarks({
            classId: selectedClassId,
            subjectId: selectedSubjectId,
            term: selectedTerm,
          });

    setMarksDraft((prev) => {
      const draftMap: Record<string, { mark: string; status: MarkStatus }> = {};
      classStudents.forEach((st) => {
        const draftKey = `${selectedClassId}::${selectedSubjectId}::${selectedTerm}::${st.id}`;
        if (activeTypingKeysRef.current.has(draftKey) && prev[st.id]) {
          draftMap[st.id] = prev[st.id];
          return;
        }
        const stIdUpper = st.id.trim().toUpperCase();
        const found = existingMarks.find((m) => m.studentId.trim().toUpperCase() === stIdUpper);
        if (found) {
          draftMap[st.id] = { mark: String(found.percentage), status: found.status };
        } else {
          draftMap[st.id] = { mark: '', status: 'Pending' };
        }
      });
      return draftMap;
    });
  }, [selectedClassId, selectedSubjectId, selectedTerm, refreshCount]);

  const performAutoSave = (
    studentId: string,
    markStr: string,
    targetClassId = selectedClassId,
    targetSubjectId = selectedSubjectId,
    targetTerm = selectedTerm
  ) => {
    const draftKey = `${targetClassId}::${targetSubjectId}::${targetTerm}::${studentId}`;
    activeTypingKeysRef.current.delete(draftKey);
    pendingAutoSavesRef.current.delete(draftKey);

    if (markStr.trim() === '') return;
    if (!/^\d+$/.test(markStr.trim())) {
      setAutoSaveState('idle');
      setFeedback({
        type: 'error',
        message: 'Marks must be entered from 0 to 100 only.',
      });
      return;
    }
    const num = Number(markStr);
    if (!Number.isFinite(num) || num < 0 || num > 100) {
      setAutoSaveState('idle');
      setFeedback({
        type: 'error',
        message: 'Marks must be entered from 0 to 100 only.',
      });
      return;
    }

    setAutoSaveState('saving');

    const teacherName = currentTeacher?.title || currentUser?.displayName || 'Mr. Gunda';
    const teacherId = currentTeacher?.id || 'tch-gunda';

    const result = dataService.saveMarksBatch(
      [
        {
          studentId,
          mark: num,
          status: 'Saved',
        },
      ],
      {
        classId: targetClassId,
        subjectId: targetSubjectId,
        term: targetTerm,
        academicYear: settings.currentAcademicYear,
        teacherId,
        teacherName,
      }
    );

    if (result.success) {
      setAutoSaveState('saved');
      setSavedOffline(result.queuedOffline);
      setLastSavedTime(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
      const persisted = dataService
        .getMarks({
          classId: targetClassId,
          subjectId: targetSubjectId,
          term: targetTerm,
          academicYear: settings.currentAcademicYear,
          studentId,
        })
        .find((m) => m.studentId.trim().toUpperCase() === studentId.trim().toUpperCase());
      const resolvedStatus: MarkStatus = persisted?.status || 'Saved';

      if (
        targetClassId === selectedClassId &&
        targetSubjectId === selectedSubjectId &&
        targetTerm === selectedTerm
      ) {
        setMarksDraft((prev) => ({
          ...prev,
          [studentId]: {
            ...prev[studentId],
            status: resolvedStatus,
          },
        }));
      }
    } else {
      setAutoSaveState('idle');
    }
  };

  const handleMarkChange = (studentId: string, rawVal: string) => {
    const draftKey = `${selectedClassId}::${selectedSubjectId}::${selectedTerm}::${studentId}`;
    const val = rawVal.trim();
    if (val === '') {
      activeTypingKeysRef.current.delete(draftKey);
      pendingAutoSavesRef.current.delete(draftKey);
      if (debounceTimersRef.current[draftKey]) {
        clearTimeout(debounceTimersRef.current[draftKey]);
        delete debounceTimersRef.current[draftKey];
      }
      setFeedback((prev) => (prev.type === 'error' ? { type: null, message: '' } : prev));
      setMarksDraft((prev) => ({
        ...prev,
        [studentId]: {
          ...prev[studentId],
          mark: '',
          status: 'Pending',
        },
      }));
      return;
    }

    if (!/^\d+$/.test(val)) {
      setFeedback({
        type: 'error',
        message: 'Marks must be entered from 0 to 100 only.',
      });
      return;
    }

    const num = Number(val);
    if (!Number.isFinite(num) || num < 0 || num > 100) {
      setFeedback({
        type: 'error',
        message: 'Marks must be entered from 0 to 100 only.',
      });
      return;
    }

    const normalized = String(num);
    activeTypingKeysRef.current.add(draftKey);
    setFeedback((prev) => (prev.type === 'error' ? { type: null, message: '' } : prev));

    setMarksDraft((prev) => ({
      ...prev,
      [studentId]: {
        ...prev[studentId],
        mark: normalized,
        status: prev[studentId]?.status || 'Saved',
      },
    }));

    if (debounceTimersRef.current[draftKey]) {
      clearTimeout(debounceTimersRef.current[draftKey]);
    }

    const snapClassId = selectedClassId;
    const snapSubjectId = selectedSubjectId;
    const snapTerm = selectedTerm;
    pendingAutoSavesRef.current.set(draftKey, {
      studentId,
      markStr: normalized,
      classId: snapClassId,
      subjectId: snapSubjectId,
      term: snapTerm,
    });
    setAutoSaveState('saving');
    debounceTimersRef.current[draftKey] = setTimeout(() => {
      delete debounceTimersRef.current[draftKey];
      performAutoSave(studentId, normalized, snapClassId, snapSubjectId, snapTerm);
    }, 250);
  };

  const handleMarkBlur = (studentId: string) => {
    const draftKey = `${selectedClassId}::${selectedSubjectId}::${selectedTerm}::${studentId}`;
    if (debounceTimersRef.current[draftKey]) {
      clearTimeout(debounceTimersRef.current[draftKey]);
      delete debounceTimersRef.current[draftKey];
    }
    const currentItem = marksDraft[studentId];
    if (currentItem && currentItem.mark !== '') {
      performAutoSave(studentId, currentItem.mark, selectedClassId, selectedSubjectId, selectedTerm);
    } else {
      activeTypingKeysRef.current.delete(draftKey);
      pendingAutoSavesRef.current.delete(draftKey);
    }
  };

  const handleSaveMarks = (targetStatus: MarkStatus = 'Saved') => {
    flushAllPendingAutoSaves();
    setIsSubmitting(true);
    setFeedback({ type: null, message: '' });

    const itemsToSave: Array<{ studentId: string; mark: number; status: MarkStatus }> = [];
    const validationErrors: string[] = [];

    classStudents.forEach((student) => {
      const item = marksDraft[student.id];
      if (item && item.mark.trim() !== '') {
        const num = Number(item.mark);
        if (isNaN(num) || num < 0 || num > 100) {
          validationErrors.push(`${student.name} ${student.surname}: Mark must be between 0 and 100.`);
        } else {
          itemsToSave.push({
            studentId: student.id,
            mark: num,
            status: targetStatus,
          });
        }
      }
    });

    if (validationErrors.length > 0) {
      setIsSubmitting(false);
      setFeedback({
        type: 'error',
        message: validationErrors[0],
      });
      return;
    }

    if (itemsToSave.length === 0) {
      setIsSubmitting(false);
      setFeedback({
        type: 'error',
        message: 'No marks entered to save. Please type student percentages.',
      });
      return;
    }

    const teacherName = currentTeacher?.title || currentUser?.displayName || 'Mr. Gunda';
    const teacherId = currentTeacher?.id || 'tch-gunda';

    const result = dataService.saveMarksBatch(itemsToSave, {
      classId: selectedClassId,
      subjectId: selectedSubjectId,
      term: selectedTerm,
      academicYear: settings.currentAcademicYear,
      teacherId,
      teacherName,
    });

    setIsSubmitting(false);

    if (result.success) {
      const persistedList = dataService.getMarks({
        classId: selectedClassId,
        subjectId: selectedSubjectId,
        term: selectedTerm,
        academicYear: settings.currentAcademicYear,
      });
      const persistedByStudent = new Map(
        persistedList.map((m) => [m.studentId.trim().toUpperCase(), m.status])
      );

      setMarksDraft((prev) => {
        const updated = { ...prev };
        itemsToSave.forEach((saved) => {
          if (updated[saved.studentId]) {
            updated[saved.studentId].status =
              persistedByStudent.get(saved.studentId.trim().toUpperCase()) || targetStatus;
          }
        });
        return updated;
      });

      setFeedback({
        type: 'success',
        message: result.queuedOffline
          ? targetStatus === 'Submitted'
            ? `Saved offline for ${result.savedCount} student(s) (marked for verification). Marks are stored on this device and will auto-sync when online.`
            : `Marks saved locally in Offline Mode for ${result.savedCount} student(s). They will automatically sync to Cloud Firestore when internet reconnects.`
          : targetStatus === 'Submitted'
          ? `Marks successfully submitted to Administration for ${result.savedCount} students.`
          : `Marks saved successfully. Total recorded: ${result.savedCount} students.`,
      });
    } else {
      setFeedback({
        type: 'error',
        message: result.errors[0] || 'Unable to save marks. Please try again.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#082B63] tracking-tight">
            Feed Marks
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Enter and manage student marks for your classes.
          </p>
        </div>

        {/* Live Auto-Save & Offline Sync Status Indicator */}
        <div className="flex flex-wrap items-center gap-2">
          {!isOnline && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-50 text-amber-800 text-xs font-bold border border-amber-200 shadow-2xs">
              <WifiOff className="w-3.5 h-3.5 text-amber-600" />
              Offline Entry Active
            </span>
          )}
          {autoSaveState === 'saving' && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-blue-50 text-[#1557B0] text-xs font-bold animate-pulse border border-blue-200 shadow-2xs">
              <span className="w-2 h-2 rounded-full bg-[#1557B0] animate-ping" />
              Saving automatically...
            </span>
          )}
          {autoSaveState === 'saved' && (
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border shadow-2xs animate-in fade-in ${
                savedOffline || !isOnline
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
              }`}
            >
              {savedOffline || !isOnline ? (
                <CloudOff className="w-3.5 h-3.5 text-amber-600" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              )}
              {savedOffline || !isOnline
                ? `Saved locally (Offline)${lastSavedTime ? ` at ${lastSavedTime}` : ''}`
                : `Marks auto-saved ${lastSavedTime ? `at ${lastSavedTime}` : 'live'}`}
            </span>
          )}
          {autoSaveState === 'idle' && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 text-slate-600 text-xs font-medium border border-slate-200">
              <CheckCircle2 className="w-3.5 h-3.5 text-slate-400" />
              {isOnline ? 'Auto-save active' : 'Offline auto-save ready'}
            </span>
          )}
        </div>
      </div>

      {/* Offline / Pending Sync Banner */}
      {(!isOnline || pendingMarkCount > 0) && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-start sm:items-center gap-2.5">
            <WifiOff className="w-4 h-4 text-amber-700 shrink-0 mt-0.5 sm:mt-0" />
            <div>
              <span className="font-bold block">
                {isOnline
                  ? `${pendingMarkCount} Offline Mark${pendingMarkCount === 1 ? '' : 's'} Ready to Sync`
                  : 'Offline Marks Entry Enabled'}
              </span>
              <span className="text-[11px] text-amber-800">
                {isOnline
                  ? 'You are back online. Click Sync Marks Now or let background sync finish uploading your offline entries.'
                  : `You can keep entering and saving marks without internet. ${
                      pendingMarkCount > 0
                        ? `${pendingMarkCount} mark record${pendingMarkCount === 1 ? '' : 's'} queued on this device`
                        : 'Marks are saved locally'
                    } and will automatically upload to Cloud Firestore when connected.`}
              </span>
            </div>
          </div>

          {isOnline && pendingMarkCount > 0 && (
            <button
              type="button"
              onClick={handleSyncOfflineMarks}
              disabled={isSyncingQueue}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-amber-800 hover:bg-amber-900 text-white rounded-xl text-xs font-bold transition-colors shrink-0 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncingQueue ? 'animate-spin' : ''}`} />
              <span>{isSyncingQueue ? 'Syncing...' : 'Sync Marks Now'}</span>
            </button>
          )}
        </div>
      )}

      {/* Filter Dropdowns */}
      <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
              Class
            </label>
            <select
              value={selectedClassId}
              onChange={(e) => {
                flushAllPendingAutoSaves();
                setSelectedClassId(e.target.value);
              }}
              className="w-full px-3 py-2 text-xs sm:text-sm font-semibold rounded-xl border border-slate-200 bg-white text-slate-900 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
            >
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.name} ({cls.formLevel})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
              Subject ({availableSubjects.length} for this stream)
            </label>
            <select
              value={selectedSubjectId}
              onChange={(e) => {
                flushAllPendingAutoSaves();
                setSelectedSubjectId(e.target.value);
              }}
              className="w-full px-3 py-2 text-xs sm:text-sm font-semibold rounded-xl border border-slate-200 bg-white text-slate-900 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
            >
              {availableSubjects.map((sub) => {
                const countInTerm = classAllMarks.filter(
                  (m) => m.subjectId === sub.id && m.term === selectedTerm
                ).length;
                return (
                  <option key={sub.id} value={sub.id}>
                    {sub.name} ({sub.code}){countInTerm > 0 ? ` — ${countInTerm} entered` : ''}
                  </option>
                );
              })}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
              Term
            </label>
            <select
              value={selectedTerm}
              onChange={(e) => {
                flushAllPendingAutoSaves();
                hasManualTermRef.current = true;
                setSelectedTerm(e.target.value as any);
              }}
              className="w-full px-3 py-2 text-xs sm:text-sm font-semibold rounded-xl border border-slate-200 bg-white text-slate-900 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
            >
              <option value="Term 1">Term 1</option>
              <option value="Term 2">Term 2</option>
              <option value="Term 3">Term 3</option>
            </select>
          </div>
        </div>

        {classMarkGroups.length > 0 && (
          <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold text-slate-600">Entered Marks in Class:</span>
            {classMarkGroups.map((group) => {
              const isActive =
                group.subjectId === selectedSubjectId && group.term === selectedTerm;
              return (
                <button
                  key={`${group.subjectId}-${group.term}`}
                  type="button"
                  onClick={() => {
                    flushAllPendingAutoSaves();
                    hasManualTermRef.current = true;
                    setSelectedSubjectId(group.subjectId);
                    setSelectedTerm(group.term);
                  }}
                  className={`px-2.5 py-1 rounded-lg font-semibold transition-colors cursor-pointer border ${
                    isActive
                      ? 'bg-[#1557B0] text-white border-[#1557B0]'
                      : 'bg-blue-50 hover:bg-blue-100 text-[#082B63] border-blue-200'
                  }`}
                >
                  {group.subjectName} · {group.term} ({group.count})
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Feedback Banner */}
      {feedback.message && (
        <div
          className={`p-3.5 rounded-xl border text-xs sm:text-sm flex items-center justify-between gap-3 animate-in fade-in ${
            feedback.type === 'success'
              ? 'bg-blue-50 border-blue-200 text-blue-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-[#1557B0] shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 text-red-600 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            onClick={() => setFeedback({ type: null, message: '' })}
            className="text-xs font-semibold hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Student Marks Table - Authentic Academic Ledger */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        {/* Mobile Student Marks Entry Cards */}
        <div className="sm:hidden divide-y divide-slate-100">
          {classStudents.length > 0 ? (
            classStudents.map((st, index) => {
              const draft = marksDraft[st.id] || { mark: '', status: 'Pending' };

              return (
                <div key={st.id} className="p-3.5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-mono text-slate-400 font-bold">
                          #{index + 1}
                        </span>
                        <h4 className="font-bold text-sm text-[#082B63]">
                          {st.name} {st.surname}
                        </h4>
                      </div>
                      <span className="font-mono text-xs font-bold text-[#1557B0] mt-0.5 block">
                        {st.id}
                      </span>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-mono font-medium px-2 py-0.5 rounded-full ${
                        draft.status === 'Approved'
                          ? 'bg-emerald-50 text-emerald-700'
                          : draft.status === 'Submitted'
                          ? 'bg-blue-50 text-blue-700'
                          : draft.status === 'Saved'
                          ? 'bg-purple-50 text-purple-700'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          draft.status === 'Approved'
                            ? 'bg-emerald-600'
                            : draft.status === 'Submitted'
                            ? 'bg-blue-600'
                            : draft.status === 'Saved'
                            ? 'bg-purple-600'
                            : 'bg-slate-400'
                        }`}
                      />
                      {draft.status === 'Approved' ? 'Ready & Verified' : draft.status}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-1">
                    <div className="flex items-center gap-2">
                      <label className="text-xs font-bold text-slate-600">
                        Mark:
                      </label>
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={3}
                          value={draft.mark}
                          onChange={(e) => handleMarkChange(st.id, e.target.value)}
                          onBlur={() => handleMarkBlur(st.id)}
                          placeholder="0–100"
                          className="w-20 px-2.5 py-2 text-center text-sm font-bold font-mono text-[#082B63] border border-slate-300 rounded-xl focus:border-[#1557B0] focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden tabular-nums bg-white min-h-[40px]"
                        />
                        <span className="text-slate-500 font-mono text-xs font-bold">%</span>
                      </div>
                    </div>

                    {onOpenReportCard && (
                      <button
                        type="button"
                        onClick={() => onOpenReportCard(st.id, selectedTerm)}
                        className="px-3 py-2 text-xs font-bold text-[#1557B0] bg-blue-50 hover:bg-blue-100 rounded-xl transition-colors cursor-pointer min-h-[40px] flex items-center gap-1"
                      >
                        Report Card
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          ) : (
            <div className="p-8 text-center text-slate-400 text-xs italic">
              No candidates currently registered in this stream.
            </div>
          )}
        </div>

        {/* Desktop & Tablet Tabular Marks Ledger */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[#082B63] uppercase text-[11px] font-bold tracking-wider">
                <th className="py-3 px-3 w-10 text-center">#</th>
                <th className="py-3 px-3">Candidate Name</th>
                <th className="py-3 px-3">Surname</th>
                <th className="py-3 px-3">Candidate ID</th>
                <th className="py-3 px-3 w-44">Mark % (0–100 only)</th>
                <th className="py-3 px-3 w-28 text-center">Status</th>
                <th className="py-3 px-3 w-24 text-center">Record</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {classStudents.length > 0 ? (
                classStudents.map((st, index) => {
                  const draft = marksDraft[st.id] || { mark: '', status: 'Pending' };

                  return (
                    <tr key={st.id} className="hover:bg-blue-50/40 transition-colors">
                      <td className="py-2.5 px-3 text-center text-slate-400 font-mono tabular-nums">
                        {index + 1}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-[#082B63]">{st.name}</td>
                      <td className="py-2.5 px-3 text-slate-700">{st.surname}</td>
                      <td className="py-2.5 px-3 font-mono font-medium text-[#1557B0]">
                        {st.id}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5 w-32">
                          <input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            maxLength={3}
                            aria-label={`Mark for ${st.name} ${st.surname} from 0 to 100`}
                            value={draft.mark}
                            onChange={(e) => handleMarkChange(st.id, e.target.value)}
                            onBlur={() => handleMarkBlur(st.id)}
                            placeholder="0–100"
                            className="w-16 px-2 py-1 text-center font-bold font-mono text-[#082B63] border border-slate-300 rounded-lg focus:border-[#1557B0] focus:ring-1 focus:ring-[#1557B0] focus:outline-hidden tabular-nums"
                          />
                          <span className="text-slate-500 font-mono text-xs">%</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-mono font-medium ${
                            draft.status === 'Approved'
                              ? 'text-emerald-700'
                              : draft.status === 'Submitted'
                              ? 'text-blue-700'
                              : draft.status === 'Saved'
                              ? 'text-purple-700'
                              : 'text-slate-400'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              draft.status === 'Approved'
                                ? 'bg-emerald-600'
                                : draft.status === 'Submitted'
                                ? 'bg-blue-600'
                                : draft.status === 'Saved'
                                ? 'bg-purple-600'
                                : 'bg-slate-300'
                            }`}
                          />
                          {draft.status === 'Approved' ? 'Ready & Verified' : draft.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => onOpenReportCard && onOpenReportCard(st.id, selectedTerm)}
                          className="px-2.5 py-1 text-xs font-semibold text-[#1557B0] hover:text-[#082B63] hover:underline cursor-pointer"
                          title="View Student Report Card"
                        >
                          Report
                        </button>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400 font-sans italic">
                    No candidates currently registered in this stream.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Footer Bar */}
        <div className="p-3.5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 text-xs">
          <div className="text-slate-500 font-medium text-center sm:text-left">
            Total Enrolled: <span className="font-bold text-[#082B63] font-mono">{classStudents.length}</span> candidates
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <button
              type="button"
              disabled={isSubmitting || classStudents.length === 0}
              onClick={() => handleSaveMarks('Submitted')}
              className="px-3.5 py-2.5 sm:py-1.5 border border-slate-300 hover:border-[#1557B0] hover:bg-white text-[#082B63] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer shadow-2xs min-h-[44px] sm:min-h-0"
            >
              <Send className="w-3.5 h-3.5 text-[#1557B0]" />
              <span>Submit for Verification</span>
            </button>

            <button
              type="button"
              disabled={isSubmitting || classStudents.length === 0}
              onClick={() => handleSaveMarks('Saved')}
              className="px-4 py-2.5 sm:py-1.5 bg-[#1557B0] hover:bg-[#082B63] text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer shadow-xs min-h-[44px] sm:min-h-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSubmitting ? 'Recording...' : 'Save Draft'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default FeedMarksView;
