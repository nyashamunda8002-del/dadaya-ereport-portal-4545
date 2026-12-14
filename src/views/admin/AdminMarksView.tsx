import React, { useState, useEffect } from 'react';
import dataService from '../../services/dataService';
import { Mark, MarkStatus } from '../../types';
import {
  Search,
  CheckCircle2,
  Edit2,
  Check,
  X,
  Trash2,
  AlertTriangle,
  WifiOff,
  RefreshCw,
} from 'lucide-react';

export const AdminMarksView: React.FC = () => {
  const classes = dataService.getClasses();
  const subjects = dataService.getSubjects();

  const [selectedClass, setSelectedClass] = useState('all');
  const [selectedSubject, setSelectedSubject] = useState('all');

  const availableSubjects = selectedClass === 'all'
    ? dataService.getSubjects()
    : dataService.getSubjectsForClass(selectedClass);

  useEffect(() => {
    if (selectedSubject !== 'all' && !availableSubjects.some((s) => s.id === selectedSubject)) {
      setSelectedSubject('all');
    }
  }, [selectedClass, availableSubjects, selectedSubject]);

  const [selectedTerm, setSelectedTerm] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');

  const [editingMark, setEditingMark] = useState<Mark | null>(null);
  const [editValue, setEditValue] = useState<string>('');
  const [notification, setNotification] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [isClearModalOpen, setIsClearModalOpen] = useState(false);
  const [clearConfirmText, setClearConfirmText] = useState('');
  const [isClearing, setIsClearing] = useState(false);
  const [, setRefreshCount] = useState(0);
  const [isOnline, setIsOnline] = useState<boolean>(() => dataService.getIsOnline());
  const [pendingMarkCount, setPendingMarkCount] = useState<number>(() =>
    dataService.getPendingMarkSyncCount()
  );
  const [isSyncingQueue, setIsSyncingQueue] = useState(false);

  useEffect(() => {
    return dataService.subscribe(() => {
      setRefreshCount((c) => c + 1);
      setIsOnline(dataService.getIsOnline());
      setPendingMarkCount(dataService.getPendingMarkSyncCount());
    });
  }, []);

  const handleSyncOfflineMarks = async () => {
    setIsSyncingQueue(true);
    const res = await dataService.syncPendingOfflineQueue();
    setIsSyncingQueue(false);
    if (res.synced > 0) {
      setNotification({
        type: 'success',
        message: `Synchronized ${res.synced} offline mark/record item(s) to Cloud Firestore.`,
      });
    } else if (res.failed > 0) {
      setNotification({
        type: 'error',
        message: 'Could not reach Cloud Firestore yet. Marks remain safely stored locally.',
      });
    }
    setTimeout(() => setNotification(null), 4000);
  };

  const marks = dataService.getMarks({
    classId: selectedClass,
    subjectId: selectedSubject,
    term: selectedTerm,
  }).filter((m) => {
    if (selectedStatus !== 'all' && m.status !== selectedStatus) return false;
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      return (
        m.studentName.toLowerCase().includes(q) ||
        m.surname.toLowerCase().includes(q) ||
        m.studentId.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleApprove = (markId: string) => {
    dataService.updateMarkStatus(markId, 'Approved', 'Administrator');
    setNotification({ type: 'success', message: 'Mark approved and verified.' });
    setTimeout(() => setNotification(null), 3000);
  };

  const handleBatchApproveAll = () => {
    marks.forEach((m) => {
      if (m.status !== 'Approved') {
        dataService.updateMarkStatus(m.id, 'Approved', 'Administrator');
      }
    });
    setNotification({ type: 'success', message: `All ${marks.length} filtered marks approved successfully.` });
    setTimeout(() => setNotification(null), 3500);
  };

  const handleClearAllMarks = async () => {
    if (clearConfirmText.trim().toUpperCase() !== 'CLEAR') return;
    setIsClearing(true);
    const { deletedCount } = await dataService.clearAllMarks('Administrator');
    setIsClearing(false);
    setIsClearModalOpen(false);
    setClearConfirmText('');
    setEditingMark(null);
    setNotification({
      type: 'success',
      message: `Cleared all entered marks (${deletedCount} record${deletedCount === 1 ? '' : 's'} removed).`,
    });
    setTimeout(() => setNotification(null), 4000);
  };

  const handleStartEdit = (m: Mark) => {
    setEditingMark(m);
    setEditValue(String(m.percentage));
  };

  const handleEditValueChange = (rawVal: string) => {
    const val = rawVal.trim();
    if (val === '') {
      setEditValue('');
      return;
    }
    if (!/^\d+$/.test(val)) {
      setNotification({ type: 'error', message: 'Marks must be entered from 0 to 100 only.' });
      return;
    }
    const num = Number(val);
    if (!Number.isFinite(num) || num < 0 || num > 100) {
      setNotification({ type: 'error', message: 'Marks must be entered from 0 to 100 only.' });
      return;
    }
    setEditValue(String(num));
  };

  const handleSaveEdit = () => {
    if (!editingMark) return;
    const trimmed = editValue.trim();
    if (trimmed === '' || !/^\d+$/.test(trimmed)) {
      setNotification({ type: 'error', message: 'Marks must be entered from 0 to 100 only.' });
      setTimeout(() => setNotification(null), 3500);
      return;
    }
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0 || num > 100) {
      setNotification({ type: 'error', message: 'Marks must be entered from 0 to 100 only.' });
      setTimeout(() => setNotification(null), 3500);
      return;
    }

    const res = dataService.saveMarksBatch(
      [{ studentId: editingMark.studentId, mark: Math.round(num), status: 'Approved' }],
      {
        classId: editingMark.classId,
        subjectId: editingMark.subjectId,
        term: editingMark.term,
        academicYear: editingMark.academicYear,
        teacherId: editingMark.teacherId,
        teacherName: editingMark.teacherName,
      }
    );

    setEditingMark(null);
    setNotification({
      type: 'success',
      message: res.queuedOffline
        ? 'Mark corrected and approved locally (Offline Mode). Will auto-sync when online.'
        : 'Mark corrected, persisted, and approved.',
    });
    setTimeout(() => setNotification(null), 3500);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#082B63] tracking-tight">
            Marks Audit & Approval
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Centrally verify, edit, and approve teacher marks before report card publication.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => {
              setClearConfirmText('');
              setIsClearModalOpen(true);
            }}
            disabled={dataService.getMarks().length === 0}
            className="flex items-center gap-2 px-4 py-2.5 bg-rose-50 hover:bg-rose-100 disabled:opacity-50 text-rose-700 border border-rose-200 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer disabled:cursor-not-allowed"
          >
            <Trash2 className="w-4 h-4" />
            <span>Clear All Marks</span>
          </button>
          <button
            type="button"
            onClick={handleBatchApproveAll}
            className="flex items-center gap-2 px-4 py-2.5 bg-[#1557B0] hover:bg-[#082B63] text-white rounded-xl text-xs sm:text-sm font-bold shadow-md transition-all active:scale-[0.99] cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Batch Approve Filtered Marks</span>
          </button>
        </div>
      </div>

      {(!isOnline || pendingMarkCount > 0) && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-start sm:items-center gap-2.5">
            <WifiOff className="w-4 h-4 text-amber-700 shrink-0 mt-0.5 sm:mt-0" />
            <div>
              <span className="font-bold block">
                {isOnline
                  ? `${pendingMarkCount} Offline Mark${pendingMarkCount === 1 ? '' : 's'} Pending Cloud Sync`
                  : 'Offline Mode Active — Local Marks Ledger'}
              </span>
              <span className="text-[11px] text-amber-800">
                {isOnline
                  ? 'Marks edited or entered offline are ready to upload to Cloud Firestore.'
                  : 'Mark edits and approvals are saved locally and queued for automatic sync when internet reconnects.'}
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

      {notification && (
        <div
          className={`p-3 border text-xs sm:text-sm rounded-xl flex items-center gap-2 shadow-xs ${
            notification.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-blue-50 border-blue-200 text-[#082B63]'
          }`}
        >
          {notification.type === 'error' ? (
            <AlertTriangle className="w-4 h-4 text-rose-600" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-[#1557B0]" />
          )}
          <span className="font-medium">{notification.message}</span>
        </div>
      )}

      {/* Filters Bar */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div>
          <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Class</label>
          <select
            value={selectedClass}
            onChange={(e) => setSelectedClass(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
          >
            <option value="all">All Classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Subject</label>
          <select
            value={selectedSubject}
            onChange={(e) => setSelectedSubject(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
          >
            <option value="all">All Subjects</option>
            {availableSubjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Term</label>
          <select
            value={selectedTerm}
            onChange={(e) => setSelectedTerm(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
          >
            <option value="all">All Terms</option>
            <option value="Term 1">Term 1</option>
            <option value="Term 2">Term 2</option>
            <option value="Term 3">Term 3</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Status</label>
          <select
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
          >
            <option value="all">All Statuses</option>
            <option value="Saved">Saved</option>
            <option value="Submitted">Submitted</option>
            <option value="Approved">Approved / Verified</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Search</label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              placeholder="Candidate..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-slate-200 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
            />
          </div>
        </div>
      </div>

      {/* Marks Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-[#082B63] font-bold text-xs">
                <th className="py-3 px-4 w-12 text-center">#</th>
                <th className="py-3 px-4">Candidate</th>
                <th className="py-3 px-4">Candidate ID</th>
                <th className="py-3 px-4">Curriculum Subject</th>
                <th className="py-3 px-4 text-center">Term</th>
                <th className="py-3 px-4 text-center">Score (%)</th>
                <th className="py-3 px-4 text-center">Grade</th>
                <th className="py-3 px-4">Instructor</th>
                <th className="py-3 px-4 text-center">Audit Status</th>
                <th className="py-3 px-4 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono">
              {marks.length > 0 ? (
                marks.map((m, idx) => (
                  <tr key={m.id} className="hover:bg-blue-50/30 transition-colors">
                    <td className="py-2.5 px-4 text-center text-slate-400 tabular-nums">{idx + 1}</td>
                    <td className="py-2.5 px-4 font-sans font-semibold text-slate-900">
                      {m.studentName} {m.surname}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-bold text-[#082B63]">{m.studentId}</td>
                    <td className="py-2.5 px-4 font-sans text-slate-700">{m.subjectName}</td>
                    <td className="py-2.5 px-4 text-center font-sans text-xs font-semibold text-slate-600">
                      {m.term}
                    </td>
                    <td className="py-2.5 px-4 text-center font-bold text-slate-900 tabular-nums">
                      {editingMark?.id === m.id ? (
                        <input
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={3}
                          placeholder="0–100"
                          aria-label="Edit mark from 0 to 100"
                          value={editValue}
                          onChange={(e) => handleEditValueChange(e.target.value)}
                          className="w-16 px-1.5 py-0.5 text-center border-2 border-[#1557B0] rounded-md font-bold focus:outline-hidden"
                        />
                      ) : (
                        `${m.percentage}%`
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-center font-bold">{m.grade}</td>
                    <td className="py-2.5 px-4 font-sans text-slate-500 text-xs">{m.teacherName}</td>
                    <td className="py-2.5 px-4 text-center">
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-mono ${
                          m.status === 'Approved'
                            ? 'text-emerald-700 font-semibold'
                            : m.status === 'Submitted'
                            ? 'text-blue-700 font-medium'
                            : 'text-amber-700'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            m.status === 'Approved'
                              ? 'bg-emerald-500'
                              : m.status === 'Submitted'
                              ? 'bg-[#1557B0]'
                              : 'bg-amber-500'
                          }`}
                        />
                        {m.status === 'Approved' ? 'Approved • Verified' : m.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        {editingMark?.id === m.id ? (
                          <>
                            <button
                              type="button"
                              onClick={handleSaveEdit}
                              className="p-1 bg-[#1557B0] text-white rounded hover:bg-[#082B63] cursor-pointer"
                              title="Save correction"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingMark(null)}
                              className="p-1 bg-slate-200 text-slate-700 rounded hover:bg-slate-300 cursor-pointer"
                              title="Cancel"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleStartEdit(m)}
                              className="p-1.5 text-slate-400 hover:text-[#1557B0] hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                              title="Edit/Correct Mark"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            {m.status !== 'Approved' && (
                              <button
                                type="button"
                                onClick={() => handleApprove(m.id)}
                                className="px-2 py-1 bg-blue-50 text-[#1557B0] hover:bg-blue-100 rounded-lg font-bold text-xs border border-blue-200 transition-colors cursor-pointer"
                                title="Approve Mark"
                              >
                                Approve
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-slate-400 italic">
                    No marks records found for this filter criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Clear All Marks Confirmation Modal */}
      {isClearModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-extrabold text-[#082B63]">Clear All Entered Marks?</h3>
                <p className="text-xs text-slate-500">This action affects all classes, subjects, and terms.</p>
              </div>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              This will permanently remove all <span className="font-bold text-slate-900">{dataService.getMarks().length}</span> entered mark record(s) from both local storage and Cloud Firestore. Student profiles and classes will remain intact.
            </p>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                Type CLEAR to confirm
              </label>
              <input
                type="text"
                value={clearConfirmText}
                onChange={(e) => setClearConfirmText(e.target.value)}
                placeholder="Type CLEAR"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:ring-2 focus:ring-rose-500 focus:outline-hidden font-mono"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isClearing}
                onClick={() => {
                  setClearConfirmText('');
                  setIsClearModalOpen(false);
                }}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isClearing || clearConfirmText.trim().toUpperCase() !== 'CLEAR'}
                onClick={handleClearAllMarks}
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-xl cursor-pointer disabled:cursor-not-allowed"
              >
                {isClearing ? 'Clearing Marks...' : 'Yes, Clear All Marks'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminMarksView;
