import React, { useState, useEffect, useRef } from 'react';
import dataService from '../../services/dataService';
import { getFirebaseStatus, initFirebase } from '../../services/firebase';
import { SchoolSettings, GradeBoundary } from '../../types';
import {
  Save,
  CheckCircle2,
  Database,
  RotateCcw,
  Sliders,
  Building,
  ShieldCheck,
  Wifi,
  WifiOff,
  RefreshCw,
  HardDrive,
  Download,
  Upload,
  MessageSquare,
} from 'lucide-react';
import smsService, { SmsGatewayStatus } from '../../services/smsService';

export const AdminSettingsView: React.FC = () => {
  const [settings, setSettings] = useState<SchoolSettings>(dataService.getSettings());
  const [firebaseStatus, setFirebaseStatus] = useState(getFirebaseStatus());
  const [notification, setNotification] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() => dataService.getIsOnline());
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(() => dataService.getPendingSyncCount());
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [isResetModalOpen, setIsResetModalOpen] = useState<boolean>(false);
  const [resetConfirmText, setResetConfirmText] = useState<string>('');
  const [smsStatus, setSmsStatus] = useState<SmsGatewayStatus | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const hasUnsavedEditsRef = useRef(false);

  useEffect(() => {
    smsService.getSmsGatewayStatus().then(setSmsStatus);
    return dataService.subscribe(() => {
      setIsOnline(dataService.getIsOnline());
      setPendingSyncCount(dataService.getPendingSyncCount());
      if (!hasUnsavedEditsRef.current) {
        setSettings(dataService.getSettings());
      }
    });
  }, []);

  const handleSyncQueue = async () => {
    setIsSyncing(true);
    const res = await dataService.syncPendingOfflineQueue();
    setIsSyncing(false);
    if (res.synced > 0) {
      setNotification(`Successfully synchronized ${res.synced} offline record(s) to Cloud Firestore!`);
    } else if (res.failed > 0) {
      setNotification(`Sync failed for ${res.failed} record(s). Check your internet connection.`);
    } else {
      setNotification('All offline records are already synchronized with Cloud Firestore.');
    }
    setTimeout(() => setNotification(null), 4000);
  };

  const [fbConfig, setFbConfig] = useState({
    apiKey: '',
    projectId: firebaseStatus.projectId || 'distributed-rig-z9v0l',
    authDomain: '',
  });

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    hasUnsavedEditsRef.current = false;
    dataService.updateSettings(settings);
    setNotification('School settings and grading scale updated and saved.');
    setTimeout(() => setNotification(null), 3000);
  };

  const handleBoundaryChange = (index: number, field: keyof GradeBoundary, val: any) => {
    hasUnsavedEditsRef.current = true;
    const updated = [...settings.gradeBoundaries];
    updated[index] = { ...updated[index], [field]: val };
    setSettings({ ...settings, gradeBoundaries: updated });
  };

  const handleTestFirebase = () => {
    const res = initFirebase({
      apiKey: fbConfig.apiKey || 'demo-api-key',
      projectId: fbConfig.projectId,
      authDomain: fbConfig.authDomain || `${fbConfig.projectId}.firebaseapp.com`,
    });
    setNotification(res.message);
    setFirebaseStatus(getFirebaseStatus());
    setTimeout(() => setNotification(null), 4000);
  };

  const handleResetDemo = () => {
    setResetConfirmText('');
    setIsResetModalOpen(true);
  };

  const confirmResetDemo = async () => {
    if (resetConfirmText.trim().toUpperCase() !== 'RESET') return;
    await dataService.resetToDemoData();
    setSettings(dataService.getSettings());
    setResetConfirmText('');
    setIsResetModalOpen(false);
    setNotification('Institutional baseline restored while preserving all entered marks.');
    setTimeout(() => setNotification(null), 4000);
  };

  const handleExportBackup = () => {
    const json = dataService.exportFullBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateTag = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `dadaya-portal-backup-${dateTag}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setNotification('Full database backup (.json) downloaded safely.');
    setTimeout(() => setNotification(null), 4000);
  };

  const handleBackupFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const result = dataService.importBackupMerge(text, 'Administrator');
      if (result.success) {
        setSettings(dataService.getSettings());
        setNotification(result.summary || 'Backup merged safely with zero data removed.');
      } else {
        setNotification(result.error || 'Could not restore backup file.');
      }
    } catch {
      setNotification('Unable to read the selected backup file.');
    }
    setTimeout(() => setNotification(null), 6000);
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#082B63] tracking-tight">
            Institutional Settings & Database
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Configure school metadata, academic terms, grading scales, and Firebase connectivity.
          </p>
        </div>
        <button
          type="button"
          onClick={handleResetDemo}
          className="flex items-center gap-2 px-4 py-2 border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 rounded-xl text-xs font-bold transition-colors self-start sm:self-auto cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset Demo Dataset</span>
        </button>
      </div>

      {notification && (
        <div className="p-3.5 bg-blue-50 border border-blue-200 text-[#082B63] text-xs sm:text-sm rounded-xl flex items-center gap-2 shadow-xs">
          <CheckCircle2 className="w-4 h-4 text-[#1557B0]" />
          <span className="font-medium">{notification}</span>
        </div>
      )}

      {/* Form: General School Information */}
      <form onSubmit={handleSaveSettings} className="space-y-6">
        <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs space-y-4">
          <h2 className="text-sm font-bold text-[#082B63] uppercase tracking-wider flex items-center gap-2">
            <Building className="w-4 h-4 text-[#1557B0]" />
            <span>School Identification</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs sm:text-sm">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">School Name</label>
              <input
                type="text"
                required
                value={settings.schoolName}
                onChange={(e) => setSettings({ ...settings, schoolName: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Motto</label>
              <input
                type="text"
                required
                value={settings.motto}
                onChange={(e) => setSettings({ ...settings, motto: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 uppercase font-semibold focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Campus Location</label>
              <input
                type="text"
                value={settings.address}
                onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Current Active Term</label>
              <select
                value={settings.currentTerm}
                onChange={(e) => setSettings({ ...settings, currentTerm: e.target.value as any })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              >
                <option value="Term 1">Term 1</option>
                <option value="Term 2">Term 2</option>
                <option value="Term 3">Term 3</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Current Academic Year</label>
              <input
                type="text"
                value={settings.currentAcademicYear}
                onChange={(e) => setSettings({ ...settings, currentAcademicYear: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                SMS Sender Label (Prefix)
              </label>
              <input
                type="text"
                maxLength={32}
                value={settings.smsSettings?.senderLabel ?? 'Dadaya High'}
                onChange={(e) => {
                  hasUnsavedEditsRef.current = true;
                  setSettings({
                    ...settings,
                    smsSettings: {
                      senderLabel: e.target.value,
                      includeSchoolSignature: settings.smsSettings?.includeSchoolSignature ?? true,
                      autoIncludePortalReminder:
                        settings.smsSettings?.autoIncludePortalReminder ?? true,
                    },
                  });
                }}
                placeholder="Dadaya High"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.smsSettings?.autoIncludePortalReminder ?? true}
                  onChange={(e) => {
                    hasUnsavedEditsRef.current = true;
                    setSettings({
                      ...settings,
                      smsSettings: {
                        senderLabel: settings.smsSettings?.senderLabel ?? 'InboxIQ',
                        includeSchoolSignature: settings.smsSettings?.includeSchoolSignature ?? true,
                        autoIncludePortalReminder: e.target.checked,
                        autoNotifyOnPublish: settings.smsSettings?.autoNotifyOnPublish ?? true,
                      },
                    });
                  }}
                  className="rounded border-slate-300 text-[#1557B0] focus:ring-[#1557B0]"
                />
                <span>Append E-Report Portal link reminder in result SMS</span>
              </label>

              <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.smsSettings?.autoNotifyOnPublish ?? true}
                  onChange={(e) => {
                    hasUnsavedEditsRef.current = true;
                    setSettings({
                      ...settings,
                      smsSettings: {
                        senderLabel: settings.smsSettings?.senderLabel ?? 'InboxIQ',
                        includeSchoolSignature: settings.smsSettings?.includeSchoolSignature ?? true,
                        autoIncludePortalReminder:
                          settings.smsSettings?.autoIncludePortalReminder ?? true,
                        autoNotifyOnPublish: e.target.checked,
                      },
                    });
                  }}
                  className="rounded border-slate-300 text-[#1557B0] focus:ring-[#1557B0]"
                />
                <span>Auto-send InboxIQ SMS when report cards are published</span>
              </label>
            </div>

            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200">
              <MessageSquare className="w-3.5 h-3.5 text-[#1557B0]" />
              <span className="font-semibold text-slate-700">
                SMS Gateway:{' '}
                <span className="font-mono uppercase">{smsStatus?.provider || 'inboxiq'}</span>{' '}
                (Sender: <span className="font-mono">{smsStatus?.senderId || 'InboxIQ'}</span> •{' '}
                {smsStatus?.mode === 'live' ? 'Live' : 'Awaiting Auth / Sandbox'})
              </span>
            </div>
          </div>
        </div>

        {/* Grade Boundaries Config */}
        <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs space-y-4">
          <h2 className="text-sm font-bold text-[#082B63] uppercase tracking-wider flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#1557B0]" />
            <span>Grading Scale & Performance Categories</span>
          </h2>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm border-collapse">
              <thead>
                <tr className="bg-slate-50/80 text-[#082B63] uppercase text-[11px] font-bold border-b border-slate-200">
                  <th className="py-2.5 px-3">Grade</th>
                  <th className="py-2.5 px-3">Min Mark</th>
                  <th className="py-2.5 px-3">Max Mark</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3">Official Remark</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {settings.gradeBoundaries.map((b, idx) => (
                  <tr key={b.grade}>
                    <td className="py-2 px-3 font-bold text-[#082B63]">{b.grade}</td>
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={b.minMark}
                        onChange={(e) => handleBoundaryChange(idx, 'minMark', Number(e.target.value))}
                        className="w-16 px-2 py-1 rounded-lg border border-slate-200 font-mono focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={b.maxMark}
                        onChange={(e) => handleBoundaryChange(idx, 'maxMark', Number(e.target.value))}
                        className="w-16 px-2 py-1 rounded-lg border border-slate-200 font-mono focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                      />
                    </td>
                    <td className="py-2 px-3 font-semibold text-slate-700">{b.category}</td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={b.remark}
                        onChange={(e) => handleBoundaryChange(idx, 'remark', e.target.value)}
                        className="w-full px-2 py-1 rounded-lg border border-slate-200 text-xs focus:ring-2 focus:ring-[#1557B0] focus:outline-hidden"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              className="flex items-center gap-2 px-5 py-2.5 bg-[#1557B0] hover:bg-[#082B63] text-white rounded-xl text-xs sm:text-sm font-bold shadow-md transition-all active:scale-[0.99] cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>Save Institutional Settings</span>
            </button>
          </div>
        </div>
      </form>

      {/* Firebase Database Connection Card */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
          <h2 className="text-xs font-mono font-bold text-[#082B63] uppercase tracking-wider flex items-center gap-2">
            <Database className="w-4 h-4 text-[#1557B0]" />
            <span>Cloud Firestore Database Connection</span>
          </h2>
          <div className="flex items-center gap-1.5 text-xs font-mono text-emerald-700 font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
            <span>Cloud Firestore Synchronized</span>
          </div>
        </div>

        {/* Database direct links banner */}
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 sm:p-5 text-slate-900 space-y-3 font-mono">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">Database Identifier</div>
              <div className="text-xs sm:text-sm font-bold text-[#082B63] break-all">
                ai-studio-dadayahighschool-fc9a791d-1c21-4ba8-8ebb-e831db4a52bb
              </div>
            </div>
            <div className="text-xs text-slate-600">
              Project: <span className="font-mono text-[#1557B0] font-semibold">distributed-rig-z9v0l</span>
            </div>
          </div>

          <div className="pt-2 flex flex-wrap gap-2.5">
            <a
              href="https://console.firebase.google.com/project/distributed-rig-z9v0l/firestore/databases/ai-studio-dadayahighschool-fc9a791d-1c21-4ba8-8ebb-e831db4a52bb/data"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#1557B0] hover:bg-[#082B63] text-white font-bold text-xs rounded-xl transition-colors shadow-xs"
            >
              <span>Open Firebase Firestore Console</span>
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
              </svg>
            </a>
            <a
              href="https://console.firebase.google.com/project/distributed-rig-z9v0l/firestore/rules"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-800 font-semibold text-xs rounded-xl border border-slate-200 transition-colors shadow-xs"
            >
              <span>View Security Rules</span>
            </a>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs sm:text-sm">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Project ID</label>
            <input
              type="text"
              readOnly
              value={fbConfig.projectId}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono text-slate-700"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Database ID</label>
            <input
              type="text"
              readOnly
              value={firebaseStatus.databaseId || 'ai-studio-dadayahighschool-fc9a791d-1c21-4ba8-8ebb-e831db4a52bb'}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono text-slate-700 truncate"
            />
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={handleTestFirebase}
              className="w-full py-2 px-4 bg-[#1557B0] hover:bg-[#082B63] text-white rounded-xl font-bold text-xs shadow-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Verify Database Connection</span>
            </button>
          </div>
        </div>
      </div>

      {/* Offline Persistence & Synchronization Queue Card */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200/80 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
          <h2 className="text-xs font-mono font-bold text-[#082B63] uppercase tracking-wider flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-[#1557B0]" />
            <span>Continuous Offline Ledger & Sync Queue</span>
          </h2>
          <div className="flex items-center gap-1.5 text-xs font-mono font-medium">
            {isOnline ? (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                <span className="text-emerald-700">Station Connected · Live Sync</span>
              </>
            ) : (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                <span className="text-amber-700">Station Offline · Local Ledger</span>
              </>
            )}
          </div>
        </div>

        <p className="text-xs text-slate-600 leading-relaxed font-sans">
          The Dadaya High School E-Report Portal is a standard web portal with local browser storage backup and Cloud Firestore synchronization. Records entered are stored locally and synchronized automatically to Cloud Firestore when connected.
        </p>

        <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 font-mono text-xs">
          <div className="space-y-1">
            <div className="text-xs font-bold text-slate-900 flex items-center gap-2">
              <span>Pending Offline Records:</span>
              <span className="text-xs font-bold text-[#082B63] tabular-nums">
                {pendingSyncCount} record{pendingSyncCount === 1 ? '' : 's'}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 font-sans">
              {pendingSyncCount === 0
                ? 'All entered marks, student enrollments, and system records are fully synced with the cloud.'
                : `${pendingSyncCount} mark/enrollment record(s) queued on this machine awaiting cloud sync.`}
            </div>
          </div>

          <button
            type="button"
            onClick={handleSyncQueue}
            disabled={isSyncing || pendingSyncCount === 0 || !isOnline}
            className="px-4 py-2 bg-[#1557B0] hover:bg-[#082B63] disabled:bg-slate-300 text-white rounded-xl font-bold text-xs shadow-xs transition-all flex items-center justify-center gap-2 disabled:cursor-not-allowed cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Synchronizing Records...' : 'Synchronize Queued Records Now'}</span>
          </button>
        </div>

        <div className="bg-blue-50/60 rounded-xl p-4 border border-blue-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-bold text-[#082B63]">
              Portable Database Backup & Safe Merge Restore
            </div>
            <div className="text-[11px] text-slate-600 leading-relaxed">
              Download a full snapshot of all learners, marks, classes, teachers, subjects, and settings. Restoring merges missing records without deleting any existing data.
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportBackup}
              className="px-3.5 py-2 bg-white hover:bg-slate-50 text-[#082B63] border border-slate-200 rounded-xl font-bold text-xs shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#1557B0]" />
              <span>Download Full Backup (.json)</span>
            </button>
            <input
              ref={backupInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleBackupFileSelected}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => backupInputRef.current?.click()}
              className="px-3.5 py-2 bg-[#1557B0] hover:bg-[#082B63] text-white rounded-xl font-bold text-xs shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Restore / Merge Backup (.json)</span>
            </button>
          </div>
        </div>
      </div>

      {/* Reset Confirmation Modal */}
      {isResetModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 space-y-4">
            <h3 className="text-lg font-extrabold text-[#082B63]">Reset Institutional Dataset?</h3>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              This will restore the official Lower 6 learner register, classes, subjects, and settings to the baseline. Entered marks are safely preserved, though custom-added learners will be replaced — downloading a JSON backup first is recommended.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Type <span className="font-mono font-bold text-rose-700">RESET</span> to confirm
              </label>
              <input
                type="text"
                value={resetConfirmText}
                onChange={(e) => setResetConfirmText(e.target.value)}
                placeholder="RESET"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono text-xs uppercase focus:ring-2 focus:ring-rose-500 focus:outline-hidden"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setResetConfirmText('');
                  setIsResetModalOpen(false);
                }}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={resetConfirmText.trim().toUpperCase() !== 'RESET'}
                onClick={confirmResetDemo}
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl cursor-pointer"
              >
                Confirm Reset
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminSettingsView;
